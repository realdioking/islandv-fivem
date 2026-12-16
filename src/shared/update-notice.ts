/**
 * UPDATEHUD 16.12.2026 (Betreiberwunsch: „im HUD Update verfügbar / wird installiert / installiert, bitte neustarten –
 * nur auf dem Testserver“). Gemeinsame Logik für Server (devtools/update-notice.ts) und Tests.
 *
 * Der Updater auf dem VPS (deploy/server/update.sh, systemd-Timer alle 2 min) schreibt seinen Zustand in den Ordner der
 * Ressource islandv des aktiven Release (`update-status.txt`, über den Symlink live/[islandv]) – eine Zeile je Feld:
 *   state=available|building|ready|failed   commit=<sha>   since=<Unix-Sekunden>   step=<Schritt>   subject=<Commit-Titel>
 *     available – neuer Commit gefunden (bzw. Installation nach vorübergehendem Fehler verschoben, step = Grund)
 *     building  – wird gerade geprüft/gebaut (step = aktueller Schritt)
 *     ready     – fertig, liegt im Live-Ordner; aktiv erst nach dem Neustart
 *     failed    – Build/Tests gescheitert, Live-Stand unverändert
 * Der Server vergleicht das mit dem Commit, mit dem er gestartet wurde, und legt den fertigen Hinweis in den
 * GlobalState (UPDATE_NOTICE_KEY); das HUD (ui/src/components/hud/UpdateNotice.vue) zeigt ihn an.
 */
export const UPDATE_NOTICE_KEY = 'ivUpdateNotice';
export const UPDATE_STATUS_FILE = 'update-status.txt';
/** je Release von update.sh geschrieben: Commit dieses Release */
export const RELEASE_COMMIT_FILE = 'release-commit.txt';
/** „wird installiert“ ohne Lebenszeichen länger als das gilt als abgebrochen (Updater-Dienst hart beendet) */
export const BUILDING_STALE_S = 45 * 60;

export type UpdateState = 'available' | 'building' | 'ready' | 'failed';
export interface UpdateStatus {
  state: UpdateState;
  commit: string;
  since: number;
  step: string;
  subject: string;
}
export interface UpdateNotice {
  kind: UpdateState;
  title: string;
  detail: string;
  /** Unix-Sekunden – das HUD zeigt bei „building“ die verstrichene Zeit */
  since: number;
  /** UPDATERESTART: geplanter automatischer Neustart (Unix-Sekunden) – das HUD zählt herunter */
  restartAt?: number;
}

/** UPDATERESTART 16.12.2026: Befehl zum Abbrechen des automatischen Neustarts */
export const RESTART_CANCEL_COMMAND = '/neustartstopp';
export interface RestartInfo {
  /** geplanter Neustart (Unix-Sekunden), 0 = keiner */
  restartAt: number;
  /** automatischer Neustart für diesen Stand abgebrochen */
  canceled: boolean;
  /** QUITFAIL 16.12.2026: Neustart lief, der Server konnte sich aber nicht beenden (z. B. fehlendes quit-Recht) */
  quitFailed?: boolean;
}

const STATES: readonly UpdateState[] = ['available', 'building', 'ready', 'failed'];
const SHA = /^[0-9a-f]{7,40}$/;

/** Inhalt von update-status.txt lesen; null bei fehlender/kaputter Datei */
export function parseUpdateStatus(text: string): UpdateStatus | null {
  const kv: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const state = kv.state as UpdateState;
  const commit = (kv.commit ?? '').toLowerCase();
  if (!STATES.includes(state) || !SHA.test(commit)) return null;
  const since = Number(kv.since);
  return {
    state,
    commit,
    since: Number.isFinite(since) && since > 0 ? Math.floor(since) : 0,
    step: (kv.step ?? '').slice(0, 80),
    subject: (kv.subject ?? '').slice(0, 120),
  };
}

/** gleicher Commit, auch wenn eine Seite nur gekürzt vorliegt (Release-Ordner: 12 Zeichen) */
export function sameCommit(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x.startsWith(y) || y.startsWith(x);
}

/** UPDATEHUD 16.12.2026: Inhalt von release-commit.txt (update.sh) – Commit des geladenen Release, sonst '' */
export function parseReleaseCommit(text: string | null | undefined): string {
  const c = String(text ?? '').trim().toLowerCase();
  return SHA.test(c) ? c : '';
}

/**
 * Hinweis für das HUD. `running` = Commit, mit dem dieser Server gestartet wurde ('' = unbekannt).
 * null = nichts anzeigen (kein Status, Update ist schon aktiv, alter Fehlschlag eines inzwischen überholten Stands).
 */
export function buildUpdateNotice(status: UpdateStatus | null, running: string, nowS: number, restart: RestartInfo = { restartAt: 0, canceled: false }): UpdateNotice | null {
  if (!status) return null;
  if (sameCommit(status.commit, running)) return null; // dieser Stand läuft bereits
  const short = status.commit.slice(0, 7);
  const what = status.subject ? `${short} – ${status.subject}` : short;
  switch (status.state) {
    case 'available':
      return { kind: 'available', title: 'Update verfügbar', detail: status.step ? `${what} (${status.step})` : what, since: status.since };
    case 'building':
      if (status.since && nowS - status.since > BUILDING_STALE_S) return null;
      return { kind: 'building', title: 'Update wird installiert', detail: status.step ? `${status.step} · ${what}` : what, since: status.since };
    case 'ready':
      if (restart.restartAt > 0)
        return { kind: 'ready', title: 'Update installiert – Neustart in', detail: `Abbrechen: ${RESTART_CANCEL_COMMAND} · ${what}`, since: status.since, restartAt: restart.restartAt };
      if (restart.quitFailed) return { kind: 'ready', title: 'Update installiert, bitte neustarten', detail: `Automatischer Neustart fehlgeschlagen – in txAdmin neu starten · ${what}`, since: status.since };
      return { kind: 'ready', title: 'Update installiert, bitte neustarten', detail: restart.canceled ? `Automatischer Neustart abgebrochen · ${what}` : what, since: status.since };
    case 'failed':
      return { kind: 'failed', title: 'Update fehlgeschlagen – nicht neustarten', detail: status.step ? `${status.step} · ${what}` : what, since: status.since };
  }
}
