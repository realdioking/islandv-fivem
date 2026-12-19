import type { Character } from '../character/character';
import { itemDef } from '../inventory/catalog';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { isOfficerWeaponItem } from '../../shared/weapon-catalog';
import { attachmentOfItem } from '../../shared/weapon-attachments';

/**
 * WAFFEN2 19.12.2026 (Betreiber: „die beamten waffen dürfen nur genutzt werden können von PD, FIB, Army und GOV im
 * dienst und ist nicht zugänglich für andere spieler“). Gilt für Beamtenwaffen und -munition.
 * Beamten-Item = im Waffenkatalog als Beamtenversion geführt oder (Bestand) Name enthält „Beamten“.
 */
export function isOfficerItem(itemId: number): boolean {
  if (isOfficerWeaponItem(itemId) || attachmentOfItem(itemId)?.officer) return true; // WAFFEN2 Etappe 4: Beamten-Aufsätze
  const def = itemDef(itemId);
  return !!def && (def.type_id === 3 || def.type_id === 4) && def.name.includes('Beamten');
}

/** Staatsfraktion (SAPD, FIB, GOV, Army) – darf Beamten-Items besitzen, bewegen und tauschen */
export const isStateMember = (c: Character): boolean => STATE_FRACTIONS.includes(c.fractionId);

/** benutzen (ausrüsten, Munition laden) nur zusätzlich im Dienst */
export const canUseOfficerItems = (c: Character): boolean => isStateMember(c) && (c.duty || c.specialduty);

/** Bewegen/Aufnehmen/Tauschen: nur Staatsfraktionen – andere Spieler kommen an Beamten-Items nicht heran */
export const officerItemBlocked = (c: Character, itemId: number): boolean => isOfficerItem(itemId) && !isStateMember(c);
