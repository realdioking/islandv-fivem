import { characters } from '../character/character';
import { leavePlayer } from '../character/lifecycle';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players } from '../core/player';
import { setAllLightsDelayed } from '../core/lights';
import { world } from '../core/world';

/**
 * ChatEvent.restartTime / timer (/restart). Minütlicher Countdown, danach:
 * Verbindungen sperren → Charaktere speichern und austragen → serverShutdown-Hooks (Fahrzeuge)
 * → alle kicken → nach 5 s Server beenden (txAdmin startet ihn neu; Bestand: Environment.Exit(0)).
 */
const log = createLogger('restart');
let timer = 5;
let handle: ReturnType<typeof setTimeout> | null = null;
/** Var.restartMode: nur der automatische Restart setzt es (Verarbeiter/Herstellung gesperrt). */
let restartModeFlag = false;
export const restartMode = (): boolean => restartModeFlag;

export function restartMinutesLeft(): number {
  return timer;
}

/** Bestand: jeder /restart startete eine weitere Kette; hier ersetzt ein neuer Aufruf den laufenden Countdown (BUG-18). */
export function scheduleRestart(minutes: number, quit: () => void = () => ExecuteCommand('quit "Serverrestart"')): void {
  timer = minutes;
  if (handle) clearTimeout(handle);
  const tick = async (): Promise<void> => {
    timer--;
    if (timer <= 0) {
      handle = null;
      world.allowConnect = false;
      // 12.12.2026: wie beim normalen Verlassen zuerst die Verlassen-Hooks (Leitstelle, Anrufe, Fahrzeuge …), dann speichern
      for (const p of players.all()) if (p.accountId !== null) await leavePlayer(p, p.accountId);
      // übrige Charaktere ohne passende Verbindung wie bisher speichern
      for (const [accId, c] of [...characters.entries()]) {
        c.online = false;
        try {
          await c.saveStats(db());
        } catch (e) {
          log.error(`Speichern von Charakter ${c.characterId} fehlgeschlagen`, e);
        }
        characters.delete(accId);
      }
      const now = new Date();
      if (now.getHours() >= 2 && now.getHours() < 3) {
        // Bestand: täglicher Bonus wird beim Restart um 2 Uhr zurückgesetzt
        await db().execute('UPDATE characters SET dailyBonus = 10800, usedDailyBonus = 0', []).catch((e: unknown) => log.error('dailyBonus zurücksetzen fehlgeschlagen', e));
      }
      await hooks.serverShutdown.run();
      for (const p of players.all()) notify(p, 'DeepPink', 'Restart', 'Der Server wird neugestartet!', 15);
      for (const p of players.all()) p.kick('Serverrestart!');
      setTimeout(() => {
        log.info('Server beendet sich jetzt für den Restart...');
        quit();
      }, 5000);
      return;
    }
    for (const p of players.all()) notify(p, 'DeepPink', 'Restart', `Der Server wird in ${timer} Minuten neugestartet!`, 15);
    handle = setTimeout(() => void tick(), 60_000);
  };
  handle = setTimeout(() => void tick(), 60_000);
}

/**
 * SaveThreads.checkRestart: alle 55 s; um 12:00 und 02:00 startet ein 5-Minuten-Restart und setzt restartMode.
 * Abschaltbar mit set islandv_autorestart false (z. B. lokaler Testserver ohne txAdmin, der nach dem Beenden nicht neu startet).
 * Wie im Bestand schalten sich dabei die Lichtgruppen gestaffelt ab (LightControl.setAllLightsDelayed(true, 15250)).
 */
export function registerAutoRestart(now: () => Date = () => new Date()): void {
  if (GetConvar('islandv_autorestart', 'true') !== 'true') return;
  setInterval(() => {
    const d = now();
    if (((d.getHours() === 12 && d.getMinutes() === 0) || (d.getHours() === 2 && d.getMinutes() === 0)) && !restartModeFlag) {
      restartModeFlag = true;
      setAllLightsDelayed(true, 15250);
      scheduleRestart(5);
    }
  }, 55_000);
}
/** Für Tests */
export function setRestartModeForTests(v: boolean): void {
  restartModeFlag = v;
}
