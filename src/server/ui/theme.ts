import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { arg } from '../../shared/validation';

/**
 * Phase 4 – Umschalter Neu/Alt (Betreiberentscheidung „UI Neu/Alt pro Spieler wählbar, Server-Standard“, ADR-029).
 * - Server-Standard: Einstellung `ui.defaultTheme` (Panel /settings), Start „alt“ – nichts ändert sich, bis der
 *   Betreiber umschaltet.
 * - Spieler: Handy → Einstellungen → Design (Standard / Neu / Alt) oder /design [neu|alt|standard], je Account
 *   gespeichert (`account_setting`).
 * - Client: Event ui_setTheme → Klasse `theme-new` am <body>; die neuen Styles greifen nur dann (ui/src/style/theme).
 */
export type Theme = 'old' | 'new';
export type ThemePreference = Theme | 'default';
const KEY = 'ui.theme';

export const UI_DEFAULT_THEME = defineSetting({
  key: 'ui.defaultTheme',
  label: 'Oberfläche: Server-Standard',
  category: 'Oberfläche',
  hint: 'Gilt für alle, die im Handy „Standard“ gewählt haben',
  type: 'choice',
  default: 'old',
  choices: [
    ['old', 'Alt (bisherige Oberfläche)'],
    ['new', 'Neu'],
  ],
});

/** gespeicherte Wahl je Account (nur Online-Accounts im Speicher) */
const prefs = new Map<number, ThemePreference>();

export const preferenceOf = (accountId: number | null): ThemePreference => (accountId ? prefs.get(accountId) ?? 'default' : 'default');
export function themeFor(accountId: number | null): Theme {
  const pref = preferenceOf(accountId);
  return pref === 'default' ? (UI_DEFAULT_THEME.get() as Theme) : pref;
}

function send(p: IvPlayer): void {
  p.triggerEvent('ui_setTheme', themeFor(p.accountId), preferenceOf(p.accountId));
}

export async function loadPreference(accountId: number): Promise<ThemePreference> {
  const rows = await db().query<{ value: string }>('SELECT `value` FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [accountId, KEY]);
  const v = rows[0]?.value;
  const pref: ThemePreference = v === 'new' || v === 'old' ? v : 'default';
  prefs.set(accountId, pref);
  return pref;
}

export async function setPreference(p: IvPlayer, pref: ThemePreference): Promise<void> {
  if (!p.accountId) return;
  if (pref === 'default') await db().execute('DELETE FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [p.accountId, KEY]);
  else
    await db().execute(
      'INSERT INTO `account_setting` (`account_id`, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
      [p.accountId, KEY, pref],
    );
  prefs.set(p.accountId, pref);
  send(p);
}

const PREF_WORDS: Record<string, ThemePreference> = { neu: 'new', new: 'new', alt: 'old', old: 'old', standard: 'default', default: 'default' };
const PREF_TEXT: Record<ThemePreference, string> = { new: 'Neu', old: 'Alt', default: 'Standard (Server)' };

export function registerUiTheme(): void {
  hooks.loginScreen.add('uiTheme', (p) => send(p));
  hooks.characterLoaded.add('uiTheme', (p) => {
    if (!p.accountId) return;
    void loadPreference(p.accountId).then(() => send(p));
  });
  hooks.playerLeaving.add('uiTheme', (p) => {
    if (p.accountId) prefs.delete(p.accountId);
  });
  // Server-Standard geändert → alle mit „Standard“ sofort umstellen
  onSettingChange(UI_DEFAULT_THEME.spec.key, () => {
    for (const p of players.all()) if (preferenceOf(p.accountId) === 'default') send(p);
  });

  onClient('ui_requestTheme', [], (p) => send(p));
  onClient('ui_setThemePreference', [arg.str(8, 1)] as const, async (p, value) => {
    const pref = PREF_WORDS[value];
    if (pref) await setPreference(p, pref);
  });
  command('/design', async ({ p, words }) => {
    const pref = PREF_WORDS[(words[1] ?? '').toLowerCase()];
    if (!pref) return notify(p, 'white', 'Design', `Aktuell: ${PREF_TEXT[preferenceOf(p.accountId)]}. Benutzung: /design [neu|alt|standard]`);
    await setPreference(p, pref);
    notify(p, 'green', 'Design', `Oberfläche: ${PREF_TEXT[pref]}${pref === 'default' ? ` (${themeFor(p.accountId) === 'new' ? 'Neu' : 'Alt'})` : ''}.`);
  });
}

/** Für Tests */
export function resetThemePrefs(): void {
  prefs.clear();
}
