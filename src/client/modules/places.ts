import { onEvent } from '../core/events';
import { removeIpl, requestIpl } from '../core/ipls';
import { loadModel } from '../core/util';
import { WORLD_IPL_FIXES, WORLD_IPL_SOURCE } from '../../shared/world-ipls';

/**
 * WRL-03 clientseitig: Türzustände über das Türsystem (Bestand module/doors: doorControl), Welt-Peds (module/ped:
 * eingefroren, unverwundbar) und die Arcade-IPL mit Einrichtung (module/player/index.js).
 */
interface DoorData {
  id: number;
  hashID: number;
  objectName: string;
  locked: boolean;
  x: number;
  y: number;
  z: number;
}
interface PedData {
  model: string;
  x: number;
  y: number;
  z: number;
  r: number;
}

const ARCADE_INTERIOR = 278273;
const ARCADE_SETS = [
  'entity_set_arcade_set_ceiling_beams', 'entity_set_big_screen', 'entity_set_floor_option_01', 'entity_set_constant_geometry',
  'entity_set_arcade_set_trophy_brawler', 'entity_set_arcade_set_trophy_cabs', 'entity_set_arcade_set_trophy_claw',
  'entity_set_arcade_set_trophy_gunner', 'entity_set_arcade_set_trophy_king', 'entity_set_arcade_set_trophy_love',
  'entity_set_arcade_set_trophy_monkey', 'entity_set_arcade_set_trophy_patriot', 'entity_set_arcade_set_trophy_racer',
  'entity_set_arcade_set_trophy_retro', 'entity_set_arcade_set_trophy_strife', 'entity_set_arcade_set_trophy_teller',
  'entity_set_arcade_set_streetx4', 'entity_set_mural_neon_option_02', 'entity_set_mural_option_06', 'entity_set_floor_option_06',
  'entity_set_screens',
];

const doorHash = (id: number) => GetHashKey(`iv_door_${id}`);

function applyDoor(d: DoorData): void {
  const h = doorHash(d.id);
  if (!IsDoorRegisteredWithSystem(h)) {
    const model = d.objectName.length > 0 ? GetHashKey(d.objectName) : Number(d.hashID) | 0;
    AddDoorToSystem(h, model, d.x, d.y, d.z, false, false, false);
  }
  if (d.locked) DoorSystemSetOpenRatio(h, 0, false, true);
  DoorSystemSetDoorState(h, d.locked ? 1 : 0, false, true);
}

const parse = <T>(json: unknown): T[] => {
  try {
    const v = typeof json === 'string' ? (JSON.parse(json) as unknown) : json;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

const peds: number[] = [];

/**
 * Feste NPCs (Läden, Jobs, Händler): eingefroren, unverwundbar, reagieren nicht auf Anrempeln oder Schläge.
 * Betreiberwunsch 12.12.2026 – ersetzt die Phase-3-Variante „wehrhaft, läuft zum Platz zurück“.
 * Auch für serverseitige Welt-Peds (State-Bag ivStatic, modules/world.ts).
 */
export function makeStatic(ped: number): void {
  FreezeEntityPosition(ped, true);
  SetEntityInvincible(ped, true);
  SetBlockingOfNonTemporaryEvents(ped, true);
  SetPedCanRagdoll(ped, false);
  SetPedCanRagdollFromPlayerImpact(ped, false);
  SetPedFleeAttributes(ped, 0, false);
  SetPedDiesWhenInjured(ped, false);
  SetPedCanPlayAmbientAnims(ped, true);
}

async function spawnPeds(list: PedData[]): Promise<void> {
  for (const ped of peds.splice(0)) if (DoesEntityExist(ped)) DeleteEntity(ped);
  for (const p of list) {
    const model = GetHashKey(p.model);
    if (!IsModelInCdimage(model) || !(await loadModel(model))) continue;
    // Bestand: Spielerposition (Körpermitte); CreatePed setzt die Füße → 1 m tiefer
    const ped = CreatePed(4, model, p.x, p.y, p.z - 1.0, p.r, false, false);
    makeStatic(ped);
    SetModelAsNoLongerNeeded(model);
    peds.push(ped);
  }
}

export function initPlaces(): void {
  onEvent('door_setdata', (json: string) => parse<DoorData>(json).forEach(applyDoor));
  onEvent('door_changedata', (json: string) => parse<DoorData>(json).forEach(applyDoor));
  onEvent('ped_set', (json: string) => void spawnPeds(parse<PedData>(json)));

  // BUG-145: Load/MissingTextures.cs war im Bestand nie gestartet – auf Empfehlung aktiviert (Kartenlücken schließen)
  for (const ipl of ['canyonrvrdeep', 'bh1_47_joshhse_unburnt_lod', 'bh1_47_joshhse_unburnt']) requestIpl(ipl, 'places');
  // DeleteWorldProp(hash, pos, 3) → clientseitig ausblenden; Hash als vorzeichenbehaftete 32-Bit-Zahl
  CreateModelHide(981.793, -117.7915, 79.14375, 3, 2666341602 | 0, true);
  CreateModelHide(-875.4845, 18.12612, 44.4434, 3, 3450140131 | 0, true);
  requestIpl('ch_DLC_Arcade', 'places');
  for (const set of ARCADE_SETS) ActivateInteriorEntitySet(ARCADE_INTERIOR, set);
  RefreshInterior(ARCADE_INTERIOR);
  applyWorldIplFixes();
}

/**
 * 13.12.2026 (Betreibermeldung „Erdgeschoss des FIB HQ hat auch kein interior“): Interiors, die unter RageMP von der
 * Umgebung geladen waren und unter FiveM fehlen (Beleg in shared/world-ipls.ts). Über core/ipls → in /mapdiag sichtbar.
 */
export function applyWorldIplFixes(): void {
  for (const fix of WORLD_IPL_FIXES) {
    for (const ipl of fix.remove) removeIpl(ipl, WORLD_IPL_SOURCE);
    for (const ipl of fix.request) requestIpl(ipl, WORLD_IPL_SOURCE);
  }
}
