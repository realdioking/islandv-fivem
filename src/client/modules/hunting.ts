import { GUT_RANGE, HUNT_STATE_KEY, HUNTING_AREAS, type HuntingArea } from '../../shared/hunting';

/**
 * Jagd (13.12.2026), Gegenstück zu server/economy/hunting.ts.
 * Der Server erzeugt die Tiere eingefroren mit dem State-Bag `ivHunt` (Gebiets-ID). Nur der Besitzer-Client darf
 * Tasks setzen: Er sucht einmal den Boden, setzt das Tier darauf, gibt es frei und lässt es im Gebiet umherziehen.
 * Wechselt der Besitzer, übernimmt der neue Besitzer (er hat das Tier noch nicht beauftragt).
 * Am Kadaver zeigt der Client den E-Hinweis; ausgenommen wird mit der normalen E-Taste, geprüft wird nur am Server.
 * Kein Dauer-Tick: Abfrage alle 2 s und nur in der Nähe eines Jagdgebiets; der Hinweis-Tick läuft nur am Kadaver.
 */
const SCAN_MS = 2000;
/** Zusatzradius um die Gebiete, in dem der Client Tiere betreut (Tiere können am Rand stehen) */
const NEAR_EXTRA = 200;

/** Tiere, die dieser Client beauftragt hat (Handle) */
const tasked = new Set<number>();
let hintTick = 0;

const areaById = (id: number): HuntingArea | undefined => HUNTING_AREAS.find((a) => a.id === id);
const nearAnyArea = (x: number, y: number) => HUNTING_AREAS.some((a) => Math.hypot(x - a.x, y - a.y) <= a.radius + NEAR_EXTRA);

/** Boden unter dem Tier suchen und es daraufsetzen; false = Kollision noch nicht geladen (nächster Durchlauf) */
function placeOnGround(ped: number): boolean {
  const [x, y, z] = GetEntityCoords(ped, false) as number[];
  const [ok, gz] = GetGroundZFor_3dCoord(x!, y!, z! + 150, false);
  if (!ok) return false;
  SetEntityCoordsNoOffset(ped, x!, y!, gz + 0.1, false, false, false);
  FreezeEntityPosition(ped, false);
  return true;
}

function showHint(on: boolean): void {
  if (on && !hintTick) {
    hintTick = setTick(() => {
      BeginTextCommandDisplayHelp('STRING');
      AddTextComponentSubstringPlayerName('Drücke ~INPUT_CONTEXT~ zum Ausnehmen');
      EndTextCommandDisplayHelp(0, false, false, -1);
    });
  } else if (!on && hintTick) {
    clearTick(hintTick);
    hintTick = 0;
  }
}

function scan(): void {
  const me = PlayerPedId();
  const [px, py, pz] = GetEntityCoords(me, true) as number[];
  if (!nearAnyArea(px!, py!)) {
    tasked.clear();
    showHint(false);
    return;
  }
  const present = new Set<number>();
  let carcassInRange = false;
  for (const ped of GetGamePool('CPed') as number[]) {
    if (IsPedAPlayer(ped) || !NetworkGetEntityIsNetworked(ped)) continue;
    const areaId = Entity(ped).state[HUNT_STATE_KEY] as unknown;
    if (typeof areaId !== 'number') continue;
    present.add(ped);
    if (IsPedDeadOrDying(ped, true)) {
      const [x, y, z] = GetEntityCoords(ped, false) as number[];
      if (Math.hypot(x! - px!, y! - py!, z! - pz!) <= GUT_RANGE && !IsPedInAnyVehicle(me, false)) carcassInRange = true;
      continue;
    }
    if (!NetworkHasControlOfEntity(ped)) {
      tasked.delete(ped);
      continue;
    }
    const area = areaById(areaId);
    if (!area || tasked.has(ped)) continue;
    if (IsEntityPositionFrozen(ped) && !placeOnGround(ped)) continue;
    TaskWanderInArea(ped, area.x, area.y, area.z, area.radius, 2.0, 6.0);
    tasked.add(ped);
  }
  for (const ped of tasked) if (!present.has(ped)) tasked.delete(ped);
  showHint(carcassInRange);
}

export function initHunting(): void {
  setInterval(scan, SCAN_MS);
}
