import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { businessBankTransaction } from '../business/bank';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { trackEntity } from '../core/entity-registry';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { addBlip, createWorldPed } from '../core/world-entities';
import { requestPayment } from '../economy/payment';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { member } from '../laptop/company';
import { logBusinessAction } from '../fraction/service-log';
import { roundMoney } from '../../shared/math';
import { hasBusinessKey, setRentalLookup } from './access';
import { TEST_DRIVE } from './dealer';
import { freeSpawn, garageById, returnToGarage, takeOutSilently, type SpawnPoint } from './garage';
import { spawnType } from './model-type';
import { addSpecialVehicle, removeSpecialVehicle, specialVehicleOf, toggleSpecialLock } from './special';
import { vehicleById } from './vehicle';

/**
 * Mietwagen „NPC + Business“ (Betreiberentscheidung 12.12.2026, neues System ohne Bestandsvorlage).
 *
 * 1. Stadtverleih an NPC-Verleihstellen (Flughafen LSIA und Einreise am LSIA-Terminal, wo neue Charaktere ankommen –
 *    creator.ts NEW_PLAYER_SPAWN): feste, günstige Fahrzeuge, Preis je Stunde + Kaution aus den Einstellungen
 *    (Kategorie „Mietwagen“), Mietdauer 1–24 h. Das Fahrzeug ist ein Sonderfahrzeug ohne DB-Eintrag (special.ts):
 *    nur der Mieter schließt (L, auch von außen) und startet (O); kein Tankverbrauch (Tank inklusive).
 * 2. Firmenverleih: Unternehmen (business/*) geben eigene Firmenfahrzeuge (character_vehicles.businessID, Besitzer 0)
 *    als Mietflotte frei und setzen den Stundenpreis selbst (/firmenverleih, NativeUI – keine neue Oberfläche). Die
 *    Flotte erscheint an den Verleihstellen unter „Firmenangebote“, solange das Fahrzeug eingeparkt ist; beim Mieten wird
 *    es über die Garagenlogik (gleiche Sperre, atomares inGarage) an der Verleihstelle ausgeparkt, der Mieter bekommt
 *    einen Schlüssel nur im Speicher (nicht in vehicle_key). Mietpreis geht aufs Firmenkonto, einbehaltene Kaution auch.
 *
 * Regeln: höchstens ein Mietwagen je Charakter; 5 Minuten vor Ende eine Warnung, zum Mietende wird das Fahrzeug entfernt
 * (Stadt: gelöscht, Firma: zurück in seine Garage). Kaution zurück bei Rückgabe an einer Verleihstelle (E am Schalter
 * oder bei Mietende dort abgestellt), Abzug linear nach Schaden (Motor-/Karosseriezustand, serverseitig gelesen).
 * Ohne Rückgabe (Zeit abgelaufen, Verbindung getrennt, Fahrzeug weg) wird die Kaution laut Einstellung einbehalten.
 *
 * Persistenz: Mieten sind bewusst nur im Speicher (temporär). Die Firmenflotte braucht die Tabelle
 * `business_rental_fleet` (Migration liegt beim Migrationsverantwortlichen); fehlt sie, läuft die Flotte nur im Speicher
 * und das Log warnt beim ersten Zugriff.
 */
const log = createLogger('vehicle-rental');
const CATEGORY = 'Mietwagen';
/** Sonderfahrzeug-ID der Stadt-Mietwagen (Job −1002, Probefahrt −1003) */
export const RENTAL_VEHICLE_ID = -1004;
export const HOURS = [1, 2, 3, 6, 12, 24] as const;
export const WARN_BEFORE_MS = 5 * 60_000;
const STATION_RANGE = 2.5;
/** Fenster bleibt nach dem Öffnen gültig, solange man in dieser Nähe bleibt */
const MENU_RANGE = 5;
/** Zahlung abgeschlossen: noch an der Verleihstelle? */
const PAY_RANGE = 15;
/** Rückgabe: Fahrzeug in diesem Umkreis um die Verleihstelle */
export const RETURN_RANGE = 30;
const MENU_TTL = 5 * 60_000;
const TICK_MS = 15_000;
/** Zustand ab dem „unbeschädigt“ gilt (Motor/Karosserie, 1000 = neu) – Standard der Einstellung rental.undamagedHealth */
const UNDAMAGED = 980;
const MAX_BUSINESS_OFFERS = 15;

/* ---------- Einstellungen (/settings, Kategorie „Mietwagen“) ---------- */
export const S = {
  pricePerHour: defineSetting({ key: 'rental.pricePerHour', label: 'Stadtverleih: Preis je Stunde ($)', category: CATEGORY, type: 'int', default: 150, min: 0, max: 100_000 }),
  deposit: defineSetting({ key: 'rental.deposit', label: 'Kaution je Miete ($)', category: CATEGORY, type: 'int', default: 1000, min: 0, max: 1_000_000 }),
  damagePercent: defineSetting({
    key: 'rental.damageDeductPercent',
    label: 'Kautionsabzug bei Totalschaden (%)',
    category: CATEGORY,
    hint: 'linear nach Schaden; kleine Kratzer (Zustand ab 98 %) zählen nicht',
    type: 'int',
    default: 100,
    min: 0,
    max: 100,
  }),
  unreturnedPercent: defineSetting({
    key: 'rental.unreturnedKeepPercent',
    label: 'Einbehalt der Kaution ohne Rückgabe (%)',
    category: CATEGORY,
    hint: 'Mietende ohne Rückgabe an einer Verleihstelle, Verbindung getrennt oder Fahrzeug weg',
    type: 'int',
    default: 100,
    min: 0,
    max: 100,
  }),
  businessMaxPrice: defineSetting({ key: 'rental.businessMaxPricePerHour', label: 'Firmenverleih: Höchstpreis je Stunde ($)', category: CATEGORY, type: 'int', default: 5000, min: 1, max: 1_000_000 }),
  // 13.12.2026 (Betreiberwunsch): Warnzeit und Schadens-Toleranz live
  warnBeforeMin: defineSetting({ key: 'rental.warnBeforeMinutes', label: 'Warnung vor Mietende (Minuten)', category: CATEGORY, type: 'int', default: WARN_BEFORE_MS / 60_000, min: 1, max: 120 }),
  undamagedHealth: defineSetting({ key: 'rental.undamagedHealth', label: 'Ab diesem Zustand gilt der Wagen als unbeschädigt (von 1000)', category: CATEGORY, type: 'int', default: UNDAMAGED, min: 500, max: 1000, hint: 'darunter wird die Kaution linear nach Schaden gekürzt' }),
};

/* ---------- Verleihstellen und Stadtflotte ---------- */
export interface RentalStation {
  id: string;
  name: string;
  /** Schalter (NPC) – INGAME PRÜFEN: keine Projektdaten, neben bekannten Punkten gesetzt */
  ped: Vec3 & { heading: number; model: string };
  /** Stellplätze aus Projektdaten */
  spawns(): SpawnPoint[];
}
const AIRPORT_GARAGE = 57; // „Flughafen LS Fahrzeuge“ am Terminal, ~80 m vom Ankunftspunkt neuer Charaktere
export const STATIONS: RentalStation[] = [
  {
    id: 'lsia',
    name: 'Mietwagen Flughafen LSIA',
    ped: { x: -985.2, y: -3344.6, z: 13.94, heading: 240, model: 's_m_y_airworker' },
    // Stellplatz der Probefahrten (dealer.ts TEST_DRIVE, Probefahrten laufen in eigenem Routing-Bucket)
    spawns: () => [{ ...TEST_DRIVE.spawn, r: TEST_DRIVE.heading }],
  },
  {
    id: 'einreise',
    name: 'Mietwagen Einreise (LSIA Terminal)',
    // ~5 m neben dem Garagen-NPC von Garage 57 (-1057.25, -2643.20), damit sich die E-Bereiche nicht überschneiden
    ped: { x: -1061.0, y: -2639.5, z: 13.83, heading: 215, model: 's_m_y_airworker' },
    // Stellplätze der Flughafen-Garage 57 (garages_spawnpoint)
    spawns: () => garageById(AIRPORT_GARAGE)?.spawns ?? [],
  },
];
/** Günstige Modelle aus dem Fahrzeugkatalog (vehicles: panto 4.500 $, asea 5.000 $, asterope 8.700 $, faggio 500 $) */
export const CITY_FLEET = [
  { model: 'panto', name: 'Benefactor Panto' },
  { model: 'asea', name: 'Declasse Asea' },
  { model: 'asterope', name: 'Karin Asterope' },
  { model: 'faggio', name: 'Principe Faggio' },
] as const;

const stationById = (id: string) => STATIONS.find((s) => s.id === id);
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const stationNear = (pos: Vec3, range = STATION_RANGE) => STATIONS.find((s) => dist(pos, s.ped) <= range);

/* ---------- Mieten ---------- */
export type Offer =
  | { kind: 'city'; model: string; name: string; pricePerHour: number }
  | { kind: 'business'; vehId: number; businessId: number; businessName: string; name: string; plate: string; pricePerHour: number };

export interface Rental {
  characterId: number;
  accountId: number;
  kind: 'city' | 'business';
  entity: number;
  /** Firma: character_vehicles.id */
  vehId: number;
  businessId: number;
  name: string;
  plate: string;
  deposit: number;
  endsAt: number;
  warned: boolean;
  /** hatte der Mieter schon vorher einen echten Schlüssel (dann nicht entfernen) */
  hadKey: boolean;
  /** 12.12.2026: Mieter hat den Firmenwagen selbst eingeparkt (sonst gilt „weg“ als Entfernen durch Dritte) */
  parkedByRenter?: boolean;
}
const rentals = new Map<number, Rental>();
/** Charaktere, deren Miete gerade angelegt wird (Doppelklick/parallele Zahlung) */
const starting = new Set<number>();
let plateCounter = 0;

export const rentalOf = (characterId: number) => rentals.get(characterId);
export const isRentalEntity = (entity: number) => !!entity && [...rentals.values()].some((r) => r.entity === entity);
/** 12.12.2026: aktive Firmenmiete für character_vehicles.id */
const businessRentalOf = (vehId: number) => (vehId > 0 ? [...rentals.values()].find((r) => r.kind === 'business' && r.vehId === vehId) : undefined);
/** 12.12.2026: Firmenwagen ist gerade vermietet (Einparken/Aufschließen/Abschleppen durch Dritte gesperrt) */
export const isRentedVehicle = (vehId: number) => !!businessRentalOf(vehId);

// 12.12.2026: Zugriffssperre für Dritte während der Miete (access.ts, genutzt von garage.ts, index.ts, menu.ts, storage.ts)
setRentalLookup({
  renterOf: (vehId) => businessRentalOf(vehId)?.characterId,
  rentalKeyOnly: (c, v) => {
    const r = businessRentalOf(v.id);
    return !!r && r.characterId === c.characterId && !r.hadKey && v.ownerCharacterId !== c.characterId && !hasBusinessKey(c, v);
  },
  parkedByRenter: (vehId) => {
    const r = businessRentalOf(vehId);
    if (r) r.parkedByRenter = true;
  },
});
export const totalPrice = (pricePerHour: number, hours: number, deposit: number) => roundMoney(pricePerHour * hours + deposit);

/** Schaden 0–1 aus Motor- und Karosseriezustand (Server-Natives, kein Client-Wert) */
export function damageOf(entity: number): number {
  const clamp = (v: number) => (Number.isFinite(v) ? Math.min(1000, Math.max(0, v)) : 0);
  const health = Math.min(clamp(GetVehicleEngineHealth(entity)), clamp(GetVehicleBodyHealth(entity)));
  return health >= S.undamagedHealth.get() ? 0 : (1000 - health) / 1000;
}

/** Kaution zurück: Rückgabe voll, sonst laut Einbehalt; Schaden linear abgezogen */
export function depositRefund(deposit: number, damage: number, returned: boolean): number {
  const cut = roundMoney(deposit * Math.min(1, Math.max(0, damage)) * (S.damagePercent.get() / 100));
  const base = returned ? deposit : roundMoney((deposit * (100 - S.unreturnedPercent.get())) / 100);
  return Math.max(0, roundMoney(base - cut));
}

const characterById = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId);
/** 12.12.2026: Spieler ist noch mit genau diesem Charakter online (Disconnect/Charakterwechsel während eines awaits) */
const stillOnline = (c: Character) => characters.get(c.accountId) === c;

async function spawnCity(c: Character, station: RentalStation, offer: Extract<Offer, { kind: 'city' }>): Promise<{ entity: number; plate: string }> {
  const spot = freeSpawn(station.spawns());
  if (!spot) {
    notify(c.player, 'red', 'Mietwagen', 'Gerade ist kein Stellplatz frei – versuche es gleich noch einmal.');
    throw new Error('kein Stellplatz');
  }
  const ent = trackEntity(CreateVehicleServerSetter(GetHashKey(offer.model), spawnType(offer.model, 0), spot.x, spot.y, spot.z, spot.r), 'vehicle', 'Mietwagen');
  if (!ent || !DoesEntityExist(ent)) {
    notify(c.player, 'red', 'Mietwagen', 'Das Fahrzeug konnte nicht bereitgestellt werden.');
    throw new Error(`Mietwagen ${offer.model} nicht erzeugt`);
  }
  plateCounter = (plateCounter + 1) % 10_000;
  const plate = `MIET${String(plateCounter).padStart(4, '0')}`;
  SetEntityRoutingBucket(ent, 0);
  SetVehicleNumberPlateText(ent, plate);
  SetVehicleColours(ent, 111, 111);
  addSpecialVehicle({ entity: ent, id: RENTAL_VEHICLE_ID, accountId: c.accountId, locked: true, engine: false, info: `Mietwagen ${plate}`, lockLabel: 'Mietwagen' });
  Entity(ent).state.set('displayName', offer.name, true);
  return { entity: ent, plate };
}

async function spawnBusiness(c: Character, station: RentalStation, offer: Extract<Offer, { kind: 'business' }>, hours: number): Promise<{ entity: number; plate: string; hadKey: boolean }> {
  await ensureFleet();
  const entry = fleet.get(offer.vehId);
  if (!entry || entry.businessId !== offer.businessId || entry.pricePerHour !== offer.pricePerHour) {
    notify(c.player, 'red', 'Mietwagen', 'Das Angebot hat sich inzwischen geändert.');
    throw new Error('Angebot geändert');
  }
  const res = await takeOutSilently(offer.vehId, station.spawns());
  if (res === 'busy' || res === 'noSpot' || res === null) {
    notify(c.player, 'red', 'Mietwagen', res === 'noSpot' ? 'Gerade ist kein Stellplatz frei – versuche es gleich noch einmal.' : 'Dieses Fahrzeug ist gerade nicht verfügbar.');
    throw new Error(`Firmenwagen ${offer.vehId}: ${String(res)}`);
  }
  const v = res;
  if (v.ownerCharacterId !== 0 || v.businessId !== offer.businessId) {
    await returnToGarage(v);
    notify(c.player, 'red', 'Mietwagen', 'Dieses Fahrzeug ist gerade nicht verfügbar.');
    throw new Error(`Firmenwagen ${offer.vehId} gehört nicht mehr der Firma`);
  }
  // 12.12.2026: Verbindung während des Ausparkens getrennt → Fahrzeug zurück, Zahlung wird erstattet (Wurf)
  if (!stillOnline(c)) {
    await returnToGarage(v);
    throw new Error(`Mieter ${c.characterId} nicht mehr online`);
  }
  const income = roundMoney(offer.pricePerHour * hours);
  let booked: boolean;
  try {
    booked = income <= 0 || (await businessBankTransaction(offer.businessId, `Vermietung ${v.displayName} ${v.plate} (${hours} h)`, income, c.characterId));
  } catch (e) {
    // 12.12.2026: Buchungsfehler (DB) – Fahrzeug nicht draußen stehen lassen, Zahlung wird über den Wurf erstattet
    await returnToGarage(v).catch((x) => log.error(`Firmen-Mietwagen ${v.id} zurückstellen`, x));
    notify(c.player, 'red', 'Mietwagen', 'Die Vermietung konnte nicht gebucht werden.');
    throw e;
  }
  if (!booked) {
    await returnToGarage(v);
    notify(c.player, 'red', 'Mietwagen', 'Diese Firma vermietet nicht mehr.');
    throw new Error(`Firma ${offer.businessId} nicht gefunden`);
  }
  // 12.12.2026: nach der Buchung erneut prüfen – sonst Mieteinnahme zurückbuchen und Fahrzeug zurückstellen
  if (!stillOnline(c)) {
    if (income > 0) await businessBankTransaction(offer.businessId, `Vermietung ${v.plate} storniert (Mieter offline)`, -income, c.characterId).catch((e) => log.error(`Storno Firma ${offer.businessId}`, e));
    await returnToGarage(v);
    throw new Error(`Mieter ${c.characterId} nicht mehr online`);
  }
  const hadKey = v.keys.has(c.characterId);
  v.keys.add(c.characterId); // nur im Speicher – kein Eintrag in vehicle_key
  v.setLocked(true, false);
  return { entity: v.entity, plate: v.plate, hadKey };
}

/** Nach erfolgreicher Zahlung (economy/payment.ts – ein Fehler hier erstattet die Zahlung automatisch) */
export async function startRental(c: Character, stationId: string, offer: Offer, hours: number, deposit: number): Promise<Rental> {
  const station = stationById(stationId);
  if (!station || !HOURS.includes(hours as (typeof HOURS)[number])) throw new Error('ungültige Miete');
  if (rentals.has(c.characterId) || starting.has(c.characterId)) {
    notify(c.player, 'red', 'Mietwagen', 'Du hast bereits einen Mietwagen.');
    throw new Error('bereits Mietwagen');
  }
  if (c.player.distanceTo(station.ped) > PAY_RANGE) {
    notify(c.player, 'red', 'Mietwagen', 'Du hast dich von der Verleihstelle entfernt.');
    throw new Error('nicht an der Verleihstelle');
  }
  starting.add(c.characterId);
  try {
    const spawned = offer.kind === 'city' ? { ...(await spawnCity(c, station, offer)), hadKey: false } : await spawnBusiness(c, station, offer, hours);
    // 12.12.2026: Verbindung während des Bereitstellens getrennt (Firmenwagen prüft spawnBusiness nach jedem await selbst)
    if (offer.kind === 'city' && !stillOnline(c)) {
      removeSpecialVehicle(spawned.entity);
      throw new Error(`Mieter ${c.characterId} nicht mehr online`);
    }
    const r: Rental = {
      characterId: c.characterId,
      accountId: c.accountId,
      kind: offer.kind,
      entity: spawned.entity,
      vehId: offer.kind === 'business' ? offer.vehId : 0,
      businessId: offer.kind === 'business' ? offer.businessId : 0,
      name: offer.name,
      plate: spawned.plate,
      deposit,
      endsAt: Date.now() + hours * 3_600_000,
      warned: false,
      hadKey: spawned.hadKey,
    };
    rentals.set(c.characterId, r);
    notify(c.player, 'green', 'Mietwagen', `${offer.name} (${r.plate}) steht bereit – ${hours} h gemietet. Rückgabe an einer Verleihstelle, sonst verfällt die Kaution.`, 20);
    return r;
  } finally {
    starting.delete(c.characterId);
  }
}

export type EndReason = 'return' | 'expired' | 'left' | 'destroyed';

async function retryReturnToGarage(vehId: number, entity: number): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const v = vehicleById(vehId);
    if (!v || v.entity !== entity) return; // schon eingeparkt/abgeschleppt
    try {
      if (await returnToGarage(v)) return;
    } catch (e) {
      // 12.12.2026: flushStorage/UPDATE kann werfen – nächster Versuch statt Abbruch
      log.error(`Firmen-Mietwagen ${vehId} zurückstellen (Versuch ${i + 1})`, e);
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  log.warn(`Firmen-Mietwagen ${vehId} konnte nicht zurück in die Garage`);
}

/** Miete beenden: Kaution abrechnen, dann Fahrzeug entfernen. Idempotent. */
export async function endRental(r: Rental, reason: EndReason): Promise<number> {
  if (rentals.get(r.characterId) !== r) return 0;
  rentals.delete(r.characterId);
  const exists = r.entity !== 0 && DoesEntityExist(r.entity);
  const v = r.kind === 'business' ? vehicleById(r.vehId) : undefined;
  // 12.12.2026: Firmenwagen-Instanz weg, ohne dass der Mieter ihn eingeparkt hat (Dritte/System) → kein Verschulden
  const removedByOthers = r.kind === 'business' && reason === 'destroyed' && (!v || v.entity !== r.entity) && !r.parkedByRenter;
  // Firmenwagen vom Mieter eingeparkt (Instanz weg): Schaden unbekannt → nur „nicht zurückgegeben“
  const damage = removedByOthers ? 0 : exists ? damageOf(r.entity) : r.kind === 'business' ? 0 : 1;
  const returned = reason === 'return' && exists;
  const refund = removedByOthers ? roundMoney(r.deposit) : depositRefund(r.deposit, damage, returned);
  const kept = roundMoney(r.deposit - refund);
  // 12.12.2026: erst abrechnen, dann zurückstellen – ein Fehler beim Zurückstellen darf die Erstattung nicht verhindern
  const c = characterById(r.characterId);
  try {
    if (refund > 0) {
      if (c) c.bankTransaction('Mietwagen: Kaution zurück', refund);
      else await db().execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ?', [refund, r.characterId]).catch((e) => log.error(`Kaution ${r.characterId}`, e));
    }
    if (r.kind === 'business' && kept > 0) {
      await businessBankTransaction(r.businessId, `Mietwagen ${r.plate}: einbehaltene Kaution`, kept).catch((e) => log.error(`Kaution an Firma ${r.businessId}`, e));
    }
  } finally {
    try {
      if (r.kind === 'city') removeSpecialVehicle(r.entity);
      else {
        if (v && !r.hadKey) v.keys.delete(r.characterId);
        if (v && v.entity === r.entity) await retryReturnToGarage(r.vehId, r.entity);
      }
    } catch (e) {
      log.error(`Mietwagen ${r.plate} entfernen`, e);
    }
  }
  if (c && reason !== 'left') {
    const why = {
      return: 'Danke für die Rückgabe!',
      expired: 'Die Mietzeit ist abgelaufen – das Fahrzeug wurde abgeholt.',
      destroyed: removedByOthers ? 'Der Mietwagen wurde vom Vermieter eingezogen.' : 'Der Mietwagen ist nicht mehr verfügbar.',
      left: '',
    }[reason];
    const money = r.deposit > 0 ? ` Kaution: $${refund} von $${r.deposit} zurück${damage > 0 ? ` (Schaden ${Math.round(damage * 100)} %)` : ''}.` : '';
    notify(c.player, reason === 'return' ? 'green' : 'yellow', 'Mietwagen', `${why}${money}`, 20);
  }
  log.info(`Miete ${r.plate} (Charakter ${r.characterId}) beendet: ${reason}${removedByOthers ? ' (durch Dritte)' : ''}, Kaution ${refund}/${r.deposit}`);
  return refund;
}

const vehicleAtStation = (entity: number) => {
  if (!DoesEntityExist(entity)) return undefined;
  const [x, y, z] = GetEntityCoords(entity);
  return STATIONS.find((s) => dist({ x: x!, y: y!, z: z! }, s.ped) <= RETURN_RANGE);
};
const vehicleEmpty = (entity: number) => [-1, 0, 1, 2].every((seat) => !GetPedInVehicleSeat(entity, seat));

/** Alle 15 s: Warnung 5 min vorher, Ende (an einer Verleihstelle abgestellt zählt als Rückgabe), Fahrzeug weg */
export async function rentalTick(now = Date.now()): Promise<void> {
  for (const r of [...rentals.values()]) {
    // 12.12.2026: ein Fehler bei einer Miete bricht die Schleife für die übrigen nicht ab
    try {
      const v = r.kind === 'business' ? vehicleById(r.vehId) : undefined;
      const gone = !DoesEntityExist(r.entity) || (r.kind === 'business' && (!v || v.entity !== r.entity));
      if (gone) {
        await endRental(r, 'destroyed');
        continue;
      }
      if (now >= r.endsAt) {
        await endRental(r, vehicleAtStation(r.entity) && vehicleEmpty(r.entity) ? 'return' : 'expired');
        continue;
      }
      const warnMin = S.warnBeforeMin.get();
      if (!r.warned && r.endsAt - now <= warnMin * 60_000) {
        r.warned = true;
        const c = characterById(r.characterId);
        if (c) notify(c.player, 'yellow', 'Mietwagen', `Deine Miete (${r.plate}) endet in ${warnMin} Minuten. Gib das Fahrzeug an einer Verleihstelle zurück, sonst verfällt die Kaution.`, 30);
      }
    } catch (e) {
      log.error(`Miete ${r.plate} (Charakter ${r.characterId})`, e);
    }
  }
}

/* ---------- Firmenflotte ---------- */
export interface FleetEntry {
  vehId: number;
  businessId: number;
  pricePerHour: number;
}
const fleet = new Map<number, FleetEntry>();
let fleetLoaded = false;
let fleetPersistent = false;
let fleetLoading: Promise<void> | null = null;

const missingTable = (e: unknown) => {
  const x = e as { code?: string; errno?: number; message?: string };
  return x?.code === 'ER_NO_SUCH_TABLE' || x?.errno === 1146 || /doesn't exist/i.test(String(x?.message ?? ''));
};

/** Flotte beim ersten Zugriff laden; ohne Tabelle nur im Speicher (Warnung im Log) */
export async function ensureFleet(): Promise<void> {
  if (fleetLoaded) return;
  fleetLoading ??= (async () => {
    try {
      const rows = await db().query('SELECT `vehicleID`, `businessID`, `pricePerHour` FROM `business_rental_fleet`');
      for (const r of rows) fleet.set(Number(r.vehicleID), { vehId: Number(r.vehicleID), businessId: Number(r.businessID), pricePerHour: Number(r.pricePerHour) });
      fleetPersistent = true;
    } catch (e) {
      if (!missingTable(e)) throw e;
      fleetPersistent = false;
      log.warn('Tabelle business_rental_fleet fehlt – Firmenflotte nur im Speicher (geht beim Neustart verloren). Migration nötig.');
    }
    fleetLoaded = true;
  })().finally(() => (fleetLoading = null));
  await fleetLoading;
}
export const fleetIsPersistent = () => fleetPersistent;
export const fleetEntry = (vehId: number) => fleet.get(vehId);

/**
 * ECO2 (14.12.2026): Firma wird geschlossen (business/close.ts). Flotteneinträge der Firma aus dem Speicher nehmen –
 * ab jetzt kein Angebot und kein neuer Mietbeginn mehr (startRental prüft den Eintrag); die Tabellenzeilen löscht
 * deleteBusinessRecords in der Schließ-Transaktion. Liefert die betroffenen Fahrzeug-IDs.
 */
export async function forgetBusinessFleet(businessId: number): Promise<number[]> {
  await ensureFleet().catch((e) => log.error('Firmenflotte laden', e));
  const ids = [...fleet.values()].filter((e) => e.businessId === businessId).map((e) => e.vehId);
  for (const id of ids) fleet.delete(id);
  return ids;
}

/**
 * ECO2 (14.12.2026): laufende Mieten der Firma beenden, bevor die Fahrzeuge an den Inhaber gehen. Das Fahrzeug wird
 * zuerst eingeparkt (returnToGarage: speichern, despawnen, Behälter abschließen); danach gilt es als „durch den Vermieter
 * eingezogen“ (endRental 'destroyed' ohne Mieter-Einparken) – der Mieter bekommt die volle Kaution zurück.
 */
export async function endBusinessRentals(businessId: number): Promise<number> {
  let ended = 0;
  for (const r of [...rentals.values()]) {
    if (r.kind !== 'business' || r.businessId !== businessId) continue;
    const v = vehicleById(r.vehId);
    if (v && v.entity === r.entity) await returnToGarage(v).catch((e) => log.error(`Firmen-Mietwagen ${r.vehId} einparken (Firma ${businessId} geschlossen)`, e));
    await endRental(r, 'destroyed');
    ended++;
  }
  return ended;
}

async function saveFleet(e: FleetEntry | { vehId: number; removed: true }): Promise<void> {
  if ('removed' in e) fleet.delete(e.vehId);
  else fleet.set(e.vehId, e);
  if (!fleetPersistent) return;
  if ('removed' in e) await db().execute('DELETE FROM `business_rental_fleet` WHERE `vehicleID` = ?', [e.vehId]);
  else
    await db().execute(
      'INSERT INTO `business_rental_fleet` (`vehicleID`, `businessID`, `pricePerHour`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `businessID` = VALUES(`businessID`), `pricePerHour` = VALUES(`pricePerHour`)',
      [e.vehId, e.businessId, e.pricePerHour],
    );
}

/** Eingeparkte, freigegebene Firmenfahrzeuge (nur Autos/Motorräder, Firma existiert, Fahrzeug gehört noch der Firma) */
export async function businessOffers(): Promise<Extract<Offer, { kind: 'business' }>[]> {
  await ensureFleet();
  if (fleet.size === 0) return [];
  const ids = [...fleet.keys()];
  const rows = await db().query(
    'SELECT cv.`id`, cv.`businessID`, cv.`numberPlate`, v.`displayName`, b.`name` AS businessName FROM `character_vehicles` cv ' +
      'INNER JOIN `vehicles` v ON v.`id` = cv.`vehicleID` INNER JOIN `business` b ON b.`id` = cv.`businessID` ' +
      `WHERE cv.\`id\` IN (${ids.map(() => '?').join(',')}) AND cv.\`ownerCharacterID\` = 0 AND cv.\`inGarage\` = 1 AND cv.\`towed\` = 0 AND v.\`vehicleType\` = 0 ORDER BY cv.\`id\``,
    ids,
  );
  const out: Extract<Offer, { kind: 'business' }>[] = [];
  for (const r of rows) {
    const e = fleet.get(Number(r.id));
    if (!e || e.businessId !== Number(r.businessID)) continue;
    out.push({ kind: 'business', vehId: e.vehId, businessId: e.businessId, businessName: String(r.businessName ?? ''), name: String(r.displayName ?? ''), plate: String(r.numberPlate ?? ''), pricePerHour: e.pricePerHour });
    if (out.length >= MAX_BUSINESS_OFFERS) break;
  }
  return out;
}

const canManage = async (c: Character) => {
  if (!c.inBusiness || c.businessId <= 0) return false;
  const m = await member(c.businessId, c.characterId);
  return !!m && (m.owner || m.coOwner);
};
async function ownsBusinessVehicle(businessId: number, vehId: number): Promise<boolean> {
  const rows = await db().query('SELECT 1 FROM `character_vehicles` WHERE `id` = ? AND `businessID` = ? AND `ownerCharacterID` = 0 LIMIT 1', [vehId, businessId]);
  return rows.length > 0;
}
export const clampBusinessPrice = (price: number) => Math.min(S.businessMaxPrice.get(), Math.max(1, Math.round(price)));

/* ---------- NativeUI-Menüs (Auswahl über Token, Aktionen liegen nur auf dem Server) ---------- */
type Action =
  | { t: 'pick'; offer: Offer }
  | { t: 'hours'; offer: Offer; hours: number }
  | { t: 'return' }
  | { t: 'back' }
  | { t: 'fleetVeh'; vehId: number }
  | { t: 'fleetAdd'; vehId: number }
  | { t: 'fleetRemove'; vehId: number }
  | { t: 'fleetPrice'; vehId: number; delta: number }
  | { t: 'fleetBack' };
interface Session {
  kind: 'station' | 'fleet';
  stationId: string;
  actions: Map<string, Action>;
  expires: number;
}
const sessions = new Map<number, Session>();
interface MenuOption {
  title: string;
  description: string;
  action: Action;
}
const EVENT = 'rental_menu';

function showMenu(p: IvPlayer, c: Character, kind: Session['kind'], stationId: string, title: string, options: MenuOption[], first: boolean): void {
  const actions = new Map<string, Action>();
  const rows = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  options.forEach((o, i) => {
    const token = `a${i + 1}`;
    actions.set(token, o.action);
    rows.push({ id: i + 1, title: o.title, description: o.description, function: `${EVENT}|${token}` });
  });
  sessions.set(c.accountId, { kind, stationId, actions, expires: Date.now() + MENU_TTL });
  const data = JSON.stringify({ windowTitle: title, options: rows });
  if (first) p.triggerEvent('window_show', 'NativeUI', data);
  else p.triggerEvent('nativeUI_sendData', data);
}
const closeMenu = (p: IvPlayer, c: Character) => {
  sessions.delete(c.accountId);
  p.triggerEvent('window_close', 'NativeUI');
};

const remaining = (ms: number) => {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};

export async function openStation(p: IvPlayer, c: Character, station: RentalStation, first = true): Promise<void> {
  const r = rentals.get(c.characterId);
  if (r) {
    const at = vehicleAtStation(r.entity);
    const opts: MenuOption[] = [];
    if (at && vehicleEmpty(r.entity)) opts.push({ title: `${r.name} (${r.plate}) zurückgeben`, description: `Kaution $${r.deposit} abzüglich Schäden zurück`, action: { t: 'return' } });
    else opts.push({ title: 'Rückgabe nicht möglich', description: `Stell ${r.plate} leer in der Nähe einer Verleihstelle ab (max. ${RETURN_RANGE} m)`, action: { t: 'back' } });
    showMenu(p, c, 'station', station.id, station.name, opts, first);
    notify(p, 'yellow', 'Mietwagen', `Deine Miete ${r.plate} läuft noch ${remaining(r.endsAt - Date.now())}.`);
    return;
  }
  const deposit = roundMoney(S.deposit.get());
  const city = roundMoney(S.pricePerHour.get());
  const opts: MenuOption[] = CITY_FLEET.map((f) => ({
    title: `${f.name} – $${city}/h`,
    description: `Stadtverleih · Kaution $${deposit}`,
    action: { t: 'pick', offer: { kind: 'city', model: f.model, name: f.name, pricePerHour: city } },
  }));
  for (const o of await businessOffers()) {
    opts.push({ title: `${o.name} (${o.businessName}) – $${o.pricePerHour}/h`, description: `Firmenangebot · ${o.plate} · Kaution $${deposit}`, action: { t: 'pick', offer: o } });
  }
  showMenu(p, c, 'station', station.id, station.name, opts, first);
}

function openHours(p: IvPlayer, c: Character, station: RentalStation, offer: Offer): void {
  const deposit = roundMoney(S.deposit.get());
  const opts: MenuOption[] = HOURS.map((h) => ({
    title: `${h} ${h === 1 ? 'Stunde' : 'Stunden'} – $${totalPrice(offer.pricePerHour, h, deposit)}`,
    description: `Miete $${roundMoney(offer.pricePerHour * h)} + Kaution $${deposit}`,
    action: { t: 'hours', offer, hours: h },
  }));
  opts.push({ title: 'Zurück', description: 'Andere Fahrzeugauswahl', action: { t: 'back' } });
  showMenu(p, c, 'station', station.id, `${offer.name}`, opts, false);
}

function pay(p: IvPlayer, c: Character, station: RentalStation, offer: Offer, hours: number): void {
  if (rentals.has(c.characterId)) {
    notify(p, 'red', 'Mietwagen', 'Du hast bereits einen Mietwagen.');
    return;
  }
  const deposit = roundMoney(S.deposit.get());
  const total = totalPrice(offer.pricePerHour, hours, deposit);
  closeMenu(p, c);
  requestPayment(c, 'Mietwagen', `Mietwagen ${offer.name} (${hours} h, inkl. $${deposit} Kaution)`, total, async (payer) => {
    await startRental(payer, station.id, offer, hours, deposit);
  });
}

export async function openFleetMenu(p: IvPlayer, c: Character, first = true): Promise<void> {
  if (!(await canManage(c))) {
    notify(p, 'red', 'Firmenverleih', 'Nur Inhaber und Mitinhaber einer Firma können den Verleih verwalten.');
    return;
  }
  await ensureFleet();
  const rows = await db().query(
    'SELECT cv.`id`, cv.`numberPlate`, v.`displayName` FROM `character_vehicles` cv INNER JOIN `vehicles` v ON v.`id` = cv.`vehicleID` ' +
      'WHERE cv.`businessID` = ? AND cv.`ownerCharacterID` = 0 AND v.`vehicleType` = 0 ORDER BY cv.`id` LIMIT 30',
    [c.businessId],
  );
  if (rows.length === 0) {
    notify(p, 'yellow', 'Firmenverleih', 'Deine Firma hat keine Autos oder Motorräder (Kauf beim Autohaus „für das Unternehmen“).');
    return;
  }
  const opts: MenuOption[] = rows.map((r) => {
    const e = fleet.get(Number(r.id));
    return {
      title: `${String(r.displayName ?? '')} ${String(r.numberPlate ?? '')} – ${e ? `im Verleih, $${e.pricePerHour}/h` : 'nicht im Verleih'}`,
      description: 'Verwalten',
      action: { t: 'fleetVeh', vehId: Number(r.id) },
    };
  });
  if (!fleetPersistent) notify(p, 'yellow', 'Firmenverleih', 'Hinweis: Die Freigaben werden derzeit nicht dauerhaft gespeichert (Datenbank-Tabelle fehlt).');
  showMenu(p, c, 'fleet', '', 'Firmenverleih', opts, first);
}

async function openFleetVehicle(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const e = fleet.get(vehId);
  const opts: MenuOption[] = e
    ? [
        { title: `Preis: $${e.pricePerHour}/h – +10`, description: `Höchstens $${S.businessMaxPrice.get()}/h`, action: { t: 'fleetPrice', vehId, delta: 10 } },
        { title: 'Preis −10', description: 'Mindestens $1/h', action: { t: 'fleetPrice', vehId, delta: -10 } },
        { title: 'Preis +100', description: '', action: { t: 'fleetPrice', vehId, delta: 100 } },
        { title: 'Preis −100', description: '', action: { t: 'fleetPrice', vehId, delta: -100 } },
        { title: 'Aus dem Verleih nehmen', description: 'Laufende Mieten bleiben bis zum Ende', action: { t: 'fleetRemove', vehId } },
      ]
    : [{ title: 'In den Verleih geben', description: `Startpreis $${clampBusinessPrice(S.pricePerHour.get())}/h, danach anpassbar`, action: { t: 'fleetAdd', vehId } }];
  opts.push({ title: 'Zurück', description: 'Fahrzeugliste', action: { t: 'fleetBack' } });
  showMenu(p, c, 'fleet', '', 'Firmenverleih', opts, false);
}

/** rental_menu|<Token> aus der NativeUI */
export async function handleMenu(p: IvPlayer, c: Character, token: string): Promise<void> {
  const s = sessions.get(c.accountId);
  const action = s?.actions.get(token);
  if (!s || !action || s.expires < Date.now()) return;
  if (s.kind === 'station') {
    const station = stationById(s.stationId);
    if (!station || p.distanceTo(station.ped) > MENU_RANGE) return closeMenu(p, c);
    switch (action.t) {
      case 'pick':
        return openHours(p, c, station, action.offer);
      case 'hours':
        return pay(p, c, station, action.offer, action.hours);
      case 'back':
        return openStation(p, c, station, false);
      case 'return': {
        const r = rentals.get(c.characterId);
        closeMenu(p, c);
        if (!r) return;
        if (!vehicleAtStation(r.entity) || !vehicleEmpty(r.entity)) {
          notify(p, 'red', 'Mietwagen', `Stell das Fahrzeug leer in der Nähe einer Verleihstelle ab (max. ${RETURN_RANGE} m).`);
          return;
        }
        await endRental(r, 'return');
        return;
      }
      default:
        return;
    }
  }
  // Firmenverleih: jede Aktion erneut gegen Mitgliedschaft und Fahrzeugbesitz prüfen
  if (!(await canManage(c))) return closeMenu(p, c);
  if (action.t === 'fleetBack') return openFleetMenu(p, c, false);
  if (!('vehId' in action) || !(await ownsBusinessVehicle(c.businessId, action.vehId))) return closeMenu(p, c);
  if (action.t === 'fleetVeh') return openFleetVehicle(p, c, action.vehId);
  if (action.t === 'fleetAdd') {
    await saveFleet({ vehId: action.vehId, businessId: c.businessId, pricePerHour: clampBusinessPrice(S.pricePerHour.get()) });
    logBusinessAction(c, 'business_setting', `In den Verleih gegeben ($${clampBusinessPrice(S.pricePerHour.get())}/h)`, `Fahrzeug ${action.vehId}`); // ORGACT 14.12.2026
    notify(p, 'green', 'Firmenverleih', 'Das Fahrzeug ist jetzt im Verleih (an den Verleihstellen, solange es eingeparkt ist).');
  } else if (action.t === 'fleetRemove') {
    await saveFleet({ vehId: action.vehId, removed: true });
    logBusinessAction(c, 'business_setting', 'Aus dem Verleih genommen', `Fahrzeug ${action.vehId}`); // ORGACT 14.12.2026
    notify(p, 'yellow', 'Firmenverleih', 'Das Fahrzeug ist nicht mehr im Verleih.');
  } else if (action.t === 'fleetPrice') {
    const e = fleet.get(action.vehId);
    if (!e || e.businessId !== c.businessId) return openFleetVehicle(p, c, action.vehId);
    const next = clampBusinessPrice(e.pricePerHour + action.delta);
    await saveFleet({ ...e, pricePerHour: next });
    if (next !== e.pricePerHour) logBusinessAction(c, 'business_price', `Mietpreis $${e.pricePerHour}/h → $${next}/h`, `Fahrzeug ${action.vehId}`); // ORGACT 14.12.2026
  }
  return openFleetVehicle(p, c, action.vehId);
}

/* ---------- L von außen (Sonderfahrzeuge kennen sonst nur L auf dem Fahrersitz) ---------- */
export function pressLRental(p: IvPlayer, c: Character): boolean {
  if (GetVehiclePedIsIn(p.ped, false) !== 0) return false;
  const r = rentals.get(c.characterId);
  if (!r || r.kind !== 'city') return false;
  const sv = specialVehicleOf(r.entity);
  if (!sv || !DoesEntityExist(r.entity)) return false;
  const [x, y, z] = GetEntityCoords(r.entity);
  if (p.distanceTo({ x: x!, y: y!, z: z! }) > 4) return false;
  toggleSpecialLock(p, sv, 'Mietwagen');
  return true;
}

export function registerVehicleRental(): void {
  for (const s of STATIONS) {
    createWorldPed(GetHashKey(s.ped.model), s.ped, s.ped.heading, 'Mietwagen');
    addBlip(225, s.ped, 0.8, 3, s.name, 255, true, 'dealers');
  }
  onPressE('vehicleRental', async (p, c) => {
    const s = stationNear(p.position);
    if (!s) return false;
    await openStation(p, c, s);
    return true;
  });
  onPressL('vehicleRental', pressLRental, PressLOrder.Vehicle + 1);
  onClient(EVENT, [arg.str(16, 1)] as const, async (p, token: string) => {
    const c = characterOf(p);
    if (c) await handleMenu(p, c, token);
  });
  command('/firmenverleih', async ({ p, c }) => openFleetMenu(p, c));
  every('vehicleRental', TICK_MS, () => rentalTick());
  hooks.playerLeaving.add('vehicleRental', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    sessions.delete(c.accountId);
    const r = rentals.get(c.characterId);
    if (r) await endRental(r, 'left');
  });
}

/** Für Tests */
export function resetRental(): void {
  rentals.clear();
  starting.clear();
  sessions.clear();
  fleet.clear();
  fleetLoaded = false;
  fleetPersistent = false;
  fleetLoading = null;
  plateCounter = 0;
}
