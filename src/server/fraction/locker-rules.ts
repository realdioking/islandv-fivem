import { characters } from '../character/character';
import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { ItemType, itemDef } from '../inventory/catalog';
import { isCheckedBadFraction, isServiceFraction, isWeaponFraction, WEAPON_FRACTION_MAX, WEAPON_FRACTION_MIN } from '../../shared/fractions';

/**
 * WAFFEN2 19.12.2026 – Regeln des Ausrüstungsschranks (ohne Abhängigkeit zu fraction/core.ts).
 *
 * Kategorie: kommt allein aus dem ItemType des Items (Betreiber: „wenn wir ItemType haben soll es automatisch
 * anhanddessen passieren“) – Waffe → „Waffen“, Munition → „Munition“, Aufsatz → „Aufsätze“, alles andere → „Items“.
 *
 * Waffenfraktions-Prüfung (Betreiber: „wenn auf dem gesamten server kein spieler in einer waffenfraktion ist sollen
 * badfraktionen ihre waffen aus dem ausrüstungsschrank kaufen können … wenn … ein spieler in einer waffenfraktion ist dann
 * sehen sie nicht mehr ihre waffen“ – ausdrücklich Mitgliedschaft, nicht online): Einträge mit Haken (`wf_check`) sehen
 * Bad-Fraktionen (11–30) nur, solange kein Charakter Mitglied einer Waffenfraktion (31–50) ist. Ohne Haken (z. B.
 * Nahkampf, Pistole) bleiben sie immer sichtbar.
 */
export const LockerCategory = { Items: 0, Weapons: 1, Ammo: 2, Attachments: 3 } as const;
export type LockerCategoryId = (typeof LockerCategory)[keyof typeof LockerCategory];
export const CATEGORY_LABELS: Readonly<Record<LockerCategoryId, string>> = { 0: 'Items', 1: 'Waffen', 2: 'Munition', 3: 'Aufsätze' };

export function lockerCategory(itemId: number): LockerCategoryId | null {
  const def = itemDef(itemId);
  if (!def) return null;
  if (def.type_id === ItemType.Weapon) return LockerCategory.Weapons;
  if (def.type_id === ItemType.Ammunition) return LockerCategory.Ammo;
  if (def.type_id === ItemType.Attachment) return LockerCategory.Attachments;
  return LockerCategory.Items;
}

const log = createLogger('locker');
/** Mitglieder von Waffenfraktionen laut Datenbank (zuletzt gezählt) */
let dbMembers = 0;
let countedAt = 0;
export const MEMBER_CACHE_MS = 30_000;

/** Mitglieder zählen (höchstens alle 30 s; Fehler → letzter Stand bleibt) */
export async function refreshWeaponFractionMembers(q: Queryable, now = Date.now(), force = false): Promise<void> {
  if (!force && now - countedAt < MEMBER_CACHE_MS) return;
  countedAt = now;
  try {
    const rows = await q.query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `characters` WHERE `fractionID` BETWEEN ? AND ?', [WEAPON_FRACTION_MIN, WEAPON_FRACTION_MAX]);
    dbMembers = Number(rows[0]?.n ?? 0);
  } catch (e) {
    log.error('Waffenfraktions-Mitglieder nicht gezählt', e);
  }
}

/** Gibt es ein Mitglied einer Waffenfraktion? Online-Charaktere zählen sofort (Beitritt vor dem nächsten Zählen) */
export function weaponFractionHasMembers(): boolean {
  if (dbMembers > 0) return true;
  for (const c of characters.values()) if (isWeaponFraction(c.fractionId)) return true;
  return false;
}

/** Für Tests */
export function setWeaponFractionMembers(n: number): void {
  dbMembers = n;
  countedAt = Date.now();
}

/** Eintrag mit Haken für diese Fraktion gerade gesperrt? */
export const blockedByWeaponFractions = (fractionId: number, wfCheck: boolean): boolean => wfCheck && isCheckedBadFraction(fractionId) && weaponFractionHasMembers();

/**
 * Haken je nach Fraktion (Spalte wf_check):
 * - Bad-Fraktion (11–30): Waffenfraktions-Prüfung (oben).
 * - Staatsfraktion (1–10, Betreiber 19.12.2026: „wenn haken drin ist ist diese Waffe im special Duty kaufbar“):
 *   nur im Spezialdienst sichtbar/kaufbar.
 * - Waffenfraktionen (31–50): kein Haken.
 */
export const lockerCheckBlocks = (c: { fractionId: number; specialduty: boolean }, wfCheck: boolean): boolean =>
  wfCheck && (isServiceFraction(c.fractionId) ? !c.specialduty : blockedByWeaponFractions(c.fractionId, true));
/** Bedeutung des Hakens für diese Fraktion (null = kein Haken möglich) */
export const lockerCheckLabel = (fractionId: number): string | null =>
  isServiceFraction(fractionId) ? 'Nur im Spezialdienst' : isCheckedBadFraction(fractionId) ? 'Waffenfrak-Prüfung' : null;
