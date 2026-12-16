import { rpName } from '../character/lookup';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { cancelRestart, restartPending, restartQuitFailed, scheduleRestart } from '../admin/restart';
import { logAdmin } from '../admin/log';
import {
  RELEASE_COMMIT_FILE,
  RESTART_CANCEL_COMMAND,
  UPDATE_NOTICE_KEY,
  UPDATE_STATUS_FILE,
  buildUpdateNotice,
  parseReleaseCommit,
  parseUpdateStatus,
  type UpdateNotice,
  type UpdateStatus,
} from '../../shared/update-notice';

/**
 * UPDATEHUD 16.12.2026 – HUD-Hinweis zum automatischen Update (nur Testserver, `islandv_testserver true`).
 * Liest alle 15 s `update-status.txt` aus dem eigenen Ressourcenordner (geschrieben von deploy/server/update.sh) und legt
 * den Hinweis in den GlobalState; die Clients reichen ihn ans HUD weiter (client/modules/update-notice.ts). Nur ein
 * Dateizugriff pro Intervall, GlobalState nur bei Änderung. Den geladenen Stand liefert `release-commit.txt` (beim Start).
 * Gelesen wird mit LoadResourceFile statt Node-fs: die FiveM-Sandbox blockiert Node-Lesezugriffe außerhalb der
 * Ressourcen-Ordner (VPS-Log 16.12.2026 „Filesystem permission check … no device found“, jede Abfrage eine Logzeile).
 * Lokal (kein update.sh) gibt es keine Dateien – dann passiert nichts.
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

/** Datei aus dem eigenen Ressourcenordner (FiveM-VFS, nicht Node-fs) – null, wenn es sie nicht gibt */
function ownFile(file: string): string | null {
  const g = globalThis as { LoadResourceFile?: (r: string, f: string) => string | null; GetCurrentResourceName?: () => string };
  if (typeof g.LoadResourceFile !== 'function' || typeof g.GetCurrentResourceName !== 'function') return null;
  return g.LoadResourceFile(g.GetCurrentResourceName(), file) ?? null;
}

/** Zustand des automatischen Neustarts (UPDATERESTART) */
interface RestartState {
  /** Commit, für den der Countdown läuft ('' = keiner) */
  commit: string;
  id: number;
  at: number;
  /** Commit, für den der Neustart abgebrochen wurde */
  canceled: string;
  /** QUITFAIL 16.12.2026: Commit, für den der Countdown abgelaufen ist (nie erneut planen) und dessen Kennung */
  done: string;
  doneId: number;
}
const restart: RestartState = { commit: '', id: 0, at: 0, canceled: '', done: '', doneId: 0 };

function tellAll(text: string, seconds = 20): void {
  for (const p of players.all()) notify(p, 'DeepPink', 'Update', text, seconds);
}

/**
 * Countdown planen/abbrechen passend zum Updater-Zustand. `notice` ist der Hinweis ohne Neustart-Angaben:
 * nur bei „ready“ für einen anderen als den laufenden Stand wird geplant.
 */
function syncRestart(status: UpdateStatus | null, notice: UpdateNotice | null, nowS: number, allowAuto: boolean): void {
  const active = restart.commit !== '' && restartPending(restart.id);
  if (restart.commit && !active) {
    // abgelaufen (Neustart läuft) oder von /restart ersetzt. QUITFAIL 16.12.2026: für diesen Stand nie erneut planen –
    // scheitert das Beenden, liefe sonst alle paar Minuten ein neuer Countdown mit Kick (Schleife)
    restart.done = restart.commit;
    restart.doneId = restart.id;
    restart.commit = '';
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
  if (!readyCommit || restart.commit === readyCommit || restart.canceled === readyCommit || restart.done === readyCommit) return;
  // ohne bekannten eigenen Stand nie automatisch: sonst könnte jeder Start wieder „neuer Stand bereit“ sehen (Schleife)
  if (!allowAuto || !UPDATE_RESTART_SETTINGS.enabled.get()) return;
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
  // beim Start gelesen = der geladene Stand (der Symlink kann später schon auf ein neueres Release zeigen)
  const running = parseReleaseCommit(ownFile(RELEASE_COMMIT_FILE));
  log.info(`HUD-Update-Hinweis aktiv (laufender Stand ${running ? running.slice(0, 7) : 'unbekannt – automatischer Neustart erst ab dem nächsten Update-Stand'}).`);
  let status: UpdateStatus | null = null;
  const refresh = (): void => {
    const nowS = Math.floor(Date.now() / 1000);
    syncRestart(status, buildUpdateNotice(status, running, nowS), nowS, running !== '');
    const canceled = status !== null && restart.canceled === status.commit;
    const quitFailed = status !== null && restart.done === status.commit && restartQuitFailed(restart.doneId);
    publish(buildUpdateNotice(status, running, nowS, { restartAt: restart.commit ? restart.at : 0, canceled, quitFailed }));
  };
  const poll = (): void => {
    status = parseUpdateStatus(ownFile(UPDATE_STATUS_FILE) ?? ''); // Datei gibt es erst nach dem ersten Update-Lauf
    refresh();
  };
  poll();
  setInterval(poll, UPDATE_POLL_MS);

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
