import { characters } from '../character/character';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players } from '../core/player';
import { world } from '../core/world';

/**
 * ChatEvent.restartTime / timer (/restart). Minütlicher Countdown, danach:
 * Verbindungen sperren → Charaktere speichern und austragen → serverShutdown-Hooks (Fahrzeuge)
 * → alle kicken → nach 5 s Server beenden (txAdmin startet ihn neu; Bestand: Environment.Exit(0)).
 */
const log = createLogger('restart');
let timer = 5;
let handle: ReturnType<typeof setTimeout> | null = null;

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
      for (const [accId, c] of [...characters.entries()]) {
        c.online = false;
        try {
          await c.saveStats(db());
        } catch (e) {
          log.error(`Speichern von Charakter ${c.characterId} fehlgeschlagen`, e);
        }
        characters.delete(accId);
      }
      await hooks.serverShutdown.run();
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
