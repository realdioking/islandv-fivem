import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { isAllowedFractionForEvent } from './akte';
import { EINSATZ_FRACTIONS, inEinsatzService, sendEinsaetze, sendEinsaetzeSpecial, specialEinsatzView, SPECIAL_EINSATZ_VIEW } from './einsatz';
import { specialAccess } from './special';
import { registerStreifenOverview, sendStreifenOverview } from './streifen-overview';
import { appPrefixFor, inStreifenService, loadStreifenFor, loadStreifenSpecial, STREIFEN_APP_LABEL, streifenAppContexts } from './streifen';

/**
 * TABLETAPPS 15.12.2026 – eigene Tablet-Apps „Streifen“, „Einsatz“ und „Akten“ (Betreiberwunsch 15.12.2026,
 * docs/specs/TABLETAPPS-streifen-einsatz-akten.md). Bis dahin waren es Reiter in den Fraktions-Apps (LSMC, LSPD, FIB,
 * DRIVING, GOVERMENT, ARMY). Sichtbarkeit und Daten bleiben exakt wie bei den Reitern:
 *
 * - Streifen: wer den Reiter in mindestens einer Fraktions-App sah (streifenAppContexts). Mehrere Ansichten (eigene
 *   Fraktion zuerst, Leitung ab Rang 10 / FIB ab Rang 8 dazu die anderen) sind in der App wählbar – der Server prüft jede
 *   Wahl gegen dieselbe Liste; die Fraktion kommt nie ungeprüft vom Client.
 * - Einsatz: nur die eigene Fraktion 2/3/6/7 im Dienst (die Reiter gab es fremden Fraktionen nie).
 * - Akten: nur die eigene Fraktion 2/3/6/7 im Dienst; der App-Präfix (lspd/fib/GOVERMENT/army) wird hier aus der Fraktion
 *   abgeleitet, und jede Akten-Aktion prüft ihn weiterhin selbst (akte.ts isAllowedFractionForEvent).
 *
 * Die Aktionen selbst laufen unverändert über die bestehenden Server-Events (laptop_streifen_*, laptop_einsatz_*,
 * laptop_<präfix>_* der Akte); neu sind nur das Öffnen der Apps und die Wahl der Streifen-Ansicht.
 *
 * SPECIAL-Verwaltung 15.12.2026 (Betreiberwunsch „Ja die sollen auch die gemeinsame app nutzen“,
 * docs/specs/SPECIAL-verwaltung-einsatz.md): Die Reiter Streifen und Einsatz der App „Special Units“ sind hierher
 * gewandert – als zusätzliche Ansicht „Special Units“, sichtbar genau für wen der Reiter bisher Daten lieferte:
 * Zugriff auf die Special-App (laptop/special.ts specialAccess) UND Unit-Mitglied (gtf) im Dienst
 * (Streifen: loadStreifenSpecial, Einsatz: loadEinsaetzeFor('special')). Inhalte und Aktionsrechte unverändert.
 */

/** Seitennamen der Apps (Laptop.vue / laptopApps) */
export const SERVICE_APP_PAGES = { streifen: 'STREIFENAPP', einsatz: 'EINSATZAPP', akte: 'AKTEAPP' } as const;

/** SPECIAL-Verwaltung 15.12.2026: Kennung der Streifen-Ansicht „Special Units“ (keine Fraktions-ID; Auswahl-Event 0–99) */
export const SPECIAL_STREIFEN_CONTEXT = 99;
export const SPECIAL_VIEW_LABEL = 'Special Units';
/** Ansicht „Special Units“ der Streifen-App – wie bisher der Reiter (Special-App + gtf im Dienst, loadStreifenSpecial) */
export const specialStreifenView = (c: Character | undefined): boolean => !!c && inStreifenService(c) && specialAccess(c); // SUZUGRIFF 15.12.2026: ohne gtf-Bedingung

/** Bezeichnung der eigenen Fraktion (wie die Fraktions-App) */
const label = (fractionId: number): string => STREIFEN_APP_LABEL[fractionId] ?? '';

/** Einsatz-App sichtbar: Dienst in SAPD, FIB, DOJ oder Army (wie der Reiter „Einsatz“ in LSPD/FIB/GOVERMENT/ARMY) */
export const einsatzAppVisible = (c: Character | undefined): boolean => !!c && inEinsatzService(c);

/** Präfix der Akte für den Spieler (lspd, fib, GOVERMENT, army) oder null ohne Akten-App */
export function akteAppPrefix(c: Character | undefined): string | null {
  if (!c || !c.duty || !EINSATZ_FRACTIONS.includes(c.fractionId)) return null;
  const prefix = appPrefixFor(c.fractionId);
  return prefix && isAllowedFractionForEvent(c.fractionId, prefix) ? prefix : null;
}

/** App-Einträge [Name, Seite, Symbol] für die App-Liste (laptop/core.ts laptopApps, nur mit Tablet-Item im Dienst) */
export function serviceAppEntries(c: Character): [string, string, string][] {
  const out: [string, string, string][] = [];
  if (streifenAppContexts(c).length > 0 || specialStreifenView(c)) out.push(['Streifen', SERVICE_APP_PAGES.streifen, 'streifen.svg']);
  if (einsatzAppVisible(c)) out.push(['Einsatz', SERVICE_APP_PAGES.einsatz, 'einsatz.svg']);
  if (akteAppPrefix(c)) out.push(['Akten', SERVICE_APP_PAGES.akte, 'akten.png']);
  return out;
}

/* ---------- Streifen ---------- */

/** Erlaubte Ansichten: Fraktionen (streifenAppContexts) und – SPECIAL-Verwaltung 15.12.2026 – „Special Units“ (99) */
function streifenViews(c: Character | undefined): number[] {
  const list = streifenAppContexts(c);
  return specialStreifenView(c) ? [...list, SPECIAL_STREIFEN_CONTEXT] : list;
}

/** Ansichten der Streifen-App als JSON für laptop_streifenapp_setContexts */
export function streifenContextsJson(c: Character | undefined, current: number | null): string {
  const list = streifenViews(c);
  return JSON.stringify({
    ownFraction: c?.fractionId ?? 0,
    current: current !== null && list.includes(current) ? current : (list[0] ?? 0),
    contexts: list.map((id) => ({ id, label: id === SPECIAL_STREIFEN_CONTEXT ? SPECIAL_VIEW_LABEL : label(id) })),
  });
}

/** Lädt die Streifen einer erlaubten Ansicht (gleiche Daten wie der frühere Reiter der Fraktions-App) */
async function sendStreifenContext(p: IvPlayer, c: Character, fractionId: number | null): Promise<void> {
  const list = streifenViews(c);
  const target = fractionId !== null && list.includes(fractionId) ? fractionId : (list[0] ?? null);
  p.triggerEvent('laptop_streifenapp_setContexts', streifenContextsJson(c, target));
  // SPECIAL-Verwaltung 15.12.2026: Special-Streifen wie bisher der Reiter (laptop_special_setStreifen + Fahrzeuge)
  if (target === SPECIAL_STREIFEN_CONTEXT) return loadStreifenSpecial(p);
  if (target === null) {
    // ohne Ansicht (z. B. Dienst beendet): leere Listen wie beim Laden außer Dienst
    p.triggerEvent('laptop_streifen_setData', 'streifen', '[]');
    p.triggerEvent('laptop_streifen_setData', 'vehicles', '[]');
    return;
  }
  await loadStreifenFor(p, appPrefixFor(target));
}

/** laptop_streifenapp_open: Ansichten senden und die erste (eigene Fraktion) laden */
export async function openStreifenApp(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  await sendStreifenContext(p, c, null);
  sendStreifenOverview(p, c); // STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ gleich mit Daten
}

/** laptop_streifenapp_select: andere Ansicht wählen – nur aus streifenAppContexts, sonst bleibt es bei der ersten */
export async function selectStreifenContext(p: IvPlayer, fractionId: number): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  await sendStreifenContext(p, c, fractionId);
}

/* ---------- Einsatz ---------- */

/** SPECIAL-Verwaltung/Einsatz 15.12.2026: Auswahl der Fraktionen mit Zugriff im Plus-Fenster (Reihenfolge = Anzeige) */
export const EINSATZ_ACCESS_OPTIONS: readonly { id: number; label: string }[] = EINSATZ_FRACTIONS.map((id) => ({ id, label: label(id) }));

/**
 * Kontext der Einsatz-App: Fraktion (für interne Einsätze), Ansichten (eigene Fraktion, ggf. „Special Units“), gewählte
 * Ansicht und die Fraktionen für die Zugriffsauswahl.
 */
export function einsatzContextJson(c: Character | undefined, view: string): string {
  const visible = einsatzAppVisible(c);
  const special = visible && specialEinsatzView(c);
  return JSON.stringify({
    fractionId: visible ? c!.fractionId : 0,
    label: visible ? label(c!.fractionId) : '',
    view: special && view === SPECIAL_EINSATZ_VIEW ? SPECIAL_EINSATZ_VIEW : '',
    views: visible ? [{ id: '', label: label(c!.fractionId) }, ...(special ? [{ id: SPECIAL_EINSATZ_VIEW, label: SPECIAL_VIEW_LABEL }] : [])] : [],
    accessOptions: visible ? EINSATZ_ACCESS_OPTIONS : [],
  });
}

/** Ansicht laden: '' = Einsätze mit Zugriff der eigenen Fraktion, 'special' = gemeinsame Liste (nur mit Berechtigung) */
async function sendEinsatzView(p: IvPlayer, c: Character, view: string): Promise<void> {
  const visible = einsatzAppVisible(c);
  const special = visible && view === SPECIAL_EINSATZ_VIEW && specialEinsatzView(c);
  p.triggerEvent('laptop_einsatzapp_setContext', einsatzContextJson(c, special ? SPECIAL_EINSATZ_VIEW : ''));
  if (!visible) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
  if (special) return sendEinsaetzeSpecial(p);
  await sendEinsaetze(p);
}

/** laptop_einsatzapp_open: Kontext und die Einsätze der eigenen Fraktion */
export async function openEinsatzApp(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  await sendEinsatzView(p, c, '');
}

/** laptop_einsatzapp_select: Ansicht wählen ('' oder 'special'); ohne Berechtigung bleibt es bei der eigenen */
export async function selectEinsatzView(p: IvPlayer, view: string): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  await sendEinsatzView(p, c, view);
}

/* ---------- Akten ---------- */

/** laptop_akteapp_open: Präfix der Akte (Antworten kommen über laptop_<präfix>_set…) */
export function openAkteApp(p: IvPlayer): void {
  const c = characterOf(p);
  if (!c) return;
  const prefix = akteAppPrefix(c);
  p.triggerEvent('laptop_akteapp_setContext', JSON.stringify({ prefix: prefix ?? '', fractionId: prefix ? c.fractionId : 0, label: prefix ? label(c.fractionId) : '' }));
}

export function registerServiceApps(): void {
  onClient('laptop_streifenapp_open', [] as const, (p) => openStreifenApp(p));
  onClient('laptop_streifenapp_select', [arg.int(0, 99)] as const, (p, f) => selectStreifenContext(p, f));
  registerStreifenOverview(); // STREIFENOVERVIEW 16.12.2026: laptop_streifenapp_overview (laptop/streifen-overview.ts)
  onClient('laptop_einsatzapp_open', [] as const, (p) => openEinsatzApp(p));
  onClient('laptop_einsatzapp_select', [arg.str(16)] as const, (p, view) => selectEinsatzView(p, view)); // SPECIAL-Verwaltung 15.12.2026
  onClient('laptop_akteapp_open', [] as const, (p) => openAkteApp(p));
}
