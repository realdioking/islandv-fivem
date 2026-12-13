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
  it('13.12.2026: Aufbewahrung live über /settings (backup.keepAllDays/keepWeeklyDays)', async () => {
    const { backupsToDelete } = await import('../src/server/core/backup');
    const SS = await import('../src/server/core/server-settings');
    const q = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as unknown as import('../src/server/core/db').Queryable;
    const now = new Date(2026, 11, 12, 12, 0, 0);
    const n = (k: number) => `backup_islandv_fivem_2026-12-${String(12 - k).padStart(2, '0')}_04-00-00.sql`;
    try {
      expect(backupsToDelete([n(5)], 'islandv_fivem', now)).toEqual([]);
      await SS.setSetting(q, 'backup.keepAllDays', 3, 1);
      await SS.setSetting(q, 'backup.keepWeeklyDays', 7, 1);
      expect(backupsToDelete([n(2), n(10)], 'islandv_fivem', now)).toEqual([n(10)]);
    } finally {
      SS.resetSettingValues();
    }
  });
  it('12.12.2026: .sql.gz zählt für Aufbewahrung; jüngste Sicherung auch mit Zusatz', async () => {
    const { backupsToDelete, newestBackupAt } = await import('../src/server/core/backup');
    const now = new Date(2026, 11, 12, 12, 0, 0);
    const old = 'backup_islandv_fivem_2026-08-01_04-00-00.sql.gz';
    expect(backupsToDelete([old, 'backup_islandv_fivem_2026-12-11_04-00-00.sql.gz'], 'islandv_fivem', now)).toEqual([old]);
    expect(
      newestBackupAt(['backup_islandv_fivem_2026-12-11_04-00-00.sql.gz', 'backup_islandv_fivem_2026-12-12_08-30-00_vor-migration.sql', 'backup_andere_2026-12-12_11-00-00.sql', 'x.txt'], 'islandv_fivem'),
    ).toEqual(new Date(2026, 11, 12, 8, 30, 0));
    expect(newestBackupAt([], 'islandv_fivem')).toBeNull();
  });
  it('12.12.2026: gzip-Komprimierung (node:zlib) ersetzt die .sql; abgeschaltet oder fehlende Datei → .sql bleibt', async () => {
    const { compressBackup } = await import('../src/server/core/backup');
    const { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { gunzipSync } = await import('node:zlib');
    const dir = mkdtempSync(join(tmpdir(), 'iv-backup-'));
    try {
      const file = join(dir, 'backup_islandv_fivem_2026-12-12_04-00-00.sql');
      const dump = 'INSERT INTO x VALUES (1);\n'.repeat(1000);
      writeFileSync(file, dump);
      expect(await compressBackup(file, { enabled: false })).toBe(file);
      const gz = await compressBackup(file, { enabled: true, fallback: null });
      expect(gz).toBe(file + '.gz');
      expect(existsSync(file)).toBe(false);
      expect(gunzipSync(readFileSync(gz)).toString()).toBe(dump);
      const missing = join(dir, 'fehlt.sql');
      expect(await compressBackup(missing, { enabled: true, fallback: null })).toBe(missing);
      expect(existsSync(missing + '.gz')).toBe(false);
      // Sandbox verweigert Node das Lesen → Ausweg (unter Windows PowerShell) übernimmt; fehlende Datei nie
      const sandboxed = join(dir, 'backup_islandv_fivem_2026-12-12_08-00-00.sql');
      writeFileSync(sandboxed, 'dump');
      const denied = async () => {
        throw Object.assign(new Error('Access to this API has been restricted'), { code: 'ERR_ACCESS_DENIED' });
      };
      const used: string[] = [];
      const fallback = async (src: string, dst: string) => {
        used.push(src);
        writeFileSync(dst, 'gz');
      };
      expect(await compressBackup(sandboxed, { enabled: true, gzip: denied, fallback })).toBe(sandboxed + '.gz');
      expect(used).toEqual([sandboxed]);
      expect(existsSync(sandboxed)).toBe(false);
      expect(await compressBackup(join(dir, 'weg.sql'), { enabled: true, fallback })).toBe(join(dir, 'weg.sql'));
      expect(used).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('12.12.2026: Kopie nach islandv_backup_copy_dir mit derselben Aufbewahrung', async () => {
    const { copyBackup } = await import('../src/server/core/backup');
    const { mkdtempSync, writeFileSync, readdirSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const src = mkdtempSync(join(tmpdir(), 'iv-backup-src-'));
    const dst = mkdtempSync(join(tmpdir(), 'iv-backup-dst-'));
    try {
      const file = join(src, 'backup_islandv_fivem_2026-12-12_04-00-00.sql.gz');
      writeFileSync(file, 'x');
      writeFileSync(join(dst, 'backup_islandv_fivem_2026-01-01_04-00-00.sql.gz'), 'alt');
      writeFileSync(join(dst, 'eigene-datei.txt'), 'bleibt');
      expect(await copyBackup(file, join(dst, 'neu'), 'islandv_fivem', new Date(2026, 11, 12, 5))).toBe(true);
      expect(readdirSync(join(dst, 'neu'))).toEqual(['backup_islandv_fivem_2026-12-12_04-00-00.sql.gz']);
      await copyBackup(file, dst, 'islandv_fivem', new Date(2026, 11, 12, 5));
      expect(readdirSync(dst).sort()).toEqual(['backup_islandv_fivem_2026-12-12_04-00-00.sql.gz', 'eigene-datei.txt', 'neu']);
    } finally {
      rmSync(src, { recursive: true, force: true });
      rmSync(dst, { recursive: true, force: true });
    }
  });
});
