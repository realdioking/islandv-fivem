/**
 * OPS – Fehlertelemetrie aus Client-Skript und Oberfläche (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md).
 *
 * Gemeinsam genutzt von der NUI-Brücke (src/ui-bridge/error-report.ts), dem Client-Skript (modules/ops.ts) und dem
 * Server (ops/client-errors.ts). Ohne Node-, DOM- oder FiveM-Abhängigkeiten.
 *
 * - Texte werden vor dem Senden UND auf dem Server bereinigt: Steuerzeichen raus, Webhook-URLs, Passwörter, Tokens,
 *   lange Schlüssel/Hashes werden ersetzt, Längen begrenzt. So landen keine Zugangsdaten im Log oder im Discord.
 * - Gleiche Fehler (gleicher Fingerabdruck) werden zusammengefasst und nur gezählt.
 */

export const ERROR_SOURCES = ['client', 'nui'] as const;
export type ErrorSource = (typeof ERROR_SOURCES)[number];
export const isErrorSource = (v: unknown): v is ErrorSource => v === 'client' || v === 'nui';

/** Längen- und Mengenbegrenzungen (Client und Server) */
export const ERROR_LIMITS = {
  /** Fehlermeldung */
  message: 300,
  /** Stacktrace (gekürzt) */
  stack: 1500,
  /** Herkunft: Eventname, Vue-Hinweis („render“), Komponente */
  origin: 80,
  /** Fenstername (core/nui windows.window) */
  window: 40,
  /** Ressourcen-Version */
  version: 32,
  /** verschiedene Fehler je Meldung */
  entries: 20,
  /** Zähler je Eintrag (darüber wird gekappt) */
  count: 10_000,
  /** Größe der gesamten Meldung (JSON-Text) */
  payload: 48_000,
} as const;

export interface ErrorEntry {
  source: ErrorSource;
  origin: string;
  message: string;
  stack: string;
  window: string;
  count: number;
}

export interface ErrorReport {
  version: string;
  entries: ErrorEntry[];
  /** wegen vollem Puffer verworfene, nicht mehr einzeln erfasste Fehler */
  dropped: number;
}

const SECRET_PATTERNS: readonly [RegExp, string][] = [
  // Discord-Webhooks (auch in Fehlermeldungen von fetch)
  [/https?:\/\/[^\s"']*discord(?:app)?\.com\/api\/webhooks\/[^\s"']*/gi, '[webhook]'],
  // Schlüssel=Wert / Schlüssel: Wert
  [/\b(password|passwort|passwd|pwd|pass|token|secret|apikey|api_key|api-key|authorization|auth|session|cookie)\b(\s*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&"'}]+)/gi, '$1$2[entfernt]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [entfernt]'],
  // mysql://user:passwort@host
  [/([a-z][a-z0-9+.-]*:\/\/[^:/\s"']+:)[^@\s"']+@/gi, '$1[entfernt]@'],
  // lange zufällige Zeichenketten (Tokens, Lizenz-Hashes, Discord-IDs ab 17 Ziffern bleiben unberührt, da kürzer)
  [/[A-Za-z0-9_-]{32,}/g, '[entfernt]'],
];

/** Steuerzeichen entfernen, Geheimnisse ersetzen, auf `max` Zeichen kürzen */
export function sanitizeErrorText(value: unknown, max: number): string {
  if (typeof value !== 'string') value = value === undefined || value === null ? '' : String(value);
  let s = (value as string).slice(0, max * 4);
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  // FiveM-Farbcodes ^0–^9
  s = s.replace(/\^\d/g, '');
  for (const [re, rep] of SECRET_PATTERNS) s = s.replace(re, rep);
  s = s.trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Erste aussagekräftige Stack-Zeile ohne Zeilen-/Spaltennummer (Bundles ändern sich bei jedem Build nur dort) */
export function topFrame(stack: string): string {
  const lines = stack.split('\n').map((l) => l.trim());
  const frame = lines.find((l) => /^at\s/.test(l) || /@/.test(l)) ?? '';
  return frame.replace(/:\d+(:\d+)?\)?$/g, '').replace(/\?[^\s)]*/g, '');
}

/** Meldung für den Fingerabdruck vereinheitlichen: Zahlen, Hex-Werte und Anführungszeichen-Inhalte fallen weg */
export function normalizeMessage(message: string): string {
  return message
    .replace(/0x[0-9a-f]+/gi, '#')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/"[^"]{0,200}"|'[^']{0,200}'/g, '"…"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function fnv1a(text: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Fingerabdruck (16 Hex-Zeichen) aus Quelle, vereinheitlichter Meldung und oberster Stack-Zeile */
export function errorFingerprint(source: string, message: string, stack: string): string {
  const key = `${source}|${normalizeMessage(message)}|${topFrame(stack)}`;
  return fnv1a(key, 0x811c9dc5) + fnv1a(key, 0x01234567);
}

/** Fehlerobjekt/-wert in Meldung und Stack zerlegen */
export function describeError(err: unknown): { message: string; stack: string } {
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; stack?: unknown; name?: unknown };
    const message = typeof e.message === 'string' ? (typeof e.name === 'string' && e.name !== 'Error' ? `${e.name}: ${e.message}` : e.message) : safeString(err);
    return { message, stack: typeof e.stack === 'string' ? e.stack : '' };
  }
  return { message: safeString(err), stack: '' };
}
function safeString(v: unknown): string {
  try {
    return typeof v === 'string' ? v : JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/** Eintrag bereinigen und prüfen; null = unbrauchbar (z. B. leere Meldung, falsche Quelle) */
export function cleanEntry(raw: unknown): ErrorEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isErrorSource(r.source)) return null;
  const message = sanitizeErrorText(r.message, ERROR_LIMITS.message);
  if (!message) return null;
  const count = Number(r.count);
  return {
    source: r.source,
    origin: sanitizeErrorText(r.origin, ERROR_LIMITS.origin),
    message,
    stack: sanitizeErrorText(r.stack, ERROR_LIMITS.stack),
    window: sanitizeErrorText(r.window, ERROR_LIMITS.window),
    count: Number.isInteger(count) && count > 0 ? Math.min(count, ERROR_LIMITS.count) : 1,
  };
}

/**
 * Meldung des Clients prüfen (Server). Nimmt JSON-Text oder Objekt; ungültige Einträge werden verworfen,
 * höchstens ERROR_LIMITS.entries Einträge. null = gar nicht verwertbar.
 */
export function parseErrorReport(raw: unknown): ErrorReport | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > ERROR_LIMITS.payload) return null;
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (!Array.isArray(d.entries)) return null;
  const entries: ErrorEntry[] = [];
  for (const e of d.entries.slice(0, ERROR_LIMITS.entries)) {
    const c = cleanEntry(e);
    if (c) entries.push(c);
  }
  const dropped = Number(d.dropped);
  return {
    version: sanitizeErrorText(d.version, ERROR_LIMITS.version),
    entries,
    dropped: Number.isInteger(dropped) && dropped > 0 ? Math.min(dropped, 1_000_000) : 0,
  };
}

/**
 * Sammelpuffer mit Duplikat-Zusammenfassung (Client und NUI): gleicher Fingerabdruck erhöht nur den Zähler.
 * Ist der Puffer voll, werden weitere neue Fehler nur noch gezählt (`dropped`).
 */
export class ErrorBuffer {
  private readonly items = new Map<string, ErrorEntry>();
  private droppedCount = 0;
  constructor(private readonly max: number = ERROR_LIMITS.entries) {}

  add(entry: Omit<ErrorEntry, 'count'> & { count?: number }): void {
    const clean = cleanEntry({ ...entry, count: entry.count ?? 1 });
    if (!clean) return;
    const fp = errorFingerprint(clean.source, clean.message, clean.stack);
    const old = this.items.get(fp);
    if (old) {
      old.count = Math.min(ERROR_LIMITS.count, old.count + clean.count);
      return;
    }
    if (this.items.size >= this.max) {
      this.droppedCount += clean.count;
      return;
    }
    this.items.set(fp, clean);
  }

  get size(): number {
    return this.items.size + (this.droppedCount > 0 ? 1 : 0);
  }

  /** Inhalt als Meldung entnehmen und Puffer leeren; null = nichts zu melden */
  drain(version: string): ErrorReport | null {
    if (this.items.size === 0 && this.droppedCount === 0) return null;
    const report: ErrorReport = { version: sanitizeErrorText(version, ERROR_LIMITS.version), entries: [...this.items.values()], dropped: this.droppedCount };
    this.items.clear();
    this.droppedCount = 0;
    return report;
  }
}
