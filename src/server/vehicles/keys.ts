import { selfBlocked } from '../core/self-target';
import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { vehicleById } from './vehicle';

/**
 * VEH-05 Schlüssel (Objects/KeySystem.cs, RemoteEvent/KeySystem/KeySystemEvent.cs, MenuPlayerEvent.menu_ped_giveKey,
 * InventoryEvent.inventory_open_keymenu): Fenster 1 Fahrzeuge, 2 Häuser, 3 Lager.
 *
 * SEC-46: keySystem_giveKey prüfte weder, ob dem Gebenden das Fahrzeug/Haus/Lager gehört, noch wer der Empfänger ist
 * (Konto-ID vom Client, ohne Nähe). Jeder konnte sich selbst oder anderen Schlüssel zu beliebigen Fahrzeugen, Häusern
 * und Lagern geben. Jetzt: nur eigene Objekte, Empfänger ist die über das Personenmenü gewählte Person in Reichweite.
 * BUG-58: Schlüssel gab es nur für ausgeparkte Fahrzeuge (Var.vehicles), obwohl das Fenster alle eigenen listet.
 */
const GIVE_RANGE = 5;
type Window = 1 | 2 | 3;

/** Hausbesitz prüft das Haussystem (WRL-01); ohne es zählt ownHouse wie im Bestand. */
type HouseOwnerCheck = (c: Character, houseId: number) => boolean;
let houseOwner: HouseOwnerCheck = (c, id) => c.ownHouse > 0 && c.ownHouse === id;
export function setHouseOwnerCheck(fn: HouseOwnerCheck): void {
  houseOwner = fn;
}

/** Häuser/Lager halten ihre Schlüssel im Speicher (WRL) – sie hängen sich hier ein, um Änderungen zu übernehmen. */
type KeyListener = (window: Window, id: number, characterId: number, has: boolean) => void;
const listeners: KeyListener[] = [];
export function onKeyChanged(fn: KeyListener): void {
  listeners.push(fn);
}
function changed(window: Window, id: number, characterId: number, has: boolean): void {
  if (window === 1) {
    const v = vehicleById(id);
    if (v) {
      if (has) v.keys.add(characterId);
      else v.keys.delete(characterId);
    }
  }
  for (const fn of listeners) fn(window, id, characterId, has);
}

interface KeyEntry {
  id: number;
  displayName: string;
  plate?: string;
}
export async function keyWindowData(c: Character, give: boolean): Promise<{ giveKey: boolean; vehicleKeys: KeyEntry[]; houseKeys: KeyEntry[]; storageKeys: KeyEntry[] }> {
  const q = db();
  const vehSql =
    'SELECT cv.`id`, cv.`numberPlate`, v.`displayName` FROM `character_vehicles` cv INNER JOIN `vehicles` v ON v.`id` = cv.`vehicleID` ';
  const veh = give
    ? await q.query(`${vehSql}WHERE cv.\`ownerCharacterID\` = ?`, [c.characterId])
    : await q.query(`${vehSql}INNER JOIN \`vehicle_key\` k ON k.\`vehicleID\` = cv.\`id\` WHERE k.\`characterID\` = ?`, [c.characterId]);
  const vehicleKeys = veh.map((r) => ({ id: Number(r.id), plate: String(r.numberPlate ?? ''), displayName: String(r.displayName ?? '') }));
  let houseKeys: KeyEntry[];
  let storageKeys: KeyEntry[];
  if (give) {
    houseKeys = c.ownHouse > 0 && houseOwner(c, c.ownHouse) ? [{ id: c.ownHouse, displayName: `Hausnummer ${c.ownHouse}` }] : [];
    storageKeys = (await q.query('SELECT `id` FROM `storage` WHERE `ownerCharacterID` = ?', [c.characterId])).map((r) => ({ id: Number(r.id), displayName: `Lagernummer ${r.id}` }));
  } else {
    houseKeys = (await q.query('SELECT `houseID` FROM `house_key` WHERE `characterID` = ?', [c.characterId])).map((r) => ({ id: Number(r.houseID), displayName: `Hausnummer ${r.houseID}` }));
    storageKeys = (await q.query('SELECT `storageID` FROM `storage_key` WHERE `characterID` = ?', [c.characterId])).map((r) => ({ id: Number(r.storageID), displayName: `Lagernummer ${r.storageID}` }));
  }
  return { giveKey: give, vehicleKeys, houseKeys, storageKeys };
}

/** Empfänger je Gebendem (aus dem Personenmenü) */
const targets = new Map<number, number>();
export async function openKeyWindow(p: IvPlayer, c: Character, give: boolean, targetAccountId = 0): Promise<void> {
  if (give) targets.set(c.accountId, targetAccountId);
  p.triggerEvent('window_show', 'KeySystem', JSON.stringify(await keyWindowData(c, give)));
  p.triggerEvent('mouse_set', true);
}

const TABLES: Record<Window, { table: string; col: string }> = {
  1: { table: 'vehicle_key', col: 'vehicleID' },
  2: { table: 'house_key', col: 'houseID' },
  3: { table: 'storage_key', col: 'storageID' },
};
async function owns(c: Character, window: Window, id: number): Promise<boolean> {
  if (window === 2) return houseOwner(c, id);
  const sql = window === 1 ? 'SELECT 1 FROM `character_vehicles` WHERE `id` = ? AND `ownerCharacterID` = ?' : 'SELECT 1 FROM `storage` WHERE `id` = ? AND `ownerCharacterID` = ?';
  return (await db().query(sql, [id, c.characterId])).length > 0;
}

export async function giveKey(p: IvPlayer, c: Character, accId: number, window: Window, id: number): Promise<void> {
  const target = characters.get(accId);
  // 13.12.2026: Testserver – Schlüssel an sich selbst (core/self-target.ts); INSERT IGNORE verhindert Doppelte
  if (!target || selfBlocked(target, c) || targets.get(c.accountId) !== accId) return;
  if (p.distanceTo(target.player.position) > GIVE_RANGE) return;
  if (!(await owns(c, window, id))) return;
  const t = TABLES[window];
  const res = await db().execute(`INSERT IGNORE INTO \`${t.table}\` (\`${t.col}\`, \`characterID\`) VALUES (?, ?)`, [id, target.characterId]);
  if (res.affectedRows === 0) return; // hat schon einen Schlüssel – Bestand: keine Meldung
  changed(window, id, target.characterId, true);
  notify(p, 'green', 'Schlüssel', 'Du hast den Schlüssel übergeben');
  notify(target.player, 'green', 'Schlüssel', 'Du hast einen Schlüssel erhalten!');
}

export async function dropKey(p: IvPlayer, c: Character, window: Window, id: number): Promise<void> {
  const t = TABLES[window];
  const res = await db().execute(`DELETE FROM \`${t.table}\` WHERE \`${t.col}\` = ? AND \`characterID\` = ?`, [id, c.characterId]);
  if (res.affectedRows === 0) return;
  changed(window, id, c.characterId, false);
  notify(p, 'green', 'Schlüssel', 'Du hast den Schlüssel weggeworfen');
}

export function registerKeys(): void {
  // Audit 12.12.2026: Schlüssel-Ziel beim Verlassen vergessen (Map wuchs sonst unbegrenzt)
  hooks.playerLeaving.add('vehicleKeys', (p) => {
    const c = characterOf(p);
    if (c) targets.delete(c.accountId);
  });
  onClient('menu_ped_giveKey', [arg.optional(arg.int(), 0)] as const, async (p, accId: number) => {
    const c = characterOf(p);
    if (c) await openKeyWindow(p, c, true, accId);
  });
  onClient('inventory_open_keymenu', [], async (p) => {
    const c = characterOf(p);
    if (!c) return;
    p.triggerEvent('window_close', 'Inventory');
    await openKeyWindow(p, c, false);
  });
  onClient('keySystem_giveKey', [arg.int(), arg.int(1, 3), arg.int()] as const, async (p, accId: number, window: number, id: number) => {
    const c = characterOf(p);
    if (c) await giveKey(p, c, accId, window as Window, id);
  });
  onClient('keySystem_dropKey', [arg.int(1, 3), arg.int()] as const, async (p, window: number, id: number) => {
    const c = characterOf(p);
    if (c) await dropKey(p, c, window as Window, id);
  });
}

/** Für Tests */
export const clearKeyTargets = () => targets.clear();
