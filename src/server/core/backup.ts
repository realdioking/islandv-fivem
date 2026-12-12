import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config";
import { createLogger } from "./logger";
import { every } from "./timers";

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
 *   Alte Backups werden wie im Bestand nicht gelöscht (Speicherplatz im Blick behalten, OPEN-C4).
 * - FXServer-Sandbox (BUG-148): Node-Resources dürfen außerhalb der Resource-Ordner weder lesen noch schreiben und
 *   keine Programme starten. Deshalb schreibt mysqldump die Datei selbst (--result-file), Dateiprüfungen, die die
 *   Sandbox verweigert, gelten als „nicht gefunden“ (eine gesetzte Convar wird dann ohne Prüfung genutzt), und
 *   server.cfg braucht `add_unsafe_child_process_permission islandv` sowie `islandv_mysqldump`/`islandv_backup_dir`.
 */
const log = createLogger("backup");
export const BACKUP_INTERVAL_MS = 4 * 60 * 60 * 1000;
const TIMEOUT_MS = 10 * 60 * 1000;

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
    const database = decodeURIComponent(u.pathname.replace(/^\//, ""));
    if (!database) return null;
    return {
      host: u.hostname || "localhost",
      port: u.port || "3306",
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
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function resolveMysqldump(
  env: NodeJS.ProcessEnv = process.env,
  rawExists: (f: string) => boolean = existsSync,
  list: (d: string) => string[] = safeList,
): string | null {
  let denied = false;
  const exists = (file: string): boolean => {
    try {
      return rawExists(file);
    } catch {
      denied = true; // Sandbox verweigert den Zugriff
      return false;
    }
  };
  const configured = GetConvar("islandv_mysqldump", "").trim();
  if (configured && (exists(configured) || denied)) return configured;
  const exe = process.platform === "win32" ? "mysqldump.exe" : "mysqldump";
  for (const part of (env.PATH ?? env.Path ?? "").split(
    process.platform === "win32" ? ";" : ":",
  )) {
    if (!part.trim()) continue;
    const c = join(part.trim(), exe);
    if (exists(c)) return c;
  }
  for (const root of [env.ProgramFiles, env["ProgramFiles(x86)"]].filter(
    (r): r is string => !!r,
  )) {
    const dirs = [
      join(root, "MariaDB"),
      ...list(root)
        .filter((d) => /^MariaDB /i.test(d))
        .map((d) => join(root, d)),
    ];
    const mysqlRoot = join(root, "MySQL");
    dirs.push(
      ...list(mysqlRoot)
        .filter((d) => /^MySQL Server /i.test(d))
        .map((d) => join(mysqlRoot, d)),
    );
    for (const d of dirs.sort().reverse()) {
      const c = join(d, "bin", exe);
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

export async function runBackup(now = new Date()): Promise<string | null> {
  if (running) return null;
  const target = parseMysqlUrl(loadConfig().mysqlUrl);
  if (!target) {
    log.warn(
      "Keine gültige Datenbank-URL (islandv_mysql) – Backup übersprungen.",
    );
    return null;
  }
  const dump = resolveMysqldump();
  if (!dump) {
    log.warn(
      "mysqldump nicht gefunden. Backup übersprungen. Optional per Convar 'islandv_mysqldump' setzen.",
    );
    return null;
  }
  const dir =
    GetConvar("islandv_backup_dir", "").trim() ||
    join(process.cwd(), "Backups");
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // Sandbox: Ordner kann nicht angelegt/geprüft werden – er muss bestehen, mysqldump meldet sonst den Fehler
  }
  const file = join(dir, `backup_${target.database}_${backupStamp(now)}.sql`);
  running = true;
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const args = [
        `--host=${target.host}`,
        `--port=${target.port}`,
        `--user=${target.user}`,
        "--single-transaction",
        "--routines",
        "--triggers",
        "--events",
        `--result-file=${file}`,
        target.database,
      ];
      const child = spawn(dump, args, {
        env: { ...process.env, MYSQL_PWD: target.password },
        windowsHide: true,
      });
      let stderr = "";
      child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("mysqldump hat das Zeitlimit überschritten"));
      }, TIMEOUT_MS);
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (c) => {
        clearTimeout(timer);
        if (c !== 0 && stderr.trim())
          log.warn(`mysqldump Warnung/Fehler: ${stderr.trim()}`);
        resolve(c ?? -1);
      });
    });
    if (code !== 0) {
      log.error(`Backup fehlgeschlagen (Exit-Code ${code}): ${file}`);
      return null;
    }
    log.info(`Vollbackup erstellt: ${file}`);
    return file;
  } catch (e) {
    const denied =
      e instanceof Error &&
      /permission|ERR_ACCESS_DENIED/i.test(
        `${e.message} ${(e as NodeJS.ErrnoException).code ?? ""}`,
      );
    log.error(
      denied
        ? "Backup fehlgeschlagen: FXServer erlaubt den Start von mysqldump nicht (server.cfg: add_unsafe_child_process_permission islandv)"
        : "Backup fehlgeschlagen",
      e,
    );
    return null;
  } finally {
    running = false;
  }
}

const afterStartup: { name: string; fn: () => Promise<void> }[] = [];
/**
 * Aufräumarbeiten, die im Bestand beim Start Daten löschten (z. B. alte Logs), laufen im Port erst nach dem
 * erfolgreichen Start-Backup – ohne Backup wird nichts gelöscht (Vorgabe: keine Löschung ohne Sicherung).
 */
export function afterStartupBackup(
  name: string,
  fn: () => Promise<void>,
): void {
  afterStartup.push({ name, fn });
}

/** DatabaseBackup.RunInitialAndSchedule */
export function registerDatabaseBackup(): void {
  void runBackup()
    .catch((e) => {
      log.error("Start-Backup fehlgeschlagen", e);
      return null;
    })
    .then(async (file) => {
      if (!file) {
        if (afterStartup.length)
          log.warn(
            `Kein Start-Backup – Aufräumen übersprungen: ${afterStartup.map((a) => a.name).join(", ")}`,
          );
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
  every("databaseBackup", BACKUP_INTERVAL_MS, () => void runBackup());
}
