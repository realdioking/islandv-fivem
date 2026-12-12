import type { Vec3 } from '../core/player';
import type { JobVehicleDef } from './job-common';

/**
 * Routenjobs Trucker (7), Lieferfahrer (8), Busfahrer (9) – Orte und Routen (Betreiber „Ja gerne“, 12.12.2026).
 *
 * Die Daten liegen bewusst im Code statt in `jobs`/`job_position`: Die Bestandstabellen kennen nur „ein Startpunkt +
 * zufällige Arbeitspunkte“ – Depot-Rückfahrt, Touren mit festen Stopps, eine Linie mit Reihenfolge, Anhänger und
 * Stopp-Radien passen nicht hinein. So ist keine Migration nötig, und die Routen sind an einer Stelle prüfbar.
 * Job-IDs 7–9 sind damit reserviert (die Tabelle `jobs` enthält derzeit nur 1 und 2).
 *
 * Herkunft der Koordinaten (jede Stelle ist markiert):
 * - [DB …]   aus vorhandenen Projektdaten (garages_spawnpoint, fuelstation_fuelpumps, shop.fill*, ped) – reale Orte,
 *            die im Bestand bereits angefahren/benutzt werden.
 * - [geschätzt – ingame prüfen]  ohne Projektdaten nach bekannter GTA-V-Lage gesetzt; vor dem Livebetrieb ingame
 *            abfahren und ggf. hier korrigieren.
 */

export const TRUCKER_JOB = 7;
export const DELIVERY_JOB = 8;
export const BUS_JOB = 9;

export interface RouteStop extends Vec3 {
  name: string;
}

export interface RouteJobDef {
  id: number;
  name: string;
  /** Job-Ped / E-Punkt am Depot */
  depot: Vec3;
  depotHeading: number;
  ped: string;
  /** Kartensymbol des Depots (GTA-Blip-Sprite) */
  blip: number;
  vehicle: JobVehicleDef;
  /** Erlaubte Entfernung Spieler ↔ Stopp (m); der Client löst bei der Hälfte aus */
  radius: number;
  /** Arbeitszeit am Stopp (s): Abladen / Paket übergeben / Fahrgastwechsel */
  workTime: number;
}

/* ---------- Trucker (7) ---------- */

/** Hafen Los Santos (Elysian Island, neben dem Ped „Fahrzeug Export“ [DB ped 107: −132.7 / −2384.0 / 6.0]) */
export const TRUCKER: RouteJobDef = {
  id: TRUCKER_JOB,
  name: 'Trucker',
  depot: { x: -145.0, y: -2386.0, z: 6.0 }, // [geschätzt – ingame prüfen] 12 m westlich des Export-Peds
  depotHeading: 176,
  ped: 's_m_m_trucker_01',
  blip: 477,
  vehicle: {
    model: 'phantom',
    heading: 90,
    spawns: [
      { x: -160.0, y: -2405.0, z: 6.0 }, // [geschätzt – ingame prüfen]
      { x: -160.0, y: -2415.0, z: 6.0 }, // [geschätzt – ingame prüfen]
      { x: -160.0, y: -2425.0, z: 6.0 }, // [geschätzt – ingame prüfen]
    ],
    // Phantom ≈ 9 m, trailers2 ≈ 13 m: Mittelpunkte ≈ 11 m auseinander
    trailer: { model: 'trailers2', offset: 11 },
  },
  radius: 8,
  workTime: 10,
};

/** Abladepunkt am Hafen für die Rückfracht [geschätzt – ingame prüfen] */
export const TRUCKER_DEPOT_DROP: RouteStop = { name: 'Hafen Los Santos', x: -185.0, y: -2415.0, z: 6.0 };

/** Ziele der Lieferaufträge – alle aus Projektdaten (LKW-taugliche Stellplätze bzw. Zapfsäulen) */
export const TRUCKER_TARGETS: RouteStop[] = [
  { name: 'Paleto Bay (LKW-Hof)', x: -16.87344, y: 6314.4717, z: 31.30174 }, // [DB garages_spawnpoint, Garage 13]
  { name: 'San Chianski (LKW-Hof)', x: 2900.0957, y: 4383.9692, z: 50.4146 }, // [DB garages_spawnpoint, Garage 12]
  { name: 'Harmony (LKW-Hof)', x: 165.55629, y: 2758.9348, z: 43.4525 }, // [DB garages_spawnpoint, Garage 51]
  { name: 'Vinewood Hills (LKW-Hof)', x: 183.3489, y: 1245.6572, z: 224.99037 }, // [DB garages_spawnpoint, Garage 49]
  { name: 'Sandy Shores (Tankstelle)', x: 2005.0112, y: 3774.1694, z: 32.4039 }, // [DB fuelstation_fuelpumps, Tankstelle 8]
  { name: 'East Highway (Tankstelle)', x: 2678.1248, y: 3261.5098, z: 55.4094 }, // [DB fuelstation_fuelpumps, Tankstelle 7]
  { name: 'Tataviam-Bergkette (Tankstelle)', x: 2581.2371, y: 365.3384, z: 108.6478 }, // [DB fuelstation_fuelpumps, Tankstelle 12]
  { name: 'Paleto Bay (Tankstelle)', x: 1702.6013, y: 6416.0479, z: 32.764 }, // [DB fuelstation_fuelpumps, Tankstelle 19]
  { name: 'Grapeseed (Flugplatz)', x: 2144.9573, y: 4815.1318, z: 41.8411 }, // [DB garages_spawnpoint, Garage 33]
];

/** Der Anhänger muss so nah am Stopp sein (m), sonst zählt die Lieferung nicht */
export const TRAILER_RANGE = 30;

/* ---------- Lieferfahrer (8) ---------- */

/** Lieferdepot La Mesa (am LKW-Hof La Mesa, Garage 7) */
export const DELIVERY: RouteJobDef = {
  id: DELIVERY_JOB,
  name: 'Lieferfahrer',
  depot: { x: 906.0, y: -1585.0, z: 30.8 }, // [geschätzt – ingame prüfen] ≈ 10 m neben dem Garagen-Ped (903.8 / −1575.6)
  depotHeading: 0,
  ped: 's_m_m_postal_01',
  blip: 478,
  vehicle: {
    model: 'boxville2',
    heading: 88,
    spawns: [
      { x: 913.97, y: -1571.9, z: 30.84 }, // [geschätzt – ingame prüfen] Verlängerung der Garagen-Stellplätze
      { x: 914.7, y: -1548.7, z: 30.82 }, // [geschätzt – ingame prüfen] Verlängerung der Garagen-Stellplätze
      { x: 914.2292, y: -1564.1569, z: 30.8369, h: 88.0468 }, // [DB garages_spawnpoint, Garage 7] – Ausweichplatz
    ],
  },
  radius: 5,
  workTime: 4,
};

/** Rückkehr zum Depot nach jeder Tour (im Lieferwagen) [DB garages_spawnpoint, Garage 7 – Mitte der Stellplätze] */
export const DELIVERY_DEPOT_DROP: RouteStop = { name: 'Lieferdepot La Mesa', x: 914.36, y: -1560.29, z: 30.83 };

/** Lieferadressen im Stadtgebiet – Lagerpunkte (shop.fill*) bzw. Verkaufs-Peds der Läden */
export const DELIVERY_STOPS: RouteStop[] = [
  { name: '24/7 Morningwood', x: -1484.1974, y: -375.62473, z: 40.16329 }, // [DB shop 1 fill]
  { name: '24/7 Grove Street', x: -42.08561, y: -1748.6907, z: 29.42104 }, // [DB shop 2 fill]
  { name: '24/7 Little Seoul', x: -708.05725, y: -903.52386, z: 19.21562 }, // [DB shop 3 fill]
  { name: '24/7 Strawberry', x: 31.14819, y: -1340.4445, z: 29.49702 }, // [DB shop 4 fill]
  { name: '24/7 Mirror Park', x: 1160.6134, y: -313.20044, z: 69.20515 }, // [DB shop 5 fill]
  { name: '24/7 Clinton Avenue', x: 376.39047, y: 333.9542, z: 103.56636 }, // [DB shop 6 fill]
  { name: '24/7 Vespucci Canals', x: -1219.667, y: -911.0587, z: 12.32636 }, // [DB shop 7 fill]
  { name: '24/7 Murrieta Heights', x: 1130.612, y: -984.23303, z: 46.41594 }, // [DB shop 19 fill]
  { name: '24/7 Golfplatz', x: -1415.7362, y: -262.2535, z: 46.37901 }, // [DB shop 21 fill]
  { name: 'Discount Store Mission Row', x: 427.06485, y: -806.8691, z: 29.49112 }, // [DB ped 40]
  { name: 'Discount Store Strawberry', x: 73.86781, y: -1392.4729, z: 29.37615 }, // [DB ped 39]
  { name: 'Discount Store Little Seoul', x: -822.4433, y: -1071.8605, z: 11.3281 }, // [DB ped 38]
  { name: 'Sub Urban Hawick', x: 126.9953, y: -224.28354, z: 54.55782 }, // [DB ped 34]
  { name: 'Ponsonbys Burton', x: -165.15654, y: -303.39423, z: 39.73333 }, // [DB ped 33]
  { name: 'Ponsonbys Morningwood', x: -1448.6372, y: -237.79778, z: 49.81357 }, // [DB ped 32]
  { name: 'Bademoden Vespucci', x: -1214.5023, y: -1524.2195, z: 4.38367 }, // [DB ped 50]
  { name: 'Maskenladen Vespucci', x: -1335.2827, y: -1278.3574, z: 4.86093 }, // [DB ped 51]
];

/** Der Lieferwagen muss beim Abliefern so nah am Stopp stehen (m) */
export const VAN_RANGE = 60;

/* ---------- Busfahrer (9) ---------- */

/** Busdepot Downtown (LS Transit) */
export const BUS: RouteJobDef = {
  id: BUS_JOB,
  name: 'Busfahrer',
  depot: { x: 453.6, y: -602.5, z: 28.6 }, // [geschätzt – ingame prüfen]
  depotHeading: 270,
  ped: 's_m_m_gentransport',
  blip: 513,
  vehicle: {
    model: 'bus',
    heading: 175,
    spawns: [
      { x: 462.22, y: -641.15, z: 28.45 }, // [geschätzt – ingame prüfen]
      { x: 468.5, y: -641.15, z: 28.45 }, // [geschätzt – ingame prüfen]
      { x: 474.8, y: -641.15, z: 28.45 }, // [geschätzt – ingame prüfen]
    ],
  },
  radius: 8,
  workTime: 5,
};

/**
 * Linie 1 „Innenstadt“ – feste Reihenfolge, nach der letzten Haltestelle beginnt die Linie von vorn.
 * Alle Haltestellen: [geschätzt – ingame prüfen] (keine Haltestellendaten im Projekt; Lage an bekannten Bushaltestellen
 * bzw. vor Projektorten wie LSPD/Krankenhaus/Waschstraße aus der Tabelle `blips`).
 */
export const BUS_LINE: RouteStop[] = [
  { name: 'Pillbox Hill, Strawberry Avenue', x: 304.36, y: -764.56, z: 29.31 },
  { name: 'Mission Row, LSPD', x: 437.63, y: -982.08, z: 30.7 }, // nahe [DB blips 2 LSPD]
  { name: 'Strawberry, Waschstraße', x: 24.64, y: -1391.74, z: 29.34 }, // nahe [DB blips 11 Waschstraße]
  { name: 'Davis, Forum Drive', x: -110.31, y: -1686.29, z: 29.31 },
  { name: 'Little Seoul, Palomino Avenue', x: -712.83, y: -824.56, z: 23.54 },
  { name: 'Little Seoul, Nord', x: -692.63, y: -670.44, z: 30.86 },
  { name: 'Rockford Hills, Krankenhaus', x: -472.92, y: -338.14, z: 35.2 }, // nahe [DB blips 1 Krankenhaus]
  { name: 'Pillbox Hill, Alta Street', x: -250.14, y: -886.78, z: 30.63 },
];
