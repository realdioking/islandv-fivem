import { characterOf, type Character } from '../../character/character';
import { db } from '../../core/db';
import { createLogger } from '../../core/logger';
import { isConnected, type IvPlayer } from '../../core/player';
import { PersistentBag } from '../../inventory/bag';
import { addVehicle, IvVehicle, vehicleById } from '../../vehicles/vehicle';

/**
 * Admin-Fahrzeuge ohne Datenbankeintrag – Port von `new VehicleHandler(string model, Player player, int primary, int secondary)`
 * (Handler/Vehicles/VehicleHandler.cs). Im Bestand ein VehicleHandler mit `spawned = true`: ID −characterID, Besitzer der
 * Admin, fractionID −1, Kennzeichen „ADMIN“, Anzeigename „ADMINVEHICLE“, aufgeschlossen, Motor an, Tank 100, fuelKM 3.
 *
 * Damit Motor (O), Schloss (L), /fixveh, /dv usw. wie im Bestand funktionieren, steht das Fahrzeug im normalen
 * Fahrzeugregister (vehicles/vehicle.ts). `spawned` verhinderte im Bestand das Speichern (saveVehiclePos, Lager);
 * hier schreiben die Speicher-Methoden und die Lager deshalb nichts in die Datenbank (sonst entstünden Zeilen mit
 * negativer Fahrzeug-ID in character_vehicles_sync / vehicle_gloveboxinventory).
 *
 * FiveM: CreateVehicleServerSetter braucht die Fahrzeugart (Auto/Heli/Boot …). Der Bestand kannte sie nicht; sie wird –
 * wenn das Modell in `vehicles` steht – von dort gelesen, sonst über den Modellnamen bestimmt (vehicles/model-type.ts).
 */
const log = createLogger('admin-vehicle');

/** Lager eines Admin-Fahrzeugs: nur im Speicher (Bestand: `if (!this.spawned)` vor jedem Schreiben) */
class VolatileBag extends PersistentBag {
  protected override changed(): void {}
  protected override cleared(): void {}
}

export class AdminVehicle extends IvVehicle {
  constructor(id: number, model: string, owner: Character, pos: { x: number; y: number; z: number }, heading: number, primary: number, secondary: number, vehicleType: number) {
    super({
      id,
      typeId: -3, // VehicleHandler.vehicleTypeID Standardwert
      vehicleName: model,
      displayName: 'ADMINVEHICLE',
      ownerCharacterID: owner.characterId,
      fractionID: -1,
      businessID: 0,
      numberPlate: 'ADMIN',
      primaryColor: primary,
      secondaryColor: secondary,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      r: heading,
      engineMultiplier: 1,
      fuel: 100,
      km: 0,
      fuelKm: 3,
      fuelMax: 100,
      fuelType: 0,
      vehiclePayment: 0,
      vehicleType,
      maxWeight: 0,
      price: 0,
      note: '',
    });
    const self = this as unknown as { trunk: PersistentBag; gloveBox: PersistentBag };
    self.trunk = new VolatileBag('trunk', id);
    self.gloveBox = new VolatileBag('gloveBox', id);
    this.locked = false; // door = false
    this.engine = true;
    this.defect = false;
    this.health = 1000;
  }

  override setLocked(locked: boolean): void {
    super.setLocked(locked, false);
  }
  override setEngine(on: boolean): void {
    super.setEngine(on, false);
  }
  override async saveStats(): Promise<void> {
    this.statsDirty = false;
  }
  override async saveSync(): Promise<void> {}
  override async savePosition(): Promise<void> {}
}

/** Fahrzeugart aus `vehicles` (für CreateVehicleServerSetter), sonst 0 = über den Modellnamen */
export async function vehicleTypeOf(model: string): Promise<number> {
  try {
    const [row] = await db().query('SELECT `vehicleType` FROM `vehicles` WHERE `vehicleName` = ? LIMIT 1', [model]);
    return row ? Number(row.vehicleType) || 0 : 0;
  } catch (e) {
    log.error(`Fahrzeugart für ${model} nicht lesbar`, e);
    return 0;
  }
}

/** NAPI.Task.Run(() => player.SetIntoVehicle(vehicle, 0), 200) – RAGE-Sitz 0 = Fahrer = FiveM −1 */
export function seatDriverLater(p: IvPlayer, entity: number, ms = 200): void {
  setTimeout(() => {
    if (entity && DoesEntityExist(entity)) {
      p.markServerMove();
      SetPedIntoVehicle(p.ped, entity, -1);
    }
  }, ms);
}

/**
 * Admin ist nach einem await noch derselbe, geladene Charakter auf dem Server (13.12.2026): sonst würde ein Fahrzeug für
 * einen bereits getrennten Spieler bzw. einen gewechselten Charakter erzeugt und bliebe ohne Besitzer in der Welt.
 */
export const adminStillPresent = (p: IvPlayer, c: Character): boolean => isConnected(p) && characterOf(p) === c;

/**
 * VehicleHandler(model, player, primary, secondary): erzeugen, registrieren, Admin hineinsetzen.
 * 13.12.2026: Nach dem await (Fahrzeugart aus der DB) wird erneut geprüft, ob unter `id` inzwischen ein Fahrzeug registriert
 * wurde (z. B. zweiter /aveh während der Abfrage) und ob der Admin noch da ist – sonst würde addVehicle den Registereintrag
 * überschreiben und das ältere Fahrzeug-Entity bliebe verwaist in der Welt (kein /dv, kein /aveh-Entfernen mehr möglich).
 */
export async function spawnAdminVehicle(p: IvPlayer, c: Character, id: number, model: string, primary: number, secondary: number): Promise<AdminVehicle | null> {
  const vehicleType = await vehicleTypeOf(model);
  if (vehicleById(id) || !adminStillPresent(p, c)) return null;
  const pos = p.position;
  const heading = p.heading;
  const v = new AdminVehicle(id, model, c, pos, heading, primary, secondary, vehicleType);
  if (!v.spawn()) return null;
  addVehicle(v);
  seatDriverLater(p, v.entity);
  return v;
}
