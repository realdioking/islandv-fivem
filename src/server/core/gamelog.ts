import { db } from './db';
import { hooks } from './hooks';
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

/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 13): Tastendrücke werden gepuffert und gesammelt geschrieben
 * (vorher ein INSERT je Tastendruck in den 10er-Pool). Puffer wird spätestens nach 10 s, bei 500 Einträgen sofort,
 * beim geplanten Neustart (serverShutdown) und beim Verlassen eines Spielers geschrieben.
 * Zeitstempel bleibt der des Tastendrucks: `NOW() - INTERVAL <Alter in s> SECOND` (gleiche Uhr/Zeitzone wie der
 * bisherige Spaltenstandard CURRENT_TIMESTAMP). Schlägt der Sammel-INSERT fehl (z. B. Charakter inzwischen gelöscht →
 * Fremdschlüssel), werden die Zeilen einzeln geschrieben – wie bisher scheitert dann nur die betroffene Zeile.
 * Bei einem harten Abbruch des Servers (ohne /restart) können höchstens die letzten 10 s fehlen.
 */
export const KEYPRESS_FLUSH_MS = 10_000;
export const KEYPRESS_MAX_BUFFER = 500;
const keypressBuffer: { characterId: number; key: string; at: number }[] = [];
let keypressTimer: ReturnType<typeof setTimeout> | null = null;

/** Puffer schreiben (gibt erst nach dem Schreiben zurück) */
export async function flushKeypresses(now = Date.now()): Promise<void> {
  if (keypressTimer) clearTimeout(keypressTimer);
  keypressTimer = null;
  if (keypressBuffer.length === 0) return;
  const rows = keypressBuffer.splice(0, keypressBuffer.length);
  const age = (at: number) => Math.max(0, Math.round((now - at) / 1000));
  const one = '(?, ?, NOW() - INTERVAL ? SECOND)';
  const params: (string | number)[] = [];
  for (const r of rows) params.push(r.characterId, r.key, age(r.at));
  try {
    await db().execute(`INSERT INTO \`log_keypresss\` (\`characterID\`, \`pressedKey\`, \`dateTime\`) VALUES ${rows.map(() => one).join(', ')}`, params);
  } catch (e) {
    if (rows.length === 1) return log.error('Log-Eintrag fehlgeschlagen', e);
    log.warn(`Sammel-INSERT log_keypresss (${rows.length} Zeilen) fehlgeschlagen – schreibe einzeln`);
    for (const r of rows) {
      await db()
        .execute(`INSERT INTO \`log_keypresss\` (\`characterID\`, \`pressedKey\`, \`dateTime\`) VALUES ${one}`, [r.characterId, r.key, age(r.at)])
        .catch((err) => log.error('Log-Eintrag fehlgeschlagen', err));
    }
  }
}

const flushSoon = () => void flushKeypresses().catch((e) => log.error('Tastendruck-Puffer nicht geschrieben', e));
hooks.serverShutdown.add('gamelog-keypress', () => flushKeypresses());
hooks.playerLeaving.add('gamelog-keypress', () => {
  if (keypressBuffer.length > 0) flushSoon();
});

/** Für Tests */
export const keypressBufferSize = (): number => keypressBuffer.length;

/** Log.logKeypress(characterID, key) – im Testmodus wird nichts protokolliert (wie im Bestand). Tabelle heißt `log_keypresss`. */
export function logKeypress(characterId: number, key: string, testServer = GetConvar('islandv_testserver', 'false') === 'true', now = Date.now()): void {
  if (testServer) return;
  keypressBuffer.push({ characterId, key, at: now });
  if (keypressBuffer.length >= KEYPRESS_MAX_BUFFER) flushSoon();
  else if (!keypressTimer) keypressTimer = setTimeout(flushSoon, KEYPRESS_FLUSH_MS);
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
  // 15.12.2026: Tabellenname klein wie im Schema (log_vehicleenterexit) – unter Linux/MariaDB sind Tabellennamen groß-/kleinschreibungsabhängig (VPS: ER_NO_SUCH_TABLE)
  fire('INSERT INTO `log_vehicleenterexit` (`characterID`, `vehicleID`, `enter`) VALUES (?, ?, ?)', [characterId, vehicleId, enter ? 1 : 0]);
}

/** Log.logTow */
export function logTow(characterId: number, vehicleId: number): void {
  fire('INSERT INTO `log_tow` (`characterID`, `vehID`) VALUES (?, ?)', [characterId, vehicleId]);
}

/** Log.logFractionActivity (Ein-/Austritt aus einer Fraktion) */
export function logFractionActivity(characterId: number, invite: boolean, fractionId: number): void {
  fire('INSERT INTO `log_fractionactivity` (`characterID`, `invite`, `fractionID`) VALUES (?, ?, ?)', [characterId, invite ? 1 : 0, fractionId]);
}
