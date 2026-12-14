import type { Queryable } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { isOrgType, orgDisplayName, orgHandleCandidates, orgKey, type OrgType } from './social-accounts-core';

/**
 * ISLAACC (Betreiberwunsch 14.12.2026, docs/specs/ISLAACC-islapic-konten.md) – Datenbank-Bausteine der
 * Organisationskonten: anlegen (idempotent), auflösen, Abgleich. Bewusst ohne FiveM-/Event-Abhängigkeiten, damit
 * business/close.ts die Auflösung in seiner Schließ-Transaktion aufrufen kann.
 *
 * Ein Organisationskonto ist eine Zeile in social_profiles mit NEGATIVER Profil-ID (Spalte character_id), owner_type
 * 'faction'|'business', owner_id und org_key = '<typ>:<id>' (UNIQUE, NULL nach der Auflösung).
 */
export interface OrgProfileRef {
  id: number;
  handle: string;
}

/** Sperrvermerk aufgelöster Konten (Profil bleibt als Nachweis, ist aber überall ausgeblendet) */
export const ORG_DELETED_UNTIL = '2099-12-31 23:59:59';
export const ORG_DELETE_REASON = 'Organisation existiert nicht mehr';

export async function findOrgProfile(q: Queryable, type: OrgType, ownerId: number): Promise<OrgProfileRef | null> {
  const [r] = await q.query('SELECT `character_id`, `handle` FROM `social_profiles` WHERE `org_key` = ? AND `deleted_at` IS NULL LIMIT 1', [orgKey(type, ownerId)]);
  return r ? { id: n(r.character_id), handle: String(r.handle ?? '') } : null;
}

/** laufende Anlagen je org_key (gleichzeitiger Abgleich und Gründung → nur eine Anlage) */
const ensuring = new Map<string, Promise<(OrgProfileRef & { created: boolean }) | null>>();

/**
 * Konto der Organisation sicherstellen. Gibt es schon eins (org_key), wird es geliefert; sonst wird mit der nächsten
 * freien negativen ID und dem ersten freien Handle angelegt. Idempotent: UNIQUE(org_key) + INSERT IGNORE, danach wird
 * erneut gelesen. null = kein freier Handle (sehr unwahrscheinlich – Log).
 */
export function ensureOrgProfile(q: Queryable, type: OrgType, ownerId: number, name: string): Promise<(OrgProfileRef & { created: boolean }) | null> {
  const key = orgKey(type, ownerId);
  const running = ensuring.get(key);
  if (running) return running;
  const job = doEnsure(q, type, ownerId, name).finally(() => ensuring.delete(key));
  ensuring.set(key, job);
  return job;
}

async function doEnsure(q: Queryable, type: OrgType, ownerId: number, name: string): Promise<(OrgProfileRef & { created: boolean }) | null> {
  if (!isOrgType(type) || !(ownerId > 0)) return null;
  const existing = await findOrgProfile(q, type, ownerId);
  if (existing) return { ...existing, created: false };
  const candidates = orgHandleCandidates(name, type, ownerId);
  const displayName = orgDisplayName(name, type, ownerId);
  let i = 0;
  let idRetries = 0;
  while (i < candidates.length) {
    const [m] = await q.query('SELECT LEAST(COALESCE(MIN(`character_id`), 0), 0) AS `m` FROM `social_profiles`');
    const id = n(m?.m) - 1;
    const handle = candidates[i]!;
    const res = await q.execute(
      'INSERT IGNORE INTO `social_profiles` (`character_id`, `account_id`, `handle`, `display_name`, `bio`, `avatar`, `notify`, `show_achievements`, `created_at`, `handle_changed_at`, `owner_type`, `owner_id`, `org_key`) VALUES (?, 0, ?, ?, \'\', 0, 1, 0, NOW(), NULL, ?, ?, ?)',
      [id, handle, displayName, type, ownerId, orgKey(type, ownerId)],
    );
    if (res.affectedRows > 0) return { id, handle, created: true };
    // abgelehnt: schon angelegt (anderer Server-Pfad), Handle vergeben oder ID inzwischen belegt
    const again = await findOrgProfile(q, type, ownerId);
    if (again) return { ...again, created: false };
    const [taken] = await q.query('SELECT 1 AS `x` FROM `social_profiles` WHERE `handle` = ? LIMIT 1', [handle]);
    if (taken) i++;
    else if (++idRetries > 5) throw new Error(`IslaPic-Konto ${orgKey(type, ownerId)}: keine freie Profil-ID`);
  }
  return null;
}

/**
 * Konto auflösen (Organisation existiert nicht mehr). Muss in einer Transaktion laufen (business/close.ts bzw. Abgleich).
 * - Beiträge und Kommentare des Kontos: Soft Delete (deleted_by 0 = System, Grund) – wie Löschungen im Bestand.
 * - Likes des Kontos, Follows von/zu dem Konto, vergebene Zugriffe: entfernt (reine Zuordnungen wie Entliken/Entfolgen).
 * - Profil bleibt als Nachweis: deleted_at, org_key NULL (Organisation könnte neu entstehen), Handle frei („~<id>“ ist
 *   kein gültiger Handle – nicht mehr aufrufbar), dauerhaft gesperrt (überall ausgeblendet), Profilfoto-Verweis NULL –
 *   das Upload-System räumt das Foto nach upload.unusedHours ab, Beitragsfotos nach social.photoKeepDays.
 * Liefert die Profil-ID oder null (kein Konto).
 */
export async function deleteOrgProfileRecords(tx: Queryable, type: OrgType, ownerId: number, reason = ORG_DELETE_REASON): Promise<number | null> {
  const [r] = await tx.query('SELECT `character_id` FROM `social_profiles` WHERE `org_key` = ? AND `deleted_at` IS NULL FOR UPDATE', [orgKey(type, ownerId)]);
  if (!r) return null;
  const id = n(r.character_id);
  if (id >= 0) throw new Error(`IslaPic-Konto ${orgKey(type, ownerId)} hat keine Organisations-ID (${id})`);
  await tx.execute('UPDATE `social_posts` SET `deleted_at` = NOW(), `deleted_by` = 0, `delete_reason` = ? WHERE `character_id` = ? AND `deleted_at` IS NULL', [reason, id]);
  await tx.execute('UPDATE `social_comments` SET `deleted_at` = NOW(), `deleted_by` = 0, `delete_reason` = ? WHERE `character_id` = ? AND `deleted_at` IS NULL', [reason, id]);
  await tx.execute('DELETE FROM `social_likes` WHERE `character_id` = ?', [id]);
  await tx.execute('DELETE FROM `social_follows` WHERE `follower_id` = ? OR `followee_id` = ?', [id, id]);
  await tx.execute('DELETE FROM `social_account_access` WHERE `profile_id` = ?', [id]);
  await tx.execute(
    'UPDATE `social_profiles` SET `deleted_at` = NOW(), `org_key` = NULL, `handle` = ?, `banned_until` = ?, `ban_reason` = ?, `banned_by` = 0, `avatar_upload_id` = NULL, `notify` = 0 WHERE `character_id` = ?',
    [`~${-id}`, ORG_DELETED_UNTIL, reason, id],
  );
  return id;
}

export interface OrgSource {
  ownerId: number;
  name: string;
}
export interface OrgSyncInput {
  type: OrgType;
  /** alle bestehenden Organisationen dieses Typs (aus der Datenbank) */
  existing: OrgSource[];
  /** soll diese Organisation ein Konto bekommen? (Einstellungen je Typ/Gruppe) */
  wanted: (s: OrgSource) => boolean;
}
export interface OrgSyncResult {
  created: number;
  deleted: number;
  /** übersprungen (z. B. leere Liste – Schutz gegen Massenlöschung bei fehlerhafter Abfrage) */
  skipped?: string;
}

/**
 * Abgleich eines Typs: fehlende Konten anlegen, Konten nicht mehr existierender Organisationen auflösen.
 * Schutz: Ist die Liste leer (Tabelle leer oder Abfrage fehlerhaft), wird NICHTS aufgelöst.
 * Abgeschaltete Typen (Einstellung) werden nicht angelegt; bestehende Konten bleiben dann unverändert.
 */
export async function syncOrgType(
  q: Queryable,
  transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>,
  input: OrgSyncInput,
): Promise<OrgSyncResult> {
  if (!input.existing.length) return { created: 0, deleted: 0, skipped: 'keine Organisationen gefunden' };
  const alive = new Set(input.existing.map((s) => s.ownerId));
  const rows = await q.query("SELECT `owner_id` FROM `social_profiles` WHERE `owner_type` = ? AND `deleted_at` IS NULL AND `org_key` IS NOT NULL", [input.type]);
  let deleted = 0;
  for (const r of rows) {
    const ownerId = n(r.owner_id);
    if (alive.has(ownerId)) continue;
    if ((await transaction((tx) => deleteOrgProfileRecords(tx, input.type, ownerId))) !== null) deleted++;
  }
  const have = new Set(rows.map((r) => n(r.owner_id)));
  let created = 0;
  for (const s of input.existing) {
    if (have.has(s.ownerId) || !input.wanted(s)) continue;
    if ((await ensureOrgProfile(q, input.type, s.ownerId, s.name))?.created) created++;
  }
  return { created, deleted };
}

/**
 * Vergebene Zugriffe von Charakteren entfernen, die nicht mehr Mitglied sind (Austritt, Entlassung, gelöschter
 * Charakter). Die Prüfung bei jeder Aktion verlangt ohnehin die Mitgliedschaft – das hier verhindert, dass eine alte
 * Vergabe nach einem Wiedereintritt wieder auflebt.
 */
export async function purgeStaleGrants(q: Queryable): Promise<number> {
  const a = await q.execute(
    "DELETE a FROM `social_account_access` a JOIN `social_profiles` pr ON pr.`character_id` = a.`profile_id` LEFT JOIN `characters` ch ON ch.`id` = a.`character_id` WHERE pr.`owner_type` = 'faction' AND (ch.`id` IS NULL OR ch.`fractionID` IS NULL OR ch.`fractionID` <> pr.`owner_id`)",
  );
  const b = await q.execute(
    "DELETE a FROM `social_account_access` a JOIN `social_profiles` pr ON pr.`character_id` = a.`profile_id` LEFT JOIN `business_member` bm ON bm.`businessID` = pr.`owner_id` AND bm.`memberCharacterID` = a.`character_id` WHERE pr.`owner_type` = 'business' AND bm.`memberCharacterID` IS NULL",
  );
  return a.affectedRows + b.affectedRows;
}
