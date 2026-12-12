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

/** Gegenseitiger Zugriff der Staatsfraktionen in setDoor/setEngine: 2↔3, 2↔6, 3↔6 (nur in eine Richtung notiert) */
function fractionShares(vehFrac: number, charFrac: number): boolean {
  return vehFrac === charFrac || (vehFrac === 2 && charFrac === 3) || (vehFrac === 2 && charFrac === 6) || (vehFrac === 3 && charFrac === 6);
}

/** Vehicles.setDoor / setEngine (im Fahrzeug, Fahrersitz) */
export function canUseInside(c: Character, v: IvVehicle): 'owner' | 'business' | 'key' | 'fraction' | null {
  if (v.ownerCharacterId !== 0) {
    if (v.ownerCharacterId === c.characterId) return 'owner';
    if (hasBusinessKey(c, v)) return 'business';
    if (v.keys.has(c.characterId)) return 'key';
    return null;
  }
  return fractionShares(v.fractionId, c.fractionId) ? 'fraction' : null;
}

/** PressLEvent, außerhalb des Fahrzeugs (4 m) */
export function canLockOutside(c: Character, v: IvVehicle): boolean {
  if (v.ownerCharacterId === c.characterId || (v.fractionId !== 0 && v.fractionId === c.fractionId)) return true;
  if (v.keys.has(c.characterId)) return true;
  return hasBusinessKey(c, v);
}

/** PressOEvent: Zugang zum Motor (zusätzlich Spezialdienst für Staatsfahrzeuge und Admins ab 4 im Dienst) */
export function canStartEngine(c: Character, v: IvVehicle, adminLevel: number): boolean {
  if (v.ownerCharacterId === c.characterId || v.fractionId === c.fractionId) return true;
  if (v.keys.has(c.characterId)) return true;
  if (hasBusinessKey(c, v)) return true;
  if (c.specialduty && STATE_FRACTIONS.includes(v.fractionId)) return true;
  return rankAllowed(R.motorAdmin, adminLevel) && c.aduty;
}
