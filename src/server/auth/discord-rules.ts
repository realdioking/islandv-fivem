import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { discordAuthConfig, discordCheckConfigured, guildChecker, type DiscordAuthConfig } from './discord-guild';

/**
 * RULESROLE (Betreiber 17.12.2026): Unter der Regelwerk-Nachricht im IslandV-Discord steht ein Button „Akzeptieren“. Wer
 * ihn anklickt, bekommt vom Bot die Regelwerk-Rolle; nur mit dieser Rolle lässt sich ein IslandV-Account erstellen
 * (login.ts createAndEnter). (Erste Fassung lief über Reaktionen – Betreiber: „nicht durch Reaktionen“, Button.)
 *
 * Button-Klicks (Discord-Interaktionen) liefert Discord nur an die Anwendung, die die Nachricht gepostet hat, und nur
 * über eine Gateway-Verbindung oder einen öffentlichen HTTPS-Endpunkt. Die vorhandene Regelwerk-Nachricht stammt von
 * einem anderen Bot (Betreiber 17.12.2026) – deshalb postet UNSER Bot darunter eine eigene kurze Nachricht mit Button
 * (Konsolenbefehl `islandv_regelwerk_button`, nur Server-Konsole/txAdmin). Erkannt wird der Button an seiner festen
 * Kennung RULES_BUTTON_ID, nicht an der Nachrichten-ID – wird die Nachricht neu gepostet, funktioniert sie sofort.
 * Gateway-Verbindung mit dem vorhandenen Bot-Token über das in Node 22 eingebaute WebSocket (node_version '22' im
 * fxmanifest; keine neue Abhängigkeit), läuft im FXServer auf dem VPS mit. Intents 0 – Interaktionen kommen ohne
 * Intents. Ablauf je Klick (INTERACTION_CREATE, Typ 3 = Komponente, custom_id = RULES_BUTTON_ID, unser Discord):
 *   1. POST /interactions/{id}/{token}/callback   Typ 5 (Antwort folgt, nur für den Klickenden sichtbar) – sofort,
 *      Discord verlangt eine Antwort innerhalb von 3 s
 *   2. PUT  /guilds/{guild}/members/{user}/roles/{role}   Rolle vergeben (hat er sie schon: nichts)
 *   3. PATCH /webhooks/{application}/{token}/messages/@original   Ergebnis als Text
 * Annahme in `discord_rules_accepted` (V116) vermerkt; die zwischengespeicherte Mitgliedsabfrage dieses Nutzers wird
 * verworfen, damit die Account-Erstellung die neue Rolle sofort sieht.
 *
 *
 * Konfiguration (Convars, keine Geheimnisse – Standard sind die IDs des IslandV-Discords):
 *   islandv_discord_rules_channel   Channel des Regelwerks (dorthin postet der Konsolenbefehl den Button)
 *   islandv_discord_rules_message   Regelwerk-Nachricht (nur für den Link in der Abweisungsmeldung)
 *   islandv_discord_rules_role      Rolle, die vergeben und bei der Account-Erstellung verlangt wird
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
/** Feste Kennung des Buttons, den unser Bot postet */
export const RULES_BUTTON_ID = 'islandv_rules_accept';
/** Text der Button-Nachricht (unter dem Regelwerk des anderen Bots) */
export const RULES_BUTTON_MESSAGE =
  '**Regelwerk akzeptieren**\nMit einem Klick auf „Akzeptieren“ bestätigst du, dass du das Regelwerk gelesen hast und dich daran hältst. ' +
  'Danach bekommst du die Regelwerk-Rolle und kannst dir auf dem IslandV-Server einen Account erstellen.';

export const RULES_DEFAULTS = {
  channelId: '892457691287527494',
  messageId: '1456737836740116512',
  roleId: '1456731947564007458',
} as const;

export const rulesRoleRequired = defineSetting({
  key: 'auth.rulesRoleRequired',
  label: 'Account-Erstellung nur mit Regelwerk-Rolle (Discord)',
  category: 'Server',
  type: 'bool',
  default: true,
  hint: 'Die Rolle vergibt der Bot, wenn im Discord unter der Regelwerk-Nachricht auf „Akzeptieren“ geklickt wird.',
});

export interface RulesConfig {
  channelId: string;
  messageId: string;
  roleId: string;
}

export function loadRulesConfig(get: (name: string, fallback: string) => string = GetConvar): RulesConfig {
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
export function dbRulesStore(q: () => Queryable = db): RulesStore {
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
}

/**
 * Klick auf den Button der Regelwerk-Nachricht behandeln. Andere Interaktionen (andere Nachricht, anderer Server,
 * Befehle) werden ignoriert und nicht beantwortet.
 */
export function createRulesHandler(auth: DiscordAuthConfig, rules: RulesConfig, opts: RulesHandlerOptions = {}): (i: Interaction) => Promise<ClickResult> {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const store = opts.store ?? dbRulesStore();
  const forget = opts.forget ?? ((id: string) => guildChecker().forget(id));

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
      const r = await call('PATCH', `/webhooks/${i.application_id as string}/${i.token as string}/messages/@original`, { content }, false).catch(() => null);
      if (!r || r.status >= 300) log.warn(`Regelwerk: Antwort an Nutzer nicht gesendet (HTTP ${r?.status ?? 'Netzwerk'})`);
    };
    const ack = await call('POST', `/interactions/${i.id}/${i.token}/callback`, { type: DEFERRED_MESSAGE, data: { flags: EPHEMERAL } }, false).catch(() => null);
    if (!ack || ack.status >= 300) {
      // zu spät (über 3 s) oder schon beantwortet (z. B. zweiter Server mit demselben Bot) – Rolle trotzdem vergeben
      log.warn(`Regelwerk: Klick nicht bestätigt (HTTP ${ack?.status ?? 'Netzwerk'})`);
    }

    const roles = Array.isArray(i.member?.roles) ? (i.member!.roles as unknown[]).map(String) : [];
    if (roles.includes(rules.roleId)) {
      await store.add(userId).catch((e: unknown) => log.error('Regelwerk-Annahme nicht gespeichert', e));
      if (ack && ack.status < 300) await answer(RULES_TEXT.already);
      return 'already';
    }
    const put = await call('PUT', `/guilds/${auth.guildId}/members/${userId}/roles/${rules.roleId}`).catch(() => null);
    if (put && (put.status === 204 || put.status === 200)) {
      forget(userId);
      await store.add(userId).catch((e: unknown) => log.error('Regelwerk-Annahme nicht gespeichert', e));
      log.info(`Regelwerk angenommen: Rolle an Discord-Nutzer ${userId} vergeben`);
      if (ack && ack.status < 300) await answer(RULES_TEXT.granted);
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
    if (ack && ack.status < 300) await answer(RULES_TEXT.failed);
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
        else send(OP.IDENTIFY, { token, intents: 0, properties: { os: 'linux', browser: 'islandv', device: 'islandv' } });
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
export async function postRulesButton(auth: DiscordAuthConfig, rules: RulesConfig, doFetch: typeof fetch = fetch): Promise<{ ok: true; messageId: string } | { ok: false; detail: string }> {
  const res = await doFetch(`${API}/channels/${rules.channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${auth.botToken}`, 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: RULES_BUTTON_MESSAGE,
      allowed_mentions: { parse: [] },
      components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Akzeptieren', emoji: { name: '✅' }, custom_id: RULES_BUTTON_ID }] }],
    }),
  });
  const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (res.status === 200 && typeof body?.id === 'string') return { ok: true, messageId: body.id };
  if (res.status === 403) return { ok: false, detail: 'HTTP 403 – Bot darf im Regelwerk-Channel nicht schreiben (Kanal ansehen + Nachrichten senden)' };
  if (res.status === 404) return { ok: false, detail: 'Regelwerk-Channel nicht gefunden (islandv_discord_rules_channel prüfen)' };
  if (res.status === 401) return { ok: false, detail: 'HTTP 401 – Bot-Token ungültig' };
  return { ok: false, detail: `HTTP ${res.status}` };
}

let rulesCfg: RulesConfig | null = null;
export function rulesConfig(): RulesConfig {
  rulesCfg ??= loadRulesConfig();
  return rulesCfg;
}
/** Für Tests: eigene Konfiguration (null = beim nächsten Zugriff neu aus Convars) */
export function setRulesConfig(cfg: RulesConfig | null): void {
  rulesCfg = cfg;
}

let gateway: Gateway | null = null;
/** Gateway-Verbindung starten (nur mit Bot-Konfiguration und gültigen Regelwerk-IDs) */
export function startRulesButton(): void {
  if (gateway) return;
  const auth = discordAuthConfig();
  const rules = rulesConfig();
  if (!discordCheckConfigured(auth)) return;
  if (!rulesConfigured(rules)) {
    log.warn('Regelwerk-Rolle nicht eingerichtet (islandv_discord_rules_channel/_message/_role ungültig) – Regelwerk-Button aus');
    return;
  }
  if (typeof (globalThis as { WebSocket?: unknown }).WebSocket !== 'function') {
    log.error('Regelwerk-Button: kein WebSocket in dieser Node-Version (fxmanifest braucht node_version 22)');
    return;
  }
  const handle = createRulesHandler(auth, rules);
  gateway = createGateway(auth.botToken, {
    onDispatch(type, data) {
      if (type === 'READY') log.info('Regelwerk-Button aktiv (Discord-Gateway verbunden). Noch keine Button-Nachricht im Discord? Konsole: islandv_regelwerk_button');
      if (type === 'INTERACTION_CREATE') void handle(data as Interaction).catch((e: unknown) => log.error('Regelwerk-Klick fehlgeschlagen', e));
    },
  });
  void gateway.start();
}

/**
 * Konsolenbefehl `islandv_regelwerk_button` (nur Server-Konsole/txAdmin, source 0): postet die Button-Nachricht in
 * den Regelwerk-Channel. Einmal ausführen; erneut nur, wenn die Nachricht gelöscht wurde (sonst stehen zwei Buttons da –
 * beide funktionieren).
 */
export function registerRulesButtonCommand(): void {
  RegisterCommand(
    'islandv_regelwerk_button',
    (src: number) => {
      if (Number(src) !== 0) return;
      const auth = discordAuthConfig();
      const rules = rulesConfig();
      if (!discordCheckConfigured(auth) || !rulesConfigured(rules)) {
        log.warn('Regelwerk-Button: Bot oder Regelwerk-IDs nicht eingerichtet – nichts gepostet');
        return;
      }
      postRulesButton(auth, rules)
        .then((r) =>
          r.ok
            ? log.info(`Regelwerk-Button gepostet: ${rulesLink(auth.guildId, { ...rules, messageId: r.messageId })}`)
            : log.warn(`Regelwerk-Button nicht gepostet: ${r.detail}`),
        )
        .catch((e: unknown) => log.error('Regelwerk-Button nicht gepostet', e));
    },
    true,
  );
}

/** Beim Herunterfahren der Ressource sauber trennen */
export function stopRulesButton(): void {
  gateway?.stop();
  gateway = null;
}
