import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { allSettings, currentValue, isOverridden, setSetting, type SettingSpec, type SettingValue } from '../core/server-settings';
import { arg } from '../../shared/validation';
import { actorOfPlayer, canActor, logActor, type AdminActor } from './actor';
import { buildToolCommand, toolsByCategory } from './settings-tools';
import { handleChat } from '../chat/chat';
import { characterOf } from '../character/character';
import { rankEditorFractions, rankTable, saveRankNames } from '../fraction/rank-names';
import { OTHER_AREA, SETTINGS_AREAS, areaOf, compareGroups, groupLabels } from './settings-layout';

/**
 * Phase 4 – Einstellungs-Panel (ROADMAP „Ingame-Admin-Panel für häufige Einstellungen“, ADR-030).
 * /settings öffnet alle im Register angemeldeten Einstellungen (core/server-settings.ts) nach Kategorie. Werte wirken
 * sofort, ohne Neustart; Prüfung (Typ, Grenzen, Auswahl) macht der Server, jede Änderung steht mit Vorher/Nachher im
 * Admin-Log. Standard: nur Projektleitung (Rang 8) – im Rechte-Panel an andere Ränge vergebbar.
 */
export const SETTINGS_WINDOW = 'SettingsPanel';
const R = defineRights('Einstellungen', {
  settings: { label: '/settings – Server-Einstellungen ohne Neustart ändern', minRank: 8 },
});

const text = (v: SettingValue | undefined) => (typeof v === 'boolean' ? (v ? 'an' : 'aus') : String(v));

interface PanelEntry {
  key: string;
  label: string;
  hint: string;
  type: SettingSpec['type'];
  value: SettingValue;
  default: SettingValue;
  overridden: boolean;
  min?: number;
  max?: number;
  choices?: readonly (readonly [string, string])[];
  /** SETTINGS2: Gruppe in der Kategorie und Bezeichnung ohne Gruppen-Präfix (settings-layout.ts) */
  group?: string;
  short?: string;
}

export function panelData(): string {
  const cats = new Map<string, PanelEntry[]>();
  for (const s of allSettings()) {
    const e: PanelEntry = { key: s.key, label: s.label, hint: s.hint ?? '', type: s.type, value: currentValue(s.key)!, default: s.default, overridden: isOverridden(s.key) };
    if (s.type === 'int' || s.type === 'number') Object.assign(e, { min: s.min, max: s.max });
    if (s.type === 'choice') e.choices = s.choices;
    cats.set(s.category, [...(cats.get(s.category) ?? []), e]);
  }
  // SETTOOLS 15.12.2026: Verwaltungs-Werkzeuge je Kategorie (Kategorie auch ohne Einstellungen)
  const tools = toolsByCategory();
  for (const name of tools.keys()) if (!cats.has(name)) cats.set(name, []);
  // SETTINGS2 16.12.2026: Kategorien nach Hauptbereich (Reihenfolge SETTINGS_AREAS, dann „Sonstiges“), darin alphabetisch;
  // Einstellungen nach Gruppe (Präfix der Bezeichnung), darin alphabetisch
  const areaOrder = [...SETTINGS_AREAS, OTHER_AREA];
  const areaIndex = (name: string) => areaOrder.indexOf(areaOf(name));
  const categories = [...cats]
    .sort(([a], [b]) => areaIndex(a) - areaIndex(b) || a.localeCompare(b, 'de'))
    .map(([name, settings]) => {
      const grouped = groupLabels(settings.map((e) => e.label));
      settings.forEach((e, i) => Object.assign(e, grouped[i]));
      settings.sort((a, b) => compareGroups(a.group!, b.group!) || a.short!.localeCompare(b.short!, 'de'));
      return { name, area: areaOf(name).name, settings, tools: tools.get(name) ?? [] };
    });
  const areas = areaOrder.filter((a) => categories.some((c) => c.area === a.name)).map((a) => ({ name: a.name, icon: a.icon }));
  // RANKNAMES 15.12.2026: Bereich „Rangbezeichnungen“ (Fraktion wählen → Ränge laden → bearbeiten → speichern)
  return JSON.stringify({ areas, categories, rankEditor: { fractions: rankEditorFractions() } });
}

/** Wert setzen (raw null = Standard). Liefert Fehlertext oder null. */
export async function changeSetting(p: IvPlayer, key: string, raw: string | null): Promise<string | null> {
  return changeSettingAs(actorOfPlayer(p), key, raw);
}

/** ACP 17.12.2026: gleiche Prüfung und Protokollierung für Spieler (/settings) und Web-ACP */
export async function changeSettingAs(a: AdminActor, key: string, raw: string | null): Promise<string | null> {
  if (!canActor(a, R.settings)) return 'Dazu fehlt dir das Recht.';
  const res = await setSetting(db(), key, raw, a.accountId);
  if ('error' in res) return res.error;
  if (res.before === res.after) return null;
  logActor(a, 'Einstellungen', `${a.name}${a.player ? '' : ' (ACP)'} hat „${key}“ von ${text(res.before)} auf ${text(res.after)} gesetzt${raw === null ? ' (Standard)' : ''}.`, true, {
    before: res.before,
    after: res.after,
  });
  return null;
}

/** RANKNAMES: speichern für Spieler und Web-ACP (gleiches Recht, gleiches Admin-Log) */
export async function saveRankNamesAs(a: AdminActor, fractionId: number, names: Record<string, unknown>): Promise<{ ok: boolean; changed: number; text: string }> {
  if (!canActor(a, R.settings)) return { ok: false, changed: 0, text: 'Dazu fehlt dir das Recht.' };
  const snapshot = () => Object.fromEntries(rankTable(fractionId).map((r) => [r.rank, r.name]));
  const before = snapshot();
  const res = await saveRankNames(fractionId, names, a.accountId);
  if (typeof res === 'string') return { ok: false, changed: 0, text: res };
  if (res === 0) return { ok: true, changed: 0, text: 'Keine Änderung.' };
  logActor(a, 'Einstellungen', `${a.name}${a.player ? '' : ' (ACP)'} hat ${res} Rangbezeichnung(en) der Fraktion ${fractionId} geändert.`, true, { before, after: snapshot() });
  return { ok: true, changed: res, text: `${res} Bezeichnung(en) gespeichert – gilt ab sofort.` };
}

/** ACP: Recht für /settings (für die Brücke) */
export const SETTINGS_RIGHT = R.settings;

export function registerSettingsPanel(): void {
  command('/settings', ({ p }) => {
    if (!can(p, R.settings)) return notify(p, 'red', 'Fehler', 'Dazu fehlt dir das Recht.');
    p.triggerEvent('window_show', SETTINGS_WINDOW, panelData());
  });
  const answer = (p: IvPlayer, error: string | null) => {
    if (error) notify(p, 'red', 'Einstellungen', error);
    else notify(p, 'green', 'Einstellungen', 'Gespeichert – gilt ab sofort.');
    if (can(p, R.settings)) p.triggerEvent('settings_setData', panelData());
  };
  onClient('settings_set', [arg.str(64, 1), arg.str(64)] as const, async (p, key, value) => answer(p, await changeSetting(p, key, value)));
  // SETTOOLS 15.12.2026: Werkzeug-Aktion → bestehender Admin-Befehl über handleChat (gleiche Rechte/Logs wie getippt)
  onClient('settings_tool', [arg.str(64, 1), arg.str(64, 1), arg.str(512)] as const, async (p, key, actionId, valuesJson) => {
    if (!can(p, R.settings)) return notify(p, 'red', 'Einstellungen', 'Dazu fehlt dir das Recht.');
    const c = characterOf(p);
    if (!c) return;
    let values: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(valuesJson || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) values = parsed as Record<string, unknown>;
    } catch {
      return notify(p, 'red', 'Einstellungen', 'Ungültige Eingabe.');
    }
    const res = buildToolCommand(key, actionId, values);
    if ('error' in res) return notify(p, 'red', 'Einstellungen', res.error);
    await handleChat({ p, c, message: res.command });
    p.triggerEvent('settings_setData', panelData());
  }, { cost: 2 });
  onClient('settings_reset', [arg.str(64, 1)] as const, async (p, key) => answer(p, await changeSetting(p, key, null)));
  // RANKNAMES 15.12.2026: Rangbezeichnungen je Fraktion
  const sendRanks = (p: IvPlayer, fractionId: number) => p.triggerEvent('settings_setRanks', JSON.stringify({ fractionId, ranks: rankTable(fractionId) }));
  onClient('settings_ranks_load', [arg.int(1, 10_000)] as const, (p, fractionId) => {
    if (!can(p, R.settings)) return notify(p, 'red', 'Einstellungen', 'Dazu fehlt dir das Recht.');
    sendRanks(p, fractionId);
  });
  onClient('settings_ranks_save', [arg.int(1, 10_000), arg.str(2048)] as const, async (p, fractionId, json) => {
    if (!can(p, R.settings)) return notify(p, 'red', 'Einstellungen', 'Dazu fehlt dir das Recht.');
    let names: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(json || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('kein Objekt');
      names = parsed as Record<string, unknown>;
    } catch {
      return notify(p, 'red', 'Rangbezeichnungen', 'Ungültige Eingabe.');
    }
    const res = await saveRankNamesAs(actorOfPlayer(p), fractionId, names);
    notify(p, res.ok ? (res.changed ? 'green' : 'grey') : 'red', 'Rangbezeichnungen', res.text);
    sendRanks(p, fractionId);
  }, { cost: 2 });
}
