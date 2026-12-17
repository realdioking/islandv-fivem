import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import type { DiscordAuthConfig } from './discord-guild';
import { RULES_SECTIONS, type RulesSection } from './rules-text';

/**
 * RULESROLE (Betreiber 17.12.2026): Kern des Regelwerk-Buttons – ohne FXServer-Abhängigkeiten, damit er im eigenständigen
 * Bot-Prozess auf dem VPS läuft (src/server/discord-bot/main.ts, systemd-Dienst islandv-discord-bot). Betreiber 17.12.2026:
 * „Der Button soll immer funktionieren“ – der Bot läuft deshalb nicht mehr im Spielserver (dort war er bei jedem Neustart
 * 1–2 min offline), sondern dauerhaft als eigener Prozess. Der Spielserver nutzt von hier nur Konfiguration, Texte und das
 * Posten der Button-Nachricht (Konsolenbefehl).
 *
 * Button-Klicks (Discord-Interaktionen) liefert Discord nur an die Anwendung, die die Nachricht gepostet hat, und nur
 * über eine Gateway-Verbindung oder einen öffentlichen HTTPS-Endpunkt. Die Regelwerk-Nachricht stammt von einem anderen
 * Bot – deshalb postet UNSER Bot darunter eine eigene Nachricht mit Button. Erkannt wird der Button an seiner festen
 * Kennung RULES_BUTTON_ID, nicht an der Nachrichten-ID. Ablauf je Klick (INTERACTION_CREATE, Typ 3, unser Discord):
 *   1. POST /interactions/{id}/{token}/callback   Typ 5 (Antwort folgt, nur für den Klickenden sichtbar) – sofort,
 *      Discord verlangt eine Antwort innerhalb von 3 s. Scheitert das, vergibt der Bot KEINE Rolle (Betreiber:
 *      „fehlgeschlagen“ darf nicht als akzeptiert gelten).
 *   2. PUT  /guilds/{guild}/members/{user}/roles/{role}   Rolle vergeben (hat er sie schon: nichts); vorübergehende
 *      Störungen (Netz, 429, 5xx) bis zu dreimal
 *   3. PATCH /webhooks/{application}/{token}/messages/@original   Ergebnis als Text
 * Nachweis der Annahme ist die Rolle selbst (die Account-Erstellung prüft sie bei Discord); zusätzlich Vermerk in
 * `discord_rules_accepted` (V116), nur nach erfolgreicher Vergabe.
 * Bot-Rechte auf dem Discord: „Rollen verwalten“, Bot-Rolle ÜBER der Regelwerk-Rolle; im Regelwerk-Channel „Kanal
 * ansehen“ + „Nachrichten senden“ (zum Posten des Buttons).
 */
const log = createLogger('auth:rules');
const API = 'https://discord.com/api/v10';
const SNOWFLAKE = /^\d{17,20}$/;
/** Discord-Fehlercode „Unknown Member“ */
const UNKNOWN_MEMBER = 10007;
/** Interaktionstyp „Komponente“ (Button, Auswahlmenü) */
const INTERACTION_COMPONENT = 3;
/** Antworttyp „Antwort folgt“ (zeigt „denkt nach …“) und Flag „nur für dich sichtbar“ */
const DEFERRED_MESSAGE = 5;
const EPHEMERAL = 64;
/** Versuche für die Rollenvergabe bei vorübergehenden Störungen */
const PUT_ATTEMPTS = 3;
/** Feste Kennung des Buttons, den unser Bot postet */
export const RULES_BUTTON_ID = 'islandv_rules_accept';
/** Button-Nachricht: letzter Abschnitt des Regelwerks (rules-text.ts), der Button steht darunter */
export const RULES_BUTTON_SECTION: RulesSection = RULES_SECTIONS[RULES_SECTIONS.length - 1]!;
/** Farbbalken der Regelwerk-Embeds (IslandV-Blau) */
export const RULES_EMBED_COLOR = 0x3b82f6;
export const RULES_FOOTER = 'IslandV Roleplay • Mit „Akzeptieren“ bestätigst du das Regelwerk';
/** Discord-Grenzen je Nachricht: 10 Embeds, 6000 Zeichen in allen Embeds zusammen (etwas Puffer) */
const MAX_EMBEDS = 10;
const MAX_EMBED_CHARS = 5800;

interface Embed {
  title: string;
  description: string;
  color: number;
  footer?: { text: string };
}
const embedOf = (s: RulesSection, footer: boolean): Embed => ({ title: s.title, description: s.text, color: RULES_EMBED_COLOR, ...(footer ? { footer: { text: RULES_FOOTER } } : {}) });
const embedChars = (e: Embed) => e.title.length + e.description.length + (e.footer?.text.length ?? 0);

/** Abschnitte als Embeds auf möglichst wenige Nachrichten verteilen; Fußzeile am allerletzten Embed */
export function packRulebook(sections: readonly RulesSection[]): Embed[][] {
  const out: Embed[][] = [];
  let cur: Embed[] = [];
  let chars = 0;
  sections.forEach((s, n) => {
    const e = embedOf(s, n === sections.length - 1);
    const c = embedChars(e);
    if (cur.length > 0 && (cur.length >= MAX_EMBEDS || chars + c > MAX_EMBED_CHARS)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(e);
    chars += c;
  });
  if (cur.length > 0) out.push(cur);
  return out;
}

export const RULES_DEFAULTS = {
  channelId: '892457691287527494',
  /** erste Nachricht des Regelwerks unseres Bots (post-rules, 17.12.2026); vorher die Nachricht des fremden Bots */
  messageId: '1583204198680633534',
  roleId: '1456731947564007458',
} as const;

export interface RulesConfig {
  channelId: string;
  messageId: string;
  roleId: string;
}

export function loadRulesConfig(get: (name: string, fallback: string) => string): RulesConfig {
  return {
    channelId: get('islandv_discord_rules_channel', RULES_DEFAULTS.channelId).trim(),
    messageId: get('islandv_discord_rules_message', RULES_DEFAULTS.messageId).trim(),
    roleId: get('islandv_discord_rules_role', RULES_DEFAULTS.roleId).trim(),
  };
}

export const rulesConfigured = (r: RulesConfig): boolean => SNOWFLAKE.test(r.channelId) && SNOWFLAKE.test(r.messageId) && SNOWFLAKE.test(r.roleId);

/** Link zur Regelwerk-Nachricht (für die Abweisungsmeldung) */
export const rulesLink = (guildId: string, r: RulesConfig): string => `https://discord.com/channels/${guildId}/${r.channelId}/${r.messageId}`;

export const RULES_TEXT = {
  granted: '✅ Regelwerk angenommen – du hast jetzt die Rolle und kannst dir auf dem IslandV-Server einen Account erstellen. Viel Spaß!',
  already: '✅ Du hast das Regelwerk bereits angenommen. Verbinde dich einfach mit dem IslandV-Server.',
  failed: '❌ Die Rolle konnte gerade nicht vergeben werden. Bitte versuche es gleich noch einmal oder melde dich beim Support.',
} as const;

export interface RulesStore {
  add(discordId: string): Promise<void>;
}
export function dbRulesStore(q: () => Queryable): RulesStore {
  return {
    async add(discordId) {
      await q().execute('INSERT IGNORE INTO `discord_rules_accepted` (`discord_id`) VALUES (?)', [discordId]);
    },
  };
}

/** Ausschnitt einer Interaktion (INTERACTION_CREATE) */
export interface Interaction {
  id?: unknown;
  token?: unknown;
  type?: unknown;
  application_id?: unknown;
  guild_id?: unknown;
  message?: { id?: unknown } | null;
  data?: { custom_id?: unknown } | null;
  member?: { user?: { id?: unknown; bot?: unknown }; roles?: unknown } | null;
}

export type ClickResult = 'ignored' | 'granted' | 'already' | 'failed';

export interface RulesHandlerOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  store?: RulesStore;
  /** zwischengespeicherte Mitgliedsabfrage des Nutzers verwerfen */
  forget?: (userId: string) => void;
  /** Wartezeit zwischen zwei Versuchen (Tests: sofort) */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Klick auf den Button der Regelwerk-Nachricht behandeln. Andere Interaktionen (andere Nachricht, anderer Server,
 * Befehle) werden ignoriert und nicht beantwortet.
 */
export function createRulesHandler(auth: DiscordAuthConfig, rules: RulesConfig, opts: RulesHandlerOptions = {}): (i: Interaction) => Promise<ClickResult> {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const store = opts.store;
  const forget = opts.forget ?? (() => undefined);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call(method: 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown, bot = true): Promise<{ status: number; body: unknown }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)' };
      if (bot) headers.Authorization = `Bot ${auth.botToken}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (method === 'PUT') headers['X-Audit-Log-Reason'] = encodeURIComponent('IslandV: Regelwerk angenommen');
      const res = await doFetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
      const parsed = res.status === 204 ? null : ((await res.json().catch(() => null)) as unknown);
      return { status: res.status, body: parsed };
    } finally {
      clearTimeout(timer);
    }
  }

  return async (i) => {
    const userId = String(i.member?.user?.id ?? '');
    if (
      i.type !== INTERACTION_COMPONENT ||
      i.data?.custom_id !== RULES_BUTTON_ID ||
      String(i.guild_id ?? '') !== auth.guildId ||
      !SNOWFLAKE.test(userId) ||
      typeof i.id !== 'string' ||
      typeof i.token !== 'string' ||
      typeof i.application_id !== 'string'
    ) {
      return 'ignored';
    }
    const answer = async (content: string) => {
      const path = `/webhooks/${i.application_id as string}/${i.token as string}/messages/@original`;
      let r = await call('PATCH', path, { content }, false).catch(() => null);
      if (!r || r.status === 429 || r.status >= 500) {
        await sleep(1000);
        r = await call('PATCH', path, { content }, false).catch(() => null);
      }
      if (!r || r.status >= 300) log.warn(`Regelwerk: Antwort an Nutzer nicht gesendet (HTTP ${r?.status ?? 'Netzwerk'})`);
    };
    // Betreiber 17.12.2026: „Fehlgeschlagen“ nur bei echten Störungen, und ein fehlgeschlagener Klick gilt NICHT als
    // angenommen. Konnte der Klick nicht bestätigt werden (über 3 s, Netz, Discord-Störung), zeigt Discord dem Nutzer
    // „Interaktion fehlgeschlagen“ – dann wird auch keine Rolle vergeben; ein erneuter Klick versucht es neu.
    const ack = await call('POST', `/interactions/${i.id}/${i.token}/callback`, { type: DEFERRED_MESSAGE, data: { flags: EPHEMERAL } }, false).catch(() => null);
    if (!ack || ack.status >= 300) {
      log.warn(`Regelwerk: Klick nicht bestätigt (HTTP ${ack?.status ?? 'Netzwerk'}) – keine Rolle vergeben, Nutzer sieht „fehlgeschlagen“`);
      return 'failed';
    }

    const roles = Array.isArray(i.member?.roles) ? (i.member!.roles as unknown[]).map(String) : [];
    if (roles.includes(rules.roleId)) {
      await store?.add(userId).catch((e: unknown) => log.error('Regelwerk-Annahme nicht gespeichert', e));
      await answer(RULES_TEXT.already);
      return 'already';
    }
    // Vorübergehende Störungen (Netz, Ratenlimit 429, Discord 5xx) bis zu dreimal versuchen – der Nutzer sieht so lange
    // „denkt nach …“ (Discord erlaubt nach der Bestätigung 15 min). Dauerhafte Fehler (403, 404) sofort melden.
    let put: { status: number; body: unknown } | null = null;
    for (let attempt = 1; attempt <= PUT_ATTEMPTS; attempt++) {
      put = await call('PUT', `/guilds/${auth.guildId}/members/${userId}/roles/${rules.roleId}`).catch(() => null);
      if (put && put.status < 300) break;
      if (put && put.status !== 429 && put.status < 500) break;
      if (attempt < PUT_ATTEMPTS) {
        const retryAfter = Number((put?.body as { retry_after?: unknown } | null)?.retry_after);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : attempt * 1000);
      }
    }
    if (put && (put.status === 204 || put.status === 200)) {
      forget(userId);
      await store?.add(userId).catch((e: unknown) => log.error('Regelwerk-Annahme nicht gespeichert', e));
      log.info(`Regelwerk angenommen: Rolle an Discord-Nutzer ${userId} vergeben`);
      await answer(RULES_TEXT.granted);
      return 'granted';
    }
    const code = Number((put?.body as { code?: unknown } | null)?.code);
    const detail =
      put?.status === 403
        ? 'HTTP 403 – Bot braucht „Rollen verwalten“ und muss über der Regelwerk-Rolle stehen'
        : put?.status === 404 && code === UNKNOWN_MEMBER
          ? 'Nutzer nicht (mehr) auf dem Discord'
          : put
            ? `HTTP ${put.status}`
            : 'Netzwerkfehler/Zeitüberschreitung';
    log.warn(`Regelwerk: Rolle nicht vergeben (${detail})`);
    await answer(RULES_TEXT.failed);
    return 'failed';
  };
}

/* ---------------- Gateway ---------------- */

/** Gateway-Opcodes */
const OP = { DISPATCH: 0, HEARTBEAT: 1, IDENTIFY: 2, RESUME: 6, RECONNECT: 7, INVALID_SESSION: 9, HELLO: 10, HEARTBEAT_ACK: 11 } as const;
/** Schließcodes, bei denen ein neuer Versuch nichts bringt (Token, Intents, Version) */
const FATAL_CLOSE = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

export interface WsLike {
  send(data: string): void;
  close(code?: number): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}
export type WsFactory = (url: string) => WsLike;

export interface GatewayOptions {
  ws?: WsFactory;
  fetch?: typeof fetch;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  random?: () => number;
  onDispatch: (type: string, data: unknown) => void;
  /** Gateway-Intents (Standard 0; DISCORDSYNC: 2 = GUILD_MEMBERS für Beitritte, privilegiert) */
  intents?: number;
  /** Verbindung endgültig abgelehnt (Token/Intents) – kein neuer Versuch */
  onFatal?: (reason: string) => void;
}

export interface Gateway {
  start(): Promise<void>;
  stop(): void;
  readonly connected: boolean;
}

/**
 * Schlanker Gateway-Client: HELLO → IDENTIFY (bzw. RESUME nach Abbruch), Heartbeat im vorgegebenen Takt (erste mit
 * Zufallsversatz), fehlt ein HEARTBEAT_ACK → neu verbinden; RECONNECT/INVALID_SESSION/Abbruch → neu verbinden mit
 * wachsender Wartezeit (5 s … 5 min); Token-/Intent-Fehler → aufgeben und laut melden.
 */
export function createGateway(token: string, opts: GatewayOptions): Gateway {
  const makeWs: WsFactory = opts.ws ?? ((url) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(url));
  const doFetch = opts.fetch ?? fetch;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const random = opts.random ?? Math.random;

  let ws: WsLike | null = null;
  let stopped = false;
  let seq: number | null = null;
  let sessionId: string | null = null;
  let resumeUrl: string | null = null;
  let baseUrl: string | null = null;
  let heartbeat: unknown = null;
  let reconnectTimer: unknown = null;
  let acked = true;
  let backoff = 5000;
  let ready = false;

  const send = (op: number, d: unknown) => ws?.send(JSON.stringify({ op, d }));
  const stopHeartbeat = () => {
    if (heartbeat !== null) clearTimer(heartbeat);
    heartbeat = null;
  };

  function scheduleHeartbeat(interval: number, first: number): void {
    stopHeartbeat();
    heartbeat = setTimer(() => {
      if (!acked) {
        log.warn('Discord-Gateway: keine Heartbeat-Antwort – verbinde neu');
        drop(4000);
        return;
      }
      acked = false;
      send(OP.HEARTBEAT, seq);
      scheduleHeartbeat(interval, interval);
    }, first);
  }

  function drop(code: number): void {
    const old = ws;
    ws = null;
    ready = false;
    stopHeartbeat();
    if (old) {
      old.onclose = null;
      old.onmessage = null;
      try {
        old.close(code);
      } catch {
        /* schon zu */
      }
    }
    scheduleReconnect();
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer !== null) return;
    const wait = backoff;
    backoff = Math.min(backoff * 2, 300_000);
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      void connect();
    }, wait);
  }

  function onPacket(raw: unknown): void {
    let pkt: { op?: number; d?: unknown; s?: number | null; t?: string | null };
    try {
      pkt = JSON.parse(String(raw)) as typeof pkt;
    } catch {
      return;
    }
    if (typeof pkt.s === 'number') seq = pkt.s;
    switch (pkt.op) {
      case OP.HELLO: {
        const interval = Number((pkt.d as { heartbeat_interval?: unknown } | null)?.heartbeat_interval) || 41_250;
        acked = true;
        scheduleHeartbeat(interval, Math.floor(interval * random()));
        if (sessionId && seq !== null) send(OP.RESUME, { token, session_id: sessionId, seq });
        else send(OP.IDENTIFY, { token, intents: opts.intents ?? 0, properties: { os: 'linux', browser: 'islandv', device: 'islandv' } });
        return;
      }
      case OP.HEARTBEAT_ACK:
        acked = true;
        return;
      case OP.HEARTBEAT:
        send(OP.HEARTBEAT, seq);
        return;
      case OP.RECONNECT:
        drop(4000);
        return;
      case OP.INVALID_SESSION:
        if (pkt.d !== true) {
          sessionId = null;
          seq = null;
          resumeUrl = null;
        }
        drop(pkt.d === true ? 4000 : 1000);
        return;
      case OP.DISPATCH: {
        const type = String(pkt.t ?? '');
        if (type === 'READY') {
          const d = pkt.d as { session_id?: unknown; resume_gateway_url?: unknown } | null;
          sessionId = typeof d?.session_id === 'string' ? d.session_id : null;
          resumeUrl = typeof d?.resume_gateway_url === 'string' ? d.resume_gateway_url : null;
        }
        if (type === 'READY' || type === 'RESUMED') {
          ready = true;
          backoff = 5000;
        }
        try {
          opts.onDispatch(type, pkt.d);
        } catch (e) {
          log.error(`Discord-Gateway: Fehler bei ${type}`, e);
        }
        return;
      }
    }
  }

  async function connect(): Promise<void> {
    if (stopped) return;
    try {
      if (!baseUrl) {
        const res = await doFetch(`${API}/gateway/bot`, { headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)' } });
        if (res.status === 401) {
          log.error('Discord-Gateway: Bot-Token ungültig (HTTP 401) – Regelwerk-Button bleibt ohne Funktion');
          stopped = true;
          opts.onFatal?.('HTTP 401');
          return;
        }
        const body = (await res.json().catch(() => null)) as { url?: unknown } | null;
        if (typeof body?.url !== 'string') throw new Error(`HTTP ${res.status}`);
        baseUrl = body.url;
      }
      const url = `${resumeUrl && sessionId ? resumeUrl : baseUrl}/?v=10&encoding=json`;
      const sock = makeWs(url);
      ws = sock;
      sock.onmessage = (ev) => onPacket(ev.data);
      sock.onerror = () => undefined; // onclose folgt
      sock.onclose = (ev) => {
        if (ws !== sock) return;
        ws = null;
        ready = false;
        stopHeartbeat();
        if (FATAL_CLOSE.has(ev.code)) {
          log.error(`Discord-Gateway: Verbindung endgültig abgelehnt (Code ${ev.code}) – Regelwerk-Button bleibt ohne Funktion`);
          stopped = true;
          opts.onFatal?.(`Code ${ev.code}`);
          return;
        }
        if (ev.code === 4007 || ev.code === 4009) {
          sessionId = null;
          seq = null;
          resumeUrl = null;
        }
        scheduleReconnect();
      };
    } catch (e) {
      log.warn(`Discord-Gateway: Verbindung fehlgeschlagen (${(e as Error)?.message ?? 'Fehler'}) – neuer Versuch`);
      baseUrl = null;
      scheduleReconnect();
    }
  }

  return {
    start: () => connect(),
    stop() {
      stopped = true;
      if (reconnectTimer !== null) clearTimer(reconnectTimer);
      reconnectTimer = null;
      const old = ws;
      ws = null;
      stopHeartbeat();
      old?.close(1000);
    },
    get connected() {
      return ready;
    },
  };
}

/* ---------------- Button-Nachricht + Start ---------------- */

/**
 * Button-Nachricht unseres Bots in den Regelwerk-Channel posten. Liefert die Nachrichten-ID oder einen Fehlertext.
 * Nur über den Konsolenbefehl (der Betreiber entscheidet, wann gepostet wird).
 */
export type PostResult = { ok: true; messageId: string } | { ok: false; detail: string };

async function postMessage(auth: DiscordAuthConfig, rules: RulesConfig, embeds: Embed[], withButton: boolean, doFetch: typeof fetch, sleep: (ms: number) => Promise<void>): Promise<PostResult> {
  const body = JSON.stringify({
    embeds,
    allowed_mentions: { parse: [] },
    ...(withButton ? { components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Akzeptieren', emoji: { name: '✅' }, custom_id: RULES_BUTTON_ID }] }] } : {}),
  });
  const send = () =>
    doFetch(`${API}/channels/${rules.channelId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${auth.botToken}`, 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)', 'Content-Type': 'application/json' },
      body,
    });
  let res = await send();
  let parsed = (await res.json().catch(() => null)) as { id?: unknown; retry_after?: unknown } | null;
  if (res.status === 429) {
    // Ratenlimit (mehrere Nachrichten hintereinander): einmal nach der vorgegebenen Wartezeit erneut
    const wait = Number(parsed?.retry_after);
    await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 10_000) : 2000);
    res = await send();
    parsed = (await res.json().catch(() => null)) as typeof parsed;
  }
  if (res.status === 200 && typeof parsed?.id === 'string') return { ok: true, messageId: parsed.id };
  if (res.status === 403) return { ok: false, detail: 'HTTP 403 – Bot darf im Regelwerk-Channel nicht schreiben (Kanal ansehen + Nachrichten senden)' };
  if (res.status === 404) return { ok: false, detail: 'Regelwerk-Channel nicht gefunden (islandv_discord_rules_channel prüfen)' };
  if (res.status === 401) return { ok: false, detail: 'HTTP 401 – Bot-Token ungültig' };
  if (res.status === 400) return { ok: false, detail: 'HTTP 400 – Nachricht abgelehnt (Embed zu lang?)' };
  return { ok: false, detail: `HTTP ${res.status}` };
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Nur die Button-Nachricht (letzter Regelwerk-Abschnitt + Button) in den Regelwerk-Channel posten.
 * Nur über einen Konsolenbefehl (der Betreiber entscheidet, wann gepostet wird).
 */
export function postRulesButton(auth: DiscordAuthConfig, rules: RulesConfig, doFetch: typeof fetch = fetch, sleep = realSleep): Promise<PostResult> {
  return postMessage(auth, rules, [embedOf(RULES_BUTTON_SECTION, true)], true, doFetch, sleep);
}

/**
 * Komplettes Regelwerk posten (Betreiber 17.12.2026): Abschnitte als Embeds, auf möglichst wenige Nachrichten verteilt,
 * die letzte mit Button. Zwischen den Nachrichten kurze Pause (Discord-Ratenlimit 5 Nachrichten / 5 s je Channel). Bricht beim ersten Fehler ab.
 * Liefert die IDs der geposteten Nachrichten (die erste ist das Ziel des Regelwerk-Links).
 */
export async function postRulebook(
  auth: DiscordAuthConfig,
  rules: RulesConfig,
  sections: readonly RulesSection[] = RULES_SECTIONS,
  doFetch: typeof fetch = fetch,
  sleep = realSleep,
): Promise<{ ok: true; messageIds: string[] } | { ok: false; detail: string; messageIds: string[] }> {
  const ids: string[] = [];
  const messages = packRulebook(sections);
  for (let n = 0; n < messages.length; n++) {
    if (n > 0) await sleep(1200);
    const r = await postMessage(auth, rules, messages[n]!, n === messages.length - 1, doFetch, sleep);
    if (!r.ok) return { ok: false, detail: `Nachricht ${n + 1}/${messages.length}: ${r.detail}`, messageIds: ids };
    ids.push(r.messageId);
  }
  return { ok: true, messageIds: ids };
}
