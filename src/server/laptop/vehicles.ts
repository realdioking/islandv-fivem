import { characterOf, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';

/**
 * PLY-11 Laptop – Fahrzeuge (RemoteEvent/Laptop/Apps/LaptopVehiclesEvent.cs): eigene Fahrzeuge mit Garage.
 * Erst alle Fahrzeuge mit Garage aus `garages`, dann die in Hausgaragen (garageID ≥ 1001 → "Haus <id − 1000>");
 * ohne GPS ist der Standort "Unbekannt". SQL parametrisiert (Bestand: Stringverkettung).
 */
export interface VehicleGarageData {
  id: number;
  displayName: string;
  numberPlate: string;
  inGarage: boolean;
  garageName: string;
}

const bool = (v: unknown) => v === true || Number(v) === 1;

export async function vehicleList(c: Character): Promise<VehicleGarageData[]> {
  const out: VehicleGarageData[] = [];
  const row = (r: Row, garageName: string): VehicleGarageData => ({
    id: Number(r.id),
    displayName: String(r.displayName ?? ''),
    numberPlate: String(r.numberPlate ?? ''),
    inGarage: bool(r.inGarage),
    garageName: bool(r.gps) ? garageName : 'Unbekannt',
  });
  const withGarage = await db().query(
    'SELECT `character_vehicles`.`id`, `vehicles`.`displayName`, `character_vehicles`.`numberPlate`, `character_vehicles`.`gps`, `character_vehicles`.`inGarage`, `garages`.`garageName` FROM `character_vehicles` INNER JOIN `garages` ON `garages`.`id` = `character_vehicles`.`garageID` INNER JOIN `vehicles` ON `vehicles`.`id` = `character_vehicles`.`vehicleID` WHERE `character_vehicles`.`ownerCharacterID` = ?',
    [c.characterId],
  );
  for (const r of withGarage) out.push(row(r, String(r.garageName ?? '')));
  const inHouse = await db().query(
    'SELECT `character_vehicles`.`id`, `vehicles`.`displayName`, `character_vehicles`.`numberPlate`, `character_vehicles`.`gps`, `character_vehicles`.`inGarage`, `character_vehicles`.`garageID` FROM `character_vehicles` INNER JOIN `vehicles` ON `vehicles`.`id` = `character_vehicles`.`vehicleID` WHERE `character_vehicles`.`ownerCharacterID` = ? AND `character_vehicles`.`garageID` >= 1001',
    [c.characterId],
  );
  for (const r of inHouse) out.push(row(r, `Haus ${Number(r.garageID) - 1000}`));
  return out;
}

export function registerLaptopVehicles(): void {
  onClient('laptop_vehicles_getlist', [], async (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) p.triggerEvent('laptop_vehicles_setlist', JSON.stringify(await vehicleList(c)));
  });
}
