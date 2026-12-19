import { addHeatFor, bribe, bribeCost, bribeHeat, HEAT, HEAT_BONUS_ITEMS, heatOf, heatPriceFactor, heatPriceFactorFor, resetHeat, subjectOf } from './heat';
import { closeDealer, closedUntil, isClosed } from './dealer-closure';
import { arg } from '../../shared/validation';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { createWorldPed } from '../core/world-entities';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { fractionById, fractionTransaction } from './core';
import { round2, roundMoney } from '../../shared/math';
import { payDirtyMoney } from '../economy/laundering';
import { alertState, isStateAlertRecipient } from './state-alerts';
import { isGang, isWeaponFraction } from '../../shared/fractions';

/**
 * FRA-02 Paket a – Drogen-/Schwarzmarkthändler:
 * Load/LoadDealer.cs, Handler/Dealers/DealerHandler.cs + DealerItemHandler.cs, Objects/NativeUI ("<id>D"),
 * PressEEvent (DEALER INTERAKTION), RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs (ProcessItemSale),
 * NativeUIGeneralEvent.dealer_sell_item, ChatEvent /findhint.
 * Kampf um Händler (Erpressung, F10): fraction/gangwar.ts. Phase 3: Heat (fraction/heat.ts) – Preis-
 * aufschlag nach der Heat des Verkäufers, Razzia durch den Staat (neutral + geschlossen), Erpressung neutraler Händler.
 *
 * Unterschiede zum Bestand (mit Grund):
 * - BUG-86: Verkauf an einen Händler, der das Item gar nicht kauft (Client sendet z. B. sellGold am Kokain-Händler),
 *   nahm den ganzen Stapel für 0 $. Jetzt Hinweis, kein Verlust.
 * - BUG-87: Der Bestand merkte sich die Menge zu Beginn, entfernte am Ende aber den ganzen Stapel – was in den
 *   Sekunden dazwischen dazukam, war weg. Jetzt wird genau die verkaufte Menge entnommen und bezahlt (höchstens das,
 *   was am Ende noch da ist).
 * - BUG-88: Das Menü zeigte den Preis vom Serverstart (Primetime-Abzug von damals), bezahlt wurde mit dem aktuellen.
 *   Jetzt zeigt das Menü den aktuellen Preis.
 * - SEC-68: `dealer_sell_item` nahm den Preis vom Client (±1 %) und prüfte keine Fraktion. Jetzt zählt nur der
 *   Serverpreis, und es gelten dieselben Zugangsregeln wie beim Öffnen des Menüs. (Mit den aktuellen Daten ungenutzt:
 *   alle dealer_items haben eine function.)
 * - Rotation: Sind alle Positionen belegt, lief der Bestand in eine Endlosschleife. Jetzt bleibt der Händler stehen.
 * - Abbruch mit E beendet Verkauf und Sperre sofort (Bestand: erst nach Ablauf der vollen Dauer).
 * - DEALERSELL 15.12.2026: Das Menü schließt beim Verkaufsstart; Sperre über player_actionLock statt player_freeze
 *   (jedes Fensterschließen im Client setzte player_freeze zurück – dann konnte man während des Verkaufs laufen).
 */
const log = createLogger('drug-dealer');
const RANGE = 1.5;

/* ---------- Einstellungen (/settings, Kategorie „Dealer“; 13.12.2026 live änderbar, Standard = bisher) ---------- */
const CATEGORY = 'Dealer';
const pct = (key: string, label: string, def: number, hint?: string) => defineSetting({ key: `drugDealer.${key}`, label, category: CATEGORY, type: 'int', default: def, min: 0, max: 100, ...(hint ? { hint } : {}) });
const S = {
  payoutPercent: pct('payoutPercent', 'Drogen-/Waffenverkauf: Anteil an den Verkäufer (%)', 94),
  ownerPercent: pct('ownerPercent', 'Drogen-/Waffenverkauf: Schutzgeld an die Besitzer-Gang (%)', 5),
  ownFractionPercent: pct('ownFractionPercent', 'Drogen-/Waffenverkauf: Anteil an die eigene Fraktion (%)', 1),
  directOwnerPercent: pct('directOwnerPercent', 'Sonstige Händlerwaren: Anteil an die Besitzer-Gang (%)', 10, 'Verkäufer erhält 100 %'),
  offPrimePercent: pct('offPrimePercent', 'Händlerpreis außerhalb der Primetime (%)', 80),
  primeFromHour: defineSetting({ key: 'drugDealer.primeFromHour', label: 'Primetime ab Stunde (voller Preis)', category: CATEGORY, hint: 'Serverzeit; davor gilt der Preis außerhalb der Primetime', type: 'int', default: 16, min: 0, max: 23 }),
  hintChance: pct('hintChancePercent', 'FIB-Hinweis je Verkauf: Wahrscheinlichkeit (%)', 5, '0 = aus'),
};
const sellMsPerItem = scaledSetting('drugDealer.sellSecondsPerItem', 'Verkaufsdauer je Stück', CATEGORY, SECONDS_MS, 2000, { min: 0, max: 60 });
const hintMs = scaledSetting('drugDealer.hintSeconds', 'FIB-Hinweis (/findhint) gültig', CATEGORY, SECONDS_MS, 30_000, { min: 5, max: 3600 });
const PAPER_PLACE: Vec3 = { x: -2166.575, y: 5198.212, z: 16.88039 };

export interface DealerItem {
  itemId: number;
  basePrice: number;
  function: string;
}
export interface Dealer {
  id: number;
  pos: Vec3;
  heading: number;
  ped: string;
  owningFractionId: number;
  allowFight: boolean;
  items: Map<number, DealerItem>;
}
const dealers = new Map<number, Dealer>();
/** NativeUIDrugs.ActiveDealerHints: Händler → Ablaufzeit */
const hints = new Map<number, number>();

export const allDealers = (): IterableIterator<Dealer> => dealers.values();
export const dealerById = (id: number) => dealers.get(id);
export const dealerCountOf = (fractionId: number) => [...dealers.values()].filter((d) => d.owningFractionId === fractionId).length;

/** DealerItemHandler.GetCurrentDealerItemPrice: 00:00–15:59 nur 80 % (13.12.2026: Stunde und Prozent als Einstellung) */
export function currentPrice(item: DealerItem, now = new Date()): number {
  const factor = now.getHours() < S.primeFromHour.get() ? S.offPrimePercent.get() / 100 : 1.0;
  return round2(item.basePrice * factor);
}

/**
 * Phase 3: Preis für diesen Verkäufer inklusive Heat-Aufschlag seiner Gang bzw. seiner eigenen Heat (bis +40 %).
 * 13.12.2026 (BALANCING.md V8): Aufschlag nur für Drogen/Gold (HEAT_BONUS_ITEMS), Waffen und übrige Waren fest.
 */
export function dealerPrice(c: Pick<Character, 'fractionId' | 'characterId'>, item: DealerItem, now = new Date()): number {
  return round2(currentPrice(item, now) * heatPriceFactorFor(c, item.itemId));
}

/** Phase 3: Razzia des Staats gewonnen – Händler neutral, Heat 0, für einige Stunden geschlossen */
export async function neutralizeDealer(d: Dealer, now = new Date()): Promise<void> {
  if (d.owningFractionId > 0) resetHeat(`f:${d.owningFractionId}`);
  d.owningFractionId = 0;
  d.allowFight = false;
  closeDealer(d.id, now.getTime());
  await setLastAttack(d, now);
}

/** Phase 3: neutralen Händler erpressen – gehört danach direkt der Fraktion */
export async function takeOverDealer(d: Dealer, fractionId: number, now = new Date()): Promise<void> {
  d.owningFractionId = fractionId;
  d.allowFight = false;
  await setLastAttack(d, now);
}

const closedText = (d: Dealer, now = Date.now()) => `Der Händler hat nach einer Razzia dicht gemacht. Komm in ${Math.max(1, Math.ceil((closedUntil(d.id) - now) / 60_000))} min wieder.`;

const same = (a: Vec3, b: Vec3) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.z - b.z) < 0.01;

export async function loadDrugDealers(q: Queryable, now = new Date(), random: () => number = Math.random): Promise<void> {
  dealers.clear();
  const [rows, positions, itemRows] = await Promise.all([
    q.query('SELECT * FROM `dealer` ORDER BY `id`'),
    q.query('SELECT * FROM `dealer_position`'),
    q.query('SELECT * FROM `dealer_items`'),
  ]);
  for (const r of rows) {
    const id = Number(r.id);
    const owner = Number(r.owningFractionID ?? 0);
    const lastFight = parseDbDate(r.lastFight);
    const allowFight = owner > 0 && (!lastFight || now.getTime() >= lastFight.getTime() + 5 * 86_400_000);
    let pos: Vec3 = { x: Number(r.x), y: Number(r.y), z: Number(r.z) };
    let heading = Number(r.r);
    const nextRotation = parseDbDate(r.nextRotation);
    if (!Number(r.ignoreRotation) && (!nextRotation || now.getTime() >= nextRotation.getTime())) {
      const taken = [...dealers.values()].map((d) => d.pos).concat(rows.filter((o) => Number(o.id) > id).map((o) => ({ x: Number(o.x), y: Number(o.y), z: Number(o.z) })));
      const free = positions.filter((p) => !taken.some((t) => same(t, { x: Number(p.x), y: Number(p.y), z: Number(p.z) })));
      if (free.length > 0) {
        const n = free[Math.floor(random() * free.length)]!;
        pos = { x: Number(n.x), y: Number(n.y), z: Number(n.z) };
        heading = Number(n.r);
        const next = new Date(now.getTime() + (11 + Math.floor(random() * 3)) * 86_400_000); // Random(11,14): 11–13 Tage
        await q.execute('UPDATE `dealer` SET `x` = ?, `y` = ?, `z` = ?, `r` = ?, `nextRotation` = ? WHERE `id` = ?', [pos.x, pos.y, pos.z, heading, toDbDateTime(next), id]);
      } else log.warn(`Händler ${id}: keine freie Position für die Rotation`);
    }
    const items = new Map<number, DealerItem>();
    for (const it of itemRows.filter((x) => Number(x.dealerID) === id)) {
      const min = Number(it.min);
      let max = Number(it.max);
      if (same(pos, PAPER_PLACE) && id >= 1 && id <= 4) max += 4;
      items.set(Number(it.itemID), { itemId: Number(it.itemID), basePrice: random() * (max - min) + min, function: String(it.function ?? '') });
    }
    dealers.set(id, { id, pos, heading, ped: String(r.ped ?? ''), owningFractionId: owner, allowFight, items });
  }
  log.info(`Händler geladen (${dealers.size})`);
}

function spawnPeds(): void {
  for (const d of dealers.values()) if (d.ped) createWorldPed(GetHashKey(d.ped), d.pos, d.heading, 'Dealer');
}

/** DealerHandler.setLastAttack */
export async function setLastAttack(d: Dealer, now = new Date()): Promise<void> {
  await db().execute('UPDATE `dealer` SET `owningFractionID` = ?, `lastFight` = ? WHERE `id` = ?', [d.owningFractionId, toDbDateTime(now).slice(0, 10), d.id]);
}

/** Waffendealer (Bestand: Händler 6) – nur für Waffenfraktionen; alle übrigen Dealer nur für Bad-Fraktionen */
export const WEAPON_DEALER_ID = 6;
/**
 * Gehört der Dealer zur Gruppe dieser Fraktion? Bad-Fraktionen (11–30) ↔ Drogen-Dealer, Waffenfraktionen (31–50) ↔
 * Waffendealer (Betreiber 19.12.2026). Gilt für Handel, Erpressung und Kampf um den Dealer.
 */
export const dealerServes = (d: Pick<Dealer, 'id'>, fractionId: number): boolean => isGang(fractionId) && (d.id === WEAPON_DEALER_ID) === isWeaponFraction(fractionId);

/** Zugang wie PressEEvent: Fraktion 11–30 an allen außer 6, ab 31 (bis 50, vorher 40) nur an 6; Zivilisten nur an Händler 5 */
export function canUseDealer(c: Character, d: Dealer): boolean {
  if (isGang(c.fractionId)) return dealerServes(d, c.fractionId);
  return c.fractionId === 0 && d.id === 5;
}

const itemName = (id: number) => itemDef(id)?.name ?? `Item ${id}`;
const fmt = (n: number) => String(n).replace('.', ',');

/** NativeUI.getData("<id>D") */
export function dealerMenu(d: Dealer, seller: Pick<Character, 'fractionId' | 'characterId'>, now = new Date()) {
  const options: { id: number; title: string; description: string; function: string }[] = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  let i = 1;
  for (const it of d.items.values()) {
    const price = dealerPrice(seller, it, now);
    const fn = it.function || `dealer_sell_item|${d.id}|${it.itemId}|${price}`;
    options.push({ id: i++, title: `${itemName(it.itemId)} Verkaufen`, description: `${itemName(it.itemId)} - ${fmt(price)}$`, function: fn });
  }
  const h = Math.round(heatOf(subjectOf(seller)));
  // 13.12.2026 (V8): Aufschlag nur nennen, wenn dieser Händler Drogen/Gold kauft (Waffenhändler zahlt fest)
  const bonus = h > 0 && [...d.items.keys()].some((id) => HEAT_BONUS_ITEMS.has(id));
  return { windowTitle: h > 0 ? `Dealer · Heat ${h}${bonus ? ` (+${Math.round((heatPriceFactor(seller) - 1) * 100)} % auf Drogen/Gold)` : ''}` : 'Dealer', options };
}

function pressEDealer(p: IvPlayer, c: Character): boolean {
  for (const d of dealers.values()) {
    if (p.distanceTo(d.pos) > RANGE) continue;
    if (canUseDealer(c, d) && isClosed(d.id)) notify(p, 'red', 'Dealer', closedText(d));
    else if (canUseDealer(c, d)) {
      const menu = dealerMenu(d, c);
      // Phase 3: Informant bestechen (Heat senken)
      menu.options.push({ id: 99, title: 'Informant bestechen', description: `$ ${bribeCost()}: Die Polizei verliert die Spur (Heat −${bribeHeat()})`, function: 'nativeUI_bribeInformant' });
      p.triggerEvent('window_show', 'NativeUI', JSON.stringify(menu));
      p.triggerEvent('chat_disable');
    }
    // Bestand: Gangs beenden die E-Kette am Händler; Zivilisten/Staat laufen weiter (seit 19.12.2026 Gangs 11–50)
    return isGang(c.fractionId);
  }
  return false;
}

const nearestDealer = (p: IvPlayer) => [...dealers.values()].find((d) => p.distanceTo(d.pos) <= RANGE);

interface SaleOptions {
  title: string;
  /** Anteil an den Verkäufer */
  payoutShare: number;
  /** Anteil an die Besitzerfraktion des Händlers */
  ownerShare: number;
  /** 1 % an die eigene Fraktion (nur ProcessItemSale) */
  ownFractionShare: boolean;
  hint?: string;
  doneText: (amount: number, money: number) => string;
}

/** Gemeinsamer Ablauf: 2 s je Stück mit Fortschrittsbalken, Abbruch mit E (press_eWeste erhöht c.task) */
async function runSale(c: Character, d: Dealer, itemId: number, o: SaleOptions): Promise<void> {
  const p = c.player;
  const header = o.title;
  const dealerItem = d.items.get(itemId);
  const amount = c.inv.getItemAmount(itemId) + c.inv.getBackpackItemAmount(itemId);
  if (amount <= 0) {
    notify(p, 'red', header, 'Du hast nichts für mich!');
    return;
  }
  if (!dealerItem) {
    notify(p, 'red', header, 'Das kaufe ich nicht!');
    return;
  }
  if (c.itemUse) {
    notify(p, 'red', header, 'Du bist noch beschäftigt!');
    return;
  }
  if (isClosed(d.id)) {
    notify(p, 'red', header, closedText(d));
    return;
  }
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  // DEALERSELL 15.12.2026 (Betreiber): Menü schließen (sonst hat das NativeUI den Tastaturfokus und E bricht nicht ab),
  // Spieler bis zum Ende sperren. Frei bleiben E (Abbruch), Funk, Telefon und Tablet; actionLock hebt kein
  // Fensterschließen auf (anders als player_freeze).
  p.triggerEvent('window_close', 'NativeUI');
  p.triggerEvent('chat_enable');
  p.triggerEvent('player_actionLock', true);
  p.triggerEvent('player_itemUse', true);
  p.triggerEvent('progress_visible', true);
  const perItem = sellMsPerItem();
  p.triggerEvent('progress_value', (amount * perItem) / 1000);
  const end = Date.now() + amount * perItem;
  await new Promise<void>((resolve) => {
    const iv = setInterval(() => {
      if (c.task !== task || !isConnected(p) || Date.now() >= end) {
        clearInterval(iv);
        resolve();
      }
    }, 100);
  });
  if (!isConnected(p)) return;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_actionLock', false);
  p.triggerEvent('player_itemUse', false);
  if (c.task !== task) {
    notify(p, 'red', header, 'Verkauf abgebrochen.');
    return;
  }
  c.itemUse = false;
  const sold = Math.min(amount, c.inv.getItemAmount(itemId) + c.inv.getBackpackItemAmount(itemId));
  if (sold <= 0) {
    notify(p, 'red', header, 'Du hast nichts für mich!');
    return;
  }
  const fromMain = Math.min(sold, c.inv.getItemAmount(itemId));
  if (fromMain > 0) c.inv.takeItem(itemId, fromMain);
  if (sold - fromMain > 0) c.inv.takeBackpackItem(itemId, sold - fromMain);
  const price = roundMoney(dealerPrice(c, dealerItem) * sold);
  addHeatFor(c, HEAT.dealerSalePerItem * sold, d.pos, 'drugs'); // Phase 3; HEAT2: Aktivitätsart für den Tipp-Text
  const money = roundMoney(price * o.payoutShare);
  // DIRTYONLY 15.12.2026: illegale Einnahmen nur als Schwarzgeld (volle 100-$-Bündel)
  const paid = payDirtyMoney(c, money, `Verkauf von Item ${itemName(itemId)}(${itemId}) bei Dealer ${d.id} für $${money}`);
  notify(p, 'green', o.hint ? 'Verkäufer' : header, o.doneText(sold, money) + (paid.dirty > 0 ? ' (Schwarzgeld – muss gewaschen werden)' : ''));
  const owner = d.owningFractionId > 0 ? fractionById(d.owningFractionId) : undefined;
  if (owner) {
    const share = price * o.ownerShare;
    await fractionTransaction(owner, 'Dealereinnahmen', share).catch((e) => log.error('Schutzgeld nicht gebucht', e));
    if (o.ownFractionShare && o.hint) notify(p, 'green', 'Verkäufer', `Du hast $ ${String(roundMoney(share))} Schutzgeld abdrücken müssen!`); // Waffenankauf ohne Hinweis
  }
  const own = o.ownFractionShare && c.fractionId !== 0 ? fractionById(c.fractionId) : undefined;
  if (own) await fractionTransaction(own, 'Dealereinnahmen', (price * S.ownFractionPercent.get()) / 100).catch((e) => log.error('Fraktionsanteil nicht gebucht', e));
  if (o.hint && Math.random() < S.hintChance.get() / 100) {
    const hintFor = hintMs();
    hints.set(d.id, Date.now() + hintFor);
    // ARMYPAT 14.12.2026: FIB-Aufgabe (Drogenhandel) – zuerst FIB im Dienst; sind zu wenige FIB im Dienst
    // (fib.minOnDutyForSolo), zusätzlich SAPD und bei Streifendienst-Freigabe die Army (fraction/state-alerts.ts)
    alertState('fib', { color: 'red', header: 'FIB', text: `Ein anonymer Tipp deutet auf ${o.hint} hin. Nutze /findhint (${Math.round(hintFor / 1000)}s)!` });
  }
}

/** ProcessItemSale */
export async function processItemSale(c: Character, itemId: number, hint: string): Promise<void> {
  if (c.fractionId < 11 || c.fractionId > 30) return;
  const d = nearestDealer(c.player);
  if (!d) return;
  await runSale(c, d, itemId, {
    title: 'Händler',
    payoutShare: S.payoutPercent.get() / 100,
    ownerShare: S.ownerPercent.get() / 100,
    ownFractionShare: true,
    hint,
    doneText: (n, money) => `Du hast ${n}x${itemName(itemId)} für $ ${String(roundMoney(money))} verkauft!`,
  });
}

/** /findhint: Empfänger der FIB-Tipps (ARMYPAT 14.12.2026, vorher nur FIB im Dienst) */
export const mayUseFindHint = (c: Character): boolean => isStateAlertRecipient('fib', c);

/** /findhint */
export function findHint(c: Character, now = Date.now(), random: () => number = Math.random): void {
  const p = c.player;
  // ARMYPAT 14.12.2026: wer den Tipp gerade erhält, darf ihn auch abrufen – FIB im Dienst, bei zu wenig FIB zusätzlich
  // SAPD und Army mit Streifendienst-Freigabe (nur Wegpunkt, reine Anzeige)
  if (!mayUseFindHint(c)) {
    notify(p, 'red', 'Fehler', 'Diesen Befehl dürfen nur Polizeibeamte im Dienst nutzen.');
    return;
  }
  let oldest = 0;
  let oldestTime = Infinity;
  for (const [id, exp] of [...hints]) {
    if (exp < now) hints.delete(id);
    else if (exp < oldestTime) {
      oldestTime = exp;
      oldest = id;
    }
  }
  const d = oldest ? dealers.get(oldest) : undefined;
  if (!d) {
    notify(p, 'red', 'Fehler', 'Aktuell liegen keine frischen Hinweise vor oder sie sind abgelaufen.');
    return;
  }
  const angle = random() * Math.PI * 2;
  const radius = 10 + random() * 80;
  p.triggerEvent('player_setwaypoint', Math.round(d.pos.x + Math.cos(angle) * radius), Math.round(d.pos.y + Math.sin(angle) * radius));
  hints.delete(oldest);
  notify(p, 'blue', 'Einsatz', 'Ein anonymer Hinweis hat den ungefähren Standort auf deinem GPS markiert!');
}

export function resetDealerHintsForTests(): void {
  hints.clear();
}
export const activeHints = () => new Map(hints);

const SALES: [event: string, itemId: number, hint: string][] = [
  ['nativeUI_sellDrugs', 27, 'Drogenaktivität (Kokain)'],
  ['nativeUI_sellJoints', 57, 'Drogenaktivität (Joints)'],
  ['nativeUI_sellGold', 71, 'illegalen Goldhandel'],
  ['nativeUI_sellPapers', 72, 'illegalen Papierhandel'],
];

/** NativeUIItemSellWeaponEvent: Waffenankauf bei Dealer 6 (WEAPON_DEALER_ID; 94 % an den Verkäufer, 5 % Besitzerfraktion, 1 % eigene Fraktion) */
const WEAPON_SALES: [event: string, itemId: number][] = [
  ['nativeUI_sell_assualtRifle', 11], ['nativeUI_sell_pumpshotgun', 32], ['nativeUI_sell_advancedRifle', 33], ['nativeUI_sell_combatPDW', 34],
  ['nativeUI_sell_gusenberg', 35], ['nativeUI_sell_revolver', 193], ['nativeUI_sell_miniSMG', 194], ['nativeUI_sell_sniper', 195],
  ['nativeUI_sell_microMG', 196], ['nativeUI_sell_assaultRifleMK2', 255], ['nativeUI_sell_bullpupRifleMK2', 257], ['nativeUI_sell_compact', 258],
  ['nativeUI_sell_bullpupRifle', 259], ['nativeUI_sell_carbineRifle', 260], ['nativeUI_sell_carbineRifleMK2', 261], ['nativeUI_sell_pumpshotgunMK2', 262],
  ['nativeUI_sell_smg', 271], ['nativeUI_sell_assaultSMG', 272], ['nativeUI_sell_marksmanRifle', 337],
];

/**
 * ProcessWeaponSale. SEC-76: Bestand prüfte weder Nähe zum Dealer noch Zugang (Waffen von überall verkaufbar);
 * Port: in Reichweite von Dealer 6 mit Dealer-Zugang (Fraktion ≥ 31).
 */
export async function processWeaponSale(c: Character, itemId: number): Promise<void> {
  const p = c.player;
  if (!c.inv.hasItem(itemId) && !c.inv.hasBackpackItem(itemId)) {
    notify(p, 'red', 'Händler', 'Du hast nichts für mich!');
    return;
  }
  const d = dealers.get(WEAPON_DEALER_ID);
  if (!d) {
    notify(p, 'red', 'Händler', 'Der Waffen-Händler ist nicht verfügbar.');
    return;
  }
  if (p.distanceTo(d.pos) > RANGE || !canUseDealer(c, d)) {
    notify(p, 'red', 'Händler', 'Komm etwas Näher!');
    return;
  }
  if (!d.items.has(itemId)) {
    notify(p, 'red', 'Händler', 'Dieser Händler kauft dieses Item nicht an!');
    return;
  }
  await runSale(c, d, itemId, {
    title: 'Händler',
    payoutShare: S.payoutPercent.get() / 100,
    ownerShare: S.ownerPercent.get() / 100,
    ownFractionShare: true,
    doneText: (_n, money) => `Du hast ${String(money)} bekommen!`,
  });
}

export function registerDrugDealers(): void {
  spawnPeds();
  onPressE('drugDealer', pressEDealer);
  // Verkäufe nicht in die Spieler-Warteschlange (13.12.2026): runSale wartet bewusst 2 s je Stück (oft Minuten) und
  // würde alle übrigen Events des Spielers so lange blockieren. Doppelte Verkäufe verhindert c.itemUse, das vor dem
  // ersten await synchron gesetzt wird; Abbruch über press_eWeste (ebenfalls nicht eingereiht).
  const longRunning = { serial: false } as const;
  for (const [event, itemId, hint] of SALES) {
    onClient(event, [], async (p) => {
      const c = characterOf(p);
      if (c) await processItemSale(c, itemId, hint);
    }, longRunning);
  }
  for (const [event, itemId] of WEAPON_SALES) {
    onClient(event, [], async (p) => {
      const c = characterOf(p);
      if (c) await processWeaponSale(c, itemId);
    }, longRunning);
  }
  // NativeUIGeneralEvent.dealer_sell_item("dealerID|itemID|price") – Preis nur noch vom Server (SEC-68)
  onClient('dealer_sell_item', [arg.str(64)] as const, async (p, data) => {
    const c = characterOf(p);
    if (!c) return;
    const parts = data.split('|');
    if (parts.length !== 3) return;
    const d = dealers.get(Number.parseInt(parts[0]!, 10));
    const itemId = Number.parseInt(parts[1]!, 10);
    if (!d || !Number.isFinite(itemId)) return;
    if (p.distanceTo(d.pos) > RANGE) {
      notify(p, 'red', 'Dealer', 'Komm etwas Näher!');
      return;
    }
    if (!canUseDealer(c, d) || !d.items.has(itemId)) return;
    await runSale(c, d, itemId, {
      title: 'Dealer',
      payoutShare: 1,
      ownerShare: S.directOwnerPercent.get() / 100,
      ownFractionShare: false,
      doneText: (_n, money) => `Du hast $${money.toFixed(2)} bekommen!`,
    });
  }, longRunning);
  onClient('nativeUI_bribeInformant', [], (p) => {
    const c = characterOf(p);
    if (!c) return;
    const d = nearestDealer(p);
    if (!d || !canUseDealer(c, d)) return;
    const error = bribe(c);
    notify(p, error ? 'red' : 'green', 'Informant', error ?? 'Der Informant sorgt dafür, dass die Polizei eine falsche Spur verfolgt.');
  });
  command('/findhint', ({ c }) => {
    if (c) findHint(c);
  });
}
