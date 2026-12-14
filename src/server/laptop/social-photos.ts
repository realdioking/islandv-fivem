import type { Character } from '../character/character';
import { db, type SqlParam } from '../core/db';
import { defineSetting } from '../core/server-settings';
import { parseDbDate } from '../../shared/datetime';
import { registerUploadPurpose, resolveOwnImage } from '../uploads/uploads';
import { hasTablet } from './market';
import { actingId, verifyActing } from './social-accounts';

/**
 * IslaPic – eigene Fotos (UPLOAD 14.12.2026, docs/specs/UPLOAD-bilder.md §7). Anbindung von uploads/uploads.ts an
 * Beiträge und Profilbilder; die feste Auswahl (social-media.js) bleibt zusätzlich erhalten.
 *
 * - Zwecke `social_post` (Profil nötig, nicht gesperrt, Tablet) und `social_avatar` (Tablet, nicht gesperrt – auch
 *   beim Anlegen des Profils).
 * - Verwendet = Beitrag (nicht gelöscht bzw. seit höchstens social.photoKeepDays gelöscht – Nachweis für das Team) oder
 *   aktuelles Profilbild. Alles andere räumt das Upload-System nach upload.unusedHours ab.
 * - SQL-Bausteine für die Anzeige: Token nur, solange das Bild nicht gelöscht ist; „Bild entfernt“ erkennt die App an
 *   gesetztem upload_id ohne Token.
 */
export const SOCIAL_PHOTO_PURPOSES = { post: 'social_post', avatar: 'social_avatar' } as const;

const S_KEEP_DAYS = defineSetting({
  key: 'social.photoKeepDays',
  label: 'Fotos gelöschter Beiträge aufbewahren (Tage)',
  category: 'IslaPic',
  hint: 'für Meldungen/Nachweise; danach wird die Datei entfernt',
  type: 'int',
  default: 30,
  min: 0,
  max: 365,
});

/** Token des Beitragsfotos (Alias p = social_posts) */
export const POST_PHOTO_SQL = '(SELECT ui.`token` FROM `uploaded_image` ui WHERE ui.`id` = p.`upload_id` AND ui.`deleted_at` IS NULL)';
/** Token des Profilbild-Fotos (Alias pr = social_profiles) */
export const AVATAR_PHOTO_SQL = '(SELECT ua.`token` FROM `uploaded_image` ua WHERE ua.`id` = pr.`avatar_upload_id` AND ua.`deleted_at` IS NULL)';

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

async function profileState(characterId: number): Promise<{ exists: boolean; banned: boolean }> {
  const [r] = await db().query('SELECT `banned_until` FROM `social_profiles` WHERE `character_id` = ? LIMIT 1', [characterId]);
  if (!r) return { exists: false, banned: false };
  const until = parseDbDate(r.banned_until);
  return { exists: true, banned: until !== null && until.getTime() > Date.now() };
}

export async function canUploadSocial(c: Character, purpose: 'post' | 'avatar'): Promise<string | null> {
  if (!hasTablet(c)) return 'Dafür brauchst du ein Tablet.';
  // ISLAACC 14.12.2026: als Organisationskonto zählt dessen Profil (Zugriff erneut geprüft); das Bild gehört weiterhin
  // dem echten Charakter (resolveOwnImage prüft den Uploader)
  const lost = await verifyActing(c);
  if (lost) return lost;
  const pr = await profileState(actingId(c));
  if (pr.banned) return 'Dein IslaPic-Profil ist gesperrt.';
  if (purpose === 'post' && !pr.exists) return 'Lege zuerst dein IslaPic-Profil an.';
  return null;
}

export async function usedPostPhotos(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await db().query(
    `SELECT DISTINCT \`upload_id\` FROM \`social_posts\` WHERE \`upload_id\` IN (${placeholders(ids.length)}) AND (\`deleted_at\` IS NULL OR \`deleted_at\` > DATE_SUB(NOW(), INTERVAL ? DAY))`,
    [...ids, S_KEEP_DAYS.get()] as SqlParam[],
  );
  return new Set(rows.map((r) => Number(r.upload_id)));
}

export async function usedAvatarPhotos(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await db().query(`SELECT \`avatar_upload_id\` FROM \`social_profiles\` WHERE \`avatar_upload_id\` IN (${placeholders(ids.length)})`, ids as SqlParam[]);
  return new Set(rows.map((r) => Number(r.avatar_upload_id)));
}

/** Eigenes Beitragsfoto → ID ('' = ohne Foto) */
export async function resolvePostPhoto(c: Character, token: string): Promise<{ id: number | null } | { error: string }> {
  if (!token) return { id: null };
  return resolveOwnImage(c, SOCIAL_PHOTO_PURPOSES.post, token);
}

/** Profilbild-Foto: '' = keins (feste Auswahl), sonst eigenes Foto → ID */
export async function resolveAvatarPhoto(c: Character, token: string): Promise<{ id: number | null } | { error: string }> {
  if (!token) return { id: null };
  return resolveOwnImage(c, SOCIAL_PHOTO_PURPOSES.avatar, token);
}

let registered = false;
/** Zwecke beim Upload-System anmelden (aus registerLaptopSocial; einmalig) */
export function registerSocialPhotos(): void {
  if (registered) return;
  registered = true;
  registerUploadPurpose(SOCIAL_PHOTO_PURPOSES.post, { canUpload: (_p, c) => canUploadSocial(c, 'post'), usedIds: usedPostPhotos });
  registerUploadPurpose(SOCIAL_PHOTO_PURPOSES.avatar, { canUpload: (_p, c) => canUploadSocial(c, 'avatar'), usedIds: usedAvatarPhotos });
}
