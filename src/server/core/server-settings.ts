import type { Queryable } from './db';
import { createLogger } from './logger';

/**
 * Phase 4 – Ingame änderbare Server-Einstellungen (ROADMAP „Ingame-Admin-Panel für häufige Einstellungen“, ADR-029).
 *
 * Systeme melden eine Einstellung mit Standardwert und Grenzen an (`defineSetting`) und lesen sie über `get()`.
 * Ohne Eintrag in `server_setting` gilt der Standard aus dem Code – es ändert sich also nichts, bis jemand im Panel
 * (/settings, Admin/settings-panel.ts) einen Wert setzt. Änderungen wirken sofort (kein Neustart), sind geprüft
 * (Typ, Grenzen, Auswahl) und landen mit Vorher/Nachher im Admin-Log.
 */
const log = createLogger('server-settings');

interface Base {
  key: string;
  label: string;
  category: string;
  /** Hinweis im Panel (Einheit, Wirkung) */
  hint?: string;
}
export type SettingSpec =
  | (Base & { type: 'bool'; default: boolean })
  | (Base & { type: 'int' | 'number'; default: number; min: number; max: number })
  | (Base & { type: 'choice'; default: string; choices: readonly (readonly [value: string, label: string])[] });
export type SettingValue = boolean | number | string;

export interface ServerSetting<T extends SettingValue> {
  readonly spec: SettingSpec;
  get(): T;
}

const specs = new Map<string, SettingSpec>();
const values = new Map<string, SettingValue>();
const listeners = new Map<string, ((v: SettingValue) => void)[]>();

export function defineSetting(spec: SettingSpec & { type: 'bool' }): ServerSetting<boolean>;
export function defineSetting(spec: SettingSpec & { type: 'int' | 'number' }): ServerSetting<number>;
export function defineSetting(spec: SettingSpec & { type: 'choice' }): ServerSetting<string>;
export function defineSetting(spec: SettingSpec): ServerSetting<SettingValue> {
  if (!/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/.test(spec.key)) throw new Error(`Ungültiger Einstellungsschlüssel ${spec.key}`);
  if (specs.has(spec.key)) throw new Error(`Einstellung ${spec.key} doppelt angemeldet`);
  specs.set(spec.key, spec);
  return { spec, get: () => (values.has(spec.key) ? values.get(spec.key)! : spec.default) };
}

/** Wird bei jeder Änderung aufgerufen (z. B. um Spieler sofort zu informieren) */
export function onSettingChange(key: string, fn: (v: SettingValue) => void): void {
  listeners.set(key, [...(listeners.get(key) ?? []), fn]);
}

export const allSettings = (): SettingSpec[] => [...specs.values()];
export const settingSpec = (key: string) => specs.get(key);
export const currentValue = (key: string): SettingValue | undefined => {
  const s = specs.get(key);
  return s ? (values.has(key) ? values.get(key) : s.default) : undefined;
};
export const isOverridden = (key: string) => values.has(key);

/** Rohwert prüfen und in den richtigen Typ wandeln; liefert Fehlertext statt Wert */
export function parseSetting(spec: SettingSpec, raw: unknown): { value: SettingValue } | { error: string } {
  const text = typeof raw === 'string' ? raw.trim() : raw;
  switch (spec.type) {
    case 'bool':
      if (text === true || text === 'true' || text === '1' || text === 1) return { value: true };
      if (text === false || text === 'false' || text === '0' || text === 0) return { value: false };
      return { error: 'Erwartet: an oder aus.' };
    case 'int':
    case 'number': {
      const n = typeof text === 'number' ? text : Number(String(text).replace(',', '.'));
      if (!Number.isFinite(n) || String(text) === '') return { error: 'Keine Zahl.' };
      if (spec.type === 'int' && !Number.isInteger(n)) return { error: 'Nur ganze Zahlen.' };
      if (n < spec.min || n > spec.max) return { error: `Erlaubt: ${spec.min}–${spec.max}.` };
      return { value: n };
    }
    case 'choice': {
      const v = String(text);
      if (!spec.choices.some(([c]) => c === v)) return { error: `Erlaubt: ${spec.choices.map(([c]) => c).join(', ')}.` };
      return { value: v };
    }
  }
}

function emit(key: string): void {
  const v = currentValue(key)!;
  for (const fn of listeners.get(key) ?? []) {
    try {
      fn(v);
    } catch (e) {
      log.error(`Reaktion auf Einstellung ${key} fehlgeschlagen`, e);
    }
  }
}

/** Gespeicherte Werte laden; ungültige oder unbekannte Einträge werden ignoriert (Standard gilt) */
export async function loadSettings(q: Queryable): Promise<number> {
  const rows = await q.query<{ key: string; value: string }>('SELECT `key`, `value` FROM `server_setting`');
  values.clear();
  let n = 0;
  for (const r of rows) {
    const spec = specs.get(String(r.key));
    if (!spec) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(String(r.value));
    } catch {
      raw = r.value;
    }
    const parsed = parseSetting(spec, raw);
    if ('error' in parsed) {
      log.warn(`Einstellung ${spec.key} in der DB ungültig (${parsed.error}) – Standard gilt`);
      continue;
    }
    values.set(spec.key, parsed.value);
    n++;
  }
  for (const key of specs.keys()) emit(key);
  return n;
}

/** Wert setzen (null = zurück auf Standard). Liefert Fehlertext oder den alten und neuen Wert. */
export async function setSetting(
  q: Queryable,
  key: string,
  raw: unknown,
  byAccount: number,
): Promise<{ error: string } | { before: SettingValue; after: SettingValue }> {
  const spec = specs.get(key);
  if (!spec) return { error: 'Unbekannte Einstellung.' };
  const before = currentValue(key)!;
  if (raw === null) {
    await q.execute('DELETE FROM `server_setting` WHERE `key` = ?', [key]);
    values.delete(key);
  } else {
    const parsed = parseSetting(spec, raw);
    if ('error' in parsed) return parsed;
    await q.execute(
      'INSERT INTO `server_setting` (`key`, `value`, `updated_by`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), `updated_by` = VALUES(`updated_by`), `updated_at` = NOW()',
      [key, JSON.stringify(parsed.value), byAccount],
    );
    values.set(key, parsed.value);
  }
  emit(key);
  return { before, after: currentValue(key)! };
}

/** Für Tests */
export function resetSettingValues(): void {
  values.clear();
}
