import { createLogger } from './logger';
import { defineSetting } from './server-settings';

/**
 * Phase 2 – Testserver-Schnellmodus (Betreiberwunsch 12.12.2026).
 *
 * Mit `islandv_testserver true` UND `islandv_quicktest true` laufen lange Timer in Sekunden statt Stunden und
 * Mindestanzahlen (Spieler/Beamte im Dienst) entfallen – so lassen sich Raub, Lager, Labor, Gangwar, Weed, Tod usw.
 * allein testen. Beide Schalter sind nötig, damit der Live-Server nie versehentlich kurze Timer bekommt.
 * Ohne Schnellmodus liefert jede Stelle exakt den bisherigen Wert.
 *
 * Jede betroffene Stelle meldet sich über `tune(...)` mit Namen an; beim Start im Schnellmodus wird die komplette
 * Liste (live → test) ins Log geschrieben. So bleibt sichtbar, was alles verkürzt ist, und nichts wird übersehen.
 */
const log = createLogger('tuning');

let quick: boolean | null = null;
/** Schnellmodus aktiv? (Convars werden beim ersten Aufruf gelesen) */
export function quickTest(): boolean {
  quick ??= GetConvar('islandv_testserver', 'false') === 'true' && GetConvar('islandv_quicktest', 'false') === 'true';
  return quick;
}
/** Für Tests */
export function setQuickTest(value: boolean | null): void {
  quick = value;
}

export interface TunedValue {
  label: string;
  live: number | string;
  test: number;
}
const registry = new Map<string, TunedValue>();

/** Live-Wert oder Testwert; `label` beschreibt die Stelle (Einheit im Namen, z. B. „Gangwar Cooldown (ms)“) */
export function tune(label: string, live: number, test: number): number {
  registry.set(label, { label, live, test });
  return quickTest() ? test : live;
}
/**
 * Für Werte aus DB/Rezepten (z. B. Herstellungsdauer je Rezept): im Schnellmodus fester Testwert, sonst null
 * (= Aufrufer nimmt den bisherigen Wert). Am Modulanfang aufrufen, damit die Stelle in der Startliste erscheint.
 */
export function quickOverride(label: string, liveText: string, test: number): number | null {
  registry.set(label, { label, live: liveText, test });
  return quickTest() ? test : null;
}
/**
 * Phase 4 – wie tune(), aber ingame änderbar (Einstellungs-Panel /settings, ADR-030). Liefert einen Getter, der bei
 * jedem Aufruf den aktuellen Wert liest: Schnellmodus → Testwert, sonst Einstellung × scale (Einstellung in einer
 * lesbaren Einheit, z. B. Minuten; scale rechnet in die Code-Einheit um). Standard = bisheriger Live-Wert.
 */
export function tunedSetting(
  key: string,
  label: string,
  category: string,
  unit: { name: string; scale: number },
  live: number,
  test: number,
  range: { min: number; max: number },
): () => number {
  const def = live / unit.scale;
  if (!Number.isInteger(def)) throw new Error(`${key}: Live-Wert ${live} ist kein ganzzahliges Vielfaches der Einheit`);
  tune(label, live, test);
  const setting = defineSetting({ key, label: `${label.replace(/ \((s|ms)\)$/, '')} (${unit.name})`, category, type: 'int', default: def, ...range });
  return () => (quickTest() ? test : setting.get() * unit.scale);
}
/**
 * 13.12.2026 (Betreiberwunsch „alle Caps/Cooldowns live änderbar“): Zeit-/Mengenwert ohne Schnellmodus als Einstellung.
 * Einstellung in lesbarer Einheit (z. B. Minuten), Getter liefert bei jedem Aufruf den aktuellen Wert × scale in der
 * Code-Einheit. Standard = bisheriger fester Wert (muss ein ganzzahliges Vielfaches der Einheit sein).
 */
export function scaledSetting(
  key: string,
  label: string,
  category: string,
  unit: { name: string; scale: number },
  live: number,
  range: { min: number; max: number },
  hint?: string,
): () => number {
  const def = live / unit.scale;
  if (!Number.isInteger(def)) throw new Error(`${key}: Wert ${live} ist kein ganzzahliges Vielfaches der Einheit`);
  const setting = defineSetting({ key, label: `${label} (${unit.name})`, category, type: 'int', default: def, ...range, ...(hint ? { hint } : {}) });
  return () => setting.get() * unit.scale;
}
export const SECONDS_MS = { name: 'Sekunden', scale: 1000 };
export const DAYS_MS = { name: 'Tage', scale: 86_400_000 };
export const MINUTES_S = { name: 'Minuten', scale: 60 };
export const MINUTES_MS = { name: 'Minuten', scale: 60_000 };
export const HOURS_S = { name: 'Stunden', scale: 3600 };
export const HOURS_MS = { name: 'Stunden', scale: 3_600_000 };

/** Mindestanzahl (Spieler/Beamte): im Schnellmodus 0 */
export function tuneMin(label: string, live: number): number {
  return tune(label, live, 0);
}

export const tunedValues = (): TunedValue[] => [...registry.values()].sort((a, b) => a.label.localeCompare(b.label));

/** Beim Start: im Schnellmodus deutlich warnen und die Liste ausgeben */
export function announceTuning(): void {
  if (!quickTest()) return;
  log.warn('TESTSERVER-SCHNELLMODUS AKTIV (islandv_quicktest): Timer verkürzt, Mindestanzahlen aus. Nie auf dem Live-Server setzen!');
  for (const v of tunedValues()) log.warn(`  ${v.label}: ${v.live} → ${v.test}`);
}
