import { spawn } from 'node:child_process';
import { createLogger } from './logger';

/**
 * PROMOTECMD 18.12.2026 (Betreiber: „in txadmin einen command … mit dem ich von da die freigabe erteilen kann … von der
 * konsole die rückmeldung bekomme wenn ich neustarten kann“).
 *
 * Konsolenbefehl (nur Server-Konsole/txAdmin-Konsole, source 0 – Spieler können ihn nicht auslösen):
 *   freigabe          aktuellen Testserver-Stand für den offiziellen Server freigeben (deploy/server/promote.sh)
 *   freigabe status   zeigen, was auf Test- und offiziellem Server läuft
 *   freigabe zurueck  auf den vorher freigegebenen Stand zurück
 *
 * Führt dasselbe Skript aus wie per SSH; jede Ausgabezeile erscheint in der Konsole, am Ende eine klare Meldung, ob jetzt
 * neu gestartet werden kann. Braucht in server.cfg `add_unsafe_child_process_permission islandv` (wie die Sicherung).
 * Skriptpfad: Convar `islandv_promote_script`, sonst ~/fivem/repo/deploy/server/promote.sh.
 */
const log = createLogger('freigabe');

export type PromoteMode = 'release' | 'status' | 'rollback';
const TIMEOUT_MS = 180_000;

export function parsePromoteArgs(args: readonly string[]): PromoteMode | null {
  const a = String(args[0] ?? '').trim().toLowerCase();
  if (a === '') return 'release';
  if (a === 'status') return 'status';
  if (a === 'zurueck' || a === 'zurück' || a === 'rollback') return 'rollback';
  return null;
}

export const promoteOption = (m: PromoteMode): string[] => (m === 'status' ? ['--status'] : m === 'rollback' ? ['--rollback'] : []);

/** Schlussmeldung für die Konsole */
export function promoteSummary(mode: PromoteMode, code: number, output: string): string {
  if (code !== 0) return `FEHLGESCHLAGEN (Exit-Code ${code}) – nichts neu starten, Ausgabe oben prüfen.`;
  if (mode === 'status') return 'Status abgefragt.';
  if (mode === 'release' && /bereits freigegeben/.test(output)) return 'Nichts Neues: dieser Stand läuft schon auf dem offiziellen Server (Neustart nur nötig, wenn er seit der Freigabe nicht neu gestartet wurde).';
  return mode === 'rollback'
    ? 'FERTIG – alter Stand ist aktiv. Du kannst den Server jetzt in txAdmin neu starten.'
    : 'FERTIG – Freigabe erteilt. Du kannst den Server jetzt in txAdmin neu starten.';
}

export function promoteScriptPath(get: (n: string, d: string) => string = GetConvar, home = process.env.HOME ?? ''): string {
  const own = get('islandv_promote_script', '').trim();
  return own || `${home}/fivem/repo/deploy/server/promote.sh`;
}

let running = false;

/** Skript ausführen, Zeilen in die Konsole; liefert Exit-Code und gesamte Ausgabe */
export function runPromote(mode: PromoteMode, script = promoteScriptPath(), spawnFn: typeof spawn = spawn): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    let output = '';
    const print = (chunk: Buffer | string) => {
      const text = String(chunk);
      output += text;
      for (const line of text.split(/\r?\n/)) if (line.trim()) log.info(line.replace(/^\[islandv-promote\]\s*/, ''));
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawnFn('bash', [script, ...promoteOption(mode)], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      log.error('Freigabe-Skript konnte nicht gestartet werden (server.cfg: add_unsafe_child_process_permission islandv?)', e);
      return resolve({ code: -1, output });
    }
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS);
    child.stdout?.on('data', print);
    child.stderr?.on('data', print);
    child.on('error', (e) => {
      clearTimeout(timer);
      log.error('Freigabe-Skript konnte nicht gestartet werden (server.cfg: add_unsafe_child_process_permission islandv?)', e);
      resolve({ code: -1, output });
    });
    child.on('close', (c) => {
      clearTimeout(timer);
      resolve({ code: c ?? -1, output });
    });
  });
}

export async function promoteFromConsole(args: readonly string[]): Promise<void> {
  const mode = parsePromoteArgs(args);
  if (!mode) {
    log.warn('Unbekannt. Nutzung: freigabe | freigabe status | freigabe zurueck');
    return;
  }
  if (running) {
    log.warn('Eine Freigabe läuft bereits – bitte warten.');
    return;
  }
  running = true;
  try {
    log.info(mode === 'status' ? 'Status wird abgefragt …' : mode === 'rollback' ? 'Zurück auf den vorherigen Stand …' : 'Freigabe startet …');
    const { code, output } = await runPromote(mode);
    const summary = promoteSummary(mode, code, output);
    if (code === 0) log.info(summary);
    else log.error(summary);
  } finally {
    running = false;
  }
}

export function registerPromoteCommand(): void {
  RegisterCommand(
    'freigabe',
    (src: number, args: string[]) => {
      if (Number(src) !== 0) return; // nur Konsole/txAdmin
      void promoteFromConsole(args ?? []);
    },
    true,
  );
}
