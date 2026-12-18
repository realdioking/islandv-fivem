import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { parsePromoteArgs, promoteOption, promoteScriptPath, promoteSummary, runPromote } from '../src/server/core/promote-command';

/** Kind-Prozess-Attrappe: gibt Text aus und endet mit Code */
function fakeSpawn(out: string, code: number, calls: unknown[][]) {
  return ((cmd: string, args: string[]) => {
    calls.push([cmd, ...args]);
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => undefined;
    setTimeout(() => {
      child.stdout.emit('data', Buffer.from(out));
      child.emit('close', code);
    }, 0);
    return child;
  }) as never;
}

describe('PROMOTECMD: Konsolenbefehl freigabe', () => {
  it('Argumente: leer = Freigabe, status, zurueck/zurück; anderes abgelehnt', () => {
    expect(parsePromoteArgs([])).toBe('release');
    expect(parsePromoteArgs(['Status'])).toBe('status');
    expect(parsePromoteArgs(['zurueck'])).toBe('rollback');
    expect(parsePromoteArgs(['zurück'])).toBe('rollback');
    expect(parsePromoteArgs(['rm -rf'])).toBeNull();
    expect(promoteOption('release')).toEqual([]);
    expect(promoteOption('status')).toEqual(['--status']);
    expect(promoteOption('rollback')).toEqual(['--rollback']);
  });

  it('Schlussmeldung sagt klar, ob neu gestartet werden kann', () => {
    expect(promoteSummary('release', 0, '[islandv-promote] Freigegeben: x')).toMatch(/FERTIG.*neu starten/);
    expect(promoteSummary('release', 0, 'Stand x ist bereits freigegeben.')).toMatch(/Nichts Neues/);
    expect(promoteSummary('rollback', 0, '')).toMatch(/alter Stand.*neu starten/);
    expect(promoteSummary('release', 1, '')).toMatch(/FEHLGESCHLAGEN.*nichts neu starten/);
    expect(promoteSummary('status', 0, '')).toBe('Status abgefragt.');
  });

  it('Skriptpfad: Convar oder ~/fivem/repo/deploy/server/promote.sh', () => {
    expect(promoteScriptPath(() => '', '/home/ubuntu')).toBe('/home/ubuntu/fivem/repo/deploy/server/promote.sh');
    expect(promoteScriptPath(() => '/opt/p.sh', '/home/ubuntu')).toBe('/opt/p.sh');
  });

  it('führt bash mit dem Skript aus und liefert Code und Ausgabe', async () => {
    const calls: unknown[][] = [];
    const r = await runPromote('status', '/x/promote.sh', fakeSpawn('[islandv-promote] Testserver (live): abc\n', 0, calls));
    expect(calls).toEqual([['bash', '/x/promote.sh', '--status']]);
    expect(r).toEqual({ code: 0, output: '[islandv-promote] Testserver (live): abc\n' });
  });
});
