import { describe, expect, it } from 'vitest';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

describe('CORE-04 Backup', () => {
  it('liest die Datenbank-URL, Passwort mit Sonderzeichen', async () => {
    const { parseMysqlUrl } = await import('../src/server/core/backup');
    expect(parseMysqlUrl('mysql://root:p%40ss%3Aw@127.0.0.1:3307/islandv_fivem?charset=utf8mb4')).toEqual({
      host: '127.0.0.1',
      port: '3307',
      user: 'root',
      password: 'p@ss:w',
      database: 'islandv_fivem',
    });
    expect(parseMysqlUrl('mysql://u@localhost')).toBeNull();
    expect(parseMysqlUrl('kaputt')).toBeNull();
  });
  it('Dateiname wie im Bestand', async () => {
    const { backupStamp } = await import('../src/server/core/backup');
    expect(backupStamp(new Date(2026, 11, 12, 3, 4, 5))).toBe('2026-12-12_03-04-05');
  });
  it('findet mysqldump im PATH, sonst in der neuesten MariaDB-Version', async () => {
    const { resolveMysqldump } = await import('../src/server/core/backup');
    const { join } = await import('node:path');
    const exe = process.platform === 'win32' ? 'mysqldump.exe' : 'mysqldump';
    const sep = process.platform === 'win32' ? ';' : ':';
    const inPath = join('/opt/db/bin', exe);
    expect(resolveMysqldump({ PATH: `/x${sep}/opt/db/bin` }, (f) => f === inPath, () => [])).toBe(inPath);
    const pf = '/pf';
    const want = join(pf, 'MariaDB 11.3', 'bin', exe);
    const old = join(pf, 'MariaDB 10.4', 'bin', exe);
    expect(resolveMysqldump({ ProgramFiles: pf }, (f) => f === want || f === old, (d) => (d === pf ? ['MariaDB 10.4', 'MariaDB 11.3', 'Other'] : []))).toBe(want);
    expect(resolveMysqldump({}, () => false, () => [])).toBeNull();
  });
  it('BUG-148: FXServer-Sandbox verweigert Dateiprüfungen – kein Absturz, Convar wird ungeprüft genutzt', async () => {
    const { resolveMysqldump } = await import('../src/server/core/backup');
    const denied = () => {
      throw new Error('Access to this API has been restricted');
    };
    expect(resolveMysqldump({ PATH: '/a', ProgramFiles: '/pf' }, denied, () => ['MariaDB 11.3'])).toBeNull();
    const g = globalThis as Record<string, unknown>;
    const old = g.GetConvar;
    g.GetConvar = (n: string, fb: string) => (n === 'islandv_mysqldump' ? 'C:/MariaDB/bin/mysqldump.exe' : fb);
    try {
      expect(resolveMysqldump({}, denied, () => [])).toBe('C:/MariaDB/bin/mysqldump.exe');
      // ohne Sandbox: falscher Pfad wird weiterhin abgelehnt
      expect(resolveMysqldump({}, () => false, () => [])).toBeNull();
    } finally {
      g.GetConvar = old;
    }
  });
});
