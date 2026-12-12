import type { Character } from '../character/character';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { itemDef } from '../inventory/catalog';
import { spawnVehicleFromDb } from '../vehicles/index';

/**
 * ECO-09 Redeem-Codes (Handler/Redeem/RedeemHandler.cs, ChatEvent /redeem). Codes legt das Team im Laptop an
 * (PLY-11, laptop/gifts.ts). Einlösen: Items, Hand-/Bankgeld, Fahrzeuge (Garage 6; das erste wird an der Position
 * des Spielers ausgeparkt und er wird hineingesetzt), je Account einmal, insgesamt höchstens max_redeems Mal.
 *
 * Abweichungen:
 * - BUG-96: Die Prüfung „schon eingelöst“ fragte `SELECT id FROM redeem_redemptions` – die Tabelle hat keine Spalte
 *   `id`, die Abfrage scheiterte und die Prüfung fiel weg: Ein Account konnte denselben Code beliebig oft einlösen
 *   (bis max_redeems). Außerdem ist `character_name` im Schema FLOAT; das Speichern der Einlösung scheiterte im
 *   strikten Modus. Port: Prüfung über code_id/account_id, Migration V011 stellt die Spalte auf Text um.
 * - SEC-70: Zwei gleichzeitige Einlösungen konnten max_redeems überschreiten (erst prüfen, später zählen). Port:
 *   Zähler wird atomar erhöht (nur wenn noch Platz ist), erst danach gibt es die Belohnung; je Account läuft nur eine
 *   Einlösung gleichzeitig.
 * - Unbekannte Item-IDs werden übersprungen (Bestand: addItem mit unbekannter ID).
 */
const log = createLogger('redeem');
const GARAGE_ID = 6;
const running = new Set<number>();

interface Entry {
  id: number;
  amount: number;
}
export function parseEntries(json: unknown, idKeys: readonly string[]): Entry[] {
  let list: unknown;
  try {
    list = JSON.parse(String(json ?? '[]'));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: Entry[] = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const id = Number(idKeys.map((k) => o[k]).find((v) => v !== undefined) ?? 0);
    const amount = o.amount === undefined ? 1 : Number(o.amount);
    if (Number.isInteger(id) && id > 0 && Number.isInteger(amount) && amount > 0) out.push({ id, amount });
  }
  return out;
}

export async function redeemCode(p: IvPlayer, c: Character, raw: string): Promise<void> {
  const code = raw.trim().toUpperCase();
  if (!code) {
    notify(p, 'red', 'Redeem', 'Benutzung: /redeem [CODE]');
    return;
  }
  if (running.has(c.accountId)) return;
  running.add(c.accountId);
  try {
    const [row] = await db().query('SELECT `id`, `max_redeems`, `current_redeems`, `items_json`, `money_hand`, `money_bank`, `vehicles_json` FROM `redeem_codes` WHERE `code` = ?', [code]);
    if (!row) {
      notify(p, 'red', 'Redeem', 'Dieser Code existiert nicht!');
      return;
    }
    const codeId = Number(row.id);
    if (Number(row.current_redeems ?? 0) >= Number(row.max_redeems ?? 0)) {
      notify(p, 'red', 'Redeem', 'Dieser Code wurde bereits vollständig eingelöst!');
      return;
    }
    const done = await db().query('SELECT 1 FROM `redeem_redemptions` WHERE `code_id` = ? AND `account_id` = ? LIMIT 1', [codeId, c.accountId]);
    if (done.length > 0) {
      notify(p, 'red', 'Redeem', 'Du hast diesen Code bereits eingelöst!');
      return;
    }
    // SEC-70: Platz atomar reservieren
    const upd = await db().execute('UPDATE `redeem_codes` SET `current_redeems` = `current_redeems` + 1 WHERE `id` = ? AND `current_redeems` < `max_redeems`', [codeId]);
    if (upd.affectedRows === 0) {
      notify(p, 'red', 'Redeem', 'Dieser Code wurde bereits vollständig eingelöst!');
      return;
    }
    await db().execute('INSERT INTO `redeem_redemptions` (`code_id`, `account_id`, `character_id`, `character_name`) VALUES (?, ?, ?, ?)', [
      codeId,
      c.accountId,
      c.characterId,
      `${c.firstname} ${c.lastname}`,
    ]);

    for (const it of parseEntries(row.items_json, ['itemID', 'itemId'])) {
      if (itemDef(it.id)) c.inv.addItem(it.id, it.amount);
      else log.warn(`Code ${codeId}: unbekanntes Item ${it.id} übersprungen`);
    }
    const hand = Number(row.money_hand ?? 0);
    const bank = Number(row.money_bank ?? 0);
    if (Number.isFinite(hand) && hand > 0) c.handTransaction('Gift-Code eingelöst', hand);
    if (Number.isFinite(bank) && bank > 0) c.bankTransaction('Gift-Code eingelöst', bank);

    const pos = p.position;
    const at = { x: pos.x, y: pos.y, z: pos.z, r: p.heading };
    let first: number | null = null;
    for (const v of parseEntries(row.vehicles_json, ['vehicleID', 'vehicleId'])) {
      for (let i = 0; i < v.amount; i++) {
        const spawnNow = first === null;
        const res = await db().execute(
          'INSERT INTO `character_vehicles` (`vehicleID`, `ownerCharacterID`, `numberPlate`, `x`, `y`, `z`, `r`, `inGarage`, `garageID`, `fuel`, `towed`, `alarm`, `gps`, `tuning`) VALUES (?, ?, \'\', ?, ?, ?, ?, ?, ?, 15.00, 0, 1, 1, 0)',
          [v.id, c.characterId, at.x, at.y, at.z, at.r, spawnNow ? 0 : 1, GARAGE_ID],
        );
        if (spawnNow) first = res.insertId;
      }
    }
    notify(p, 'green', 'Redeem', 'Code erfolgreich eingelöst!');
    if (first !== null) {
      try {
        const veh = await spawnVehicleFromDb(db(), first, at);
        if (veh) setTimeout(() => isConnected(p) && veh.exists() && (p.markServerMove(), SetPedIntoVehicle(p.ped, veh.entity, -1)), 600);
      } catch (e) {
        log.error('Fahrzeug spawnen', e);
      }
    }
  } catch (e) {
    log.error(`Einlösen fehlgeschlagen (${code})`, e);
    notify(p, 'red', 'Redeem', 'Ein Fehler ist aufgetreten. Bitte Support kontaktieren.');
  } finally {
    running.delete(c.accountId);
  }
}

export function registerRedeem(): void {
  command('/redeem', ({ p, c, words }) => {
    if (words.length < 2) {
      notify(p, 'red', 'Redeem', 'Benutzung: /redeem [CODE]');
      return;
    }
    return redeemCode(p, c, words.slice(1).join(' '));
  });
}
