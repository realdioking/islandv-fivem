import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026 (E#2): runBackup bei Zeitlimit/Fehler in der FXServer-Sandbox. existsSync ist dort gesperrt
 * (wirft „Access to this API has been restricted“) – die halbe .sql muss trotzdem über removeFile entfernt werden,
 * ohne unbehandelte Ablehnung; eine fertige Sicherung darf bei späteren Fehlern nicht gelöscht werden.
 */
const removed: string[] = [];
const children: (EventEmitter & { stderr: EventEmitter; kill: () => void; killed: boolean })[] = [];

vi.mock('node:child_process', () => ({
  spawn: () => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), killed: false, kill: () => undefined });
    child.kill = () => {
      child.killed = true;
    };
    children.push(child);
    return child;
  },
}));
vi.mock('node:fs', async (orig) => {
  const real = await orig<typeof import('node:fs')>();
  return {
    ...real,
    existsSync: () => {
      throw new Error('Access to this API has been restricted. Use --allow-fs-read');
    },
    mkdirSync: () => undefined,
    unlinkSync: (p: string) => {
      removed.push(String(p));
    },
  };
});

const g = globalThis as Record<string, unknown>;
g.GetConvar = (n: string, fb: string) =>
  n === 'islandv_mysql' ? 'mysql://root:pw@127.0.0.1:3306/islandv' : n === 'islandv_mysqldump' ? 'C:/db/mysqldump.exe' : n === 'islandv_backup_dir' ? 'C:/bk' : n === 'islandv_backup_compress' ? 'false' : fb;

afterEach(() => {
  vi.useRealTimers();
  removed.length = 0;
  children.length = 0;
});

describe('Gesamtprüfung 13.12.2026: Backup-Zeitlimit in der Sandbox', () => {
  it('Zeitlimit: wartet auf das Ende von mysqldump, löscht dann die halbe Datei ohne existsSync', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { runBackup } = await import('../src/server/core/backup');
    const p = runBackup(new Date(2026, 11, 13, 4, 0, 0));
    await vi.advanceTimersByTimeAsync(0);
    expect(children).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(children[0]!.killed).toBe(true);
    expect(removed).toHaveLength(0); // erst nach dem Ende des Prozesses
    children[0]!.emit('close', null);
    await expect(p).resolves.toBeNull();
    expect(removed).toHaveLength(1);
    expect(removed[0]).toContain('backup_islandv_2026-12-13_04-00-00.sql');
  });

  it('Prozess endet nach dem Abbruch nicht: nach der Gnadenfrist trotzdem abbrechen und löschen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { runBackup } = await import('../src/server/core/backup');
    const p = runBackup(new Date(2026, 11, 13, 5, 0, 0));
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000 + 30_000);
    await expect(p).resolves.toBeNull();
    expect(removed).toHaveLength(1);
  });

  it('Exit-Code 0: Datei bleibt (keine Löschung)', async () => {
    const { runBackup } = await import('../src/server/core/backup');
    const p = runBackup(new Date(2026, 11, 13, 6, 0, 0));
    await new Promise((r) => setTimeout(r, 0));
    children[0]!.emit('close', 0);
    const out = await p;
    expect(out).toContain('backup_islandv_2026-12-13_06-00-00.sql');
    expect(removed.filter((f) => f.includes('06-00-00'))).toHaveLength(0);
  });
});
