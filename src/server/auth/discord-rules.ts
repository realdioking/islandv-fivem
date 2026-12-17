import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { discordAuthConfig, discordCheckConfigured, type DiscordAuthConfig } from './discord-guild';

/**
 * RULESROLE (Betreiber 17.12.2026): Wer im IslandV-Discord das Regelwerk annimmt (Reaktion auf die Regelwerk-Nachricht),
 * bekommt vom Bot die Regelwerk-Rolle; nur mit dieser Rolle lässt sich ein IslandV-Account erstellen (login.ts
 * createAndEnter).
 *
 * Ablauf ohne Gateway-Verbindung, nur Discord-REST mit dem vorhandenen Bot-Token (keine neue Abhängigkeit):
 *   1. GET  /channels/{channel}/messages/{message}            → Reaktionen der Nachricht (welche Emojis)
 *   2. GET  /channels/{channel}/messages/{message}/reactions/{emoji}?limit=100&after=… (seitenweise) → Nutzer
 *   3. PUT  /guilds/{guild}/members/{user}/roles/{role}        → Rolle für jeden neuen Nutzer
 * Wer die Rolle bekommen hat, steht in `discord_rules_accepted` (V116) – spätere Runden fragen ihn nicht erneut an
 * (Discord-Ratenlimit; nimmt das Team die Rolle per Hand weg, vergibt der Bot sie nicht ungefragt wieder).
 * Nimmt jemand die Reaktion zurück, bleibt die Rolle (die Annahme ist vermerkt).
 *
 * Läuft alle `discord.rulesPollSeconds` Sekunden; bei der Account-Erstellung ohne Rolle sofort eine (gedrosselte) Runde,
 * damit wer gerade erst reagiert hat, nicht bis zur nächsten Runde warten muss.
 *
 * Konfiguration (Convars, keine Geheimnisse – Standard sind die IDs des IslandV-Discords):
 *   islandv_discord_rules_channel   Channel der Regelwerk-Nachricht
 *   islandv_discord_rules_message   Regelwerk-Nachricht
 *   islandv_discord_rules_role      Rolle, die vergeben und bei der Account-Erstellung verlangt wird
 *   islandv_discord_rules_emoji     optional: nur diese Reaktion zählt (Unicode-Emoji oder name:id); leer = jede Reaktion
 * Bot-Rechte auf dem Discord: Kanal sehen + Nachrichtenverlauf lesen im Regelwerk-Channel, „Rollen verwalten“, und die
 * Bot-Rolle muss ÜBER der Regelwerk-Rolle stehen.
 */
const log = createLogger('auth:rules');
const API = 'https://discord.com/api/v10';
const SNOWFLAKE = /^\d{17,20}$/;
/** Discord-Fehlercode „Unknown Member“ (Nutzer hat den Server verlassen) */
const UNKNOWN_MEMBER = 10007;
/** Obergrenze Seiten je Emoji und Runde (100 Nutzer je Seite) */
const MAX_PAGES = 200;
/** Sofort-Runde bei der Account-Erstellung höchstens so oft */
const ON_DEMAND_MIN_MS = 10_000;
/**
 * Eine gerade vergebene Rolle gilt bei der Account-Erstellung so lange als vorhanden, auch wenn die Mitgliedsabfrage
 * (60 s zwischengespeichert) sie noch nicht zeigt. Ältere Annahmen zählen nicht: Fehlt die Rolle dann, hat das Team sie
 * weggenommen – das bleibt so.
 */
const FRESH_GRANT_MS = 5 * 60_000;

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
  hint: 'Rolle vergibt der Bot, wenn das Regelwerk im Discord angenommen wurde (Reaktion auf die Regelwerk-Nachricht).',
});
export const rulesPollSeconds = defineSetting({
  key: 'auth.rulesPollSeconds',
  label: 'Regelwerk-Annahmen im Discord prüfen alle … Sekunden',
  category: 'Server',
  type: 'int',
  default: 60,
  min: 15,
  max: 3600,
});

export interface RulesConfig {
  channelId: string;
  messageId: string;
  roleId: string;
  emoji: string;
}

export function loadRulesConfig(get: (name: string, fallback: string) => string = GetConvar): RulesConfig {
  return {
    channelId: get('islandv_discord_rules_channel', RULES_DEFAULTS.channelId).trim(),
    messageId: get('islandv_discord_rules_message', RULES_DEFAULTS.messageId).trim(),
    roleId: get('islandv_discord_rules_role', RULES_DEFAULTS.roleId).trim(),
    emoji: get('islandv_discord_rules_emoji', '').trim(),
  };
}

export const rulesConfigured = (r: RulesConfig): boolean => SNOWFLAKE.test(r.channelId) && SNOWFLAKE.test(r.messageId) && SNOWFLAKE.test(r.roleId);

/** Link zur Regelwerk-Nachricht (für die Abweisungsmeldung) */
export const rulesLink = (guildId: string, r: RulesConfig): string => `https://discord.com/channels/${guildId}/${r.channelId}/${r.messageId}`;

interface ReactionEmoji {
  id: string | null;
  name: string | null;
}
/** Emoji für die URL: Unicode → URL-kodiert, eigenes Emoji → name:id */
export function emojiPath(e: ReactionEmoji): string {
  return encodeURIComponent(e.id ? `${e.name ?? ''}:${e.id}` : (e.name ?? ''));
}
/** Passt die Reaktion zur Einstellung? leer = jede; sonst Unicode-Zeichen, „name:id“, „name“ oder nur die ID */
export function emojiMatches(e: ReactionEmoji, wanted: string): boolean {
  if (!wanted) return true;
  const w = wanted.replace(/^<a?:/, '').replace(/>$/, '');
  if (e.id) return w === e.id || w === `${e.name}:${e.id}` || w === e.name;
  return w === e.name;
}

export interface RulesStore {
  /** bereits vergebene Annahmen (Discord-IDs) */
  load(): Promise<Set<string>>;
  add(discordId: string): Promise<void>;
}

export function dbRulesStore(q: () => Queryable = db): RulesStore {
  return {
    async load() {
      const rows = await q().query<{ discord_id: string }>('SELECT `discord_id` FROM `discord_rules_accepted`');
      return new Set(rows.map((r) => String(r.discord_id)));
    },
    async add(discordId) {
      await q().execute('INSERT IGNORE INTO `discord_rules_accepted` (`discord_id`) VALUES (?)', [discordId]);
    },
  };
}

export interface RoundResult {
  ok: boolean;
  /** Nutzer mit Reaktion (ohne Bots) */
  reacted: number;
  /** in dieser Runde neu vergeben */
  granted: string[];
  detail?: string;
}

export interface RulesSyncOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
  store?: RulesStore;
}

export interface RulesSync {
  /** eine Runde (gleichzeitige Aufrufe teilen sich die laufende Runde) */
  run(): Promise<RoundResult>;
  /**
   * Für Nutzer, denen die Rolle laut Discord fehlt: Runde (höchstens alle ON_DEMAND_MIN_MS), danach – hat der Bot ihm die
   * Rolle in den letzten FRESH_GRANT_MS vergeben?
   */
  grantedRecently(discordId: string): Promise<boolean>;
}

export function createRulesSync(auth: DiscordAuthConfig, rules: RulesConfig, opts: RulesSyncOptions = {}): RulesSync {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const now = opts.now ?? Date.now;
  const store = opts.store ?? dbRulesStore();
  let accepted: Set<string> | null = null;
  let running: Promise<RoundResult> | null = null;
  let lastRun = -Infinity;
  let warnedEmoji = '';
  const recent = new Map<string, number>();

  async function call(method: 'GET' | 'PUT', path: string): Promise<{ status: number; body: unknown; retryAfter?: number }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${auth.botToken}`,
          'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)',
          ...(method === 'PUT' ? { 'X-Audit-Log-Reason': encodeURIComponent('IslandV: Regelwerk angenommen') } : {}),
        },
        signal: ctrl.signal,
      });
      const body = res.status === 204 ? null : ((await res.json().catch(() => null)) as unknown);
      const retryAfter = res.status === 429 ? Number((body as { retry_after?: unknown } | null)?.retry_after) || 1 : undefined;
      return { status: res.status, body, retryAfter };
    } finally {
      clearTimeout(timer);
    }
  }

  const fail = (detail: string, reacted = 0, granted: string[] = []): RoundResult => {
    log.warn(`Regelwerk-Abgleich: ${detail}`);
    return { ok: false, reacted, granted, detail };
  };

  async function round(): Promise<RoundResult> {
    lastRun = now();
    accepted ??= await store.load();
    const base = `/channels/${rules.channelId}/messages/${rules.messageId}`;
    const msg = await call('GET', base);
    if (msg.status === 403) return fail('HTTP 403 – Bot sieht den Regelwerk-Channel nicht (Kanal sehen + Nachrichtenverlauf lesen fehlt)');
    if (msg.status === 404) return fail('Regelwerk-Nachricht nicht gefunden (islandv_discord_rules_channel/_message prüfen)');
    if (msg.status === 401) return fail('HTTP 401 – Bot-Token ungültig');
    if (msg.status === 429) return fail(`Ratenlimit (${msg.retryAfter} s)`);
    if (msg.status !== 200) return fail(`HTTP ${msg.status} beim Lesen der Nachricht`);
    const reactions = ((msg.body as { reactions?: { emoji?: ReactionEmoji }[] } | null)?.reactions ?? []).map((r) => r.emoji).filter((e): e is ReactionEmoji => !!e);
    const counted = reactions.filter((e) => emojiMatches(e, rules.emoji));
    if (rules.emoji && counted.length === 0 && warnedEmoji !== rules.emoji) {
      warnedEmoji = rules.emoji;
      log.warn(`Regelwerk-Abgleich: Reaktion „${rules.emoji}“ ist nicht an der Nachricht (vorhanden: ${reactions.map((e) => e.name).join(' ') || 'keine'})`);
    }

    const users = new Set<string>();
    for (const e of counted) {
      let after = '0';
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await call('GET', `${base}/reactions/${emojiPath(e)}?limit=100&after=${after}`);
        if (r.status === 429) return fail(`Ratenlimit beim Lesen der Reaktionen (${r.retryAfter} s) – nächste Runde`, users.size);
        if (r.status !== 200) return fail(`HTTP ${r.status} beim Lesen der Reaktionen`, users.size);
        const list = Array.isArray(r.body) ? (r.body as { id?: unknown; bot?: unknown }[]) : [];
        for (const u of list) if (typeof u.id === 'string' && SNOWFLAKE.test(u.id) && u.bot !== true) users.add(u.id);
        if (list.length < 100) break;
        after = String(list[list.length - 1]!.id);
      }
    }

    const granted: string[] = [];
    for (const id of users) {
      if (accepted.has(id)) continue;
      const r = await call('PUT', `/guilds/${auth.guildId}/members/${id}/roles/${rules.roleId}`);
      if (r.status === 204 || r.status === 200) {
        await store.add(id);
        accepted.add(id);
        granted.push(id);
        recent.set(id, now());
        continue;
      }
      if (r.status === 404 && Number((r.body as { code?: unknown } | null)?.code) === UNKNOWN_MEMBER) continue; // nicht mehr auf dem Server
      if (r.status === 429) return fail(`Ratenlimit bei der Rollenvergabe (${r.retryAfter} s) – Rest in der nächsten Runde`, users.size, granted);
      if (r.status === 403) return fail('HTTP 403 bei der Rollenvergabe – Bot braucht „Rollen verwalten“ und muss über der Regelwerk-Rolle stehen', users.size, granted);
      return fail(`HTTP ${r.status} bei der Rollenvergabe`, users.size, granted);
    }
    if (granted.length) log.info(`Regelwerk angenommen: ${granted.length} Nutzer haben die Rolle bekommen`);
    return { ok: true, reacted: users.size, granted };
  }

  const sync: RulesSync = {
    run() {
      if (!discordCheckConfigured(auth) || !rulesConfigured(rules)) return Promise.resolve({ ok: false, reacted: 0, granted: [], detail: 'nicht eingerichtet' });
      running ??= round()
        .catch((e: unknown) => fail(`Fehler (${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? ''})`))
        .finally(() => {
          running = null;
        });
      return running;
    },
    async grantedRecently(discordId) {
      const fresh = () => {
        const at = recent.get(discordId);
        return at !== undefined && now() - at < FRESH_GRANT_MS;
      };
      if (fresh()) return true;
      if (running) await running;
      else if (now() - lastRun >= ON_DEMAND_MIN_MS) await sync.run();
      for (const [id, at] of recent) if (now() - at >= FRESH_GRANT_MS) recent.delete(id);
      return fresh();
    },
  };
  return sync;
}

let instance: RulesSync | null = null;
let rulesCfg: RulesConfig | null = null;
export function rulesConfig(): RulesConfig {
  rulesCfg ??= loadRulesConfig();
  return rulesCfg;
}
export function rulesSync(): RulesSync {
  instance ??= createRulesSync(discordAuthConfig(), rulesConfig());
  return instance;
}
/** Für Tests: eigene Konfiguration bzw. eigenen Abgleich einsetzen (null = beim nächsten Zugriff neu aus Convars) */
export function setRulesSync(cfg: RulesConfig | null, s: RulesSync | null = null): void {
  rulesCfg = cfg;
  instance = s;
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Hintergrund-Abgleich starten (nur mit Bot-Konfiguration); prüft alle 15 s, ob die eingestellte Wartezeit um ist */
export function startRulesSync(): void {
  if (timer) return;
  const auth = discordAuthConfig();
  const rules = rulesConfig();
  if (!discordCheckConfigured(auth)) return;
  if (!rulesConfigured(rules)) {
    log.warn('Regelwerk-Rolle nicht eingerichtet (islandv_discord_rules_channel/_message/_role ungültig) – Abgleich aus');
    return;
  }
  log.info('Regelwerk-Abgleich aktiv (Reaktionen auf die Regelwerk-Nachricht → Regelwerk-Rolle)');
  let last = -Infinity;
  const tick = () => {
    if (Date.now() - last < rulesPollSeconds.get() * 1000) return;
    last = Date.now();
    void rulesSync().run();
  };
  timer = setInterval(tick, 15_000);
  tick();
}
