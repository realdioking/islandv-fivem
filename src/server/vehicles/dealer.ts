import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { trackAchievement } from '../character/achievements';
import { businessBankDebit } from '../business/bank';
import { loadConfig } from '../core/config';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { sendWebhook } from '../core/discord';
import { trackEntity } from '../core/entity-registry';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { addBlip, createWorldPed, removeWorldItem } from '../core/world-entities';
import { world } from '../core/world';
import { requestPayment } from '../economy/payment';
import { checkFinance, createLoan, financeDescription, financeInfo, LoanLimitError, rememberLoan, type LoanQuote } from '../economy/loans';
import { debitFractionMoneyIfCovered } from '../fraction/bank';
import { memberRight } from '../fraction/member-rights';
import { RIGHT_GANG_DEALER } from '../fraction/economy-rights';
import { logBusinessAction } from '../fraction/service-log';
import { onPressE } from '../keypress/press-e';
import { setBusinessKeyLookup } from './access';
import { onVehicleExit, speedCapFor } from './loading';
import { spawnType } from './model-type';
import { roundMoney } from '../../shared/math';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, scaledSetting } from '../core/tuning';

/**
 * VEH-03 Autohaus: Load/LoadVehicleshop.cs, Handler/VehicleShop/*, RemoteEvent/VehicleShops/VehicleShopEvent.cs,
 * PressEEvent (Fahrzeughändler). Ausstellungsfahrzeuge, Angebot mit Rotation, Vorschau im eigenen Routing-Bucket,
 * Kauf privat (Zahlungsauswahl, Rabatt-Gutscheine 116–118), für die Fraktion (Leader) und fürs Unternehmen,
 * Probefahrt am Flughafen.
 *
 * SEC-44: carshop_buycar/-Fraction/-Business und carshop_tryVeh nahmen Fahrzeug-ID und Fahrzeugtyp (→ Garage) vom
 * Client, ohne zu prüfen, ob der Händler das Fahrzeug anbietet oder der Spieler am Händler steht: jedes Fahrzeug
 * der Tabelle (auch nicht verkäufliche) ließ sich von überall kaufen bzw. Probe fahren; carshop_left/right
 * spawnten beliebige Modelle. Jetzt nur Fahrzeuge aus dem Angebot des geöffneten Händlers, Typ vom Server.
 */
const log = createLogger('dealer');
const OPEN_RANGE = 2.5;
const SHOWROOM_RANGE = 15;
const VOUCHERS: [item: number, percent: number][] = [
  [118, 0.5],
  [117, 0.3],
  [116, 0.1],
];
const CAMPERS = new Set([668, 671]);
/** Garagen für Neuwagen nach Fahrzeugtyp; Sonderfahrzeuge 167–169, 395, 403 nach 57 */
const NEW_CAR_GARAGE: Record<number, number> = { 0: 6, 1: 7, 2: 35, 3: 30, 4: 29 };
const SPECIAL_GARAGE_VEHICLES = new Set([167, 168, 169, 395, 403]);
/* 13.12.2026 (Betreiberwunsch): Probefahrt und Angebotswechsel live über /settings (Kategorie „Autohaus“) */
const DEALER_CATEGORY = 'Autohaus';
const S_TEST_PRICE = defineSetting({ key: 'dealer.testDrivePrice', label: 'Probefahrt: Preis ($)', category: DEALER_CATEGORY, type: 'int', default: 5000, min: 0, max: 1_000_000 });
const TEST_DRIVE_MS = scaledSetting('dealer.testDriveMinutes', 'Probefahrt: Dauer', DEALER_CATEGORY, MINUTES_MS, 5 * 60_000, { min: 1, max: 60 });
const S_ROTATE_MIN = defineSetting({ key: 'dealer.rotateMinDays', label: 'Angebotswechsel: frühestens nach (Tage)', category: DEALER_CATEGORY, type: 'int', default: 10, min: 1, max: 365 });
const S_ROTATE_SPREAD = defineSetting({ key: 'dealer.rotateRandomDays', label: 'Angebotswechsel: Zufallsspanne (Tage)', category: DEALER_CATEGORY, type: 'int', default: 8, min: 1, max: 365, hint: 'Wechsel nach frühestens + 0 … Spanne−1 Tagen (Standard 10–17)' });
const S_DEALER_SHARE = defineSetting({ key: 'dealer.dealerSharePercent', label: 'Privatkauf: Anteil für die Autohaus-Kasse (% des Listenpreises)', category: DEALER_CATEGORY, type: 'number', default: 3, min: 0, max: 100 });
export const TEST_DRIVE = {
  /** live: Einstellung dealer.testDrivePrice */
  get price(): number {
    return S_TEST_PRICE.get();
  },
  bucketBase: 50000,
  spawn: { x: -980.0716, y: -3348.6865, z: 14.793616 },
  heading: 60.81616,
  /** live: Einstellung dealer.testDriveMinutes */
  get durationMs(): number {
    return TEST_DRIVE_MS();
  },
  vehicleId: -1003,
};
const SHOWROOM_BUCKET_BASE = 60000;

export interface Offer {
  vehId: number;
  displayName: string;
  model: string;
  price: number;
  fuelType: number;
  maxFuel: number;
  weight: number;
  tax: number;
  vehType: number;
  /** -1 = unbegrenzt */
  limit: number;
}
export interface Dealer {
  id: number;
  name: string;
  ped: string;
  x: number;
  y: number;
  z: number;
  r: number;
  money: number;
  cam: Vec3;
  veh: Vec3 & { r: number };
  maxVehicles: number;
  ignoreReroll: boolean;
  nextRotate: Date;
  offers: Offer[];
}

const dealers = new Map<number, Dealer>();
export const dealerById = (id: number) => dealers.get(id);
/** Alle Autohäuser (Var.vehicleShop) – für /refreshveh */
export const allDealers = () => dealers.values();
export function setDealers(list: Dealer[]): void {
  dealers.clear();
  for (const d of list) dealers.set(d.id, d);
}

/*
 * BUG-55: Das Original schrieb ownerCharacterID -1 (Fraktion) bzw. -2 (Unternehmen) und fractionID -1, die Spalten
 * sind aber UNSIGNED – MySQL (ohne Strict-Mode) machte daraus 0. Tatsächlicher Datenstand: Fraktionsfahrzeug =
 * Besitzer 0 + fractionID, Unternehmensfahrzeug = Besitzer 0 + businessID. Dadurch fand loadVehicleKeys
 * (ownerCharacterID = -2) nie etwas, und das Limit zählte Fraktionsfahrzeuge mit (!= -1 traf immer zu).
 * Hier wird geschrieben, was die Datenbank speichern kann, und nach fractionID/businessID unterschieden.
 */
/* ---------- Business-Fahrzeugschlüssel (BusinessHandler.loadVehicleKeys) ---------- */
const businessVehicles = new Map<number, number[]>();
export async function loadBusinessVehicleKeys(q: Queryable, businessId?: number): Promise<void> {
  const rows = await q.query(
    `SELECT \`id\`, \`businessID\` FROM \`character_vehicles\` WHERE \`ownerCharacterID\` = 0 AND \`businessID\` ${businessId ? '= ?' : '> 0'}`,
    businessId ? [businessId] : [],
  );
  if (businessId) businessVehicles.delete(businessId);
  else businessVehicles.clear();
  for (const r of rows) {
    const b = Number(r.businessID);
    businessVehicles.set(b, [...(businessVehicles.get(b) ?? []), Number(r.id)]);
  }
}
setBusinessKeyLookup((bid) => businessVehicles.get(bid) ?? []);

/* ---------- Laden und Rotation ---------- */
const OFFER_COLS =
  'SELECT t.`amount`, v.`id`, v.`vehicleType`, v.`displayName`, v.`vehicleName`, v.`price`, v.`fuelType`, v.`fuelMax`, v.`maxWeight`, v.`vehiclePayment` ';
const toOffer = (r: Row): Offer => ({
  vehId: Number(r.id),
  displayName: String(r.displayName ?? ''),
  model: String(r.vehicleName ?? ''),
  price: Number(r.price ?? 0),
  fuelType: Number(r.fuelType ?? 0),
  maxFuel: Number(r.fuelMax ?? 0),
  weight: Number(r.maxWeight ?? 0),
  tax: Number(r.vehiclePayment ?? 0),
  vehType: Number(r.vehicleType ?? 0),
  limit: Number(r.amount ?? -1),
});

/** VehicleShopHandler.load: Angebot (neu) laden – auch für /refreshveh */
export async function loadOffers(q: Queryable, d: Dealer): Promise<void> {
  const rows = d.ignoreReroll
    ? await q.query(`${OFFER_COLS}FROM \`vehicleshop_vehicles_rotation\` t INNER JOIN \`vehicles\` v ON v.\`id\` = t.\`vehicleID\` WHERE t.\`vehicleshopID\` = ? LIMIT ?`, [d.id, d.maxVehicles])
    : await q.query(`${OFFER_COLS}FROM \`vehicleshop_vehicles\` t INNER JOIN \`vehicles\` v ON v.\`id\` = t.\`vehicleID\` WHERE t.\`vehicleshopID\` = ?`, [d.id]);
  d.offers = rows.map(toOffer);
}

/** changeVehicles: neues Angebot aus der Rotation, nächster Wechsel in 10–17 Tagen (Einstellungen dealer.rotate*) */
export async function rotate(q: Queryable, d: Dealer, now = new Date(), rand = Math.random): Promise<void> {
  await q.execute('DELETE FROM `vehicleshop_vehicles` WHERE `vehicleshopID` = ?', [d.id]);
  const picks = await q.query('SELECT `vehicleID`, `amount` FROM `vehicleshop_vehicles_rotation` WHERE `vehicleshopID` = ? ORDER BY RAND() LIMIT ?', [d.id, d.maxVehicles]);
  for (const r of picks) await q.execute('INSERT INTO `vehicleshop_vehicles` (`vehicleshopID`, `vehicleID`, `amount`) VALUES (?, ?, ?)', [d.id, Number(r.vehicleID), Number(r.amount)]);
  if (picks.length === 0) log.warn(`Autohaus ${d.id}: Rotation ohne Fahrzeuge`);
  const next = new Date(now.getTime() + (S_ROTATE_MIN.get() + Math.floor(rand() * S_ROTATE_SPREAD.get())) * 86_400_000);
  d.nextRotate = next;
  await q.execute('UPDATE `vehicleshop` SET `nextRotate` = ? WHERE `id` = ?', [next, d.id]);
}

/**
 * VehicleShopHandler.changeVehicles (unbedingt, ohne Blick auf nextRotate): Händler mit Rotation bekommen ein neues
 * Angebot, danach wird das Angebot neu geladen. Bestand lud erst fest 10 s später (Rotation wurde nicht abgewartet)
 * und hängte dabei an die bestehende Liste an, ohne sie zu leeren – hier wird nach der Rotation sofort ersetzt.
 */
export async function refreshDealerOffers(q: Queryable, d: Dealer): Promise<void> {
  if (!d.ignoreReroll) await rotate(q, d);
  await loadOffers(q, d);
}

const dealerFromRow = (r: Row): Dealer => ({
  id: Number(r.id),
  name: String(r.name ?? ''),
  ped: String(r.ped ?? ''),
  x: Number(r.x),
  y: Number(r.y),
  z: Number(r.z),
  r: Number(r.r),
  money: Number(r.money ?? 0),
  cam: { x: Number(r.camX), y: Number(r.camY), z: Number(r.camZ) },
  veh: { x: Number(r.vehX), y: Number(r.vehY), z: Number(r.vehZ ?? r.vehz), r: Number(r.vehR) },
  maxVehicles: Number(r.maxVehicles ?? 0),
  ignoreReroll: Number(r.ignoreReroll) === 1,
  nextRotate: r.nextRotate ? new Date(String(r.nextRotate).replace(' ', 'T')) : new Date(0),
  offers: [],
});

/** Autohaus-ID → Ped/Blip, Ausstellungsfahrzeug-ID → Fahrzeug (13.12.2026: Bau-Befehle ohne Neustart) */
const dealerWorld = new Map<number, { ped: number; blip: number | null }>();
const displayVehicles = new Map<number, number>();
function spawnDealerWorld(d: Dealer): void {
  const ped = createWorldPed(GetHashKey(d.ped), d, d.r, 'Autohaus');
  const blip = loadConfig().testServer ? addBlip(524, d, 1.0, 33, d.name, 255, true, 'dealers') : null;
  dealerWorld.set(d.id, { ped, blip });
}
/** Angebot laden; fällige Rotation vorher (wie beim Start) */
async function initOffers(q: Queryable, d: Dealer): Promise<void> {
  try {
    if (!d.ignoreReroll && !(Date.now() < d.nextRotate.getTime())) await rotate(q, d);
    await loadOffers(q, d);
  } catch (e) {
    log.error(`Autohaus ${d.id} konnte nicht geladen werden`, e);
  }
}
function spawnDisplayVehicle(s: Row): void {
  const model = String(s.model ?? '');
  const ent = trackEntity(CreateVehicleServerSetter(GetHashKey(model), spawnType(model, 0), Number(s.x), Number(s.y), Number(s.z), Number(s.r)), 'vehicle', 'Autohaus-Ausstellung');
  if (!ent) return;
  SetVehicleColours(ent, Number(s.primaryColor), Number(s.secondaryColor));
  SetVehicleNumberPlateText(ent, 'NEUWAGEN');
  SetVehicleDoorsLocked(ent, 2);
  FreezeEntityPosition(ent, true);
  Entity(ent).state.set('shopVeh', true, true);
  Entity(ent).state.set('engine', false, true);
  displayVehicles.set(Number(s.id), ent);
}

export async function loadDealers(q: Queryable): Promise<void> {
  const rows = await q.query('SELECT * FROM `vehicleshop` WHERE `disabled` = 0');
  const list: Dealer[] = rows.map(dealerFromRow);
  setDealers(list);
  for (const d of list) {
    spawnDealerWorld(d);
    await initOffers(q, d);
  }
  await loadBusinessVehicleKeys(q);
  // Ausstellungsfahrzeuge (vehicleshop_displayvehicle)
  const shows = await q.query('SELECT * FROM `vehicleshop_displayvehicle` WHERE `disabled` = 0');
  for (const s of shows) spawnDisplayVehicle(s);
  log.info(`Autohäuser geladen (${list.length}), Ausstellungsfahrzeuge (${shows.length})`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): ein Autohaus nach /cvs, /cvsc, /cvsv, /cvsvs, /buildmove oder /buildremove
 * neu aus der Datenbank laden. Ein geladenes Autohaus behält Angebot, Kasse und Rotation; übernommen werden Name,
 * Position, Kamera und Fahrzeugzone. Ein neues Autohaus lädt sein Angebot wie beim Start. Fehlt die Zeile, ist es entfernt.
 */
export async function reloadDealer(q: Queryable, id: number): Promise<void> {
  const old = dealerWorld.get(id);
  dealerWorld.delete(id);
  if (old) {
    if (DoesEntityExist(old.ped)) DeleteEntity(old.ped);
    if (old.blip !== null) removeWorldItem(old.blip);
  }
  const [r] = await q.query('SELECT * FROM `vehicleshop` WHERE `id` = ? AND `disabled` = 0', [id]);
  if (!r) {
    dealers.delete(id);
    return;
  }
  const fresh = dealerFromRow(r);
  const d = dealers.get(id);
  if (d) {
    Object.assign(d, { name: fresh.name, ped: fresh.ped, x: fresh.x, y: fresh.y, z: fresh.z, r: fresh.r, cam: fresh.cam, veh: fresh.veh });
    spawnDealerWorld(d);
    return;
  }
  dealers.set(id, fresh);
  spawnDealerWorld(fresh);
  await initOffers(q, fresh);
}

/** 13.12.2026: Ausstellungsfahrzeug nach /createdv, /buildmove oder /buildremove neu setzen (altes Fahrzeug wird gelöscht). */
export async function reloadDisplayVehicle(q: Queryable, id: number): Promise<void> {
  const ent = displayVehicles.get(id);
  displayVehicles.delete(id);
  if (ent && DoesEntityExist(ent)) DeleteEntity(ent);
  const [r] = await q.query('SELECT * FROM `vehicleshop_displayvehicle` WHERE `id` = ? AND `disabled` = 0', [id]);
  if (r) spawnDisplayVehicle(r);
}

/* ---------- Vorschau-Sitzung ---------- */
interface Showroom {
  dealerId: number;
  preview: number;
}
const showrooms = new Map<number, Showroom>();

function deletePreview(c: Character): void {
  const s = showrooms.get(c.accountId);
  if (s?.preview && DoesEntityExist(s.preview)) DeleteEntity(s.preview);
  if (s) s.preview = 0;
}
function spawnPreview(c: Character, d: Dealer, model: string): void {
  deletePreview(c);
  const ent = trackEntity(CreateVehicleServerSetter(GetHashKey(model), spawnType(model, 0), d.veh.x, d.veh.y, d.veh.z, d.veh.r), 'vehicle', 'Autohaus-Vorschau');
  if (!ent) return;
  SetEntityRoutingBucket(ent, SHOWROOM_BUCKET_BASE + c.accountId);
  SetVehicleColours(ent, 111, 111);
  Entity(ent).state.set('engine', false, true);
  showrooms.set(c.accountId, { dealerId: d.id, preview: ent });
}
export function closeShowroom(p: IvPlayer, c: Character): void {
  deletePreview(c);
  showrooms.delete(c.accountId);
  if (!c.inVehicleTest) p.dimension = 0;
}

/** Händler muss geöffnet sein und der Spieler in der Nähe stehen */
function sessionDealer(p: IvPlayer, c: Character, shopId: number): Dealer | undefined {
  const s = showrooms.get(c.accountId);
  const d = dealers.get(shopId);
  if (!s || s.dealerId !== shopId || !d) return undefined;
  return p.distanceTo(d) <= SHOWROOM_RANGE ? d : undefined;
}
const offerOf = (d: Dealer, vehId: number) => d.offers.find((o) => o.vehId === vehId);

/* ---------- Bestand / Besitz ---------- */
export async function soldCount(vehId: number): Promise<number> {
  const [r] = await db().query('SELECT COUNT(*) AS n FROM `character_vehicles` WHERE `vehicleID` = ? AND COALESCE(`fractionID`, 0) = 0', [vehId]);
  return Number(r?.n ?? 0);
}
async function exists(sql: string, params: number[]): Promise<boolean> {
  return (await db().query(sql, params)).length > 0;
}
export async function managedBusiness(c: Character): Promise<number> {
  if (c.inBusiness && c.businessId > 0) return c.businessId;
  const [r] = await db().query('SELECT `businessID` FROM `business_member` WHERE `memberCharacterID` = ? AND (`owner` = 1 OR `coOwner` = 1) LIMIT 1', [c.characterId]);
  return r ? Number(r.businessID) : 0;
}
async function canManage(c: Character, businessId: number): Promise<boolean> {
  return exists('SELECT 1 FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ? AND (`owner` = 1 OR `coOwner` = 1)', [businessId, c.characterId]);
}
const newCarGarage = (o: Offer) => (SPECIAL_GARAGE_VEHICLES.has(o.vehId) ? 57 : NEW_CAR_GARAGE[o.vehType] ?? 6);

async function creditDealer(d: Dealer, price: number): Promise<void> {
  d.money = roundMoney(d.money + price * (S_DEALER_SHARE.get() / 100));
  await db().execute('UPDATE `vehicleshop` SET `money` = ? WHERE `id` = ?', [d.money, d.id]);
}

/* ---------- Öffnen ---------- */
export async function openDealer(p: IvPlayer, c: Character, d: Dealer): Promise<void> {
  const vehicles = [];
  for (const o of d.offers) {
    vehicles.push({
      onStorage: o.limit === -1 ? -1 : o.limit - (await soldCount(o.vehId)),
      id: o.vehId,
      weight: o.weight,
      vehicleHash: o.model,
      displayName: o.displayName,
      fuelType: o.fuelType,
      maxFuel: o.maxFuel,
      price: o.price,
      tax: o.tax,
      vehType: o.vehType,
      speedcap: speedCapFor(GetHashKey(o.model)),
    });
  }
  if (vehicles.length === 0) {
    notify(p, 'red', 'Fahrzeughandel', 'Dieser Fahrzeughändler hat aktuell keine Fahrzeuge im Angebot.');
    return;
  }
  // FRAKRECHTE 16.12.2026: bisher Rang 12 → Recht gangDealer (Vorgabe 12, nur Gangs)
  const fractionLeader = c.fractionId >= 11 && memberRight(c, RIGHT_GANG_DEALER);
  const businessCarBuy = c.businessId > 0 && (await canManage(c, c.businessId));
  p.dimension = SHOWROOM_BUCKET_BASE + c.accountId;
  spawnPreview(c, d, d.offers[0]!.model);
  p.triggerEvent('carshop_setCam', d.cam.x, d.cam.y, d.cam.z, d.veh.x, d.veh.y, d.veh.z);
  // 13.12.2026 Kredite: Finanzierungsangebot (Vorschau im Fenster; der Server rechnet beim Abschluss neu)
  const finance = financeInfo(c, 'vehicle');
  p.triggerEvent('window_show', 'Vehicleshop', JSON.stringify({ id: d.id, vehicles, businessCarBuy, fractionLeader, finance }));
  p.triggerEvent('mouse_set', true);
}

/* ---------- Kauf privat ---------- */
/** 13.12.2026 Kredite: Finanzierungswunsch beim Privatkauf (Anzahlung in %, Laufzeit in Paydays) */
export interface FinanceRequest {
  downPercent: number;
  term: number;
}
const insertPrivateVehicle = (q: Queryable, vehId: number, characterId: number, o: Offer) =>
  q.execute(
    "INSERT INTO `character_vehicles` (`vehicleID`, `ownerCharacterID`, `numberPlate`, `x`, `y`, `z`, `r`, `inGarage`, `garageID`, `towed`, `tuning`) VALUES (?, ?, '', 0, 0, 0, 0, 1, ?, 0, 0)",
    [vehId, characterId, newCarGarage(o)],
  );

/**
 * Privatkauf bar/Karte oder – mit `finance` – finanziert (13.12.2026, economy/loans.ts): dann zahlt der Spieler nur
 * die Anzahlung; Fahrzeug, Kredit und Anzahlung werden in einer DB-Transaktion geschrieben.
 */
export async function buyPrivate(p: IvPlayer, c: Character, shopId: number, vehId: number, finance?: FinanceRequest): Promise<void> {
  const d = sessionDealer(p, c, shopId);
  const o = d && offerOf(d, vehId);
  if (!d || !o) return;
  if (o.limit !== -1 && o.limit <= (await soldCount(vehId))) {
    notify(p, 'red', 'Fahrzeughandel', 'Es sind alle limitierten Fahrzeuge ausverkauft!');
    return;
  }
  if (await exists('SELECT `id` FROM `character_vehicles` WHERE `vehicleID` = ? AND `ownerCharacterID` = ?', [vehId, c.characterId])) {
    notify(p, 'red', 'Fahrzeughandel', 'Du besitzt bereits diesen Wagen!');
    return;
  }
  const [row] = await db().query('SELECT `price` FROM `vehicles` WHERE `id` = ?', [vehId]);
  const price = Number(row?.price ?? o.price);
  const voucher = VOUCHERS.find(([item]) => c.inv.hasItem(item));
  const buyPrice = voucher ? price - price * voucher[1] : price;
  let loanQuote: LoanQuote | undefined;
  if (finance) {
    const check = checkFinance(c, 'vehicle', buyPrice, finance.downPercent, finance.term);
    if ('error' in check) {
      notify(p, 'red', 'Finanzierung', check.error);
      return;
    }
    loanQuote = check.quote;
  }
  const title = loanQuote ? 'Fahrzeugfinanzierung' : 'Fahrzeughändler';
  const description = loanQuote ? financeDescription(`Fahrzeug (VehicleID: ${vehId})`, loanQuote) : `Fahrzeugkauf (VehicleID: ${vehId})`;
  requestPayment(c, title, description, loanQuote ? loanQuote.downPayment : buyPrice, (cc, paidWith) =>
    // Audit 12.12.2026: Sperre je Charakter+Modell und je limitiertem Modell – zwischen Prüfung und INSERT liegen awaits
    withPurchaseLocks([`char:${cc.characterId}:${vehId}`, ...(o.limit !== -1 ? [`limited:${vehId}`] : [])], async () => {
      // Erneut prüfen: Zahlungsfenster kann lange offen sein (Limit, Doppelkauf)
      if (o.limit !== -1 && o.limit <= (await soldCount(vehId))) throw new Error('ausverkauft');
      if (await exists('SELECT `id` FROM `character_vehicles` WHERE `vehicleID` = ? AND `ownerCharacterID` = ?', [vehId, cc.characterId])) throw new Error('bereits im Besitz');
      if (loanQuote) {
        // 13.12.2026: Kreditbedingungen erneut prüfen (inzwischen anderer Kredit, Einstellung geändert)
        const again = checkFinance(cc, 'vehicle', buyPrice, loanQuote.downPercent, loanQuote.term);
        if ('error' in again) {
          notify(cc.player, 'red', 'Finanzierung', again.error); // 13.12.2026: konkreter Grund (z. B. inzwischen ein anderer Kredit)
          throw new Error(`Finanzierung nicht mehr möglich: ${again.error}`);
        }
        if (again.quote.downPayment !== loanQuote.downPayment || again.quote.totalDue !== loanQuote.totalDue) throw new Error('Finanzierung nicht mehr möglich');
      }
      // BUG-54: Gutschein erst nach der Zahlung abgezogen – wer ihn vorher ablegte, behielt Rabatt und Gutschein.
      // Audit 12.12.2026: und erst nach den Prüfungen oben (vorher war er bei „ausverkauft“ weg)
      if (voucher) {
        if (!cc.inv.hasItem(voucher[0])) throw new Error('Gutschein nicht mehr vorhanden');
        cc.inv.takeItem(voucher[0], 1);
      }
      // 12.12.2026: erst das Fahrzeug anlegen, dann Händler gutschreiben und melden. Vorher lief die Gutschrift
      // davor – scheiterte das INSERT, erstattete requestPayment dem Käufer, der Händler behielt seine 3 %.
      try {
        if (loanQuote) {
          // 13.12.2026: Fahrzeug, Kredit, Protokoll und Anzahlung atomar
          const q = loanQuote;
          const loan = await db().transaction(async (tx) => {
            const ins = await insertPrivateVehicle(tx, vehId, cc.characterId, o);
            return createLoan(tx, cc, 'vehicle', ins.insertId, o.displayName || `Fahrzeug ${vehId}`, q, paidWith);
          });
          rememberLoan(loan);
        } else await insertPrivateVehicle(db(), vehId, cc.characterId, o);
      } catch (e) {
        if (e instanceof LoanLimitError) notify(cc.player, 'red', 'Finanzierung', e.message); // 13.12.2026: Kreditgrenze (DB-Prüfung)
        if (voucher) cc.inv.addItem(voucher[0], 1); // 12.12.2026: Gutschein zurück, Geld erstattet requestPayment
        throw e;
      }
      await creditDealer(d, price).catch((e) => log.error(`Händlergutschrift (Händler ${d.id}) nicht gespeichert`, e));
      trackAchievement(cc, 'vehiclesBought'); // Erfolge: Privatkauf beim Autohaus (13.12.2026)
      if (loanQuote) {
        log.info(`Fahrzeug ${vehId} finanziert gekauft von Charakter ${cc.characterId}: Anzahlung ${loanQuote.downPayment}, Kredit ${loanQuote.principal}, ${loanQuote.term} Raten à ${loanQuote.installment}`);
        notify(cc.player, 'green', 'Autohaus', `Du hast das Auto finanziert gekauft! Anzahlung ${loanQuote.downPayment}$, ${loanQuote.term} Raten à ${loanQuote.installment}$ werden im Payday abgebucht.`);
      } else notify(cc.player, 'green', 'Autohaus', `Du hast das Auto für ${buyPrice}$ gekauft!`);
  }));
}

/**
 * Audit 12.12.2026: laufende Fahrzeugkäufe (privat je Charakter+Modell, limitierte Modelle je Modell – auch
 * Unternehmenskäufe). Gleichzeitige Käufe werden abgewiesen; bei privaten Käufen erstattet requestPayment.
 */
const purchaseLocks = new Set<string>();
export async function withPurchaseLocks<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
  if (keys.some((k) => purchaseLocks.has(k))) throw new Error('Kauf läuft bereits');
  for (const k of keys) purchaseLocks.add(k);
  try {
    return await fn();
  } finally {
    for (const k of keys) purchaseLocks.delete(k);
  }
}

/* ---------- Kauf für die Fraktion ---------- */
export async function buyFraction(p: IvPlayer, c: Character, shopId: number, vehId: number): Promise<void> {
  const d = sessionDealer(p, c, shopId);
  const o = d && offerOf(d, vehId);
  if (!d || !o) return;
  if (o.limit !== -1) {
    notify(p, 'red', 'Fahrzeughandel', 'Du kannst keine limitierten Fahrzeuge fürs Unternehmen kaufen!');
    return;
  }
  const [frac] = await db().query('SELECT `name`, `money`, `fractionGarage` FROM `fraction` WHERE `id` = ?', [c.fractionId]);
  if (!frac) return;
  // FRAKRECHTE 16.12.2026: Gangs → Recht gangDealer (Vorgabe 12). Staatsfraktionen bekommen den Kauf-Knopf nicht
  // (fractionLeader nur für Gangs), der Server ließ Rang 12 aber bisher auch dort zu – unverändert fest Rang 12 belassen.
  const mayBuy = c.fractionId >= 11 ? memberRight(c, RIGHT_GANG_DEALER) : c.fracRank >= 12;
  if (!mayBuy || CAMPERS.has(vehId)) {
    notify(p, 'red', 'Fahrzeughändler', 'Du kannst das Fahrzeug nicht kaufen!');
    return;
  }
  const [row] = await db().query('SELECT `price` FROM `vehicles` WHERE `id` = ?', [vehId]);
  const price = Number(row?.price ?? o.price);
  const buyPrice = roundMoney(price * 1.1);
  if (Number(frac.money) - buyPrice < 0) {
    notify(p, 'red', 'Fahrzeughändler', 'Du hast nicht genug Geld!');
    return;
  }
  if (!(await debitFractionMoneyIfCovered(c.fractionId, buyPrice))) {
    notify(p, 'red', 'Fahrzeughändler', 'Du hast nicht genug Geld!');
    return;
  }
  notify(p, 'green', 'Autohaus', `Du hast das Auto für ${buyPrice}$ beantragt!`);
  await creditDealer(d, price);
  sendWebhook(loadConfig().webhooks.vehicleRequest, String(frac.name), {
    title: 'Fahrzeugbestellung für die Fraktion',
    description: `Fahrzeug gekauft: ${o.displayName}\nBei Problemen schnell genug melden.`,
    color: '13798815',
  });
  await db().execute(
    "INSERT INTO `character_vehicles` (`vehicleID`, `ownerCharacterID`, `numberPlate`, `x`, `y`, `z`, `r`, `inGarage`, `garageID`, `fractionID`, `request`, `towed`, `tuning`) VALUES (?, 0, '', 0, 0, 0, 0, 1, ?, ?, 0, 0, 0)",
    [vehId, Number(frac.fractionGarage ?? 0), c.fractionId],
  );
}

/* ---------- Kauf fürs Unternehmen ---------- */
/**
 * Laufende Unternehmenskäufe je Business+Modell (Audit 12.12.2026): „besitzt bereits diesen Wagen“ wird vor mehreren awaits
 * geprüft – zwei gleichzeitige Käufe (zwei Inhaber) ergaben sonst zwei Fahrzeuge.
 */
const businessBuying = new Set<string>();

export async function buyBusiness(p: IvPlayer, c: Character, shopId: number, vehId: number): Promise<void> {
  const lockKey = `${await managedBusiness(c)}:${vehId}`;
  if (businessBuying.has(lockKey)) return;
  // Audit 12.12.2026: limitierte Modelle zusätzlich je Modell sperren (gemeinsam mit Privatkäufen, Überverkauf)
  const d = sessionDealer(p, c, shopId);
  const o = d && offerOf(d, vehId);
  const limitedKey = o && o.limit !== -1 ? `limited:${vehId}` : null;
  if (limitedKey && purchaseLocks.has(limitedKey)) {
    notify(p, 'red', 'Fahrzeughandel', 'Dieses Fahrzeug wird gerade gekauft – versuche es gleich erneut.');
    return;
  }
  businessBuying.add(lockKey);
  if (limitedKey) purchaseLocks.add(limitedKey);
  try {
    await buyBusinessLocked(p, c, shopId, vehId);
  } finally {
    businessBuying.delete(lockKey);
    if (limitedKey) purchaseLocks.delete(limitedKey);
  }
}

async function buyBusinessLocked(p: IvPlayer, c: Character, shopId: number, vehId: number): Promise<void> {
  const d = sessionDealer(p, c, shopId);
  if (!d) {
    notify(p, 'red', 'Fahrzeughandel', 'Dieser Fahrzeughändler existiert nicht!');
    return;
  }
  const businessId = await managedBusiness(c);
  if (businessId <= 0) {
    notify(p, 'red', 'Fahrzeughandel', 'Du bist in keinem Unternehmen oder hast keine Berechtigung!');
    return;
  }
  const o = offerOf(d, vehId);
  if (!o) {
    notify(p, 'red', 'Fahrzeughandel', 'Dieses Fahrzeug ist nicht im Angebot!');
    return;
  }
  if (o.limit !== -1 && o.limit <= (await soldCount(vehId))) {
    notify(p, 'red', 'Fahrzeughandel', 'Es sind alle limitierten Fahrzeuge ausverkauft!');
    return;
  }
  if (await exists('SELECT `id` FROM `character_vehicles` WHERE `vehicleID` = ? AND `businessID` = ?', [vehId, businessId])) {
    notify(p, 'red', 'Fahrzeughandel', 'Dein Unternehmen besitzt bereits diesen Wagen!');
    return;
  }
  const [biz] = await db().query('SELECT `money` FROM `business` WHERE `id` = ?', [businessId]);
  if (!biz) {
    notify(p, 'red', 'Fahrzeughandel', 'Dein Unternehmen wurde nicht gefunden!');
    return;
  }
  if (!(await canManage(c, businessId))) {
    notify(p, 'red', 'Fahrzeughandel', 'Du hast keine Berechtigung Fahrzeuge zu kaufen!');
    return;
  }
  const [row] = await db().query('SELECT `price` FROM `vehicles` WHERE `id` = ?', [vehId]);
  const buyPrice = roundMoney(Number(row?.price ?? o.price));
  if (Number(biz.money) - buyPrice < 0) {
    notify(p, 'red', 'Fahrzeughändler', 'Dein Unternehmen hat nicht genug Geld!');
    return;
  }
  // Audit 12.12.2026: nur bei Deckung abbuchen (zwei gleichzeitige Käufe konnten das Konto ins Minus ziehen)
  if (!(await businessBankDebit(businessId, 'Fahrzeug Kauf', buyPrice, c.characterId))) {
    notify(p, 'red', 'Fahrzeughändler', 'Dein Unternehmen hat nicht genug Geld!');
    return;
  }
  notify(p, 'green', 'Autohaus', `Du hast das Auto für ${buyPrice}$ für dein Unternehmen gekauft!`);
  logBusinessAction({ characterId: c.characterId, businessId }, 'business_purchase', `Fahrzeug für ${buyPrice.toLocaleString('de-DE')}$`, o.displayName); // ORGACT 14.12.2026
  await creditDealer(d, buyPrice);
  await db().execute(
    "INSERT INTO `character_vehicles` (`vehicleID`, `ownerCharacterID`, `numberPlate`, `x`, `y`, `z`, `r`, `inGarage`, `garageID`, `fractionID`, `businessID`, `request`, `towed`, `tuning`) VALUES (?, 0, '', 0, 0, 0, 0, 1, ?, 0, ?, 0, 0, 0)",
    [vehId, newCarGarage(o), businessId],
  );
  await loadBusinessVehicleKeys(db(), businessId);
  closeShowroom(p, c);
  p.triggerEvent('window_close');
  p.triggerEvent('mouse_set', false);
  p.triggerEvent('carshop_destroy');
}

/* ---------- Probefahrt ---------- */
interface TestDrive {
  vehicle: number;
  returnPos: Vec3;
  timer: ReturnType<typeof setTimeout>;
}
const testDrives = new Map<number, TestDrive>();

export async function startTestDrive(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const s = showrooms.get(c.accountId);
  const d = s && dealers.get(s.dealerId);
  if (!d || !offerOf(d, vehId) || p.distanceTo(d) > SHOWROOM_RANGE) {
    notify(p, 'red', 'Probefahrt', 'Ungültige Fahrzeugauswahl.');
    return;
  }
  if (c.inVehicleTest) {
    notify(p, 'red', 'Probefahrt', 'Du bist bereits in einer Probefahrt!');
    return;
  }
  const price = TEST_DRIVE.price;
  const priceText = `${price.toLocaleString('de-DE')}$`;
  if (c.moneyBank < price) {
    notify(p, 'red', 'Probefahrt', `Du hast nicht genug Geld auf der Bank! Kosten: ${priceText}`);
    return;
  }
  // Audit 12.12.2026: vor dem await sperren – ein Doppelklick buchte 2× ab und spawnte zwei Fahrzeuge
  c.inVehicleTest = true;
  let model = '';
  try {
    const [row] = await db().query('SELECT `vehicleName` FROM `vehicles` WHERE `id` = ?', [vehId]);
    model = String(row?.vehicleName ?? '');
  } catch (e) {
    c.inVehicleTest = false;
    throw e;
  }
  if (!model || model === 'oracle' || !isConnected(p) || c.moneyBank < price) {
    c.inVehicleTest = false;
    if (isConnected(p)) notify(p, 'red', 'Probefahrt', model && model !== 'oracle' ? `Du hast nicht genug Geld auf der Bank! Kosten: ${priceText}` : 'Dieses Fahrzeug konnte nicht gefunden werden.');
    return;
  }
  const returnPos = p.position;
  const durationMs = TEST_DRIVE.durationMs;
  const bucket = TEST_DRIVE.bucketBase + c.accountId;
  // Audit 12.12.2026: erst spawnen und prüfen, dann abbuchen (vorher: Geld weg, auch wenn kein Fahrzeug entstand)
  const { x, y, z } = TEST_DRIVE.spawn;
  const veh = trackEntity(CreateVehicleServerSetter(GetHashKey(model), spawnType(model, 0), x, y, z, TEST_DRIVE.heading), 'vehicle', 'Probefahrt');
  if (!veh || !DoesEntityExist(veh)) {
    c.inVehicleTest = false;
    notify(p, 'red', 'Probefahrt', 'Das Fahrzeug für die Probefahrt konnte nicht erzeugt werden.');
    return;
  }
  if (price > 0) c.bankTransaction('Probefahrt', -price);
  deletePreview(c);
  showrooms.delete(c.accountId);
  c.inVehicleTest = true;
  p.dimension = bucket;
  p.position = TEST_DRIVE.spawn;
  p.triggerEvent('carshop_removeCam');
  p.triggerEvent('window_close', 'Vehicleshop');
  p.triggerEvent('mouse_set', false);
  p.triggerEvent('carshop_destroy');
  SetEntityRoutingBucket(veh, bucket);
  SetVehicleColours(veh, 111, 111);
  SetVehicleNumberPlateText(veh, 'PROBE');
  const st = Entity(veh).state;
  st.set('id', TEST_DRIVE.vehicleId, true);
  st.set('engine', true, true);
  const timer = setTimeout(() => {
    if (!testDrives.has(c.accountId)) return;
    endTestDrive(c);
    notify(p, 'yellow', 'Probefahrt', 'Die Probefahrt ist beendet (Zeit abgelaufen).');
  }, durationMs);
  testDrives.set(c.accountId, { vehicle: veh, returnPos, timer });
  setTimeout(() => {
    if (!testDrives.has(c.accountId) || !DoesEntityExist(veh)) return;
    p.position = TEST_DRIVE.spawn;
    p.markServerMove();
    SetPedIntoVehicle(p.ped, veh, -1);
    p.triggerEvent('vehicleGui_changeMotor', true);
  }, 1000);
  notify(p, 'green', 'Probefahrt', `Probefahrt gestartet! ${Math.round(durationMs / 60_000)} Minuten am Flughafen. Aussteigen oder Tod beendet die Fahrt.${price > 0 ? ` ${priceText} wurden von deinem Bankkonto abgezogen.` : ''}`);
}

/** EndProbefahrt: Fahrzeug weg, zurück zum Händler, volle Gesundheit, keine Weste */
export function endTestDrive(c: Character): void {
  const t = testDrives.get(c.accountId);
  if (!t) return;
  testDrives.delete(c.accountId);
  clearTimeout(t.timer);
  c.inVehicleTest = false;
  if (DoesEntityExist(t.vehicle)) DeleteEntity(t.vehicle);
  const p = c.player;
  p.dimension = 0;
  p.position = t.returnPos;
  c.health = 100;
  c.armor = 0;
  p.setHealth(100);
  p.armor = 0;
}
export const isTestDriveVehicle = (c: Character, ent: number) => testDrives.get(c.accountId)?.vehicle === ent;

export function registerDealers(): void {
  onPressE('dealer', async (p, c) => {
    for (const d of dealers.values()) {
      if (p.distanceTo(d) > OPEN_RANGE) continue;
      if (world.eventName === 'halloween') return true;
      await openDealer(p, c, d);
      return true;
    }
    return false;
  });
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) => async (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) await fn(p, c, ...a);
  };
  onClient('carshop_close', [arg.int()] as const, withChar((p, c) => closeShowroom(p, c)));
  const browse = withChar((p, c, shopId: number, model: string) => {
    const d = sessionDealer(p, c, shopId);
    if (d && d.offers.some((o) => o.model === model)) spawnPreview(c, d, model);
  });
  onClient('carshop_right', [arg.int(), arg.str(64)] as const, browse);
  onClient('carshop_left', [arg.int(), arg.str(64)] as const, browse);
  // Fahrzeugtyp (3. Argument) ignoriert: die Garage folgt aus dem Angebot (SEC-44)
  onClient('carshop_buycar', [arg.int(), arg.int()] as const, withChar((p, c, shopId: number, vehId: number) => buyPrivate(p, c, shopId, vehId)));
  // 13.12.2026 Kredite: (Händler, Fahrzeug, Anzahlung %, Laufzeit Paydays) – Grenzen prüft checkFinance
  onClient(
    'carshop_buycarFinanced',
    [arg.int(), arg.int(), arg.int(1, 100), arg.int(1, 1000)] as const,
    withChar((p, c, shopId: number, vehId: number, downPercent: number, term: number) => buyPrivate(p, c, shopId, vehId, { downPercent, term })),
  );
  onClient('carshop_buycarFraction', [arg.int(), arg.int()] as const, withChar((p, c, shopId: number, vehId: number) => buyFraction(p, c, shopId, vehId)));
  onClient('carshop_buycarBusiness', [arg.int(), arg.int()] as const, withChar((p, c, shopId: number, vehId: number) => buyBusiness(p, c, shopId, vehId)));
  onClient('carshop_tryVeh', [arg.int()] as const, withChar((p, c, vehId: number) => startTestDrive(p, c, vehId)));

  onVehicleExit((c, ent) => {
    if (c.inVehicleTest && isTestDriveVehicle(c, ent)) endTestDrive(c);
  });
  hooks.characterDied.add('testDrive', (p) => {
    const c = characterOf(p);
    if (c?.inVehicleTest) endTestDrive(c);
  });
  hooks.playerLeaving.add('dealer', (p) => {
    const c = characterOf(p);
    if (!c) return;
    deletePreview(c);
    showrooms.delete(c.accountId);
    const t = testDrives.get(c.accountId);
    if (t) {
      clearTimeout(t.timer);
      if (DoesEntityExist(t.vehicle)) DeleteEntity(t.vehicle);
      testDrives.delete(c.accountId);
    }
  });
}

/** Für Tests */
export function clearDealerSessions(): void {
  showrooms.clear();
  for (const t of testDrives.values()) clearTimeout(t.timer);
  testDrives.clear();
}
