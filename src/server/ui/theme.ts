import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { defineSetting, onSettingChange, type ServerSetting } from '../core/server-settings';
import { arg } from '../../shared/validation';

/**
 * Phase 4 – Design Neu/Alt (ADR-029).
 * - Server-Design: Einstellung `ui.defaultTheme` (Panel /settings), Standard „alt“.
 * - UI-ALT 15.12.2026 (Betreiberentscheidung „beim alten UI bleiben, in /settings umschaltbar, aus dem Handy raus“):
 *   Das Design gilt serverweit. Die Spielerwahl (Handy → Einstellungen → Design, /design) ist nur noch aktiv, wenn
 *   `ui.playerChoice` in /settings eingeschaltet ist (Standard: aus). Ist sie aus, bekommt jeder Spieler das Server-
 *   Design, der Eintrag im Handy ist ausgeblendet und /design zeigt nur das Server-Design an.
 *   Gespeicherte Spielerwahlen (`account_setting` `ui.theme`) bleiben unangetastet in der DB und werden weiter geladen
 *   (nur Speicher, keine Schreibzugriffe), damit sie beim Wiedereinschalten von `ui.playerChoice` sofort wieder gelten –
 *   Löschen wäre eine nicht rückgängig zu machende Datenänderung ohne Nutzen.
 * - UIAREA 16.12.2026 (Betreiberwunsch): Smartphone, Tablet, Funkgerät, HUD sowie (UIAREA2) Benachrichtigungen und
 *   Ankündigungen sowie (ICONALT 19.12.2026) die Item-Icons lassen sich in /settings einzeln auf Alt
 *   oder Neu stellen (`ui.theme.phone|tablet|radio|hud|notify|announce`). „Wie Gesamtdesign“ (Standard) folgt dem wirksamen Design des
 *   Spielers (Server-Design oder seine Wahl); Alt/Neu gilt fest für alle. Der Client setzt je Bereich die Klasse
 *   `theme-new-<bereich>` am <body>; die Styles dieser Bereiche hängen nur an dieser Klasse (scripts/gen-ui-theme.mjs).
 * - Client: Event ui_setTheme(theme, preference, choice, areas) → Klasse `theme-new` am <body> (ui/src/main.js uiTheme);
 *   `choice` blendet die Design-Wahl im Handy ein/aus. Jede Änderung in /settings wird sofort an alle gesendet.
 */
export type Theme = 'old' | 'new';
export type ThemePreference = Theme | 'default';
const KEY = 'ui.theme';

export const UI_DEFAULT_THEME = defineSetting({
  key: 'ui.defaultTheme',
  label: 'Oberfläche: Design (serverweit)',
  category: 'Oberfläche',
  hint: 'Gilt für alle Spieler (sofort). Nur wenn „Spieler dürfen Design wählen“ an ist, können Spieler im Handy abweichen.',
  type: 'choice',
  default: 'old',
  choices: [
    ['old', 'Alt (bisherige Oberfläche)'],
    ['new', 'Neu'],
  ],
});

/** UI-ALT 15.12.2026: Spielerwahl im Handy / per /design erlauben (Standard aus = Server-Design für alle) */
export const UI_PLAYER_CHOICE = defineSetting({
  key: 'ui.playerChoice',
  label: 'Oberfläche: Spieler dürfen Design wählen',
  category: 'Oberfläche',
  hint: 'Aus: alle sehen das Server-Design, keine Auswahl im Handy. An: Handy → Einstellungen → Design und /design wirken wieder; gespeicherte Spielerwahlen gelten dann sofort.',
  type: 'bool',
  default: false,
});

/** UIAREA: Bereiche mit eigener Design-Einstellung (Reihenfolge = Anzeige in /settings) */
export const THEME_AREAS = ['phone', 'tablet', 'radio', 'hud', 'notify', 'announce', 'items'] as const;
export type ThemeArea = (typeof THEME_AREAS)[number];
const AREA_LABEL: Record<ThemeArea, string> = {
  phone: 'Smartphone',
  tablet: 'Tablet',
  radio: 'Funkgerät',
  hud: 'HUD',
  notify: 'Benachrichtigungen',
  announce: 'Ankündigungen',
  items: 'Item-Icons',
};
/** UIAREA2: Objekt im Hinweistext („stellt nur … fest ein“) */
const AREA_OBJECT: Record<ThemeArea, string> = {
  phone: 'das Smartphone',
  tablet: 'das Tablet',
  radio: 'das Funkgerät',
  hud: 'das HUD oben rechts',
  notify: 'die Benachrichtigungen (Meldungen rechts)',
  announce: 'die Ankündigungen (Announce oben)',
  // ICONALT 19.12.2026: Alt = Original-Icons bzw. Icons im alten Stil, Neu = eigenes flaches SVG-Set
  items: 'die Item-Icons in Inventar, Läden und Übersichten (Alt: Original-/plastische Bilder, Neu: flache Symbole mit kräftigem Umriss)',
};
export const UI_AREA_THEME = Object.fromEntries(
  THEME_AREAS.map((a) => [
    a,
    defineSetting({
      key: `ui.theme.${a}`,
      label: `Oberfläche: Design ${AREA_LABEL[a]}`,
      category: 'Oberfläche',
      hint: `Gilt für alle Spieler (sofort). „Wie Gesamtdesign“ folgt dem Design oben bzw. der Spielerwahl; Alt/Neu stellt nur ${AREA_OBJECT[a]} fest ein.`,
      type: 'choice',
      default: 'default',
      choices: [
        ['default', 'Wie Gesamtdesign'],
        ['old', 'Alt'],
        ['new', 'Neu'],
      ],
    }),
  ]),
) as Record<ThemeArea, ServerSetting<string>>;

/** gespeicherte Wahl je Account (nur Online-Accounts im Speicher) */
const prefs = new Map<number, ThemePreference>();

export const playerChoiceAllowed = (): boolean => UI_PLAYER_CHOICE.get();
/** gespeicherte Wahl (unabhängig davon, ob sie gerade ausgewertet wird) */
export const storedPreferenceOf = (accountId: number | null): ThemePreference => (accountId ? prefs.get(accountId) ?? 'default' : 'default');
/** wirksame Wahl: ohne Freigabe immer „Standard“ (Server-Design) */
export const preferenceOf = (accountId: number | null): ThemePreference => (playerChoiceAllowed() ? storedPreferenceOf(accountId) : 'default');
export function themeFor(accountId: number | null): Theme {
  const pref = preferenceOf(accountId);
  return pref === 'default' ? (UI_DEFAULT_THEME.get() as Theme) : pref;
}

/** UIAREA: wirksames Design je Bereich (Einstellung Alt/Neu oder – bei „Wie Gesamtdesign“ – das Design des Spielers) */
export function areaThemesFor(accountId: number | null): Record<ThemeArea, Theme> {
  const base = themeFor(accountId);
  const out = {} as Record<ThemeArea, Theme>;
  for (const a of THEME_AREAS) {
    const v = UI_AREA_THEME[a].get();
    out[a] = v === 'old' || v === 'new' ? v : base;
  }
  return out;
}

function send(p: IvPlayer): void {
  p.triggerEvent('ui_setTheme', themeFor(p.accountId), preferenceOf(p.accountId), playerChoiceAllowed(), areaThemesFor(p.accountId));
}

export async function loadPreference(accountId: number): Promise<ThemePreference> {
  const rows = await db().query<{ value: string }>('SELECT `value` FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [accountId, KEY]);
  const v = rows[0]?.value;
  const pref: ThemePreference = v === 'new' || v === 'old' ? v : 'default';
  prefs.set(accountId, pref);
  return pref;
}

/** Speichert die Spielerwahl; false (ohne Schreibzugriff), wenn die Wahl in /settings gesperrt ist */
export async function setPreference(p: IvPlayer, pref: ThemePreference): Promise<boolean> {
  if (!p.accountId) return false;
  if (!playerChoiceAllowed()) {
    send(p); // Anzeige im Handy auf den Serverstand zurücksetzen
    return false;
  }
  if (pref === 'default') await db().execute('DELETE FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [p.accountId, KEY]);
  else
    await db().execute(
      'INSERT INTO `account_setting` (`account_id`, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
      [p.accountId, KEY, pref],
    );
  prefs.set(p.accountId, pref);
  send(p);
  return true;
}

const PREF_WORDS: Record<string, ThemePreference> = { neu: 'new', new: 'new', alt: 'old', old: 'old', standard: 'default', default: 'default' };
const PREF_TEXT: Record<ThemePreference, string> = { new: 'Neu', old: 'Alt', default: 'Standard (Server)' };
const THEME_TEXT = (t: Theme) => (t === 'new' ? 'Neu' : 'Alt');

export function registerUiTheme(): void {
  hooks.loginScreen.add('uiTheme', (p) => send(p));
  hooks.characterLoaded.add('uiTheme', (p) => {
    if (!p.accountId) return;
    void loadPreference(p.accountId).then(() => send(p));
  });
  hooks.playerLeaving.add('uiTheme', (p) => {
    if (p.accountId) prefs.delete(p.accountId);
  });
  // Server-Design oder Spielerwahl-Freigabe geändert → alle verbundenen Clients sofort umstellen
  // (send ist idempotent; wer eine eigene, weiter gültige Wahl hat, bekommt denselben Stand erneut)
  const sendAll = () => {
    for (const p of players.all()) send(p);
  };
  onSettingChange(UI_DEFAULT_THEME.spec.key, sendAll);
  onSettingChange(UI_PLAYER_CHOICE.spec.key, sendAll);
  for (const a of THEME_AREAS) onSettingChange(UI_AREA_THEME[a].spec.key, sendAll);

  onClient('ui_requestTheme', [], (p) => send(p));
  onClient('ui_setThemePreference', [arg.str(8, 1)] as const, async (p, value) => {
    const pref = PREF_WORDS[value];
    if (!pref) return;
    if (!(await setPreference(p, pref))) notify(p, 'white', 'Design', `Das Design legt der Server fest (${THEME_TEXT(themeFor(p.accountId))}).`);
  });
  command('/design', async ({ p, words }) => {
    if (!playerChoiceAllowed())
      return notify(p, 'white', 'Design', `Das Design legt der Server fest: ${THEME_TEXT(themeFor(p.accountId))}.`);
    const pref = PREF_WORDS[(words[1] ?? '').toLowerCase()];
    if (!pref) return notify(p, 'white', 'Design', `Aktuell: ${PREF_TEXT[preferenceOf(p.accountId)]}. Benutzung: /design [neu|alt|standard]`);
    await setPreference(p, pref);
    notify(p, 'green', 'Design', `Oberfläche: ${PREF_TEXT[pref]}${pref === 'default' ? ` (${THEME_TEXT(themeFor(p.accountId))})` : ''}.`);
  });
}

/** Für Tests */
export function resetThemePrefs(): void {
  prefs.clear();
}
