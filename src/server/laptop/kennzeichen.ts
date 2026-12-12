import { characterOf } from '../character/character';
import { db, type Row } from '../core/db';
import type { IvPlayer } from '../core/player';
import { fractionById } from '../fraction/core';
import { allVehicles } from '../vehicles/vehicle';
import { isAllowedFractionForEvent, likeContains } from './akte';

/**
 * PLY-11 Laptop – zentrale Fahrzeugsuche (RemoteEvent/Laptop/Apps/LaptopKennzeichenEvent.cs).
 * Keine eigenen [RemoteEvent]s im Bestand: die Fraktions-Apps registrieren `laptop_<prefix>_requestVehicleData`
 * und rufen searchVehicle(player, value, prefix) auf; Antwort `laptop_<prefix>_setVehicleData`.
 * Unterschiede: parametrisierte Queries (Bestand: Stringverkettung), Dienstprüfung ergänzt, LIKE-Platzhalter maskiert.
 * Firmennamen kommen aus der Tabelle `business` (Var.business ist noch nicht portiert, ECO-05) – gleichwertig.
 */

export interface SearchVehicleData {
  id: number;
  name: string;
  plate: string;
  owner: string;
}

const UNREGISTERED = 'UNANGEMELDET';
const UNKNOWN = 'Unbekannt';

/** int.TryParse (Leerraum und Vorzeichen erlaubt, Int32-Bereich) */
function tryParseInt(s: string): number | null {
  if (!/^\s*[+-]?\d+\s*$/.test(s)) return null;
  const n = Number(s.trim());
  return Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647 ? n : null;
}

/** Besitzername – Character.getNameByCharacterID / Fraktions- oder Firmenname */
async function ownerName(plate: string | null, ownerCharacterId: number, fractionId: number, businessId: number, cache: Map<string, string>): Promise<string> {
  if (!plate || plate.toUpperCase() === UNREGISTERED) return UNKNOWN;
  if (ownerCharacterId > 0) {
    const key = `c${ownerCharacterId}`;
    if (!cache.has(key)) {
      const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [ownerCharacterId]);
      cache.set(key, r ? `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` : '');
    }
    const name = cache.get(key)!;
    return name ? name : UNKNOWN;
  }
  if (fractionId > 0) {
    const f = fractionById(fractionId);
    return f ? f.name : UNKNOWN;
  }
  if (businessId > 0) {
    const key = `b${businessId}`;
    if (!cache.has(key)) {
      const [r] = await db().query('SELECT `name` FROM `business` WHERE `id` = ? LIMIT 1', [businessId]);
      cache.set(key, r ? String(r.name ?? '') : '');
    }
    const name = cache.get(key)!;
    return name !== '' ? name : UNKNOWN;
  }
  return UNKNOWN;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

async function fromRow(r: Row, cache: Map<string, string>): Promise<SearchVehicleData> {
  const plateRaw = r.numberPlate != null ? String(r.numberPlate) : null;
  return {
    id: Number(r.id),
    name: r.displayName != null ? String(r.displayName) : UNKNOWN,
    plate: plateRaw ? plateRaw.toUpperCase() : UNREGISTERED,
    owner: await ownerName(plateRaw, num(r.ownerCharacterID), num(r.fractionID), num(r.businessID), cache),
  };
}

const SELECT =
  'SELECT cv.`id`, cv.`numberPlate`, cv.`ownerCharacterID`, cv.`fractionID`, cv.`businessID`, v.`displayName` FROM `character_vehicles` cv LEFT JOIN `vehicles` v ON cv.`vehicleID` = v.`id`';

/** LaptopKennzeichenEvent.SearchVehicle → laptop_<prefix>_setVehicleData */
export async function searchVehicle(p: IvPlayer, searchValue: string, eventPrefix: string): Promise<void> {
  const c = characterOf(p);
  if (!c || !isAllowedFractionForEvent(c.fractionId, eventPrefix) || !c.duty) return;
  const value = String(searchValue ?? '');
  if (value.trim() === '') {
    p.triggerEvent(`laptop_${eventPrefix}_setVehicleData`, '[]');
    return;
  }
  const result: SearchVehicleData[] = [];
  const cache = new Map<string, string>();
  const lower = value.toLowerCase();

  // Online (gespawnte) Fahrzeuge: Kennzeichen oder ID
  for (const v of allVehicles()) {
    const plateMatch = v.plate !== '' && v.plate.toLowerCase().includes(lower);
    const idMatch = String(v.id).includes(value);
    if ((plateMatch || idMatch) && !result.some((x) => x.id === v.id)) {
      result.push({
        id: v.id,
        name: v.displayName,
        plate: v.plate !== '' ? v.plate.toUpperCase() : UNREGISTERED,
        owner: await ownerName(v.plate, v.ownerCharacterId, v.fractionId, v.businessId, cache),
      });
    }
  }

  // Offline: exakte ID
  const id = tryParseInt(value);
  if (id !== null) {
    const rows = await db().query(`${SELECT} WHERE cv.\`id\` = ? LIMIT 1`, [id]);
    for (const r of rows) {
      if (!result.some((x) => x.id === Number(r.id))) result.push(await fromRow(r, cache));
    }
  }

  // Offline: Kennzeichen
  const rows = await db().query(`${SELECT} WHERE cv.\`numberPlate\` LIKE ? LIMIT 50`, [likeContains(value)]);
  for (const r of rows) {
    if (!result.some((x) => x.id === Number(r.id))) result.push(await fromRow(r, cache));
  }

  p.triggerEvent(`laptop_${eventPrefix}_setVehicleData`, JSON.stringify(result));
}

/** LaptopKennzeichenEvent hatte keine eigenen [RemoteEvent]s (siehe Kopfkommentar). */
export function registerLaptopKennzeichen(): void {
  /* bewusst leer */
}
