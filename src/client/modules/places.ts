import { onEvent } from '../core/events';
import { loadModel } from '../core/util';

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

/** Welt-Ped mit seinem festen Platz */
interface PlacedPed {
  ped: number;
  home: PedData;
}
const peds: PlacedPed[] = [];
/** Ab dieser Entfernung (m) läuft ein Ped nach einem Kampf zu seinem Platz zurück */
export const PED_HOME_RANGE = 1.5;

/** Phase 3: eigene NPCs sind nicht mehr eingefroren und wehren sich (bleiben unverwundbar, damit Läden/Jobs funktionieren) */
function makeDefensive(ped: number): void {
  SetEntityInvincible(ped, true);
  SetPedCanRagdoll(ped, true);
  SetPedFleeAttributes(ped, 0, false);
  SetPedCombatAttributes(ped, 46, true); // BF_AlwaysFight
  SetPedCombatAttributes(ped, 5, true); // BF_CanFightArmedPedsWhenNotArmed
  SetPedCombatAbility(ped, 1);
  SetPedCombatMovement(ped, 1);
  SetPedKeepTask(ped, true);
}

/** Nach dem Kampf zurück an den Platz, dort wieder in die Blickrichtung */
function returnHome(): void {
  for (const { ped, home } of peds) {
    if (!DoesEntityExist(ped) || IsPedInCombat(ped, 0) || IsPedRagdoll(ped)) continue;
    const [x, y, z] = GetEntityCoords(ped, false) as number[];
    const dist = Math.hypot(x! - home.x, y! - home.y, z! - (home.z - 1.0));
    if (dist > PED_HOME_RANGE) {
      if (GetScriptTaskStatus(ped, 0x7d8f4411) === 7) TaskGoStraightToCoord(ped, home.x, home.y, home.z - 1.0, 1.0, -1, home.r, 0.5); // 7 = keine Aufgabe
    } else if (Math.abs(((GetEntityHeading(ped) - home.r + 540) % 360) - 180) > 20 && GetScriptTaskStatus(ped, 0x7d8f4411) === 7) {
      SetEntityHeading(ped, home.r);
    }
  }
}

async function spawnPeds(list: PedData[]): Promise<void> {
  for (const { ped } of peds.splice(0)) if (DoesEntityExist(ped)) DeleteEntity(ped);
  for (const p of list) {
    const model = GetHashKey(p.model);
    if (!IsModelInCdimage(model) || !(await loadModel(model))) continue;
    // Bestand: Spielerposition (Körpermitte); CreatePed setzt die Füße → 1 m tiefer
    const ped = CreatePed(4, model, p.x, p.y, p.z - 1.0, p.r, false, false);
    makeDefensive(ped);
    SetModelAsNoLongerNeeded(model);
    peds.push({ ped, home: p });
  }
}

export function initPlaces(): void {
  onEvent('door_setdata', (json: string) => parse<DoorData>(json).forEach(applyDoor));
  onEvent('door_changedata', (json: string) => parse<DoorData>(json).forEach(applyDoor));
  onEvent('ped_set', (json: string) => void spawnPeds(parse<PedData>(json)));
  setInterval(returnHome, 2000);

  // BUG-145: Load/MissingTextures.cs war im Bestand nie gestartet – auf Empfehlung aktiviert (Kartenlücken schließen)
  for (const ipl of ['canyonrvrdeep', 'bh1_47_joshhse_unburnt_lod', 'bh1_47_joshhse_unburnt']) RequestIpl(ipl);
  // DeleteWorldProp(hash, pos, 3) → clientseitig ausblenden; Hash als vorzeichenbehaftete 32-Bit-Zahl
  CreateModelHide(981.793, -117.7915, 79.14375, 3, 2666341602 | 0, true);
  CreateModelHide(-875.4845, 18.12612, 44.4434, 3, 3450140131 | 0, true);
  RequestIpl('ch_DLC_Arcade');
  for (const set of ARCADE_SETS) ActivateInteriorEntitySet(ARCADE_INTERIOR, set);
  RefreshInterior(ARCADE_INTERIOR);
}
