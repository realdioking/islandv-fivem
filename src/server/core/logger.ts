/** Einheitliches Konsolen-Logging mit Bereich (ersetzt NAPI.Util.ConsoleOutput). */
type Level = 'info' | 'warn' | 'error' | 'debug';
const colors: Record<Level, string> = { info: '^7', warn: '^3', error: '^1', debug: '^5' };
let debugEnabled = false;
/** FiveM-Farbcodes (^1 …) in Textzeilen; aus im eigenständigen Bot-Dienst (systemd-Journal) */
let colorsEnabled = true;
export function setLogColors(on: boolean): void {
  colorsEnabled = on;
}
export function setDebug(on: boolean): void {
  debugEnabled = on;
}

/* ---------- Strukturierte Felder und JSON-Ausgabe (Gesamtprüfung 13.12.2026) ----------
 * Bisher nur Freitext; für Auswertung (z. B. journalctl | jq) fehlten Ereignis, Spieler und Dauer als eigene Felder.
 * Ergänzt, ohne bestehende Aufrufer zu ändern:
 * - optionales Feld-Objekt als letztes Argument: log.warn('…', { event, player, characterId, ms })
 *   bzw. log.error('…', fehler, { … }) – der Fehler bleibt das zweite Argument wie bisher.
 * - Ausgabeformat per Convar `islandv_log_format`: `text` (Standard, lesbar wie bisher, Felder angehängt)
 *   oder `json` (eine Zeile JSON je Meldung: time, level, module, msg, Felder, err mit Stack).
 * - Geheimnisse: Feldnamen wie token/password/webhook/secret werden geschwärzt, Zugangsdaten in URLs
 *   (mysql://benutzer:passwort@…) und Discord-Webhook-URLs in Text und Feldern ersetzt.
 */

/** Zusatzfelder einer Logzeile. `undefined`-Werte werden weggelassen. */
export type LogFields = Record<string, unknown>;
export type LogFormat = 'text' | 'json';

let format: LogFormat | null = null;

function readFormatConvar(): LogFormat {
  try {
    const g = globalThis as { GetConvar?: (name: string, fallback: string) => string };
    const v = typeof g.GetConvar === 'function' ? String(g.GetConvar('islandv_log_format', 'text')).trim().toLowerCase() : 'text';
    return v === 'json' ? 'json' : 'text';
  } catch {
    return 'text';
  }
}

/** Aktuelles Ausgabeformat (Convar wird beim ersten Log gelesen). */
export function logFormat(): LogFormat {
  if (format === null) format = readFormatConvar();
  return format;
}

/** Format setzen; `null` = beim nächsten Log erneut aus der Convar lesen (Tests, Konsolenbefehl). */
export function setLogFormat(f: LogFormat | null): void {
  format = f;
}

/* ---------- Charakter-Kennung für Spielerfelder ----------
 * core/logger hängt von nichts ab; den Charakter kennt erst character.ts. Es meldet hier einen Auflöser an
 * (Account-ID → Charakter-ID), damit core/events die Charakter-ID mitgeben kann, ohne character.ts zu importieren.
 */
let characterIdResolver: ((accountId: number) => number | undefined) | null = null;
export function setCharacterIdResolver(fn: ((accountId: number) => number | undefined) | null): void {
  characterIdResolver = fn;
}
export function characterIdFor(accountId: number | null | undefined): number | undefined {
  if (accountId === null || accountId === undefined || !characterIdResolver) return undefined;
  try {
    return characterIdResolver(accountId);
  } catch {
    return undefined;
  }
}

/* ---------- Schwärzen ---------- */

const SECRET_KEY = /(?:^|[_-])pass(?:$|[_-])|password|passwort|secret|token|webhook|api[_-]?key|authorization|cookie|credential|mysql|dsn/i;
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s/@]+@/gi;
const DISCORD_WEBHOOK = /https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\/\S+/gi;

/** Zugangsdaten in URLs und Discord-Webhook-URLs aus einem Text entfernen. */
export function redactText(s: string): string {
  return s.replace(URL_CREDENTIALS, '$1***@').replace(DISCORD_WEBHOOK, '[webhook entfernt]');
}

interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  code?: unknown;
  cause?: unknown;
}

/* Gesamtprüfung 13.12.2026: auch `cause` (z. B. bei fetch: TypeError „Failed to parse URL from …“ mit innerem
 * „Invalid URL“ samt `input`) wird geschwärzt mitgegeben – sonst ginge die Ursache verloren, roh darf sie nicht
 * ausgegeben werden. Kette auf 3 Ebenen begrenzt (zirkuläre `cause`). */
function serializeError(e: Error, depth = 0): SerializedError {
  const out: SerializedError = { name: e.name, message: redactText(e.message) };
  if (e.stack) out.stack = redactText(e.stack);
  const code = (e as { code?: unknown }).code;
  if (code !== undefined) out.code = code;
  const cause = (e as { cause?: unknown }).cause;
  if (cause !== undefined && cause !== null) {
    out.cause = depth >= 2 ? '[…]' : cause instanceof Error ? serializeError(cause, depth + 1) : sanitize(cause, 2);
  }
  return out;
}

/** Gesamtprüfung 13.12.2026: Fehler für das Textformat lesbar wie bisher (Stack bzw. „Name: Meldung“), aber
 * geschwärzt. Vorher ging `err` roh an console.error – ein fetch-Fehler mit kaputter Webhook-Convar
 * („Failed to parse URL from https://discord.com/api/webhooks/<id>/<token>“) landete so samt Token im txAdmin-Log. */
function errorText(err: unknown): string {
  if (err === undefined || err === null || err === '') return '';
  if (err instanceof Error) {
    const s = serializeError(err);
    let text = s.stack ?? `${s.name}: ${s.message}`;
    if (s.code !== undefined) text += ` [code=${textValue(s.code)}]`;
    if (s.cause !== undefined) {
      const c = s.cause as Partial<SerializedError> | string;
      text += `\n  Ursache: ${typeof c === 'object' && c !== null && typeof c.message === 'string' ? `${c.name ?? 'Error'}: ${c.message}` : textValue(c)}`;
    }
    return text;
  }
  if (typeof err === 'string') return redactText(err);
  return textValue(sanitize(err, 1));
}

function sanitize(v: unknown, depth: number): unknown {
  if (v instanceof Error) return serializeError(v);
  if (typeof v === 'string') return redactText(v);
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'function' || typeof v === 'symbol') return String(v);
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? String(v) : v.toISOString();
  if (v === null || typeof v !== 'object') return v;
  if (depth >= 4) return '[…]';
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => sanitize(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined) continue;
    out[k] = SECRET_KEY.test(k) ? '[geschwärzt]' : sanitize(x, depth + 1);
  }
  return out;
}

const RESERVED = new Set(['time', 'level', 'module', 'msg', 'err']);

function cleanFields(fields: LogFields | undefined): Record<string, unknown> | null {
  if (!fields) return null;
  const out: Record<string, unknown> = {};
  let any = false;
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    any = true;
    // Feste Schlüssel der JSON-Zeile werden nicht überschrieben.
    out[RESERVED.has(k) ? `field_${k}` : k] = SECRET_KEY.test(k) ? '[geschwärzt]' : sanitize(v, 1);
  }
  return any ? out : null;
}

function textValue(v: unknown): string {
  if (typeof v === 'string') return /^[^\s"=]+$/.test(v) ? v : JSON.stringify(v);
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function safeJson(obj: Record<string, unknown>): string {
  try {
    return JSON.stringify(obj);
  } catch {
    // Zirkuläre Strukturen o. Ä.: Felder als Text, damit die Meldung nie verloren geht.
    const flat: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) flat[k] = typeof v === 'object' && v !== null ? String(v) : v;
    return JSON.stringify(flat);
  }
}

function write(level: Level, scope: string, msg: string, err?: unknown, fields?: LogFields): void {
  if (level === 'debug' && !debugEnabled) return;
  const f = cleanFields(fields);
  if (logFormat() === 'json') {
    const entry: Record<string, unknown> = { time: new Date().toISOString(), level, module: scope, msg: redactText(msg), ...(f ?? {}) };
    if (err !== undefined && err !== null && err !== '') entry.err = err instanceof Error ? serializeError(err) : sanitize(err, 1);
    const line = safeJson(entry);
    if (level === 'error') console.error(line);
    else console.log(line);
    return;
  }
  const suffix = f ? ` (${Object.entries(f).map(([k, v]) => `${k}=${textValue(v)}`).join(' ')})` : '';
  const line = colorsEnabled ? `${colors[level]}[IslandV:${scope}] ${redactText(msg)}${suffix}^7` : `${level.toUpperCase()} [IslandV:${scope}] ${redactText(msg)}${suffix}`;
  // Gesamtprüfung 13.12.2026: Fehler geschwärzt als Text statt roh (siehe errorText).
  if (level === 'error') console.error(line, errorText(err));
  else console.log(line);
}

export const createLogger = (scope: string) => ({
  info: (m: string, fields?: LogFields) => write('info', scope, m, undefined, fields),
  warn: (m: string, fields?: LogFields) => write('warn', scope, m, undefined, fields),
  error: (m: string, e?: unknown, fields?: LogFields) => write('error', scope, m, e, fields),
  debug: (m: string, fields?: LogFields) => write('debug', scope, m, undefined, fields),
});
export type Logger = ReturnType<typeof createLogger>;
