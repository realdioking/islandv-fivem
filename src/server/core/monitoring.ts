import { command } from '../chat/registry';
import { loadConfig } from './config';
import { db } from './db';
import { entityCounts, entityTopSystemsText, entityTotalsText, pruneEntities, registerEntityRegistry, type EntityCounts } from './entity-registry';
import { sendWebhook } from './discord';
import { createLogger } from './logger';
import { notify } from './notify';
import { players } from './player';
import { can, defineRights } from './rights';
import { defineSetting } from './server-settings';

/**
 * Server-Monitoring (Betreiberwunsch 12.12.2026, „setzen wir um“).
 *
 * Leichtgewichtig: ein Messpunkt pro Sekunde für die Event-Loop-Verzögerung (Abweichung eines 1-s-Intervalls,
 * keine Natives, kein Tick) und alle 60 s eine Kennzahlen-Sammlung:
 * - Spielerzahl (verbundene Spieler),
 * - Event-Loop: größte Verzögerung, Durchschnitt und Anzahl Hänger (≥ Schwelle) im Intervall,
 * - Datenbank-Latenz per `SELECT 1` (mit Zeitlimit; nicht erreichbar = eigene Warnung),
 * - Speicher (process.memoryUsage: RSS und Heap),
 * - Fehler-Logs seit dem letzten Intervall (gezählt über console.error – darüber schreibt core/logger alle Fehler),
 * - vom Server erzeugte Entities (Fahrzeuge, Objekte, Peds) je System aus core/entity-registry (13.12.2026);
 *   nicht mehr existierende Einträge werden dabei im selben Intervall abgeräumt (kein eigener Tick).
 *
 * Konsole: alle 5 min eine kompakte Zeile. Schwellen (ingame änderbar unter /settings, Kategorie „Monitoring“)
 * lösen eine Warnung in der Konsole und – mit Cooldown je Art gegen Spam – im Discord-Webhook aus
 * (Convar islandv_webhook_monitoring, sonst islandv_webhook_admin). Nach einer Warnung folgt einmalig eine
 * Entwarnung, sobald der Wert wieder unter der Schwelle liegt. Teammitglieder mit Recht sehen die Werte per /monitor.
 *
 * Bewusst ohne HTTP-Endpunkt: SetHttpHandler gibt es nur einmal je Ressource und er hängt am öffentlichen
 * Server-Port – Konsole, Webhook und /monitor decken den Bedarf ohne zusätzliche Angriffsfläche.
 */
const log = createLogger('monitor');

export const SAMPLE_MS = 1_000;
export const COLLECT_MS = 60_000;
/** Konsolenzeile alle 5 Sammlungen (= 5 min) */
export const LOG_EVERY = 5;
/** Verlauf für /monitor: letzte Stunde */
export const HISTORY_SIZE = 60;
export const DB_TIMEOUT_MS = 5_000;

const MONITOR_CATEGORY = 'Monitoring';
const S_DB_WARN = defineSetting({ key: 'monitoring.dbWarnMs', label: 'Warnung ab DB-Latenz (ms)', category: MONITOR_CATEGORY, hint: 'SELECT 1, Messung alle 60 s', type: 'int', default: 500, min: 50, max: 10_000 });
const S_LAG_WARN = defineSetting({ key: 'monitoring.lagWarnMs', label: 'Warnung ab Event-Loop-Verzögerung (ms)', category: MONITOR_CATEGORY, hint: 'Hänger des Server-Threads', type: 'int', default: 200, min: 50, max: 10_000 });
const S_ERROR_SPIKE = defineSetting({ key: 'monitoring.errorSpike', label: 'Warnung ab Fehler-Logs je Minute', category: MONITOR_CATEGORY, type: 'int', default: 20, min: 1, max: 100_000 });
const S_COOLDOWN = defineSetting({ key: 'monitoring.alertCooldownMin', label: 'Discord-Warnung je Art höchstens alle (Minuten)', category: MONITOR_CATEGORY, type: 'int', default: 15, min: 1, max: 1_440 });
const S_ENTITY_WARN = defineSetting({ key: 'monitoring.entityWarn', label: 'Warnung ab Server-Entities (Fahrzeuge+Objekte+Peds)', category: MONITOR_CATEGORY, hint: 'vom Server erzeugt, Zählung alle 60 s; /monitor zeigt die größten Systeme', type: 'int', default: 1_500, min: 50, max: 100_000 });
const S_ALERTS = defineSetting({ key: 'monitoring.discordAlerts', label: 'Warnungen an Discord senden', category: MONITOR_CATEGORY, type: 'bool', default: true });

const R = defineRights('Server', {
  monitor: { label: '/monitor – Server-Kennzahlen (Spieler, Hänger, DB, Speicher, Fehler, Entities)', minRank: 6 },
});

export interface MonitorThresholds {
  dbWarnMs: number;
  lagWarnMs: number;
  errorSpike: number;
  /** Warnschwelle für die Gesamtzahl der Server-Entities (fehlt = keine Prüfung) */
  entityWarn?: number;
  cooldownMs: number;
  alerts: boolean;
}

export interface MonitorDeps {
  now(): number;
  playerCount(): number;
  /** SELECT 1 – wirft bei Fehler */
  dbPing(): Promise<void>;
  memory(): { rss: number; heapUsed: number };
  /** Server-Entities je System (fehlt = nicht erfasst) */
  entities?(): EntityCounts;
  thresholds(): MonitorThresholds;
  /** Discord-Warnung; color als Discord-Farbzahl */
  alert(title: string, text: string, color: number): void;
  logInfo(msg: string): void;
  logWarn(msg: string): void;
}

export interface Snapshot {
  at: number;
  players: number;
  /** größte Verzögerung im Intervall (ms) */
  lagMaxMs: number;
  lagAvgMs: number;
  /** Messpunkte mit Verzögerung ≥ Schwelle */
  hitches: number;
  /** null = Datenbank nicht erreichbar */
  dbMs: number | null;
  dbError?: string;
  rssMb: number;
  heapMb: number;
  errors: number;
  /** Server-Entities zum Messzeitpunkt (fehlt, wenn nicht erfasst) */
  entities?: { total: number; vehicles: number; objects: number; peds: number };
}

export type AlertKind = 'db' | 'dbDown' | 'lag' | 'errors' | 'entities';

const RED = 15158332;
const GREEN = 3066993;
const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

export class ServerMonitor {
  private lastSample: number | null = null;
  private lag = { max: 0, sum: 0, samples: 0, hitches: 0 };
  private errors = 0;
  private collections = 0;
  private readonly history: Snapshot[] = [];
  /** letzte vollständige Entity-Zählung (mit Aufschlüsselung je System) für /monitor und Warnungen */
  private lastEntities: EntityCounts | null = null;
  private readonly lastAlert = new Map<AlertKind, number>();
  /** Arten, für die zuletzt gewarnt wurde (für die einmalige Entwarnung) */
  private readonly active = new Set<AlertKind>();

  constructor(private readonly deps: MonitorDeps) {}

  /** Jede Sekunde: Abweichung vom erwarteten Abstand = Verzögerung der Event-Loop */
  sample(): void {
    const now = this.deps.now();
    if (this.lastSample !== null) {
      const delay = Math.max(0, now - this.lastSample - SAMPLE_MS);
      this.lag.max = Math.max(this.lag.max, delay);
      this.lag.sum += delay;
      this.lag.samples++;
      if (delay >= this.deps.thresholds().lagWarnMs) this.lag.hitches++;
    }
    this.lastSample = now;
  }

  countError(): void {
    this.errors++;
  }

  /** Nach Pausen (Neustart des Samplers) nicht die Pause als Hänger zählen */
  resetSampler(): void {
    this.lastSample = null;
  }

  private async measureDb(): Promise<{ ms: number | null; error?: string }> {
    const start = this.deps.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.deps.dbPing(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`keine Antwort nach ${DB_TIMEOUT_MS} ms`)), DB_TIMEOUT_MS);
        }),
      ]);
      return { ms: this.deps.now() - start };
    } catch (e) {
      return { ms: null, error: e instanceof Error ? e.message : String(e) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Alle 60 s: Kennzahlen sammeln, Schwellen prüfen, alle 5 min eine Konsolenzeile */
  async collect(): Promise<Snapshot> {
    const db = await this.measureDb();
    const mem = this.deps.memory();
    const ents = this.deps.entities?.() ?? null;
    this.lastEntities = ents;
    const s: Snapshot = {
      at: this.deps.now(),
      players: this.deps.playerCount(),
      lagMaxMs: Math.round(this.lag.max),
      lagAvgMs: this.lag.samples ? Math.round(this.lag.sum / this.lag.samples) : 0,
      hitches: this.lag.hitches,
      dbMs: db.ms,
      ...(db.error ? { dbError: db.error } : {}),
      rssMb: mb(mem.rss),
      heapMb: mb(mem.heapUsed),
      errors: this.errors,
      ...(ents ? { entities: { total: ents.total, vehicles: ents.byKind.vehicle, objects: ents.byKind.object, peds: ents.byKind.ped } } : {}),
    };
    this.lag = { max: 0, sum: 0, samples: 0, hitches: 0 };
    this.errors = 0;
    this.history.push(s);
    if (this.history.length > HISTORY_SIZE) this.history.shift();
    this.evaluate(s);
    if (++this.collections % LOG_EVERY === 0) this.deps.logInfo(this.consoleLine());
    return s;
  }

  private evaluate(s: Snapshot): void {
    const t = this.deps.thresholds();
    const checks: [AlertKind, boolean, string, string][] = [
      ['dbDown', s.dbMs === null, 'Datenbank nicht erreichbar', `SELECT 1 fehlgeschlagen: ${s.dbError ?? 'unbekannt'}`],
      ['db', s.dbMs !== null && s.dbMs > t.dbWarnMs, 'Datenbank langsam', `SELECT 1 dauerte ${s.dbMs} ms (Schwelle ${t.dbWarnMs} ms)`],
      ['lag', s.lagMaxMs > t.lagWarnMs, 'Server-Hänger', `Event-Loop bis ${s.lagMaxMs} ms verzögert, ${s.hitches} Hänger in der letzten Minute (Schwelle ${t.lagWarnMs} ms)`],
      ['errors', s.errors >= t.errorSpike, 'Fehler-Spitze', `${s.errors} Fehler-Logs in der letzten Minute (Schwelle ${t.errorSpike})`],
      [
        'entities',
        s.entities !== undefined && t.entityWarn !== undefined && s.entities.total > t.entityWarn,
        'Viele Server-Entities',
        `${s.entities?.total ?? 0} Entities (Schwelle ${t.entityWarn ?? '–'}): ${this.lastEntities ? `${entityTotalsText(this.lastEntities)} · größte Systeme: ${entityTopSystemsText(this.lastEntities, 5)}` : ''}`,
      ],
    ];
    for (const [kind, bad, title, text] of checks) {
      if (bad) {
        const last = this.lastAlert.get(kind);
        if (last !== undefined && s.at - last < t.cooldownMs) continue;
        this.lastAlert.set(kind, s.at);
        this.active.add(kind);
        this.deps.logWarn(`${title}: ${text}`);
        if (t.alerts) this.deps.alert(`Warnung: ${title}`, `${text}\nSpieler: ${s.players}`, RED);
      } else if (this.active.delete(kind)) {
        this.deps.logInfo(`Entwarnung: ${title} – wieder unter der Schwelle`);
        if (t.alerts) this.deps.alert(`Entwarnung: ${title}`, `Wieder unter der Schwelle. ${this.shortLine(s)}`, GREEN);
      }
    }
  }

  private shortLine(s: Snapshot): string {
    const dbText = s.dbMs === null ? 'nicht erreichbar' : `${s.dbMs} ms`;
    const ent = s.entities ? ` | Entities ${s.entities.total} (Fz ${s.entities.vehicles}, Obj ${s.entities.objects}, Peds ${s.entities.peds})` : '';
    return `Spieler ${s.players} | Loop max ${s.lagMaxMs} ms, Ø ${s.lagAvgMs} ms, ${s.hitches} Hänger | DB ${dbText} | RAM ${s.rssMb} MB (Heap ${s.heapMb} MB) | Fehler ${s.errors}${ent}`;
  }

  /** Letzter Messwert plus Maxima/Summen der letzten 5 min */
  consoleLine(): string {
    const last = this.history[this.history.length - 1];
    if (!last) return 'Noch keine Messung';
    const win = this.history.slice(-LOG_EVERY);
    const lagMax = Math.max(...win.map((x) => x.lagMaxMs));
    const hitches = win.reduce((a, x) => a + x.hitches, 0);
    const errors = win.reduce((a, x) => a + x.errors, 0);
    const dbs = win.map((x) => x.dbMs).filter((x): x is number => x !== null);
    const dbText = last.dbMs === null ? 'nicht erreichbar' : `${last.dbMs} ms (max ${Math.max(...dbs)} ms)`;
    const ent = last.entities ? ` | Entities ${last.entities.total}` : '';
    return `Spieler ${last.players} | Loop max ${lagMax} ms, ${hitches} Hänger | DB ${dbText} | RAM ${last.rssMb} MB (Heap ${last.heapMb} MB) | Fehler ${errors}${ent} (${win.length} min)`;
  }

  /** Text für /monitor: aktueller Wert und Maxima der letzten Stunde */
  statusText(): string {
    const last = this.history[this.history.length - 1];
    if (!last) return 'Noch keine Messung – die erste folgt spätestens nach 60 Sekunden.';
    const h = this.history;
    const dbs = h.map((x) => x.dbMs).filter((x): x is number => x !== null);
    const dbDown = h.filter((x) => x.dbMs === null).length;
    const ago = Math.max(0, Math.round((this.deps.now() - last.at) / 1000));
    return [
      `Stand vor ${ago} s: ${this.shortLine(last)}`,
      `Letzte ${h.length} min: Spieler max ${Math.max(...h.map((x) => x.players))}, Loop max ${Math.max(...h.map((x) => x.lagMaxMs))} ms, ` +
        `${h.reduce((a, x) => a + x.hitches, 0)} Hänger, DB max ${dbs.length ? Math.max(...dbs) : '–'} ms` +
        `${dbDown ? ` (${dbDown}× nicht erreichbar)` : ''}, Fehler ${h.reduce((a, x) => a + x.errors, 0)}`,
      ...(this.lastEntities
        ? [
            `Entities max ${Math.max(...h.map((x) => x.entities?.total ?? 0))} in ${h.length} min; je System: ${entityTopSystemsText(this.lastEntities)}`,
          ]
        : []),
    ].join(' · ');
  }

  snapshots(): readonly Snapshot[] {
    return this.history;
  }
}

/* ---------- Verdrahtung im Server ---------- */

let monitor: ServerMonitor | null = null;
let sampleTimer: ReturnType<typeof setInterval> | null = null;
let collectTimer: ReturnType<typeof setInterval> | null = null;
let originalConsoleError: typeof console.error | null = null;

function realDeps(): MonitorDeps {
  // Webhook-URL nur aus Convars (secrets.cfg) – nie im Code oder Log
  const url = GetConvar('islandv_webhook_monitoring', '') || loadConfig().webhooks.admin;
  return {
    now: () => Date.now(),
    playerCount: () => players.all().length,
    dbPing: async () => {
      await db().query('SELECT 1');
    },
    memory: () => process.memoryUsage(),
    entities: () => {
      // Sicherheitsnetz zu entityRemoved: verschwundene Entities hier (im 60-s-Intervall) abräumen
      pruneEntities((h) => DoesEntityExist(h));
      return entityCounts();
    },
    thresholds: () => ({
      dbWarnMs: S_DB_WARN.get(),
      lagWarnMs: S_LAG_WARN.get(),
      errorSpike: S_ERROR_SPIKE.get(),
      entityWarn: S_ENTITY_WARN.get(),
      cooldownMs: S_COOLDOWN.get() * 60_000,
      alerts: S_ALERTS.get(),
    }),
    alert: (title, text, color) => sendWebhook(url, 'Server-Monitoring', { title, description: text, color: String(color) }),
    logInfo: (m) => log.info(m),
    logWarn: (m) => log.warn(m),
  };
}

/** Admin-Befehl /monitor (Recht server.monitor, erscheint damit automatisch in /rechte) */
export function registerMonitoring(): void {
  registerEntityRegistry();
  command('/monitor', ({ p }) => {
    if (!can(p, R.monitor)) return;
    notify(p, 'yellow', 'Monitoring', monitor ? monitor.statusText() : 'Monitoring ist nicht gestartet.', 30);
  });
}

/** Messung starten (nach dem Laden, wie das Backup) */
export function startMonitoring(deps: MonitorDeps = realDeps()): ServerMonitor {
  stopMonitoring();
  const m = new ServerMonitor(deps);
  monitor = m;
  // Fehler-Logs zählen: core/logger schreibt jeden Fehler über console.error – Ausgabe bleibt unverändert
  originalConsoleError = console.error;
  const orig = originalConsoleError;
  console.error = (...args: unknown[]) => {
    m.countError();
    orig.apply(console, args);
  };
  sampleTimer = setInterval(() => m.sample(), SAMPLE_MS);
  collectTimer = setInterval(() => {
    m.collect().catch((e) => log.error('Kennzahlen-Sammlung fehlgeschlagen', e));
  }, COLLECT_MS);
  m.sample();
  return m;
}

export function stopMonitoring(): void {
  if (sampleTimer) clearInterval(sampleTimer);
  if (collectTimer) clearInterval(collectTimer);
  sampleTimer = collectTimer = null;
  if (originalConsoleError) console.error = originalConsoleError;
  originalConsoleError = null;
  monitor = null;
}

export const currentMonitor = (): ServerMonitor | null => monitor;
