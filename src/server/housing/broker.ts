import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { despawnAndForget, vehicleByEntity, vehicleById, type IvVehicle } from '../vehicles/vehicle';
import { deleteVehicleRecords, vehicleHasStoredItems } from '../vehicles/delete-records';
import { stillSpawned, withVehicleLock } from '../vehicles/garage';
import { allHouses, houseById, resetHouseOccupancy, type House } from './houses';
import { allStorages, countStorages, removeKeys, storageById, storageLimit } from './storage';
import { roundMoney } from '../../shared/math';
import { defineSetting } from '../core/server-settings';
import { hasOpenLoan, LOAN_LOCK_TEXT } from '../economy/loans';

/**
 * Makler und Export-Händler (RemoteEvent/Broker/BrokerEvent.cs, ItemRessource Item 96 „Vertrag“, PressE „Export Händler“).
 *
 * Ablauf wie im Bestand: Der Makler (Job 4) benutzt den Vertrag beim Eigentümer (3 m) im Fahrzeug, an der Haustür
 * (3 m) oder am Lagertor (2 m). Er trägt Käufer und Preis ein (mind. halber Neupreis), der Eigentümer bestätigt, dann
 * der Käufer. Käufer zahlt den Preis, Eigentümer erhält 80 %, Makler 5 %. Häuser kann der Makler auch an den Staat
 * vermitteln (50 % des Hauspreises). Der Export-Händler kauft eigene Fahrzeuge für 50 % und löscht sie.
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-52: Alle Makler-Events vertrauten dem Client (ID, Art, Eigentümer, Käufer, Preis). Jeder konnte so fremde
 *   Fahrzeuge/Häuser/Lager an sich übertragen, beliebige Preise setzen oder mit `broker_accept` + „Export Händler“
 *   jedes Fahrzeug löschen und dabei einen frei gewählten Betrag erhalten; `broker_acceptHouseState` verkaufte das
 *   eigene Haus ohne Makler. Jetzt liegen Vertrag und Angebote serverseitig; jeder Schritt prüft Person, Gegenstand,
 *   Eigentum und Preis erneut.
 * - BUG-67: Das Staats-Angebot zeigte 35 % des Hauspreises an, ausgezahlt wurden 50 % (Knopf „50% Gebühr“). Die
 *   Anzeige zeigt jetzt den ausgezahlten Betrag.
 * - Angebote verfallen nach 10 Minuten oder wenn ein Beteiligter den Server verlässt (Bestand: kein Zustand).
 * - Export löscht zusätzlich die Schlüssel des Fahrzeugs (`vehicle_key`), die sonst verwaist bleiben.
 */
const log = createLogger('broker');

const ITEM_CONTRACT = 96;
const BROKER_JOB = 4;
const OWNER_RANGE = 3;
const HOUSE_RANGE = 3;
const STORAGE_RANGE = 2;
const OFFER_TTL = 10 * 60_000;
/**
 * 13.12.2026 (Betreiberwunsch „alles Sinnvolle live in /settings“): Anteile und Mindestpreis als Einstellungen,
 * Standard = bisherige feste Werte (Verkäufer 80 %, Makler 5 %, Staat 50 %, Export 50 %, Mindestpreis 50 %).
 */
const CATEGORY = 'Immobilien';
const pct = (key: string, label: string, def: number, hint?: string) =>
  defineSetting({ key: `broker.${key}`, label, category: CATEGORY, type: 'int', default: def, min: 0, max: 100, ...(hint ? { hint } : {}) });
export const BROKER_SETTINGS = {
  sellerShare: pct('sellerSharePercent', 'Makler: Anteil des Verkäufers am Kaufpreis (%)', 80, 'Rest des Kaufpreises verbleibt beim Staat'),
  brokerShare: pct('brokerSharePercent', 'Makler: Provision des Maklers vom Kaufpreis (%)', 5),
  stateShare: pct('stateSharePercent', 'Makler: Hausverkauf an den Staat (% des Hauspreises)', 50),
  exportShare: pct('exportSharePercent', 'Export-Händler: Ankauf eigener Fahrzeuge (% des Neupreises)', 50),
  minPrice: pct('minPricePercent', 'Makler: Mindestpreis (% des Neupreises)', 50),
};
const share = (s: { get(): number }) => s.get() / 100;
export const EXPORT_NAME = 'Export Händler';
export const EXPORT_POINTS: readonly { pos: Vec3; range: number }[] = [
  { pos: { x: -132.74773, y: -2384.0002, z: 6.0000024 }, range: 5 },
  { pos: { x: -1799.1416, y: -1225.1027, z: 1.5877002 }, range: 8 },
  { pos: { x: -1271.8888, y: -2307.5295, z: 13.944559 }, range: 10 },
];

type Kind = 'vehicle' | 'house' | 'storage';
interface Deal {
  kind: Kind;
  id: number;
  brokerId: number;
  sellerId: number;
  buyerId: number;
  price: number;
  stage: 'draft' | 'seller' | 'buyer';
  at: number;
}
/** je Makler (Charakter-ID) der zuletzt benutzte Vertrag bzw. das laufende Angebot */
const deals = new Map<number, Deal>();
/** Staats-Angebote je Hausbesitzer (Charakter-ID) → Haus-ID */
const stateOffers = new Map<number, { houseId: number; at: number }>();
/** Export-Angebote je Charakter-ID */
const exportOffers = new Map<number, { vehicleId: number; price: number; at: number }>();

export function clearBroker(): void {
  deals.clear();
  stateOffers.clear();
  exportOffers.clear();
}

const fresh = (at: number) => Date.now() - at <= OFFER_TTL;
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const online = () => [...characters.values()].filter((c) => c.loaded);
const byCharId = (id: number) => online().find((c) => c.characterId === id);
const byName = (name: string) => online().find((c) => fullName(c).toLowerCase() === name.trim().toLowerCase());
const flags = (kind: Kind) => ({ isStorage: kind === 'storage', isHouse: kind === 'house' });

function showBroker(p: IvPlayer, data: Record<string, unknown>): void {
  p.triggerEvent('window_show', 'Broker', JSON.stringify(data));
  p.triggerEvent('mouse_set', true);
}

/** aktueller Eigentümer (Charakter-ID) des Gegenstands, 0 wenn keiner/unbekannt */
function ownerOf(kind: Kind, id: number): number {
  if (kind === 'vehicle') return vehicleById(id)?.ownerCharacterId ?? 0;
  if (kind === 'house') {
    const h = houseById(id);
    return h && h.sold ? h.ownerCharacterId : 0;
  }
  return storageById(id)?.ownerCharacterId ?? 0;
}
/** 13.12.2026 Kredite: auf Fahrzeug/Haus läuft ein Kredit → weder verkauf- noch übertragbar (economy/loans.ts) */
const loanLocked = (kind: Kind, id: number) => kind !== 'storage' && hasOpenLoan(kind, id);
function basePrice(kind: Kind, id: number): number | undefined {
  if (kind === 'vehicle') return vehicleById(id)?.price;
  if (kind === 'house') return houseById(id)?.price;
  return storageById(id)?.price;
}

/* ---------- Item 96 Vertrag ---------- */
function useContract(p: IvPlayer, c: Character): void {
  if (c.jobId !== BROKER_JOB) return;
  const near = (ownerId: number) => {
    const o = ownerId > 0 ? byCharId(ownerId) : undefined;
    return o && p.distanceTo(o.player.position) <= OWNER_RANGE ? o : undefined;
  };
  const open = (kind: Kind, id: number, owner: Character) => {
    c.inv.takeItem(ITEM_CONTRACT, 1);
    deals.set(c.characterId, { kind, id, brokerId: c.characterId, sellerId: owner.characterId, buyerId: 0, price: 0, stage: 'draft', at: Date.now() });
    showBroker(p, { id, ...flags(kind), name: '', owner: fullName(owner), price: 0, sendRequest: false, firstRequest: false, ownRequest: false, requestFrom: '' });
  };
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (ent) {
    const v = vehicleByEntity(ent);
    if (!v || v.id <= 0) return;
    if (v.nontradeable) return notify(p, 'red', 'Broker', 'Das Fahrzeug kann nicht weitergegeben werden!');
    if (loanLocked('vehicle', v.id)) return notify(p, 'red', 'Broker', LOAN_LOCK_TEXT);
    const owner = near(v.ownerCharacterId);
    if (owner) open('vehicle', v.id, owner);
    return;
  }
  for (const h of allHouses()) {
    if (!h.sold || p.distanceTo({ x: h.x, y: h.y, z: h.z }) > HOUSE_RANGE) continue;
    const owner = near(h.ownerCharacterId);
    if (owner && loanLocked('house', h.id)) return notify(p, 'red', 'Broker', LOAN_LOCK_TEXT);
    if (owner) return open('house', h.id, owner);
  }
  const storage = [...allStorages()].find((s) => s.ownerCharacterId >= 1 && p.distanceTo({ x: s.x, y: s.y, z: s.z }) <= STORAGE_RANGE && near(s.ownerCharacterId));
  if (storage) open('storage', storage.id, near(storage.ownerCharacterId)!);
}
/* ---------- Schritt 1: Makler trägt Käufer und Preis ein ---------- */
export function brokerRequest(p: IvPlayer, c: Character, isStorage: boolean, isHouse: boolean, id: number, name: string, price: number): void {
  const d = deals.get(c.characterId);
  const kind: Kind = isStorage ? 'storage' : isHouse ? 'house' : 'vehicle';
  if (!d || d.stage !== 'draft' || !fresh(d.at) || d.kind !== kind || d.id !== id) return;
  const base = basePrice(kind, id);
  if (base === undefined || ownerOf(kind, id) !== d.sellerId) return;
  if (loanLocked(kind, id)) return notify(p, 'red', 'Verkauf', LOAN_LOCK_TEXT);
  if ((base * BROKER_SETTINGS.minPrice.get()) / 100 > price) return notify(p, 'red', 'Verkauf', 'Der Betrag ist nicht gültig! Der Mindestbetrag muss eingehalten werden!');
  const buyer = byName(name);
  const seller = byCharId(d.sellerId);
  if (!buyer || !seller) return notify(p, 'red', 'Verkauf', 'Die Person ist nicht in der Stadt!');
  Object.assign(d, { buyerId: buyer.characterId, price: roundMoney(price), stage: 'seller', at: Date.now() });
  showBroker(seller.player, { id, ...flags(kind), name: fullName(buyer), owner: fullName(seller), price: d.price, sendRequest: true, firstRequest: true, ownRequest: false, requestFrom: fullName(c) });
}

const dealFor = (c: Character, role: 'sellerId' | 'buyerId', stage: Deal['stage']) =>
  [...deals.values()].find((d) => d[role] === c.characterId && d.stage === stage && fresh(d.at));

/* ---------- Schritt 2: Eigentümer bestätigt ---------- */
export function acceptFirst(_p: IvPlayer, c: Character): void {
  const d = dealFor(c, 'sellerId', 'seller');
  if (!d || ownerOf(d.kind, d.id) !== c.characterId) return;
  if (loanLocked(d.kind, d.id)) return notify(c.player, 'red', 'Verkauf', LOAN_LOCK_TEXT);
  const buyer = byCharId(d.buyerId);
  const broker = byCharId(d.brokerId);
  if (!buyer) return;
  d.stage = 'buyer';
  d.at = Date.now();
  showBroker(buyer.player, { id: d.id, ...flags(d.kind), name: fullName(buyer), owner: fullName(c), price: d.price, sendRequest: true, firstRequest: false, ownRequest: false, requestFrom: broker ? fullName(broker) : '' });
}

/* ---------- Schritt 3: Käufer bestätigt und zahlt ---------- */
export async function acceptSecond(p: IvPlayer, c: Character): Promise<void> {
  const d = dealFor(c, 'buyerId', 'buyer');
  if (!d) return;
  if (c.moneyHand - d.price < 0) return notify(p, 'red', 'Makler', 'Du hast nicht genug Geld mit!');
  const seller = byCharId(d.sellerId);
  if (!seller || ownerOf(d.kind, d.id) !== seller.characterId) return;
  if (loanLocked(d.kind, d.id)) return notify(p, 'red', 'Makler', LOAN_LOCK_TEXT);
  const broker = byCharId(d.brokerId);
  if (!broker) return notify(p, 'red', 'Makler', 'Der Makler ist nicht vor Ort!');
  const sellerName = fullName(seller);
  const buyerName = fullName(c);
  let what: string;
  if (d.kind === 'house') {
    if (c.ownHouse > 0) return notify(p, 'red', 'Makler', 'Du hast bereits ein Haus!');
    const h = houseById(d.id)!;
    // Audit 12.12.2026: Schlüssel des Verkäufers gelten nicht weiter, Mieteinnahmen bekommt der Verkäufer
    void resetHouseOccupancy(h, seller, false, c.characterId).catch((e) => log.error(`Haus ${h.id}: Aufräumen beim Verkauf fehlgeschlagen`, e)); // Gesamtprüfung 13.12.2026: Käufer behält nur eigene Autos in der Hausgarage
    h.ownerCharacterId = c.characterId;
    c.ownHouse = h.id;
    seller.ownHouse = 0;
    what = `Haus mit der Hausnummer ${d.id}`;
    notify(seller.player, 'green', 'Makler', `Du hast dein Haus für $${d.price} verkauft!`);
    notify(p, 'green', 'Makler', `Du hast dein Haus für $${d.price} gekauft!`);
  } else if (d.kind === 'storage') {
    if (countStorages(c) >= storageLimit()) return notify(p, 'red', 'Makler', `Du hast bereits ${storageLimit()} Lagerhallen!`);
    const st = storageById(d.id)!;
    st.ownerCharacterId = c.characterId;
    // Audit 12.12.2026: Schlüssel des Verkäufers (und weitergegebene) gelten nicht weiter – wie beim Haus
    st.keys.clear();
    void removeKeys('storage_key', 'storageID', st.id).catch((e) => log.error(`Lager ${st.id}: Schlüssel beim Verkauf nicht gelöscht`, e));
    countStorages(c);
    countStorages(seller);
    what = `Lagerhalle mit der ID ${d.id}`;
    notify(seller.player, 'green', 'Makler', `Du hast die Lagerhalle für $${d.price} verkauft!`);
    notify(p, 'green', 'Makler', `Du hast die Lagerhalle für $${d.price} gekauft!`);
  } else {
    const veh = vehicleById(d.id)!;
    veh.ownerCharacterId = c.characterId;
    // Audit 12.12.2026: alte Fahrzeugschlüssel ungültig
    veh.keys.clear();
    void removeKeys('vehicle_key', 'vehicleID', veh.id).catch((e) => log.error(`Fahrzeug ${veh.id}: Schlüssel beim Verkauf nicht gelöscht`, e));
    what = `Fahrzeug mit der ID ${d.id}`;
    notify(seller.player, 'green', 'Makler', `Du hast das Fahrzeug für $${d.price} verkauft!`);
    notify(p, 'green', 'Makler', `Du hast das Fahrzeug für $${d.price} gekauft!`);
  }
  deals.delete(d.brokerId);
  c.handTransaction(`${what} von ${sellerName} gekauft`, -d.price);
  seller.handTransaction(`${what} an ${buyerName} verkauft`, roundMoney(d.price * share(BROKER_SETTINGS.sellerShare)));
  broker.handTransaction(`${what} an ${buyerName} verkauft`, roundMoney(d.price * share(BROKER_SETTINGS.brokerShare)));
  log.info(`${what}: ${sellerName} → ${buyerName} für ${d.price} (Makler ${fullName(broker)})`);
  if (d.kind === 'house') {
    await db().execute('UPDATE `house` SET `ownerCharacterID` = ? WHERE `id` = ?', [c.characterId, d.id]);
    await db().execute('UPDATE `characters` SET `ownHouse` = ? WHERE `id` = ?', [d.id, c.characterId]);
    await db().execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ?', [seller.characterId]);
  } else if (d.kind === 'storage') {
    await db().execute('UPDATE `storage` SET `ownerCharacterID` = ? WHERE `id` = ?', [c.characterId, d.id]);
  } else {
    await db().execute('UPDATE `character_vehicles` SET `ownerCharacterID` = ? WHERE `id` = ?', [c.characterId, d.id]);
  }
}

/* ---------- Verkauf an den Staat (nur Häuser) ---------- */
export function sellState(_p: IvPlayer, c: Character, id: number): void {
  const d = deals.get(c.characterId);
  if (!d || d.stage !== 'draft' || !fresh(d.at) || d.kind !== 'house' || d.id !== id) return;
  const h = houseById(id);
  if (!h || ownerOf('house', id) !== d.sellerId) return;
  if (loanLocked('house', id)) return notify(c.player, 'red', 'Verkauf', LOAN_LOCK_TEXT);
  const owner = byCharId(d.sellerId);
  if (!owner) return;
  deals.delete(c.characterId);
  stateOffers.set(owner.characterId, { houseId: id, at: Date.now() });
  showBroker(owner.player, { id, isHouse: true, isStorage: false, name: 'Staat', owner: fullName(owner), price: roundMoney(h.price * share(BROKER_SETTINGS.stateShare)), sendRequest: true, firstRequest: false, ownRequest: false });
}

export async function acceptHouseState(p: IvPlayer, c: Character): Promise<void> {
  const offer = stateOffers.get(c.characterId);
  if (!offer || !fresh(offer.at)) return;
  const h: House | undefined = houseById(offer.houseId);
  if (!h || c.ownHouse !== h.id || !h.sold || h.ownerCharacterId !== c.characterId) return;
  if (loanLocked('house', h.id)) return notify(p, 'red', 'Makler', LOAN_LOCK_TEXT);
  stateOffers.delete(c.characterId);
  c.handTransaction('Hausverkauf', roundMoney(h.price * share(BROKER_SETTINGS.stateShare)));
  c.ownHouse = 0;
  h.sold = false;
  h.ownerCharacterId = 0;
  h.ownerBusinessId = 0;
  notify(p, 'green', 'Makler', 'Du hast dein Haus verkauft!');
  await resetHouseOccupancy(h, c, true, 0); // Gesamtprüfung 13.12.2026: Staat → alle Autos aus der Hausgarage umsetzen
  await db().execute('UPDATE `house` SET `ownerCharacterID` = NULL, `ownerBusinessID` = NULL, `sold` = 0 WHERE `id` = ?', [h.id]);
  await db().execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ?', [c.characterId]);
}

/* ---------- Export-Händler ---------- */
const atExport = (p: IvPlayer) => EXPORT_POINTS.some((e) => p.distanceTo(e.pos) <= e.range);

function pressEExport(p: IvPlayer, c: Character): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent || !atExport(p)) return false;
  const v = vehicleByEntity(ent);
  if (!v || v.id <= 0) return false;
  if (v.nontradeable) {
    notify(p, 'red', 'Export', 'Du kannst das Fahrzeug nicht verkaufen!');
    return true;
  }
  if (v.ownerCharacterId !== c.characterId) {
    notify(p, 'red', 'Export', 'Du bist nicht der Besitzer!');
    return true;
  }
  if (loanLocked('vehicle', v.id)) {
    notify(p, 'red', 'Export', LOAN_LOCK_TEXT);
    return true;
  }
  if (vehicleHasStoredItems(v)) {
    // Gesamtprüfung 13.12.2026: Inhalt ging beim Export bisher ohne Hinweis verloren – erst ausräumen lassen
    notify(p, 'red', 'Export', storageNotEmptyText(v));
    return true;
  }
  const price = roundMoney(v.price * share(BROKER_SETTINGS.exportShare));
  exportOffers.set(c.characterId, { vehicleId: v.id, price, at: Date.now() });
  showBroker(p, { id: v.id, isHouse: false, name: EXPORT_NAME, owner: fullName(c), price, sendRequest: true, ownRequest: true, firstRequest: false });
  return true;
}

export async function acceptExport(p: IvPlayer, c: Character, name: string): Promise<void> {
  if (name !== EXPORT_NAME) return; // Bestand: broker_accept wirkt nur beim Export-Händler
  const offer = exportOffers.get(c.characterId);
  if (!offer || !fresh(offer.at)) return;
  exportOffers.delete(c.characterId);
  const v = vehicleById(offer.vehicleId);
  if (!v || v.ownerCharacterId !== c.characterId || v.nontradeable || !atExport(p)) return;
  if (loanLocked('vehicle', v.id)) return notify(p, 'red', 'Export', LOAN_LOCK_TEXT);
  // Gesamtprüfung 13.12.2026: unter der Fahrzeugsperre (wie Einparken/Abschleppen), damit nichts parallel läuft
  await withVehicleLock(p, v.id, 'Export', () => exportLocked(p, c, v, offer.price));
}

/** Gesamtprüfung 13.12.2026: Hinweis, wenn Kofferraum/Handschuhfach (Camper-Lager) beim Export nicht leer sind */
const storageNotEmptyText = (v: IvVehicle) =>
  v.camper ? 'Räume zuerst Kofferraum, Handschuhfach und Camper-Lager aus!' : 'Räume zuerst Kofferraum und Handschuhfach aus!';

/**
 * Gesamtprüfung 13.12.2026: Export unter der Fahrzeugsperre. Vorher Inhalt prüfen (Spielergut nicht stillschweigend
 * löschen). Dann despawnen, offene Behälter-Schreibvorgänge abwarten (flushStorage, wie garage.ts) und das Fahrzeug
 * samt ALLER abhängigen Tabellen in einer Transaktion löschen (vehicles/delete-records.ts). Geld erst nach
 * erfolgreichem Löschen – bisher wurde zuerst gezahlt und dann einzeln ohne Transaktion gelöscht.
 */
async function exportLocked(p: IvPlayer, c: Character, v: IvVehicle, price: number): Promise<void> {
  if (!stillSpawned(v) || v.ownerCharacterId !== c.characterId) return;
  if (vehicleHasStoredItems(v)) return notify(p, 'red', 'Export', storageNotEmptyText(v));
  despawnAndForget(v);
  await v.flushStorage();
  let deleted = false;
  try {
    deleted = await db().transaction((tx) => deleteVehicleRecords(tx, v.id, { ownerCharacterId: c.characterId }));
  } catch (e) {
    log.error(`Export: Fahrzeug ${v.id} löschen`, e);
  }
  if (!deleted) {
    log.warn(`Export: Fahrzeug ${v.id} von ${fullName(c)} konnte nicht gelöscht werden – keine Auszahlung`);
    return notify(p, 'red', 'Export', 'Der Verkauf ist fehlgeschlagen. Melde dich beim Support.');
  }
  notify(p, 'green', EXPORT_NAME, `Du hast dein Fahrzeug für $${price} verkauft!`);
  c.handTransaction('Fahrzeug verkauft am Export Händler', price);
  log.info(`Export: Fahrzeug ${v.id} von ${fullName(c)} für ${price}`);
}

/* ---------- Registrierung ---------- */
export function registerBroker(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = arg.int(0, 1_000_000);
  // Bestand: (isStorage, isHouse, id, owner, name, price) – owner wird ignoriert, der Server kennt den Eigentümer
  onClient('broker_request', [arg.bool(), arg.bool(), id, arg.str(128), arg.str(128), arg.money(0, 1_000_000_000)] as const, withChar((p, c, isStorage, isHouse, i, _owner, name, price) => brokerRequest(p, c, isStorage, isHouse, i, name, price)));
  onClient('broker_accept_first', [], withChar(acceptFirst));
  onClient('broker_accept_second', [], withChar(acceptSecond));
  onClient('broker_sellState', [id] as const, withChar(sellState));
  onClient('broker_acceptHouseState', [], withChar(acceptHouseState));
  // Bestand: (isStorage, isHouse, id, name, price, requestFrom) – nur name wird gebraucht
  onClient('broker_accept', [arg.optional(arg.bool(), false), arg.optional(arg.bool(), false), arg.optional(id, 0), arg.str(128)] as const, withChar((p, c, _s, _h, _i, name) => acceptExport(p, c, name)));
  registerItemUse(ITEM_CONTRACT, (p, c) => useContract(p, c));
  onPressE('export', pressEExport);
  hooks.playerLeaving.add('broker', (p) => {
    const c = characterOf(p);
    if (!c) return;
    for (const [k, d] of deals) if (d.brokerId === c.characterId || d.sellerId === c.characterId || d.buyerId === c.characterId) deals.delete(k);
    stateOffers.delete(c.characterId);
    exportOffers.delete(c.characterId);
  });
}
