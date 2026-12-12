import type { Character } from '../character/character';
import { db } from '../core/db';
import { Fraction } from '../../shared/fractions';

/**
 * Phase 3 – Einzelrechte für Fraktionsmitglieder (Betreiberwunsch 12.12.2026).
 * Leitung (Rang ≥ LEADER_RANK) hat alle Rechte ihrer Fraktion und vergibt sie im Fraktions-Laptop an Mitglieder.
 * Rechte hängen an Charakter UND Fraktion: Wer die Fraktion wechselt oder entlassen wird, verliert sie automatisch
 * (Zeile mit alter fraction_id zählt nicht mehr).
 */
export const LEADER_RANK = 10;

export interface MemberRight {
  key: string;
  label: string;
  fractions: readonly number[];
}

export const MEMBER_RIGHTS = {
  weaponLicense: { key: 'weaponLicense', label: 'Waffenschein ausstellen', fractions: [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY] },
} as const satisfies Record<string, MemberRight>;
export type MemberRightKey = keyof typeof MEMBER_RIGHTS;

export const rightsForFraction = (fractionId: number): MemberRight[] => Object.values(MEMBER_RIGHTS).filter((r) => (r.fractions as readonly number[]).includes(fractionId));

export const isLeader = (c: { fracRank: number; fractionId: number }): boolean => c.fractionId > 0 && c.fracRank >= LEADER_RANK;

/** Hat der Charakter das Recht in seiner aktuellen Fraktion? */
export async function hasMemberRight(c: Character, key: MemberRightKey): Promise<boolean> {
  const right = MEMBER_RIGHTS[key];
  if (!(right.fractions as readonly number[]).includes(c.fractionId)) return false;
  if (isLeader(c)) return true;
  const rows = await db().query('SELECT 1 FROM `fraction_member_rights` WHERE `character_id` = ? AND `fraction_id` = ? AND `right_key` = ? LIMIT 1', [
    c.characterId,
    c.fractionId,
    key,
  ]);
  return rows.length > 0;
}

/** Vergebene Rechte aller Mitglieder einer Fraktion: character_id → Rechte */
export async function memberRightsOfFraction(fractionId: number): Promise<Map<number, Set<string>>> {
  const rows = await db().query<{ character_id: number; right_key: string }>('SELECT `character_id`, `right_key` FROM `fraction_member_rights` WHERE `fraction_id` = ?', [fractionId]);
  const out = new Map<number, Set<string>>();
  for (const r of rows) {
    const id = Number(r.character_id);
    if (!out.has(id)) out.set(id, new Set());
    out.get(id)!.add(String(r.right_key));
  }
  return out;
}

/** Recht setzen/entziehen (Prüfung der Leitung macht der Aufrufer) */
export async function setMemberRight(fractionId: number, characterId: number, key: MemberRightKey, value: boolean, grantedBy: number): Promise<void> {
  if (value) {
    await db().execute(
      'INSERT INTO `fraction_member_rights` (`character_id`, `fraction_id`, `right_key`, `granted_by`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `fraction_id` = VALUES(`fraction_id`), `granted_by` = VALUES(`granted_by`), `granted_at` = CURRENT_TIMESTAMP',
      [characterId, fractionId, key, grantedBy],
    );
  } else {
    await db().execute('DELETE FROM `fraction_member_rights` WHERE `character_id` = ? AND `right_key` = ?', [characterId, key]);
  }
}
