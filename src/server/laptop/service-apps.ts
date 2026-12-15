import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { isAllowedFractionForEvent } from './akte';
import { EINSATZ_FRACTIONS, inEinsatzService, sendEinsaetze } from './einsatz';
import { appPrefixFor, loadStreifenFor, STREIFEN_APP_LABEL, streifenAppContexts } from './streifen';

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
 */

/** Seitennamen der Apps (Laptop.vue / laptopApps) */
export const SERVICE_APP_PAGES = { streifen: 'STREIFENAPP', einsatz: 'EINSATZAPP', akte: 'AKTEAPP' } as const;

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
  if (streifenAppContexts(c).length > 0) out.push(['Streifen', SERVICE_APP_PAGES.streifen, 'streifen.svg']);
  if (einsatzAppVisible(c)) out.push(['Einsatz', SERVICE_APP_PAGES.einsatz, 'einsatz.svg']);
  if (akteAppPrefix(c)) out.push(['Akten', SERVICE_APP_PAGES.akte, 'akten.png']);
  return out;
}

/* ---------- Streifen ---------- */

/** Ansichten der Streifen-App als JSON für laptop_streifenapp_setContexts */
export function streifenContextsJson(c: Character | undefined, current: number | null): string {
  const list = streifenAppContexts(c);
  return JSON.stringify({
    ownFraction: c?.fractionId ?? 0,
    current: current !== null && list.includes(current) ? current : (list[0] ?? 0),
    contexts: list.map((id) => ({ id, label: label(id) })),
  });
}

/** Lädt die Streifen einer erlaubten Ansicht (gleiche Daten wie der frühere Reiter der Fraktions-App) */
async function sendStreifenContext(p: IvPlayer, c: Character, fractionId: number | null): Promise<void> {
  const list = streifenAppContexts(c);
  const target = fractionId !== null && list.includes(fractionId) ? fractionId : (list[0] ?? null);
  p.triggerEvent('laptop_streifenapp_setContexts', streifenContextsJson(c, target));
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
}

/** laptop_streifenapp_select: andere Ansicht wählen – nur aus streifenAppContexts, sonst bleibt es bei der ersten */
export async function selectStreifenContext(p: IvPlayer, fractionId: number): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  await sendStreifenContext(p, c, fractionId);
}

/* ---------- Einsatz ---------- */

/** laptop_einsatzapp_open: Fraktion der App (für interne Einsätze) und die Einsätze der eigenen Fraktion */
export async function openEinsatzApp(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  const visible = einsatzAppVisible(c);
  p.triggerEvent('laptop_einsatzapp_setContext', JSON.stringify({ fractionId: visible ? c.fractionId : 0, label: visible ? label(c.fractionId) : '' }));
  if (!visible) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
  await sendEinsaetze(p);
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
  onClient('laptop_einsatzapp_open', [] as const, (p) => openEinsatzApp(p));
  onClient('laptop_akteapp_open', [] as const, (p) => openAkteApp(p));
}
