import { onEvent } from '../core/events';

/**
 * Leitstellen-Fahrzeugblips (IslandV-Client/module/player/index.js: Client:LeitstelleBlips:Update/Remove).
 * Eintrag: [vehicleId, x, y, z, Streifenname, vehicleType, Farbe]. Leere Liste = alle entfernen.
 */
const vehicleBlips = new Map<number, number>();

/** getBlipIDForVehicleType */
export function blipSpriteForVehicleType(type: number): number {
  switch (type) {
    case 0:
      return 523;
    case 1:
      return 477;
    case 2:
      return 427;
    case 3:
      return 602;
    case 4:
      return 572;
    default:
      return 1;
  }
}

function setName(blip: number, name: string): void {
  BeginTextCommandSetBlipName('STRING');
  AddTextComponentSubstringPlayerName(name);
  EndTextCommandSetBlipName(blip);
}

function destroy(id: number): void {
  const b = vehicleBlips.get(id);
  if (b !== undefined && DoesBlipExist(b)) RemoveBlip(b);
  vehicleBlips.delete(id);
}

export function initLeitstelle(): void {
  onEvent('Client:LeitstelleBlips:Update', (blipData: unknown) => {
    if (!Array.isArray(blipData) || blipData.length === 0) {
      for (const id of [...vehicleBlips.keys()]) destroy(id);
      return;
    }
    const valid = new Set<number>();
    for (const item of blipData as unknown[][]) {
      const id = Number(item[0]);
      const [x, y, z] = [Number(item[1]), Number(item[2]), Number(item[3])];
      const name = String(item[4] ?? '');
      const color = item[6] !== undefined ? Number(item[6]) : 2;
      valid.add(id);
      const existing = vehicleBlips.get(id);
      if (existing !== undefined && DoesBlipExist(existing)) {
        SetBlipCoords(existing, x, y, z);
        setName(existing, name);
        SetBlipColour(existing, color);
      } else {
        const b = AddBlipForCoord(x, y, z);
        SetBlipSprite(b, blipSpriteForVehicleType(Number(item[5])));
        SetBlipAsShortRange(b, true);
        SetBlipColour(b, color);
        SetBlipScale(b, 0.8);
        setName(b, name);
        vehicleBlips.set(id, b);
      }
    }
    for (const id of [...vehicleBlips.keys()]) if (!valid.has(id)) destroy(id);
  });
  onEvent('Client:LeitstelleBlips:Remove', (vehicleId: unknown) => {
    const id = Number(vehicleId);
    if (!Number.isNaN(id)) destroy(id);
  });
}
