import { onEvent } from '../core/events';

/**
 * Sperrzonen-Blips der Rundmeldung (IslandV-Client/module/player/index.js: client:createZoneBlip /
 * client:removeZoneBlip). Alpha 100, nicht nur in der Nähe sichtbar.
 * Radius: AddBlipForRadius rechnet in Metern – der Blip zeigt genau den eingegebenen Radius (Bestand RAGE ×6 für
 * mp.blips-Radius; in FiveM war der Kreis dadurch sechsmal zu groß, Betreiberprüfung 12.12.2026).
 * Farbe: Bestand weiß (0); Betreiberwunsch 12.12.2026 – klassisches Polizei-Blinken Rot/Blau.
 * Betreiberwunsch 13.12.2026: beide Töne minimal dunkler. Statt Rot 1 / Hellblau 3 jetzt Blipfarbe 59 (Rot, etwas
 * dunkler als 1; 76 wäre schon Dunkelrot/Weinrot) und 63 („Jelly Bean Blue“, etwas dunkler als 3; 38 wäre das deutlich
 * kräftigere Polizeiblau). Radius-Blips kennen keine RGB-Farbe (SetBlipSecondaryColour gilt nur für Sprites mit
 * Zweitfarbe), daher nur Paletten-IDs. Heat-Hinweise bleiben unverändert ruhig rot (1).
 */
/** GTA-Blipfarben dunkleres Rot und dunkleres Blau, Wechsel alle ZONE_FLASH_MS */
export const ZONE_FLASH_COLORS = [59, 63] as const;

/**
 * Kartenmarker (Wegpunkt) des Spielers für Sperrzonen am Marker (13.12.2026): [x, y] oder null ohne Marker.
 * Der Server prüft die Werte erneut (rundmeldung.parseZoneMarker).
 */
export function readWaypoint(): [number, number] | null {
  if (!IsWaypointActive()) return null;
  const [x, y] = GetBlipInfoIdCoord(GetFirstBlipInfoId(8));
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}
export const ZONE_FLASH_MS = 500;
let flashTimer: ReturnType<typeof setInterval> | null = null;
let flashPhase = 0;
/** nur Rundmeldungs-Sperrzonen blinken (Heat-Hinweise bleiben ruhig rot) */
const isZone = (id: number) => id < HEAT_ID_BASE;
function flash(): void {
  flashPhase = (flashPhase + 1) % ZONE_FLASH_COLORS.length;
  for (const [id, blip] of zoneBlips) if (isZone(id) && DoesBlipExist(blip)) SetBlipColour(blip, ZONE_FLASH_COLORS[flashPhase]!);
}
function updateFlash(): void {
  const any = [...zoneBlips.keys()].some(isZone);
  if (any && !flashTimer) flashTimer = setInterval(flash, ZONE_FLASH_MS);
  else if (!any && flashTimer) {
    clearInterval(flashTimer);
    flashTimer = null;
  }
}
const zoneBlips = new Map<number, number>();
/** Blip-Radius in Metern = Zonenradius (begrenzt gegen Unsinn) */
export const zoneBlipRadius = (r: number): number => Math.max(1, Math.min(5000, r));
/** Heat-Hinweise in eigenem ID-Bereich (Rundmeldungs-Zonen haben kleine IDs) */
const HEAT_ID_BASE = 1_000_000;
/** Audit 12.12.2026: Ablauf-Timer der heat_hint-Gebiete je Key */
const heatTimers = new Map<number, ReturnType<typeof setTimeout>>();

function destroy(id: number): void {
  const blip = zoneBlips.get(id);
  if (blip !== undefined && DoesBlipExist(blip)) RemoveBlip(blip);
  zoneBlips.delete(id);
  updateFlash();
}

export function initZones(): void {
  onEvent('client:createZoneBlip', (zoneId: unknown, x: unknown, y: unknown, z: unknown, radius: unknown) => {
    const id = Number(zoneId);
    if (Number.isNaN(id) || id <= 0) return;
    if (zoneBlips.has(id)) destroy(id);
    const r = Number(radius);
    if (!Number.isFinite(r) || r <= 0) return;
    const blip = AddBlipForRadius(Number(x), Number(y), Number(z), zoneBlipRadius(r));
    SetBlipColour(blip, ZONE_FLASH_COLORS[flashPhase]!);
    SetBlipAlpha(blip, 100);
    SetBlipAsShortRange(blip, false);
    zoneBlips.set(id, blip);
    updateFlash();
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
    // Audit 12.12.2026: alten Ablauf-Timer je Key löschen, sonst entfernt er den neu gesetzten Hinweis zu früh
    const old = heatTimers.get(key);
    if (old) clearTimeout(old);
    heatTimers.set(key, setTimeout(() => {
      heatTimers.delete(key);
      destroy(key);
    }, Math.max(10, Math.min(3600, Number(seconds) || 0)) * 1000));
  });
  onEvent('client:removeZoneBlip', (zoneId: unknown) => {
    const id = Number(zoneId);
    if (!Number.isNaN(id) && id > 0) destroy(id);
    else for (const k of [...zoneBlips.keys()]) destroy(k);
  });
}
