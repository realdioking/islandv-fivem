import { db } from './db';
import { createLogger } from './logger';
import { roundMoney } from '../../shared/math';

/** Objects/Log.cs – nach und nach portiert. Alle Einträge parametrisiert (Bestand: Stringverkettung). */
const log = createLogger('gamelog');

function fire(sql: string, params: (string | number | boolean | null)[]): void {
  db()
    .execute(sql, params)
    .catch((e) => log.error('Log-Eintrag fehlgeschlagen', e));
}

/** Log.logLogin(player, loggedIn) – `name` ist der Account-Benutzername. */
export function logLogin(name: string, loggedIn: boolean): void {
  fire('INSERT INTO `log_login` (`name`, `loggedIn`) VALUES (?, ?)', [name, loggedIn ? 1 : 0]);
}

/** CharacterHandler.bankTransaction / handTransaction → log_money. */
export function logMoney(characterId: number, total: number, amount: number, text: string, isBank: boolean): void {
  fire('INSERT INTO `log_money` (`characterID`, `total`, `amount`, `text`, `isBankTransaction`) VALUES (?, ?, ?, ?, ?)', [
    characterId,
    roundMoney(total),
    roundMoney(amount),
    text,
    isBank ? 1 : 0,
  ]);
}

/** Log.logKeypress(characterID, key) – im Testmodus wird nichts protokolliert (wie im Bestand). Tabelle heißt `log_keypresss`. */
export function logKeypress(characterId: number, key: string, testServer = GetConvar('islandv_testserver', 'false') === 'true'): void {
  if (testServer) return;
  fire('INSERT INTO `log_keypresss` (`characterID`, `pressedKey`) VALUES (?, ?)', [characterId, key]);
}

/** Log.logItemDelete – `iA` ist Charakter-, Fahrzeug- oder Fraktions-ID des Behälters. */
export function logItemDelete(characterId: number, itemId: number, amount: number, iA: number, isPlayer: boolean): void {
  fire('INSERT INTO `log_itemdelete` (`characterID`, `itemID`, `amount`, `iA`, `isPlayer`) VALUES (?, ?, ?, ?, ?)', [characterId, itemId, amount, iA, isPlayer ? 1 : 0]);
}

/** Log.logItemGive */
export function logItemGive(characterId: number, itemId: number, amount: number, givenCharacterId: number): void {
  fire('INSERT INTO `log_itemgive` (`characterID`, `itemID`, `amount`, `givenCharacterID`) VALUES (?, ?, ?, ?)', [characterId, itemId, amount, givenCharacterId]);
}

/** Log.logItemsGiven (Namen statt IDs) */
export function logItemsGiven(characterName: string, itemId: number, amount: number, givenCharacterName: string): void {
  fire('INSERT INTO `log_itemsgiven` (`characterName`, `itemID`, `amount`, `givenCharacterName`) VALUES (?, ?, ?, ?)', [characterName, itemId, amount, givenCharacterName]);
}

/** Log.logItemMove – Inventar-Nummern wie inventory_moveItem, `iaID` = typeID */
export function logItemMove(charId: number, fromInventory: number, toInventory: number, itemId: number, amount: number, iaId: number): void {
  fire('INSERT INTO `log_itemmove` (`charID`, `fromInventory`, `toInventory`, `iaID`, `itemID`, `amount`) VALUES (?, ?, ?, ?, ?, ?)', [charId, fromInventory, toInventory, iaId, itemId, amount]);
}

/** Log.logItemuse */
export function logItemUse(characterId: number, itemId: number): void {
  fire('INSERT INTO `log_itemuse` (`characterID`, `itemID`) VALUES (?, ?)', [characterId, itemId]);
}

/** Log.logAnticheat */
export function logAnticheat(accountId: number, characterId: number, text: string): void {
  fire('INSERT INTO `log_anticheat` (`accID`, `charID`, `text`) VALUES (?, ?, ?)', [accountId, characterId, text]);
}

/** Log.logPackgun */
export function logPackgun(characterId: number, weapon: string): void {
  fire('INSERT INTO `log_packgun` (`characterID`, `weapon`) VALUES (?, ?)', [characterId, weapon]);
}

/** SaveThreads.saveBullets: abgegebene Schüsse je Stunde */
export function logBullets(now: Date, bullets: number): void {
  fire('INSERT INTO `log_bullets` (`day`, `month`, `year`, `hour`, `bullets`) VALUES (?, ?, ?, ?, ?)', [now.getDate(), now.getMonth() + 1, now.getFullYear(), now.getHours(), bullets]);
}

/** Log.logDeath */
export function logDeath(characterId: number, otherId: number, text: string): void {
  fire('INSERT INTO `log_death` (`characterID`, `otherID`, `text`) VALUES (?, ?, ?)', [characterId, otherId, text]);
}

/** Log.logVehicleEnterExit (BUG-49: der Bestand protokollierte auch das Aussteigen als enter = true) */
export function logVehicleEnterExit(characterId: number, vehicleId: number, enter: boolean): void {
  fire('INSERT INTO `log_vehicleEnterExit` (`characterID`, `vehicleID`, `enter`) VALUES (?, ?, ?)', [characterId, vehicleId, enter ? 1 : 0]);
}

/** Log.logTow */
export function logTow(characterId: number, vehicleId: number): void {
  fire('INSERT INTO `log_tow` (`characterID`, `vehID`) VALUES (?, ?)', [characterId, vehicleId]);
}

/** Log.logFractionActivity (Ein-/Austritt aus einer Fraktion) */
export function logFractionActivity(characterId: number, invite: boolean, fractionId: number): void {
  fire('INSERT INTO `log_fractionactivity` (`characterID`, `invite`, `fractionID`) VALUES (?, ?, ?)', [characterId, invite ? 1 : 0, fractionId]);
}
