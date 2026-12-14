import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { players } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every, stop } from '../core/timers';

/**
 * OPS2 4 – Ausgehender Heartbeat (Betreiberwunsch 14.12.2026, docs/specs/OPS2-betrieb2.md).
 *
 * Alle 60 s ein HTTP-Aufruf an eine Push-URL eines externen Überwachungsdienstes. Bleibt er aus, meldet der Dienst
 * „Server down“ – auch dann, wenn der Server hängt oder abgestürzt ist (das kann der Server selbst nicht melden).
 * Bewusst NUR ausgehend: kein HTTP-Endpunkt am Spielserver (siehe core/monitoring.ts – SetHttpHandler hängt am
 * öffentlichen Port, zusätzliche Angriffsfläche).
 *
 * URL nur aus dem Convar islandv_heartbeat_url (secrets.cfg; enthält das Geheimnis des Dienstes, nie im Repository).
 * Leer = aus. In Logs erscheint nur Schema und Host, nie Pfad oder Parameter.
 * - Uptime Kuma (Pfad enthält /api/push/): GET mit status=up|down, msg=„Spieler N, DB ok“ und ping=DB-Latenz (ms).
 * - Healthchecks.io und kompatible (hc-ping.com, Pfad /ping/… oder UUID): POST mit Statustext als Body; ist die
 *   Datenbank nicht erreichbar, an <URL>/fail (Healthchecks meldet dann „down“ statt „up“).
 * - sonstige URL: POST mit Statustext als Body (Statusprüfung macht der Dienst).
 * Zeitlimit je Aufruf 10 s (DB-Messung 5 s) – der Abstand kann so bis ~75 s betragen; im Dienst daher ein Intervall
 * bzw. eine Kulanzzeit von mindestens 120 s einstellen. Fehler werden nur beim Wechsel ok → Fehler und zurück geloggt (kein Log je Minute).
 * Keine neue Abhängigkeit (fetch der FXServer-Node-Laufzeit).
 */
const log = createLogger('heartbeat');

export const HEARTBEAT_MS = 60_000;
export const HTTP_TIMEOUT_MS = 10_000;
export const DB_TIMEOUT_MS = 5_000;

const S_ENABLED = defineSetting({
  key: 'ops.heartbeat',
  label: 'Heartbeat an Überwachungsdienst senden',
  category: 'Betrieb',
  hint: 'alle 60 s an die Push-URL aus Convar islandv_heartbeat_url (secrets.cfg); ohne URL ohne Wirkung',
  type: 'bool',
  default: true,
});

export type HeartbeatFlavor = 'kuma' | 'healthchecks' | 'generic';
export interface HeartbeatStatus {
  players: number;
  /** DB-Latenz in ms, null = nicht erreichbar */
  dbMs: number | null;
}
export interface HeartbeatRequest {
  url: string;
  method: 'GET' | 'POST';
  body?: string;
}

/** URL prüfen: nur http(s) mit Host; sonst null */
export function parseHeartbeatUrl(raw: string): URL | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname ? u : null;
  } catch {
    return null;
  }
}

/** Nur Schema und Host – für Logs (Pfad und Parameter enthalten das Geheimnis) */
export const redactUrl = (u: URL): string => `${u.protocol}//${u.host}/…`;

export function flavorOf(u: URL): HeartbeatFlavor {
  if (u.pathname.includes('/api/push/')) return 'kuma';
  if (u.hostname === 'hc-ping.com' || u.hostname.endsWith('.hc-ping.com') || u.pathname.startsWith('/ping/') || /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i.test(u.pathname)) {
    return 'healthchecks';
  }
  return 'generic';
}

export const statusText = (s: HeartbeatStatus): string => `Spieler ${s.players}, ${s.dbMs === null ? 'DB nicht erreichbar' : `DB ok (${s.dbMs} ms)`}`;

/** Aufruf für Dienst und Status bauen (rein, testbar) */
export function buildHeartbeat(u: URL, s: HeartbeatStatus): HeartbeatRequest {
  const text = statusText(s);
  switch (flavorOf(u)) {
    case 'kuma': {
      const k = new URL(u.toString());
      k.searchParams.set('status', s.dbMs === null ? 'down' : 'up');
      k.searchParams.set('msg', text);
      k.searchParams.set('ping', s.dbMs === null ? '' : String(s.dbMs));
      return { url: k.toString(), method: 'GET' };
    }
    case 'healthchecks': {
      if (s.dbMs !== null) return { url: u.toString(), method: 'POST', body: text };
      const f = new URL(u.toString());
      f.pathname = `${f.pathname.replace(/\/+$/, '')}/fail`;
      return { url: f.toString(), method: 'POST', body: text };
    }
    default:
      return { url: u.toString(), method: 'POST', body: text };
  }
}

export interface HeartbeatDeps {
  url(): string;
  enabled(): boolean;
  playerCount(): number;
  dbPing(): Promise<void>;
  now(): number;
  send(req: HeartbeatRequest, timeoutMs: number): Promise<{ ok: boolean; status: number }>;
  logInfo(m: string): void;
  logWarn(m: string): void;
}

export class Heartbeat {
  /** letzter Zustand (für Log nur bei Wechsel); null = noch nichts gesendet */
  private lastOk: boolean | null = null;
  private invalidLogged = false;
  private busy = false;

  constructor(private readonly deps: HeartbeatDeps) {}

  private async measureDb(): Promise<number | null> {
    const start = this.deps.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.deps.dbPing(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Zeitlimit')), DB_TIMEOUT_MS);
        }),
      ]);
      return Math.max(0, Math.round(this.deps.now() - start));
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Ein Heartbeat; liefert true bei erfolgreicher Zustellung, null wenn nichts gesendet wurde */
  async beat(): Promise<boolean | null> {
    if (!this.deps.enabled() || this.busy) return null;
    const raw = this.deps.url();
    if (!raw.trim()) return null;
    const u = parseHeartbeatUrl(raw);
    if (!u) {
      if (!this.invalidLogged) this.deps.logWarn('islandv_heartbeat_url ist keine gültige http(s)-URL – Heartbeat aus');
      this.invalidLogged = true;
      return null;
    }
    this.invalidLogged = false;
    this.busy = true;
    try {
      const status: HeartbeatStatus = { players: this.deps.playerCount(), dbMs: await this.measureDb() };
      let ok = false;
      let detail = '';
      try {
        const res = await this.deps.send(buildHeartbeat(u, status), HTTP_TIMEOUT_MS);
        ok = res.ok;
        detail = `HTTP ${res.status}`;
      } catch (e) {
        detail = e instanceof Error ? e.name : 'Fehler';
      }
      if (ok && this.lastOk !== true) this.deps.logInfo(`Heartbeat an ${redactUrl(u)} wird zugestellt (${statusText(status)})`);
      if (!ok && this.lastOk !== false) this.deps.logWarn(`Heartbeat an ${redactUrl(u)} fehlgeschlagen (${detail}) – weitere Fehler werden nicht einzeln geloggt`);
      this.lastOk = ok;
      return ok;
    } finally {
      this.busy = false;
    }
  }
}

async function httpSend(req: HeartbeatRequest, timeoutMs: number): Promise<{ ok: boolean; status: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(req.url, {
      method: req.method,
      ...(req.body !== undefined ? { body: req.body, headers: { 'Content-Type': 'text/plain; charset=utf-8' } } : {}),
      signal: ctrl.signal,
    });
    return { ok: res.ok, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

function realDeps(): HeartbeatDeps {
  return {
    url: () => GetConvar('islandv_heartbeat_url', ''),
    enabled: () => S_ENABLED.get(),
    playerCount: () => players.all().length,
    dbPing: async () => {
      await db().query('SELECT 1');
    },
    now: () => Date.now(),
    send: httpSend,
    logInfo: (m) => log.info(m),
    logWarn: (m) => log.warn(m),
  };
}

let current: Heartbeat | null = null;

export function startHeartbeat(deps: HeartbeatDeps = realDeps()): Heartbeat {
  stopHeartbeat();
  const hb = new Heartbeat(deps);
  current = hb;
  // ohne Startversatz: der Dienst erwartet einen gleichmäßigen Takt (nächster Lauf 60 s nach Ende des vorigen)
  every('ops-heartbeat', HEARTBEAT_MS, () => hb.beat().then(() => undefined), { startOffsetMs: 0 });
  void hb.beat();
  return hb;
}
export function stopHeartbeat(): void {
  stop('ops-heartbeat');
  current = null;
}
export const currentHeartbeat = (): Heartbeat | null => current;
