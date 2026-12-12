import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string | Buffer, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;

/**
 * Nachbildung von LoginEvent.GetSha1Hash (RageMP-Bestand):
 * Encoding.ASCII.GetBytes(text) → SHA1 → Kleinbuchstaben-Hex.
 * .NET ersetzt Zeichen außerhalb von ASCII durch '?' (ein '?' je Unicode-Zeichen/Rune).
 */
export function legacySha1(text: string): string {
  let ascii = '';
  for (const ch of text) ascii += ch.codePointAt(0)! <= 0x7f ? ch : '?';
  return createHash('sha1').update(Buffer.from(ascii, 'latin1')).digest('hex');
}

const N = 16384, R = 8, P = 1, KEYLEN = 32;

/** Neues Passwortformat: scrypt$N$r$p$salt(base64)$hash(base64) – passt in VARCHAR(128). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyScrypt(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export interface PasswordCheck {
  ok: boolean;
  /** true, wenn noch ein SHA1-Althash gespeichert ist: nach erfolgreichem Login scrypt speichern und den Althash leeren. */
  needsUpgrade: boolean;
}

/**
 * Prüft ein Passwort gegen neuen Hash (falls vorhanden) und sonst gegen den alten SHA1-Hash.
 * SEC-09 (Betreiberentscheidung 12.12.2026, „alle Passwort-Systeme gleich“): einziges Verfahren ist scrypt über den
 * vom Client gesendeten MD5-Wert (Format scrypt$N$r$p$salt$hash). Der SHA1-Althash wird nicht mehr geschrieben und
 * nach dem ersten erfolgreichen Login geleert. ACP/Website müssen dasselbe Verfahren nutzen (docs/phase2/DECISIONS.md).
 */
export async function checkPassword(password: string, legacyHash: string | null, newHash: string | null): Promise<PasswordCheck> {
  if (newHash) return { ok: await verifyScrypt(password, newHash), needsUpgrade: !!legacyHash };
  if (!legacyHash) return { ok: false, needsUpgrade: false };
  const a = Buffer.from(legacySha1(password));
  const b = Buffer.from(legacyHash.toLowerCase());
  const ok = a.length === b.length && timingSafeEqual(a, b);
  return { ok, needsUpgrade: ok };
}
