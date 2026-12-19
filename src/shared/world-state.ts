/** 15.12.2026: GlobalState-Schlüssel für Welt-Einstellungen, die der Client braucht (Server: world/underwater.ts) */
export const UNDERWATER_STATE_KEY = 'ivUnderwaterSec';
/** GTA begrenzt SetPedMaxTimeUnderwater auf 50 Sekunden */
export const UNDERWATER_MAX_SECONDS = 50;

/** NPCGUARD 19.12.2026: geparkte NPC-Fahrzeuge erlaubt? (Server: world/npc-guard.ts, Client: modules/world-rules.ts) */
export const PARKED_NPC_STATE_KEY = 'ivParkedNpc';
/** Bereiche ohne NPC-Fahrzeuge: x1, y1, z1, x2, y2, z2 (jeweils klein → groß) */
export const NO_NPC_VEHICLE_ZONES: readonly (readonly [number, number, number, number, number, number])[] = [
  [-3300, 2700, 0, -1400, 3700, 300], // Fort Zancudo (Panzer, Barracks, Jets)
  [780, -140, 40, 1030, 150, 140], // Diamond Casino mit Parkplatz und Vorfahrt
];
export const inNoNpcVehicleZone = (x: number, y: number, z: number): boolean =>
  NO_NPC_VEHICLE_ZONES.some(([x1, y1, z1, x2, y2, z2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2 && z >= z1 && z <= z2);
