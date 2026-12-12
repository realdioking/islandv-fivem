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
  it('OPEN-C4: 14 Tage alles, bis 90 Tage ein Backup je Woche, älter löschen; manuelle/fremde nie', async () => {
    const { backupsToDelete } = await import('../src/server/core/backup');
    const now = new Date(2026, 11, 12, 12, 0, 0);
    const n = (d: Date, extra = '') => `backup_islandv_fivem_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_04-00-00${extra}.sql`;
    const daysAgo = (k: number, h = 4) => new Date(2026, 11, 12 - k, h, 0, 0);
    const recent = n(daysAgo(3));
    // Woche mit Mo 16.11. – So 22.11.2026: drei Backups, nur das neueste (Sa 21.11.) bleibt
    const w1 = n(new Date(2026, 10, 16, 4)), w2 = n(new Date(2026, 10, 18, 4)), w3 = n(new Date(2026, 10, 21, 4));
    const old = n(daysAgo(120));
    const manual = n(daysAgo(200), '_manuell');
    const foreign = n(daysAgo(200)).replace('islandv_fivem', 'andere_db');
    const del = backupsToDelete([recent, w1, w2, w3, old, manual, foreign, 'notizen.txt'], 'islandv_fivem', now);
    expect(del).toEqual([old, w1, w2].sort());
  });
});
