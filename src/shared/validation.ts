import { roundMoney } from './math';
/**
 * Serverseitige Eingabevalidierung für Netzwerk-Events.
 * Grundsatz: Client-Daten sind nie vertrauenswürdig (siehe KNOWN_ISSUES SEC-01 bis SEC-07).
 */

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface AmountOptions {
  /** Kleinster erlaubter Wert (Standard: > 0, d.h. 0 ist ausgeschlossen). */
  min?: number;
  /** Ob der Minimalwert selbst erlaubt ist (Standard: false → strikt größer). */
  minInclusive?: boolean;
  /** Größter erlaubter Wert (Standard: 1 Milliarde). */
  max?: number;
  /** Nur ganze Zahlen zulassen. */
  integer?: boolean;
  /** Anzahl erlaubter Nachkommastellen (Standard: 0 – Geld in ganzen Dollar, kaufmännisch gerundet, Phase 3). */
  decimals?: number;
}

/** Prüft einen Geld-/Mengenbetrag. Wirft ValidationError bei ungültigen Werten (negativ, NaN, Infinity, zu groß). */
export function parseAmount(value: unknown, opts: AmountOptions = {}): number {
  const { min = 0, minInclusive = false, max = 1_000_000_000, integer = false, decimals = 0 } = opts;
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ValidationError('Betrag ist keine gültige Zahl');
  if (integer && !Number.isInteger(n)) throw new ValidationError('Betrag muss ganzzahlig sein');
  if (minInclusive ? n < min : n <= min) throw new ValidationError(`Betrag muss ${minInclusive ? 'mindestens' : 'größer als'} ${min} sein`);
  if (n > max) throw new ValidationError(`Betrag darf höchstens ${max} sein`);
  if (integer) return n;
  const factor = 10 ** decimals;
  const r = decimals === 0 ? roundMoney(n) : Math.round(n * factor) / factor;
  // 0,3 $ wird zu 0 $ – dann gilt die Untergrenze erneut
  if (minInclusive ? r < min : r <= min) throw new ValidationError(`Betrag muss ${minInclusive ? 'mindestens' : 'größer als'} ${min} sein`);
  return r;
}

/** Bequeme Variante: liefert null statt Ausnahme. */
export function tryParseAmount(value: unknown, opts: AmountOptions = {}): number | null {
  try {
    return parseAmount(value, opts);
  } catch {
    return null;
  }
}

/* ---------- Argument-Schemas für Events ---------- */

export type ArgSpec<T> = { name: string; parse(value: unknown): T; optional?: boolean };

function spec<T>(name: string, parse: (v: unknown) => T): ArgSpec<T> {
  return { name, parse };
}

export const arg = {
  int(min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): ArgSpec<number> {
    return spec('int', (v) => {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isInteger(n)) throw new ValidationError('Ganzzahl erwartet');
      if (n < min || n > max) throw new ValidationError(`Wert außerhalb ${min}..${max}`);
      return n;
    });
  },
  num(min = -Number.MAX_VALUE, max = Number.MAX_VALUE): ArgSpec<number> {
    return spec('num', (v) => {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) throw new ValidationError('Zahl erwartet');
      if (n < min || n > max) throw new ValidationError(`Wert außerhalb ${min}..${max}`);
      return n;
    });
  },
  /** Geldbetrag aus dem Client: Zahl im Bereich, auf ganze Dollar kaufmännisch gerundet (Phase 3) */
  money(min = -Number.MAX_VALUE, max = Number.MAX_VALUE): ArgSpec<number> {
    const n = arg.num(min, max);
    return spec('money', (v) => roundMoney(n.parse(v)));
  },
  amount(opts: AmountOptions = {}): ArgSpec<number> {
    return spec('amount', (v) => parseAmount(v, opts));
  },
  str(maxLength = 256, minLength = 0): ArgSpec<string> {
    return spec('str', (v) => {
      if (typeof v !== 'string') throw new ValidationError('Text erwartet');
      if (v.length > maxLength) throw new ValidationError(`Text länger als ${maxLength} Zeichen`);
      if (v.length < minLength) throw new ValidationError(`Text kürzer als ${minLength} Zeichen`);
      return v;
    });
  },
  bool(): ArgSpec<boolean> {
    return spec('bool', (v) => {
      if (typeof v === 'boolean') return v;
      if (v === 0 || v === 1) return v === 1;
      if (v === 'true' || v === 'false') return v === 'true';
      throw new ValidationError('Wahrheitswert erwartet');
    });
  },
  /** JSON-Text (wie bisher vom UI gesendet) mit Größenlimit. */
  json<T = unknown>(maxLength = 65_536): ArgSpec<T> {
    return spec('json', (v) => {
      if (typeof v !== 'string') return v as T; // bereits ein Objekt
      if (v.length > maxLength) throw new ValidationError('JSON zu groß');
      try {
        return JSON.parse(v) as T;
      } catch {
        throw new ValidationError('Ungültiges JSON');
      }
    });
  },
  any(): ArgSpec<unknown> {
    return spec('any', (v) => v);
  },
  optional<T>(inner: ArgSpec<T>, fallback: T): ArgSpec<T> {
    return { name: `optional(${inner.name})`, optional: true, parse: (v) => (v === undefined || v === null ? fallback : inner.parse(v)) };
  },
};

export type ParsedArgs<S extends readonly ArgSpec<unknown>[]> = { [K in keyof S]: S[K] extends ArgSpec<infer T> ? T : never };

/** Validiert eine Argumentliste gegen ein Schema. Überzählige Argumente werden ignoriert. */
export function parseArgs<S extends readonly ArgSpec<unknown>[]>(specs: S, args: readonly unknown[]): ParsedArgs<S> {
  return specs.map((s, i) => {
    try {
      return s.parse(args[i]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new ValidationError(`Argument ${i + 1} (${s.name}): ${msg}`);
    }
  }) as unknown as ParsedArgs<S>;
}

/**
 * Freitext aus Client/Chat bereinigen (12.12.2026, Support-Tickets und Marktplatz): Steuerzeichen entfernen,
 * Leerraum zusammenfassen, trimmen und auf `max` Zeichen kürzen. Die Ausgabe in der Oberfläche escaped Vue selbst.
 */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** Platzhalter für LIKE maskieren (`%`, `_`, `\`), damit Suchtexte wörtlich gesucht werden */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
