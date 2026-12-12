import { onEvent } from '../core/events';

/**
 * FRA-02d Gangwar (IslandV-Client/module/player/index.js player_blips/player_destroyblips) plus Kampfzone.
 * Bestand: player_blips erzeugte einen Blip (Sprite 119, Farbe 41, shortRange) in der Dimension `dim` – beim
 * Schutzgeld-Kampf also nur im Kampf sichtbar. FiveM-Blips kennen keine Dimension: ein Blip mit dim ≠ 0 bleibt
 * verborgen, bis der Server mit gangwar_zone den Beitritt meldet. Die Zone (Bestand: Server-Blip 390 Farbe 59 und
 * Marker Typ 1, Radius = distance, Farbe 206/73/45, nur in der Kampf-Dimension) zeichnet der Client.
 */
let customBlip: number | null = null;
let blipDim = 0;
let zone: { x: number; y: number; z: number; distance: number; blip: number; tick: number } | null = null;

function removeZone(): void {
  if (!zone) return;
  RemoveBlip(zone.blip);
  clearTick(zone.tick);
  zone = null;
  if (customBlip !== null && blipDim !== 0) SetBlipDisplay(customBlip, 0);
}

/**
 * Gang-Gebiete (Server fraction/territories.ts, 12.12.2026): Radius-Blips in der Fraktionsfarbe für alle Spieler.
 * Der Server schickt bei Login und jedem Besitzwechsel die komplette Liste; alte Blips werden ersetzt.
 */
const territoryBlips: number[] = [];
interface TerritoryBlip {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: number;
}
export function parseTerritoryBlips(json: unknown): TerritoryBlip[] {
  try {
    const list = JSON.parse(String(json)) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .map((t: Record<string, unknown>) => ({ x: Number(t.x), y: Number(t.y), z: Number(t.z), radius: Number(t.radius), color: Number(t.color) }))
      .filter((t) => [t.x, t.y, t.z, t.radius, t.color].every(Number.isFinite) && t.radius > 0)
      .slice(0, 100);
  } catch {
    return [];
  }
}
function setTerritoryBlips(json: unknown): void {
  for (const b of territoryBlips.splice(0)) if (DoesBlipExist(b)) RemoveBlip(b);
  for (const t of parseTerritoryBlips(json)) {
    const b = AddBlipForRadius(t.x, t.y, t.z, Math.min(5000, t.radius));
    SetBlipColour(b, t.color);
    SetBlipAlpha(b, 80);
    SetBlipAsShortRange(b, false);
    territoryBlips.push(b);
  }
}

export function initGangwar(): void {
  onEvent('territory_blips', setTerritoryBlips);
  onEvent('player_blips', (x: number, y: number, text: string, dim: number) => {
    if (customBlip !== null) return;
    const b = AddBlipForCoord(Number(x), Number(y), 0);
    SetBlipSprite(b, 119);
    SetBlipColour(b, 41);
    SetBlipAsShortRange(b, true);
    BeginTextCommandSetBlipName('STRING');
    AddTextComponentSubstringPlayerName(String(text));
    EndTextCommandSetBlipName(b);
    blipDim = Number(dim) || 0;
    if (blipDim !== 0 && !zone) SetBlipDisplay(b, 0);
    customBlip = b;
  });
  onEvent('player_destroyblips', () => {
    if (customBlip !== null) RemoveBlip(customBlip);
    customBlip = null;
    blipDim = 0;
  });
  onEvent('gangwar_zone', (x: number, y: number, z: number, distance: number) => {
    removeZone();
    const [cx, cy, cz, d] = [Number(x), Number(y), Number(z), Number(distance)];
    const blip = AddBlipForCoord(cx, cy, cz);
    SetBlipSprite(blip, 390);
    SetBlipColour(blip, 59);
    SetBlipScale(blip, 1);
    SetBlipAsShortRange(blip, false);
    BeginTextCommandSetBlipName('STRING');
    AddTextComponentSubstringPlayerName('Schutzgeld');
    EndTextCommandSetBlipName(blip);
    if (customBlip !== null) SetBlipDisplay(customBlip, 2);
    const tick = setTick(() => {
      DrawMarker(1, cx, cy, cz - 8, 0, 0, 0, 0, 0, 0, d * 2, d * 2, d * 2, 206, 73, 45, 255, true, false, 2, false, null as unknown as string, null as unknown as string, false);
    });
    zone = { x: cx, y: cy, z: cz, distance: d, blip, tick };
  });
  onEvent('gangwar_zoneRemove', removeZone);
}
