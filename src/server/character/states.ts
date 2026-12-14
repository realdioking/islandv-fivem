import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, scaledSetting } from '../core/tuning';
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
/** 13.12.2026: Hunger-/Durstschaden und Trainingsabbau live über /settings (Standard = Bestand) */
const CATEGORY = 'Charakter';
const damageIntervalMs = scaledSetting('character.hungerDamageInterval', 'Hunger/Durst: Schaden höchstens alle', CATEGORY, MINUTES_MS, DAMAGE_INTERVAL_MS, { min: 1, max: 60 });
const S_HUNGER_DAMAGE = defineSetting({ key: 'character.hungerDamage', label: 'Hunger/Durst: Schaden je leerem Bedürfnis (HP)', category: CATEGORY, type: 'int', default: 5, min: 0, max: 50, hint: '0 = aus; nie unter 20 HP' });
const S_TRAINING_DECAY = defineSetting({ key: 'character.trainingDecayPerHour', label: 'Training: Abbau über 100 % je Stunde (Punkte)', category: CATEGORY, type: 'int', default: 10, min: 0, max: 100, hint: '0 = kein Abbau' });
const lastDamage = new WeakMap<Character, number>();

const skip = (c: Character) => !c.online || !c.loaded || c.inPrison || c.pedId !== 0;

/** Eine Minute für einen Charakter (changePlayerStates) */
export function stateTick(c: Character, now = Date.now()): void {
  if (skip(c)) return;
  if (!c.aduty) {
    // Gesamtprüfung 13.12.2026: Abklingzeit per Zeitstempel (character.ts cooldownEatUntil/cooldownDrinkUntil)
    if (now >= c.cooldownDrinkUntil && c.thirstLevel > 0) c.thirstLevel--;
    if (now >= c.cooldownEatUntil && c.foodLevel > 0) c.foodLevel--;
  }
  if (!c.dead && !c.aduty) {
    // Bestand: Zeitstempel beim ersten Mal auf „vor 3 Minuten“ → erster Schaden sofort möglich
    const interval = damageIntervalMs();
    const last = lastDamage.get(c) ?? now - interval;
    if (now - last >= interval) {
      const dmg = S_HUNGER_DAMAGE.get();
      let missing = 0;
      if (c.foodLevel <= 0) missing += dmg;
      if (c.thirstLevel <= 0) missing += dmg;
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

/** Höchstzahl Charakter-IDs je Sammelabfrage (Platzhalterliste bleibt klein, ein Durchlauf ≈ 1 Abfrage bei 200 Spielern) */
const EMAIL_BATCH = 500;

/**
 * checkUnreadEmails für mehrere Charaktere.
 * Gesamtprüfung 13.12.2026 (Performance-Fund 1): vorher eine COUNT-Abfrage je Spieler nacheinander (200 Spieler =
 * 200 Abfragen je 5 min). Jetzt eine gebündelte Abfrage je bis zu 500 Charaktere (IN + GROUP BY, Index V077
 * idx_emails_char_read). Hinweistext, Bedingungen (nicht tot, nicht im Knast, kein Ped) und Takt unverändert.
 * Status wird erst nach der Abfrage erneut geprüft, damit zwischenzeitlich Verstorbene/Ausgeloggte keinen Hinweis erhalten.
 */
export async function emailTickAll(list: readonly Character[]): Promise<void> {
  const due = list.filter((c) => !skip(c) && !c.dead);
  for (let i = 0; i < due.length; i += EMAIL_BATCH) {
    const chunk = due.slice(i, i + EMAIL_BATCH);
    const ids = chunk.map((c) => c.characterId);
    const rows = await db().query(
      `SELECT \`character_id\`, COUNT(*) AS \`count\` FROM \`character_emails\` WHERE \`character_id\` IN (${ids.map(() => '?').join(', ')}) AND \`read\` = 0 GROUP BY \`character_id\``,
      ids,
    );
    const counts = new Map<number, number>();
    for (const r of rows) counts.set(Number(r.character_id), Number(r.count ?? 0));
    for (const c of chunk) {
      const unread = counts.get(c.characterId) ?? 0;
      if (unread > 0 && !skip(c) && !c.dead) notify(c.player, 'blue', 'E-Mail', `Sie haben ${unread} ungelesene E-Mail(s)!`);
    }
  }
}

/** checkUnreadEmails für einen Charakter (Einzelaufruf, nutzt dieselbe Sammelabfrage) */
export async function emailTick(c: Character): Promise<void> {
  await emailTickAll([c]);
}

/** changePlayerTraining für einen Charakter */
export async function trainingTick(c: Character): Promise<void> {
  if (skip(c) || c.aduty || c.trainingLevel <= 100) return;
  const decay = S_TRAINING_DECAY.get();
  if (decay <= 0) return;
  c.trainingLevel = Math.max(100, c.trainingLevel - decay);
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
    // Gesamtprüfung 13.12.2026: eine Sammelabfrage statt einer Abfrage je Spieler
    await emailTickAll([...characters.values()]).catch((e) => log.error('E-Mail-Prüfung fehlgeschlagen', e));
  });
  every('playerTraining', 60 * 60_000, async () => {
    for (const c of [...characters.values()]) await trainingTick(c).catch((e) => log.error('Training nicht gespeichert', e));
  });
}
