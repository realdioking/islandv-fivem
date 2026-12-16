import type { Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { Fraction } from '../../shared/fractions';
import { defineSetting, type ServerSetting } from '../core/server-settings';
import { S_BAIL_MIN_RANK, S_LAWYER_MIN_RANK, S_SEARCH_APPROVE_MIN_RANK } from '../justice/settings';

/**
 * Phase 3 – Einzelrechte für Fraktionsmitglieder (Betreiberwunsch 12.12.2026).
 * Die Leitung (Rang ≥ LEADER_RANK) vergibt Rechte im Fraktions-Laptop an Mitglieder.
 * Rechte hängen an Charakter UND Fraktion: Wer die Fraktion wechselt oder entlassen wird, verliert sie automatisch
 * (Zeile mit alter fraction_id zählt nicht mehr).
 *
 * FRAKRECHTE 16.12.2026 (Betreiber: „alles was Fraktionsmitglieder können sollen R10+ … Einzelrechte vergeben können
 * und einen Reiter, wo sie Rechte ab einem gewissen Rang ändern können“; Entscheidungen: alles außer der Rechtevergabe
 * selbst ist delegierbar, Rangschwellen frei 0–12, aber nie über dem eigenen Rang):
 *  - Jedes System meldet seine Rechte mit defineFractionRight an (Registry, wie defineSetting) – keine zentrale Liste.
 *  - Ein Recht gilt ab seiner Rangschwelle: Fraktions-Einstellung (Tabelle fraction_rank_rights, Reiter „Rangrechte“)
 *    → sonst globale Einstellung (minRankSetting, /settings) → sonst feste Vorgabe (minRank) → sonst LEADER_RANK.
 *    Früher hatte die Leitung pauschal alle Rechte; jetzt gilt auch für sie die Schwelle (Vorgaben ≤ 10 ⇒ unverändert).
 *  - Darunter nur mit Einzelrecht. Vergeben bzw. Schwellen ändern darf nur, wer das Recht selbst über den Rang hat.
 *  - Die Rechtevergabe selbst ist kein Recht: immer Rang ≥ LEADER_RANK (sonst könnte man sich selbst hochstufen).
 */
export const LEADER_RANK = 10;
/** Höchster Rang (rank-name-store MAX_RANK_NUMBER) – Schwellen liegen in 0…MAX_RIGHT_RANK */
export const MAX_RIGHT_RANK = 12;

export interface MemberRight {
  key: string;
  label: string;
  /** Fraktionen, in denen es das Recht gibt (Liste oder Prüfung) */
  fractions: readonly number[] | ((fractionId: number) => boolean);
  /** Gruppe im Laptop (Überschrift), z. B. „Verwaltung“, „Lager & Kasse“ */
  group?: string;
  /** Ab diesem Rang automatisch (bisherige feste Rangschwelle); darunter nur, wenn die Leitung es vergibt */
  minRank?: number;
  /** Wie minRank, aber ingame änderbar (/settings); hat Vorrang vor minRank (13.12.2026) */
  minRankSetting?: ServerSetting<number>;
  /** FRAKRECHTE: Vorgabe je Fraktion (z. B. Gangs anders als Staat); hat Vorrang vor minRankSetting/minRank */
  minRankFor?: (fractionId: number) => number | undefined;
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
  // FRAKRECHTE 16.12.2026: für alle Fraktionen (vorher nur Gangs; Staat fest ab Rang 10 – Vorgabe bleibt 10)
  storageTake: { key: 'storageTake', label: 'Aus dem Lager entnehmen', fractions: (fid: number) => fid > 0, minRank: 10 },
  // 13.12.2026: Haftbefehle mit Kopfgeld (laptop/warrants.ts) – Mindestrang als Einstellung
  issueWarrant: { key: 'issueWarrant', label: 'Haftbefehle ausstellen/aufheben', fractions: [Fraction.DOJ], minRankSetting: S_WARRANT_MIN_RANK },
  // 13.12.2026 DOJ-Paket (V068, justice/*): Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse – Mindestränge als Einstellung
  setBail: { key: 'setBail', label: 'Kaution festsetzen/aufheben', fractions: [Fraction.DOJ], minRankSetting: S_BAIL_MIN_RANK },
  lawyerLicense: { key: 'lawyerLicense', label: 'Anwaltszulassung erteilen/entziehen', fractions: [Fraction.DOJ], minRankSetting: S_LAWYER_MIN_RANK },
  approveSearch: { key: 'approveSearch', label: 'Durchsuchungsbeschlüsse genehmigen/ablehnen', fractions: [Fraction.DOJ], minRankSetting: S_SEARCH_APPROVE_MIN_RANK },
} as const satisfies Record<string, MemberRight>;
export type MemberRightKey = keyof typeof MEMBER_RIGHTS;

/* ---------- FRAKRECHTE: Registry ---------- */
const registry = new Map<string, MemberRight>();
for (const r of Object.values(MEMBER_RIGHTS) as MemberRight[]) registry.set(r.key, { group: 'Lizenzen & Akten', ...r });
/** Gruppe der eingebauten Rechte nachträglich je Schlüssel (Lager gehört zu „Lager & Kasse“) */
registry.set('storageTake', { ...registry.get('storageTake')!, group: 'Lager & Kasse' });

/**
 * Recht anmelden (beim Laden des Moduls, wie defineSetting). Schlüssel max. 32 Zeichen (Spalte right_key), eindeutig.
 * Liefert die Definition zurück – Prüfung dann mit memberRight(c, def).
 */
export function defineFractionRight<T extends MemberRight>(def: T): T {
  if (!/^[A-Za-z][A-Za-z0-9_.]{1,31}$/.test(def.key)) throw new Error(`Fraktionsrecht: ungültiger Schlüssel „${def.key}“`);
  if (registry.has(def.key)) throw new Error(`Fraktionsrecht „${def.key}“ doppelt angemeldet`);
  registry.set(def.key, def);
  return def;
}

const appliesTo = (r: MemberRight, fractionId: number): boolean => fractionId > 0 && (typeof r.fractions === 'function' ? r.fractions(fractionId) : r.fractions.includes(fractionId));
const lookup = (key: string | MemberRight): MemberRight | undefined => (typeof key === 'string' ? registry.get(key) : registry.get(key.key) ?? key);

/** Alle angemeldeten Rechte (Anzeige, Tests) */
export const allFractionRights = (): MemberRight[] => [...registry.values()];
export const rightsForFraction = (fractionId: number): MemberRight[] => allFractionRights().filter((r) => appliesTo(r, fractionId));
export const isMemberRightKey = (key: string): boolean => registry.has(key);

const clampRank = (n: number): number => Math.max(0, Math.min(MAX_RIGHT_RANK, Math.trunc(n)));

/** Vorgabe ohne Fraktions-Einstellung: minRankFor → globale Einstellung → minRank → LEADER_RANK */
export function defaultMinRank(r: MemberRight, fractionId: number): number {
  const per = r.minRankFor?.(fractionId);
  if (per !== undefined) return clampRank(per);
  if (r.minRankSetting) return clampRank(r.minRankSetting.get());
  return clampRank(r.minRank ?? LEADER_RANK);
}

/** Fraktions-Einstellungen (fraction_id → Recht → Rang); nur Abweichungen von der Vorgabe */
const rankOverrides = new Map<number, Map<string, number>>();

/** Wirksame Rangschwelle eines Rechts in einer Fraktion */
export function effectiveMinRank(fractionId: number, key: string | MemberRight): number {
  const r = lookup(key);
  if (!r) return MAX_RIGHT_RANK + 1;
  const o = rankOverrides.get(fractionId)?.get(r.key);
  return o !== undefined ? o : defaultMinRank(r, fractionId);
}

/** Recht ohne Vergabe vorhanden (Rang erreicht die wirksame Schwelle) */
export function implicitRight(c: { fracRank: number; fractionId: number }, key: string | MemberRight): boolean {
  const r = lookup(key);
  if (!r || !appliesTo(r, c.fractionId)) return false;
  return c.fracRank >= effectiveMinRank(c.fractionId, r);
}

export const isLeader = (c: { fracRank: number; fractionId: number }): boolean => c.fractionId > 0 && c.fracRank >= LEADER_RANK;

export async function loadFractionRankRights(q: Queryable): Promise<number> {
  const rows = await q.query<{ fraction_id: number; right_key: string; min_rank: number }>('SELECT `fraction_id`, `right_key`, `min_rank` FROM `fraction_rank_rights`');
  rankOverrides.clear();
  for (const r of rows) {
    const fid = Number(r.fraction_id);
    if (!rankOverrides.has(fid)) rankOverrides.set(fid, new Map());
    rankOverrides.get(fid)!.set(String(r.right_key), clampRank(Number(r.min_rank)));
  }
  return rows.length;
}

/** Fraktions-Schwelle setzen; null = zurück auf die Vorgabe (Prüfung der Berechtigung macht der Aufrufer) */
export async function setRankRight(fractionId: number, key: string, minRank: number | null, updatedBy: number): Promise<void> {
  const r = registry.get(key);
  if (!r) throw new Error(`Unbekanntes Fraktionsrecht ${key}`);
  if (minRank === null || clampRank(minRank) === defaultMinRank(r, fractionId)) {
    await db().execute('DELETE FROM `fraction_rank_rights` WHERE `fraction_id` = ? AND `right_key` = ?', [fractionId, key]);
    rankOverrides.get(fractionId)?.delete(key);
    return;
  }
  const v = clampRank(minRank);
  await db().execute(
    'INSERT INTO `fraction_rank_rights` (`fraction_id`, `right_key`, `min_rank`, `updated_by`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `min_rank` = VALUES(`min_rank`), `updated_by` = VALUES(`updated_by`)',
    [fractionId, key, v, updatedBy],
  );
  if (!rankOverrides.has(fractionId)) rankOverrides.set(fractionId, new Map());
  rankOverrides.get(fractionId)!.set(key, v);
}

/** Für Tests */
export const resetRankRights = (): void => rankOverrides.clear();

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

/** Synchrone Prüfung (braucht geladenen Cache; sonst nur Rangschwelle) */
export function memberRight(c: { characterId: number; fracRank: number; fractionId: number }, key: string | MemberRight): boolean {
  const right = lookup(key);
  if (!right || !appliesTo(right, c.fractionId)) return false;
  if (implicitRight(c, right)) return true;
  return cache?.get(c.characterId)?.get(right.key) === c.fractionId;
}

/** Hat der Charakter das Recht in seiner aktuellen Fraktion? */
export async function hasMemberRight(c: Character, key: string | MemberRight): Promise<boolean> {
  const right = lookup(key);
  if (!right || !appliesTo(right, c.fractionId)) return false;
  if (implicitRight(c, right)) return true;
  if (cache) return memberRight(c, right);
  const rows = await db().query('SELECT 1 FROM `fraction_member_rights` WHERE `character_id` = ? AND `fraction_id` = ? AND `right_key` = ? LIMIT 1', [
    c.characterId,
    c.fractionId,
    right.key,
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
export async function setMemberRight(fractionId: number, characterId: number, key: string, value: boolean, grantedBy: number): Promise<void> {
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
