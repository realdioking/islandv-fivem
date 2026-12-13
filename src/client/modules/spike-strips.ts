import { callRemote, onEvent } from '../core/events';
import { SPIKE_STRIP_MODEL, SPIKE_TYRE_MASK_MAX, WHEEL_BONES, segmentHitsRect, tyresOf } from '../../shared/spike-strip';

/**
 * Nagelband mit Reifenwirkung (13.12.2026, server/world/placed-objects.ts).
 *
 * Effizienz: Der Server schickt die Liste der ausgelegten Nagelbänder nur bei Änderung (spikes_set). Ist sie leer, läuft
 * hier gar nichts. Sonst prüft eine grobe Schleife (1 s) nur, ob der Spieler Fahrer eines Fahrzeugs ist und ein
 * Nagelband näher als NEAR_RANGE liegt; nur dann läuft die feine Prüfung (FAST_MS). Sie rechnet die Radpositionen in
 * das Koordinatensystem des Nagelband-Objekts um und prüft die Strecke seit der letzten Prüfung gegen dessen Umriss
 * (auch bei hoher Geschwindigkeit sicher). Treffer meldet sie dem Server (spikes_hit), der prüft und den Reifen-
 * schaden an alle in der Nähe verteilt (spikes_burst). Kein permanenter Tick.
 */
const COARSE_MS = 1000;
const FAST_MS = 100;
/** Ab dieser Entfernung (2D) zum nächsten Nagelband läuft die feine Prüfung */
const NEAR_RANGE = 80;
/** Nagelbänder, die in der feinen Prüfung betrachtet werden */
const CHECK_RANGE = 25;
/** Umriss etwas größer als das Modell (Reifenbreite) */
const MARGIN = 0.15;
/** Höhe des Radmittelpunkts über/unter dem Band, die noch als Überfahren gilt (m) */
const Z_RANGE = 1.5;
/** denselben Reifen auf demselben Band frühestens nach dieser Zeit erneut melden (ms) */
const REPORT_COOLDOWN = 1500;

interface Strip {
  id: number;
  x: number;
  y: number;
  z: number;
}
let strips: Strip[] = [];
let coarse: ReturnType<typeof setInterval> | null = null;
let fast: ReturnType<typeof setInterval> | null = null;
let lastVehicle = 0;
/** letzte lokale Radposition je Band und Reifen */
const prev = new Map<string, number[]>();
/** zuletzt gemeldet je Band und Reifen (GetGameTimer) */
const reported = new Map<string, number>();

function parseStrips(raw: unknown): Strip[] {
  let data: unknown;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: Strip[] = [];
  for (const e of data) {
    if (!Array.isArray(e) || e.length < 4) continue;
    const [id, x, y, z] = e.map(Number) as [number, number, number, number];
    if ([id, x, y, z].every(Number.isFinite)) out.push({ id, x, y, z });
  }
  return out;
}

function stopFast(): void {
  if (fast) clearInterval(fast);
  fast = null;
  prev.clear();
}

/** Fahrzeug, in dem der Spieler am Steuer sitzt (sonst 0) */
function drivenVehicle(): number {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  return veh && GetPedInVehicleSeat(veh, -1) === ped ? veh : 0;
}

function coarseCheck(): void {
  const veh = drivenVehicle();
  let near = false;
  if (veh) {
    const [x = 0, y = 0] = GetEntityCoords(veh, false);
    near = strips.some((s) => Math.hypot(s.x - x, s.y - y) < NEAR_RANGE);
  }
  if (near && !fast) fast = setInterval(fastCheck, FAST_MS);
  else if (!near && fast) stopFast();
}

function fastCheck(): void {
  const veh = drivenVehicle();
  if (!veh) return stopFast();
  if (veh !== lastVehicle) {
    prev.clear();
    lastVehicle = veh;
  }
  const [vx = 0, vy = 0] = GetEntityCoords(veh, false);
  const now = GetGameTimer();
  for (const s of strips) {
    if (Math.hypot(s.x - vx, s.y - vy) > CHECK_RANGE) continue;
    const obj = GetClosestObjectOfType(s.x, s.y, s.z, 3.0, SPIKE_STRIP_MODEL, false, false, false);
    if (!obj) continue;
    const [min = [0, 0, 0], max = [0, 0, 0]] = GetModelDimensions(SPIKE_STRIP_MODEL);
    let mask = 0;
    for (const [bone, tyre] of WHEEL_BONES) {
      const idx = GetEntityBoneIndexByName(veh, bone);
      if (idx === -1) continue;
      const [wx = 0, wy = 0, wz = 0] = GetWorldPositionOfEntityBone(veh, idx);
      const [lx = 0, ly = 0, lz = 0] = GetOffsetFromEntityGivenWorldCoords(obj, wx, wy, wz);
      const key = `${s.id}:${tyre}`;
      const before = prev.get(key) ?? [lx, ly, lz];
      prev.set(key, [lx, ly, lz]);
      if (lz < min[2]! - Z_RANGE || lz > max[2]! + Z_RANGE) continue;
      const hit = segmentHitsRect({ x: before[0]!, y: before[1]! }, { x: lx, y: ly }, { x: min[0]!, y: min[1]! }, { x: max[0]!, y: max[1]! }, MARGIN);
      if (!hit || IsVehicleTyreBurst(veh, tyre, false) || now - (reported.get(key) ?? -Infinity) < REPORT_COOLDOWN) continue;
      reported.set(key, now);
      mask |= 1 << tyre;
    }
    if (mask) callRemote('spikes_hit', s.id, mask);
  }
}

export function initSpikeStrips(): void {
  onEvent('spikes_set', (raw: unknown) => {
    strips = parseStrips(raw);
    prev.clear();
    reported.clear();
    if (strips.length && !coarse) coarse = setInterval(coarseCheck, COARSE_MS);
    else if (!strips.length) {
      if (coarse) clearInterval(coarse);
      coarse = null;
      stopFast();
    }
  });
  // Vom Server bestätigter Treffer: Reifen platt (der Besitzer des Fahrzeugs synchronisiert, die anderen gleichen an)
  onEvent('spikes_burst', (netId: unknown, mask: unknown) => {
    const m = Number(mask);
    if (!Number.isInteger(m) || m < 1 || m > SPIKE_TYRE_MASK_MAX) return;
    const id = Number(netId);
    if (!NetworkDoesNetworkIdExist(id)) return;
    const veh = NetToVeh(id);
    if (!veh || !DoesEntityExist(veh)) return;
    for (const tyre of tyresOf(m)) if (!IsVehicleTyreBurst(veh, tyre, false)) SetVehicleTyreBurst(veh, tyre, true, 1000);
  });
}
