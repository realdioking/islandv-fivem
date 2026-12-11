import { db } from './db';
import { createLogger } from './logger';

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
    Math.round(total * 100) / 100,
    Math.round(amount * 100) / 100,
    text,
    isBank ? 1 : 0,
  ]);
}

/** Log.logKeypress(characterID, key) – im Testmodus wird nichts protokolliert (wie im Bestand). Tabelle heißt `log_keypresss`. */
export function logKeypress(characterId: number, key: string, testServer = GetConvar('islandv_testserver', 'false') === 'true'): void {
  if (testServer) return;
  fire('INSERT INTO `log_keypresss` (`characterID`, `pressedKey`) VALUES (?, ?)', [characterId, key]);
}
