import type { Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { Fraction } from '../../shared/fractions';
import { defineSetting, type ServerSetting } from '../core/server-settings';
import { S_BAIL_MIN_RANK, S_LAWYER_MIN_RANK, S_SEARCH_APPROVE_MIN_RANK } from '../justice/settings';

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
  /** Ab diesem Rang automatisch (bisherige feste Rangschwelle); darunter nur, wenn die Leitung es vergibt */
  minRank?: number;
  /** Wie minRank, aber ingame änderbar (/settings); hat Vorrang vor minRank (13.12.2026) */
  minRankSetting?: ServerSetting<number>;
}

/**
 * Haftbefehle (laptop/warrants.ts, 13.12.2026): DOJ-Mindestrang für Ausstellen/Aufheben als Einstellung. Liegt hier und
 * nicht in warrants.ts, damit MEMBER_RIGHTS ohne Import-Zyklus darauf verweisen kann.
 */
export const S_WARRANT_MIN_RANK = defineSetting({
  key: 'warrants.minRank',
  label: 'Haftbefehle: GOV-Mindestrang zum Ausstellen/Aufheben',
  category: 'Haftbefehle',
  hint: 'Darunter nur mit Einzelrecht der GOV-Leitung (Rang 7 = Assistant Chief Prosecutor)',
  type: 'int',
  default: 7,
  min: 1,
  max: 12,
});

const DMV = [Fraction.DMV];
/** Gangs 11–40 (shared/fractions isGang) */
const GANGS = Array.from({ length: 30 }, (_, i) => 11 + i);
export const MEMBER_RIGHTS = {
  weaponLicense: { key: 'weaponLicense', label: 'Waffenschein ausstellen', fractions: [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY] },
  // Bestand: SAMD ab Rang 8 (laptop/lsmc.ts addEhk)
  firstAidLicense: { key: 'firstAidLicense', label: 'Erste-Hilfe-Schein ausstellen', fractions: [Fraction.SAMD], minRank: 8 },
  // Bestand: DMV-Mindestränge je Lizenz (laptop/driving.ts DMV_LICENSES)
  dmvCar: { key: 'dmvCar', label: 'PKW-Führerschein ausstellen', fractions: DMV, minRank: 1 },
  dmvTruck: { key: 'dmvTruck', label: 'LKW-Führerschein ausstellen', fractions: DMV, minRank: 3 },
  dmvBike: { key: 'dmvBike', label: 'Motorrad-Führerschein ausstellen', fractions: DMV, minRank: 2 },
  dmvBoat: { key: 'dmvBoat', label: 'Bootsschein ausstellen', fractions: DMV, minRank: 4 },
  dmvPlaneA: { key: 'dmvPlaneA', label: 'Flugschein A ausstellen', fractions: DMV, minRank: 6 },
  dmvPlaneB: { key: 'dmvPlaneB', label: 'Flugschein B ausstellen', fractions: DMV, minRank: 7 },
  dmvTransport: { key: 'dmvTransport', label: 'Personenbeförderungsschein ausstellen', fractions: DMV, minRank: 5 },
  // 13.12.2026 Jagdschein (V052, economy/hunting.ts) – Mindestrang 2 wie Motorrad (Betreiber bestätigen)
  dmvHunting: { key: 'dmvHunting', label: 'Jagdschein ausstellen', fractions: DMV, minRank: 2 },
  // Bestand: Entnahme aus dem Fraktionslager ab Rang 10 (fraction/storage-slot.ts MIN_RANK_TAKE)
  storageTake: { key: 'storageTake', label: 'Aus dem Lager entnehmen', fractions: GANGS, minRank: 10 },
  // 13.12.2026: Haftbefehle mit Kopfgeld (laptop/warrants.ts) – Mindestrang als Einstellung
  issueWarrant: { key: 'issueWarrant', label: 'Haftbefehle ausstellen/aufheben', fractions: [Fraction.DOJ], minRankSetting: S_WARRANT_MIN_RANK },
  // 13.12.2026 DOJ-Paket (V068, justice/*): Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse – Mindestränge als Einstellung
  setBail: { key: 'setBail', label: 'Kaution festsetzen/aufheben', fractions: [Fraction.DOJ], minRankSetting: S_BAIL_MIN_RANK },
  lawyerLicense: { key: 'lawyerLicense', label: 'Anwaltszulassung erteilen/entziehen', fractions: [Fraction.DOJ], minRankSetting: S_LAWYER_MIN_RANK },
  approveSearch: { key: 'approveSearch', label: 'Durchsuchungsbeschlüsse genehmigen/ablehnen', fractions: [Fraction.DOJ], minRankSetting: S_SEARCH_APPROVE_MIN_RANK },
} as const satisfies Record<string, MemberRight>;
export type MemberRightKey = keyof typeof MEMBER_RIGHTS;

export const rightsForFraction = (fractionId: number): MemberRight[] => (Object.values(MEMBER_RIGHTS) as MemberRight[]).filter((r) => r.fractions.includes(fractionId));
export const isMemberRightKey = (key: string): key is MemberRightKey => Object.prototype.hasOwnProperty.call(MEMBER_RIGHTS, key);

/** Recht ohne Vergabe vorhanden (Leitung oder Rang erreicht die bisherige Schwelle) */
export function implicitRight(c: { fracRank: number; fractionId: number }, key: MemberRightKey): boolean {
  const r: MemberRight = MEMBER_RIGHTS[key];
  if (!r.fractions.includes(c.fractionId)) return false;
  const minRank = r.minRankSetting ? r.minRankSetting.get() : r.minRank;
  return isLeader(c) || (minRank !== undefined && c.fracRank >= minRank);
}

export const isLeader = (c: { fracRank: number; fractionId: number }): boolean => c.fractionId > 0 && c.fracRank >= LEADER_RANK;

/**
 * Speicher-Abbild der Tabelle (character_id → Recht → fraction_id). Wird beim Start einmal geladen und von
 * setMemberRight mitgeführt, damit auch synchrone Prüfungen (Lager-Entnahme im Inventar) es nutzen können.
 * Ohne Laden (Tests, Start fehlgeschlagen) fragt hasMemberRight die DB direkt.
 */
let cache: Map<number, Map<string, number>> | null = null;

export async function loadMemberRights(q: Queryable): Promise<number> {
  const rows = await q.query<{ character_id: number; fraction_id: number; right_key: string }>('SELECT `character_id`, `fraction_id`, `right_key` FROM `fraction_member_rights`');
  cache = new Map();
  for (const r of rows) cacheSet(Number(r.character_id), String(r.right_key), Number(r.fraction_id));
  return rows.length;
}
function cacheSet(characterId: number, key: string, fractionId: number | null): void {
  if (!cache) return;
  let m = cache.get(characterId);
  if (fractionId === null) {
    m?.delete(key);
    return;
  }
  if (!m) cache.set(characterId, (m = new Map()));
  m.set(key, fractionId);
}
/**
 * Alle Einzelrechte eines Charakters entfernen (Audit 12.12.2026). Rechte überlebten einen Rauswurf und galten nach
 * erneutem Beitritt in dieselbe Fraktion wieder – deshalb beim Beitritt immer frisch beginnen.
 */
export async function clearMemberRights(characterId: number): Promise<void> {
  await db().execute('DELETE FROM `fraction_member_rights` WHERE `character_id` = ?', [characterId]);
  cache?.delete(characterId);
}

/** Für Tests */
export const resetMemberRightsCache = (): void => {
  cache = null;
};

/** Synchrone Prüfung (braucht geladenen Cache; sonst nur Leitung/Rangschwelle) */
export function memberRight(c: { characterId: number; fracRank: number; fractionId: number }, key: MemberRightKey): boolean {
  const right: MemberRight = MEMBER_RIGHTS[key];
  if (!right.fractions.includes(c.fractionId)) return false;
  if (implicitRight(c, key)) return true;
  return cache?.get(c.characterId)?.get(key) === c.fractionId;
}

/** Hat der Charakter das Recht in seiner aktuellen Fraktion? */
export async function hasMemberRight(c: Character, key: MemberRightKey): Promise<boolean> {
  const right: MemberRight = MEMBER_RIGHTS[key];
  if (!right.fractions.includes(c.fractionId)) return false;
  if (implicitRight(c, key)) return true;
  if (cache) return memberRight(c, key);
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
    cacheSet(characterId, key, fractionId);
  } else {
    await db().execute('DELETE FROM `fraction_member_rights` WHERE `character_id` = ? AND `right_key` = ?', [characterId, key]);
    cacheSet(characterId, key, null);
  }
}
