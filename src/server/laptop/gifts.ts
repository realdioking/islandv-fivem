import { characterOf, type Character } from '../character/character';
import { logAdmin } from '../admin/log';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { allItems, itemDef } from '../inventory/catalog';
import { arg } from '../../shared/validation';
import { parseDbDate } from '../../shared/datetime';
import { can, defineRights } from '../core/rights';

/**
 * PLY-11 Laptop – GIFTS (RemoteEvent/Laptop/Apps/LaptopGiftsEvent.cs): Gutscheincodes anlegen und auflisten (ab Teamlevel 7).
 * Das Einlösen der Codes ist ECO-09 (nicht hier).
 *
 * Abweichungen mit Grund:
 * - SQL parametrisiert (Bestand: INSERT per Stringverkettung, GetVehicleDisplayName mit verketteter ID).
 * - BUG: Die Code-ID für redeem_log/Log kam aus `SELECT LAST_INSERT_ID()` auf einer NEUEN Verbindung (immer 0);
 *   jetzt die insertId des INSERT.
 * - SICHERHEIT/Datenqualität: items_json/vehicles_json kamen ungeprüft vom Client in die Datenbank. Jetzt nur noch
 *   Listen aus Einträgen mit positiver Ganzzahl-ID (itemID/itemId bzw. vehicleID/vehicleId) und Menge ≥ 1 (Standard 1),
 *   gespeichert als [{"itemID":…,"amount":…}] / [{"vehicleID":…,"amount":…}]; ungültiges JSON → []. Geldbeträge
 *   müssen endlich und ≥ 0 sein (negative Beträge hätten beim Einlösen Geld abgezogen).
 * - Liste: Spalten werden tolerant gelesen (im Schema sind max_redeems/current_redeems FLOAT und created_by_name
 *   DATETIME – GetString/GetInt32 des Bestands wären daran gescheitert).
 */
const log = createLogger('laptop-gifts');
export const GIFTS_MIN_LEVEL = 7;
export const GIFTS_RIGHTS = defineRights('Laptop', {
  gifts: { label: 'Laptop-App GIFTS – Geschenkcodes ansehen und anlegen', minRank: GIFTS_MIN_LEVEL },
});
const MAX_ID = 2_147_483_647;

const pad = (n: number) => String(n).padStart(2, '0');
/** DateTime.ToString("dd.MM.yyyy HH:mm") */
const dmyHm = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** C# {x:N0} auf dem de-DE-Server */
export const formatN0 = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** Convert.ToInt32 (rundet; Strings werden geparst) */
const toInt = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
};

export interface RewardEntry {
  id: number;
  amount: number;
}
/** Liest [{itemID|itemId, amount}] bzw. [{vehicleID|vehicleId, amount}] (Bestand: JObject, Menge Standard 1) */
export function parseRewardList(json: unknown, kind: 'item' | 'vehicle'): RewardEntry[] {
  let list: unknown;
  try {
    list = typeof json === 'string' ? JSON.parse(json || '[]') : json;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const [k1, k2] = kind === 'item' ? ['itemID', 'itemId'] : ['vehicleID', 'vehicleId'];
  const out: RewardEntry[] = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const id = toInt(o[k1] ?? o[k2] ?? 0) ?? 0;
    const amount = o.amount !== undefined && o.amount !== null ? toInt(o.amount) : 1;
    if (id <= 0 || id > MAX_ID || amount === null || amount < 1 || amount > 1_000_000) continue;
    out.push({ id, amount });
  }
  return out;
}

/** BuildRewardSummary */
export function rewardSummary(itemsJson: unknown, moneyHand: unknown, moneyBank: unknown, vehiclesJson: unknown, vehicleNames: ReadonlyMap<number, string>): string {
  const parts: string[] = [];
  const hand = num(moneyHand);
  const bank = num(moneyBank);
  if (hand > 0) parts.push(`Bargeld: $${formatN0(hand)}`);
  if (bank > 0) parts.push(`Bank: $${formatN0(bank)}`);
  for (const it of parseRewardList(itemsJson ?? '[]', 'item')) {
    const def = itemDef(it.id);
    if (def) parts.push(`Item: ${def.name} x${it.amount}`);
  }
  for (const v of parseRewardList(vehiclesJson ?? '[]', 'vehicle')) {
    parts.push(`Fahrzeug: ${vehicleNames.get(v.id) ?? `ID ${v.id}`} x${v.amount}`);
  }
  return parts.length > 0 ? parts.join(' | ') : '-';
}

export async function giftsData() {
  const items = [...allItems()].sort((a, b) => a.name.localeCompare(b.name, 'de')).map((i) => ({ id: i.itemID, name: i.name }));
  const vehicles = (await db().query('SELECT `id`, `displayName`, `vehicleName` FROM `vehicles` WHERE `deactivated` = 0 ORDER BY `displayName`')).map((r: Row) => ({
    id: num(r.id),
    displayName: String(r.displayName ?? ''),
    vehicleName: String(r.vehicleName ?? ''),
  }));
  const rows = await db().query(
    'SELECT `id`, `code`, `max_redeems`, `current_redeems`, `items_json`, `money_hand`, `money_bank`, `vehicles_json`, `created_by_name`, `created_at` FROM `redeem_codes` ORDER BY `created_at` DESC',
  );
  let names = new Map<number, string>();
  if (rows.length > 0) {
    // GetVehicleDisplayName (Bestand: eine Abfrage je Fahrzeug, auch deaktivierte)
    names = new Map((await db().query('SELECT `id`, `displayName` FROM `vehicles`')).map((r: Row) => [num(r.id), String(r.displayName ?? '')]));
  }
  const codes = rows.map((r: Row) => {
    const created = parseDbDate(r.created_at);
    return {
      id: num(r.id),
      code: String(r.code ?? ''),
      maxRedemptions: Math.round(num(r.max_redeems)),
      currentRedemptions: Math.round(num(r.current_redeems)),
      rewardSummary: rewardSummary(r.items_json, r.money_hand, r.money_bank, r.vehicles_json, names),
      createdBy: String(r.created_by_name ?? ''),
      createdAt: created ? dmyHm(created) : '',
    };
  });
  return { items, vehicles, codes };
}

export async function loadGifts(p: IvPlayer): Promise<void> {
  if (!can(p, GIFTS_RIGHTS.gifts)) {
    notify(p, 'red', 'GIFTS', 'Keine Berechtigung!');
    return;
  }
  p.triggerEvent('laptop_gifts_setData', JSON.stringify(await giftsData()));
}

export async function createCode(
  p: IvPlayer,
  c: Character,
  codeIn: string,
  maxRedemptions: number,
  itemsJson: string,
  moneyHand: number,
  moneyBank: number,
  vehiclesJson: string,
): Promise<void> {
  if (!can(p, GIFTS_RIGHTS.gifts)) {
    notify(p, 'red', 'GIFTS', 'Keine Berechtigung!');
    return;
  }
  const code = codeIn.trim().toUpperCase();
  if (code === '') {
    notify(p, 'red', 'GIFTS', 'Code darf nicht leer sein!');
    return;
  }
  if (maxRedemptions < 1) {
    notify(p, 'red', 'GIFTS', 'Mindestens 1 Einlösung erforderlich!');
    return;
  }
  const exists = await db().query('SELECT `id` FROM `redeem_codes` WHERE `code` = ?', [code]);
  if (exists.length > 0) {
    notify(p, 'red', 'GIFTS', 'Dieser Code existiert bereits!');
    return;
  }
  const accountId = p.accountId ?? -1;
  const creatorName = `${c.firstname} ${c.lastname} (${p.accountName ?? ''})`;
  const items = JSON.stringify(parseRewardList(itemsJson, 'item').map((e) => ({ itemID: e.id, amount: e.amount })));
  const vehicles = JSON.stringify(parseRewardList(vehiclesJson, 'vehicle').map((e) => ({ vehicleID: e.id, amount: e.amount })));
  let codeId: number;
  try {
    const res = await db().execute(
      'INSERT INTO `redeem_codes` (`code`, `max_redeems`, `created_by_account_id`, `created_by_name`, `items_json`, `money_hand`, `money_bank`, `vehicles_json`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [code, maxRedemptions, accountId, creatorName, items, moneyHand, moneyBank, vehicles],
    );
    codeId = res.insertId;
  } catch (e) {
    // Bestand: Ausnahme, keine Meldung (z.B. created_by_name ist im Schema DATETIME)
    log.error(`Gift-Code ${code} konnte nicht gespeichert werden`, e);
    return;
  }
  db()
    .execute('INSERT INTO `redeem_log` (`account_id`, `account_name`, `code`, `code_id`) VALUES (?, ?, ?, ?)', [accountId, creatorName, code, codeId])
    .catch((e) => log.error('redeem_log fehlgeschlagen', e));
  logAdmin(p, 'Redeem', `Manager ${creatorName} hat den Gift-Code '${code}' erstellt (ID: ${codeId})`, true);
  notify(p, 'green', 'GIFTS', `Code '${code}' erfolgreich erstellt!`);
  p.triggerEvent('laptop_gifts_codeCreated');
}

export function registerLaptopGifts(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  onClient('laptop_gifts_load', [], withChar((p) => loadGifts(p)));
  onClient('laptop_gifts_codesActive', [], withChar(async (p) => {
    if (can(p, GIFTS_RIGHTS.gifts)) await loadGifts(p);
  }));
  const money = arg.optional(arg.money(0, 1_000_000_000), 0);
  onClient(
    'laptop_gifts_createCode',
    [
      arg.optional(arg.str(255), ''),
      arg.int(-MAX_ID, MAX_ID),
      arg.optional(arg.str(65_536), '[]'),
      money,
      money,
      arg.optional(arg.str(65_536), '[]'),
    ] as const,
    withChar(createCode),
  );
}
