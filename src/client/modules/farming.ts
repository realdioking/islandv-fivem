import { callRemote, onEvent } from '../core/events';
import { localPlayer } from '../core/player-state';

/**
 * Phase 3 Punkt-zu-Punkt-Farming (Betreiberwunsch 12.12.2026), Gegenstück zu server/economy/farming.ts.
 * Der Server schickt nur diesem Spieler den aktuellen Sammelpunkt (`farming_point` x, y, z) bzw. nimmt ihn weg
 * (`farming_point_clear`). Der Client zeichnet nur: Bodenring + Pfeil und in Reichweite den E-Hinweis. Gesammelt wird
 * mit der normalen E-Taste; ob der Spieler am Punkt steht, prüft allein der Server.
 * Der Zeichen-Tick läuft nur, solange ein Punkt aktiv ist.
 * Betreiberwunsch 12.12.2026 (2): Beim ersten Betreten des Punktes meldet der Client einmal `farming_reachPoint` –
 * der Server startet dann selbst (gleiche Prüfung wie E). E bricht ab bzw. startet erneut.
 */
/** Reichweite für den E-Hinweis (Server: POINT_RANGE 2,5 m) */
const HINT_RANGE = 2.5;
const COLOR = { r: 90, g: 200, b: 120 };

let point: { x: number; y: number; z: number } | null = null;
/** Bodenhöhe am Punkt (das Feld kann um den DB-Punkt herum abfallen) */
let groundZ: number | null = null;
let tick = 0;
/** Kartenpunkt zum aktuellen Sammelpunkt (Betreiberwunsch 12.12.2026) */
let blip = 0;

function setBlip(x: number, y: number, z: number): void {
  if (blip) RemoveBlip(blip);
  blip = AddBlipForCoord(x, y, z);
  SetBlipSprite(blip, 1);
  SetBlipColour(blip, 2);
  SetBlipScale(blip, 0.6);
  SetBlipAsShortRange(blip, true);
  BeginTextCommandSetBlipName('STRING');
  AddTextComponentSubstringPlayerName('Sammelpunkt');
  EndTextCommandSetBlipName(blip);
}
/** Erstkontakt mit dem aktuellen Punkt schon gemeldet */
let reached = false;

function findGround(): void {
  if (!point) return;
  const [ok, gz] = GetGroundZFor_3dCoord(point.x, point.y, point.z + 15, false);
  groundZ = ok ? gz : null;
}

function frame(): void {
  if (!point) return;
  if (groundZ === null) findGround(); // Kollision erst nach dem Einladen verfügbar
  const z = groundZ ?? point.z - 0.95;
  // Betreiberwunsch 12.12.2026: nur noch am Boden (flache Scheibe + Ring), kein schwebender Pfeil mehr
  DrawMarker(1, point.x, point.y, z - 0.02, 0, 0, 0, 0, 0, 0, 1.5, 1.5, 0.12, COLOR.r, COLOR.g, COLOR.b, 70, false, false, 2, false, null as unknown as string, null as unknown as string, false);
  DrawMarker(25, point.x, point.y, z + 0.04, 0, 0, 0, 0, 0, 0, 1.6, 1.6, 1.6, COLOR.r, COLOR.g, COLOR.b, 170, false, false, 2, false, null as unknown as string, null as unknown as string, false);
  const [px, py] = GetEntityCoords(PlayerPedId(), true) as number[];
  if (Math.hypot(px! - point.x, py! - point.y) <= HINT_RANGE && !IsPedInAnyVehicle(PlayerPedId(), false)) {
    if (!reached) {
      reached = true;
      callRemote('farming_reachPoint');
    }
    BeginTextCommandDisplayHelp('STRING');
    AddTextComponentSubstringPlayerName(localPlayer.working ? 'Drücke ~INPUT_CONTEXT~ zum Abbrechen' : 'Drücke ~INPUT_CONTEXT~ zum Sammeln');
    EndTextCommandDisplayHelp(0, false, false, -1);
  }
}

function show(x: unknown, y: unknown, z: unknown): void {
  const p = { x: Number(x), y: Number(y), z: Number(z) };
  if (![p.x, p.y, p.z].every(Number.isFinite)) return;
  point = p;
  reached = false;
  groundZ = null;
  findGround();
  setBlip(p.x, p.y, p.z);
  if (!tick) tick = setTick(frame);
}

function clear(): void {
  point = null;
  groundZ = null;
  if (blip) RemoveBlip(blip);
  blip = 0;
  if (tick) clearTick(tick);
  tick = 0;
}

export function initFarming(): void {
  onEvent('farming_point', show);
  onEvent('farming_point_clear', clear);
}
