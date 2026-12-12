import { onEvent } from '../core/events';

/**
 * Sperrzonen-Blips der Rundmeldung (IslandV-Client/module/player/index.js: client:createZoneBlip /
 * client:removeZoneBlip). Radius ×6, begrenzt auf 1–5000, Farbe 0, Alpha 100, nicht nur in der Nähe sichtbar.
 */
const RADIUS_MULTIPLIER = 6;
const zoneBlips = new Map<number, number>();
/** Heat-Hinweise in eigenem ID-Bereich (Rundmeldungs-Zonen haben kleine IDs) */
const HEAT_ID_BASE = 1_000_000;

function destroy(id: number): void {
  const blip = zoneBlips.get(id);
  if (blip !== undefined && DoesBlipExist(blip)) RemoveBlip(blip);
  zoneBlips.delete(id);
}

export function initZones(): void {
  onEvent('client:createZoneBlip', (zoneId: unknown, x: unknown, y: unknown, z: unknown, radius: unknown) => {
    const id = Number(zoneId);
    if (Number.isNaN(id) || id <= 0) return;
    if (zoneBlips.has(id)) destroy(id);
    const r = Number(radius);
    if (!Number.isFinite(r) || r <= 0) return;
    const blip = AddBlipForRadius(Number(x), Number(y), Number(z), Math.max(1, Math.min(5000, r * RADIUS_MULTIPLIER)));
    SetBlipColour(blip, 0);
    SetBlipAlpha(blip, 100);
    SetBlipAsShortRange(blip, false);
    zoneBlips.set(id, blip);
  });
  // Phase 3 Heat: Hinweis-Gebiet für SAPD/FIB im Dienst, verschwindet nach Ablauf
  onEvent('heat_hint', (id: unknown, x: unknown, y: unknown, z: unknown, radius: unknown, seconds: unknown) => {
    const key = HEAT_ID_BASE + Number(id);
    if (zoneBlips.has(key)) destroy(key);
    const blip = AddBlipForRadius(Number(x), Number(y), Number(z), Math.max(50, Math.min(1000, Number(radius))));
    SetBlipColour(blip, 1);
    SetBlipAlpha(blip, 90);
    SetBlipAsShortRange(blip, false);
    zoneBlips.set(key, blip);
    setTimeout(() => destroy(key), Math.max(10, Math.min(3600, Number(seconds))) * 1000);
  });
  onEvent('client:removeZoneBlip', (zoneId: unknown) => {
    const id = Number(zoneId);
    if (!Number.isNaN(id) && id > 0) destroy(id);
    else for (const k of [...zoneBlips.keys()]) destroy(k);
  });
}
