import { arg, tryParseAmount } from '../../shared/validation';
import { findCharacterByAccountName } from '../character/lookup';
import { roundMoney } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { characterOf, characters, type Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { expectCallback, onClient } from '../core/events';
import { logItemsGiven } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { receivePlacement } from '../inventory';
import { transferAmmoEvidence } from '../inventory/ammo-evidence';
import { itemDef } from '../inventory/catalog';
import { BACKPACKS, WEIGHT_BAGS, type CharacterInventory } from '../inventory/character-inventory';
import { ITEM_RADIO, itemLeftPocket, radioOffIfLast } from '../inventory/item-effects';
import { clearReservation, setReservation } from '../inventory/reservations';
import { bagLeaveBlocked } from '../inventory/slots';
import { refreshInventory } from '../inventory/view';
import { officerItemBlocked } from '../weapons/officer-items';
import { ITEM_AMMO_EVIDENCE } from '../inventory/view';

/**
 * ECO2 (14.12.2026, docs/specs/ECO2-wirtschaft-komfort.md): sicherer Tausch Zug um Zug.
 *
 * Ablauf: /tausch <ID | Vorname Nachname> oder X-Menü „Tauschen“ → Anfrage (Ja/Nein-Dialog beim Gegenüber, 30 s) →
 * Tauschfenster bei beiden (Vue „Trade“). Jede Seite legt Items aus der eigenen Tasche und Bargeld hinein; jede Änderung
 * setzt „Bereit“ und „Bestätigt“ beider Seiten zurück. Sind beide bereit, bestätigen beide; mit der zweiten Bestätigung
 * prüft der Server alles erneut und bucht synchron (ohne await zwischen Prüfung und Buchung) – entweder alles oder nichts.
 *
 * Prüfungen (Bestand-Regeln von inventory_giveItem, gemeinsam genutzt): Nähe ≤ 3 m und gleiche Dimension, beide
 * geladen/online, nicht tot, nicht gefesselt, nicht im Fahrzeug, kein itemUse (Dupe-Sperre), Standard-Ped, nicht im
 * Admin-/Checkpoint-Knast; Besitz in der Tasche; Taschenregeln (bagLeaveBlocked); Platz beim Empfänger nach den
 * Regeln von receivePlacement (inventory/index.ts) – durchgespielt auf Kopien beider Inventare (simulate()), d. h.
 * mit den Abgängen der eigenen Seite und in der Reihenfolge Taschen/Rucksäcke zuerst; Bargeld vorhanden.
 * Nicht tauschbar: 212 (nicht verschiebbar), 227 nur für das FIB (wie inventory_moveItem).
 *
 * Reservierung: angebotene Stück sind bis zum Ende gesperrt (inventory/reservations.ts – Benutzen, Ablegen, Geben,
 * Verschieben). Andere Wege, die Items entnehmen (z. B. Hehler, Tod), fängt die erneute Prüfung beim Abschluss ab.
 * Abbruch: Disconnect (playerLeaving), Tod (characterDied), Entfernung > 5 m oder andere Dimension (Prüfung alle 1 s,
 * nur solange Täusche laufen), Zeitlimit 5 min, „Abbrechen“/Fenster schließen. Ratenlimit: Anfragen höchstens alle
 * 10 s je Spieler, Events über core/events. Protokoll: log_itemsgiven je Item, log_money (Bargeld) und Serverlog.
 */
const log = createLogger('trade');

export const TRADE_RANGE = 3;
/** Abbruch, wenn sich die Partner weiter entfernen (etwas Spielraum gegenüber TRADE_RANGE) */
export const TRADE_ABORT_RANGE = 5;
export const TRADE_TIMEOUT_MS = 5 * 60_000;
export const REQUEST_TIMEOUT_MS = 30_000;
export const REQUEST_COOLDOWN_MS = 10_000;
export const MAX_TRADE_ITEMS = 12;
export const MAX_TRADE_CASH = 10_000_000;
const ITEM_NOT_MOVABLE = 212;
const ITEM_POLICE_ONLY = 227;
const TITLE = 'Tausch';

export interface TradeSide {
  c: Character;
  items: Map<number, number>;
  cash: number;
  ready: boolean;
  confirmed: boolean;
}
export interface Trade {
  id: number;
  a: TradeSide;
  b: TradeSide;
  startedAt: number;
  state: 'open' | 'done' | 'closed';
}
interface TradeRequest {
  fromCharacterId: number;
  fromAccountId: number;
  expires: number;
}

let nextTradeId = 1;
/** Charakter-ID → laufender Tausch */
const byCharacter = new Map<number, Trade>();
/** Ziel-Charakter-ID → offene Anfrage */
const requests = new Map<number, TradeRequest>();
const lastRequest = new Map<number, number>();

export const tradeOf = (characterId: number): Trade | undefined => byCharacter.get(characterId);
const sideOf = (t: Trade, c: Character): TradeSide => (t.a.c === c ? t.a : t.b);
const otherOf = (t: Trade, c: Character): TradeSide => (t.a.c === c ? t.b : t.a);
const itemName = (id: number) => itemDef(id)?.name ?? `Item ${id}`;
const fmtMoney = (v: number) => `${v.toLocaleString('de-DE')} $`;

/* ---------- Prüfungen ---------- */

/** Grund, warum c gerade nicht tauschen kann (oder null) – Regeln wie inventory_giveItem */
export function tradeBlocked(c: Character): string | null {
  if (!c.loaded || !c.online || characters.get(c.accountId) !== c) return 'ist nicht erreichbar';
  if (c.dead) return 'ist bewusstlos';
  if (c.cuffed || c.policeCuffed) return 'ist gefesselt';
  if (GetVehiclePedIsIn(c.player.ped, false) !== 0) return 'sitzt in einem Fahrzeug';
  if (c.itemUse) return 'ist gerade beschäftigt';
  if (c.pedId !== 0) return 'kann gerade nicht tauschen';
  if (c.adminJail || c.cpjail) return 'hat keinen Zugriff auf das Inventar';
  return null;
}
export const inTradeRange = (a: Character, b: Character, range = TRADE_RANGE): boolean =>
  a.player.dimension === b.player.dimension && a.player.distanceTo(b.player.position) <= range;

/** Darf c dieses Item anbieten? */
export function itemTradable(c: Character, itemId: number): string | null {
  if (!itemDef(itemId)) return 'Unbekannter Gegenstand.';
  if (itemId === ITEM_NOT_MOVABLE) return 'Dieser Gegenstand kann nicht getauscht werden.';
  if (itemId === ITEM_POLICE_ONLY && c.fractionId !== Fraction.FIB) return 'Dieser Gegenstand kann nicht getauscht werden.';
  if (officerItemBlocked(c, itemId)) return 'Beamtenausrüstung ist nur für SAPD, FIB, GOV und Army zugänglich.';
  return null;
}

/* ---------- Durchspielen (ohne Schreibzugriff) ---------- */

export type Placement = { itemId: number; amount: number; where: 'main' | 'backpack' };
export type TradePlan = { ok: true; toA: Placement[]; toB: Placement[] } | { ok: false; error: string };

/** Taschen und Rucksäcke zuerst (sie ändern die Kapazität), danach in Angebotsreihenfolge */
const incomingOrder = (items: ReadonlyMap<number, number>): [number, number][] => {
  const list = [...items].filter(([, n]) => n > 0);
  const bag = (id: number) => (id in BACKPACKS || id in WEIGHT_BAGS ? 0 : 1);
  return list.map((e, i) => ({ e, i })).sort((x, y) => bag(x.e[0]) - bag(y.e[0]) || x.i - y.i).map((x) => x.e);
};

function removeGiven(inv: CharacterInventory, side: TradeSide, name: string): string | null {
  for (const [id, amount] of side.items) {
    if (amount <= 0) continue;
    if (inv.items.amount(id) < amount) return `${name} hat nicht mehr ${amount}x ${itemName(id)} in der Tasche.`;
    const reason = itemTradable(side.c, id);
    if (reason) return reason;
    const blocked = bagLeaveBlocked(side.c, id, amount, 'weglegen');
    if (blocked) return `${name}: ${blocked}`;
    inv.items.take(id, amount);
  }
  return null;
}

function placeIncoming(inv: CharacterInventory, items: ReadonlyMap<number, number>, name: string): Placement[] | string {
  const out: Placement[] = [];
  for (const [id, amount] of incomingOrder(items)) {
    const where = receivePlacement(inv, id, amount);
    if (where === 'otherBackpack') return `${name} hat bereits einen anderen Rucksack.`;
    if (where === 'full') return `${name} kann ${amount}x ${itemName(id)} nicht mehr tragen.`;
    if (where === 'main') inv.items.add(id, amount);
    else inv.backpackItems.add(id, amount);
    out.push({ itemId: id, amount, where });
  }
  return out;
}

/**
 * Den ganzen Tausch auf Kopien beider Inventare durchspielen: erst die eigenen Abgänge, dann die Zugänge. Liefert die
 * Zielplätze (Tasche/Rucksack) oder den ersten Fehler. Synchron und ohne Nebenwirkungen.
 */
export function planTrade(t: Trade): TradePlan {
  const { a, b } = t;
  for (const s of [a, b]) {
    if (s.cash > 0 && s.c.moneyHand < s.cash) return { ok: false, error: `${s.c.fullName} hat nicht mehr genug Bargeld.` };
  }
  const simA = a.c.inv.simulate();
  const simB = b.c.inv.simulate();
  const errA = removeGiven(simA, a, a.c.fullName);
  if (errA) return { ok: false, error: errA };
  const errB = removeGiven(simB, b, b.c.fullName);
  if (errB) return { ok: false, error: errB };
  // WAFFEN2 19.12.2026: Beamten-Items nur an Staatsfraktionen
  for (const [to, from] of [[a, b], [b, a]] as const) {
    for (const [id, n] of from.items) if (n > 0 && officerItemBlocked(to.c, id)) return { ok: false, error: `${to.c.fullName} darf keine Beamtenausrüstung annehmen.` };
  }
  const toA = placeIncoming(simA, b.items, a.c.fullName);
  if (typeof toA === 'string') return { ok: false, error: toA };
  const toB = placeIncoming(simB, a.items, b.c.fullName);
  if (typeof toB === 'string') return { ok: false, error: toB };
  return { ok: true, toA, toB };
}

/* ---------- Anzeige ---------- */

const offerView = (s: TradeSide) => ({
  name: s.c.fullName,
  items: [...s.items].filter(([, n]) => n > 0).map(([id, amount]) => ({ id, name: itemName(id), amount })),
  cash: s.cash,
  ready: s.ready,
  confirmed: s.confirmed,
});

/** Fensterdaten aus Sicht von c: eigenes Angebot, Angebot des Gegenübers, eigene Tasche (verfügbare Stück) */
export function tradeView(t: Trade, c: Character): string {
  const me = sideOf(t, c);
  const other = otherOf(t, c);
  const inventory = c.inv.items
    .list()
    .filter(([id]) => itemTradable(c, id) === null)
    .map(([id, amount]) => ({ id, name: itemName(id), amount, offered: me.items.get(id) ?? 0 }));
  return JSON.stringify({ id: t.id, me: offerView(me), other: offerView(other), inventory, cashHand: c.moneyHand, maxItems: MAX_TRADE_ITEMS, bothReady: me.ready && other.ready });
}

function push(t: Trade): void {
  for (const s of [t.a, t.b]) if (s.c.online) s.c.player.triggerEvent('trade_update', tradeView(t, s.c));
}

/** Jede Änderung: Bereit/Bestätigt beider Seiten zurück, Reservierung nachziehen */
function changed(t: Trade, s: TradeSide): void {
  for (const x of [t.a, t.b]) {
    x.ready = false;
    x.confirmed = false;
  }
  setReservation(s.c.characterId, s.items);
  push(t);
}

/* ---------- Beginn / Ende ---------- */

function close(t: Trade, reason: string | null, color: 'red' | 'yellow' = 'yellow'): void {
  if (t.state === 'closed') return;
  const wasOpen = t.state === 'open';
  t.state = 'closed';
  for (const s of [t.a, t.b]) {
    if (byCharacter.get(s.c.characterId) === t) byCharacter.delete(s.c.characterId);
    clearReservation(s.c.characterId);
    if (!s.c.online) continue;
    s.c.player.triggerEvent('window_close', 'Trade');
    s.c.player.triggerEvent('mouse_set', false);
    if (wasOpen && reason) notify(s.c.player, color, TITLE, reason, 10);
  }
}

/** Tausch des Charakters abbrechen (Disconnect, Tod, Befehl); offene Anfragen von/an ihn verwerfen */
export function cancelTradeOf(c: Character, reason: string): void {
  requests.delete(c.characterId);
  for (const [target, r] of requests) if (r.fromCharacterId === c.characterId) requests.delete(target);
  const t = byCharacter.get(c.characterId);
  if (t) close(t, reason);
}

export function openTrade(a: Character, b: Character, now = Date.now()): Trade {
  const t: Trade = {
    id: nextTradeId++,
    a: { c: a, items: new Map(), cash: 0, ready: false, confirmed: false },
    b: { c: b, items: new Map(), cash: 0, ready: false, confirmed: false },
    startedAt: now,
    state: 'open',
  };
  byCharacter.set(a.characterId, t);
  byCharacter.set(b.characterId, t);
  for (const s of [t.a, t.b]) {
    s.c.player.triggerEvent('window_show', 'Trade', tradeView(t, s.c));
    s.c.player.triggerEvent('mouse_set', true);
  }
  log.info(`Tausch ${t.id} geöffnet: Charakter ${a.characterId} ↔ ${b.characterId}`);
  return t;
}

/** Anfrage stellen (Befehl/X-Menü). Liefert eine Fehlermeldung oder null. */
export function requestTrade(c: Character, target: Character | undefined, now = Date.now()): string | null {
  if (!target || target === c) return 'Es ist niemand in deiner Nähe!';
  const last = lastRequest.get(c.characterId) ?? 0;
  if (now - last < REQUEST_COOLDOWN_MS) return 'Bitte warte kurz, bevor du erneut einen Tausch anfragst.';
  const own = tradeBlocked(c);
  if (own) return `Du kannst gerade nicht tauschen (${own.replace(/^ist /, '').replace(/^hat /, '')}).`;
  const other = tradeBlocked(target);
  if (other) return `${target.fullName} ${other}.`;
  if (!inTradeRange(c, target)) return 'Du bist zu weit entfernt!';
  if (byCharacter.has(c.characterId)) return 'Du tauschst bereits.';
  if (byCharacter.has(target.characterId)) return `${target.fullName} tauscht gerade mit jemand anderem.`;
  const pending = requests.get(target.characterId);
  if (pending && pending.expires > now) return `${target.fullName} hat bereits eine offene Tauschanfrage.`;
  lastRequest.set(c.characterId, now);
  requests.set(target.characterId, { fromCharacterId: c.characterId, fromAccountId: c.accountId, expires: now + REQUEST_TIMEOUT_MS });
  expectCallback(target.player, 'yesNo_trade', REQUEST_TIMEOUT_MS);
  target.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: TITLE, text: `${c.fullName} möchte mit dir tauschen. Annehmen?`, function: 'yesNo_trade', id: c.accountId }));
  notify(c.player, 'green', TITLE, `Tauschanfrage an ${target.fullName} gesendet.`);
  return null;
}

/** Antwort auf die Anfrage (Ja/Nein-Dialog) */
export function answerTrade(target: Character, fromAccountId: number, accept: boolean, now = Date.now()): void {
  const r = requests.get(target.characterId);
  if (!r || r.fromAccountId !== fromAccountId) return;
  requests.delete(target.characterId);
  const from = characters.get(fromAccountId);
  if (!from || from.characterId !== r.fromCharacterId) return;
  if (r.expires <= now) return notify(target.player, 'red', TITLE, 'Die Tauschanfrage ist abgelaufen.');
  if (!accept) {
    notify(from.player, 'red', TITLE, `${target.fullName} hat den Tausch abgelehnt.`);
    return;
  }
  for (const [x, y] of [[from, target], [target, from]] as const) {
    const why = tradeBlocked(x);
    if (why) {
      notify(y.player, 'red', TITLE, `${x.fullName} ${why}.`);
      notify(x.player, 'red', TITLE, 'Du kannst gerade nicht tauschen.');
      return;
    }
  }
  if (!inTradeRange(from, target)) return notify(target.player, 'red', 'Distanz', 'Du bist zu weit entfernt!');
  if (byCharacter.has(from.characterId) || byCharacter.has(target.characterId)) return notify(target.player, 'red', TITLE, 'Einer von euch tauscht bereits.');
  openTrade(from, target, now);
}

/* ---------- Änderungen im Fenster ---------- */

const openTradeOf = (c: Character): Trade | undefined => {
  const t = byCharacter.get(c.characterId);
  return t && t.state === 'open' ? t : undefined;
};

/** Menge eines Items im eigenen Angebot setzen (0 = entfernen) */
export function setOfferItem(c: Character, itemId: number, amount: number): string | null {
  const t = openTradeOf(c);
  if (!t) return null;
  const s = sideOf(t, c);
  amount = Math.max(0, Math.trunc(amount));
  if (amount === 0) {
    if (!s.items.has(itemId)) return null;
    s.items.delete(itemId);
    changed(t, s);
    return null;
  }
  const reason = itemTradable(c, itemId);
  if (reason) return reason;
  if (!s.items.has(itemId) && s.items.size >= MAX_TRADE_ITEMS) return `Höchstens ${MAX_TRADE_ITEMS} verschiedene Gegenstände je Tausch.`;
  if (c.inv.getItemAmount(itemId) < amount) return 'So viele hast du nicht in deiner Tasche.';
  if (s.items.get(itemId) === amount) return null;
  s.items.set(itemId, amount);
  changed(t, s);
  return null;
}

/** Bargeld im eigenen Angebot setzen */
export function setOfferCash(c: Character, value: unknown): string | null {
  const t = openTradeOf(c);
  if (!t) return null;
  const s = sideOf(t, c);
  const cash = value === 0 || value === '0' ? 0 : tryParseAmount(value, { min: 0, minInclusive: true, max: MAX_TRADE_CASH });
  if (cash === null) return `Bargeld: 0 bis ${fmtMoney(MAX_TRADE_CASH)}.`;
  const v = roundMoney(cash);
  if (v > c.moneyHand) return 'So viel Bargeld hast du nicht bei dir.';
  if (v === s.cash) return null;
  s.cash = v;
  changed(t, s);
  return null;
}

export function setReady(c: Character, ready: boolean): void {
  const t = openTradeOf(c);
  if (!t) return;
  const s = sideOf(t, c);
  if (s.ready === ready) return;
  s.ready = ready;
  if (!ready) for (const x of [t.a, t.b]) x.confirmed = false;
  push(t);
}

/**
 * Bestätigen. Erst wenn beide bereit sind; mit der zweiten Bestätigung wird gebucht. Rückgabe: 'waiting' (Gegenüber hat
 * noch nicht bestätigt), 'done', 'failed' (Prüfung fehlgeschlagen – nichts gebucht, Tausch beendet) oder null (ignoriert).
 */
export function confirmTrade(c: Character): 'waiting' | 'done' | 'failed' | null {
  const t = openTradeOf(c);
  if (!t) return null;
  const s = sideOf(t, c);
  const o = otherOf(t, c);
  if (!s.ready || !o.ready) return null;
  s.confirmed = true;
  if (!o.confirmed) {
    push(t);
    return 'waiting';
  }
  return execute(t) ? 'done' : 'failed';
}

/**
 * Abschluss: alles erneut prüfen und synchron buchen. Zwischen Prüfung und Buchung liegt kein await – parallele
 * Ereignisse (Ablegen, zweite Bestätigung, Disconnect) laufen davor oder danach, nie dazwischen.
 */
export function execute(t: Trade): boolean {
  if (t.state !== 'open') return false;
  const { a, b } = t;
  let error: string | null = null;
  for (const s of [a, b]) {
    const why = tradeBlocked(s.c);
    if (why) {
      error = `${s.c.fullName} ${why}.`;
      break;
    }
  }
  if (!error && !inTradeRange(a.c, b.c)) error = 'Ihr seid zu weit voneinander entfernt.';
  if (!error && [...a.items.values(), ...b.items.values()].every((n) => n <= 0) && a.cash <= 0 && b.cash <= 0) error = 'Es wurde nichts angeboten.';
  const plan = error ? null : planTrade(t);
  if (!plan || !plan.ok) {
    const msg = `Tausch abgebrochen – nichts wurde gebucht. ${error ?? (plan && !plan.ok ? plan.error : '')}`.trim();
    log.info(`Tausch ${t.id} gescheitert: ${msg}`);
    close(t, msg, 'red');
    return false;
  }
  // ---- Buchung (synchron) ----
  t.state = 'done';
  for (const s of [a, b]) {
    for (const [id, amount] of s.items) {
      if (amount <= 0) continue;
      if (id === ITEM_RADIO) radioOffIfLast(s.c);
      s.c.inv.takeItem(id, amount);
      itemLeftPocket(s.c, id);
    }
  }
  const put = (c: Character, list: Placement[]) => {
    for (const x of list) (x.where === 'main' ? c.inv.items : c.inv.backpackItems).add(x.itemId, x.amount);
  };
  put(a.c, plan.toA);
  put(b.c, plan.toB);
  if (a.cash > 0) {
    a.c.handTransaction(`Tausch: Bargeld an ${b.c.fullName}`, -a.cash);
    b.c.handTransaction(`Tausch: Bargeld von ${a.c.fullName}`, a.cash);
  }
  if (b.cash > 0) {
    b.c.handTransaction(`Tausch: Bargeld an ${a.c.fullName}`, -b.cash);
    a.c.handTransaction(`Tausch: Bargeld von ${b.c.fullName}`, b.cash);
  }
  // ---- Protokoll und Nacharbeiten ----
  const summary = (s: TradeSide) => [...[...s.items].filter(([, n]) => n > 0).map(([id, n]) => `${n}x ${itemName(id)}`), ...(s.cash > 0 ? [fmtMoney(s.cash)] : [])].join(', ') || 'nichts';
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (const [id, amount] of from.items) {
      if (amount <= 0) continue;
      logItemsGiven(from.c.fullName, id, amount, `${to.c.fullName} (Tausch ${t.id})`);
      if (id === ITEM_AMMO_EVIDENCE) void transferAmmoEvidence(from.c.characterId, to.c.characterId, amount).catch((e) => log.error(`Tausch ${t.id}: Patronenhülsen`, e));
    }
  }
  log.info(`Tausch ${t.id} abgeschlossen: ${a.c.characterId} gab ${summary(a)}; ${b.c.characterId} gab ${summary(b)}`);
  const textA = summary(a);
  const textB = summary(b);
  close(t, null);
  for (const [me, got, gave] of [[a.c, textB, textA], [b.c, textA, textB]] as const) {
    notify(me.player, 'green', TITLE, `Tausch abgeschlossen. Du hast ${got} erhalten und ${gave} abgegeben.`, 12);
    void refreshInventory(me.player).catch(() => undefined);
  }
  return true;
}

/** Regelmäßige Prüfung (1 s, nur wenn Täusche/Anfragen laufen): Entfernung, Zustand, Zeitlimit, abgelaufene Anfragen */
export function tradeWatch(now = Date.now()): void {
  for (const [target, r] of requests) if (r.expires <= now) requests.delete(target);
  for (const t of new Set(byCharacter.values())) {
    if (t.state !== 'open') continue;
    if (now - t.startedAt > TRADE_TIMEOUT_MS) {
      close(t, 'Der Tausch wurde wegen Zeitüberschreitung abgebrochen.');
      continue;
    }
    const blocked = [t.a, t.b].map((s) => ({ s, why: tradeBlocked(s.c) })).find((x) => x.why);
    if (blocked) {
      close(t, `Der Tausch wurde abgebrochen: ${blocked.s.c.fullName} ${blocked.why}.`);
      continue;
    }
    if (!inTradeRange(t.a.c, t.b.c, TRADE_ABORT_RANGE)) close(t, 'Der Tausch wurde abgebrochen: Ihr habt euch zu weit voneinander entfernt.');
  }
}

/** /tausch <ID> | <Vorname> <Nachname> | <Accountname>: Spieler in der Nähe (Account-ID wie im X-Menü); PLAYERARG 16.12.2026 */
export function findTradeTarget(c: Character, words: readonly string[]): Character | undefined {
  const args = words.slice(1).filter((w) => w !== '');
  if (args.length === 1) {
    const id = tryInt(args[0]);
    if (id !== null) return id > 0 ? characters.get(id) : undefined;
    const byAccount = findCharacterByAccountName(args[0]!);
    return byAccount && byAccount !== c && byAccount.loaded && inTradeRange(c, byAccount) ? byAccount : undefined;
  }
  if (args.length >= 2) {
    const name = args.join(' ').toLowerCase();
    return [...characters.values()].find((o) => o !== c && o.loaded && o.fullName.toLowerCase() === name && inTradeRange(c, o));
  }
  return undefined;
}

export function registerTrade(): void {
  const withChar = <A extends unknown[]>(fn: (c: Character, ...a: A) => void) => (p: Parameters<typeof characterOf>[0], ...a: A) => {
    const c = characterOf(p);
    if (c) fn(c, ...a);
  };
  const say = (c: Character, err: string | null) => {
    if (err) notify(c.player, 'red', TITLE, err);
  };

  command(
    '/tausch',
    ({ c, words }) => {
      if (words.length < 2) return notify(c.player, 'red', TITLE, 'Benutzung: /tausch <ID> | <Vorname> <Nachname> | <Accountname>');
      say(c, requestTrade(c, findTradeTarget(c, words)));
    },
    { group: 'Allgemein', usage: '/tausch <ID> | <Vorname> <Nachname> | <Accountname>', desc: 'sicherer Tausch (Items und Bargeld) mit einer Person in der Nähe' },
  );
  onClient('menu_ped_trade', [arg.int()] as const, withChar((c, accId: number) => say(c, requestTrade(c, characters.get(accId)))), { cost: 3 });
  onClient('yesNo_trade', [arg.int(), arg.int()] as const, withChar((c, fromAcc: number, state: number) => answerTrade(c, fromAcc, state === 1)), { requireExpectation: true });
  onClient('trade_setItem', [arg.int(1), arg.int(0, 1_000_000)] as const, withChar((c, itemId: number, amount: number) => say(c, setOfferItem(c, itemId, amount))));
  onClient('trade_setCash', [arg.num()] as const, withChar((c, cash: number) => say(c, setOfferCash(c, cash))));
  onClient('trade_ready', [arg.bool()] as const, withChar((c, ready: boolean) => setReady(c, ready)));
  onClient('trade_confirm', [] as const, withChar((c) => void confirmTrade(c)), { cost: 2 });
  onClient('trade_cancel', [] as const, withChar((c) => cancelTradeOf(c, `${c.fullName} hat den Tausch abgebrochen.`)));

  every('trade-watch', 1000, () => {
    if (byCharacter.size > 0 || requests.size > 0) tradeWatch();
  });
  hooks.playerLeaving.add('trade', (p) => {
    const c = characterOf(p);
    if (c) {
      cancelTradeOf(c, `${c.fullName} hat die Verbindung getrennt.`);
      lastRequest.delete(c.characterId);
    }
  });
  hooks.characterDied.add('trade', (p) => {
    const c = characterOf(p);
    if (c) cancelTradeOf(c, `Der Tausch wurde abgebrochen: ${c.fullName} ist bewusstlos.`);
  });
}

/** Tests */
export function resetTrades(): void {
  for (const t of new Set(byCharacter.values())) t.state = 'closed';
  byCharacter.clear();
  requests.clear();
  lastRequest.clear();
  nextTradeId = 1;
}
