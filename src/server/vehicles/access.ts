import type { Character } from '../character/character';
import type { IvVehicle } from './vehicle';
import { defineRights, rankAllowed } from '../core/rights';
import { STATE_FRACTIONS } from '../../shared/fractions';

const R = defineRights('Fahrzeuge', {
  motorAdmin: { label: 'Motor jedes Fahrzeugs starten (im Admindienst)', minRank: 4 },
});

/**
 * Wer darf ein Fahrzeug auf-/abschließen bzw. den Motor schalten? Der Bestand prüfte an drei Stellen
 * unterschiedlich; die Unterschiede bleiben erhalten (OPEN-V1), damit kein Spieler Rechte gewinnt oder verliert.
 */
/** Business-Schlüssel: bis ECO-05 über diese Funktion (BusinessHandler.vehicleKeys) */
let businessKeys: (businessId: number) => readonly number[] = () => [];
export function setBusinessKeyLookup(fn: (businessId: number) => readonly number[]): void {
  businessKeys = fn;
}
export const hasBusinessKey = (c: Character, v: IvVehicle) => c.inBusiness && businessKeys(c.businessId).includes(v.id);

/**
 * 12.12.2026 (Mietwagen): Während einer aktiven Firmenmiete gehört der Wagen allein dem Mieter – Firmenmitglieder mit
 * Business-Schlüssel, Fraktions-/Zivil-Zugriff und Abschleppdienst dürfen ihn weder auf-/abschließen, starten, einparken
 * noch abschleppen. rental.ts meldet sich hier an (Registrierung wie setBusinessKeyLookup, vermeidet einen
 * Importzyklus garage.ts ↔ rental.ts).
 */
export interface RentalLookup {
  /** Charakter-ID des Mieters oder undefined (nicht vermietet) */
  renterOf(vehId: number): number | undefined;
  /** Charakter ist Mieter und hat nur den Speicher-Mietschlüssel (kein eigener/Business-Schlüssel, nicht Eigentümer) */
  rentalKeyOnly(c: Character, v: IvVehicle): boolean;
  /** Mieter parkt seinen Mietwagen selbst ein (zählt nicht als Entfernen durch Dritte) */
  parkedByRenter(vehId: number): void;
}
let rental: RentalLookup = { renterOf: () => undefined, rentalKeyOnly: () => false, parkedByRenter: () => undefined };
export function setRentalLookup(lookup: RentalLookup): void {
  rental = lookup;
}
export const rentalLookup = (): RentalLookup => rental;
/** Fahrzeug ist gerade an jemand anderen als diesen Charakter vermietet */
export function rentedToOther(c: Character, v: IvVehicle): boolean {
  const renter = rental.renterOf(v.id);
  return renter !== undefined && renter !== c.characterId;
}

/** Gegenseitiger Zugriff der Staatsfraktionen in setDoor/setEngine: 2↔3, 2↔6, 3↔6 (nur in eine Richtung notiert) */
function fractionShares(vehFrac: number, charFrac: number): boolean {
  return vehFrac === charFrac || (vehFrac === 2 && charFrac === 3) || (vehFrac === 2 && charFrac === 6) || (vehFrac === 3 && charFrac === 6);
}

/** Vehicles.setDoor / setEngine (im Fahrzeug, Fahrersitz) */
export function canUseInside(c: Character, v: IvVehicle): 'owner' | 'business' | 'key' | 'fraction' | null {
  if (rentedToOther(c, v)) return null; // 12.12.2026: vermietet – nur der Mieter
  if (v.ownerCharacterId !== 0) {
    if (v.ownerCharacterId === c.characterId) return 'owner';
    if (hasBusinessKey(c, v)) return 'business';
    if (v.keys.has(c.characterId)) return 'key';
    return null;
  }
  // 12.12.2026: Firmenwagen (Besitzer 0) – Schlüssel zählt vor der Fraktionsregel (Mieter mit Fraktion ≠ 0 sonst ohne Zugriff)
  if (v.keys.has(c.characterId)) return 'key';
  return fractionShares(v.fractionId, c.fractionId) ? 'fraction' : null;
}

/** PressLEvent, außerhalb des Fahrzeugs (4 m) */
export function canLockOutside(c: Character, v: IvVehicle): boolean {
  if (rentedToOther(c, v)) return false; // 12.12.2026: vermietet – nur der Mieter
  if (v.ownerCharacterId === c.characterId || (v.fractionId !== 0 && v.fractionId === c.fractionId)) return true;
  if (v.keys.has(c.characterId)) return true;
  return hasBusinessKey(c, v);
}

/** PressOEvent: Zugang zum Motor (zusätzlich Spezialdienst für Staatsfahrzeuge und Admins ab 4 im Dienst) */
export function canStartEngine(c: Character, v: IvVehicle, adminLevel: number): boolean {
  // 12.12.2026: vermietet – nur der Mieter (Admins im Dienst weiterhin)
  if (rentedToOther(c, v)) return rankAllowed(R.motorAdmin, adminLevel) && c.aduty;
  if (v.ownerCharacterId === c.characterId || v.fractionId === c.fractionId) return true;
  if (v.keys.has(c.characterId)) return true;
  if (hasBusinessKey(c, v)) return true;
  if (c.specialduty && STATE_FRACTIONS.includes(v.fractionId)) return true;
  return rankAllowed(R.motorAdmin, adminLevel) && c.aduty;
}
