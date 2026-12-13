import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import type { Queryable } from '../core/db';

/** Objects/Account.cs + Abfragen aus PlayerConnected/LoginEvent. */

export interface AccountRow {
  id: number;
  username: string;
  password: string | null;
  password_v2: string | null;
  adminLevel: number;
  banned: number | boolean | null;
  timeban: string | null;
  fivem_license: string | null;
  teamver?: number | null;
  frakver?: number | null;
  /** BIGINT NOT NULL, 0 = nicht verknüpft (mysql2 liefert große Werte als Text) */
  discordID?: number | string | null;
}

const ACCOUNT_COLUMNS = '`id`, `username`, `password`, `password_v2`, `adminLevel`, `banned`, `timeban`, `fivem_license`, `teamver`, `frakver`, `discordID`';

/**
 * Bestand: `WHERE username LIKE @username` – LIKE wertet % und _ als Platzhalter aus.
 * Hier exakter Vergleich; die Groß-/Kleinschreibung folgt wie bisher der Spalten-Kollation.
 */
export async function findAccountByUsername(q: Queryable, username: string): Promise<AccountRow | null> {
  const rows = await q.query<AccountRow & Record<string, unknown>>(`SELECT ${ACCOUNT_COLUMNS} FROM \`account\` WHERE \`username\` = ? LIMIT 1`, [username]);
  return rows[0] ?? null;
}

export async function findAccountByLicense(q: Queryable, license: string): Promise<AccountRow | null> {
  const rows = await q.query<AccountRow & Record<string, unknown>>(`SELECT ${ACCOUNT_COLUMNS} FROM \`account\` WHERE \`fivem_license\` = ? LIMIT 1`, [license]);
  return rows[0] ?? null;
}

/** Discord-IDs sind Snowflakes (17–20 Ziffern); `account.discordID` ist BIGINT NOT NULL, 0 = nicht verknüpft. */
const DISCORD_ID = /^\d{17,20}$/;
export const isDiscordId = (v: string | undefined | null): v is string => !!v && DISCORD_ID.test(v);

/**
 * Konto zur Discord-ID (Betreiberwunsch 12.12.2026: Login-Name beim Verbinden vorbelegen). Nur bei genau einem
 * Treffer – bei mehreren Konten mit derselben ID wird nichts vorbelegt.
 */
export async function findAccountByDiscord(q: Queryable, discordId: string): Promise<AccountRow | null> {
  if (!isDiscordId(discordId)) return null;
  const rows = await q.query<AccountRow & Record<string, unknown>>(`SELECT ${ACCOUNT_COLUMNS} FROM \`account\` WHERE \`discordID\` = ? LIMIT 2`, [discordId]);
  return rows.length === 1 ? rows[0]! : null;
}

/** Discord-ID des Accounts als Text, null = nicht verknüpft (0/leer/ungültig) */
export function accountDiscordId(row: Pick<AccountRow, 'discordID'>): string | null {
  const v = row.discordID === undefined || row.discordID === null ? '' : String(row.discordID);
  return isDiscordId(v) ? v : null;
}

export async function findAccountById(q: Queryable, id: number): Promise<AccountRow | null> {
  const rows = await q.query<AccountRow & Record<string, unknown>>(`SELECT ${ACCOUNT_COLUMNS} FROM \`account\` WHERE \`id\` = ? LIMIT 1`, [id]);
  return rows[0] ?? null;
}

/** Alle Accounts mit dieser Discord-ID (Bann-Prüfung über Discord, Bindungskonflikte) – höchstens 5 */
export async function findAccountsByDiscord(q: Queryable, discordId: string): Promise<AccountRow[]> {
  if (!isDiscordId(discordId)) return [];
  return q.query<AccountRow & Record<string, unknown>>(`SELECT ${ACCOUNT_COLUMNS} FROM \`account\` WHERE \`discordID\` = ? LIMIT 5`, [discordId]);
}

/** Discord-ID nach erfolgreichem Login übernehmen, wenn das Konto noch keine hat und kein anderes Konto sie trägt. */
export async function bindDiscord(q: Queryable, accountId: number, discordId: string): Promise<boolean> {
  if (!isDiscordId(discordId)) return false;
  const used = await q.query<{ id: number }>('SELECT `id` FROM `account` WHERE `discordID` = ? AND `id` <> ? LIMIT 1', [discordId, accountId]);
  if (used.length) return false;
  const r = await q.execute('UPDATE `account` SET `discordID` = ? WHERE `id` = ? AND `discordID` = 0', [discordId, accountId]);
  return r.affectedRows === 1;
}

/** Ersatz für insertSocialClub/insertSocialClubID: Account beim ersten FiveM-Login an die Rockstar-Lizenz binden. */
export async function bindLicense(q: Queryable, accountId: number, license: string): Promise<boolean> {
  // Gesamtprüfung 13.12.2026: fivem_license ist in der DB nicht eindeutig – ein zweiter Account konnte dieselbe Lizenz
  // binden (findAccountByLicense lieferte dann einen beliebigen, Account A war praktisch gesperrt). Wie bei bindDiscord
  // vorher prüfen, ob ein anderer Account die Lizenz trägt.
  const used = await q.query<{ id: number }>('SELECT `id` FROM `account` WHERE `fivem_license` = ? AND `id` <> ? LIMIT 1', [license, accountId]);
  if (used.length) return false;
  const r = await q.execute('UPDATE `account` SET `fivem_license` = ?, `fivem_linked_at` = NOW() WHERE `id` = ? AND `fivem_license` IS NULL', [license, accountId]);
  return r.affectedRows === 1;
}

export async function storeNewPasswordHash(q: Queryable, accountId: number, hash: string): Promise<void> {
  // SEC-09: Althash leeren (Spalte ist NOT NULL) – nur noch scrypt
  await q.execute('UPDATE `account` SET `password_v2` = ?, `password` = ? WHERE `id` = ?', [hash, '', accountId]);
}

/** Alle Identifier/Tokens für spätere Bann-/Multiaccount-Prüfungen festhalten (Tabellen aus V001). */
export async function recordIdentifiers(q: Queryable, accountId: number, identifiers: readonly string[], tokens: readonly string[]): Promise<void> {
  for (const id of identifiers) {
    const i = id.indexOf(':');
    if (i <= 0) continue;
    const type = id.slice(0, i);
    const value = id.slice(i + 1);
    if (type === 'ip' || !value) continue; // IP-Adressen werden bewusst nicht dauerhaft gespeichert.
    await q.execute(
      'INSERT INTO `account_identifiers` (`account_id`, `type`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `last_seen` = NOW()',
      [accountId, type.slice(0, 16), value.slice(0, 128)],
    );
  }
  for (const t of tokens) {
    await q.execute('INSERT INTO `account_tokens` (`account_id`, `token`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `last_seen` = NOW()', [accountId, t.slice(0, 128)]);
  }
}

/**
 * Steam-ID (Betreiberentscheidung 13.12.2026 „Steam-ID binden“, freiwillig): FiveM liefert `steam:<hex>` nur, wenn
 * Steam läuft. Gespeichert wird sie wie alle Identifier in account_identifiers (recordIdentifiers, type = 'steam').
 */
const STEAM_ID = /^[0-9a-f]{1,32}$/i;
export const isSteamId = (v: string | undefined | null): v is string => !!v && STEAM_ID.test(v);

export type IdentifierAccount = Pick<AccountRow, 'id' | 'username' | 'banned' | 'timeban'>;

/**
 * Accounts, an denen dieser Identifier schon gesehen wurde (höchstens 20). Nutzt den Primärschlüssel
 * (`type`, `value`, `account_id`) von account_identifiers (V001) – kein zusätzlicher Index nötig.
 */
export async function findAccountsByIdentifier(q: Queryable, type: 'steam', value: string): Promise<IdentifierAccount[]> {
  if (type === 'steam' && !isSteamId(value)) return [];
  const rows = await q.query<{ id: number; username: string; banned: number | null; timeban: string | null }>(
    'SELECT a.`id`, a.`username`, a.`banned`, a.`timeban` FROM `account_identifiers` i JOIN `account` a ON a.`id` = i.`account_id` WHERE i.`type` = ? AND i.`value` = ? ORDER BY a.`id` LIMIT 20',
    [type, value.slice(0, 128)],
  );
  return rows.map((r) => ({ id: Number(r.id), username: String(r.username), banned: r.banned, timeban: r.timeban }));
}

/**
 * Bann über die Steam-ID: ist irgendein Account, an dem diese Steam-ID gesehen wurde, gebannt/zeitgebannt, gilt der
 * Bann (Text wie bei Lizenz/Discord). Ohne Steam-ID: kein Bann.
 */
export async function steamBanVerdict(q: Queryable, steam: string | undefined | null): Promise<BanVerdict> {
  if (!isSteamId(steam)) return { banned: false };
  for (const a of await findAccountsByIdentifier(q, 'steam', steam)) {
    const v = evaluateBan(a);
    if (v.banned) return v;
  }
  return { banned: false };
}

export type BanVerdict = { banned: false } | { banned: true; reason: string };

/**
 * Prüfreihenfolge wie PlayerConnected: zuerst Permabann (checkBanned), dann Zeitbann (checkTimeBanned).
 * Meldungstexte unverändert übernommen.
 */
export function evaluateBan(row: Pick<AccountRow, 'banned' | 'timeban'>, now: Date = new Date()): BanVerdict {
  if (row.banned === true || Number(row.banned) === 1) return { banned: true, reason: 'Du bist gebannt!' };
  const until = parseDbDate(row.timeban);
  if (until && now.getTime() < until.getTime()) {
    return { banned: true, reason: `Du hast noch einen Bann! Ablauf: ${formatGermanDateTime(until)}` };
  }
  return { banned: false };
}

export interface CharacterListEntry {
  id: number;
  name: string;
  money: number;
  moneyBank: number;
  level: number;
  exp: number;
  cloth: { component: number; drawable: number; texture: number }[];
  gender: boolean;
  skin: {
    mother: number;
    father: number;
    shape: number;
    skin: number;
    hairPrimary: number;
    hairSecondary: number;
    eyeColor: number;
  } | null;
}

/** LoginEvent.login_sendInformation: Charakterliste inkl. Kleidung (getCloth) und Aussehen (getSkin). */
export async function loadCharacterList(q: Queryable, accountId: number): Promise<CharacterListEntry[]> {
  const chars = await q.query<{ id: number; firstname: string; lastname: string; moneyHand: number; moneyBank: number; level: number; exp: number; gender: number } & Record<string, unknown>>(
    'SELECT `id`, `firstname`, `lastname`, `moneyHand`, `moneyBank`, `level`, `exp`, `gender` FROM `characters` WHERE `account_id` = ?',
    [accountId],
  );
  const out: CharacterListEntry[] = [];
  for (const c of chars) {
    const cloth = await q.query<{ cloth_slot: number; cloth_drawable: number; cloth_texture: number } & Record<string, unknown>>(
      'SELECT `cloth_slot`, `cloth_drawable`, `cloth_texture` FROM `character_cloth` WHERE `character_id` = ?',
      [c.id],
    );
    const skins = await q.query<Record<string, unknown>>(
      'SELECT `mother`, `father`, `shape`, `skin`, `hairPrimary`, `hairSecondary`, `eyeColor` FROM `character_skin` WHERE `character_id` = ?',
      [c.id],
    );
    // Bestand: bei mehreren Zeilen gewinnt die letzte (while(reader.Read()) überschreibt).
    const s = skins[skins.length - 1];
    out.push({
      id: Number(c.id),
      name: `${c.firstname} ${c.lastname}`,
      money: Number(c.moneyHand),
      moneyBank: Number(c.moneyBank),
      level: Number(c.level),
      exp: Number(c.exp),
      cloth: cloth.map((r) => ({ component: Number(r.cloth_slot), drawable: Number(r.cloth_drawable), texture: Number(r.cloth_texture) })),
      gender: Number(c.gender) === 1,
      skin: s
        ? {
            mother: Number(s.mother),
            father: Number(s.father),
            shape: Number(s.shape),
            skin: Number(s.skin),
            hairPrimary: Number(s.hairPrimary),
            hairSecondary: Number(s.hairSecondary),
            eyeColor: Number(s.eyeColor),
          }
        : null,
    });
  }
  return out;
}

/** Sicherheitsprüfung, die im Bestand fehlte: gehört der Charakter zum eingeloggten Account? */
/** Charakterauswahl-Vorschau: Geschlecht und fester Ped – nur wenn der Charakter zum Account gehört (sonst null). */
export async function loadPreviewBase(q: Queryable, characterId: number, accountId: number): Promise<{ gender: boolean; ped: number } | null> {
  const rows = await q.query('SELECT `gender`, `ped` FROM `characters` WHERE `id` = ? AND `account_id` = ? LIMIT 1', [characterId, accountId]);
  const r = rows[0];
  return r ? { gender: Number(r.gender) === 1, ped: Number(r.ped) || 0 } : null;
}

export async function characterBelongsToAccount(q: Queryable, characterId: number, accountId: number): Promise<boolean> {
  const rows = await q.query('SELECT `id` FROM `characters` WHERE `id` = ? AND `account_id` = ? LIMIT 1', [characterId, accountId]);
  return rows.length === 1;
}
