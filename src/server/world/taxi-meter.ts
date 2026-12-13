import { characters, characterOf, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { implausibleJump } from '../economy/route-jobs';
import { requestPayment, type PaymentType } from '../economy/payment';
import { taxiDrivers } from '../phone/service';
import { distance3 as dist, roundMoney } from '../../shared/math';

/**
 * WRL-06 Taxameter (neu 13.12.2026, Betreiber-freigegeben). Im Bestand wurde der Kilometerpreis (TaxiDriverHandler.costPerKM)
 * beim Dienstantritt erfasst und in der Fahrerliste angezeigt, aber nie abgerechnet – bezahlt wurde nur die Anfahrt.
 *
 * Ablauf:
 * - Der Taxifahrer im Dienst sitzt am Steuer und startet mit `/taxameter` das Taxameter für den Fahrgast in seinem Fahrzeug
 *   (bei mehreren Fahrgästen `/taxameter <Sitz>`, Sitz 1 = Beifahrer, 2/3 = hinten). Der Kilometerpreis wird beim Start
 *   festgehalten.
 * - Der Server misst die Strecke selbst: alle SAMPLE_MS die Position des Fahrzeugs (GetEntityCoords), Summe der Abstände.
 *   Ein Sprung schneller als erlaubt (route-jobs implausibleJump, Einstellung taxi.maxSpeedKmh) macht die Fahrt ungültig:
 *   sie endet ohne Buchung (Warnung im Log).
 * - Fahrgast und Fahrer sehen Strecke und laufenden Preis im HUD (taxi_meter_update/taxi_meter_hide, nur bei Änderung).
 * - Preis = gefahrene km × Kilometerpreis, kaufmännisch gerundet (ADR-023), höchstens taxi.maxFare.
 * - Ende: `/taxameter` (Fahrer) oder Fahrgast bzw. Fahrer nicht mehr im Fahrzeug (Abtastung) → Zahlungsfenster
 *   (economy/payment.ts, Bar/Karte) beim Fahrgast; nach der Zahlung bekommt der Fahrer den Betrag auf demselben Weg
 *   (Bar → Bargeld, Karte → Konto). Preis 0 $ → kein Zahlungsfenster.
 * - Ohne Buchung (Log): `/taxameter abbrechen`, Fahrgast lehnt ab/zu wenig Geld/Fenster verfällt, Verbindungsabbruch
 *   von Fahrer oder Fahrgast, Fahrer verlässt den Taxidienst, unplausibler Sprung. Ist der Fahrer beim Bezahlen nicht
 *   mehr online, erstattet payment.ts die Zahlung (Fortsetzung wirft).
 * - Kein Client-Tick: die Messung läuft nur serverseitig im Zeitgeber.
 */
const log = createLogger('taxi-meter');

const CATEGORY = 'Taxi';
export const S_MAX_FARE = defineSetting({
  key: 'taxi.maxFare',
  label: 'Taxameter: Höchstpreis je Fahrt ($)',
  category: CATEGORY,
  hint: 'Obergrenze des Fahrpreises (km × Kilometerpreis des Fahrers); Anfahrt wird getrennt bezahlt',
  type: 'int',
  default: 2500,
  min: 0,
  max: 100_000,
});
export const S_MAX_SPEED = defineSetting({
  key: 'taxi.maxSpeedKmh',
  label: 'Taxameter: höchste angenommene Geschwindigkeit (km/h)',
  category: CATEGORY,
  hint: 'Sprung zwischen zwei Abtastungen schneller als das Dreifache → Fahrt ungültig (Teleport-Schutz)',
  type: 'int',
  default: 200,
  min: 60,
  max: 500,
});
/** Abstand der serverseitigen Positionsabtastung (ms) */
export const SAMPLE_MS = 5_000;

export interface TaxiMeter {
  driverCharacterId: number;
  passengerCharacterId: number;
  driver: IvPlayer;
  passenger: IvPlayer;
  vehicle: number;
  /** Kilometerpreis beim Start */
  perKm: number;
  /** gefahrene Meter */
  meters: number;
  last: Vec3;
  lastAt: number;
  startedAt: number;
  /** zuletzt ans HUD gesendeter Preis/Strecke (nur bei Änderung senden) */
  shown: string;
}
/** Schlüssel: characterId des Fahrers */
const meters = new Map<number, TaxiMeter>();

export const taxiMeterOf = (driverCharacterId: number) => meters.get(driverCharacterId);
export const taxiMeterOfPassenger = (passengerCharacterId: number) => [...meters.values()].find((m) => m.passengerCharacterId === passengerCharacterId);
export function clearTaxiMeters(): void {
  meters.clear();
}

const entityPos = (e: number): Vec3 => {
  const [x = 0, y = 0, z = 0] = GetEntityCoords(e) as number[];
  return { x, y, z };
};
const vehicleOf = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false);
const km = (m: number) => Math.round(m / 100) / 10;

/** Fahrpreis zur Strecke: km × Kilometerpreis, kaufmännisch gerundet, höchstens taxi.maxFare */
export function fareFor(metersDriven: number, perKm: number): number {
  const raw = roundMoney((Math.max(0, metersDriven) / 1000) * Math.max(0, perKm));
  return Math.min(raw, S_MAX_FARE.get());
}

function show(m: TaxiMeter, force = false): void {
  const price = fareFor(m.meters, m.perKm);
  const payload = JSON.stringify({ km: km(m.meters), price, perKm: m.perKm, maxFare: S_MAX_FARE.get() });
  if (!force && payload === m.shown) return;
  m.shown = payload;
  for (const p of [m.driver, m.passenger]) if (isConnected(p)) p.triggerEvent('taxi_meter_update', payload);
}
function hide(m: TaxiMeter): void {
  for (const p of [m.driver, m.passenger]) if (isConnected(p)) p.triggerEvent('taxi_meter_hide');
}

const characterById = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId);

/** Fahrgast auf dem Sitz (GTA-Sitzindex) im Fahrzeug – nur eingeloggte Spieler-Charaktere */
function passengerOn(veh: number, seat: number): Character | undefined {
  const ped = GetPedInVehicleSeat(veh, seat);
  if (!ped) return undefined;
  for (const c of characters.values()) if (c.player.ped === ped) return c;
  return undefined;
}

/** `/taxameter [Sitz]`: Taxameter starten. Liefert true bei Erfolg. */
export function startTaxiMeter(p: IvPlayer, c: Character, seatArg?: number): boolean {
  const driver = taxiDrivers.get(c.characterId);
  if (!driver || !c.inJob) {
    notify(p, 'red', 'Taxameter', 'Du bist nicht im Taxidienst!');
    return false;
  }
  if (meters.has(c.characterId)) {
    notify(p, 'red', 'Taxameter', 'Das Taxameter läuft bereits!');
    return false;
  }
  const veh = vehicleOf(p);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== p.ped) {
    notify(p, 'red', 'Taxameter', 'Du musst am Steuer eines Fahrzeugs sitzen!');
    return false;
  }
  let passenger: Character | undefined;
  if (seatArg !== undefined) {
    // Sitz 1 = Beifahrer (GTA-Sitz 0), 2/3 = hinten (1/2) usw.
    if (seatArg < 1 || seatArg > 15) {
      notify(p, 'red', 'Taxameter', 'Ungültiger Sitz!');
      return false;
    }
    passenger = passengerOn(veh, seatArg - 1);
  } else {
    const all: Character[] = [];
    for (let seat = 0; seat < 16; seat++) {
      const o = passengerOn(veh, seat);
      if (o) all.push(o);
    }
    if (all.length > 1) {
      notify(p, 'yellow', 'Taxameter', 'Mehrere Fahrgäste – wähle den Sitz: /taxameter 1 (Beifahrer), 2, 3 …');
      return false;
    }
    passenger = all[0];
  }
  if (!passenger || passenger === c) {
    notify(p, 'red', 'Taxameter', 'Auf diesem Platz sitzt kein Fahrgast!');
    return false;
  }
  if (taxiMeterOfPassenger(passenger.characterId)) {
    notify(p, 'red', 'Taxameter', 'Für diesen Fahrgast läuft bereits ein Taxameter!');
    return false;
  }
  const now = Date.now();
  const m: TaxiMeter = {
    driverCharacterId: c.characterId,
    passengerCharacterId: passenger.characterId,
    driver: p,
    passenger: passenger.player,
    vehicle: veh,
    perKm: driver.costPerKM,
    meters: 0,
    last: entityPos(veh),
    lastAt: now,
    startedAt: now,
    shown: '',
  };
  meters.set(c.characterId, m);
  notify(p, 'green', 'Taxameter', `Taxameter gestartet ($${m.perKm} pro km).`);
  notify(passenger.player, 'yellow', 'Taxameter', `Das Taxameter läuft: $${m.perKm} pro km, höchstens $${S_MAX_FARE.get()}.`);
  log.info(`${rpLabel(c)} startet Taxameter für ${rpLabel(passenger)} ($${m.perKm}/km)`);
  show(m, true);
  return true;
}

/** Fahrt ohne Buchung beenden (Abbruch, Disconnect, Dienstende, Sprung) */
export function cancelTaxiMeter(driverCharacterId: number, reason: string): void {
  const m = meters.get(driverCharacterId);
  if (!m) return;
  meters.delete(driverCharacterId);
  hide(m);
  log.info(`Taxameter Fahrer ${m.driverCharacterId} / Fahrgast ${m.passengerCharacterId} ohne Buchung beendet (${reason}), ${km(m.meters)} km, $${fareFor(m.meters, m.perKm)}`);
  for (const p of [m.driver, m.passenger]) if (isConnected(p)) notify(p, 'yellow', 'Taxameter', 'Die Taxifahrt wurde ohne Abrechnung beendet.');
}

/**
 * Fahrt regulär beenden und abrechnen: Zahlungsfenster beim Fahrgast. Liefert den Preis (0 = nichts abzurechnen).
 * Die letzte Teilstrecke seit der letzten Abtastung wird noch gemessen (mit Sprungprüfung).
 */
export function finishTaxiMeter(driverCharacterId: number, now = Date.now()): number {
  const m = meters.get(driverCharacterId);
  if (!m) return 0;
  if (!advance(m, now)) return 0; // ungültig → bereits ohne Buchung beendet
  meters.delete(driverCharacterId);
  hide(m);
  const price = fareFor(m.meters, m.perKm);
  const passenger = characterOf(m.passenger);
  const ride = `${km(m.meters)} km`;
  if (price <= 0 || !passenger || passenger.characterId !== m.passengerCharacterId) {
    if (isConnected(m.driver)) notify(m.driver, 'yellow', 'Taxameter', `Fahrt beendet (${ride}) – nichts abzurechnen.`);
    log.info(`Taxameter Fahrer ${m.driverCharacterId}: Fahrt ${ride} ohne Betrag beendet`);
    return 0;
  }
  if (isConnected(m.driver)) notify(m.driver, 'green', 'Taxameter', `Fahrt beendet (${ride}): $${price} – der Fahrgast bezahlt.`);
  requestPayment(
    passenger,
    'Taxifahrt',
    'Taxifahrt',
    price,
    (payer: Character, type: PaymentType) => {
      const drv = characterById(m.driverCharacterId);
      // Fahrer offline/ausgewechselt: Fortsetzung wirft → payment.ts erstattet dem Fahrgast den Betrag
      if (!drv || !isConnected(drv.player)) throw new Error(`Taxifahrer ${m.driverCharacterId} nicht mehr online`);
      if (type === 'cash') drv.handTransaction('Taxifahrt', price);
      else drv.bankTransaction('Taxifahrt', price);
      notify(drv.player, 'green', 'Taxameter', `Der Fahrgast hat $${price} bezahlt.`);
      log.info(`Taxifahrt ${ride}: ${rpLabel(payer)} zahlt $${price} (${type}) an ${rpLabel(drv)}`);
    },
    (payer: Character, reason) => {
      log.info(`Taxifahrt ${ride} ($${price}) nicht bezahlt: ${rpLabel(payer)} (${reason}) – nichts gebucht`);
      const drv = characterById(m.driverCharacterId);
      if (drv && isConnected(drv.player)) notify(drv.player, 'red', 'Taxameter', 'Der Fahrgast hat die Taxifahrt nicht bezahlt.');
    },
  );
  return price;
}

/**
 * Strecke seit der letzten Abtastung aufaddieren. false = unplausibler Sprung oder Fahrzeug weg → Fahrt ohne Buchung
 * beendet.
 */
function advance(m: TaxiMeter, now: number): boolean {
  if (!m.vehicle || !DoesEntityExist(m.vehicle)) {
    cancelTaxiMeter(m.driverCharacterId, 'Fahrzeug nicht mehr vorhanden');
    return false;
  }
  const cur = entityPos(m.vehicle);
  const dt = now - m.lastAt;
  if (implausibleJump(m.last, cur, dt, S_MAX_SPEED.get())) {
    log.warn(`Taxameter Fahrer ${m.driverCharacterId}: Fahrzeug ${Math.round(dist(m.last, cur))} m in ${Math.round(dt / 1000)} s – Fahrt ungültig`);
    cancelTaxiMeter(m.driverCharacterId, 'unplausibler Sprung');
    return false;
  }
  m.meters += dist(m.last, cur);
  m.last = cur;
  m.lastAt = now;
  return true;
}

/** Alle SAMPLE_MS: Strecke messen, HUD aktualisieren; ausgestiegen → abrechnen, Verbindung weg → ohne Buchung */
export function sampleTaxiMeters(now = Date.now()): void {
  for (const m of [...meters.values()]) {
    if (!isConnected(m.driver) || !isConnected(m.passenger)) {
      cancelTaxiMeter(m.driverCharacterId, 'Verbindung getrennt');
      continue;
    }
    const driverIn = vehicleOf(m.driver) === m.vehicle && GetPedInVehicleSeat(m.vehicle, -1) === m.driver.ped;
    const passengerIn = vehicleOf(m.passenger) === m.vehicle;
    if (!driverIn || !passengerIn) {
      finishTaxiMeter(m.driverCharacterId, now);
      continue;
    }
    if (advance(m, now)) show(m);
  }
}

/** Spieler verlässt den Server: als Fahrer oder Fahrgast → Fahrt ohne Buchung beenden */
export function taxiMeterPlayerLeaving(p: IvPlayer): void {
  for (const m of [...meters.values()]) if (m.driver === p || m.passenger === p) cancelTaxiMeter(m.driverCharacterId, 'Verbindung getrennt');
}

export function registerTaxiMeter(): void {
  command('/taxameter', ({ p, c, check }) => {
    const sub = check[1];
    if (sub === 'abbrechen' || sub === 'stopp') {
      if (!meters.has(c.characterId)) return notify(p, 'red', 'Taxameter', 'Es läuft kein Taxameter!');
      cancelTaxiMeter(c.characterId, 'vom Fahrer abgebrochen');
      return;
    }
    if (meters.has(c.characterId) && sub === undefined) {
      finishTaxiMeter(c.characterId);
      return;
    }
    if (sub !== undefined && tryInt(sub) === null) return notify(p, 'red', 'Taxameter', 'Benutzung: /taxameter [Sitz] | /taxameter abbrechen');
    startTaxiMeter(p, c, sub === undefined ? undefined : tryInt(sub)!);
  });
  every('taxiMeterSample', SAMPLE_MS, () => sampleTaxiMeters());
  hooks.playerLeaving.add('taxiMeter', (p) => taxiMeterPlayerLeaving(p));
}
