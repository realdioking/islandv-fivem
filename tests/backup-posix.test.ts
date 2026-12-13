import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026 (Linux-VPS, Betreiber-Log): In der FXServer-Sandbox wirft Node auch unter Linux
 * „Access to this API has been restricted. Use --allow-fs-read“. Auflisten, Löschen, Kopieren und Komprimieren
 * weichen dann auf ls/rm/cp/gzip aus – ohne Shell, mit Argument-Array.
 */
interface Call {
  exe: string;
  args: string[];
  opts: Record<string, unknown>;
}
const calls: Call[] = [];
/** Antwort je Programm: Exit-Code, Ausgabe; ENOENT simuliert fehlenden absoluten Pfad */
let reply: (exe: string, args: string[]) => { code: number; out?: string; enoent?: boolean } = () => ({ code: 0 });

vi.mock('node:child_process', () => ({
  spawn: (exe: string, args: string[], opts: Record<string, unknown>) => {
    calls.push({ exe, args, opts });
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => undefined });
    setTimeout(() => {
      const r = reply(exe, args);
      if (r.enoent) {
        child.emit('error', Object.assign(new Error(`spawn ${exe} ENOENT`), { code: 'ENOENT' }));
        return;
      }
      if (r.out) child.stdout.emit('data', Buffer.from(r.out));
      child.emit('close', r.code);
    }, 0);
    return child;
  },
}));
const denied = () => Object.assign(new Error('Access to this API has been restricted. Use --allow-fs-read to manage permissions.'), { code: 'ERR_ACCESS_DENIED' });
vi.mock('node:fs', async (orig) => {
  const real = await orig<typeof import('node:fs')>();
  return {
    ...real,
    readdirSync: () => {
      throw denied();
    },
    unlinkSync: () => {
      throw denied();
    },
    mkdirSync: () => {
      throw denied();
    },
    existsSync: () => {
      throw denied();
    },
    createReadStream: () => {
      throw denied();
    },
  };
});
vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>();
  return {
    ...real,
    copyFile: async () => {
      throw denied();
    },
  };
});

const g = globalThis as Record<string, unknown>;
g.GetConvar = (n: string, fb: string) => (n === 'islandv_mysql' ? 'mysql://root:pw@127.0.0.1:3306/islandv' : n === 'islandv_backup_dir' ? '/home/ubuntu/fivem/backups' : fb);

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
beforeAll(() => Object.defineProperty(process, 'platform', { value: 'linux' }));
afterAll(() => Object.defineProperty(process, 'platform', platform));
beforeEach(() => {
  calls.length = 0;
  reply = () => ({ code: 0 });
});

const DIR = '/home/ubuntu/fivem/backups';

describe('Gesamtprüfung 13.12.2026: Backup-Auswege unter Linux', () => {
  it('Sandbox-Erkennung am Fehler (Code/Text), nicht an der Plattform', async () => {
    const { isSandboxDenied } = await import('../src/server/core/backup');
    expect(isSandboxDenied(denied())).toBe(true);
    expect(isSandboxDenied(new Error('Access to this API has been restricted'))).toBe(true);
    expect(isSandboxDenied(Object.assign(new Error('nope'), { code: 'ENOENT' }))).toBe(false);
  });

  it('Aufbewahrung: Liste über ls -1A, Löschen über rm -f, ohne Shell', async () => {
    const { pruneBackups } = await import('../src/server/core/backup');
    reply = (exe) => (exe.endsWith('ls') ? { code: 0, out: 'backup_islandv_2026-01-01_04-00-00.sql.gz\nbackup_islandv_2026-12-12_04-00-00.sql.gz\nfremd.txt\n' } : { code: 0 });
    const n = await pruneBackups(DIR, 'islandv', new Date(2026, 11, 13));
    expect(n).toBe(1);
    expect(calls[0]).toMatchObject({ exe: '/bin/ls', args: ['-1A', '--', DIR] });
    expect(calls[1]).toMatchObject({ exe: '/bin/rm', args: ['-f', '--', join(DIR, 'backup_islandv_2026-01-01_04-00-00.sql.gz')] });
    expect(calls.every((c) => !c.opts.shell)).toBe(true);
  });

  it('fehlt /bin/ls, wird /usr/bin/ls und zuletzt die PATH-Suche versucht', async () => {
    const { runPosix } = await import('../src/server/core/backup');
    reply = (exe) => (exe === 'ls' ? { code: 0, out: 'a\n' } : { code: 0, enoent: true });
    const r = await runPosix('ls', ['-1A', '--', DIR]);
    expect(r.out).toBe('a\n');
    expect(calls.map((c) => c.exe)).toEqual(['/bin/ls', '/usr/bin/ls', 'ls']);
  });

  it('Komprimierung: gzip -k -f, dann gzip -t, dann Original per rm entfernen', async () => {
    const { compressBackup } = await import('../src/server/core/backup');
    const file = `${DIR}/backup_islandv_2026-12-13_04-00-00.sql`;
    const out = await compressBackup(file, { enabled: true });
    expect(out).toBe(`${file}.gz`);
    expect(calls.map((c) => [c.exe, ...c.args])).toEqual([
      ['/bin/gzip', '-k', '-f', '--', file],
      ['/bin/gzip', '-t', '--', `${file}.gz`],
      ['/bin/rm', '-f', '--', file],
    ]);
  });

  it('Komprimierung: Prüfung scheitert → .gz entfernt, .sql bleibt gültig', async () => {
    const { compressBackup } = await import('../src/server/core/backup');
    const file = `${DIR}/backup_islandv_2026-12-13_05-00-00.sql`;
    reply = (exe, args) => (exe.endsWith('gzip') && args[0] === '-t' ? { code: 1 } : { code: 0 });
    const out = await compressBackup(file, { enabled: true });
    expect(out).toBe(file);
    expect(calls.map((c) => [c.exe, ...c.args]).at(-1)).toEqual(['/bin/rm', '-f', '--', `${file}.gz`]);
    expect(calls.some((c) => c.args.includes(file) && c.exe.endsWith('rm'))).toBe(false);
  });

  it('Kopie in den zweiten Ordner über cp --', async () => {
    const { copyBackup } = await import('../src/server/core/backup');
    reply = (exe) => (exe.endsWith('ls') ? { code: 0, out: '' } : { code: 0 });
    const file = `${DIR}/backup_islandv_2026-12-13_04-00-00.sql.gz`;
    expect(await copyBackup(file, '/mnt/nas', 'islandv', new Date(2026, 11, 13))).toBe(true);
    expect(calls[0]).toMatchObject({ exe: '/bin/cp', args: ['--', file, join('/mnt/nas', 'backup_islandv_2026-12-13_04-00-00.sql.gz')] });
  });

  it('lastBackupTime (Grundlage der Log-Aufbewahrung) liest den Ordner über ls', async () => {
    const { lastBackupTime, setLastBackupForTests } = await import('../src/server/core/backup');
    setLastBackupForTests(null);
    reply = (exe) => (exe.endsWith('ls') ? { code: 0, out: 'backup_islandv_2026-12-13_04-00-00.sql.gz\n' } : { code: 0 });
    expect(await lastBackupTime()).toEqual(new Date(2026, 11, 13, 4, 0, 0));
  });
});
