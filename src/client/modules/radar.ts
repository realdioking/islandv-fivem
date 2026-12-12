import { onEvent } from '../core/events';
import { blipSpriteForVehicleType } from './leitstelle';

/**
 * Phase 3 – Coast Guard / Air Force Radar (Server: fraction/air-sea-radar.ts).
 * radar_contacts: JSON [[Fahrzeug-ID, Modell, x, y, z, vehicleType], …] – ersetzt den kompletten Stand (alle 30 s);
 * radar_clear: alle Radar-Blips weg (Sicht verloren).
 * radar_mark: JSON [Markierungs-ID, Fahrzeug-ID, Modell, x, y, z, vehicleType] – Abfang-Markierung der Fraktion
 * (rot, blinkend, unabhängig von der eigenen Radarsicht); radar_unmark(Markierungs-ID) entfernt sie.
 */
const blips = new Map<number, number>();
const TYPE_LABEL: Record<number, string> = { 2: 'Boot', 3: 'Heli', 4: 'Flugzeug' };
const COLOR = 38;

function setName(blip: number, name: string): void {
  BeginTextCommandSetBlipName('STRING');
  AddTextComponentSubstringPlayerName(name);
  EndTextCommandSetBlipName(blip);
}
function clear(): void {
  for (const b of blips.values()) if (DoesBlipExist(b)) RemoveBlip(b);
  blips.clear();
}

const marks = new Map<number, number>();

export function initRadar(): void {
  onEvent('radar_mark', (json: unknown) => {
    let m: unknown;
    try {
      m = JSON.parse(String(json));
    } catch {
      return;
    }
    if (!Array.isArray(m) || m.length < 7) return;
    const [id, vehId, model, x, y, z, type] = [Number(m[0]), Number(m[1]), String(m[2]).slice(0, 40), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])];
    if (!Number.isFinite(id) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    let b = marks.get(id);
    if (b && DoesBlipExist(b)) SetBlipCoords(b, x, y, z);
    else {
      b = AddBlipForCoord(x, y, z);
      SetBlipSprite(b, blipSpriteForVehicleType(type));
      SetBlipColour(b, 1);
      SetBlipScale(b, 1.0);
      SetBlipFlashes(b, true);
      SetBlipAsShortRange(b, false);
      marks.set(id, b);
    }
    setName(b, `Abfangen: ${model} (ID ${vehId})`);
  });
  onEvent('radar_unmark', (id: unknown) => {
    const b = marks.get(Number(id));
    if (b !== undefined && DoesBlipExist(b)) RemoveBlip(b);
    marks.delete(Number(id));
  });
  onEvent('radar_contacts', (json: unknown) => {
    let list: unknown;
    try {
      list = JSON.parse(String(json));
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;
    const seen = new Set<number>();
    for (const item of list) {
      if (!Array.isArray(item) || item.length < 6) continue;
      const [id, model, x, y, z, type] = [Number(item[0]), String(item[1]).slice(0, 40), Number(item[2]), Number(item[3]), Number(item[4]), Number(item[5])];
      if (!Number.isFinite(id) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      seen.add(id);
      let b = blips.get(id);
      if (b && DoesBlipExist(b)) SetBlipCoords(b, x, y, z);
      else {
        b = AddBlipForCoord(x, y, z);
        SetBlipSprite(b, blipSpriteForVehicleType(type));
        SetBlipColour(b, COLOR);
        SetBlipScale(b, 0.8);
        SetBlipAsShortRange(b, false);
        blips.set(id, b);
      }
      setName(b, `${TYPE_LABEL[type] ?? 'Fahrzeug'}: ${model} (ID ${id})`);
    }
    for (const [id, b] of [...blips]) {
      if (seen.has(id)) continue;
      if (DoesBlipExist(b)) RemoveBlip(b);
      blips.delete(id);
    }
  });
  onEvent('radar_clear', clear);
}
