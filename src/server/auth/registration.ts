import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { type AccountRow, evaluateBan, findAccountById } from './accounts';

/**
 * Account-Erstellung beim ersten Verbinden (Betreiberentscheidung 13.12.2026, „First-Connect + Discord“).
 * Der RageMP-Bestand legte Accounts nur über Website/UCP an; hier entsteht der Account im Gameserver, gebunden an
 * Rockstar-Lizenz (fivem_license) und Discord-ID (discordID). Kein Passwort: `password` ist im Schema NOT NULL ohne
 * Standard und bleibt leer – ein Passwort-Login auf solche Accounts schlägt immer fehl (core/password.ts).
 */
const log = createLogger('auth:registration');

/** Spalte account.username ist VARCHAR(32) (Zeichen, utf8mb4) */
export const USERNAME_MAX = 32;
export const USERNAME_FALLBACK = 'Spieler';

/**
 * Discord-/FiveM-Name → Accountname. Bestehendes Format (login.ts USERNAME) erlaubt alles außer Steuerzeichen bis
 * 32 Zeichen; neue Namen werden enger gefasst, damit sie in Befehlen, Logs und im ACP problemlos nutzbar sind:
 * Unicode-Normalisierung (NFKC: Zierschriften → normale Buchstaben), nur Buchstaben, Ziffern, `_`, `.`, `-`;
 * Leerzeichen → `_`; keine Satzzeichen am Anfang/Ende; höchstens 32 Zeichen; leer → „Spieler“.
 */
export function sanitizeUsername(raw: string): string {
  let s = String(raw ?? '').normalize('NFKC');
  s = s.replace(/\s+/gu, '_');
  s = s.replace(/[^\p{L}\p{N}_.-]+/gu, '');
  s = s.replace(/([_.-])[_.-]+/g, '$1');
  s = s.replace(/^[_.-]+|[_.-]+$/g, '');
  const chars = Array.from(s).slice(0, USERNAME_MAX);
  s = chars.join('').replace(/[_.-]+$/g, '');
  return s || USERNAME_FALLBACK;
}

/** `base` mit Zahl am Ende, gekürzt, damit das Ergebnis höchstens 32 Zeichen hat */
export function withSuffix(base: string, n: number): string {
  const suffix = String(n);
  return Array.from(base).slice(0, USERNAME_MAX - suffix.length).join('') + suffix;
}

/**
 * Freien Namen finden: base, base2 … base99, danach zufällige Zahl. Der Vergleich läuft in der Datenbank (Kollation
 * utf8mb4_general_ci: Groß-/Kleinschreibung und Akzente zählen als gleich – genau wie beim Login und beim Index).
 */
export async function uniqueUsername(q: Queryable, base: string, random: () => number = Math.random): Promise<string | null> {
  const taken = async (name: string) => (await q.query('SELECT 1 FROM `account` WHERE `username` = ? LIMIT 1', [name])).length > 0;
  if (!(await taken(base))) return base;
  for (let n = 2; n <= 99; n++) {
    const c = withSuffix(base, n);
    if (!(await taken(c))) return c;
  }
  for (let i = 0; i < 10; i++) {
    const c = withSuffix(base, 1000 + Math.floor(random() * 99_000));
    if (!(await taken(c))) return c;
  }
  return null;
}

export interface Transactional extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

export type CreateAccountResult =
  | { ok: true; account: AccountRow }
  | { ok: false; reason: 'license' | 'discord' | 'name' };

const isDuplicate = (e: unknown): boolean => {
  const err = e as { code?: unknown; errno?: unknown } | null;
  return err?.code === 'ER_DUP_ENTRY' || Number(err?.errno) === 1062;
};

/** Neuanlagen laufen nacheinander (Prüfen + Einfügen ohne Wettlauf, auch falls die UNIQUE-Indizes aus V064 fehlen) */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

class Conflict extends Error {
  constructor(readonly reason: 'license' | 'discord' | 'name') {
    super(reason);
  }
}

/**
 * Account in einer Transaktion anlegen. Lizenz und Discord-ID dürfen noch keinem Account gehören (sonst Abbruch ohne
 * Schreiben); Name wird eindeutig gemacht. UNIQUE-Konflikt beim Einfügen (Website/ACP schreibt parallel): beim Namen
 * bis zu dreimal neu versuchen, bei der Discord-ID abbrechen.
 */
export function createAccount(database: Transactional, input: { name: string; discordId: string; license: string }): Promise<CreateAccountResult> {
  return serialize(async () => {
    const base = sanitizeUsername(input.name);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const id = await database.transaction(async (tx) => {
          if ((await tx.query('SELECT `id` FROM `account` WHERE `fivem_license` = ? LIMIT 1 FOR UPDATE', [input.license])).length) throw new Conflict('license');
          if ((await tx.query('SELECT `id` FROM `account` WHERE `discordID` = ? LIMIT 1 FOR UPDATE', [input.discordId])).length) throw new Conflict('discord');
          const username = await uniqueUsername(tx, base);
          if (!username) throw new Conflict('name');
          const r = await tx.execute(
            "INSERT INTO `account` (`username`, `password`, `discordID`, `email`, `fivem_license`, `fivem_linked_at`) VALUES (?, '', ?, '', ?, NOW())",
            [username, input.discordId, input.license],
          );
          return Number(r.insertId);
        });
        const account = await findAccountById(database, id);
        if (!account) throw new Error(`Neuer Account ${id} nicht lesbar`);
        log.info(`Account angelegt: ${account.username} (Account ${account.id})`);
        return { ok: true, account };
      } catch (e) {
        if (e instanceof Conflict) return { ok: false, reason: e.reason };
        if (isDuplicate(e)) {
          const msg = String((e as Error).message ?? '');
          if (msg.includes('uq_account_discord')) return { ok: false, reason: 'discord' };
          if (attempt < 2) continue; // Name zwischen Prüfung und INSERT vergeben → neuer Versuch
          return { ok: false, reason: 'name' };
        }
        throw e;
      }
    }
    return { ok: false, reason: 'name' };
  });
}

export interface SharedDeviceAccount {
  id: number;
  username: string;
  banned: boolean;
}

/**
 * Multiaccount-Hinweis: andere Accounts, an denen eine der Geräte-Kennungen (GetPlayerToken) schon gesehen wurde.
 * Nutzt den Primärschlüssel (`token`, `account_id`) von account_tokens.
 */
export async function findAccountsSharingTokens(q: Queryable, accountId: number, tokens: readonly string[]): Promise<SharedDeviceAccount[]> {
  const list = [...new Set(tokens.map((t) => String(t).slice(0, 128)).filter(Boolean))].slice(0, 32);
  if (list.length === 0) return [];
  const rows = await q.query<{ id: number; username: string; banned: number | null; timeban: string | null }>(
    `SELECT DISTINCT a.\`id\`, a.\`username\`, a.\`banned\`, a.\`timeban\` FROM \`account_tokens\` t JOIN \`account\` a ON a.\`id\` = t.\`account_id\`
     WHERE t.\`token\` IN (${list.map(() => '?').join(', ')}) AND t.\`account_id\` <> ? ORDER BY a.\`id\` LIMIT 10`,
    [...list, accountId],
  );
  return rows.map((r) => ({ id: Number(r.id), username: String(r.username), banned: evaluateBan({ banned: r.banned, timeban: r.timeban }).banned }));
}

/** Text für Team-Hinweis, log_anticheat und Webhook */
export function sharedDeviceText(account: Pick<AccountRow, 'id' | 'username'>, others: readonly SharedDeviceAccount[]): string {
  const list = others.map((o) => `${o.username} (Acc ${o.id}${o.banned ? ', gebannt' : ''})`).join(', ');
  return `Neuer Account ${account.username} (Acc ${account.id}) nutzt dasselbe Gerät wie: ${list}`;
}
