import { characters } from '../character/character';
import { leavePlayer } from '../character/lifecycle';
import { db } from '../core/db';
import { runLimited, ShutdownGuard } from '../core/concurrency';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { players } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { DAILY_BONUS_SECONDS } from '../character/daily-bonus';
import { setAllLightsDelayed } from '../core/lights';
import { world } from '../core/world';

/**
 * ChatEvent.restartTime / timer (/restart). Minütlicher Countdown, danach:
 * Verbindungen sperren → Charaktere speichern und austragen → serverShutdown-Hooks (Fahrzeuge)
 * → alle kicken → nach 5 s Server beenden (txAdmin startet ihn neu; Bestand: Environment.Exit(0)).
 */
const log = createLogger('restart');
let timer = 5;

/* 13.12.2026: automatischer Neustart live über /settings (Standard wie bisher 12:00 und 02:00, 5 Minuten Countdown) */
const CATEGORY = 'Server';
export const RESTART_SETTINGS = {
  firstHour: defineSetting({ key: 'restart.firstHour', label: 'Automatischer Neustart 1: Stunde', category: CATEGORY, type: 'int', default: 12, min: 0, max: 23, hint: 'Serverzeit, jeweils zur vollen Stunde' }),
  secondHour: defineSetting({ key: 'restart.secondHour', label: 'Automatischer Neustart 2: Stunde', category: CATEGORY, type: 'int', default: 2, min: 0, max: 23, hint: 'Serverzeit; ein Neustart in dieser Stunde setzt den Tagesbonus zurück' }),
  countdownMinutes: defineSetting({ key: 'restart.autoCountdownMinutes', label: 'Automatischer Neustart: Vorwarnzeit (Minuten)', category: CATEGORY, type: 'int', default: 5, min: 1, max: 30, hint: 'Erinnerung (rote Ankündigung) und Countdown so viele Minuten vor der vollen Stunde' }),
  announceMinutes: defineSetting({ key: 'restart.autoAnnounceMinutes', label: 'Automatischer Neustart: erste Ankündigung (Minuten vorher)', category: CATEGORY, type: 'int', default: 30, min: 0, max: 180, hint: 'Rote Ankündigung an alle; 0 = keine (nur die Erinnerung zur Vorwarnzeit)' }),
};

/** RESTART2 18.12.2026 (Betreiber: „neustart soll mit announce angekündigt werden in rot“): Farbe der Ankündigungen */
export const RESTART_ANNOUNCE_COLOR = '#c62828';
const pad2 = (n: number) => String(n).padStart(2, '0');
/** Uhrzeit des Neustarts in Minuten ab jetzt, z. B. „12:00“ */
export function restartClock(minutes: number, now: Date = new Date()): string {
  const at = new Date(now.getTime() + minutes * 60_000);
  return `${pad2(at.getHours())}:${pad2(at.getMinutes())}`;
}
/** Minuten bis zur nächsten vollen Stunde `hour` (0 = genau jetzt) */
export function minutesUntilHour(hour: number, d: Date): number {
  return (((hour * 60 - (d.getHours() * 60 + d.getMinutes())) % 1440) + 1440) % 1440;
}
let handle: ReturnType<typeof setTimeout> | null = null;
/** Var.restartMode: nur der automatische Restart setzt es (Verarbeiter/Herstellung gesperrt). */
let restartModeFlag = false;
export const restartMode = (): boolean => restartModeFlag;

export function restartMinutesLeft(): number {
  return timer;
}

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 1 HOCH): Neustart speicherte alle Spieler streng nacheinander ohne Zeitgrenze;
 * bei einer DB-Störung wartete jeder Spieler einzeln seine Wiederholungen ab (200 Spieler ≈ 13 min, txAdmin bricht ab).
 * Jetzt: höchstens RESTART_SAVE_CONCURRENCY Spieler gleichzeitig (Pool 10, core/db.ts), Gesamtfrist
 * RESTART_SAVE_DEADLINE_MS, DB-Ausfall wird einmal global geprüft (ShutdownGuard) und bricht dann ab. Je Spieler bleibt
 * die Reihenfolge Verlassen-Hooks → Speichern → Austragen (leavePlayer). Nicht gespeicherte Charaktere stehen im Log.
 */
export const RESTART_SAVE_CONCURRENCY = 8;
export const RESTART_SAVE_DEADLINE_MS = 60_000;

export async function saveAllForRestart(): Promise<{ aborted: boolean; timedOut: boolean; unsaved: number[] }> {
  const guard = new ShutdownGuard('Neustart');
  const started = Date.now();
  // 12.12.2026: wie beim normalen Verlassen zuerst die Verlassen-Hooks (Leitstelle, Anrufe, Fahrzeuge …), dann speichern
  const leaving = players.all().filter((p) => p.accountId !== null);
  const r1 = await runLimited(leaving, RESTART_SAVE_CONCURRENCY, (p) => leavePlayer(p, p.accountId!, guard), {
    deadlineMs: RESTART_SAVE_DEADLINE_MS,
    shouldStop: () => guard.aborted,
  });
  let timedOut = r1.timedOut;
  // übrige Charaktere ohne passende Verbindung wie bisher speichern (nur, solange DB und Frist es zulassen)
  if (!guard.aborted && !timedOut) {
    const rest = [...characters.entries()];
    const left = Math.max(0, RESTART_SAVE_DEADLINE_MS - (Date.now() - started));
    const r2 = await runLimited(
      rest,
      RESTART_SAVE_CONCURRENCY,
      async ([accId, c]) => {
        c.online = false;
        try {
          await c.saveStats(db());
        } catch (e) {
          log.error(`Speichern von Charakter ${c.characterId} fehlgeschlagen`, e);
          await guard.dbReachable();
        }
        characters.delete(accId);
      },
      { deadlineMs: left, shouldStop: () => guard.aborted },
    );
    timedOut = r2.timedOut;
  }
  // Was jetzt noch eingetragen ist, wurde nicht (fertig) gespeichert
  const unsaved = [...characters.values()].map((c) => c.characterId);
  if (guard.aborted || timedOut || unsaved.length > 0) {
    log.error(
      `DATENVERLUST MÖGLICH beim Neustart: ${unsaved.length} Charakter(e) nicht gespeichert (${guard.aborted ? 'Datenbank nicht erreichbar' : timedOut ? `Frist ${RESTART_SAVE_DEADLINE_MS / 1000} s überschritten` : 'Speichern unvollständig'}): ${unsaved.join(', ')}`,
    );
  }
  return { aborted: guard.aborted, timedOut, unsaved };
}

/** UPDATERESTART 16.12.2026: Kennung des laufenden Countdowns – cancelRestart(id) bricht nur diesen ab, nie einen neueren */
let restartSeq = 0;

/**
 * QUITFAIL 16.12.2026 (Betreiber-Log: „Access denied for command quit“, danach alle 2 min erneut Kick): Läuft der
 * Server QUIT_CHECK_MS nach dem Beenden noch, ist `quit` gescheitert (der Ressource fehlt das Recht, server.cfg:
 * `add_ace resource.islandv command.quit allow`). Dann: Fehler mit Hinweis loggen, Verbindungen wieder zulassen
 * (sonst bliebe der Server bis zum manuellen Neustart gesperrt) und die Kennung merken, damit der Update-Neustart
 * für denselben Stand nicht in einer Schleife neu plant. Galt genauso für /restart und den täglichen Neustart.
 */
export const QUIT_CHECK_MS = 15_000;
let quitFailedSeq = 0;
/** Ist der Neustart mit dieser Kennung gelaufen, aber das Beenden gescheitert? */
export function restartQuitFailed(id: number): boolean {
  return id > 0 && id === quitFailedSeq;
}

/**
 * Bestand: jeder /restart startete eine weitere Kette; hier ersetzt ein neuer Aufruf den laufenden Countdown (BUG-18).
 * Rückgabe (UPDATERESTART 16.12.2026): Kennung für cancelRestart.
 */
export function scheduleRestart(minutes: number, quit: () => void = () => ExecuteCommand('quit "Serverrestart"')): number {
  timer = minutes;
  // RESTART2: rote Ankündigung an alle (automatisch, /restart und Update-Neustart)
  announceAll('Serverneustart', `Der Server wird in ${minutes} Minute${minutes === 1 ? '' : 'n'} (${restartClock(minutes)} Uhr) neu gestartet. Bitte beende laufende Aktionen.`, RESTART_ANNOUNCE_COLOR, 20);
  if (handle) clearTimeout(handle);
  const id = ++restartSeq;
  const tick = async (): Promise<void> => {
    timer--;
    if (timer <= 0) {
      handle = null;
      world.allowConnect = false;
      await saveAllForRestart();
      const now = new Date();
      if (now.getHours() === RESTART_SETTINGS.secondHour.get()) {
        // Bestand: täglicher Bonus wird beim Restart um 2 Uhr zurückgesetzt
        await db().execute('UPDATE characters SET dailyBonus = ?, usedDailyBonus = 0', [DAILY_BONUS_SECONDS()]).catch((e: unknown) => log.error('dailyBonus zurücksetzen fehlgeschlagen', e));
      }
      await hooks.serverShutdown.run();
      for (const p of players.all()) notify(p, 'DeepPink', 'Restart', 'Der Server wird neugestartet!', 15);
      for (const p of players.all()) p.kick('Serverrestart!');
      setTimeout(() => {
        log.info('Server beendet sich jetzt für den Restart...');
        quit();
        setTimeout(() => {
          quitFailedSeq = id;
          world.allowConnect = true;
          restartModeFlag = false;
          log.error('Neustart fehlgeschlagen: der Server läuft nach dem Beenden noch. Bitte in txAdmin neu starten. Ursache meist fehlendes Recht – in server.cfg eintragen: add_ace resource.islandv command.quit allow. Verbindungen sind wieder offen.');
        }, QUIT_CHECK_MS);
      }, 5000);
      return;
    }
    for (const p of players.all()) notify(p, 'DeepPink', 'Restart', `Der Server wird in ${timer} Minuten neugestartet!`, 15);
    handle = setTimeout(() => void tick(), 60_000);
  };
  handle = setTimeout(() => void tick(), 60_000);
  return id;
}

/**
 * UPDATERESTART 16.12.2026: Countdown abbrechen, solange er noch läuft (nicht mehr, sobald gespeichert/gekickt wird).
 * Mit Kennung nur, wenn genau dieser Countdown noch aktiv ist (ein späteres /restart bleibt unberührt).
 */
export function cancelRestart(id?: number): boolean {
  if (!handle || (id !== undefined && id !== restartSeq)) return false;
  clearTimeout(handle);
  handle = null;
  timer = 5;
  return true;
}

/** UPDATERESTART 16.12.2026: läuft gerade der Countdown mit dieser Kennung? */
export function restartPending(id: number): boolean {
  return handle !== null && id === restartSeq;
}

/**
 * SaveThreads.checkRestart: alle 55 s. RESTART2 18.12.2026 (Betreiber: „der server soll 02:00 Uhr und 12:00 Uhr
 * neugestartet werden, 5min vor dem neustart soll nochmal erinnert werden“): Neustart jetzt GENAU zur vollen Stunde –
 * der Countdown (Vorwarnzeit, Standard 5 min) beginnt entsprechend vorher (bisher begann er um 12:00 → Neustart 12:05).
 * Vorher eine erste rote Ankündigung (Standard 30 min vorher), zur Vorwarnzeit die Erinnerung (scheduleRestart).
 * Abschaltbar mit set islandv_autorestart false (z. B. lokaler Testserver ohne txAdmin, der nach dem Beenden nicht neu startet).
 * Wie im Bestand schalten sich dabei die Lichtgruppen gestaffelt ab (LightControl.setAllLightsDelayed(true, 15250)).
 */
export function registerAutoRestart(now: () => Date = () => new Date()): ReturnType<typeof setInterval> | null {
  if (GetConvar('islandv_autorestart', 'true') !== 'true') return null;
  const done = new Set<string>();
  return setInterval(() => autoRestartTick(now(), done), 55_000);
}

/** Ein Prüfschritt (für Tests getrennt): `done` merkt erledigte Ankündigungen/Starts je Tag und Stunde */
export function autoRestartTick(d: Date, done: Set<string>): void {
  const countdown = RESTART_SETTINGS.countdownMinutes.get();
  const first = RESTART_SETTINGS.announceMinutes.get();
  const hours = [...new Set([RESTART_SETTINGS.firstHour.get(), RESTART_SETTINGS.secondHour.get()])];
  for (const hour of hours) {
    const left = minutesUntilHour(hour, d);
    const target = new Date(d.getTime() + left * 60_000);
    const key = `${target.getFullYear()}-${target.getMonth()}-${target.getDate()}-${hour}`;
    if (first > countdown && left === first && !done.has(key + ':a')) {
      done.add(key + ':a');
      announceAll('Serverneustart', `Der Server wird um ${pad2(hour)}:00 Uhr neu gestartet (in ${first} Minuten).`, RESTART_ANNOUNCE_COLOR, 20);
    }
    if (left === countdown && !restartModeFlag && !done.has(key + ':r')) {
      done.add(key + ':r');
      restartModeFlag = true;
      setAllLightsDelayed(true, 15250);
      scheduleRestart(countdown);
    }
  }
  if (done.size > 50) done.clear();
}
/** Für Tests */
export function setRestartModeForTests(v: boolean): void {
  restartModeFlag = v;
}
