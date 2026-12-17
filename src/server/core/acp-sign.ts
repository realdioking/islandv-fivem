import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * ACP 17.12.2026 (ADR-049): Signatur der Anfragen Website-Backend → Spielserver.
 * Beide Prozesse lesen dasselbe Geheimnis (Convar islandv_acp_secret, nur secrets.cfg, mind. 32 Zeichen).
 * Signiert werden Zeitstempel, Einmalwert, Pfad und Body (HMAC-SHA256); der Spielserver lehnt Anfragen älter als 60 s
 * und wiederholte Einmalwerte ab. Der Endpunkt hängt am öffentlichen FXServer-Port – ohne gültige Signatur passiert nichts.
 */
export const ACP_MIN_SECRET = 32;
export const ACP_MAX_SKEW_MS = 60_000;
const H_TS = 'x-iv-ts';
const H_NONCE = 'x-iv-nonce';
const H_SIG = 'x-iv-sig';

export const acpSecretValid = (secret: string): boolean => typeof secret === 'string' && secret.length >= ACP_MIN_SECRET;

export function signAcp(secret: string, ts: string, nonce: string, path: string, body: string): string {
  return createHmac('sha256', secret).update(`${ts}\n${nonce}\n${path}\n${body}`).digest('hex');
}

export function acpHeaders(secret: string, path: string, body: string, now = Date.now()): Record<string, string> {
  const ts = String(now);
  const nonce = randomBytes(16).toString('hex');
  return { [H_TS]: ts, [H_NONCE]: nonce, [H_SIG]: signAcp(secret, ts, nonce, path, body) };
}

/** Einmalwerte der letzten Minute (Schutz gegen Wiederholung) */
export class NonceGuard {
  private readonly seen = new Map<string, number>();
  constructor(private readonly ttlMs = ACP_MAX_SKEW_MS * 2, private readonly max = 10_000) {}
  /** true = neu (und jetzt gemerkt), false = schon gesehen */
  take(nonce: string, now: number): boolean {
    if (this.seen.size > this.max / 2) for (const [n, until] of this.seen) if (until <= now) this.seen.delete(n);
    const until = this.seen.get(nonce);
    if (until !== undefined && until > now) return false;
    if (this.seen.size >= this.max) return false;
    this.seen.set(nonce, now + this.ttlMs);
    return true;
  }
}

const header = (headers: Record<string, string> | undefined, name: string): string => {
  if (!headers) return '';
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === name) return String(v ?? '');
  return '';
};

/** Prüft eine eingehende Anfrage. Liefert null (gültig) oder den Grund (nur fürs Log, nie an den Aufrufer). */
export function verifyAcp(secret: string, headers: Record<string, string> | undefined, path: string, body: string, now: number, guard: NonceGuard): string | null {
  if (!acpSecretValid(secret)) return 'kein Geheimnis';
  const ts = header(headers, H_TS);
  const nonce = header(headers, H_NONCE);
  const sig = header(headers, H_SIG);
  if (!/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return 'Kopfzeilen fehlen';
  if (Math.abs(now - Number(ts)) > ACP_MAX_SKEW_MS) return 'Zeitstempel abgelaufen';
  const expected = Buffer.from(signAcp(secret, ts, nonce, path, body), 'hex');
  const given = Buffer.from(sig, 'hex');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'Signatur falsch';
  if (!guard.take(nonce, now)) return 'Wiederholung';
  return null;
}
