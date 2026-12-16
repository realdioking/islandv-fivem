import { readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rpName } from '../character/lookup';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { cancelRestart, restartPending, scheduleRestart } from '../admin/restart';
import { logAdmin } from '../admin/log';
import {
  RESTART_CANCEL_COMMAND,
  UPDATE_NOTICE_KEY,
  UPDATE_STATUS_FILE,
  buildUpdateNotice,
  commitFromReleasePath,
  deployBaseFromPath,
  parseUpdateStatus,
  type UpdateNotice,
  type UpdateStatus,
} from '../../shared/update-notice';

/**
 * UPDATEHUD 16.12.2026 – HUD-Hinweis zum automatischen Update (nur Testserver, `islandv_testserver true`).
 * Liest alle 15 s ~/fivem/.update-status (geschrieben von deploy/server/update.sh) und legt den Hinweis in den
 * GlobalState; die Clients reichen ihn ans HUD weiter (client/modules/update-notice.ts). Nur ein Dateizugriff pro
 * Intervall, GlobalState nur bei Änderung. Ohne Testserver oder ohne Deploy-Ordner (lokale Entwicklung) passiert nichts.
 * Basisordner: Convar `islandv_deploy_base`, sonst aus dem echten Pfad der Ressource (…/fivem/live/…).
 *
 * UPDATERESTART 16.12.2026 (Betreiberwunsch: „automatisch neustarten, wenn Update installiert gemeldet wird – aber
 * manuell abbrechen können“): Meldet der Updater „ready“ für einen neuen Stand, startet der bestehende Neustart-Ablauf
 * (admin/restart.ts scheduleRestart: Minuten-Countdown, Speichern, Kicken, Beenden – txAdmin startet neu) nach der
 * Vorwarnzeit aus /settings. Das HUD zählt herunter. `/neustartstopp` bricht ihn für diesen Stand ab; ein neuerer Stand
 * plant wieder. Beginnt während des Countdowns ein neuerer Build, wird der Countdown abgebrochen (sonst startete der
 * Server mit einem Stand neu, der gleich wieder veraltet ist) und nach dessen „ready“ neu geplant.
 */
const log = createLogger('update-notice');
export const UPDATE_POLL_MS = 15_000;

const R = defineRights('Welt', {
  neustartstopp: { label: '/neustartstopp – automatischen Update-Neustart abbrechen (Testserver)', minRank: 1 },
});
export const UPDATE_RESTART_SETTINGS = {
  enabled: defineSetting({ key: 'update.autoRestart', label: 'Testserver: nach fertigem Update automatisch neu starten', category: 'Testserver', type: 'bool', default: true, hint: `Abbrechen im Spiel mit ${RESTART_CANCEL_COMMAND}; braucht txAdmin (startet den beendeten Server neu)` }),
  minutes: defineSetting({ key: 'update.restartMinutes', label: 'Testserver: Vorwarnzeit vor dem Update-Neustart (Minuten)', category: 'Testserver', type: 'int', default: 2, min: 1, max: 30 }),
};

interface Runtime {
  base: string;
  running: string;
}

function resolveRuntime(): Runtime | null {
  const g = globalThis as { GetResourcePath?: (r: string) => string; GetCurrentResourceName?: () => string; GetConvar?: (k: string, d: string) => string };
  if (typeof g.GetResourcePath !== 'function' || typeof g.GetCurrentResourceName !== 'function') return null;
  const path = g.GetResourcePath(g.GetCurrentResourceName()) ?? '';
  // PACKSTART 16.12.2026: auf dem VPS war der Pfad nicht auflösbar („Kein Deploy-Ordner gefunden“) – realpath ist nur
  // noch ein Versuch, sonst gelten der FiveM-Pfad (…/fivem/data/resources/…) und der Symlink live/[islandv]
  let real = '';
  try {
    real = realpathSync(path);
  } catch {
    real = '';
  }
  const base = (g.GetConvar?.('islandv_deploy_base', '') ?? '').trim() || deployBaseFromPath(real) || deployBaseFromPath(path);
  if (!base) return null;
  // laufender Commit (beim Start ermittelt = der geladene Stand): Release-Ordner aus dem echten Pfad, sonst das Ziel
  // des Symlinks live/[islandv] (update.sh: releases/<Zeit>-<sha12>), sonst der beim Start live gesetzte Commit
  let running = commitFromReleasePath(real);
  if (!running) {
    try {
      running = commitFromReleasePath('/' + readlinkSync(join(base, 'live', '[islandv]')));
    } catch {
      running = '';
    }
  }
  if (!running) {
    try {
      running = readFileSync(join(base, 'live', '.deployed-commit'), 'utf8').trim().toLowerCase();
    } catch {
      running = '';
    }
  }
  return { base, running };
}

/** Zustand des automatischen Neustarts (UPDATERESTART) */
interface RestartState {
  /** Commit, für den der Countdown läuft ('' = keiner) */
  commit: string;
  id: number;
  at: number;
  /** Commit, für den der Neustart abgebrochen wurde */
  canceled: string;
}
const restart: RestartState = { commit: '', id: 0, at: 0, canceled: '' };

function tellAll(text: string, seconds = 20): void {
  for (const p of players.all()) notify(p, 'DeepPink', 'Update', text, seconds);
}

/**
 * Countdown planen/abbrechen passend zum Updater-Zustand. `notice` ist der Hinweis ohne Neustart-Angaben:
 * nur bei „ready“ für einen anderen als den laufenden Stand wird geplant.
 */
function syncRestart(status: UpdateStatus | null, notice: UpdateNotice | null, nowS: number): void {
  const active = restart.commit !== '' && restartPending(restart.id);
  if (restart.commit && !active) {
    restart.commit = ''; // abgelaufen (Neustart läuft) oder von /restart ersetzt
    restart.at = 0;
  }
  const readyCommit = notice?.kind === 'ready' && status ? status.commit : '';
  if (active && readyCommit !== restart.commit) {
    cancelRestart(restart.id);
    log.info(`Update-Neustart für ${restart.commit.slice(0, 7)} abgebrochen – neuer Stand wird installiert.`);
    tellAll('Ein neueres Update wird installiert – der automatische Neustart wartet darauf.');
    restart.commit = '';
    restart.at = 0;
  }
  if (!readyCommit || restart.commit === readyCommit || restart.canceled === readyCommit) return;
  if (!UPDATE_RESTART_SETTINGS.enabled.get()) return;
  const minutes = UPDATE_RESTART_SETTINGS.minutes.get();
  restart.id = scheduleRestart(minutes);
  restart.commit = readyCommit;
  restart.at = nowS + minutes * 60;
  log.info(`Update ${readyCommit.slice(0, 7)} installiert – automatischer Neustart in ${minutes} min (Abbrechen: ${RESTART_CANCEL_COMMAND}).`);
  tellAll(`Update installiert – automatischer Neustart in ${minutes} Minute(n). Abbrechen: ${RESTART_CANCEL_COMMAND}`, 30);
}

let last = '';
function publish(notice: UpdateNotice | null): void {
  const json = JSON.stringify(notice);
  if (json === last) return;
  last = json;
  GlobalState.set(UPDATE_NOTICE_KEY, notice, true);
}

export function registerUpdateNotice(): void {
  if (!loadConfig().testServer || typeof GlobalState === 'undefined') return;
  const rt = resolveRuntime();
  if (!rt) {
    log.info('Kein Deploy-Ordner gefunden (lokal?) – HUD-Update-Hinweis aus.');
    return;
  }
  log.info(`HUD-Update-Hinweis aktiv (Basis ${rt.base}, laufender Stand ${rt.running ? rt.running.slice(0, 7) : 'unbekannt'}).`);
  const file = join(rt.base, UPDATE_STATUS_FILE);
  let status: UpdateStatus | null = null;
  const refresh = (): void => {
    const nowS = Math.floor(Date.now() / 1000);
    syncRestart(status, buildUpdateNotice(status, rt.running, nowS), nowS);
    const canceled = status !== null && restart.canceled === status.commit;
    publish(buildUpdateNotice(status, rt.running, nowS, { restartAt: restart.commit ? restart.at : 0, canceled }));
  };
  const poll = async (): Promise<void> => {
    let text = '';
    try {
      text = await readFile(file, 'utf8');
    } catch {
      text = ''; // Datei gibt es erst nach dem ersten Update-Lauf
    }
    status = parseUpdateStatus(text);
    refresh();
  };
  void poll();
  setInterval(() => void poll(), UPDATE_POLL_MS);

  command(RESTART_CANCEL_COMMAND, ({ p, c }) => {
    if (!can(p, R.neustartstopp)) return;
    if (!restart.commit || !restartPending(restart.id)) {
      notify(p, 'DeepPink', 'Update', 'Es läuft kein automatischer Update-Neustart.', 10);
      return;
    }
    cancelRestart(restart.id);
    restart.canceled = restart.commit;
    restart.commit = '';
    restart.at = 0;
    logAdmin(p, 'Restart', `${c ? rpName(c) : (p.accountName ?? "?")} hat den automatischen Update-Neustart abgebrochen.`);
    tellAll(`Automatischer Neustart abgebrochen (${c ? rpName(c) : (p.accountName ?? "?")}). Neustart dann von Hand in txAdmin.`);
    refresh();
  });
}
