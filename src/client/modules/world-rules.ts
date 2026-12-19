import { NO_NPC_VEHICLE_ZONES, PARKED_NPC_STATE_KEY, UNDERWATER_MAX_SECONDS, UNDERWATER_STATE_KEY } from '../../shared/world-state';

/**
 * Phase 3 – Weltregeln (Betreiberwunsch 12.12.2026, ROADMAP „Welt“).
 * - Open-World-NPCs (NONPC, Betreiberentscheidung 15.12.2026): keine Fußgänger und kein fahrender Verkehr – wie in
 *   RageMP, wo es keine Zufallsbevölkerung gab. Geparkte NPC-Fahrzeuge bleiben, weil der Fahrzeugdiebstahl
 *   (vehicles/theft.ts, Entscheidung 12.12.2026) sie braucht. Die Dichte-Natives wirken nur für den laufenden Frame,
 *   daher ein eigener kleiner Tick (nur fünf Native-Aufrufe). Feste Server-NPCs (Läden, Jobs) sind nicht betroffen.
 * - Keine Wanted-Sterne, keine KI-Polizei (Dispatch, zufällige Streifen): Polizei sind die Spieler.
 * - Unbegrenzte Ausdauer. Luft unter Wasser (15.12.2026): Einstellung world.underwaterSeconds über GlobalState.
 * - NPCVEH (Betreibermeldung 15.12.2026: Panzer in der Army-Basis, fahrende Motorräder am Strand, Boote auf dem Wasser):
 *   Fahrzeug-Szenarien (fahrende/startende NPC-Fahrzeuge, Boote, Militär) aus, Militär- und Bootsmodelle von der
 *   Zufallsbevölkerung ausgenommen und die Fahrzeug-Generatoren in Fort Zancudo abgeschaltet. Geparkte Zivilfahrzeuge
 *   (Szenarien WORLD_VEHICLE_PARK_*, EMPTY und Generatoren außerhalb der Basis) bleiben für den Fahrzeugdiebstahl.
 *   SetVehicleModelIsSuppressed wirkt nur auf die Zufallsbevölkerung – Spieler-/Serverfahrzeuge sind nicht betroffen.
 * - NPCGUARD (19.12.2026): keine NPC-Fahrzeuge in NO_NPC_VEHICLE_ZONES (Fort Zancudo, Casino samt Parkplatz); geparkte
 *   NPC-Fahrzeuge sind über world.parkedNpcVehicles überall abschaltbar. Serverseitige Absicherung: server/world/npc-guard.ts.
 * - PvP (Betreibermeldung 15.12.2026: Spieler konnten sich weder anvisieren noch schlagen): FiveM behandelt alle
 *   Spieler als „befreundet“ – anders als RageMP, wo PvP Standard war. Friendly Fire an und der eigene Ped darf
 *   Befreundete angreifen; SetCanAttackFriendly gilt je Ped und wird nach jedem Modellwechsel/Respawn erneut gesetzt.
 * Ein Intervall pro Sekunde statt Tick (ARCHITECTURE Abschnitt 10).
 */
const DISPATCH_SERVICES = 15;
/** Phase 3: weichere Übergänge (vorher 8.0 = fast hart); zentral für Server-Animationen und Welt-Peds */
export const ANIM_BLEND_IN = 4.0;
export const ANIM_BLEND_OUT = -4.0;

function applyOnce(): void {
  SetMaxWantedLevel(0);
  for (let i = 1; i <= DISPATCH_SERVICES; i++) EnableDispatchService(i, false);
  SetCreateRandomCops(false);
  SetCreateRandomCopsNotOnScenarios(false);
  SetCreateRandomCopsOnScenarios(false);
  DistantCopCarSirens(false);
  NetworkSetFriendlyFireOption(true);
}

let pvpPed = 0;
/** PvP für den aktuellen Ped freischalten (nur bei neuem Ped-Handle) */
function ensurePvp(): void {
  const ped = PlayerPedId();
  if (!ped || ped === pvpPed) return;
  pvpPed = ped;
  SetCanAttackFriendly(ped, true, false);
}

/** NONPC: Dichte je Frame (0 = keine Zufallsbevölkerung); geparkte Fahrzeuge bleiben auf GTA-Standard (1) */
export const NPC_DENSITY = { peds: 0, scenarioPeds: 0, traffic: 0, parked: 1 } as const;
/** world.parkedNpcVehicles aus: auch keine geparkten NPC-Fahrzeuge (Stand der letzten Prüfung) */
let parkedOff = false;
function applyPopulation(): void {
  SetPedDensityMultiplierThisFrame(NPC_DENSITY.peds);
  SetScenarioPedDensityMultiplierThisFrame(NPC_DENSITY.scenarioPeds, NPC_DENSITY.scenarioPeds);
  SetVehicleDensityMultiplierThisFrame(NPC_DENSITY.traffic);
  SetRandomVehicleDensityMultiplierThisFrame(NPC_DENSITY.traffic);
  SetParkedVehicleDensityMultiplierThisFrame(parkedOff ? 0 : NPC_DENSITY.parked);
}

/** Fahrzeug-Szenarien mit fahrenden/startenden NPCs, Booten oder Militär (geparkte Szenarien bleiben) */
export const VEHICLE_SCENARIOS_OFF = [
  'WORLD_VEHICLE_ATTRACTOR', 'WORLD_VEHICLE_AMBULANCE', 'WORLD_VEHICLE_BICYCLE_BMX', 'WORLD_VEHICLE_BICYCLE_BMX_BALLAS',
  'WORLD_VEHICLE_BICYCLE_BMX_FAMILY', 'WORLD_VEHICLE_BICYCLE_BMX_HARMONY', 'WORLD_VEHICLE_BICYCLE_BMX_VAGOS', 'WORLD_VEHICLE_BICYCLE_MOUNTAIN',
  'WORLD_VEHICLE_BICYCLE_ROAD', 'WORLD_VEHICLE_BIKE_OFF_ROAD_RACE', 'WORLD_VEHICLE_BIKER', 'WORLD_VEHICLE_BOAT_IDLE',
  'WORLD_VEHICLE_BOAT_IDLE_ALAMO', 'WORLD_VEHICLE_BOAT_IDLE_MARQUIS', 'WORLD_VEHICLE_BROKEN_DOWN', 'WORLD_VEHICLE_BUSINESSMEN',
  'WORLD_VEHICLE_HELI_LIFEGUARD', 'WORLD_VEHICLE_CLUCKIN_BELL_TRAILER', 'WORLD_VEHICLE_CONSTRUCTION_SOLO', 'WORLD_VEHICLE_CONSTRUCTION_PASSENGERS',
  'WORLD_VEHICLE_DRIVE_PASSENGERS', 'WORLD_VEHICLE_DRIVE_PASSENGERS_LIMITED', 'WORLD_VEHICLE_DRIVE_SOLO', 'WORLD_VEHICLE_FIRE_TRUCK',
  'WORLD_VEHICLE_MARIACHI', 'WORLD_VEHICLE_MECHANIC', 'WORLD_VEHICLE_MILITARY_PLANES_BIG', 'WORLD_VEHICLE_MILITARY_PLANES_SMALL',
  'WORLD_VEHICLE_PASSENGER_EXIT', 'WORLD_VEHICLE_POLICE_BIKE', 'WORLD_VEHICLE_POLICE_CAR', 'WORLD_VEHICLE_POLICE',
  'WORLD_VEHICLE_POLICE_NEXT_TO_CAR', 'WORLD_VEHICLE_QUARRY', 'WORLD_VEHICLE_SALTON', 'WORLD_VEHICLE_SALTON_DIRT_BIKE',
  'WORLD_VEHICLE_SECURITY_CAR', 'WORLD_VEHICLE_STREETRACE', 'WORLD_VEHICLE_TOURBUS', 'WORLD_VEHICLE_TOURIST', 'WORLD_VEHICLE_TANDL',
  'WORLD_VEHICLE_TRACTOR', 'WORLD_VEHICLE_TRACTOR_BEACH', 'WORLD_VEHICLE_TRUCK_LOGS', 'WORLD_VEHICLE_TRUCKS_TRAILERS',
  'WORLD_VEHICLE_DISTANT_EMPTY_GROUND',
] as const;
/** Szenario-Gruppen mit Militär (Fort Zancudo) */
const SCENARIO_GROUPS_OFF = ['fort_zancudo_guards', 'Military_Planes', 'ARMY_HELI', 'ARMY_GUARD', 'MP_POLICE', 'SANDY_PLANES', 'ALAMO_PLANES', 'LSA_Planes', 'GRAPESEED_PLANES'];
/** Militär- und Bootsmodelle: nie als Zufalls-/Generatorfahrzeug */
export const SUPPRESSED_MODELS = [
  'rhino', 'barracks', 'barracks2', 'barracks3', 'crusader', 'apc', 'halftrack', 'insurgent', 'insurgent2', 'lazer', 'titan', 'buzzard',
  'buzzard2', 'annihilator', 'cargobob', 'cargobob2', 'cargobob3', 'savage', 'valkyrie', 'besra', 'hydra',
  'dinghy', 'dinghy2', 'dinghy3', 'jetmax', 'marquis', 'seashark', 'seashark2', 'seashark3', 'speeder', 'speeder2', 'squalo',
  'suntrap', 'toro', 'toro2', 'tropic', 'tropic2', 'tug', 'predator', 'submersible', 'submersible2',
  'sanchez', 'sanchez2', 'bf400', 'enduro', 'manchez', 'blazer', 'blazer2',
] as const;
/** Geparkte Fahrzeuge – nur aus, wenn world.parkedNpcVehicles aus ist */
export const PARK_SCENARIOS = ['WORLD_VEHICLE_EMPTY', 'WORLD_VEHICLE_PARK_PARALLEL', 'WORLD_VEHICLE_PARK_PERPENDICULAR_NOSE_IN'] as const;
const WHOLE_MAP = [-10_000, -10_000, -500, 10_000, 10_000, 2000] as const;

function clearGenerators([x1, y1, z1, x2, y2, z2]: readonly [number, number, number, number, number, number]): void {
  SetAllVehicleGeneratorsActiveInArea(x1, y1, z1, x2, y2, z2, false, false);
  RemoveVehiclesFromGeneratorsInArea(x1, y1, z1, x2, y2, z2, 0);
}

function applyParked(): void {
  const off = GlobalState[PARKED_NPC_STATE_KEY] === false;
  if (off !== parkedOff) {
    parkedOff = off;
    for (const sc of PARK_SCENARIOS) SetScenarioTypeEnabled(sc, !off);
    if (!off) SetAllVehicleGeneratorsActive();
  }
  if (off) clearGenerators(WHOLE_MAP);
  else for (const zone of NO_NPC_VEHICLE_ZONES) clearGenerators(zone);
}

function suppressVehicles(): void {
  for (const sc of VEHICLE_SCENARIOS_OFF) SetScenarioTypeEnabled(sc, false);
  for (const g of SCENARIO_GROUPS_OFF) if (DoesScenarioGroupExist(g)) SetScenarioGroupEnabled(g, false);
  for (const m of SUPPRESSED_MODELS) SetVehicleModelIsSuppressed(GetHashKey(m), true);
  applyParked();
  SetRandomBoats(false);
  SetGarbageTrucks(false);
}

let underwaterPed = 0;
let underwaterSec = 0;
/**
 * DIVE 17.12.2026: Wert erneut setzen, auch wenn Ped und Einstellung gleich sind. Die Tasten O/P setzten im Bestand
 * eigene Werte (2,3 s bzw. 40 s); der Merker oben hätte die Einstellung danach nie wieder angewendet.
 */
export function refreshUnderwater(): void {
  underwaterPed = 0;
  applyUnderwater();
}

function applyUnderwater(): void {
  const ped = PlayerPedId();
  const sec = Math.max(1, Math.min(UNDERWATER_MAX_SECONDS, Number(GlobalState[UNDERWATER_STATE_KEY]) || UNDERWATER_MAX_SECONDS));
  if (ped === underwaterPed && sec === underwaterSec) return;
  underwaterPed = ped;
  underwaterSec = sec;
  SetPedMaxTimeUnderwater(ped, sec);
}

export function initWorldRules(): void {
  applyOnce();
  // NONPC: keine Müllwagen, Zufallsboote und Zufallszüge
  SetGarbageTrucks(false);
  SetRandomBoats(false);
  SetRandomTrains(false);
  setTick(applyPopulation);
  // geparkte Szenario-Fahrzeuge (Parkbuchten) in den gesperrten Bereichen
  for (const [x1, y1, z1, x2, y2, z2] of NO_NPC_VEHICLE_ZONES) AddScenarioBlockingArea(x1, y1, z1, x2, y2, z2, false, true, true, true);
  suppressVehicles();
  applyUnderwater();
  // Generatoren/Szenarien setzt das Spiel bei Gebietswechseln teils zurück – alle 10 s erneut
  setInterval(suppressVehicles, 10_000);
  ensurePvp();
  setInterval(() => {
    const me = PlayerId();
    if (GetPlayerWantedLevel(me) > 0) {
      ClearPlayerWantedLevel(me);
      SetPlayerWantedLevelNow(me, false);
    }
    RestorePlayerStamina(me, 1.0);
    applyUnderwater();
    ensurePvp();
  }, 1000);
}
