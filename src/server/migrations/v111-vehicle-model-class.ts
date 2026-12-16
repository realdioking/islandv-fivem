import type { Migration } from '../core/migrations';

/**
 * V111 ADDVEH (Betreiber 16.12.2026: Admin-Befehl zum Eintragen eigener Fahrzeuge, docs/ASSETS.md).
 * Rein additiv, wiederholbar, keine Bestandsdaten geändert (kein Backup nötig).
 *
 * `vehicles.modelClass`: GTA-Fahrzeugklasse (GetVehicleClassFromName, 0–22), vom Client des Admins bei /addvehicle
 * gemessen. Grund: Der Server erkennt Motorräder/Fahrräder bisher nur über eine feste Namensliste
 * (vehicles/model-type.ts). Ein eigenes Motorrad (Klasse 8) oder Fahrrad (13) würde sonst als Auto erzeugt und wäre
 * nicht fahrbar. NULL = unbekannt (alle Bestandsmodelle; für sie gilt weiter die Namensliste).
 */
const v111: Migration = {
  version: 111,
  name: 'vehicle_model_class',
  async up(ctx) {
    if (!(await ctx.tableExists('vehicles'))) return;
    await ctx.addColumnIfMissing('vehicles', 'modelClass', "TINYINT NULL DEFAULT NULL COMMENT 'GTA-Fahrzeugklasse (8 Motorrad, 13 Fahrrad, …); NULL = unbekannt'");
  },
};

export const VEHICLE_MODEL_CLASS_MIGRATIONS: readonly Migration[] = [v111];
