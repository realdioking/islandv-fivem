import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { AIMBOT_RULES, GODMODE_RULES, HEADSHOT_RULES } from './combat';
import { ECONOMY_RULES } from './economy';
import { AC_RULES } from './strikes';

/**
 * Phase 1b Teil 2 – Anti-Cheat-Schwellen ingame einstellbar (/acset, Recht `anticheat.acset`, Standard nur Rang 8).
 * Ohne Eintrag in `ac_settings` gelten die Werte aus dem Code. Jeder Wert hat Grenzen, damit ein Tippfehler das
 * Anti-Cheat nicht abschaltet oder jeden Spieler bestraft.
 */
const log = createLogger('anticheat:settings');

interface SettingDef {
  key: string;
  label: string;
  min: number;
  max: number;
  /** ganze Zahl erwartet */
  int: boolean;
  get(): number;
  set(v: number): void;
}

function def<T extends Record<string, unknown>>(obj: T, field: keyof T & string, key: string, label: string, min: number, max: number, int = true): SettingDef {
  const fallback = Number(obj[field]);
  return { key, label, min, max, int, get: () => Number(obj[field]), set: (v) => ((obj as Record<string, unknown>)[field] = Number.isNaN(v) ? fallback : v) };
}

export const AC_SETTINGS: readonly SettingDef[] = [
  def(AC_RULES, 'confirmScore', 'confirm_score', 'Punkte bis zur Bestätigung', 2, 20),
  def(AC_RULES, 'probationConfirmScore', 'probation_confirm_score', 'Punkte bis zur Bestätigung auf Bewährung', 1, 20),
  def(AC_RULES, 'baseCheckpoints', 'base_checkpoints', 'Checkpoints beim 1. Verstoß', 1, 240),
  def(AC_RULES, 'maxCheckpoints', 'max_checkpoints', 'Höchstzahl Checkpoints', 1, 500),
  def(AC_RULES, 'probationDaysPerOffence', 'probation_days', 'Bewährungstage je Verstoß', 0, 90),
  def(AIMBOT_RULES, 'minVictims', 'aimbot_victims', 'Aimbot: verschiedene Fernziele in 2 s', 2, 10),
  def(AIMBOT_RULES, 'minDistance', 'aimbot_distance', 'Aimbot: Mindestentfernung (m)', 10, 300),
  def(GODMODE_RULES, 'misses', 'godmode_misses', 'Godmode: Treffer ohne Verlust in 60 s', 2, 30),
  def(GODMODE_RULES, 'minDamage', 'godmode_min_damage', 'Godmode: Mindestschaden je Prüfung', 5, 500),
  def(HEADSHOT_RULES, 'minHits', 'headshot_min_hits', 'Kopfschuss-Quote: Mindest-Treffer', 10, 500),
  def(HEADSHOT_RULES, 'softRatio', 'headshot_soft', 'Kopfschuss-Quote: leichter Verdacht ab (0–1)', 0.3, 1, false),
  def(HEADSHOT_RULES, 'strongRatio', 'headshot_strong', 'Kopfschuss-Quote: starker Verdacht ab (0–1)', 0.3, 1, false),
  def(ECONOMY_RULES, 'moneyNotice', 'economy_money', 'Geldsprung: Hinweis ab $ in 10 min', 1000, 1_000_000_000),
  def(ECONOMY_RULES, 'itemNotice', 'economy_items', 'Item-Sprung: Hinweis ab Stück in 10 min', 10, 1_000_000),
];

export const settingDef = (key: string) => AC_SETTINGS.find((s) => s.key === key);

/** Prüft und setzt einen Wert; liefert Fehlertext oder null */
export function applySetting(key: string, value: number): string | null {
  const s = settingDef(key);
  if (!s) return 'Unbekannte Einstellung';
  if (!Number.isFinite(value) || value < s.min || value > s.max) return `Erlaubt: ${s.min}–${s.max}`;
  if (s.int && !Number.isInteger(value)) return 'Ganze Zahl erwartet';
  s.set(value);
  return null;
}

export async function loadAcSettings(q: Queryable): Promise<void> {
  const rows = await q.query<{ setting_key: string; value: number }>('SELECT `setting_key`, `value` FROM `ac_settings`');
  for (const r of rows) {
    const error = applySetting(String(r.setting_key), Number(r.value));
    if (error) log.warn(`ac_settings ${r.setting_key} ignoriert: ${error}`);
  }
}

export async function saveSetting(q: Queryable, key: string, value: number): Promise<void> {
  await q.execute('INSERT INTO `ac_settings` (`setting_key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [key, value]);
}
