import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { MINUTES_S, scaledSetting } from '../core/tuning';
import { every } from '../core/timers';
import { characters, type Character } from './character';

/**
 * Tagesbonus-Zähler (SaveThreads.checkDailyBonus, CharacterHandler.loadDailyBonus): jede Minute Spielzeit −60 s von
 * `characters.dailyBonus`; bei 0 einmalig „Du hast deinen Daily Bonus erhalten!“ und usedDailyBonus = 1. Der Neustart
 * um 2 Uhr setzt alle Zähler auf 10800 s zurück (admin/restart.ts). Die Restzeit sieht der Spieler im Stats-HUD.
 * Im Bestand gibt es außer der Meldung keine Belohnung (OPEN-E10).
 *
 * Abweichung (BUG-132): Der Bestand las und schrieb `WHERE account_id` – mit mehreren Charakteren zählte der erste
 * gefundene Charakter für alle und jeder Online-Charakter des Accounts zog erneut 60 s ab. Hier je Charakter (`id`).
 */
const log = createLogger('dailyBonus');
const STEP = 60;
/** 13.12.2026: benötigte Spielzeit bis zum Tagesbonus (Bestand 10800 s = 180 min; Zurücksetzen beim Neustart, admin/restart.ts) */
export const DAILY_BONUS_SECONDS = scaledSetting('dailyBonus.requiredPlaytime', 'Tagesbonus: benötigte Spielzeit', 'Charakter', MINUTES_S, 10_800, { min: 1, max: 1440 }, 'gilt ab dem nächsten täglichen Zurücksetzen (Neustart)');

/** Höchstzahl Charaktere je Sammel-UPDATE */
const BATCH = 500;

/** Zähler im Speicher um eine Minute senken; true = Charakter muss gespeichert werden */
function step(c: Character): boolean {
  if (!c.loaded || !isConnected(c.player) || c.dailyBonusTime <= 0) return false;
  c.dailyBonusTime = Math.max(0, c.dailyBonusTime - STEP);
  if (c.dailyBonusTime === 0 && !c.usedDailyBonus) {
    c.usedDailyBonus = true;
    notify(c.player, 'green', '', 'Du hast deinen Daily Bonus erhalten!');
  }
  return true;
}

/**
 * Ein Takt für mehrere Charaktere.
 * Gesamtprüfung 13.12.2026 (Performance-Fund 8): vorher ein UPDATE je Spieler nacheinander (200 Spieler = 200
 * UPDATEs/min). Jetzt ein UPDATE je bis zu 500 Charaktere mit CASE je id (Primärschlüssel, WHERE id IN). Gespeicherte
 * Werte, Meldung und Bedingungen unverändert.
 */
export async function dailyBonusTickAll(list: readonly Character[]): Promise<void> {
  const changed = list.filter(step);
  for (let i = 0; i < changed.length; i += BATCH) {
    const chunk = changed.slice(i, i + BATCH);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    const params: number[] = [];
    for (const c of chunk) params.push(c.characterId, c.dailyBonusTime);
    for (const c of chunk) params.push(c.characterId, c.usedDailyBonus ? 1 : 0);
    for (const c of chunk) params.push(c.characterId);
    await db().execute(
      `UPDATE \`characters\` SET \`dailyBonus\` = CASE \`id\` ${cases} ELSE \`dailyBonus\` END, \`usedDailyBonus\` = CASE \`id\` ${cases} ELSE \`usedDailyBonus\` END WHERE \`id\` IN (${chunk.map(() => '?').join(', ')})`,
      params,
    );
  }
}

/** Ein Takt für einen Charakter (nutzt dieselbe Sammelanweisung) */
export async function dailyBonusTick(c: Character): Promise<void> {
  await dailyBonusTickAll([c]);
}

export function registerDailyBonus(): void {
  every('dailyBonus', STEP * 1000, async () => {
    // Gesamtprüfung 13.12.2026: ein Sammel-UPDATE statt einem je Spieler
    await dailyBonusTickAll([...characters.values()]).catch((e) => log.error('Tagesbonus nicht gespeichert', e));
  });
}
