import { createLogger } from '../core/logger';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { every } from '../core/timers';
import { PARKED_NPC_STATE_KEY, inNoNpcVehicleZone } from '../../shared/world-state';
import { isNpcVehicle, theftOf } from '../vehicles/theft';

/**
 * NPCGUARD 19.12.2026 (Betreiberwunsch „auf Nummer sicher“): Absicherung auf dem Server. Bisher unterdrückte nur jeder
 * Client die Zufallsbevölkerung (client/modules/world-rules.ts). Der Server lehnt sie jetzt zusätzlich beim Entstehen ab
 * (entityCreating) und räumt alle 30 s Reste weg:
 * - Zufalls-Peds (Populationstyp 1–5): immer. Feste NPCs und Jagdtiere sind Skript-Peds (Typ 6/7) und bleiben.
 * - Zufallsfahrzeuge: in den Bereichen aus NO_NPC_VEHICLE_ZONES immer, sonst nur, wenn world.parkedNpcVehicles aus ist.
 *   Laufende Diebstähle (theftOf) und besetzte Fahrzeuge bleiben unberührt.
 */
const log = createLogger('npc-guard');
const ENTITY_PED = 1;
const ENTITY_VEHICLE = 2;

export const S_NPC_GUARD = defineSetting({
  key: 'world.npcGuard', label: 'NPC-Wächter: Zufalls-NPCs auf dem Server ablehnen', category: 'Welt', type: 'bool', default: true,
});
export const S_PARKED = defineSetting({
  key: 'world.parkedNpcVehicles', label: 'Geparkte NPC-Fahrzeuge erlauben', category: 'Welt', type: 'bool', default: true,
  hint: 'Aus = nirgends mehr; für den Fahrzeugdiebstahl bleiben dann die herrenlosen Fahrzeuge am Straßenrand',
});

const isRandomPop = (ent: number): boolean => {
  const pop = GetEntityPopulationType(ent);
  return pop >= 1 && pop <= 5;
};
const vehicleUnwanted = (ent: number): boolean => {
  if (!S_PARKED.get()) return true;
  const [x, y, z] = GetEntityCoords(ent) as number[];
  return inNoNpcVehicleZone(x!, y!, z!);
};

/** Soll diese gerade entstehende Entity abgelehnt werden? */
export function rejectEntity(ent: number): boolean {
  if (!S_NPC_GUARD.get() || !DoesEntityExist(ent) || !isRandomPop(ent)) return false;
  const type = GetEntityType(ent);
  if (type === ENTITY_PED) return !IsPedAPlayer(ent);
  return type === ENTITY_VEHICLE && vehicleUnwanted(ent);
}

/** Reste entfernen (schon vorhandene Entities, z. B. nach dem Umschalten der Einstellung) */
export function sweepNpcs(): { peds: number; vehicles: number } {
  const n = { peds: 0, vehicles: 0 };
  if (!S_NPC_GUARD.get()) return n;
  for (const ped of (GetAllPeds() as number[]).slice()) {
    if (!DoesEntityExist(ped) || IsPedAPlayer(ped) || !isRandomPop(ped)) continue;
    DeleteEntity(ped);
    n.peds++;
  }
  for (const veh of (GetAllVehicles() as number[]).slice()) {
    if (!DoesEntityExist(veh) || !isRandomPop(veh) || !isNpcVehicle(veh) || theftOf(veh)) continue;
    if (GetPedInVehicleSeat(veh, -1) || !vehicleUnwanted(veh)) continue;
    DeleteEntity(veh);
    n.vehicles++;
  }
  if (n.peds || n.vehicles) log.info(`Entfernt: ${n.peds} Zufalls-NPCs, ${n.vehicles} NPC-Fahrzeuge`);
  return n;
}

function publish(): void {
  if (typeof GlobalState === 'undefined') return; // Tests ohne FiveM-Laufzeit
  GlobalState.set(PARKED_NPC_STATE_KEY, S_PARKED.get(), true);
}

export function registerNpcGuard(): void {
  publish();
  onSettingChange(S_PARKED.spec.key, publish);
  on('entityCreating', (ent: number) => {
    if (rejectEntity(ent)) CancelEvent();
  });
  every('npc-guard', 30_000, () => void sweepNpcs());
}
