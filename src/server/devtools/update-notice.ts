import { readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '../core/config';
import { createLogger } from '../core/logger';
import {
  UPDATE_NOTICE_KEY,
  UPDATE_STATUS_FILE,
  buildUpdateNotice,
  commitFromReleasePath,
  deployBaseFromPath,
  parseUpdateStatus,
  type UpdateNotice,
} from '../../shared/update-notice';

/**
 * UPDATEHUD 16.12.2026 – HUD-Hinweis zum automatischen Update (nur Testserver, `islandv_testserver true`).
 * Liest alle 15 s ~/fivem/.update-status (geschrieben von deploy/server/update.sh) und legt den Hinweis in den
 * GlobalState; die Clients reichen ihn ans HUD weiter (client/modules/update-notice.ts). Nur ein Dateizugriff pro
 * Intervall, GlobalState nur bei Änderung. Ohne Testserver oder ohne Deploy-Ordner (lokale Entwicklung) passiert nichts.
 * Basisordner: Convar `islandv_deploy_base`, sonst aus dem echten Pfad der Ressource (…/fivem/live/…).
 */
const log = createLogger('update-notice');
export const UPDATE_POLL_MS = 15_000;

interface Runtime {
  base: string;
  running: string;
}

function resolveRuntime(): Runtime | null {
  const g = globalThis as { GetResourcePath?: (r: string) => string; GetCurrentResourceName?: () => string; GetConvar?: (k: string, d: string) => string };
  if (typeof g.GetResourcePath !== 'function' || typeof g.GetCurrentResourceName !== 'function') return null;
  let real = '';
  try {
    real = realpathSync(g.GetResourcePath(g.GetCurrentResourceName()));
  } catch {
    return null;
  }
  const base = (g.GetConvar?.('islandv_deploy_base', '') ?? '').trim() || deployBaseFromPath(real);
  if (!base) return null;
  // laufender Commit: aus dem Release-Ordnernamen; bei altem Live-Ordner ohne Release-Namen der beim Start live gesetzte
  let running = commitFromReleasePath(real);
  if (!running) {
    try {
      running = readFileSync(join(base, 'live', '.deployed-commit'), 'utf8').trim().toLowerCase();
    } catch {
      running = '';
    }
  }
  return { base, running };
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
  const poll = async (): Promise<void> => {
    let text = '';
    try {
      text = await readFile(file, 'utf8');
    } catch {
      text = ''; // Datei gibt es erst nach dem ersten Update-Lauf
    }
    publish(buildUpdateNotice(parseUpdateStatus(text), rt.running, Math.floor(Date.now() / 1000)));
  };
  void poll();
  setInterval(() => void poll(), UPDATE_POLL_MS);
}
