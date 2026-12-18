import { phoneNumberFor } from '../../shared/appearance';
import { evaluateBan } from '../auth/accounts';
import { runBackup } from '../core/backup';
import type { Queryable, Row, SqlParam } from '../core/db';
import { createLogger } from '../core/logger';
import { defineRights } from '../core/rights';
import { VEHICLE_RECORD_TABLES, deleteVehicleRecords } from '../vehicles/delete-records';

/**
 * PRIVACY 18.12.2026 (Betreiber: „Ja, mach das“ – Lücken der Datenschutzerklärung schließen): Datenauskunft (Art. 15/20
 * DSGVO) und Löschung (Art. 17) je Account über das Web-ACP.
 *
 * Auskunft: alle Zeilen, die auf den Account, seine Charaktere, ihre Telefonnummern, Fahrzeuge, Chats, IslaPic-Beiträge,
 * Tickets oder die Discord-ID verweisen – live über information_schema ermittelt, damit neue Tabellen automatisch dabei
 * sind. Passwort-/Geheimnis-Spalten werden geschwärzt, Web-Sitzungen nur gezählt. Höchstens EXPORT_ROW_LIMIT Zeilen je
 * Tabelle (neueste zuerst nicht garantiert – Hinweis „gekürzt“ in der Datei).
 *
 * Löschung: Das ACP legt nur einen Löschauftrag an (`privacy_erasure`) und trennt den Spieler. Ausgeführt wird beim
 * nächsten Serverstart, direkt nach den Migrationen und VOR dem Laden der Spielwelt. Grund: Häuser, Schlüssel, Mieter,
 * Kredite, Gruppen, Profile usw. liegen im laufenden Server im Speicher und würden gelöschte Zeilen beim nächsten
 * Speichern zurückschreiben – genau wie beim Wipe (deploy/server/wipe/wipe.sh) wird deshalb nur ohne geladene Welt
 * gelöscht. Bis dahin wird der Account beim Verbinden abgewiesen. Vor der Ausführung legt der Server eine Sicherung an.
 *
 * Was gelöscht wird (eine Transaktion je Account):
 * - Häuser und Lagerhallen der Charaktere werden freigegeben (Inhalt, Schlüssel, Mieter, Ausbaustufe zurück), nicht gelöscht.
 * - eigene Fahrzeuge samt Kofferraum/Schlüsseln (Fraktions- und Firmenfahrzeuge bleiben), Chats mit ihren Nummern,
 *   IslaPic-Beiträge mit Kommentaren/Likes, Tickets mit Nachrichten, eigene Darknet-Aufträge mit Nachrichten.
 * - jede Zeile einer anderen Tabelle, deren Besitzer-Spalte (OWNER_COLUMNS) auf Account oder Charakter zeigt.
 * - die Charaktere und – wenn nicht gebannt – der Account selbst.
 * Was bleibt: Protokolle (`log_*` und andere Nachweise) bis zu ihrer automatischen Löschung (core/log-retention.ts);
 * Einträge, in denen die Person nur beteiligt ist (z. B. Haftbefehl gegen sie, Ausstellender eines Strafzettels);
 * bei gebannten Accounts der Account selbst mit Kennungen und Verwarnungen (Bann-Durchsetzung, Art. 17 Abs. 3).
 * Blockiert wird, solange ein Charakter Inhaber eines Business ist oder der Account zum Team gehört.
 */
const log = createLogger('privacy');

export const PRIVACY_RIGHTS = defineRights('Datenschutz', {
  export: { key: 'acp.privacyExport', label: 'Web-ACP: Datenauskunft eines Accounts herunterladen (DSGVO Art. 15)', minRank: 8 },
  erase: { key: 'acp.privacyErase', label: 'Web-ACP: Löschauftrag für einen Account anlegen/zurückziehen (DSGVO Art. 17)', minRank: 8 },
});

export const ERASURE_TABLE = 'privacy_erasure';
export const EXPORT_ROW_LIMIT = 1000;
const SAFE = /^[A-Za-z0-9_]+$/;

/** Besitzer-Spalten (klein geschrieben): Zeile gehört der Person → wird gelöscht */
export const OWNER_CHARACTER_COLUMNS: ReadonlySet<string> = new Set([
  'character_id', 'characterid', 'charid', 'char_id', 'membercharacterid',
  'sender_character_id', 'author_character_id', 'poster_character_id', 'buyer_character_id',
]);
export const OWNER_ACCOUNT_COLUMNS: ReadonlySet<string> = new Set(['account_id', 'accountid', 'accid', 'author_account_id', 'poster_account_id', 'buyer_account_id']);

/**
 * Tabellen, die die Löschung NICHT über Besitzer-Spalten anfasst (Begründung je Eintrag). Alle `log_*` bleiben ohnehin
 * bis zur Log-Aufbewahrung.
 */
export const ERASURE_SKIP: Readonly<Record<string, string>> = {
  account: 'zuletzt: gelöscht bzw. bei Bann behalten',
  characters: 'zuletzt, nach allen abhängigen Zeilen',
  house: 'Weltobjekt – wird freigegeben, nicht gelöscht',
  storage: 'Weltobjekt – wird freigegeben, nicht gelöscht',
  character_vehicles: 'eigene Fahrzeuge einzeln über deleteVehicleRecords (Fraktions-/Firmenfahrzeuge bleiben)',
  business: 'Weltobjekt – Inhaber blockiert die Löschung',
  [ERASURE_TABLE]: 'der Löschauftrag selbst bleibt als Nachweis (nur IDs)',
  loan_log: 'Kreditprotokoll – Nachweis, Log-Aufbewahrung',
  faction_service_log: 'Dienstprotokoll – Nachweis, Log-Aufbewahrung',
  consistency_backup: 'Konsistenz-Sicherung – wird vom System selbst aufgeräumt',
  createammu: 'Protokoll (Bestand)',
  creategun: 'Protokoll (Bestand)',
};
/** Bei gebannten Accounts zusätzlich behalten (Bann-Durchsetzung) */
export const KEEP_WHEN_BANNED: ReadonlySet<string> = new Set(['account_warn']);

/** inventory_slot_layout: Taschenarten je Besitzer (Schlüssel aus inventory/bag.ts BAG_TABLES) */
const BAG_KINDS = {
  character: ['character', 'backpack', 'characterSpind', 'fractionSpind', 'laboratory', 'farmingProcess'],
  vehicle: ['trunk', 'gloveBox', 'camper'],
  house: ['house', 'houseExpansion'],
  storage: ['storage'],
} as const;

const n = (v: unknown) => Number(v) || 0;
const ph = (k: number) => Array.from({ length: k }, () => '?').join(', ');
const isMissing = (e: unknown) => ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(String((e as { code?: unknown })?.code));

// =====================================================================================================================
// Schema und Person
// =====================================================================================================================

export type Schema = Map<string, string[]>;

export async function loadSchema(q: Queryable): Promise<Schema> {
  const rows = await q.query<{ t: string; c: string }>(
    "SELECT c.`TABLE_NAME` AS `t`, c.`COLUMN_NAME` AS `c` FROM `information_schema`.`COLUMNS` c JOIN `information_schema`.`TABLES` tb ON tb.`TABLE_SCHEMA` = c.`TABLE_SCHEMA` AND tb.`TABLE_NAME` = c.`TABLE_NAME` WHERE c.`TABLE_SCHEMA` = DATABASE() AND tb.`TABLE_TYPE` = 'BASE TABLE' ORDER BY c.`TABLE_NAME`, c.`ORDINAL_POSITION`",
  );
  const s: Schema = new Map();
  for (const r of rows) {
    const t = String(r.t);
    const c = String(r.c);
    if (!SAFE.test(t) || !SAFE.test(c)) continue;
    s.set(t, [...(s.get(t) ?? []), c]);
  }
  return s;
}

export interface Subject {
  accountId: number;
  name: string;
  discordId: string | null;
  banned: boolean;
  team: boolean;
  characters: { id: number; name: string }[];
  charIds: number[];
  numbers: number[];
}

export async function loadSubject(q: Queryable, accountId: number): Promise<Subject | null> {
  const [acc] = await q.query('SELECT `id`, `username`, `discordID`, `banned`, `timeban`, `adminLevel`, `isInTeam` FROM `account` WHERE `id` = ? LIMIT 1', [accountId]);
  if (!acc) return null;
  const chars = await q.query('SELECT `id`, `firstname`, `lastname`, `phoneNumber` FROM `characters` WHERE `account_id` = ? ORDER BY `id`', [accountId]);
  const charIds = chars.map((c) => n(c.id));
  const numbers = new Set<number>();
  for (const c of chars) {
    if (n(c.phoneNumber) > 0) numbers.add(n(c.phoneNumber));
    numbers.add(phoneNumberFor(n(c.id)));
  }
  return {
    accountId,
    name: String(acc.username ?? ''),
    discordId: acc.discordID ? String(acc.discordID) : null,
    banned: evaluateBan({ banned: acc.banned as number, timeban: acc.timeban as string | null }).banned,
    team: n(acc.adminLevel) >= 2 || n(acc.isInTeam) === 1,
    characters: chars.map((c) => ({ id: n(c.id), name: `${String(c.firstname ?? '')} ${String(c.lastname ?? '')}`.trim() })),
    charIds,
    numbers: [...numbers],
  };
}

/** IDs abhängiger Objekte (für Auskunft und Löschung) */
interface Related {
  vehicles: number[];
  houses: number[];
  storages: number[];
  chats: number[];
  posts: number[];
  tickets: number[];
  contracts: number[];
}

async function ids(q: Queryable, sql: string, params: SqlParam[]): Promise<number[]> {
  try {
    return (await q.query<{ id: number }>(sql, params)).map((r) => n(r.id));
  } catch (e) {
    if (isMissing(e)) return [];
    throw e;
  }
}

async function loadRelated(q: Queryable, s: Subject, forUpdate = false): Promise<Related> {
  const lock = forUpdate ? ' FOR UPDATE' : '';
  const c = s.charIds;
  const none: Related = { vehicles: [], houses: [], storages: [], chats: [], posts: [], tickets: [], contracts: [] };
  const tickets = await ids(q, `SELECT \`id\` FROM \`support_tickets\` WHERE \`account_id\` = ?${lock}`, [s.accountId]);
  if (!c.length) return { ...none, tickets };
  const nums = s.numbers.length ? s.numbers : [-1];
  return {
    vehicles: await ids(q, `SELECT \`id\` FROM \`character_vehicles\` WHERE \`ownerCharacterID\` IN (${ph(c.length)}) AND (\`fractionID\` IS NULL OR \`fractionID\` = 0) AND \`businessID\` IS NULL${lock}`, c),
    houses: await ids(q, `SELECT \`id\` FROM \`house\` WHERE \`ownerCharacterID\` IN (${ph(c.length)})${lock}`, c),
    storages: await ids(q, `SELECT \`id\` FROM \`storage\` WHERE \`ownerCharacterID\` IN (${ph(c.length)})${lock}`, c),
    chats: await ids(q, `SELECT \`chatID\` AS \`id\` FROM \`character_chats\` WHERE \`firstNumber\` IN (${ph(nums.length)}) OR \`secondNumber\` IN (${ph(nums.length)})${lock}`, [...nums, ...nums]),
    posts: await ids(q, `SELECT \`id\` FROM \`social_posts\` WHERE \`character_id\` IN (${ph(c.length)})${lock}`, c),
    tickets,
    contracts: await ids(q, `SELECT \`id\` FROM \`darknet_contracts\` WHERE \`poster_character_id\` IN (${ph(c.length)})${lock}`, c),
  };
}

// =====================================================================================================================
// Auskunft
// =====================================================================================================================

const REDACT = /pass|secret|^code$|^auth$|token_hash|session_id/i;
export const EXPORT_SKIP: Readonly<Record<string, string>> = {
  web_session: 'Anmelde-Sitzungen der Website (nur Anzahl; enthalten Sitzungsschlüssel)',
};
const CHAR_REF = /(character_?id|^char_?id|_char_id)$/i;
const ACCOUNT_REF = /(account_?id|^accid|^admin_account|^target_account)$/i;
const NUMBER_REF = /^(phone_?number|sender_?number|first_?number|second_?number)$/i;
const DISCORD_REF = /^discord_?id$/i;
/** Fahrzeug-Spalten nur dort, wo sie die Fahrzeug-ID meinen (VEHICLE_RECORD_TABLES) */
const VEHICLE_REF: Readonly<Record<string, string>> = Object.fromEntries(VEHICLE_RECORD_TABLES.map((t) => [t.table.toLowerCase(), t.column]));
const VIA: Readonly<Record<string, { column: string; key: keyof Related }>> = {
  character_chats_msg: { column: 'chatID', key: 'chats' },
  social_comments: { column: 'post_id', key: 'posts' },
  social_likes: { column: 'post_id', key: 'posts' },
  support_ticket_messages: { column: 'ticket_id', key: 'tickets' },
  support_ticket_context: { column: 'ticket_id', key: 'tickets' },
  darknet_contract_messages: { column: 'contract_id', key: 'contracts' },
  darknet_contract_takers: { column: 'contract_id', key: 'contracts' },
  house_inventory: { column: 'houseID', key: 'houses' },
  house_expansion_inventory: { column: 'houseid', key: 'houses' },
  storage_inventory: { column: 'storageID', key: 'storages' },
  storage_upgrade: { column: 'storageID', key: 'storages' },
};

/** Bedingungen, über die eine Tabelle Daten der Person enthält (für die Auskunft) */
export function exportConditions(table: string, cols: readonly string[], s: Subject, r: Related): { sql: string; params: SqlParam[] }[] {
  const out: { sql: string; params: SqlParam[] }[] = [];
  const add = (col: string, values: readonly (number | string)[]) => {
    if (values.length) out.push({ sql: `\`${col}\` IN (${ph(values.length)})`, params: [...values] });
  };
  const lower = table.toLowerCase();
  for (const c of cols) {
    if (CHAR_REF.test(c)) add(c, s.charIds);
    else if (ACCOUNT_REF.test(c)) add(c, [s.accountId]);
    else if (NUMBER_REF.test(c)) add(c, s.numbers);
    else if (DISCORD_REF.test(c) && s.discordId) add(c, [s.discordId]);
    else if (lower === 'social_follows' && (c === 'follower_id' || c === 'followee_id')) add(c, s.charIds);
    else if (lower === 'character_location_shares' && (c === 'owner_id' || c === 'viewer_id')) add(c, s.charIds);
  }
  const veh = VEHICLE_REF[lower];
  if (veh && cols.includes(veh)) add(veh, r.vehicles);
  if (lower === 'character_vehicles') add('id', r.vehicles);
  const via = VIA[lower];
  if (via && cols.includes(via.column)) add(via.column, r[via.key]);
  if (lower === 'character_chats') add('chatID', r.chats);
  if (lower === 'account') add('id', [s.accountId]);
  if (lower === 'characters') add('id', s.charIds);
  return out;
}

const cell = (v: unknown): unknown => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(v)) return `<binär, ${v.length} Bytes>`;
  if (typeof v === 'bigint') return v.toString();
  return v;
};

export interface DataExport {
  format: 'islandv-datenauskunft/1';
  erstellt: string;
  account: { id: number; name: string };
  charaktere: { id: number; name: string }[];
  hinweise: string[];
  tabellen: Record<string, { zeilen: Record<string, unknown>[]; gekuerzt?: boolean; anzahl?: number }>;
}

export async function exportAccountData(q: Queryable, accountId: number, now = new Date()): Promise<DataExport | null> {
  const s = await loadSubject(q, accountId);
  if (!s) return null;
  const r = await loadRelated(q, s);
  const schema = await loadSchema(q);
  const out: DataExport = {
    format: 'islandv-datenauskunft/1',
    erstellt: now.toISOString(),
    account: { id: s.accountId, name: s.name },
    charaktere: s.characters,
    hinweise: [
      'Enthalten sind alle gespeicherten Zeilen, die auf deinen Account, deine Charaktere, ihre Telefonnummern, Fahrzeuge, Chats, Beiträge oder Tickets verweisen – auch Protokolle.',
      'Passwörter, Codes und Sitzungsschlüssel sind geschwärzt.',
      `Je Tabelle höchstens ${EXPORT_ROW_LIMIT} Zeilen; „gekuerzt“ zeigt an, dass es mehr gibt (vollständig auf Anfrage).`,
      'Hochgeladene Bilder sind über den Link mit dem Token in „uploaded_image“ abrufbar, solange sie nicht gelöscht sind.',
    ],
    tabellen: {},
  };
  for (const [table, cols] of schema) {
    const conds = exportConditions(table, cols, s, r);
    if (!conds.length) continue;
    const where = conds.map((c) => c.sql).join(' OR ');
    const params = conds.flatMap((c) => c.params);
    try {
      if (EXPORT_SKIP[table.toLowerCase()]) {
        const [cnt] = await q.query(`SELECT COUNT(*) AS \`n\` FROM \`${table}\` WHERE ${where}`, params);
        if (n(cnt?.n)) out.tabellen[table] = { zeilen: [], anzahl: n(cnt?.n) };
        continue;
      }
      const rows = await q.query<Row>(`SELECT * FROM \`${table}\` WHERE ${where} LIMIT ${EXPORT_ROW_LIMIT + 1}`, params);
      if (!rows.length) continue;
      const list = rows.slice(0, EXPORT_ROW_LIMIT).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, REDACT.test(k) ? (v === null ? null : '<geschwärzt>') : cell(v)])));
      out.tabellen[table] = rows.length > EXPORT_ROW_LIMIT ? { zeilen: list, gekuerzt: true } : { zeilen: list };
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }
  return out;
}

// =====================================================================================================================
// Löschung: Plan (ACP) und Ausführung (Serverstart)
// =====================================================================================================================

export interface ErasurePlan {
  account: { id: number; name: string; banned: boolean };
  characters: { id: number; name: string }[];
  blockers: string[];
  counts: { vehicles: number; houses: number; storages: number; chats: number; posts: number; tickets: number };
  keepAccount: boolean;
  pending: { id: number; requestedAt: string | null; reason: string } | null;
}

async function businessOwnerships(q: Queryable, charIds: readonly number[]): Promise<string[]> {
  if (!charIds.length) return [];
  try {
    const rows = await q.query(
      `SELECT bm.\`memberCharacterID\` AS \`cid\`, b.\`name\` FROM \`business_member\` bm LEFT JOIN \`business\` b ON b.\`id\` = bm.\`businessID\` WHERE bm.\`owner\` = 1 AND bm.\`memberCharacterID\` IN (${ph(charIds.length)})`,
      [...charIds],
    );
    return rows.map((r) => String(r.name ?? 'Business'));
  } catch (e) {
    if (isMissing(e)) return [];
    throw e;
  }
}

export async function pendingErasure(q: Queryable, accountId: number): Promise<ErasurePlan['pending']> {
  try {
    const [r] = await q.query(`SELECT \`id\`, \`requested_at\`, \`reason\` FROM \`${ERASURE_TABLE}\` WHERE \`account_id\` = ? AND \`status\` = 'pending' LIMIT 1`, [accountId]);
    return r ? { id: n(r.id), requestedAt: r.requested_at ? new Date(r.requested_at as string).toISOString() : null, reason: String(r.reason ?? '') } : null;
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

/** Gründe, die eine Löschung verhindern (leer = möglich) */
export async function erasureBlockers(q: Queryable, s: Subject): Promise<string[]> {
  const out: string[] = [];
  if (s.team) out.push('Der Account gehört zum Team – erst aus dem Team nehmen (Adminrang/Teamverwaltung).');
  for (const b of await businessOwnerships(q, s.charIds)) out.push(`Ein Charakter ist Inhaber von „${b}“ – Business erst übertragen oder schließen.`);
  return out;
}

export async function planErasure(q: Queryable, accountId: number): Promise<ErasurePlan | null> {
  const s = await loadSubject(q, accountId);
  if (!s) return null;
  const r = await loadRelated(q, s);
  return {
    account: { id: s.accountId, name: s.name, banned: s.banned },
    characters: s.characters,
    blockers: await erasureBlockers(q, s),
    counts: { vehicles: r.vehicles.length, houses: r.houses.length, storages: r.storages.length, chats: r.chats.length, posts: r.posts.length, tickets: r.tickets.length },
    keepAccount: s.banned,
    pending: await pendingErasure(q, accountId),
  };
}

export async function requestErasure(q: Queryable, accountId: number, requestedBy: number, reason: string): Promise<'ok' | 'exists'> {
  const res = await q.execute(
    `INSERT INTO \`${ERASURE_TABLE}\` (\`account_id\`, \`requested_by\`, \`reason\`, \`status\`, \`pending_slot\`) VALUES (?, ?, ?, 'pending', 1) ON DUPLICATE KEY UPDATE \`id\` = \`id\``,
    [accountId, requestedBy, reason.slice(0, 200)],
  );
  return res.affectedRows === 1 ? 'ok' : 'exists';
}

export async function cancelErasure(q: Queryable, accountId: number, by: number): Promise<boolean> {
  const res = await q.execute(
    `UPDATE \`${ERASURE_TABLE}\` SET \`status\` = 'cancelled', \`pending_slot\` = NULL, \`finished_at\` = NOW(), \`result\` = ? WHERE \`account_id\` = ? AND \`status\` = 'pending'`,
    [`zurückgezogen von Account ${by}`, accountId],
  );
  return res.affectedRows > 0;
}

/** Hat einer dieser Accounts einen offenen Löschauftrag? (Verbindungsprüfung) */
export async function anyErasurePending(q: Queryable, accountIds: readonly number[]): Promise<boolean> {
  const list = accountIds.filter((x) => x > 0);
  if (!list.length) return false;
  try {
    const rows = await q.query(`SELECT 1 FROM \`${ERASURE_TABLE}\` WHERE \`status\` = 'pending' AND \`account_id\` IN (${ph(list.length)}) LIMIT 1`, list);
    return rows.length > 0;
  } catch (e) {
    if (isMissing(e)) return false;
    throw e;
  }
}
export const ERASURE_CONNECT_TEXT = 'Dein Account wird auf deinen Wunsch gelöscht. Das geschieht beim nächsten Serverneustart. Danach kannst du dich neu verbinden und neu anfangen.';

/** Ein DELETE/UPDATE, fehlende Tabelle/Spalte zählt als 0 */
async function run(tx: Queryable, sql: string, params: readonly SqlParam[], steps: string[], label: string): Promise<void> {
  try {
    const r = await tx.execute(sql, params);
    if (r.affectedRows > 0) steps.push(`${label}: ${r.affectedRows}`);
  } catch (e) {
    if (!isMissing(e)) throw e;
  }
}
const inList = (col: string, values: readonly number[]) => `\`${col}\` IN (${ph(values.length)})`;

/** Führt die Löschung für einen Account aus (in tx). Liefert die Schritte für das Protokoll. */
export async function eraseAccount(tx: Queryable, accountId: number, schema: Schema): Promise<{ steps: string[]; keptAccount: boolean }> {
  const s = await loadSubject(tx, accountId);
  if (!s) return { steps: ['Account nicht mehr vorhanden'], keptAccount: false };
  const blockers = await erasureBlockers(tx, s);
  if (blockers.length) throw new Error(`blockiert: ${blockers.join(' ')}`);
  const r = await loadRelated(tx, s, true);
  const steps: string[] = [];
  const c = s.charIds;

  // 1) Weltobjekte freigeben (vor dem Löschen der Charaktere – house.ownerCharacterID hat ON DELETE CASCADE)
  if (r.houses.length) {
    const h = r.houses;
    for (const [t, col] of [['house_inventory', 'houseID'], ['house_expansion_inventory', 'houseid'], ['house_key', 'houseID'], ['house_renter', 'houseID']] as const) {
      await run(tx, `DELETE FROM \`${t}\` WHERE ${inList(col, h)}`, h, steps, t);
    }
    await run(tx, `DELETE FROM \`inventory_slot_layout\` WHERE \`bag_kind\` IN (${ph(BAG_KINDS.house.length)}) AND ${inList('owner_id', h)}`, [...BAG_KINDS.house, ...h], steps, 'inventory_slot_layout (Haus)');
    await run(tx, `UPDATE \`characters\` SET \`ownHouse\` = 0 WHERE ${inList('ownHouse', h)}`, h, steps, 'characters.ownHouse');
    await run(tx, `UPDATE \`house\` SET \`ownerCharacterID\` = NULL, \`ownerBusinessID\` = NULL, \`sold\` = 0, \`income\` = 0, \`open\` = 0 WHERE ${inList('id', h)}`, h, steps, 'house freigegeben');
  }
  if (r.storages.length) {
    const st = r.storages;
    for (const t of ['storage_inventory', 'storage_key', 'storage_upgrade']) await run(tx, `DELETE FROM \`${t}\` WHERE ${inList('storageID', st)}`, st, steps, t);
    await run(tx, `DELETE FROM \`inventory_slot_layout\` WHERE \`bag_kind\` = ? AND ${inList('owner_id', st)}`, [...BAG_KINDS.storage, ...st], steps, 'inventory_slot_layout (Lager)');
    await run(tx, `UPDATE \`storage\` SET \`ownerCharacterID\` = 0, \`storageLevel\` = 1, \`open\` = 0, \`inUpgrade\` = 0 WHERE ${inList('id', st)}`, st, steps, 'storage freigegeben');
  }
  // 2) eigene Fahrzeuge samt Kofferraum/Schlüsseln/Tuning
  // (Besitz oben mit FOR UPDATE geprüft: ownerCharacterID ∈ Charaktere, kein Fraktions-/Firmenfahrzeug)
  for (const id of r.vehicles) if (await deleteVehicleRecords(tx, id)) steps.push(`Fahrzeug ${id}`);
  if (r.vehicles.length) await run(tx, `DELETE FROM \`inventory_slot_layout\` WHERE \`bag_kind\` IN (${ph(BAG_KINDS.vehicle.length)}) AND ${inList('owner_id', r.vehicles)}`, [...BAG_KINDS.vehicle, ...r.vehicles], steps, 'inventory_slot_layout (Fahrzeug)');
  // 3) Inhalte, die über eine Eltern-ID hängen
  if (r.chats.length) {
    await run(tx, `DELETE FROM \`character_chats_msg\` WHERE ${inList('chatID', r.chats)}`, r.chats, steps, 'character_chats_msg');
    await run(tx, `DELETE FROM \`character_chats\` WHERE ${inList('chatID', r.chats)}`, r.chats, steps, 'character_chats');
  }
  if (r.posts.length) for (const t of ['social_comments', 'social_likes']) await run(tx, `DELETE FROM \`${t}\` WHERE ${inList('post_id', r.posts)}`, r.posts, steps, `${t} (an Beiträgen)`);
  if (r.tickets.length) for (const t of ['support_ticket_messages', 'support_ticket_context']) await run(tx, `DELETE FROM \`${t}\` WHERE ${inList('ticket_id', r.tickets)}`, r.tickets, steps, t);
  if (r.contracts.length) for (const t of ['darknet_contract_messages', 'darknet_contract_takers', 'darknet_contract_reports']) await run(tx, `DELETE FROM \`${t}\` WHERE ${inList('contract_id', r.contracts)}`, r.contracts, steps, t);
  if (c.length) {
    await run(tx, `DELETE FROM \`social_follows\` WHERE ${inList('follower_id', c)} OR ${inList('followee_id', c)}`, [...c, ...c], steps, 'social_follows');
    await run(tx, `DELETE FROM \`social_account_access\` WHERE ${inList('profile_id', c)}`, c, steps, 'social_account_access');
    await run(tx, `DELETE FROM \`character_location_shares\` WHERE ${inList('owner_id', c)} OR ${inList('viewer_id', c)}`, [...c, ...c], steps, 'character_location_shares');
    await run(tx, `DELETE FROM \`inventory_slot_layout\` WHERE \`bag_kind\` IN (${ph(BAG_KINDS.character.length)}) AND ${inList('owner_id', c)}`, [...BAG_KINDS.character, ...c], steps, 'inventory_slot_layout (Charakter)');
    await run(tx, `UPDATE \`characters\` SET \`marriedCharacterID\` = NULL WHERE ${inList('marriedCharacterID', c)}`, c, steps, 'Ehepartner gelöst');
  }
  await run(tx, 'DELETE FROM `referral` WHERE `referred_account_id` = ? OR `referrer_account_id` = ?', [accountId, accountId], steps, 'referral');
  await run(tx, 'DELETE FROM `referral_reward` WHERE `referred_account_id` = ? OR `referrer_account_id` = ?', [accountId, accountId], steps, 'referral_reward');
  if (s.discordId) {
    for (const t of ['discord_rules_accepted', 'discord_invite', 'discord_team_history']) await run(tx, `DELETE FROM \`${t}\` WHERE \`discord_id\` = ?`, [s.discordId], steps, t);
  }

  // 4) alle übrigen Tabellen über Besitzer-Spalten
  for (const [table, cols] of schema) {
    const lower = table.toLowerCase();
    if (lower.startsWith('log_') || ERASURE_SKIP[lower] || (s.banned && KEEP_WHEN_BANNED.has(lower))) continue;
    const conds: string[] = [];
    const params: SqlParam[] = [];
    for (const col of cols) {
      const k = col.toLowerCase();
      if (OWNER_CHARACTER_COLUMNS.has(k) && c.length) {
        conds.push(inList(col, c));
        params.push(...c);
      } else if (OWNER_ACCOUNT_COLUMNS.has(k)) {
        conds.push(`\`${col}\` = ?`);
        params.push(accountId);
      }
    }
    if (conds.length) await run(tx, `DELETE FROM \`${table}\` WHERE ${conds.join(' OR ')}`, params, steps, table);
  }

  // 5) Charaktere, dann Account (bei Bann bleibt der Account mit Kennungen)
  if (c.length) await run(tx, `DELETE FROM \`characters\` WHERE ${inList('id', c)}`, c, steps, 'characters');
  if (!s.banned) await run(tx, 'DELETE FROM `account` WHERE `id` = ?', [accountId], steps, 'account');
  return { steps, keptAccount: s.banned };
}

/**
 * Serverstart (nach Migrationen, vor dem Laden der Welt): offene Löschaufträge ausführen. Fehler bleiben im Auftrag
 * vermerkt (Status bleibt „pending“, nächster Start versucht es erneut); der Start läuft weiter.
 */
export async function runPendingErasures(q: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> }, backup: () => Promise<string | null> = () => runBackup(new Date(), 'vor-loeschung')): Promise<number> {
  let pending: Row[];
  try {
    pending = await q.query(`SELECT \`id\`, \`account_id\` FROM \`${ERASURE_TABLE}\` WHERE \`status\` = 'pending' ORDER BY \`id\``);
  } catch (e) {
    if (isMissing(e)) return 0;
    throw e;
  }
  if (!pending.length) return 0;
  const file = await backup().catch(() => null);
  if (!file) {
    log.error(`${pending.length} Löschauftrag/-aufträge offen, aber die Sicherung vorher ist fehlgeschlagen – nichts gelöscht, nächster Start versucht es erneut.`);
    return 0;
  }
  const schema = await loadSchema(q);
  let done = 0;
  for (const p of pending) {
    const id = n(p.id);
    const accountId = n(p.account_id);
    try {
      const r = await q.transaction(async (tx) => {
        const res = await eraseAccount(tx, accountId, schema);
        await tx.execute(
          `UPDATE \`${ERASURE_TABLE}\` SET \`status\` = 'done', \`pending_slot\` = NULL, \`finished_at\` = NOW(), \`kept_account\` = ?, \`result\` = ? WHERE \`id\` = ? AND \`status\` = 'pending'`,
          [res.keptAccount ? 1 : 0, res.steps.join('; ').slice(0, 4000), id],
        );
        return res;
      });
      done++;
      log.info(`Löschauftrag ${id}: Account ${accountId} gelöscht${r.keptAccount ? ' (Account wegen Bann behalten)' : ''} – ${r.steps.length} Schritte.`);
    } catch (e) {
      log.error(`Löschauftrag ${id} (Account ${accountId}) fehlgeschlagen – bleibt offen`, e);
      await q.execute(`UPDATE \`${ERASURE_TABLE}\` SET \`result\` = ? WHERE \`id\` = ?`, [`Fehler: ${String((e as Error)?.message ?? e)}`.slice(0, 4000), id]).catch(() => undefined);
    }
  }
  return done;
}

