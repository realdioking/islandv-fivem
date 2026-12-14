import type { Queryable, SqlParam } from '../core/db';
import type { IvVehicle } from './vehicle';

/**
 * Gesamtprüfung 13.12.2026: endgültiges Löschen eines Fahrzeugs (`character_vehicles`) samt aller abhängigen Zeilen.
 *
 * Bisher löschten Export-Händler (housing/broker.ts) und Fraktionsfahrzeug-Panel (admin/fraction-vehicles.ts) je eine
 * eigene, unvollständige Liste (Kofferraum, Camper, Schlüssel). Im Basisschema hängen Handschuhfach, Schaden-Sync und
 * Tuning zwar per ON DELETE CASCADE an `character_vehicles`, `vehicle_tuningtime` (Basisschema) und
 * `vehicle_maintenance` (V075) aber ohne Fremdschlüssel – deren Zeilen blieben verwaist. Die Liste steht jetzt hier
 * einmal und wird explizit abgearbeitet (unabhängig davon, ob die Fremdschlüssel in der Live-DB vorhanden sind).
 * tests/vehicle-delete-records.test.ts gleicht sie mit Basisschema und Migrationen ab.
 */
export const VEHICLE_RECORD_TABLES: readonly { table: string; column: string }[] = [
  { table: 'vehicle_inventory', column: 'vehicle_ID' },
  { table: 'vehicle_gloveboxinventory', column: 'vehicle_ID' },
  { table: 'camper_inv', column: 'vehID' },
  { table: 'vehicle_key', column: 'vehicleID' },
  { table: 'character_vehicles_sync', column: 'vehID' },
  { table: 'character_vehicles_tuning', column: 'vehicleID' },
  { table: 'vehicle_tuningtime', column: 'vehicleID' },
  { table: 'vehicle_maintenance', column: 'vehicle_id' },
];

/**
 * Tabellen mit Fahrzeug-Spalte, die bewusst NICHT mitgelöscht werden (Begründung je Eintrag). Der Schema-Abgleich im
 * Test verlangt, dass jede gefundene Tabelle in genau einer der beiden Listen steht.
 */
export const VEHICLE_RECORD_KEEP: Readonly<Record<string, string>> = {
  character_vehicles: 'vehicleID = Fahrzeugmodell (vehicles.id), nicht die Fahrzeug-ID',
  vehicleshop_vehicles: 'vehicleID = Fahrzeugmodell (Händlerangebot)',
  vehicleshop_vehicles_rotation: 'vehicleID = Fahrzeugmodell (Händlerrotation)',
  jobs: 'vehID = Fahrzeugmodell des Jobs',
  log_breaklock: 'Protokoll – bleibt als Nachweis (log-retention.ts)',
  log_tow: 'Protokoll – bleibt als Nachweis (log-retention.ts)',
  log_vehicleenterexit: 'Protokoll – bleibt als Nachweis',
  log_vehicle_maintenance: 'Protokoll bezahlter Wartungen – bleibt als Nachweis (log-retention.ts)',
  business_rental_fleet: 'Firmen-Mietflotte: nur Firmenfahrzeuge, rental.ts verwaltet Einträge samt Speicherstand selbst und ignoriert verwaiste Zeilen',
};

/** Zusätzliche Bedingung an die `character_vehicles`-Zeile (Schutz gegen zwischenzeitliche Änderungen) */
export interface VehicleDeleteGuard {
  /** nur Fraktionsfahrzeuge (fractionID gesetzt und ≠ 0) */
  fractionOnly?: boolean;
  /** nur wenn das Fahrzeug (noch) diesem Charakter gehört */
  ownerCharacterId?: number;
}

/**
 * Löscht das Fahrzeug `id` mit allen abhängigen Zeilen. Muss innerhalb von `db().transaction(...)` laufen: Die
 * Fahrzeugzeile wird zuerst gesperrt (FOR UPDATE) und geprüft; passt sie nicht (mehr) zur Bedingung, wird nichts
 * gelöscht und false geliefert. Aufrufer: vorher despawnAndForget + await flushStorage() (unter withVehicleLock).
 */
export async function deleteVehicleRecords(tx: Queryable, id: number, guard: VehicleDeleteGuard = {}): Promise<boolean> {
  const conds = ['`id` = ?'];
  const params: SqlParam[] = [id];
  if (guard.fractionOnly) conds.push('`fractionID` IS NOT NULL AND `fractionID` <> 0');
  if (guard.ownerCharacterId !== undefined) {
    conds.push('`ownerCharacterID` = ?');
    params.push(guard.ownerCharacterId);
  }
  const where = conds.join(' AND ');
  const [row] = await tx.query(`SELECT \`id\` FROM \`character_vehicles\` WHERE ${where} FOR UPDATE`, params);
  if (!row) return false;
  for (const t of VEHICLE_RECORD_TABLES) await tx.execute(`DELETE FROM \`${t.table}\` WHERE \`${t.column}\` = ?`, [id]);
  const res = await tx.execute(`DELETE FROM \`character_vehicles\` WHERE ${where}`, params);
  return res.affectedRows === 1;
}

/**
 * Gesamtprüfung 13.12.2026: Hat das Fahrzeug noch Gegenstände in Kofferraum, Handschuhfach oder Camper-Lager?
 * Vor dem Löschen eines Spielerfahrzeugs prüfen – sonst wäre das Spielergut ohne Hinweis verloren.
 */
export const vehicleHasStoredItems = (v: Pick<IvVehicle, 'trunk' | 'gloveBox' | 'camper'>): boolean => v.trunk.size > 0 || v.gloveBox.size > 0 || (v.camper?.size ?? 0) > 0;
