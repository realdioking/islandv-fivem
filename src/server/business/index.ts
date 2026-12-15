import { arg } from '../../shared/validation';
import { allBarbers, allTattooShops } from '../appearance/studios';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import type { IvPlayer } from '../core/player';
import { allShops, shopById, type Shop } from '../economy/shop';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { emitBusinessMemberChanged, member, removeMember } from '../laptop/company';
import { allOilPumps, allStations, oilPumpById, stationById } from '../vehicles/fuel';
import { tuningStores } from '../vehicles/tuning';
import { allHouses } from '../housing/houses';
import { barberById, tattooShopById } from '../appearance/studios';
import { businessBankDebit, businessBankTransaction, businessInfo } from './bank';
import { round2, roundMoney } from '../../shared/math';
import { applyBankCredits } from '../economy/bank-credit';
import { logBusinessAction } from '../fraction/service-log';

/** ORGACT 14.12.2026: Betrag für das Protokoll der Unternehmensleitung */
const logMoney = (v: number) => `${roundMoney(v).toLocaleString('de-DE')}$`;
import { loadBusinessVehicleKeys } from '../vehicles/dealer';
import { endBusinessRentals, forgetBusinessFleet } from '../vehicles/rental';
import { allVehicles } from '../vehicles/vehicle';
import { businessCloseSummary, deleteBusinessRecords } from './close';

/**
 * ECO-05 Business (Spezifikation docs/specs/ECO-05-business.md). Quellen: CreateCompanyEvent.cs, CompanyEvent.cs,
 * BusinessControlEvent.cs, Objects/BusinessControl.cs, YesNoEvent.cs (deleteBusiness/exitBusiness), ShopEvent.cs
 * (store_*), NativeUIWaretyEvent.cs, PressEEvent.cs:1265-1311, 1964-1996, 2033-2083.
 * Konto und Mitglieder liegen wie in bank.ts/company.ts direkt in der Datenbank (atomare Buchungen, kein Cache).
 *
 * Abweichungen (KNOWN_ISSUES SEC-83–SEC-87, BUG-122–124):
 * - Warenbestellung nur mit positiver Menge und nur für Kisten-Items des eigenen Ladens (negative Menge füllte das Konto).
 * - Schließen nur durch den Besitzer, Verlassen nur durch Nicht-Besitzer, beides nur nach dem Dialog.
 * - Name-Duplikat ohne Groß-/Kleinschreibung (DB-Index), ID aus insertId (Übernahme fremder Unternehmen).
 * - Konto: Betrag > 0 und ≤ 1.000.000 (wie UI), Abheben nur mit Recht und Deckung, Einzahlen nur positiv; am Bankpunkt.
 * - BusinessControl: nur eigene Tankstellen bepreisen, nur verkäufliche Objekte (keine Gunstores, Preis > 0), am Büro.
 * - Kiste einräumen/abholen nur am Laden bzw. Abholpunkt; Kiste nur in eigenen Laden mit diesem Artikel.
 * - Schließen gibt gekaufte Immobilien und den Firmensitz frei (bisher für immer an toter ID).
 */
const log = createLogger('business');

type V3 = { x: number; y: number; z: number };
export const FOUNDING_PRICE = 100_000;
/** 13.12.2026: Gründungskosten und Höchstzahl Objekte je Firma live über /settings (Standard = Bestand) */
const CATEGORY = 'Unternehmen';
const S_FOUNDING_PRICE = defineSetting({ key: 'business.foundingPrice', label: 'Gründungskosten ($)', category: CATEGORY, type: 'int', default: FOUNDING_PRICE, min: 0, max: 100_000_000, hint: 'bar; das Gründungsfenster zeigt fest 100.000 $' });
const foundingPrice = () => S_FOUNDING_PRICE.get();
const maxSetting = (key: string, what: string, def: number) =>
  defineSetting({ key: `business.max${key}`, label: `Höchstens ${what} je Unternehmen`, category: CATEGORY, type: 'int', default: def, min: 0, max: 50 });
export const TOWN_HALL: V3 = { x: -554.41705, y: -184.8432, z: 38.221024 };
export const PICKUP: V3 = { x: -58.05668, y: 6522.7485, z: 31.490854 };
export const CONTROL_POINTS: V3[] = [
  { x: -850.3073, y: -585.5558, z: 87.002304 },
  { x: -1570.7323, y: -574.69604, z: 108.52298 },
  { x: -291.88455, y: -811.98035, z: 44.029087 },
  { x: -72.57864, y: -816.0072, z: 243.38574 },
];
export const BANK_POINTS: V3[] = [
  { x: -849.7623, y: -587.1163, z: 90.40273 },
  { x: -1555.714, y: -575.21875, z: 108.52482 },
  { x: -290.8164, y: -805.60077, z: 44.02908 },
  { x: -80.42173, y: -801.7749, z: 243.38573 },
];
const RANGE = 2;
/** Server-Toleranz für Fenster-Aktionen nach dem Öffnen per E */
const ACTION_RANGE = 4;
const BANK_MAX = 1_000_000;

/** Bestell-Item → Kisten-Item, NativeUI-Event (ShopEvent.cs:307-324, NativeUI.cs:174-188) */
export const CRATES: { item: number; crate: number; event: string; title: string }[] = [
  { item: 1, crate: 240, event: 'nativeUI_store_heal', title: 'Warenkiste Erste-Hilfe Kasten' },
  { item: 2, crate: 241, event: 'nativeUI_store_repair', title: 'Warenkiste Reparatur Kit' },
  { item: 3, crate: 242, event: 'nativeUI_store_notebook', title: 'Warenkiste Notebook' },
  { item: 4, crate: 243, event: 'nativeUI_store_smartphone', title: 'Warenkiste Smartphone' },
  { item: 22, crate: 244, event: 'nativeUI_store_radio', title: 'Warenkiste Funkgerät' },
  { item: 23, crate: 245, event: 'nativeUI_store_bag1', title: 'Warenkiste Kleiner Rucksack' },
  { item: 24, crate: 246, event: 'nativeUI_store_bag2', title: 'Warenkiste Mittlerer Rucksack' },
  { item: 25, crate: 247, event: 'nativeUI_store_bag3', title: 'Warenkiste Großer Rucksack' },
  { item: 238, crate: 248, event: 'nativeUI_store_bag4', title: 'Warenkiste Militärtasche' },
  { item: 62, crate: 249, event: 'nativeUI_store_fuel', title: 'Warenkiste Reservekanister' },
  { item: 73, crate: 250, event: 'nativeUI_store_coin', title: 'Warenkiste Münze' },
  { item: 74, crate: 251, event: 'nativeUI_store_cards', title: 'Warenkiste Kartenspiel' },
  { item: 75, crate: 252, event: 'nativeUI_store_cube', title: 'Warenkiste Würfel' },
  { item: 80, crate: 253, event: 'nativeUI_store_water', title: 'Warenkiste Wasser' },
  { item: 86, crate: 254, event: 'nativeUI_store_chips', title: 'Warenkiste Chips' },
];
const crateOf = (item: number) => CRATES.find((x) => x.item === item);

const near = (p: IvPlayer, pt: V3, r: number) => p.distanceTo(pt) <= r;
const nearAny = (p: IvPlayer, pts: V3[], r: number) => pts.some((pt) => near(p, pt, r));
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const canManage = (m: { owner: boolean; coOwner: boolean } | undefined) => !!m && (m.owner || m.coOwner);

/* ---------- Gründung / Schließen / Verlassen ---------- */

export function pressETownHall(p: IvPlayer, c: Character): boolean | Promise<boolean> {
  if (!near(p, TOWN_HALL, RANGE)) return false;
  if (c.businessId >= 1 || c.inBusiness) {
    return (async () => {
      const m = await member(c.businessId, c.characterId);
      const owner = m?.owner === true;
      const fn = owner ? 'yesNo_deleteBusiness' : 'yesNo_exitBusiness';
      // ECO2 14.12.2026: Dialog nennt Kassenstand und Firmenfahrzeuge (gehen beim Schließen an den Inhaber)
      const text = owner ? closeQuestion(await businessCloseSummary(db(), c.businessId)) : 'Möchtest du die Firma verlassen?';
      expectCallback(p, fn, 5 * 60_000);
      p.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Geschäft', text, function: fn, id: c.businessId }));
      return true;
    })();
  }
  expectCallback(p, 'CreateCompanyEvent_create', 10 * 60_000);
  p.triggerEvent('window_show', 'CreateCompany');
  p.triggerEvent('mouse_set', true);
  return true;
}

export async function createCompany(p: IvPlayer, c: Character, name: string): Promise<void> {
  if (name.length < 3 || name.length > 32) {
    notify(p, 'red', 'Unternehmen', 'Der Name darf nur zwischen 3 und 32 Zeichen sein!');
    return;
  }
  if (c.inBusiness || c.businessId > 0) {
    notify(p, 'red', 'Unternehmen', 'Du bist derzeit in einem Unternehmen!');
    return;
  }
  if (c.moneyHand - foundingPrice() < 0) {
    notify(p, 'red', 'Unternehmen', 'Du hast nicht genug Geld mit!');
    return;
  }
  // Audit 12.12.2026: während der DB-Schritte gesperrt – zweite Gründung parallel ergab zwei Firmen und Minusgeld
  if (founding.has(c.characterId)) return;
  founding.add(c.characterId);
  try {
    await found(p, c, name);
  } finally {
    founding.delete(c.characterId);
  }
}

const founding = new Set<number>();
async function found(p: IvPlayer, c: Character, name: string): Promise<void> {
  const dup = await db().query('SELECT `id` FROM `business` WHERE LOWER(`name`) = LOWER(?) LIMIT 1', [name]);
  if (dup.length > 0) {
    notify(p, 'green', 'Unternehmen', `Du kannst das Unternehmen mit dem Namen ${name} nicht gründen!`);
    return;
  }
  // Geld vor dem Anlegen abbuchen (nach dem await erneut geprüft), bei Fehlschlag zurück
  const price = foundingPrice();
  if (c.moneyHand - price < 0 || c.businessId > 0) return notify(p, 'red', 'Unternehmen', 'Du hast nicht genug Geld mit!');
  c.handTransaction('Businessgründung', -price);
  let id = 0;
  try {
    // Audit 12.12.2026: Firma, Inhaber und Charakter-Zuordnung in einer Transaktion (keine Firma ohne Inhaber)
    id = await db().transaction(async (tx) => {
      const newId = (await tx.execute('INSERT INTO `business` (`name`) VALUES (?)', [name])).insertId;
      await tx.execute('INSERT INTO `business_member` (`businessID`, `memberCharacterID`, `owner`) VALUES (?, ?, 1)', [newId, c.characterId]);
      await tx.execute('UPDATE `characters` SET `inBusiness` = 1, `businessID` = ? WHERE `id` = ?', [newId, c.characterId]);
      return newId;
    });
  } catch (e) {
    c.handTransaction('Businessgründung (Erstattung)', price);
    log.warn(`Gründung "${name}" abgelehnt: ${e instanceof Error ? e.message : String(e)}`);
    notify(p, 'green', 'Unternehmen', `Du kannst das Unternehmen mit dem Namen ${name} nicht gründen!`);
    return;
  }
  c.inBusiness = true;
  c.businessId = id;
  notify(p, 'green', 'Unternehmen', `Du hast das Unternehmen mit dem Namen ${name} gegründet!`);
  emitBusinessMemberChanged(id, c.characterId, { owner: true, coOwner: false, bankPermission: false });
}

/** ECO2 14.12.2026: Dialogtext beim Schließen – Kassenstand und Zahl der Firmenfahrzeuge */
export function closeQuestion(s: { cash: number; vehicles: number } | undefined): string {
  if (!s) return 'Möchtest du deine Firma schließen?';
  const cash = `${s.cash.toLocaleString('de-DE')} $`;
  const veh = s.vehicles === 1 ? '1 Firmenfahrzeug geht' : `${s.vehicles} Firmenfahrzeuge gehen`;
  return `Möchtest du deine Firma schließen? Kassenstand ${cash} geht auf dein Bankkonto, ${veh} in deinen Besitz über.`;
}

/**
 * Immobilien und Firmensitz im Speicher freigeben (Bestand ließ sie an der gelöschten ID hängen). Die Datenbank-
 * Schritte laufen seit ECO2 (14.12.2026) in der Schließ-Transaktion (close.ts deleteBusinessRecords).
 */
function releasePropertiesInMemory(businessId: number): void {
  for (const s of allStations()) if (s.ownerBusinessId === businessId) s.ownerBusinessId = 0;
  for (const o of allOilPumps()) if (o.ownerBusinessId === businessId) o.ownerBusinessId = 0;
  for (const s of allShops()) if (s.ownerBusinessId === businessId) s.ownerBusinessId = 0;
  for (const t of allTattooShops()) if (t.ownerBusinessId === businessId) t.ownerBusinessId = 0;
  for (const b of allBarbers()) if (b.ownerBusinessId === businessId) b.ownerBusinessId = 0;
  for (const t of tuningStores()) if (t.businessOwnerId === businessId) t.businessOwnerId = 0;
  // Audit 12.12.2026: Firmensitz wieder verkäuflich (blieb „verkauft“ ohne Eigentümer – nach Neustart für immer weg)
  for (const h of allHouses()) {
    if (h.ownerBusinessId !== businessId) continue;
    h.ownerBusinessId = 0;
    h.sold = false;
  }
}

/** Firmen, deren Schließung gerade läuft (Doppelklick, zweiter Dialog) */
const closing = new Set<number>();

/**
 * ECO2 14.12.2026: Firma sauber schließen. Ablauf:
 * 1. Mietflotte aus dem Speicher nehmen (keine neuen Mieten) und laufende Firmenmieten beenden (Fahrzeug eingeparkt,
 *    Mieter bekommt die volle Kaution zurück).
 * 2. Ausgeparkte Firmenfahrzeuge speichern (Position, Zustand, Kofferraum-Schreibvorgänge) – sie bleiben, wo sie sind.
 * 3. Eine Transaktion (close.ts): Kasse → Bankkonto des Inhabers, Fahrzeuge → Inhaber, Flotte/Mitglieder/Bestellungen
 *    gelöscht, Immobilien frei, Firma gelöscht. Scheitert ein Schritt, bleibt alles unverändert.
 * 4. Speicher nachziehen (Konto, Mitarbeiter, Immobilien, Fahrzeug-Besitz, Firmenschlüssel).
 */
export async function deleteBusiness(p: IvPlayer, c: Character, state: number): Promise<void> {
  if (state !== 1) return;
  const id = c.businessId;
  if (id <= 0 || closing.has(id)) return;
  closing.add(id);
  try {
    const m = await member(id, c.characterId);
    if (!m?.owner) return;
    await forgetBusinessFleet(id);
    await endBusinessRentals(id);
    const live = [...allVehicles()].filter((v) => v.businessId === id && v.ownerCharacterId === 0);
    for (const v of live) {
      await Promise.all([v.saveSync(), v.savePosition(false), v.saveStats(), v.flushStorage()]).catch((e) => log.error(`Firmenfahrzeug ${v.id} speichern`, e));
    }
    let result: Awaited<ReturnType<typeof deleteBusinessRecords>>;
    try {
      result = await db().transaction((tx) => deleteBusinessRecords(tx, id, c.characterId));
    } catch (e) {
      log.error(`Firma ${id} schließen fehlgeschlagen – nichts geändert`, e);
      notify(p, 'red', 'Unternehmen', 'Das Unternehmen konnte nicht geschlossen werden. Bitte versuche es später erneut.');
      return;
    }
    if (!result) return; // schon geschlossen
    applyBankCredits([result.credit]);
    for (const o of characters.values()) {
      if (o.businessId !== id) continue;
      o.businessId = 0;
      o.inBusiness = false;
    }
    releasePropertiesInMemory(id);
    const moved = new Set(result.vehicleIds);
    for (const v of allVehicles()) {
      if (v.businessId !== id) continue;
      if (moved.has(v.id)) v.ownerCharacterId = c.characterId;
      v.businessId = 0;
    }
    await loadBusinessVehicleKeys(db(), id).catch((e) => log.error(`Firmenschlüssel ${id} neu laden`, e));
    emitBusinessMemberChanged(id, c.characterId, null);
    log.info(`Firma ${id} („${result.name}“) von Charakter ${c.characterId} geschlossen: ${result.cash} $ aufs Bankkonto, ${result.vehicleIds.length} Fahrzeuge übertragen`);
    notify(p, 'yellow', 'Unternehmen', 'Du hast das Unternehmen geschlossen!');
    if (result.cash > 0 || result.vehicleIds.length > 0) {
      notify(p, 'green', 'Unternehmen', `${result.cash.toLocaleString('de-DE')} $ wurden auf dein Bankkonto überwiesen, ${result.vehicleIds.length} Firmenfahrzeug(e) gehören jetzt dir.`, 15);
    }
  } finally {
    closing.delete(id);
  }
}

export async function exitBusiness(p: IvPlayer, c: Character, state: number): Promise<void> {
  if (state !== 1 || c.businessId <= 0) return;
  const m = await member(c.businessId, c.characterId);
  if (m?.owner) return; // Besitzer kann nur schließen (Bestand: Business ohne Besitzer)
  await removeMember(c.businessId, c.characterId);
  c.inBusiness = false;
  c.businessId = 0;
  notify(p, 'yellow', 'Unternehmen', 'Du hast das Unternehmen verlassen!');
}

/* ---------- Businesskonto ---------- */

export function pressEBank(p: IvPlayer, c: Character): boolean | Promise<boolean> {
  if (!nearAny(p, BANK_POINTS, RANGE)) return false;
  if (!c.inBusiness) {
    notify(p, 'red', 'Businesskonto', 'Du kannst nicht auf das Konto zugreifen!');
    return true;
  }
  return (async () => {
    const b = await businessInfo(c.businessId);
    if (!b) return true;
    p.triggerEvent('window_show', 'Fractionbank', JSON.stringify({ name: b.name, money: b.money, business: true }));
    p.triggerEvent('mouse_set', true);
    return true;
  })();
}

const validAmount = (a: number) => Number.isFinite(a) && a >= 0.01 && a <= BANK_MAX;

export async function bankWithdraw(p: IvPlayer, c: Character, amount: number): Promise<void> {
  if (!c.inBusiness || c.businessId < 1 || !validAmount(amount) || !nearAny(p, BANK_POINTS, ACTION_RANGE)) return;
  const m = await member(c.businessId, c.characterId);
  if (!m || !(m.owner || m.coOwner || m.bankPermission)) {
    notify(p, 'red', 'Businesskonto', 'Du darfst nicht auf das Konto zugreifen!');
    return;
  }
  if (!(await businessBankDebit(c.businessId, `${fullName(c)} hat Geld abgehoben`, amount, c.characterId))) {
    notify(p, 'red', 'Businesskonto', 'So viel Geld ist nicht auf dem Businesskonto vorhanden!');
    return;
  }
  c.handTransaction(`Geld vom Businesskonto abgehoben! Business: ${c.businessId}`, amount);
  logBusinessAction(c, 'bank_withdraw', logMoney(amount)); // ORGACT 14.12.2026: Protokoll der Unternehmensleitung
  notify(p, 'green', 'Businesskonto', 'Du hast Geld vom Businesskonto abgehoben!');
}

export async function bankDeposit(p: IvPlayer, c: Character, amount: number): Promise<void> {
  if (!c.inBusiness || c.businessId < 1 || !validAmount(amount) || !nearAny(p, BANK_POINTS, ACTION_RANGE)) return;
  if (!(await businessInfo(c.businessId))) return;
  if (c.moneyHand - amount < 0) {
    notify(p, 'red', 'Bargeld', 'So viel geld hast du nicht bei dir!');
    return;
  }
  const businessId = c.businessId;
  c.handTransaction(`Geld auf das Businesskonto eingezahlt! Business: ${businessId}`, -amount);
  // Audit 12.12.2026: Business inzwischen aufgelöst → Bargeld zurück statt verloren
  if (!(await businessBankTransaction(businessId, `${fullName(c)} hat Geld eingezahlt`, amount, c.characterId))) {
    c.handTransaction(`Einzahlung erstattet (Business ${businessId} existiert nicht mehr)`, amount);
    notify(p, 'red', 'Businesskonto', 'Das Business existiert nicht mehr – Einzahlung erstattet.');
    return;
  }
  logBusinessAction({ characterId: c.characterId, businessId }, 'bank_deposit', logMoney(amount)); // ORGACT 14.12.2026
  notify(p, 'green', 'Bargeld', 'Du hast Geld auf das Businesskonto eingezahlt!');
}

/* ---------- BusinessControl ---------- */

export function controlData(businessId: number): Record<string, unknown[]> {
  const st = [...allStations()];
  const oil = [...allOilPumps()];
  const shops = [...allShops()];
  const tat = [...allTattooShops()];
  const tun = [...tuningStores()];
  const bar = [...allBarbers()];
  return {
    freeFuelstation: st.filter((s) => s.sellable && s.ownerBusinessId <= 0).map((s) => ({ id: s.id, name: s.name, price: s.price })),
    boughtFuelstation: st.filter((s) => s.ownerBusinessId === businessId).map((s) => ({ id: s.id, name: s.name, fuelPrice: { benzin: s.benzin, diesel: s.diesel, electro: s.electro, kerosin: s.kerosin, fuel: s.liters } })),
    freeOilstation: oil.filter((o) => o.ownerBusinessId <= 0).map((o) => ({ id: o.id, price: o.price })),
    boughtOilstation: oil.filter((o) => o.ownerBusinessId === businessId).map((o) => ({ id: o.id, price: o.price })),
    freeShops: shops.filter((s) => s.sellable && !s.isGunstore && s.ownerBusinessId <= 0).map((s) => ({ id: s.id, name: s.description, price: s.price })),
    boughtShops: shops.filter((s) => s.ownerBusinessId === businessId).map((s) => ({ id: s.id, name: s.description })),
    freeTattoo: tat.filter((t) => t.ownerBusinessId <= 0).map((t) => ({ id: t.id, name: t.name, price: t.price })),
    boughtTattoo: tat.filter((t) => t.ownerBusinessId === businessId).map((t) => ({ id: t.id, name: t.name })),
    freeTuning: tun.filter((t) => t.businessOwnerId <= 0).map((t) => ({ id: t.id, name: t.name, price: t.price })),
    boughtTuning: tun.filter((t) => t.businessOwnerId === businessId).map((t) => ({ id: t.id, name: t.name })),
    freeBarber: bar.filter((b) => b.ownerBusinessId <= 0).map((b) => ({ id: b.id, name: b.name, price: b.price })),
    boughtBarber: bar.filter((b) => b.ownerBusinessId === businessId).map((b) => ({ id: b.id, name: b.name })),
  };
}

export function pressEControl(p: IvPlayer, c: Character): boolean | Promise<boolean> {
  if (!nearAny(p, CONTROL_POINTS, RANGE)) return false;
  if (!c.inBusiness) return true;
  return (async () => {
    if (!canManage(await member(c.businessId, c.characterId))) return true;
    p.triggerEvent('window_show', 'BusinessControl', JSON.stringify(controlData(c.businessId)));
    p.triggerEvent('chat_disable');
    return true;
  })();
}

async function controlAllowed(p: IvPlayer, c: Character): Promise<boolean> {
  if (!c.inBusiness || c.businessId < 1 || !nearAny(p, CONTROL_POINTS, ACTION_RANGE)) return false;
  if (!(await businessInfo(c.businessId))) return false;
  return canManage(await member(c.businessId, c.characterId));
}

export async function updateFuelPrice(p: IvPlayer, c: Character, id: number, benzin: number, diesel: number, electro: number, kerosin: number): Promise<void> {
  if (![benzin, diesel, electro, kerosin].every((v) => Number.isFinite(v) && v >= 1 && v <= 20)) return;
  if (!(await controlAllowed(p, c))) return;
  const s = stationById(id);
  if (!s || s.ownerBusinessId !== c.businessId) return;
  [s.benzin, s.diesel, s.electro, s.kerosin] = [round2(benzin), round2(diesel), round2(electro), round2(kerosin)];
  await db().execute('UPDATE `fuelstation` SET `benzin` = ?, `diesel` = ?, `electro` = ?, `kersoin` = ? WHERE `id` = ?', [s.benzin, s.diesel, s.electro, s.kerosin, id]);
  // ORGACT 14.12.2026: Protokoll der Unternehmensleitung
  logBusinessAction(c, 'business_price', `Benzin ${s.benzin} · Diesel ${s.diesel} · Elektro ${s.electro} · Kerosin ${s.kerosin}`, `Tankstelle ${id}`);
  notify(p, 'green', 'Tankstelle', 'Du hast den Preis geändert!');
}

interface Property { id: number; price: number; owner: () => number; setOwner: (b: number) => void; buyable: boolean }
interface Kind {
  header: string;
  /** 13.12.2026: Einstellung (live) */
  max: { get(): number };
  table: string;
  col: string;
  title: (id: number) => string;
  ok: string;
  /** Meldung bei erreichter Höchstzahl (n = aktuelle Einstellung) */
  limit: (n: number) => string;
  find: (id: number) => Property | undefined;
  count: (b: number) => number;
}
const prop = <T extends { id: number; price: number }>(o: T | undefined, get: (o: T) => number, set: (o: T, b: number) => void, buyable = true): Property | undefined =>
  o ? { id: o.id, price: o.price, owner: () => get(o), setOwner: (b) => set(o, b), buyable } : undefined;
const countOf = <T>(list: Iterable<T>, get: (o: T) => number, b: number) => [...list].filter((o) => get(o) === b).length;

export const KINDS: Record<'fuel' | 'oil' | 'store' | 'tattoo' | 'tuning' | 'barber', Kind> = {
  fuel: {
    header: 'Tankstelle', max: maxSetting('FuelStations', 'Tankstellen', 2), table: 'fuelstation', col: 'owningBusinessID', title: (id) => `Tankstelle ${id} gekauft`,
    ok: 'Du hast eine Tankstelle gekauft!', limit: () => 'Du kannst nicht mehr Tankstellen kaufen!',
    find: (id) => { const s = stationById(id); return prop(s, (o) => o.ownerBusinessId, (o, b) => (o.ownerBusinessId = b), s?.sellable === true); },
    count: (b) => countOf(allStations(), (o) => o.ownerBusinessId, b),
  },
  oil: {
    header: 'Ölpumpe', max: maxSetting('OilPumps', 'Ölpumpen', 4), table: 'oilstation', col: 'ownerBusinessID', title: (id) => `Ölpumpe ${id} gekauft`,
    ok: 'Du hast eine Ölpumpe gekauft!', limit: () => 'Du kannst nicht mehr Ölpumpen kaufen!',
    find: (id) => prop(oilPumpById(id), (o) => o.ownerBusinessId, (o, b) => (o.ownerBusinessId = b)),
    count: (b) => countOf(allOilPumps(), (o) => o.ownerBusinessId, b),
  },
  store: {
    header: 'Laden', max: maxSetting('Shops', 'Läden', 2), table: 'shop', col: 'ownerBusinessID', title: (id) => `Laden ${id} gekauft`,
    ok: 'Du hast einen Laden gekauft!', limit: () => 'Du kannst nicht mehr Läden kaufen!',
    find: (id) => { const s = shopById(id); return prop(s, (o) => o.ownerBusinessId, (o, b) => (o.ownerBusinessId = b), !!s && s.sellable && !s.isGunstore); },
    count: (b) => countOf(allShops(), (o) => o.ownerBusinessId, b),
  },
  tattoo: {
    header: 'Laden', max: maxSetting('TattooShops', 'Tattoostudios', 1), table: 'tattoo_shop', col: 'ownerBusinessID', title: (id) => `Tattoo Shop ${id} gekauft`,
    ok: 'Du hast einen Tattoo Shop gekauft!', limit: (n) => (n === 1 ? 'Du kannst nur ein Tattoostudio besitzen!' : `Du kannst höchstens ${n} Tattoostudios besitzen!`),
    find: (id) => prop(tattooShopById(id), (o) => o.ownerBusinessId, (o, b) => (o.ownerBusinessId = b)),
    count: (b) => countOf(allTattooShops(), (o) => o.ownerBusinessId, b),
  },
  tuning: {
    header: 'Laden', max: maxSetting('TuningStores', 'Tuning-Werkstätten', 1), table: 'tuning_store', col: 'businessOwnerID', title: (id) => `Tuning Werkstatt ${id} gekauft`,
    ok: 'Du hast eine Tuning Werkstatt gekauft!', limit: (n) => (n === 1 ? 'Du kannst nur eine Werkstatt besitzen!' : `Du kannst höchstens ${n} Werkstätten besitzen!`),
    find: (id) => prop([...tuningStores()].find((t) => t.id === id), (o) => o.businessOwnerId, (o, b) => (o.businessOwnerId = b)),
    count: (b) => countOf(tuningStores(), (o) => o.businessOwnerId, b),
  },
  barber: {
    header: 'Laden', max: maxSetting('Barbers', 'Friseure', 1), table: 'barbershop', col: 'ownerBusinessID', title: (id) => `Friseur ${id} gekauft`,
    ok: 'Du hast einen Friseur Laden gekauft!', limit: (n) => (n === 1 ? 'Du kannst nur einen Friseur besitzen!' : `Du kannst höchstens ${n} Friseure besitzen!`),
    find: (id) => prop(barberById(id), (o) => o.ownerBusinessId, (o, b) => (o.ownerBusinessId = b)),
    count: (b) => countOf(allBarbers(), (o) => o.ownerBusinessId, b),
  },
};

/** Gerade laufende Käufe je Objekt (doppelter Kauf durch schnelle Events) */
const buying = new Set<string>();

export async function buyProperty(p: IvPlayer, c: Character, kind: keyof typeof KINDS, id: number): Promise<void> {
  const k = KINDS[kind];
  if (!(await controlAllowed(p, c))) return;
  const o = k.find(id);
  if (!o) return;
  const max = k.max.get();
  if (k.count(c.businessId) >= max) {
    notify(p, 'red', k.header, k.limit(max));
    return;
  }
  if (o.owner() > 0 || !o.buyable || o.price <= 0) return;
  const key = `${kind}:${id}`;
  // Audit 12.12.2026: zusätzlich je Firma und Art sperren, sonst überschreiten parallele Käufe das Limit
  const bizKey = `biz:${c.businessId}:${kind}`;
  if (buying.has(key) || buying.has(bizKey)) return;
  buying.add(key);
  buying.add(bizKey);
  try {
    if (!(await businessBankDebit(c.businessId, k.title(id), o.price, c.characterId))) {
      notify(p, 'red', k.header, 'Es ist nicht genug Geld auf dem Konto!');
      return;
    }
    o.setOwner(c.businessId);
    await db().execute(`UPDATE \`${k.table}\` SET \`${k.col}\` = ? WHERE \`id\` = ?`, [c.businessId, id]);
    logBusinessAction(c, 'business_purchase', `${k.title(id)} für ${logMoney(o.price)}`); // ORGACT 14.12.2026
    notify(p, 'green', k.header, k.ok);
    p.triggerEvent('window_close', 'BusinessControl');
  } finally {
    buying.delete(key);
    buying.delete(bizKey);
  }
}

/* ---------- Laden: Waren ---------- */

function ownShopAtManage(p: IvPlayer, c: Character, range: number): Shop | undefined {
  if (c.businessId <= 0) return undefined;
  return [...allShops()].find((s) => s.ownerBusinessId === c.businessId && near(p, s.fill, range));
}

export function pressEManage(p: IvPlayer, c: Character): boolean | Promise<boolean> {
  const s = [...allShops()].find((x) => x.ownerBusinessId > 0 && near(p, x.fill, RANGE));
  if (!s) return false;
  if (c.businessId !== s.ownerBusinessId) return true;
  return (async () => {
    const m = await member(c.businessId, c.characterId);
    const orders: unknown[] = [];
    const prices: unknown[] = [];
    const stocks: unknown[] = [];
    const fills: unknown[] = [];
    for (const si of s.items.values()) {
      const d = itemDef(si.itemId);
      if (!d) continue;
      orders.push({ amount: 0, id: si.itemId, name: d.name, price: d.price * 5, image: d.image });
      stocks.push({ id: si.itemId, name: d.name, image: d.image, storage: si.storage });
      prices.push({ id: si.itemId, name: d.name, price: si.customPrice !== -1 ? si.customPrice : d.price, image: d.image });
      fills.push({ id: si.itemId, name: d.name, image: d.image });
    }
    p.triggerEvent('window_show', 'OverviewGoods', JSON.stringify({ manager: canManage(m), storeID: s.id, storeName: s.description, orders, prices, stocks, fills }));
    p.triggerEvent('mouse_set', true);
    return true;
  })();
}

export async function orderWarety(p: IvPlayer, c: Character, data: string): Promise<void> {
  const s = ownShopAtManage(p, c, ACTION_RANGE);
  if (!s) return;
  if (!(await businessInfo(c.businessId))) return;
  if (!canManage(await member(c.businessId, c.characterId))) return;
  let list: unknown;
  try {
    list = JSON.parse(data);
  } catch {
    return;
  }
  if (!Array.isArray(list)) return;
  const lines = new Map<number, number>();
  for (const e of list as { id?: unknown; amount?: unknown }[]) {
    const id = Number(e?.id);
    const amount = Number(e?.amount);
    if (!Number.isInteger(amount) || amount === 0) continue;
    if (amount < 0 || amount > 1000 || !s.items.has(id) || !crateOf(id)) return; // SEC-83
    lines.set(id, (lines.get(id) ?? 0) + amount);
  }
  if (lines.size === 0) return;
  let total = 0;
  for (const [id, amount] of lines) total += (itemDef(id)?.price ?? 0) * 5 * amount;
  if (total <= 0 || !(await businessBankDebit(c.businessId, 'Warenkisten gekauft!', total, c.characterId))) {
    notify(p, 'red', 'Business', 'Du hast nicht genug Geld auf dem Konto!');
    return;
  }
  for (const [id, amount] of lines) {
    await db().execute('INSERT INTO `business_store_order` (`businessID`, `itemID`, `amount`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `amount` = `amount` + VALUES(`amount`)', [c.businessId, id, amount]);
  }
  logBusinessAction(c, 'business_purchase', `Warenkisten für ${logMoney(total)}`, s.description); // ORGACT 14.12.2026
  notify(p, 'green', 'Business', 'Du hast Warenkisten bestellt! Hole diese ab!');
}

export async function setWaretyPrice(p: IvPlayer, c: Character, data: string, shopId: number): Promise<void> {
  const s = shopById(shopId);
  if (!s || c.businessId <= 0 || s.ownerBusinessId !== c.businessId || !near(p, s.fill, ACTION_RANGE)) return;
  if (!canManage(await member(c.businessId, c.characterId))) return;
  let list: unknown;
  try {
    list = JSON.parse(data);
  } catch {
    return;
  }
  if (!Array.isArray(list)) return;
  const changed: string[] = []; // ORGACT 14.12.2026
  for (const e of list as { id?: unknown; price?: unknown }[]) {
    const id = Number(e?.id);
    const price = roundMoney(Number(e?.price));
    const d = itemDef(id);
    const si = s.items.get(id);
    if (!d || !si || !Number.isFinite(price)) continue;
    const current = si.customPrice !== -1 ? si.customPrice : d.price;
    if (price === current) continue;
    if (price < d.price / 2) {
      notify(p, 'red', 'Shop', `Mindestpreis nicht eingehalten! Gegenstand: ${d.name}`);
      continue;
    }
    si.customPrice = price;
    await db().execute('UPDATE `shop_item` SET `customPrice` = ? WHERE `shop_id` = ? AND `item_id` = ?', [price, s.id, id]);
    changed.push(`${d.name} ${logMoney(price)}`);
  }
  // ORGACT 14.12.2026: Protokoll der Unternehmensleitung – nur tatsächlich geänderte Preise
  if (changed.length) logBusinessAction(c, 'business_price', changed.join(' · '), s.description);
  notify(p, 'green', 'Business', 'Du hast die Preise der Items angepasst!');
}

export async function addWaretyPackage(p: IvPlayer, c: Character, itemId: number, shopId: number): Promise<void> {
  const s = shopById(shopId);
  if (!s || c.businessId <= 0 || s.ownerBusinessId !== c.businessId || !near(p, s.fill, ACTION_RANGE)) return;
  const cr = crateOf(itemId);
  const si = s.items.get(itemId);
  const d = itemDef(itemId);
  if (!cr || !si || !d) return;
  if (c.inv.hasItem(cr.crate)) c.inv.takeItem(cr.crate, 1);
  else if (c.inv.hasBackpackItem(cr.crate)) c.inv.takeBackpackItem(cr.crate, 1);
  else {
    notify(p, 'red', 'Laden', 'Du hast keine Kiste dafür!');
    return;
  }
  si.storage += 10;
  await db().execute('UPDATE `shop_item` SET `storage` = ? WHERE `shop_id` = ? AND `item_id` = ?', [si.storage, s.id, itemId]);
  notify(p, 'green', 'Laden', `Du hast eine Kiste aufgemacht! Gegenstand: ${d.name}`);
}

/* ---------- Warenabholung (Paleto) ---------- */

export function pressEPickup(p: IvPlayer, c: Character): boolean {
  if (!near(p, PICKUP, 2.5)) return false;
  if (c.businessId > 0) {
    p.triggerEvent(
      'window_show',
      'NativeUI',
      JSON.stringify({
        windowTitle: 'Warenabholung',
        options: [
          { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
          ...CRATES.map((x, i) => ({ id: i + 1, title: x.title, description: 'Warenkiste für den Laden abholen', function: x.event })),
        ],
      }),
    );
  }
  return true;
}

export async function pickupCrate(p: IvPlayer, c: Character, item: number): Promise<void> {
  if (c.businessId <= 0) {
    p.triggerEvent('window_force', 'NativeUI');
    return;
  }
  if (!near(p, PICKUP, ACTION_RANGE)) return;
  const cr = crateOf(item)!;
  const [row] = await db().query('SELECT `amount` FROM `business_store_order` WHERE `businessID` = ? AND `itemID` = ? LIMIT 1', [c.businessId, item]);
  if (!row) return;
  if (Number(row.amount) <= 0) {
    notify(p, 'red', 'Business', 'Du hast keine Kiste bestellt!');
    return;
  }
  // Audit 12.12.2026: erst atomar abziehen, dann ausgeben (kein Dupe-Fenster während des awaits)
  const businessId = c.businessId;
  const res = await db().execute('UPDATE `business_store_order` SET `amount` = `amount` - 1 WHERE `businessID` = ? AND `itemID` = ? AND `amount` > 0', [businessId, item]);
  if (res.affectedRows === 0) return;
  if (!c.inv.addItemSelfSelect(cr.crate, 1)) {
    await db().execute('UPDATE `business_store_order` SET `amount` = `amount` + 1 WHERE `businessID` = ? AND `itemID` = ?', [businessId, item]);
    notify(p, 'red', 'Inventar', 'Du hast nicht genug Platz!');
    return;
  }
  notify(p, 'green', 'Business', 'Du hast eine Kiste abgeholt!');
}

/* ---------- Registrieren ---------- */

export function registerBusiness(): void {
  onPressE('businessPickup', pressEPickup);
  onPressE('businessTownHall', pressETownHall);
  onPressE('businessManage', pressEManage);
  onPressE('businessControl', pressEControl);
  onPressE('businessBank', pressEBank);

  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) => async (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) await fn(p, c, ...a);
  };
  onClient('CreateCompanyEvent_create', [arg.str(64)] as const, withChar(createCompany), { requireExpectation: true });
  onClient('yesNo_deleteBusiness', [arg.int(), arg.int()] as const, withChar((p, c, _id: number, st: number) => deleteBusiness(p, c, st)), { requireExpectation: true });
  onClient('yesNo_exitBusiness', [arg.int(), arg.int()] as const, withChar((p, c, _id: number, st: number) => exitBusiness(p, c, st)), { requireExpectation: true });
  const money = arg.money(-1e12, 1e12);
  onClient('businessbank_withdraw', [money] as const, withChar(bankWithdraw));
  onClient('businessbank_deposit', [money] as const, withChar(bankDeposit));
  const price = arg.num(-1e6, 1e6);
  onClient('businessControl_update', [arg.int(), price, price, price, price] as const, withChar(updateFuelPrice));
  for (const [ev, kind] of [
    ['businessControl_buyFuelstation', 'fuel'], ['businessControl_buyOil', 'oil'], ['businessControl_buyStore', 'store'],
    ['businessControl_buyTattoo', 'tattoo'], ['businessControl_buyTuning', 'tuning'], ['businessControl_buyBarber', 'barber'],
  ] as const) {
    onClient(ev, [arg.int()] as const, withChar((p, c, id: number) => buyProperty(p, c, kind, id)));
  }
  onClient('store_orderWarety', [arg.str(20_000)] as const, withChar(orderWarety));
  onClient('store_setWaretyPrice', [arg.str(20_000), arg.int()] as const, withChar(setWaretyPrice));
  onClient('store_addWaretyPackage', [arg.int(), arg.int()] as const, withChar(addWaretyPackage));
  for (const x of CRATES) onClient(x.event, [], withChar((p, c) => pickupCrate(p, c, x.item)));
}
