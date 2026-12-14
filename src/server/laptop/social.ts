import { achievementBadge, addAchievementStateLoader, setAchievementState, trackAchievement, type AchievementBadge, type AchievementStat } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { logAdmin } from '../admin/log';
import { db, type Row, type SqlParam } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { arg } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { hasTablet } from './market';
import { AVATAR_PHOTO_SQL, POST_PHOTO_SQL, registerSocialPhotos, resolveAvatarPhoto, resolvePostPhoto } from './social-photos';
import { UPLOAD_RIGHTS, uploadClientInfo } from '../uploads/uploads';
import { accountsFor, actingId, actingOrg, auditActing, charactersActingAs, registerSocialAccounts, switchAccount, verifyActing } from './social-accounts';
import { escapeLike, SEARCH_LIMIT, searchTerm } from './social-accounts-core';
import {
  Cooldown,
  locationTag,
  NotifyThrottle,
  SOCIAL_AVATAR_COUNT,
  SOCIAL_IMAGE_COUNT,
  SOCIAL_LIMITS,
  validateComment,
  validateHandle,
  validatePost,
  validateProfile,
  validateReason,
} from './social-core';

/**
 * IslaPic – Foto-/Social-App im Tablet (Betreiberwunsch 13.12.2026, docs/specs/SOCIAL-app.md, Migration V074).
 *
 * - Profil je Charakter: eindeutiger Handle (@name), Anzeigename, Bio, Profilbild aus fester Auswahl.
 * - Beiträge: Text (Höchstlänge einstellbar), optional Bild aus fester Auswahl (keine URLs) und Ort-Tag
 *   (Gebiet/Straße vom Client wie beim Support-Kontext). Feed „Gefolgt“ (gefolgte + eigene) und „Entdecken“ (alle).
 *   UPLOAD 14.12.2026 (Betreiberwunsch, docs/specs/UPLOAD-bilder.md): zusätzlich eigenes Foto vom PC für Beiträge und
 *   Profilbild (social-photos.ts, uploads/uploads.ts) – nur eigene, nicht gelöschte Uploads; an die App geht nur der
 *   Token, die App baut daraus die https-Adresse des Servers. Vom Team gelöschte Fotos erscheinen als „Bild entfernt“.
 * - Likes, Kommentare, Folgen; Benachrichtigung an den Empfänger (falls online mit Tablet und nicht abgeschaltet),
 *   gedrosselt je Empfänger (social.notifyCooldownSeconds), unterdrückte Ereignisse werden mitgezählt.
 * - Eigene Beiträge/Kommentare löschen (Soft Delete), Kommentare unter eigenen Beiträgen ebenfalls.
 * - Melden (Beitrag/Kommentar/Profil) an das Team; Team (Rechte) löscht mit Grund bzw. sperrt Profile – Admin-Log.
 *   Gesperrte Profile können nichts mehr veröffentlichen/liken/kommentieren/folgen; ihre Beiträge und Kommentare sind
 *   während der Sperre ausgeblendet.
 * Missbrauchsschutz: Abstand zwischen Beiträgen/Kommentaren, Tageslimit Beiträge, Längenlimits, Meldelimit,
 * Event-Ratenlimit; Ausgabe in der UI nur per Vue-Interpolation (kein v-html). Ein Wortfilter existiert im Projekt
 * nicht und wurde nicht erfunden. Lifeinvader bleibt unverändert.
 */
const log = createLogger('laptop-social');
const HEADER = 'IslaPic';

export const SOCIAL_RIGHTS = defineRights('IslaPic', {
  moderate: { label: 'IslaPic (Tablet) – Meldungen bearbeiten, Beiträge/Kommentare löschen (mit Grund)', minRank: 3 },
  ban: { label: 'IslaPic (Tablet) – Profile sperren/entsperren', minRank: 4 },
});

const CAT = 'IslaPic';
const S_POST_MAX = defineSetting({ key: 'social.postMaxLength', label: 'Höchstlänge eines Beitrags (Zeichen)', category: CAT, type: 'int', default: 280, min: 20, max: SOCIAL_LIMITS.postColumnMax });
const S_COMMENT_MAX = defineSetting({ key: 'social.commentMaxLength', label: 'Höchstlänge eines Kommentars (Zeichen)', category: CAT, type: 'int', default: 200, min: 10, max: SOCIAL_LIMITS.commentColumnMax });
const S_POSTS_PER_DAY = defineSetting({ key: 'social.postsPerDay', label: 'Beiträge je Charakter in 24 Stunden (max.)', category: CAT, hint: 'gelöschte Beiträge zählen mit', type: 'int', default: 20, min: 1, max: 500 });
const S_PAGE_SIZE = defineSetting({ key: 'social.pageSize', label: 'Beiträge je Seite im Feed', category: CAT, type: 'int', default: 20, min: 5, max: 50 });
const S_HANDLE_DAYS = defineSetting({ key: 'social.handleChangeDays', label: 'Abstand zwischen zwei Änderungen des @Namens (Tage)', category: CAT, hint: '0 = jederzeit', type: 'int', default: 7, min: 0, max: 365 });
const S_REPORTS = defineSetting({ key: 'social.reportsPer10Min', label: 'Meldungen je Charakter in 10 Minuten (max.)', category: CAT, type: 'int', default: 5, min: 1, max: 50 });
const S_BAN_MAX_DAYS = defineSetting({ key: 'social.banMaxDays', label: 'Längste befristete Sperre (Tage)', category: CAT, hint: '0 Tage bei der Sperre = dauerhaft', type: 'int', default: 365, min: 1, max: 3650 });
const postCooldownMs = scaledSetting('social.postCooldownSeconds', 'Abstand zwischen zwei Beiträgen je Charakter', CAT, SECONDS_MS, 60_000, { min: 0, max: 86_400 }, '0 = ohne Abstand');
const commentCooldownMs = scaledSetting('social.commentCooldownSeconds', 'Abstand zwischen zwei Kommentaren je Charakter', CAT, SECONDS_MS, 10_000, { min: 0, max: 3_600 }, '0 = ohne Abstand');
const notifyCooldownMs = scaledSetting('social.notifyCooldownSeconds', 'Benachrichtigungen (Like/Kommentar/Follow) höchstens alle', CAT, SECONDS_MS, 60_000, { min: 0, max: 3_600 }, 'je Empfänger; dazwischen wird mitgezählt');

const REPORT_WINDOW_MS = 10 * 60_000;
/** dauerhafte Sperre */
const PERMANENT = '2099-12-31 23:59:59';

/* ---------- Typen an die App ---------- */

export interface SocialProfileView {
  handle: string;
  displayName: string;
  bio: string;
  avatar: number;
  followers: number;
  following: number;
  posts: number;
  isMe: boolean;
  isFollowing: boolean;
  banned: boolean;
  /** Erfolge (ACH): Abzeichen-Feld; null = vom Profilinhaber verborgen (für ihn selbst immer sichtbar) */
  achievements: AchievementBadge | null;
  /** nur für das eigene Profil: Abzeichen ist für andere verborgen */
  achievementsHidden: boolean;
  /** UPLOAD: Token des eigenen Profilfotos ('' = Emoji-Avatar aus der Auswahl) */
  avatarPhoto: string;
  /** ISLAACC: Organisationskonto ('' = Profil eines Charakters) */
  org: OrgKind;
}
export interface SocialPostView {
  id: number;
  handle: string;
  displayName: string;
  avatar: number;
  text: string;
  image: number;
  location: string;
  createdAt: string;
  likes: number;
  comments: number;
  liked: boolean;
  own: boolean;
  /** UPLOAD: Token des eigenen Fotos ('' = keins) */
  photo: string;
  /** UPLOAD: Foto vom Team gelöscht („Bild entfernt“) */
  photoRemoved: boolean;
  /** UPLOAD: Token des Profilfotos des Autors */
  avatarPhoto: string;
  /** ISLAACC: Beitrag eines Organisationskontos ('' = Charakter) */
  org: OrgKind;
}
export interface SocialCommentView {
  id: number;
  handle: string;
  displayName: string;
  avatar: number;
  /** UPLOAD: Token des Profilfotos */
  avatarPhoto: string;
  text: string;
  createdAt: string;
  own: boolean;
  canDelete: boolean;
}

/** ISLAACC: Art des Profils für die Anzeige (Abzeichen „Fraktion“/„Unternehmen“) */
export type OrgKind = '' | 'faction' | 'business';
const orgKind = (v: unknown): OrgKind => (v === 'faction' || v === 'business' ? v : '');

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
/** UPLOAD: Bild-Token aus einer Unterabfrage ('' = keins) */
const token = (v: unknown) => (typeof v === 'string' ? v : '');
/** Profil nicht (mehr) gesperrt – SQL-Bedingung für den Alias `pr` */
const NOT_BANNED = '(pr.`banned_until` IS NULL OR pr.`banned_until` <= NOW())';

interface OwnProfile {
  characterId: number;
  handle: string;
  displayName: string;
  bio: string;
  avatar: number;
  notify: boolean;
  /** Erfolge (ACH, V076): Abzeichen-Feld im Profil für andere sichtbar */
  showAchievements: boolean;
  handleChangedAt: Date | null;
  bannedUntil: Date | null;
  banReason: string;
  /** UPLOAD: Token des Profilfotos ('' = keins oder vom Team gelöscht) */
  avatarPhoto: string;
}

async function ownProfile(characterId: number): Promise<OwnProfile | null> {
  const [r] = await db().query(
    `SELECT \`character_id\`, \`handle\`, \`display_name\`, \`bio\`, \`avatar\`, \`notify\`, \`show_achievements\`, \`handle_changed_at\`, \`banned_until\`, \`ban_reason\`, ${AVATAR_PHOTO_SQL} AS \`avatar_token\` FROM \`social_profiles\` pr WHERE \`character_id\` = ? LIMIT 1`,
    [characterId],
  );
  if (!r) return null;
  return {
    characterId: num(r.character_id),
    handle: String(r.handle ?? ''),
    displayName: String(r.display_name ?? ''),
    bio: String(r.bio ?? ''),
    avatar: num(r.avatar),
    notify: num(r.notify) === 1,
    showAchievements: num(r.show_achievements) === 1,
    handleChangedAt: parseDbDate(r.handle_changed_at),
    bannedUntil: parseDbDate(r.banned_until),
    banReason: String(r.ban_reason ?? ''),
    avatarPhoto: token(r.avatar_token),
  };
}

const isBanned = (p: OwnProfile, now = Date.now()) => p.bannedUntil !== null && p.bannedUntil.getTime() > now;
const banText = (p: OwnProfile) =>
  `Dein IslaPic-Profil ist ${!p.bannedUntil || p.bannedUntil.getFullYear() >= 2099 ? 'dauerhaft' : `bis ${formatGermanDateTime(p.bannedUntil)}`} gesperrt${p.banReason ? ` (Grund: ${p.banReason})` : ''}.`;

async function profileIdByHandle(handle: string): Promise<{ id: number; accountId: number; banned: boolean } | null> {
  const [r] = await db().query('SELECT `character_id`, `account_id`, (`banned_until` IS NOT NULL AND `banned_until` > NOW()) AS `banned` FROM `social_profiles` WHERE `handle` = ? LIMIT 1', [handle]);
  return r ? { id: num(r.character_id), accountId: num(r.account_id), banned: num(r.banned) === 1 } : null;
}

/** Online-Charakter zu einer Charakter-ID (für Benachrichtigungen) */
function onlineCharacter(characterId: number): Character | undefined {
  for (const c of characters.values()) if (c.characterId === characterId && c.loaded) return c;
  return undefined;
}

/* ---------- Benachrichtigungen (gedrosselt) ---------- */

const throttle = new NotifyThrottle();

async function notifyActivity(recipientId: number, actorId: number, text: string): Promise<void> {
  if (recipientId === actorId) return;
  // ISLAACC 14.12.2026: Organisationskonten (negative ID) benachrichtigen alle, die gerade als dieses Konto handeln
  const targets = recipientId > 0 ? [onlineCharacter(recipientId)] : charactersActingAs(recipientId);
  const withTablet = targets.filter((t): t is Character => !!t && hasTablet(t));
  if (!withTablet.length) return;
  const [r] = await db().query('SELECT `notify` FROM `social_profiles` WHERE `character_id` = ? LIMIT 1', [recipientId]);
  if (!r || num(r.notify) !== 1) return;
  const extra = throttle.take(recipientId, notifyCooldownMs());
  if (extra === null) return;
  for (const target of withTablet) notify(target.player, 'blue', HEADER, extra > 0 ? `${text} (+${extra} weitere Aktivität${extra === 1 ? '' : 'en'})` : text, 8);
}

/** ISLAACC: Empfänger einer Team-Mitteilung zu einem Profil (Charakter bzw. alle, die als Organisationskonto handeln) */
const ownersOnline = (profileId: number): Character[] => (profileId > 0 ? [onlineCharacter(profileId)].filter((t): t is Character => !!t) : charactersActingAs(profileId));

/* ---------- Erfolge (ACH, docs/specs/ACH-erfolge-erweiterung.md) ---------- */

/**
 * Zustandswerte für die Erfolge: erhaltene Likes anderer auf nicht gelöschte eigene Beiträge und aktuelle Follower.
 * Als Zustand (nicht als Zähler), damit Entliken/erneut Liken bzw. Ent-/Neufolgen nichts hochtreibt.
 */
export async function socialAchievementStats(characterId: number): Promise<[AchievementStat, number][]> {
  const [r] = await db().query(
    'SELECT (SELECT COUNT(*) FROM `social_likes` l JOIN `social_posts` p ON p.`id` = l.`post_id` WHERE p.`character_id` = ? AND p.`deleted_at` IS NULL AND l.`character_id` <> ?) AS `likes`, (SELECT COUNT(*) FROM `social_follows` f WHERE f.`followee_id` = ?) AS `followers`',
    [characterId, characterId, characterId],
  );
  return [
    ['socialLikes', num(r?.likes)],
    ['socialFollowers', num(r?.followers)],
  ];
}

/** Nach neuem Like/Follow: Zustand des (online) Empfängers nachziehen; offline zieht der Lader beim nächsten Einloggen nach */
async function refreshSocialAchievements(characterId: number): Promise<void> {
  const target = onlineCharacter(characterId);
  if (!target) return;
  try {
    for (const [stat, value] of await socialAchievementStats(characterId)) setAchievementState(target, stat, value);
  } catch (e) {
    log.error(`IslaPic-Erfolge für Charakter ${characterId}`, e);
  }
}

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 10): socialAchievementStats zählt alle Likes aller Beiträge des Autors. Vorher
 * nach JEDEM neuen Like/Follow; ein beliebter Beitrag (viele Likes kurz hintereinander) löste je Like eine volle
 * Zählung aus. Jetzt gedrosselt je Empfänger: die erste Änderung sofort, weitere innerhalb von SOCIAL_REFRESH_MS
 * gebündelt zu EINEM Nachziehen am Ende des Fensters. Der Wert bleibt ein Zustand (exakt gezählt), nur höchstens
 * einmal je Fenster – ein Erfolg kann dadurch bis zu SOCIAL_REFRESH_MS später freigeschaltet werden.
 */
export const SOCIAL_REFRESH_MS = 30_000;
const socialRefresh = new Map<number, { last: number; timer: ReturnType<typeof setTimeout> | null }>();
function scheduleSocialRefresh(characterId: number, now = Date.now()): void {
  if (!(characterId > 0)) return; // ISLAACC: Organisationskonten haben keine Erfolge
  // alte, abgelaufene Einträge ohne Zeitgeber entfernen (Speicher bleibt klein)
  if (socialRefresh.size > 500) for (const [id, s] of socialRefresh) if (!s.timer && now - s.last >= SOCIAL_REFRESH_MS) socialRefresh.delete(id);
  const s = socialRefresh.get(characterId) ?? { last: 0, timer: null };
  socialRefresh.set(characterId, s);
  if (s.timer) return; // Nachziehen ist schon eingeplant
  const wait = s.last + SOCIAL_REFRESH_MS - now;
  if (wait <= 0) {
    s.last = now;
    void refreshSocialAchievements(characterId);
    return;
  }
  s.timer = setTimeout(() => {
    s.timer = null;
    s.last = Date.now();
    void refreshSocialAchievements(characterId);
  }, wait);
}

/* ---------- Lesen ---------- */

const POST_SELECT = `SELECT p.\`id\`, p.\`character_id\`, p.\`text\`, p.\`image\`, p.\`location\`, p.\`created_at\`, pr.\`handle\`, pr.\`display_name\`, pr.\`avatar\`,
  (SELECT COUNT(*) FROM \`social_likes\` l WHERE l.\`post_id\` = p.\`id\`) AS \`likes\`,
  (SELECT COUNT(*) FROM \`social_comments\` cm WHERE cm.\`post_id\` = p.\`id\` AND cm.\`deleted_at\` IS NULL) AS \`comments\`,
  EXISTS(SELECT 1 FROM \`social_likes\` l2 WHERE l2.\`post_id\` = p.\`id\` AND l2.\`character_id\` = ?) AS \`liked\`,
  p.\`upload_id\`, ${POST_PHOTO_SQL} AS \`photo_token\`, ${AVATAR_PHOTO_SQL} AS \`avatar_token\`, pr.\`owner_type\`
  FROM \`social_posts\` p JOIN \`social_profiles\` pr ON pr.\`character_id\` = p.\`character_id\``;

function toPost(r: Row, viewerId: number): SocialPostView {
  return {
    id: num(r.id),
    handle: String(r.handle ?? ''),
    displayName: String(r.display_name ?? ''),
    avatar: num(r.avatar),
    text: String(r.text ?? ''),
    image: num(r.image),
    location: String(r.location ?? ''),
    createdAt: when(r.created_at),
    likes: num(r.likes),
    comments: num(r.comments),
    liked: num(r.liked) === 1,
    own: num(r.character_id) === viewerId,
    // UPLOAD: Foto-Token; gesetzter Verweis ohne Token = vom Team gelöscht
    photo: token(r.photo_token),
    photoRemoved: num(r.upload_id) > 0 && !token(r.photo_token),
    avatarPhoto: token(r.avatar_token),
    org: orgKind(r.owner_type),
  };
}

export type FeedMode = 'following' | 'discover';
const isFeedMode = (v: string): v is FeedMode => v === 'following' || v === 'discover';

/** Feed bzw. Beiträge eines Profils (authorId), neueste zuerst; `beforeId` > 0 = ältere Seite */
export async function listPosts(viewerId: number, mode: FeedMode | 'profile', beforeId: number, authorId = 0): Promise<SocialPostView[]> {
  const where = ['p.`deleted_at` IS NULL', NOT_BANNED];
  const params: SqlParam[] = [viewerId];
  if (beforeId > 0) {
    where.push('p.`id` < ?');
    params.push(beforeId);
  }
  if (mode === 'following') {
    // Gesamtprüfung 13.12.2026 (Perf., Fund 10): vorher Semi-Join je Beitrag über idx_social_posts_feed rückwärts – wer
    // nur inaktiven Konten folgt, scannte bis zum Tabellenanfang. Jetzt erst die Gefolgten (PK von social_follows), dann
    // feste Autorenliste: Bereich je Autor über idx_social_posts_author_feed (character_id, deleted_at, id, V084).
    // Ergebnis gleich: eigene Beiträge und die der Gefolgten.
    const followees = await db().query('SELECT `followee_id` FROM `social_follows` WHERE `follower_id` = ?', [viewerId]);
    const authors = [viewerId, ...new Set(followees.map((f) => num(f.followee_id)).filter((id) => id !== viewerId))];
    where.push(`p.\`character_id\` IN (${authors.map(() => '?').join(', ')})`);
    params.push(...authors);
  } else if (mode === 'profile') {
    where.push('p.`character_id` = ?');
    params.push(authorId);
  }
  params.push(S_PAGE_SIZE.get());
  const rows = await db().query(`${POST_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.\`id\` DESC LIMIT ?`, params);
  return rows.map((r) => toPost(r, viewerId));
}

async function visiblePost(postId: number): Promise<{ id: number; authorId: number } | null> {
  const [r] = await db().query(`SELECT p.\`id\`, p.\`character_id\` FROM \`social_posts\` p JOIN \`social_profiles\` pr ON pr.\`character_id\` = p.\`character_id\` WHERE p.\`id\` = ? AND p.\`deleted_at\` IS NULL AND ${NOT_BANNED} LIMIT 1`, [postId]);
  return r ? { id: num(r.id), authorId: num(r.character_id) } : null;
}

export async function profileView(viewerId: number, handle: string): Promise<SocialProfileView | null> {
  const [r] = await db().query(
    `SELECT pr.\`character_id\`, pr.\`handle\`, pr.\`display_name\`, pr.\`bio\`, pr.\`avatar\`, pr.\`show_achievements\`, (pr.\`banned_until\` IS NOT NULL AND pr.\`banned_until\` > NOW()) AS \`banned\`,
      (SELECT COUNT(*) FROM \`social_follows\` f WHERE f.\`followee_id\` = pr.\`character_id\`) AS \`followers\`,
      (SELECT COUNT(*) FROM \`social_follows\` f WHERE f.\`follower_id\` = pr.\`character_id\`) AS \`following\`,
      (SELECT COUNT(*) FROM \`social_posts\` p WHERE p.\`character_id\` = pr.\`character_id\` AND p.\`deleted_at\` IS NULL) AS \`posts\`,
      EXISTS(SELECT 1 FROM \`social_follows\` f WHERE f.\`follower_id\` = ? AND f.\`followee_id\` = pr.\`character_id\`) AS \`is_following\`,
      ${AVATAR_PHOTO_SQL} AS \`avatar_token\`, pr.\`owner_type\`
     FROM \`social_profiles\` pr WHERE pr.\`handle\` = ? LIMIT 1`,
    [viewerId, handle],
  );
  if (!r) return null;
  const banned = num(r.banned) === 1;
  const isMe = num(r.character_id) === viewerId;
  const shown = num(r.show_achievements) === 1;
  // Erfolge (ACH): Abzeichen nur, wenn freigegeben (eigenes Profil immer); gesperrte Profile ohne Abzeichen
  const achievements = !banned && (shown || isMe) ? await achievementBadge(num(r.character_id)) : null;
  return {
    handle: String(r.handle ?? ''),
    displayName: String(r.display_name ?? ''),
    // gesperrte Profile: Bio ausgeblendet (kann der Grund der Sperre sein)
    bio: banned ? '' : String(r.bio ?? ''),
    avatar: num(r.avatar),
    followers: num(r.followers),
    following: num(r.following),
    posts: num(r.posts),
    isMe,
    isFollowing: num(r.is_following) === 1,
    banned,
    achievements,
    achievementsHidden: isMe && !shown,
    // gesperrte Profile: eigenes Profilfoto ausgeblendet (wie die Bio – kann der Sperrgrund sein)
    avatarPhoto: banned ? '' : token(r.avatar_token),
    org: orgKind(r.owner_type),
  };
}

export async function listComments(viewerId: number, postId: number): Promise<SocialCommentView[]> {
  const post = await visiblePost(postId);
  if (!post) return [];
  const rows = await db().query(
    `SELECT cm.\`id\`, cm.\`character_id\`, cm.\`text\`, cm.\`created_at\`, pr.\`handle\`, pr.\`display_name\`, pr.\`avatar\`, ${AVATAR_PHOTO_SQL} AS \`avatar_token\` FROM \`social_comments\` cm JOIN \`social_profiles\` pr ON pr.\`character_id\` = cm.\`character_id\`
     WHERE cm.\`post_id\` = ? AND cm.\`deleted_at\` IS NULL AND ${NOT_BANNED} ORDER BY cm.\`id\` DESC LIMIT ?`,
    [postId, SOCIAL_LIMITS.commentsShown],
  );
  return rows
    .map((r) => {
      const own = num(r.character_id) === viewerId;
      return {
        id: num(r.id),
        handle: String(r.handle ?? ''),
        displayName: String(r.display_name ?? ''),
        avatar: num(r.avatar),
        avatarPhoto: token(r.avatar_token),
        text: String(r.text ?? ''),
        createdAt: when(r.created_at),
        own,
        canDelete: own || post.authorId === viewerId,
      };
    })
    .reverse();
}

export interface SocialActivity {
  kind: 'like' | 'comment' | 'follow';
  handle: string;
  displayName: string;
  avatar: number;
  /** UPLOAD: Token des Profilfotos */
  avatarPhoto: string;
  postId: number;
  text: string;
  createdAt: string;
}

/** Aktivität auf eigene Beiträge/das eigene Profil (letzte 14 Tage, höchstens 30) */
export async function listActivity(characterId: number): Promise<SocialActivity[]> {
  const days = SOCIAL_LIMITS.activityDays;
  const rows = await db().query(
    `SELECT a.\`kind\`, a.\`actor\`, a.\`post_id\`, a.\`text\`, a.\`created_at\`, pr.\`handle\`, pr.\`display_name\`, pr.\`avatar\`, ${AVATAR_PHOTO_SQL} AS \`avatar_token\` FROM (
       SELECT 'like' AS \`kind\`, l.\`character_id\` AS \`actor\`, l.\`post_id\`, '' AS \`text\`, l.\`created_at\` FROM \`social_likes\` l JOIN \`social_posts\` p ON p.\`id\` = l.\`post_id\`
         WHERE p.\`character_id\` = ? AND p.\`deleted_at\` IS NULL AND l.\`character_id\` <> ? AND l.\`created_at\` > DATE_SUB(NOW(), INTERVAL ? DAY)
       UNION ALL
       SELECT 'comment', cm.\`character_id\`, cm.\`post_id\`, cm.\`text\`, cm.\`created_at\` FROM \`social_comments\` cm JOIN \`social_posts\` p ON p.\`id\` = cm.\`post_id\`
         WHERE p.\`character_id\` = ? AND p.\`deleted_at\` IS NULL AND cm.\`deleted_at\` IS NULL AND cm.\`character_id\` <> ? AND cm.\`created_at\` > DATE_SUB(NOW(), INTERVAL ? DAY)
       UNION ALL
       SELECT 'follow', f.\`follower_id\`, 0, '', f.\`created_at\` FROM \`social_follows\` f WHERE f.\`followee_id\` = ? AND f.\`created_at\` > DATE_SUB(NOW(), INTERVAL ? DAY)
     ) a JOIN \`social_profiles\` pr ON pr.\`character_id\` = a.\`actor\` WHERE ${NOT_BANNED} ORDER BY a.\`created_at\` DESC LIMIT ?`,
    [characterId, characterId, days, characterId, characterId, days, characterId, days, SOCIAL_LIMITS.activityShown],
  );
  return rows.map((r) => {
    const kind = String(r.kind);
    return {
      kind: kind === 'comment' || kind === 'follow' ? kind : 'like',
      handle: String(r.handle ?? ''),
      displayName: String(r.display_name ?? ''),
      avatar: num(r.avatar),
      avatarPhoto: token(r.avatar_token),
      postId: num(r.post_id),
      text: String(r.text ?? ''),
      createdAt: when(r.created_at),
    };
  });
}

/* ---------- Schreiben ---------- */

const postCooldown = new Cooldown();
const commentCooldown = new Cooldown();
const reportTimes = new Map<number, number[]>();

export function clearSocialState(): void {
  postCooldown.clear();
  commentCooldown.clear();
  reportTimes.clear();
  throttle.clear();
  for (const s of socialRefresh.values()) if (s.timer) clearTimeout(s.timer);
  socialRefresh.clear();
}

type Result = string | null;

/** Profil anlegen oder ändern */
/** `showAchievements` (ACH, V076): Abzeichen-Feld der Erfolge für andere sichtbar (Standard an) */
/**
 * UPLOAD 14.12.2026: `avatarToken` – null = Profilfoto unverändert, '' = kein Foto (Emoji-Avatar), sonst Token eines
 * eigenen Uploads (Zweck social_avatar). Wird vor jeder Änderung geprüft; gespeichert nach dem Profil.
 */
export async function saveProfile(c: Character, handleRaw: string, nameRaw: string, bioRaw: string, avatar: number, notifyOn: boolean, showAchievements = true, avatarToken: string | null = null): Promise<Result> {
  const showAch = showAchievements ? 1 : 0;
  const input = validateProfile(handleRaw, nameRaw, bioRaw, avatar, notifyOn);
  if (typeof input === 'string') return input;
  const photo = avatarToken === null ? null : await resolveAvatarPhoto(c, avatarToken);
  if (photo && 'error' in photo) return photo.error;
  // ISLAACC 14.12.2026: als Organisationskonto wird dessen Profil bearbeitet (Zugriff vorher in withTablet geprüft)
  const pid = actingId(c);
  const savePhoto = async () => {
    if (photo) await db().execute('UPDATE `social_profiles` SET `avatar_upload_id` = ? WHERE `character_id` = ?', [photo.id, pid]);
  };
  const existing = await ownProfile(pid);
  if (!existing && pid !== c.characterId) return 'Das Konto existiert nicht mehr.';
  if (!existing) {
    const res = await db().execute(
      'INSERT IGNORE INTO `social_profiles` (`character_id`, `account_id`, `handle`, `display_name`, `bio`, `avatar`, `notify`, `show_achievements`, `created_at`, `handle_changed_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())',
      [c.characterId, c.accountId, input.handle, input.displayName, input.bio, input.avatar, input.notify ? 1 : 0, showAch],
    );
    // Profil existiert nicht (oben geprüft, Events je Spieler nacheinander) → 0 Zeilen = Handle vergeben
    if (res.affectedRows === 0) return `Der Name @${input.handle} ist schon vergeben.`;
    await savePhoto();
    return null;
  }
  if (isBanned(existing)) return banText(existing);
  const handleChanged = input.handle !== existing.handle.toLowerCase();
  if (handleChanged) {
    const days = S_HANDLE_DAYS.get();
    if (days > 0 && existing.handleChangedAt && existing.handleChangedAt.getTime() + days * 86_400_000 > Date.now()) {
      return `Den Namen (@) kannst du nur alle ${days} Tage ändern – wieder ab ${formatGermanDateTime(new Date(existing.handleChangedAt.getTime() + days * 86_400_000))}.`;
    }
    // UPDATE IGNORE: bei vergebenem Handle (UNIQUE) wird die Zeile übersprungen → 0 Zeilen
    const res = await db().execute(
      'UPDATE IGNORE `social_profiles` SET `handle` = ?, `display_name` = ?, `bio` = ?, `avatar` = ?, `notify` = ?, `show_achievements` = ?, `updated_at` = NOW(), `handle_changed_at` = NOW() WHERE `character_id` = ?',
      [input.handle, input.displayName, input.bio, input.avatar, input.notify ? 1 : 0, showAch, pid],
    );
    if (res.affectedRows === 0) return `Der Name @${input.handle} ist schon vergeben.`;
    await savePhoto();
    return null;
  }
  await db().execute('UPDATE `social_profiles` SET `display_name` = ?, `bio` = ?, `avatar` = ?, `notify` = ?, `show_achievements` = ?, `updated_at` = NOW() WHERE `character_id` = ?', [
    input.displayName,
    input.bio,
    input.avatar,
    input.notify ? 1 : 0,
    showAch,
    pid,
  ]);
  await savePhoto();
  return null;
}

/** Eigenes, nicht gesperrtes Profil oder Fehlertext */
async function activeProfile(c: Character): Promise<OwnProfile | string> {
  const me = await ownProfile(actingId(c)); // ISLAACC: Profil, in dessen Namen gehandelt wird
  if (!me) return 'Lege zuerst dein IslaPic-Profil an.';
  if (isBanned(me)) return banText(me);
  return me;
}

/** Beitrag veröffentlichen. Abstand wird vor dem ersten await reserviert und bei Ablehnung/Fehler zurückgesetzt. */
/** UPLOAD 14.12.2026: `photoToken` = eigenes hochgeladenes Foto (Zweck social_post), '' = ohne */
export async function createPost(c: Character, textRaw: string, image: number, zone: string, street: string, withLocation: boolean, photoToken = ''): Promise<{ error: string } | { id: number }> {
  const input = validatePost(textRaw, image, S_POST_MAX.get(), photoToken !== '');
  if (typeof input === 'string') return { error: input };
  // ISLAACC 14.12.2026: Abstand je ECHTEM Charakter (Kontowechsel umgeht ihn nicht), Tageslimit je Profil (Autor)
  const cid = c.characterId;
  const author = actingId(c);
  const wait = postCooldown.left(cid, postCooldownMs());
  if (wait > 0) return { error: `Bitte warte noch ${wait} Sekunden bis zum nächsten Beitrag.` };
  const restore = postCooldown.reserve(cid, postCooldownMs());
  try {
    const me = await activeProfile(c);
    if (typeof me === 'string') {
      restore();
      return { error: me };
    }
    const [cnt] = await db().query('SELECT COUNT(*) AS `n` FROM `social_posts` WHERE `character_id` = ? AND `created_at` > DATE_SUB(NOW(), INTERVAL 1 DAY)', [author]);
    const perDay = S_POSTS_PER_DAY.get();
    if (num(cnt?.n) >= perDay) {
      restore();
      return { error: `Du hast in den letzten 24 Stunden schon ${perDay} Beiträge veröffentlicht.` };
    }
    // UPLOAD: nur eigenes, nicht gelöschtes Foto
    const photo = await resolvePostPhoto(c, photoToken);
    if ('error' in photo) {
      restore();
      return { error: photo.error };
    }
    const location = withLocation ? locationTag(zone, street) : '';
    // ISLAACC: actor_character_id = echter Charakter hinter einem Beitrag eines Organisationskontos (Audit, Moderation)
    const res = await db().execute('INSERT INTO `social_posts` (`character_id`, `text`, `image`, `location`, `created_at`, `upload_id`, `actor_character_id`) VALUES (?, ?, ?, ?, NOW(), ?, ?)', [
      author,
      input.text,
      input.image,
      location,
      photo.id,
      author === cid ? null : cid,
    ]);
    if (author === cid) trackAchievement(c, 'socialPosts'); // Erfolge (ACH): nur gespeicherte, eigene Beiträge
    return { id: res.insertId };
  } catch (e) {
    restore();
    throw e;
  }
}

export async function deleteOwnPost(c: Character, postId: number): Promise<Result> {
  // ISLAACC: Beitrag des aktiven Kontos; deleted_by = echter Charakter (Nachweis)
  const res = await db().execute('UPDATE `social_posts` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `character_id` = ? AND `deleted_at` IS NULL', [c.characterId, postId, actingId(c)]);
  return res.affectedRows > 0 ? null : 'Beitrag nicht gefunden oder bereits gelöscht.';
}

export async function setLike(c: Character, postId: number, liked: boolean): Promise<Result> {
  const pid = actingId(c); // ISLAACC: Like im Namen des aktiven Kontos
  if (!liked) {
    await db().execute('DELETE FROM `social_likes` WHERE `post_id` = ? AND `character_id` = ?', [postId, pid]);
    return null;
  }
  const me = await activeProfile(c);
  if (typeof me === 'string') return me;
  const post = await visiblePost(postId);
  if (!post) return 'Beitrag nicht gefunden.';
  const res = await db().execute('INSERT IGNORE INTO `social_likes` (`post_id`, `character_id`, `created_at`) VALUES (?, ?, NOW())', [postId, pid]);
  if (res.affectedRows > 0) {
    await notifyActivity(post.authorId, pid, `@${me.handle} gefällt dein Beitrag.`);
    if (post.authorId !== pid) scheduleSocialRefresh(post.authorId); // Erfolge (ACH), gedrosselt (Gesamtprüfung 13.12.2026)
  }
  return null;
}

export async function addComment(c: Character, postId: number, textRaw: string): Promise<Result> {
  const input = validateComment(textRaw, S_COMMENT_MAX.get());
  if (typeof input === 'string') return input;
  const cid = c.characterId;
  const wait = commentCooldown.left(cid, commentCooldownMs());
  if (wait > 0) return `Bitte warte noch ${wait} Sekunden bis zum nächsten Kommentar.`;
  const restore = commentCooldown.reserve(cid, commentCooldownMs());
  try {
    const me = await activeProfile(c);
    if (typeof me === 'string') {
      restore();
      return me;
    }
    const post = await visiblePost(postId);
    if (!post) {
      restore();
      return 'Beitrag nicht gefunden.';
    }
    // ISLAACC: Kommentar im Namen des aktiven Kontos, actor_character_id = echter Charakter (nur bei Organisationskonten)
    const pid = actingId(c);
    await db().execute('INSERT INTO `social_comments` (`post_id`, `character_id`, `text`, `created_at`, `actor_character_id`) VALUES (?, ?, ?, NOW(), ?)', [postId, pid, input.text, pid === cid ? null : cid]);
    await notifyActivity(post.authorId, pid, `@${me.handle} hat deinen Beitrag kommentiert.`);
    return null;
  } catch (e) {
    restore();
    throw e;
  }
}

/** Eigenen Kommentar oder Kommentar unter eigenem Beitrag löschen; liefert die Beitrags-ID oder einen Fehlertext */
export async function deleteComment(c: Character, commentId: number): Promise<{ error: string } | { postId: number }> {
  const [r] = await db().query(
    'SELECT cm.`post_id`, cm.`character_id`, p.`character_id` AS `post_author` FROM `social_comments` cm JOIN `social_posts` p ON p.`id` = cm.`post_id` WHERE cm.`id` = ? AND cm.`deleted_at` IS NULL LIMIT 1',
    [commentId],
  );
  const pid = actingId(c); // ISLAACC: eigene Kommentare/Beiträge des aktiven Kontos
  if (!r || (num(r.character_id) !== pid && num(r.post_author) !== pid)) return { error: 'Kommentar nicht gefunden oder bereits gelöscht.' };
  const res = await db().execute('UPDATE `social_comments` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `deleted_at` IS NULL', [c.characterId, commentId]);
  return res.affectedRows > 0 ? { postId: num(r.post_id) } : { error: 'Kommentar nicht gefunden oder bereits gelöscht.' };
}

export async function setFollow(c: Character, handleRaw: string, follow: boolean): Promise<Result> {
  const h = validateHandle(handleRaw);
  if ('error' in h) return 'Profil nicht gefunden.';
  const target = await profileIdByHandle(h.handle);
  if (!target) return 'Profil nicht gefunden.';
  const pid = actingId(c); // ISLAACC: Folgen im Namen des aktiven Kontos
  if (target.id === pid) return 'Du kannst dir nicht selbst folgen.';
  if (!follow) {
    await db().execute('DELETE FROM `social_follows` WHERE `follower_id` = ? AND `followee_id` = ?', [pid, target.id]);
    return null;
  }
  const me = await activeProfile(c);
  if (typeof me === 'string') return me;
  if (target.banned) return 'Diesem Profil kann gerade nicht gefolgt werden.';
  const res = await db().execute('INSERT IGNORE INTO `social_follows` (`follower_id`, `followee_id`, `created_at`) VALUES (?, ?, NOW())', [pid, target.id]);
  if (res.affectedRows > 0) {
    await notifyActivity(target.id, pid, `@${me.handle} folgt dir jetzt.`);
    scheduleSocialRefresh(target.id); // Erfolge (ACH), gedrosselt (Gesamtprüfung 13.12.2026)
  }
  return null;
}

export type ReportKind = 'post' | 'comment' | 'profile';
const isReportKind = (v: string): v is ReportKind => v === 'post' || v === 'comment' || v === 'profile';

/** Ziel einer Meldung auflösen: Ziel-ID (Profil: Charakter-ID) und Autor; null = nicht gefunden */
async function resolveTarget(kind: ReportKind, idOrHandle: string): Promise<{ targetId: number; authorId: number; accountId: number; preview: string; actorId?: number } | null> {
  if (kind === 'profile') {
    const h = validateHandle(idOrHandle);
    if ('error' in h) return null;
    const [r] = await db().query('SELECT `character_id`, `account_id`, `handle` FROM `social_profiles` WHERE `handle` = ? LIMIT 1', [h.handle]);
    return r ? { targetId: num(r.character_id), authorId: num(r.character_id), accountId: num(r.account_id), preview: `@${String(r.handle)}` } : null;
  }
  const id = Number(idOrHandle);
  if (!Number.isInteger(id) || id < 1) return null;
  const table = kind === 'post' ? '`social_posts`' : '`social_comments`';
  // ISLAACC: actor_character_id = echter Charakter hinter Inhalten eines Organisationskontos
  const [r] = await db().query(`SELECT t.\`id\`, t.\`character_id\`, t.\`text\`, pr.\`account_id\`, t.\`actor_character_id\` FROM ${table} t JOIN \`social_profiles\` pr ON pr.\`character_id\` = t.\`character_id\` WHERE t.\`id\` = ? AND t.\`deleted_at\` IS NULL LIMIT 1`, [id]);
  return r ? { targetId: num(r.id), authorId: num(r.character_id), accountId: num(r.account_id), preview: String(r.text ?? '').slice(0, 80), actorId: num(r.actor_character_id) } : null;
}

export async function report(c: Character, kindRaw: string, idOrHandle: string, reasonRaw: string, now = Date.now()): Promise<Result> {
  if (!isReportKind(kindRaw)) return 'Unbekannte Meldung.';
  const reason = validateReason(reasonRaw);
  if (typeof reason === 'string') return reason;
  const recent = (reportTimes.get(c.characterId) ?? []).filter((t) => t + REPORT_WINDOW_MS > now);
  if (recent.length >= S_REPORTS.get()) return 'Du hast in kurzer Zeit zu viele Meldungen abgegeben. Bitte warte etwas.';
  const target = await resolveTarget(kindRaw, idOrHandle);
  if (!target) return 'Nicht gefunden oder bereits gelöscht.';
  if (target.authorId === c.characterId || target.authorId === actingId(c)) return 'Eigene Inhalte kannst du nicht melden.';
  const res = await db().execute(
    'INSERT IGNORE INTO `social_reports` (`kind`, `target_id`, `reporter_character_id`, `reporter_account_id`, `reason`, `status`, `created_at`) VALUES (?, ?, ?, ?, ?, \'open\', NOW())',
    [kindRaw, target.targetId, c.characterId, c.accountId, reason.reason],
  );
  if (res.affectedRows === 0) return 'Das hast du bereits gemeldet.';
  reportTimes.set(c.characterId, [...recent, now]);
  const label = kindRaw === 'post' ? 'Beitrag' : kindRaw === 'comment' ? 'Kommentar' : 'Profil';
  for (const t of characters.values()) {
    if (t.loaded && t.toggleChat && can(t.player, SOCIAL_RIGHTS.moderate)) notify(t.player, 'orange', HEADER, `Neue Meldung (${label}): ${reason.reason} – Tablet › IslaPic › Team`, 10);
  }
  return null;
}

/* ---------- Team ---------- */

export interface SocialReportGroup {
  kind: ReportKind;
  targetId: number;
  count: number;
  reasons: string[];
  lastAt: string;
  /** Inhalt (Beitrags-/Kommentartext bzw. Bio) und Autor; leer, wenn inzwischen gelöscht */
  handle: string;
  text: string;
  image: number;
  /** UPLOAD: Token des Fotos (Beitrag) bzw. Profilfotos (Profil); '' = keins */
  photo: string;
  gone: boolean;
  /** ISLAACC: Organisationskonto ('' = Charakter) und bei Beiträgen/Kommentaren der echte Verfasser („Name #ID“) */
  org: OrgKind;
  actor: string;
}

export async function listReports(): Promise<SocialReportGroup[]> {
  const groups = await db().query(
    "SELECT `kind`, `target_id`, COUNT(*) AS `n`, MAX(`created_at`) AS `last` FROM `social_reports` WHERE `status` = 'open' GROUP BY `kind`, `target_id` ORDER BY `n` DESC, `last` DESC LIMIT ?",
    [SOCIAL_LIMITS.reportsShown],
  );
  const out: SocialReportGroup[] = [];
  for (const g of groups) {
    const kind = String(g.kind) as ReportKind;
    const targetId = num(g.target_id);
    const reasons = await db().query("SELECT `reason` FROM `social_reports` WHERE `kind` = ? AND `target_id` = ? AND `status` = 'open' ORDER BY `id` DESC LIMIT 5", [kind, targetId]);
    let content: Row | undefined;
    // UPLOAD: Foto bzw. Profilfoto mitsenden, damit das Team das gemeldete Bild sieht (und löschen kann)
    if (kind === 'profile') [content] = await db().query(`SELECT \`handle\`, \`bio\` AS \`text\`, 0 AS \`image\`, ${AVATAR_PHOTO_SQL} AS \`photo\`, pr.\`owner_type\` FROM \`social_profiles\` pr WHERE \`character_id\` = ? LIMIT 1`, [targetId]);
    else {
      const table = kind === 'post' ? '`social_posts`' : '`social_comments`';
      const image = kind === 'post' ? 't.`image`' : '0';
      const photo = kind === 'post' ? POST_PHOTO_SQL.replace('p.`upload_id`', 't.`upload_id`') : "''";
      [content] = await db().query(`SELECT pr.\`handle\`, t.\`text\`, ${image} AS \`image\`, ${photo} AS \`photo\`, pr.\`owner_type\`, t.\`actor_character_id\` FROM ${table} t JOIN \`social_profiles\` pr ON pr.\`character_id\` = t.\`character_id\` WHERE t.\`id\` = ? AND t.\`deleted_at\` IS NULL LIMIT 1`, [targetId]);
    }
    const actor = content && num(content.actor_character_id) > 0 ? await actorInfo(num(content.actor_character_id)) : null;
    out.push({
      kind,
      targetId,
      count: num(g.n),
      reasons: reasons.map((r) => String(r.reason ?? '')),
      lastAt: when(g.last),
      handle: String(content?.handle ?? ''),
      text: String(content?.text ?? ''),
      image: num(content?.image),
      photo: token(content?.photo),
      gone: !content,
      org: orgKind(content?.owner_type),
      actor: actor ? `${actor.name} #${actor.id}` : '',
    });
  }
  return out;
}

async function closeReports(p: IvPlayer, kind: ReportKind, targetId: number, status: 'done' | 'dismissed'): Promise<number> {
  const res = await db().execute("UPDATE `social_reports` SET `status` = ?, `handled_by` = ?, `handled_at` = NOW() WHERE `kind` = ? AND `target_id` = ? AND `status` = 'open'", [
    status,
    p.accountId ?? 0,
    kind,
    targetId,
  ]);
  return res.affectedRows;
}

/** ISLAACC: echter Charakter hinter einem Inhalt eines Organisationskontos (Name, Account) */
async function actorInfo(characterId: number | undefined): Promise<{ id: number; accountId: number; name: string } | null> {
  if (!characterId || characterId <= 0) return null;
  const [r] = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  return r ? { id: num(r.id), accountId: num(r.account_id), name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() } : { id: characterId, accountId: 0, name: `#${characterId}` };
}

const modName = (p: IvPlayer, c: Character) => `${c.firstname} ${c.lastname}(${p.accountName ?? ''})`;

/** Beitrag/Kommentar durch das Team löschen (Recht social.moderate) */
export async function moderateDelete(p: IvPlayer, c: Character, kindRaw: string, id: number, reasonRaw: string): Promise<Result> {
  if (!can(p, SOCIAL_RIGHTS.moderate)) return 'Keine Berechtigung';
  if (kindRaw !== 'post' && kindRaw !== 'comment') return 'Unbekannte Aktion.';
  const reason = validateReason(reasonRaw);
  if (typeof reason === 'string') return reason;
  const target = await resolveTarget(kindRaw, String(id));
  if (!target) return 'Nicht gefunden oder bereits gelöscht.';
  const table = kindRaw === 'post' ? '`social_posts`' : '`social_comments`';
  const res = await db().execute(`UPDATE ${table} SET \`deleted_at\` = NOW(), \`deleted_by\` = ?, \`delete_reason\` = ? WHERE \`id\` = ? AND \`deleted_at\` IS NULL`, [p.accountId ?? 0, reason.reason, id]);
  if (res.affectedRows === 0) return 'Wurde inzwischen gelöscht.';
  await closeReports(p, kindRaw, id, 'done');
  const label = kindRaw === 'post' ? 'Beitrag' : 'Kommentar';
  // ISLAACC: bei Organisationskonten nennt das Admin-Log den echten Verfasser und dessen Account
  const actor = target.authorId < 0 ? await actorInfo(target.actorId) : null;
  const via = actor ? ` (Organisationskonto, verfasst von ${actor.name} #${actor.id})` : '';
  logAdmin(p, 'IslaPic', `${modName(p, c)} hat den ${label} #${id}${via} gelöscht. Grund: ${reason.reason}`, false, { targetAccount: actor?.accountId || target.accountId, before: target.preview });
  const owners = ownersOnline(target.authorId);
  if (actor) {
    const writer = onlineCharacter(actor.id);
    if (writer && !owners.includes(writer)) owners.push(writer);
  }
  for (const owner of owners) notify(owner.player, 'orange', HEADER, `Dein ${label} wurde vom Team entfernt. Grund: ${reason.reason}`, 20);
  return null;
}

/** Profil sperren (days 0 = dauerhaft) bzw. entsperren (Recht social.ban) */
export async function moderateBan(p: IvPlayer, c: Character, handleRaw: string, ban: boolean, days: number, reasonRaw: string): Promise<Result> {
  if (!can(p, SOCIAL_RIGHTS.ban)) return 'Keine Berechtigung';
  const reason = validateReason(reasonRaw);
  if (typeof reason === 'string') return reason;
  const h = validateHandle(handleRaw);
  if ('error' in h) return 'Profil nicht gefunden.';
  const target = await profileIdByHandle(h.handle);
  if (!target) return 'Profil nicht gefunden.';
  if (!ban) {
    if (!target.banned) return 'Das Profil ist nicht gesperrt.';
    await db().execute('UPDATE `social_profiles` SET `banned_until` = NULL, `ban_reason` = NULL, `banned_by` = ? WHERE `character_id` = ?', [p.accountId ?? 0, target.id]);
    logAdmin(p, 'IslaPic', `${modName(p, c)} hat das Profil @${h.handle} entsperrt. Grund: ${reason.reason}`, false, { targetAccount: target.accountId, before: 'gesperrt', after: 'frei' });
    for (const owner of ownersOnline(target.id)) notify(owner.player, 'green', HEADER, 'Dein IslaPic-Profil wurde vom Team entsperrt.', 15);
    return null;
  }
  const maxDays = S_BAN_MAX_DAYS.get();
  if (!Number.isInteger(days) || days < 0 || days > maxDays) return `Dauer: 1–${maxDays} Tage oder 0 für dauerhaft.`;
  if (days === 0) {
    await db().execute('UPDATE `social_profiles` SET `banned_until` = ?, `ban_reason` = ?, `banned_by` = ? WHERE `character_id` = ?', [PERMANENT, reason.reason, p.accountId ?? 0, target.id]);
  } else {
    await db().execute('UPDATE `social_profiles` SET `banned_until` = DATE_ADD(NOW(), INTERVAL ? DAY), `ban_reason` = ?, `banned_by` = ? WHERE `character_id` = ?', [days, reason.reason, p.accountId ?? 0, target.id]);
  }
  await closeReports(p, 'profile', target.id, 'done');
  const span = days === 0 ? 'dauerhaft' : `für ${days} Tag${days === 1 ? '' : 'e'}`;
  logAdmin(p, 'IslaPic', `${modName(p, c)} hat das Profil @${h.handle} ${span} gesperrt. Grund: ${reason.reason}`, false, { targetAccount: target.accountId, after: { days, reason: reason.reason } });
  for (const owner of ownersOnline(target.id)) notify(owner.player, 'red', HEADER, `Dein IslaPic-Profil wurde vom Team ${span} gesperrt. Grund: ${reason.reason}`, 20);
  return null;
}

/** Offene Meldungen zu einem Ziel verwerfen (Recht social.moderate) */
export async function dismissReports(p: IvPlayer, c: Character, kindRaw: string, targetId: number): Promise<Result> {
  if (!can(p, SOCIAL_RIGHTS.moderate)) return 'Keine Berechtigung';
  if (!isReportKind(kindRaw)) return 'Unbekannte Meldung.';
  const n = await closeReports(p, kindRaw, targetId, 'dismissed');
  if (n === 0) return 'Keine offenen Meldungen mehr.';
  logAdmin(p, 'IslaPic', `${modName(p, c)} hat ${n} Meldung(en) zu ${kindRaw} #${targetId} verworfen.`);
  return null;
}

/* ---------- Suche (ISLAACC 14.12.2026) ---------- */

export interface SocialSearchResult {
  handle: string;
  displayName: string;
  avatar: number;
  avatarPhoto: string;
  org: OrgKind;
  isMe: boolean;
  isFollowing: boolean;
}

const SEARCH_SELECT = `SELECT pr.\`character_id\`, pr.\`handle\`, pr.\`display_name\`, pr.\`avatar\`, pr.\`owner_type\`, ${AVATAR_PHOTO_SQL} AS \`avatar_token\`,
  EXISTS(SELECT 1 FROM \`social_follows\` f WHERE f.\`follower_id\` = ? AND f.\`followee_id\` = pr.\`character_id\`) AS \`is_following\`
  FROM \`social_profiles\` pr WHERE pr.\`deleted_at\` IS NULL AND ${NOT_BANNED}`;

/**
 * Profile nach Handle und Anzeigename suchen (mind. 2 Zeichen). Zwei Stufen, damit die Indizes greifen:
 * 1. Präfix von Handle (uq_social_handle) oder Anzeigename (idx_social_profiles_name, V096) – Bereichssuche.
 * 2. Nur wenn noch Plätze frei sind: Wortanfang mitten im Namen („Max“ findet „Big Max“) bzw. Handle-Teil nach „.“/„_“
 *    – nicht indexierbar, durch LIMIT begrenzt (Tabelle = Zahl der Profile).
 * Gesperrte Profile und aufgelöste Organisationskonten erscheinen nicht. Treffer: exakter Handle, Handle-Präfix, Rest.
 */
export async function searchProfiles(viewerId: number, raw: string): Promise<SocialSearchResult[] | string> {
  const t = searchTerm(raw);
  if ('error' in t) return t.error;
  const like = escapeLike(t.term);
  const handleTerm = t.term.toLowerCase();
  const rows = await db().query(
    `(${SEARCH_SELECT} AND pr.\`handle\` LIKE ? LIMIT ?) UNION (${SEARCH_SELECT} AND pr.\`display_name\` LIKE ? LIMIT ?)`,
    [viewerId, `${like}%`, SEARCH_LIMIT, viewerId, `${like}%`, SEARCH_LIMIT],
  );
  const seen = new Set(rows.map((r) => num(r.character_id)));
  if (seen.size < SEARCH_LIMIT) {
    const more = await db().query(`${SEARCH_SELECT} AND (pr.\`display_name\` LIKE ? OR pr.\`handle\` LIKE ? OR pr.\`handle\` LIKE ?) LIMIT ?`, [
      viewerId,
      `% ${like}%`,
      `%.${like}%`,
      `%\\_${like}%`,
      SEARCH_LIMIT,
    ]);
    for (const r of more) {
      if (seen.has(num(r.character_id))) continue;
      seen.add(num(r.character_id));
      rows.push(r);
    }
  }
  const rank = (h: string) => (h === handleTerm ? 0 : h.startsWith(handleTerm) ? 1 : 2);
  return rows
    .map((r) => ({
      handle: String(r.handle ?? ''),
      displayName: String(r.display_name ?? ''),
      avatar: num(r.avatar),
      avatarPhoto: token(r.avatar_token),
      org: orgKind(r.owner_type),
      isMe: num(r.character_id) === viewerId,
      isFollowing: num(r.is_following) === 1,
    }))
    .sort((a, b) => rank(a.handle.toLowerCase()) - rank(b.handle.toLowerCase()) || a.handle.localeCompare(b.handle))
    .slice(0, SEARCH_LIMIT);
}

/* ---------- Senden ---------- */

export async function meInfo(p: IvPlayer, c: Character) {
  // ISLAACC 14.12.2026: „me“ = aktives Konto; accounts = alle Konten mit Zugriff (eigenes zuerst), acting = Organisation
  const org = actingOrg(c);
  const me = await ownProfile(actingId(c));
  const own = org ? await ownProfile(c.characterId) : me;
  return {
    profile: me ? { handle: me.handle, displayName: me.displayName, bio: me.bio, avatar: me.avatar, avatarPhoto: me.avatarPhoto, notify: me.notify, showAchievements: me.showAchievements } : null,
    banned: me && isBanned(me) ? banText(me) : '',
    limits: {
      postMax: S_POST_MAX.get(),
      commentMax: S_COMMENT_MAX.get(),
      bioMax: SOCIAL_LIMITS.bioMax,
      nameMin: SOCIAL_LIMITS.nameMin,
      nameMax: SOCIAL_LIMITS.nameMax,
      handleMin: SOCIAL_LIMITS.handleMin,
      handleMax: SOCIAL_LIMITS.handleMax,
      reasonMax: SOCIAL_LIMITS.reasonMax,
      banMaxDays: S_BAN_MAX_DAYS.get(),
    },
    imageCount: SOCIAL_IMAGE_COUNT,
    avatarCount: SOCIAL_AVATAR_COUNT,
    canModerate: can(p, SOCIAL_RIGHTS.moderate),
    canBan: can(p, SOCIAL_RIGHTS.ban),
    // UPLOAD 14.12.2026: eigene Fotos (Verfügbarkeit, Grenzen, https-Basis der Bildadressen) und Team-Recht „Bild löschen“
    upload: uploadClientInfo(),
    canDeletePhotos: can(p, UPLOAD_RIGHTS.delete),
    accounts: await accountsFor(c, own?.handle ?? ''),
    acting: org ? { kind: org.type, handle: org.handle } : null,
  };
}

const send = (p: IvPlayer, window: string, data: unknown) => p.triggerEvent('laptop_social_setData', window, JSON.stringify(data));

async function sendMe(p: IvPlayer, c: Character): Promise<void> {
  send(p, 'me', await meInfo(p, c));
}
async function sendFeed(p: IvPlayer, c: Character, mode: FeedMode, beforeId = 0): Promise<void> {
  send(p, 'feed', { mode, append: beforeId > 0, posts: await listPosts(actingId(c), mode, beforeId), pageSize: S_PAGE_SIZE.get() });
}
async function sendProfile(p: IvPlayer, c: Character, handle: string, beforeId = 0): Promise<void> {
  const h = validateHandle(handle);
  const view = 'error' in h ? null : await profileView(actingId(c), h.handle);
  if (!view) {
    notify(p, 'red', HEADER, 'Profil nicht gefunden.');
    return;
  }
  const target = await profileIdByHandle(view.handle);
  const posts = target && !view.banned ? await listPosts(actingId(c), 'profile', beforeId, target.id) : [];
  send(p, 'profile', { profile: view, posts, append: beforeId > 0, pageSize: S_PAGE_SIZE.get() });
}
async function sendComments(p: IvPlayer, c: Character, postId: number): Promise<void> {
  send(p, 'comments', { postId, comments: await listComments(actingId(c), postId) });
}

/* ---------- Registrierung ---------- */

const ID = arg.int(1, 4_294_967_295);
/** UPLOAD: Profilfoto im Event nicht mitgeschickt → unverändert lassen */
const UNCHANGED = '\u0000';

export function registerLaptopSocial(): void {
  addAchievementStateLoader('islapic', socialAchievementStats); // Erfolge (ACH): Likes/Follower beim Einloggen nachziehen
  registerSocialAccounts(); // ISLAACC 14.12.2026: Organisationskonten (Verwalten-Events, Unternehmens-Hook, Abgleich)
  registerSocialPhotos(); // UPLOAD 14.12.2026: Zwecke social_post/social_avatar beim Upload-System anmelden
  /** Charakter geladen und Tablet vorhanden (Team-Aktionen auch ohne Tablet) */
  const withTablet =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void>, team = false) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (!c) return;
      if (!hasTablet(c) && !(team && can(p, SOCIAL_RIGHTS.moderate))) return notify(p, 'red', HEADER, 'Dafür brauchst du ein Tablet.');
      try {
        // ISLAACC 14.12.2026: handelt der Spieler als Organisationskonto, Zugriff bei JEDER Aktion erneut prüfen; fehlt er,
        // zurück aufs eigene Profil und die Aktion NICHT ausführen (sie hätte sonst im falschen Namen stattgefunden)
        const lost = team ? null : await verifyActing(c);
        if (lost) {
          notify(p, 'orange', HEADER, lost, 10);
          await sendMe(p, c);
          return;
        }
        await fn(p, c, ...a);
      } catch (e) {
        log.error('IslaPic-Aktion fehlgeschlagen', e);
        notify(p, 'red', HEADER, 'IslaPic ist gerade nicht erreichbar.');
      }
    };
  const fail = (p: IvPlayer, error: string | null) => {
    if (error) notify(p, 'red', HEADER, error);
    return error !== null;
  };

  onClient(
    'laptop_social_open',
    [] as const,
    withTablet(async (p, c) => {
      await sendMe(p, c);
      await sendFeed(p, c, 'following');
    }),
  );
  onClient(
    'laptop_social_feed',
    [arg.str(16, 1), arg.optional(arg.int(0, 4_294_967_295), 0)] as const,
    withTablet(async (p, c, mode, beforeId) => sendFeed(p, c, isFeedMode(mode) ? mode : 'discover', beforeId)),
  );
  onClient(
    'laptop_social_profile',
    [arg.str(SOCIAL_LIMITS.handleMax + 2, 1), arg.optional(arg.int(0, 4_294_967_295), 0)] as const,
    withTablet(async (p, c, handle, beforeId) => sendProfile(p, c, handle, beforeId)),
  );
  onClient(
    'laptop_social_saveProfile',
    // UPLOAD 14.12.2026: 7. Argument Profilfoto-Token ('' = keins; fehlt = unverändert)
    [arg.str(SOCIAL_LIMITS.handleMax + 2), arg.str(SOCIAL_LIMITS.nameMax * 2), arg.str(SOCIAL_LIMITS.bioMax * 2), arg.int(0, 255), arg.bool(), arg.optional(arg.bool(), true), arg.optional(arg.str(40), UNCHANGED)] as const,
    withTablet(async (p, c, handle, name, bio, avatar, notifyOn, showAchievements, avatarToken) => {
      if (fail(p, await saveProfile(c, handle, name, bio, avatar, notifyOn, showAchievements, avatarToken === UNCHANGED ? null : avatarToken))) return;
      auditActing(c, 'profile', `@${handle}`); // ISLAACC: nur bei Organisationskonten
      notify(p, 'green', HEADER, 'Profil gespeichert.');
      await sendMe(p, c);
    }),
    { cost: 3 },
  );
  onClient(
    'laptop_social_post',
    // UPLOAD 14.12.2026: 6. Argument Foto-Token ('' = ohne; der Client setzt es hinter Gebiet/Straße)
    [arg.str(SOCIAL_LIMITS.postColumnMax * 2), arg.int(0, 255), arg.bool(), arg.optional(arg.str(200), ''), arg.optional(arg.str(200), ''), arg.optional(arg.str(40), '')] as const,
    withTablet(async (p, c, text, image, withLocation, zone, street, photoToken) => {
      const res = await createPost(c, text, image, zone, street, withLocation, photoToken);
      if ('error' in res) return void fail(p, res.error);
      auditActing(c, 'post', `#${res.id}`);
      notify(p, 'green', HEADER, 'Beitrag veröffentlicht.');
      await sendFeed(p, c, 'following');
    }),
    { cost: 3 },
  );
  onClient(
    'laptop_social_deletePost',
    [ID] as const,
    withTablet(async (p, c, id) => {
      if (fail(p, await deleteOwnPost(c, id))) return;
      auditActing(c, 'post_delete', `#${id}`);
      notify(p, 'green', HEADER, 'Beitrag gelöscht.');
      send(p, 'removed', { postId: id });
    }),
  );
  onClient(
    'laptop_social_like',
    [ID, arg.bool()] as const,
    withTablet(async (p, c, id, liked) => {
      if (fail(p, await setLike(c, id, liked))) return;
      auditActing(c, liked ? 'like' : 'unlike', `#${id}`);
      const [post] = await db().query('SELECT (SELECT COUNT(*) FROM `social_likes` WHERE `post_id` = ?) AS `n`, EXISTS(SELECT 1 FROM `social_likes` WHERE `post_id` = ? AND `character_id` = ?) AS `liked`', [id, id, actingId(c)]);
      send(p, 'like', { postId: id, likes: num(post?.n), liked: num(post?.liked) === 1 });
    }),
  );
  onClient('laptop_social_comments', [ID] as const, withTablet(async (p, c, id) => sendComments(p, c, id)));
  onClient(
    'laptop_social_comment',
    [ID, arg.str(SOCIAL_LIMITS.commentColumnMax * 2)] as const,
    withTablet(async (p, c, id, text) => {
      if (fail(p, await addComment(c, id, text))) return;
      auditActing(c, 'comment', `Beitrag #${id}`);
      await sendComments(p, c, id);
    }),
    { cost: 2 },
  );
  onClient(
    'laptop_social_deleteComment',
    [ID] as const,
    withTablet(async (p, c, id) => {
      const res = await deleteComment(c, id);
      if ('error' in res) return void fail(p, res.error);
      auditActing(c, 'comment_delete', `#${id}`);
      await sendComments(p, c, res.postId);
    }),
  );
  onClient(
    'laptop_social_follow',
    [arg.str(SOCIAL_LIMITS.handleMax + 2, 1), arg.bool()] as const,
    withTablet(async (p, c, handle, follow) => {
      if (fail(p, await setFollow(c, handle, follow))) return;
      auditActing(c, follow ? 'follow' : 'unfollow', `@${handle}`);
      await sendProfile(p, c, handle);
    }),
  );
  onClient('laptop_social_activity', [] as const, withTablet(async (p, c) => send(p, 'activity', { items: await listActivity(actingId(c)) })));
  // ISLAACC 14.12.2026: Profilsuche (Handle/Anzeigename) und Kontowechsel
  onClient(
    'laptop_social_search',
    [arg.str(64)] as const,
    withTablet(async (p, c, q) => {
      const res = await searchProfiles(actingId(c), q);
      if (typeof res === 'string') return void send(p, 'search', { query: q, results: [], error: res });
      send(p, 'search', { query: q, results: res, error: '' });
    }),
    { cost: 2 },
  );
  onClient(
    'laptop_social_switchAccount',
    [arg.str(8, 1)] as const,
    withTablet(async (p, c, key) => {
      if (fail(p, await switchAccount(c, key))) return;
      const org = actingOrg(c);
      notify(p, 'green', HEADER, org ? `Du handelst jetzt als @${org.handle}.` : 'Du nutzt wieder dein eigenes Profil.');
      await sendMe(p, c);
      await sendFeed(p, c, 'following');
    }),
    { cost: 2 },
  );
  onClient(
    'laptop_social_report',
    [arg.str(8, 1), arg.str(SOCIAL_LIMITS.handleMax + 12, 1), arg.str(SOCIAL_LIMITS.reasonMax * 2)] as const,
    withTablet(async (p, c, kind, target, reason) => {
      if (fail(p, await report(c, kind, target, reason))) return;
      notify(p, 'green', HEADER, 'Danke – deine Meldung ist beim Team.');
    }),
    { cost: 3 },
  );

  // Team
  const sendReports = async (p: IvPlayer) => send(p, 'reports', { groups: await listReports() });
  onClient(
    'laptop_social_modReports',
    [] as const,
    withTablet(async (p) => {
      if (!can(p, SOCIAL_RIGHTS.moderate)) return void fail(p, 'Keine Berechtigung');
      await sendReports(p);
    }, true),
  );
  onClient(
    'laptop_social_modDelete',
    [arg.str(8, 1), ID, arg.str(SOCIAL_LIMITS.reasonMax * 2)] as const,
    withTablet(async (p, c, kind, id, reason) => {
      if (fail(p, await moderateDelete(p, c, kind, id, reason))) return;
      notify(p, 'green', HEADER, 'Gelöscht.');
      send(p, 'removed', kind === 'post' ? { postId: id } : { commentId: id });
      await sendReports(p);
    }, true),
  );
  onClient(
    'laptop_social_modBan',
    [arg.str(SOCIAL_LIMITS.handleMax + 2, 1), arg.bool(), arg.int(0, 3650), arg.str(SOCIAL_LIMITS.reasonMax * 2)] as const,
    withTablet(async (p, c, handle, ban, days, reason) => {
      if (fail(p, await moderateBan(p, c, handle, ban, days, reason))) return;
      notify(p, 'green', HEADER, ban ? 'Profil gesperrt.' : 'Profil entsperrt.');
      if (can(p, SOCIAL_RIGHTS.moderate)) await sendReports(p);
    }, true),
  );
  onClient(
    'laptop_social_modDismiss',
    // ISLAACC: Profil-Meldungen gegen Organisationskonten haben eine negative Ziel-ID
    [arg.str(8, 1), arg.int(-2_147_483_647, 4_294_967_295)] as const,
    withTablet(async (p, c, kind, id) => {
      if (fail(p, await dismissReports(p, c, kind, id))) return;
      await sendReports(p);
    }, true),
  );

  hooks.playerLeaving.add('laptop-social', (p) => {
    const c = characterOf(p);
    if (c) throttle.forget(c.characterId);
  });
}
