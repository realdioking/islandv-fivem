import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { characters, type Character } from './character';

/**
 * Zeitgeber aus Load/SaveThreads.cs (gestartet in Main.cs):
 * - changePlayerStates (60 s, nur außerhalb des Testservers): Hunger und Durst −1, alle 3 min Schaden bei leerem
 *   Magen/Durst (je 5, nicht unter 20 HP), danach stats_setHealthLevel / stats_setTrainingLevel.
 * - checkUnreadEmails (5 min): Hinweis auf ungelesene E-Mails.
 * - changePlayerTraining (1 h): Trainingsstand −10.
 * Häftlinge und Spieler mit Ped-Modell werden überall übersprungen (wie im Bestand).
 *
 * Unterschiede zum Bestand (mit Grund):
 * - BUG-85: changePlayerTraining brach bei einem Spieler mit Stand 100 mit `return` die ganze Runde ab und startete sich
 *   nie wieder (der Selbstaufruf stand hinter der Schleife). Werte über 100 (Fitnessstudio, max. 125) fielen unter 100
 *   und liefen ins Negative. Jetzt: nur Werte über 100 sinken, höchstens bis 100.
 * - Der Tod durch Hunger (`health <= 0` → setDeath) war unerreichbar (Schaden stoppt bei 20 HP) und entfällt.
 * - SQL parametrisiert.
 */
const log = createLogger('states');
const DAMAGE_INTERVAL_MS = 3 * 60_000;
const lastDamage = new WeakMap<Character, number>();

const skip = (c: Character) => !c.online || !c.loaded || c.inPrison || c.pedId !== 0;

/** Eine Minute für einen Charakter (changePlayerStates) */
export function stateTick(c: Character, now = Date.now()): void {
  if (skip(c)) return;
  if (!c.aduty) {
    if (!c.cooldownDrink && c.thirstLevel > 0) c.thirstLevel--;
    if (!c.cooldownEat && c.foodLevel > 0) c.foodLevel--;
  }
  if (!c.dead && !c.aduty) {
    // Bestand: Zeitstempel beim ersten Mal auf „vor 3 Minuten“ → erster Schaden sofort möglich
    const last = lastDamage.get(c) ?? now - DAMAGE_INTERVAL_MS;
    if (now - last >= DAMAGE_INTERVAL_MS) {
      let missing = 0;
      if (c.foodLevel <= 0) missing += 5;
      if (c.thirstLevel <= 0) missing += 5;
      if (missing > 0 && c.health > 20) {
        const health = Math.max(20, c.health - missing);
        c.health = health;
        c.player.setHealth(health);
        lastDamage.set(c, now);
      }
    }
  }
  c.player.triggerEvent('stats_setHealthLevel', c.foodLevel, c.thirstLevel);
  c.player.triggerEvent('stats_setTrainingLevel', c.trainingLevel);
}

/** checkUnreadEmails für einen Charakter */
export async function emailTick(c: Character): Promise<void> {
  if (skip(c) || c.dead) return;
  const rows = await db().query('SELECT COUNT(*) AS `count` FROM `character_emails` WHERE `character_id` = ? AND `read` = 0', [c.characterId]);
  const unread = Number(rows[0]?.count ?? 0);
  if (unread > 0) notify(c.player, 'blue', 'E-Mail', `Sie haben ${unread} ungelesene E-Mail(s)!`);
}

/** changePlayerTraining für einen Charakter */
export async function trainingTick(c: Character): Promise<void> {
  if (skip(c) || c.aduty || c.trainingLevel <= 100) return;
  c.trainingLevel = Math.max(100, c.trainingLevel - 10);
  c.player.triggerEvent('updatePlayerTraining', c.trainingLevel);
  await db().execute('UPDATE `characters` SET `trainingLevel` = ? WHERE `id` = ?', [c.trainingLevel, c.characterId]);
}

export function registerPlayerStates(): void {
  if (!loadConfig().testServer) {
    every('playerStates', 60_000, () => {
      for (const c of [...characters.values()]) stateTick(c);
    });
  } else log.info('Testserver: Hunger und Durst sinken nicht (wie im Bestand)');
  every('unreadEmails', 5 * 60_000, async () => {
    for (const c of [...characters.values()]) await emailTick(c).catch((e) => log.error('E-Mail-Prüfung fehlgeschlagen', e));
  });
  every('playerTraining', 60 * 60_000, async () => {
    for (const c of [...characters.values()]) await trainingTick(c).catch((e) => log.error('Training nicht gespeichert', e));
  });
}
