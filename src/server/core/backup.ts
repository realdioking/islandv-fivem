import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, unlinkSync, type WriteStream } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, join, normalize } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { loadConfig } from './config';
import { createLogger } from './logger';
import { defineSetting } from './server-settings';
import { every } from './timers';

/**
 * CORE-04 Datenbank-Backup (Load/DatabaseBackup.cs, Main.cs): Vollbackup mit mysqldump beim Serverstart und alle
 * 4 Stunden in den Ordner „Backups“ (backup_<db>_<yyyy-MM-dd_HH-mm-ss>.sql).
 *
 * - mysqldump: Convar `islandv_mysqldump` (Bestand: MysqldumpPath), sonst PATH, sonst übliche Installationsordner
 *   (alle „MariaDB *“- und „MySQL Server *“-Versionen statt einer festen Liste).
 * - Zugangsdaten aus `islandv_mysql` (URL); das Passwort geht wie im Bestand nur über MYSQL_PWD an den Prozess,
 *   nie auf die Kommandozeile oder ins Log.
 * - Zielordner: Convar `islandv_backup_dir`, sonst „Backups“ im Serverordner (Bestand: Ordner der Server-DLL).
 * - Abweichung: Der Bestand wartete höchstens 2 min und meldete Erfolg auch bei abgebrochenem Dump. Port meldet
 *   Erfolg nur bei Exit-Code 0; ein Dump, der länger als 10 min läuft, wird beendet und als Fehler gemeldet.
 *   Alte Backups räumt die Aufbewahrung unten auf (OPEN-C4).
 * - 12.12.2026: Jede fertige Sicherung wird mit gzip (node:zlib) komprimiert (`.sql.gz`, Convar
 *   `islandv_backup_compress false` schaltet das ab). Verweigert die Sandbox das Lesen, bleibt die `.sql` liegen.
 *   Optional wird jede Sicherung zusätzlich nach `islandv_backup_copy_dir` kopiert (Netzlaufwerk/anderer Datenträger,
 *   Schutz bei Plattenausfall); dort gilt dieselbe Aufbewahrung. `lastBackupTime()` liefert die jüngste erfolgreiche
 *   Sicherung – Löschjobs (z. B. core/log-retention.ts) laufen nur, wenn sie jünger als 24 h ist.
 * - FXServer-Sandbox (BUG-148): Node-Resources dürfen außerhalb der Resource-Ordner weder lesen noch schreiben und
 *   keine Programme starten. Deshalb schreibt mysqldump die Datei selbst (--result-file), Dateiprüfungen, die die
 *   Sandbox verweigert, gelten als „nicht gefunden“ (eine gesetzte Convar wird dann ohne Prüfung genutzt), und
 *   server.cfg braucht `add_unsafe_child_process_permission islandv` sowie `islandv_mysqldump`/`islandv_backup_dir`.
 * - Gesamtprüfung 13.12.2026: Dieselbe Sandbox gilt unter Linux. Erkannt wird sie am Fehler (ERR_ACCESS_DENIED /
 *   „Access to this API has been restricted“); dann weichen Auflisten/Löschen/Kopieren/Komprimieren auf
 *   ls/rm/cp/gzip aus (ohne Shell, Argument-Array, absolute Pfade mit Rückfall auf PATH). Windows unverändert (cmd/PowerShell).
 */
const log = createLogger('backup');
export const BACKUP_INTERVAL_MS = 4 * 60 * 60 * 1000;
const TIMEOUT_MS = 10 * 60 * 1000;
/** Gesamtprüfung 13.12.2026: Wartezeit auf das Ende von mysqldump nach dem Abbruch (Zeitlimit) */
const KILL_GRACE_MS = 30_000;

export interface DbTarget {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

export function parseMysqlUrl(url: string): DbTarget | null {
  try {
    const u = new URL(url);
    const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!database) return null;
    return {
      host: u.hostname || 'localhost',
      port: u.port || '3306',
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database,
    };
  } catch {
    return null;
  }
}

/** yyyy-MM-dd_HH-mm-ss */
export function backupStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function resolveMysqldump(env: NodeJS.ProcessEnv = process.env, rawExists: (f: string) => boolean = existsSync, list: (d: string) => string[] = safeList): string | null {
  let denied = false;
  const exists = (file: string): boolean => {
    try {
      return rawExists(file);
    } catch {
      denied = true; // Sandbox verweigert den Zugriff
      return false;
    }
  };
  const configured = GetConvar('islandv_mysqldump', '').trim();
  if (configured && (exists(configured) || denied)) return configured;
  const exe = process.platform === 'win32' ? 'mysqldump.exe' : 'mysqldump';
  for (const part of (env.PATH ?? env.Path ?? '').split(process.platform === 'win32' ? ';' : ':')) {
    if (!part.trim()) continue;
    const c = join(part.trim(), exe);
    if (exists(c)) return c;
  }
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)']].filter((r): r is string => !!r)) {
    const dirs = [
      join(root, 'MariaDB'),
      ...list(root)
        .filter((d) => /^MariaDB /i.test(d))
        .map((d) => join(root, d)),
    ];
    const mysqlRoot = join(root, 'MySQL');
    dirs.push(
      ...list(mysqlRoot)
        .filter((d) => /^MySQL Server /i.test(d))
        .map((d) => join(mysqlRoot, d)),
    );
    for (const d of dirs.sort().reverse()) {
      const c = join(d, 'bin', exe);
      if (exists(c)) return c;
    }
  }
  return null;
}
function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

let running = false;

/** `label` (z. B. „vor-migration“) hängt an den Dateinamen an – solche Backups löscht die Aufbewahrung nie. */
export async function runBackup(now = new Date(), label = ''): Promise<string | null> {
  if (running) return null;
  const target = parseMysqlUrl(loadConfig().mysqlUrl);
  if (!target) {
    log.warn('Keine gültige Datenbank-URL (islandv_mysql) – Backup übersprungen.');
    return null;
  }
  const dump = resolveMysqldump();
  if (!dump) {
    log.warn("mysqldump nicht gefunden. Backup übersprungen. Optional per Convar 'islandv_mysqldump' setzen.");
    return null;
  }
  const dir = backupDir();
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // Sandbox: Ordner kann nicht angelegt/geprüft werden – er muss bestehen, mysqldump meldet sonst den Fehler
  }
  const suffix = /^[a-z0-9-]{1,32}$/.test(label) ? `_${label}` : '';
  const file = join(dir, `backup_${target.database}_${backupStamp(now)}${suffix}.sql`);
  running = true;
  let dumpComplete = false;
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const args = [
        `--host=${target.host}`,
        `--port=${target.port}`,
        `--user=${target.user}`,
        '--single-transaction',
        '--routines',
        '--triggers',
        '--events',
        `--result-file=${file}`,
        target.database,
      ];
      const child = spawn(dump, args, {
        env: { ...process.env, MYSQL_PWD: target.password },
        windowsHide: true,
      });
      let stderr = '';
      child.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));
      // Gesamtprüfung 13.12.2026: beim Zeitlimit erst nach dem Ende des Kindprozesses abbrechen – sonst schreibt
      // mysqldump noch in die Datei, während der catch-Zweig sie löschen will. Endet er nicht binnen KILL_GRACE_MS,
      // wird trotzdem abgebrochen (das Löschen versucht es dann trotzdem und meldet einen Fehlschlag laut).
      let timedOut = false;
      let grace: ReturnType<typeof setTimeout> | null = null;
      const timeoutError = () => new Error('mysqldump hat das Zeitlimit überschritten');
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
        grace = setTimeout(() => reject(timeoutError()), KILL_GRACE_MS);
      }, TIMEOUT_MS);
      child.on('error', (e) => {
        clearTimeout(timer);
        if (grace) clearTimeout(grace);
        reject(e);
      });
      child.on('close', (c) => {
        clearTimeout(timer);
        if (grace) clearTimeout(grace);
        if (timedOut) return reject(timeoutError());
        if (c !== 0 && stderr.trim()) log.warn(`mysqldump Warnung/Fehler: ${stderr.trim()}`);
        resolve(c ?? -1);
      });
    });
    dumpComplete = code === 0;
    if (code !== 0) {
      log.error(`Backup fehlgeschlagen (Exit-Code ${code}): ${file}`);
      await removeFile(file).catch((e) => log.error(`Unvollständige Sicherung nicht löschbar: ${file}`, e)); // 13.12.2026: halbe/leere Datei darf nicht als Sicherung gelten (Log-Aufbewahrung, Wochenbackup)
      return null;
    }
    const finalFile = await compressBackup(file);
    lastSuccessAt = new Date();
    log.info(`Vollbackup erstellt: ${finalFile}`);
    // OPEN-C4: alte Backups erst nach einem erfolgreichen neuen Backup aufräumen
    await pruneBackups(dir, target.database, now).catch((e) => log.error('Alte Backups konnten nicht aufgeräumt werden', e));
    const copyDir = GetConvar('islandv_backup_copy_dir', '').trim();
    if (copyDir) await copyBackup(finalFile, copyDir, target.database, now);
    return finalFile;
  } catch (e) {
    const denied = e instanceof Error && /permission|ERR_ACCESS_DENIED/i.test(`${e.message} ${(e as NodeJS.ErrnoException).code ?? ''}`);
    log.error(denied ? 'Backup fehlgeschlagen: FXServer erlaubt den Start von mysqldump nicht (server.cfg: add_unsafe_child_process_permission islandv)' : 'Backup fehlgeschlagen', e);
    // Gesamtprüfung 13.12.2026: z. B. Zeitlimit – halbe Datei entfernen, und zwar ohne existsSync (in der
    // FXServer-Sandbox gesperrt: warf hier „Access to this API has been restricted“ als unbehandelte Ablehnung bzw.
    // lieferte false, die halbe .sql galt dann als jüngste Sicherung). Dieselbe Löschfunktion wie im Exit-Code-Zweig
    // (mit cmd-Ausweg); nur wenn der Dump selbst nicht fertig wurde – eine fertige Sicherung bleibt bei späteren Fehlern.
    if (!dumpComplete) {
      await removeFile(file).catch((err: unknown) => {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return; // Dump nie gestartet – keine Datei
        log.error(`Unvollständige Sicherung nicht löschbar – bitte manuell entfernen: ${file}`, err);
      });
    }
    return null;
  } finally {
    running = false;
  }
}

/* ---------- OPEN-C4: Aufbewahrung (Betreiber 12.12.2026) ----------
 * Alles der letzten 14 Tage bleibt; ältere Backups bis 90 Tage: je Kalenderwoche nur das neueste; älter wird gelöscht.
 * Manuelle Backups (Name endet auf „_manuell.sql“) und fremde Dateien werden nie angefasst. */
export const KEEP_ALL_DAYS = 14;
export const KEEP_WEEKLY_DAYS = 90;
/** 13.12.2026: Aufbewahrung live über /settings (Standard = Betreiberfestlegung 12.12.2026) */
const S_KEEP_ALL = defineSetting({ key: 'backup.keepAllDays', label: 'Sicherungen: alle behalten (Tage)', category: 'Server', type: 'int', default: KEEP_ALL_DAYS, min: 3, max: 365 });
const S_KEEP_WEEKLY = defineSetting({ key: 'backup.keepWeeklyDays', label: 'Sicherungen: je Woche eine behalten bis (Tage)', category: 'Server', type: 'int', default: KEEP_WEEKLY_DAYS, min: 7, max: 3650, hint: 'mindestens so lang wie „alle behalten“; ältere werden gelöscht' });
const BACKUP_FILE = /^backup_(.+)_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.sql(?:\.gz)?$/;
/** wie BACKUP_FILE, aber auch mit Zusatz (vor-migration, manuell …) – für „wann war die letzte Sicherung“ */
const ANY_BACKUP_FILE = /^backup_(.+)_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:_[a-z0-9-]{1,32})?\.sql(?:\.gz)?$/;
const DAY_MS = 86_400_000;

/** Montag 00:00 der Woche als Schlüssel */
function weekKey(d: Date): string {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return `${m.getFullYear()}-${m.getMonth()}-${m.getDate()}`;
}

function backupDate(re: RegExp, name: string, database: string): Date | null {
  const m = re.exec(name);
  if (!m || m[1] !== database) return null;
  const [y, mo, d, h, mi, se] = m.slice(2, 8).map(Number) as [number, number, number, number, number, number];
  return new Date(y, mo - 1, d, h, mi, se);
}

/** Zeitpunkt der jüngsten Sicherung dieser Datenbank laut Dateinamen (auch mit Zusatz, auch .sql.gz) */
export function newestBackupAt(names: readonly string[], database: string): Date | null {
  let best: Date | null = null;
  for (const name of names) {
    const at = backupDate(ANY_BACKUP_FILE, name, database);
    if (at && (!best || at > best)) best = at;
  }
  return best;
}

/** Welche Backup-Dateien nach der Aufbewahrungsregel gelöscht werden (reine Logik, getestet). */
export function backupsToDelete(names: readonly string[], database: string, now: Date): string[] {
  const parsed: { name: string; at: Date }[] = [];
  for (const name of names) {
    const at = backupDate(BACKUP_FILE, name, database);
    if (at) parsed.push({ name, at });
  }
  const del: string[] = [];
  const weekly = new Map<string, { name: string; at: Date }>();
  const keepAll = S_KEEP_ALL.get();
  const keepWeekly = Math.max(keepAll, S_KEEP_WEEKLY.get());
  for (const b of parsed) {
    const age = (now.getTime() - b.at.getTime()) / DAY_MS;
    if (age <= keepAll) continue;
    if (age > keepWeekly) {
      del.push(b.name);
      continue;
    }
    const k = weekKey(b.at);
    const cur = weekly.get(k);
    if (!cur) weekly.set(k, b);
    else if (b.at > cur.at) {
      del.push(cur.name);
      weekly.set(k, b);
    } else del.push(b.name);
  }
  return del.sort();
}

/** Befehl ausführen (Sandbox-Ausweg unter Windows: Dateien listen/löschen über cmd) */
function runCmd(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('cmd.exe', ['/d', '/c', ...args], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, out }));
  });
}

/**
 * Gesamtprüfung 13.12.2026 (Linux-VPS): Die FXServer-Sandbox verweigert auch unter Linux Dateizugriffe außerhalb der
 * Resource („Access to this API has been restricted. Use --allow-fs-read“, Code ERR_ACCESS_DENIED). Erkannt wird das
 * am Fehler, nicht an der Plattform.
 */
export function isSandboxDenied(e: unknown): boolean {
  const err = e as NodeJS.ErrnoException | undefined;
  if (err?.code === 'ERR_ACCESS_DENIED') return true;
  return /Access to this API has been restricted|--allow-fs-(read|write)/i.test(err instanceof Error ? err.message : String(e));
}

/** Ausweg unter Windows (wie bisher bei jedem Fehler) bzw. – plattformunabhängig – bei verweigertem Zugriff */
const useWindowsFallback = (_e: unknown) => process.platform === 'win32';
const usePosixFallback = (e: unknown) => process.platform !== 'win32' && isSandboxDenied(e);

/** Programmpfade unter Linux: zuerst die üblichen absoluten Pfade, zuletzt die PATH-Suche */
const POSIX_TOOLS = {
  ls: ['/bin/ls', '/usr/bin/ls', 'ls'],
  rm: ['/bin/rm', '/usr/bin/rm', 'rm'],
  cp: ['/bin/cp', '/usr/bin/cp', 'cp'],
  gzip: ['/bin/gzip', '/usr/bin/gzip', 'gzip'],
} as const;

/**
 * Gesamtprüfung 13.12.2026: Programm ohne Shell starten (Argument-Array, kein shell:true – keine Interpolation von
 * Pfaden). Fehlt ein Kandidat (ENOENT), wird der nächste versucht.
 */
export async function runPosix(tool: keyof typeof POSIX_TOOLS, args: string[]): Promise<{ code: number; out: string; err: string }> {
  let last: unknown = null;
  for (const exe of POSIX_TOOLS[tool]) {
    try {
      return await new Promise((resolve, reject) => {
        const child = spawn(exe, args, { windowsHide: true });
        let out = '';
        let err = '';
        child.stdout?.on('data', (d: Buffer) => (out += d.toString()));
        child.stderr?.on('data', (d: Buffer) => (err += d.toString()));
        child.on('error', reject);
        child.on('close', (code) => resolve({ code: code ?? -1, out, err }));
      });
    } catch (e) {
      last = e;
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
    }
  }
  throw last ?? new Error(`${tool} nicht gefunden`);
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return readdirSync(dir);
  } catch (e) {
    if (useWindowsFallback(e)) {
      // FXServer-Sandbox: kein Lesezugriff außerhalb der Resource → über cmd (nur Dateinamen)
      // cmd deutet „/“ als Schalter → Pfad mit „\“ übergeben
      const r = await runCmd(['dir', '/b', '/a-d', normalize(dir)]);
      return r.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    }
    if (!usePosixFallback(e)) throw e;
    // Gesamtprüfung 13.12.2026: Linux-Ausweg – nur Namen, eine Zeile je Eintrag
    const r = await runPosix('ls', ['-1A', '--', dir]);
    if (r.code !== 0) throw new Error(`ls fehlgeschlagen (${r.code}): ${r.err.trim().slice(0, 300)}`);
    return r.out.split(/\r?\n/).filter((l) => l.length > 0);
  }
}

async function removeFile(path: string): Promise<void> {
  try {
    unlinkSync(path);
  } catch (e) {
    if (useWindowsFallback(e)) {
      const r = await runCmd(['del', '/q', '/f', normalize(path)]);
      if (r.code !== 0) throw new Error(`del fehlgeschlagen (${r.code})`);
      return;
    }
    if (!usePosixFallback(e)) throw e;
    // Gesamtprüfung 13.12.2026: Linux-Ausweg (rm -f: fehlende Datei ist kein Fehler)
    const r = await runPosix('rm', ['-f', '--', path]);
    if (r.code !== 0) throw new Error(`rm fehlgeschlagen (${r.code}): ${r.err.trim().slice(0, 300)}`);
  }
}

function backupDir(): string {
  return GetConvar('islandv_backup_dir', '').trim() || join(process.cwd(), 'Backups');
}

let lastSuccessAt: Date | null = null;

/**
 * Jüngste erfolgreiche Sicherung: aus diesem Serverlauf oder – nach einem Neustart – aus den Dateinamen im
 * Backup-Ordner. null, wenn keine Sicherung bekannt ist (oder der Ordner nicht lesbar ist).
 */
export async function lastBackupTime(): Promise<Date | null> {
  const target = parseMysqlUrl(loadConfig().mysqlUrl);
  let fromFiles: Date | null = null;
  if (target) {
    try {
      fromFiles = newestBackupAt(await listDir(backupDir()), target.database);
    } catch {
      fromFiles = null;
    }
  }
  if (!lastSuccessAt) return fromFiles;
  return fromFiles && fromFiles > lastSuccessAt ? fromFiles : lastSuccessAt;
}

/** Für Tests */
export function setLastBackupForTests(at: Date | null): void {
  lastSuccessAt = at;
}

/** gzip mit node:zlib; wirft bei Fehlern (halbe .gz wird entfernt) */
async function gzipWithNode(file: string, gz: string): Promise<void> {
  let output: WriteStream | null = null;
  try {
    // Quelle zuerst öffnen: fehlt sie oder verweigert die Sandbox das Lesen, entsteht gar keine .gz
    const input = createReadStream(file);
    await once(input, 'open');
    output = createWriteStream(gz);
    await pipeline(input, createGzip({ level: 6 }), output);
  } catch (e) {
    if (output) {
      // Windows: erst nach dem Schließen löschbar
      if (!output.closed) await once(output, 'close').catch(() => undefined);
      try {
        unlinkSync(gz);
      } catch {
        // keine halbe .gz vorhanden
      }
    }
    throw e;
  }
}

/**
 * FXServer-Sandbox (BUG-148): Node darf außerhalb der Resource nicht lesen, Kindprozesse sind aber erlaubt.
 * Unter Windows komprimiert dann PowerShell mit .NET-GZipStream (echtes gzip, kein Zusatzprogramm). Pfade gehen nur
 * über Umgebungsvariablen an das Skript, nie in den Befehlstext.
 */
function gzipWithPowerShell(file: string, gz: string): Promise<void> {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'try {',
    '  $i = [IO.File]::OpenRead($env:IV_GZ_SRC)',
    '  try { $o = [IO.File]::Create($env:IV_GZ_DST); try { $g = New-Object IO.Compression.GZipStream($o, [IO.Compression.CompressionLevel]::Optimal); $i.CopyTo($g); $g.Dispose() } finally { $o.Dispose() } } finally { $i.Dispose() }',
    '} catch { Remove-Item -LiteralPath $env:IV_GZ_DST -ErrorAction SilentlyContinue; throw }',
  ].join('\n');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, IV_GZ_SRC: normalize(file), IV_GZ_DST: normalize(gz) },
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`PowerShell-gzip fehlgeschlagen (${code}): ${stderr.trim().slice(0, 300)}`))));
  });
}

/**
 * Gesamtprüfung 13.12.2026: Linux-Ausweg der Komprimierung, wenn Node nicht lesen/schreiben darf. gzip schreibt selbst
 * (-k: Original behalten, -f: vorhandene halbe .gz überschreiben); danach prüft gzip -t das Archiv – nur ein geprüftes
 * Archiv gilt (strenger als der Windows-Weg, der nur den Exit-Code von PowerShell prüft). Bei Fehlern wird die .gz
 * entfernt, die .sql bleibt.
 */
async function gzipWithPosix(file: string, gz: string): Promise<void> {
  if (gz !== `${file}.gz`) throw new Error('gzip-Ausweg erwartet <Datei>.gz');
  const drop = () => runPosix('rm', ['-f', '--', gz]).catch(() => undefined);
  const r = await runPosix('gzip', ['-k', '-f', '--', file]);
  if (r.code !== 0) {
    await drop();
    throw new Error(`gzip fehlgeschlagen (${r.code}): ${r.err.trim().slice(0, 300)}`);
  }
  const t = await runPosix('gzip', ['-t', '--', gz]);
  if (t.code !== 0) {
    await drop();
    throw new Error(`gzip-Prüfung fehlgeschlagen (${t.code}): ${t.err.trim().slice(0, 300)}`);
  }
}

export interface CompressOptions {
  enabled?: boolean;
  /** für Tests austauschbar */
  gzip?: (file: string, gz: string) => Promise<void>;
  /** Ausweg, wenn Node nicht lesen darf (Standard: PowerShell unter Windows, sonst gzip – Gesamtprüfung 13.12.2026) */
  fallback?: ((file: string, gz: string) => Promise<void>) | null;
}

/**
 * gzip-Komprimierung einer fertigen Sicherung (node:zlib, kein Zusatzpaket). Liefert den Pfad der Datei, die
 * jetzt gilt: `.sql.gz` bei Erfolg (die `.sql` wird gelöscht), sonst unverändert die `.sql`.
 */
export async function compressBackup(file: string, opts: CompressOptions = {}): Promise<string> {
  const enabled = opts.enabled ?? GetConvar('islandv_backup_compress', 'true') !== 'false';
  if (!enabled || file.endsWith('.gz')) return file;
  const gz = `${file}.gz`;
  const fallback = opts.fallback === undefined ? (process.platform === 'win32' ? gzipWithPowerShell : gzipWithPosix) : opts.fallback;
  try {
    try {
      await (opts.gzip ?? gzipWithNode)(file, gz);
    } catch (e) {
      // fehlende Datei → kein Ausweg nötig; verweigerter Zugriff (Sandbox) → über den Ausweg
      if (!fallback || (e as NodeJS.ErrnoException)?.code === 'ENOENT') throw e;
      // Gesamtprüfung 13.12.2026: unter Linux nur bei verweigertem Zugriff (Sandbox) auf gzip ausweichen
      if (process.platform !== 'win32' && opts.fallback === undefined && !isSandboxDenied(e)) throw e;
      await fallback(file, gz);
    }
    await removeFile(file);
    return gz;
  } catch (e) {
    log.warn(`Backup konnte nicht komprimiert werden (bleibt unkomprimiert): ${e instanceof Error ? e.message : String(e)}`);
    return file;
  }
}

/** Sicherung zusätzlich in einen zweiten Ordner kopieren und dort dieselbe Aufbewahrung anwenden */
export async function copyBackup(file: string, copyDir: string, database: string, now = new Date()): Promise<boolean> {
  const dest = join(copyDir, basename(file));
  try {
    try {
      mkdirSync(copyDir, { recursive: true });
    } catch {
      // Sandbox: Ordner muss bestehen
    }
    try {
      await copyFile(file, dest);
    } catch (e) {
      if (useWindowsFallback(e)) {
        // FXServer-Sandbox: kein Zugriff außerhalb der Resource → über cmd kopieren
        const r = await runCmd(['copy', '/y', normalize(file), normalize(dest)]);
        if (r.code !== 0) throw new Error(`copy fehlgeschlagen (${r.code})`);
      } else if (usePosixFallback(e)) {
        // Gesamtprüfung 13.12.2026: Linux-Ausweg
        const r = await runPosix('cp', ['--', file, dest]);
        if (r.code !== 0) throw new Error(`cp fehlgeschlagen (${r.code}): ${r.err.trim().slice(0, 300)}`);
      } else throw e;
    }
    log.info(`Backup-Kopie abgelegt: ${dest}`);
  } catch (e) {
    log.error(`Backup konnte nicht nach ${copyDir} kopiert werden`, e);
    return false;
  }
  await pruneBackups(copyDir, database, now).catch((e) => log.error(`Alte Backups in ${copyDir} konnten nicht aufgeräumt werden`, e));
  return true;
}

export async function pruneBackups(dir: string, database: string, now = new Date()): Promise<number> {
  const del = backupsToDelete(await listDir(dir), database, now);
  for (const name of del) await removeFile(join(dir, name));
  if (del.length) log.info(`Alte Backups gelöscht (${del.length}): ${del.join(', ')}`);
  return del.length;
}

const afterStartup: { name: string; fn: () => Promise<void> }[] = [];
/**
 * Aufräumarbeiten, die im Bestand beim Start Daten löschten (z. B. alte Logs), laufen im Port erst nach dem
 * erfolgreichen Start-Backup – ohne Backup wird nichts gelöscht (Vorgabe: keine Löschung ohne Sicherung).
 */
export function afterStartupBackup(name: string, fn: () => Promise<void>): void {
  afterStartup.push({ name, fn });
}

/** DatabaseBackup.RunInitialAndSchedule */
export function registerDatabaseBackup(): void {
  void runBackup()
    .catch((e) => {
      log.error('Start-Backup fehlgeschlagen', e);
      return null;
    })
    .then(async (file) => {
      if (!file) {
        if (afterStartup.length) log.warn(`Kein Start-Backup – Aufräumen übersprungen: ${afterStartup.map((a) => a.name).join(', ')}`);
        return;
      }
      for (const a of afterStartup) {
        try {
          await a.fn();
        } catch (e) {
          log.error(`Aufräumen ${a.name} fehlgeschlagen`, e);
        }
      }
    });
  every('databaseBackup', BACKUP_INTERVAL_MS, () => void runBackup());
}
