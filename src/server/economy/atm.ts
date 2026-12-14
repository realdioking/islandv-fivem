import { arg, tryParseAmount } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import type { Queryable } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { pingTooHigh } from '../core/ping';
import { hooks } from '../core/hooks';
import { defineSetting, onSettingChange } from '../core/server-settings';

/**
 * ECO-01 Geldautomaten (Handler/Atm, Load/LoadAtm.cs, RemoteEvent/Atm/AtmEvent.cs, PressEEvent ATM-Zweig).
 * Die Spalte `atm.money` wurde im Bestand nie verändert (addAmount/takeAmount ohne Aufrufer) – sie bleibt unberührt.
 * SEC-01: Beträge müssen positiv und endlich sein (Bestand nahm negative Beträge an).
 */
const log = createLogger('atm');
const ATM_RANGE = 0.5;
const MAX_PING = 120;

export interface Atm extends Vec3 {
  id: number;
  name: string;
}
let atms: Atm[] = [];

/**
 * Betreiberwunsch 13.12.2026 (nächster Geldautomat): der Client zeigt genau einen grünen Dollar-Blip am jeweils
 * nächstgelegenen Automaten. Die Positionen gehen einmal nach dem Laden des Charakters als kompakte Liste
 * [[x, y, z], …] an den Client (Event `atm_blipList`, zusammen mit dem Schalter), bei Änderung des Schalters
 * erneut an alle geladenen Charaktere. Reine Anzeige – die Bedienung prüft der Server weiterhin selbst (atAtm).
 */
const S_NEAREST_BLIP = defineSetting({
  key: 'atm.nearestBlip',
  label: 'Nächsten Geldautomaten auf der Karte zeigen',
  category: 'Wirtschaft',
  hint: 'Ein grüner Dollar-Blip am jeweils nächstgelegenen Geldautomaten (Spieler können ihn zusätzlich im Handy unter Einstellungen → Blips ausblenden)',
  type: 'bool',
  default: true,
});
export const nearestBlipEnabled = (): boolean => S_NEAREST_BLIP.get();

/** Kompakte Positionsliste für den Client (auf 0,1 m gerundet) */
export function atmBlipPayload(): string {
  const r = (v: number) => Math.round(v * 10) / 10;
  return JSON.stringify(atms.map((a) => [r(a.x), r(a.y), r(a.z)]));
}

/** Liste und Schalter an einen Spieler (abgeschaltet: leere Liste – der Client räumt dann auf) */
export function sendAtmBlips(p: IvPlayer): void {
  const on = nearestBlipEnabled();
  p.triggerEvent('atm_blipList', on, on ? atmBlipPayload() : '[]');
}

/** Alle geladenen Charaktere neu versorgen (Schalter geändert oder Automatenliste zur Laufzeit geändert) */
export function broadcastAtmBlips(): void {
  for (const c of characters.values()) if (c.loaded && c.online) sendAtmBlips(c.player);
}
export function setAtms(list: Atm[]): void {
  atms = list;
}
export async function loadAtms(q: Queryable): Promise<void> {
  const rows = await q.query('SELECT `id`, `x`, `y`, `z`, `atmname` FROM `atm`');
  setAtms(rows.map((r) => ({ id: Number(r.id), x: Number(r.x), y: Number(r.y), z: Number(r.z), name: String(r.atmname ?? '') })));
  log.info(`Geldautomaten geladen (${atms.length})`);
}
export const atmPositions = (): readonly Atm[] => atms;

export function nearestAtm(p: IvPlayer): Atm | undefined {
  return atms.find((a) => p.distanceTo(a) <= ATM_RANGE);
}

/** Betrag aus dem Client: nur positiv, endlich, auf Cent gerundet; sonst null */
export function validAmount(v: unknown): number | null {
  const a = tryParseAmount(v);
  return a !== null && a > 0 ? a : null;
}

function atmData(c: Character): string {
  const history = c.atmHistory.map((h) => ({ time: h.time, title: h.title, amount: h.amount }));
  const name = `${c.firstname} ${c.lastname}`;
  return JSON.stringify({ bankID: c.bankId, bankMoney: c.moneyBank, handMoney: c.moneyHand, name, history: history.length === 0 ? null : history });
}

/** PressEEvent: am Automaten (0,5 m) öffnet E das Fenster */
export function openAtm(p: IvPlayer, c: Character): boolean {
  if (!nearestAtm(p)) return false;
  p.triggerEvent('window_show', 'Atm', atmData(c));
  p.triggerEvent('mouse_set', true);
  return true;
}

export function withdraw(c: Character, value: number): void {
  const p = c.player;
  const amount = validAmount(value);
  if (amount !== null) {
    if (c.moneyBank - amount >= 0) {
      notify(p, 'green', 'ATM', `Du hast ${amount}$ abgehoben!`);
      c.bankTransaction('Bargeld vom Konto abgehoben', -amount);
      c.handTransaction('Geld vom Konto abgehoben', amount);
    } else notify(p, 'red', 'ATM', 'So viel Geld hast du nicht auf deinem Konto!');
  }
  p.triggerEvent('chat_enable');
}

export function deposit(c: Character, value: number): void {
  const p = c.player;
  const amount = validAmount(value);
  if (amount !== null) {
    if (c.moneyHand - amount >= 0) {
      notify(p, 'green', 'ATM', `Du hast ${amount}$ eingezahlt!`);
      c.bankTransaction('Bargeld auf das Konto eingezahlt', amount);
      c.handTransaction('Geld auf das Konto eingezahlt', -amount);
    } else notify(p, 'red', 'ATM', 'So viel Bargeld hast du nicht!');
  }
  p.triggerEvent('chat_enable');
}

/** Überweisung an ein Konto eines eingeloggten Charakters (wie im Bestand nur online) */
export function transfer(c: Character, bankId: string, value: number): void {
  const p = c.player;
  const amount = validAmount(value);
  const target = bankId.trim();
  if (amount !== null && target !== '') {
    if (c.moneyBank - amount >= 0) {
      // Gesamtprüfung 13.12.2026: nur fertig geladene, nicht gerade ausloggende Empfänger – im Ausloggfenster (online =
      // false, Speichern läuft) bzw. vor Ende des Ladens ging die Gutschrift im Speicher verloren (Speichern schreibt absolut)
      const to = [...characters.values()].find((o) => o.bankId === target && o.loaded && o.online);
      if (to) {
        c.bankTransaction(`Geld überwiesen auf das Konto ${target}`, -amount);
        to.bankTransaction(`Überweisung von dem Konto ${c.bankId}`, amount);
        notify(p, 'green', 'ATM', `Du hast ${amount}$ überwiesen!`);
        return;
      }
      // Bestand: ohne Meldung ins Leere – jetzt mit Hinweis (BUG-44)
      notify(p, 'red', 'ATM', 'Das Konto wurde nicht gefunden oder der Inhaber ist nicht erreichbar!');
    } else notify(p, 'red', 'ATM', 'So viel Geld hast du nicht auf deinem Konto!');
  }
  p.triggerEvent('chat_enable');
}

/** Eingaben nur am Automaten (Bestand prüfte die Position nicht – SEC-38); ECO2 14.12.2026: exportiert für den Kontoauszug */
export function atAtm(p: IvPlayer): Character | undefined {
  if (pingTooHigh(p, MAX_PING)) return undefined;
  const c = characterOf(p);
  if (!c || c.dead || c.cuffed || c.policeCuffed) return undefined;
  if (!atms.some((a) => p.distanceTo(a) <= 3)) return undefined;
  return c;
}

export function registerAtm(): void {
  // atm_requestData/atm_responseData entfernt 12.12.2026 (tot): kein Client/UI fragte an, Daten kommen per window_show
  onClient('atm_withdraw', [arg.num()] as const, (p, amount) => {
    const c = atAtm(p);
    if (c) withdraw(c, amount);
  }, { cost: 2 });
  onClient('atm_deposit', [arg.num()] as const, (p, amount) => {
    const c = atAtm(p);
    if (c) deposit(c, amount);
  }, { cost: 2 });
  onClient('atm_transfer', [arg.str(32), arg.num()] as const, (p, bankId, amount) => {
    const c = atAtm(p);
    if (c) transfer(c, bankId, amount);
  }, { cost: 2 });
  onPressE('atm', openAtm);
  // Betreiberwunsch 13.12.2026 (nächster Geldautomat): Liste einmal je Charakter, bei Schalteränderung an alle
  hooks.characterLoaded.add('atm-blip', (p) => sendAtmBlips(p));
  onSettingChange(S_NEAREST_BLIP.spec.key, () => broadcastAtmBlips());
}
