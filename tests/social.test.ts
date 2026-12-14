import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * IslaPic – Tablet-App (13.12.2026, docs/specs/SOCIAL-app.md): reine Prüflogik (social-core.ts) und die Abläufe aus
 * laptop/social.ts über die echten Client-Events mit einer im Speicher nachgebildeten Datenbank.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});


/* Erfolge (ACH): Aufrufe mitschreiben, Abzeichen fest */
const ach = vi.hoisted(() => ({
  track: [] as [number, string][],
  state: [] as [number, string, number][],
  loaders: new Map<string, (id: number) => Promise<[string, number][]>>(),
}));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievement: (c: { characterId: number }, stat: string) => void ach.track.push([c.characterId, stat]),
  setAchievementState: (c: { characterId: number }, stat: string, value: number) => void ach.state.push([c.characterId, stat, value]),
  addAchievementStateLoader: (name: string, fn: (id: number) => Promise<[string, number][]>) => void ach.loaders.set(name, fn),
  achievementBadge: async (id: number) => ({ unlocked: id / 100, total: 61, recent: ['Ziellinie', 'Petri Heil'] }),
}));
/* ---------- Tabellen im Speicher ---------- */
interface Profile {
  character_id: number;
  account_id: number;
  handle: string;
  display_name: string;
  bio: string;
  avatar: number;
  notify: number;
  show_achievements: number;
  handle_changed_at: Date | null;
  banned_until: Date | null;
  ban_reason: string | null;
  /** UPLOAD 14.12.2026 */
  avatar_upload_id?: number | null;
}
interface Post {
  id: number;
  character_id: number;
  text: string;
  image: number;
  location: string;
  created_at: Date;
  deleted_at: Date | null;
  deleted_by: number | null;
  delete_reason: string | null;
  /** UPLOAD 14.12.2026 */
  upload_id?: number | null;
}
interface Comment {
  id: number;
  post_id: number;
  character_id: number;
  text: string;
  created_at: Date;
  deleted_at: Date | null;
  delete_reason?: string | null;
}
interface Report {
  id: number;
  kind: string;
  target_id: number;
  reporter_character_id: number;
  reason: string;
  status: string;
  created_at: Date;
}
let profiles: Profile[] = [];
let posts: Post[] = [];
let comments: Comment[] = [];
let likes: { post_id: number; character_id: number; created_at: Date }[] = [];
let follows: { follower_id: number; followee_id: number; created_at: Date }[] = [];
/** Gesamtprüfung 13.12.2026 (Perf.): Autorenlisten der „Folge ich“-Abfragen */
const feedAuthorLists: number[][] = [];
let reports: Report[] = [];
/** UPLOAD 14.12.2026: hochgeladene Bilder (uploaded_image) */
let uploads: { id: number; token: string; character_id: number; purpose: string; deleted: boolean }[] = [];
const tokenOf = (id: number | null | undefined) => uploads.find((u) => u.id === id && !u.deleted)?.token ?? null;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];

const now = () => new Date();
const banned = (p: Profile | undefined) => !!p && p.banned_until !== null && p.banned_until.getTime() > Date.now();
const prof = (id: number) => profiles.find((p) => p.character_id === id);
const byHandle = (h: unknown) => profiles.find((p) => p.handle.toLowerCase() === String(h).toLowerCase());
const likeCount = (postId: number) => likes.filter((l) => l.post_id === postId).length;
const visible = (p: Post) => p.deleted_at === null && !banned(prof(p.character_id));
const postRow = (p: Post, viewer: number): Row => {
  const pr = prof(p.character_id)!;
  return {
    ...p,
    handle: pr.handle,
    display_name: pr.display_name,
    avatar: pr.avatar,
    likes: likeCount(p.id),
    comments: comments.filter((c) => c.post_id === p.id && c.deleted_at === null).length,
    liked: likes.some((l) => l.post_id === p.id && l.character_id === viewer) ? 1 : 0,
    upload_id: p.upload_id ?? null,
    photo_token: tokenOf(p.upload_id),
    avatar_token: tokenOf(pr.avatar_upload_id),
  };
};

const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const r = (rows: unknown[]) => rows as T[];
    if (sql.startsWith('SELECT `character_id`, `handle`, `display_name`')) return r(profiles.filter((p) => p.character_id === params[0]).map((p) => ({ ...p, avatar_token: tokenOf(p.avatar_upload_id) })));
    if (sql.startsWith('SELECT `id` FROM `uploaded_image` WHERE `token` = ?'))
      return r(uploads.filter((u) => u.token === params[0] && u.character_id === params[1] && u.purpose === params[2] && !u.deleted).map((u) => ({ id: u.id })));
    if (sql.startsWith('SELECT `character_id`, `account_id`, (`banned_until`')) {
      const p = byHandle(params[0]);
      return r(p ? [{ character_id: p.character_id, account_id: p.account_id, banned: banned(p) ? 1 : 0 }] : []);
    }
    if (sql.startsWith('SELECT `character_id`, `account_id`, `handle` FROM `social_profiles`')) return r(byHandle(params[0]) ? [byHandle(params[0])] : []);
    if (sql.startsWith('SELECT `notify`')) return r(profiles.filter((p) => p.character_id === params[0]));
    if (sql.startsWith('SELECT `followee_id` FROM `social_follows` WHERE `follower_id` = ?')) return r(follows.filter((f) => f.follower_id === params[0]).map((f) => ({ followee_id: f.followee_id })));
    if (sql.includes('UNION ALL')) {
      const me = Number(params[0]);
      const items: Row[] = [];
      for (const l of likes) {
        const p = posts.find((x) => x.id === l.post_id);
        if (p && p.character_id === me && p.deleted_at === null && l.character_id !== me) items.push({ kind: 'like', actor: l.character_id, post_id: l.post_id, text: '', created_at: l.created_at });
      }
      for (const c of comments) {
        const p = posts.find((x) => x.id === c.post_id);
        if (p && p.character_id === me && p.deleted_at === null && c.deleted_at === null && c.character_id !== me) items.push({ kind: 'comment', actor: c.character_id, post_id: c.post_id, text: c.text, created_at: c.created_at });
      }
      for (const f of follows) if (f.followee_id === me) items.push({ kind: 'follow', actor: f.follower_id, post_id: 0, text: '', created_at: f.created_at });
      return r(
        items
          .filter((i) => !banned(prof(Number(i.actor))))
          .map((i) => ({ ...i, handle: prof(Number(i.actor))!.handle, display_name: prof(Number(i.actor))!.display_name, avatar: 0 }))
          .reverse(),
      );
    }
    if (sql.includes('FROM `social_posts` p JOIN `social_profiles` pr') && sql.includes('ORDER BY p.`id` DESC LIMIT ?')) {
      let i = 0;
      const viewer = Number(params[i++]);
      let rows = posts.filter(visible);
      if (sql.includes('p.`id` < ?')) {
        const before = Number(params[i++]);
        rows = rows.filter((p) => p.id < before);
      }
      const authorList = /p\.`character_id` IN \(([^)]*)\)/.exec(sql);
      if (authorList) {
        // Gesamtprüfung 13.12.2026 (Perf.): feste Autorenliste statt Unterabfrage
        const n = authorList[1]!.split(',').length;
        const ids = params.slice(i, i + n).map(Number);
        i += n;
        feedAuthorLists.push(ids);
        rows = rows.filter((p) => ids.includes(p.character_id));
      } else if (sql.includes('p.`character_id` = ? ORDER BY')) {
        const author = Number(params[i++]);
        rows = rows.filter((p) => p.character_id === author);
      }
      const limit = Number(params[i]);
      return r([...rows].sort((a, b) => b.id - a.id).slice(0, limit).map((p) => postRow(p, viewer)));
    }
    if (sql.startsWith('SELECT p.`id`, p.`character_id` FROM `social_posts` p')) return r(posts.filter((p) => p.id === params[0] && visible(p)));
    if (sql.includes('FROM `social_profiles` pr WHERE pr.`handle` = ?')) {
      const viewer = Number(params[0]);
      const p = byHandle(params[1]);
      if (!p) return [];
      return r([
        {
          ...p,
          banned: banned(p) ? 1 : 0,
          followers: follows.filter((f) => f.followee_id === p.character_id).length,
          following: follows.filter((f) => f.follower_id === p.character_id).length,
          posts: posts.filter((x) => x.character_id === p.character_id && x.deleted_at === null).length,
          is_following: follows.some((f) => f.follower_id === viewer && f.followee_id === p.character_id) ? 1 : 0,
          avatar_token: tokenOf(p.avatar_upload_id),
        },
      ]);
    }
    if (sql.includes('FROM `social_comments` cm JOIN `social_profiles` pr')) {
      return r(
        comments
          .filter((c) => c.post_id === params[0] && c.deleted_at === null && !banned(prof(c.character_id)))
          .sort((a, b) => b.id - a.id)
          .map((c) => ({ ...c, handle: prof(c.character_id)!.handle, display_name: prof(c.character_id)!.display_name, avatar: 0 })),
      );
    }
    if (sql.startsWith('SELECT COUNT(*) AS `n` FROM `social_posts`')) return r([{ n: posts.filter((p) => p.character_id === params[0] && p.created_at.getTime() > Date.now() - 86_400_000).length }]);
    if (sql.startsWith('SELECT cm.`post_id`')) {
      const c = comments.find((x) => x.id === params[0] && x.deleted_at === null);
      return r(c ? [{ post_id: c.post_id, character_id: c.character_id, post_author: posts.find((p) => p.id === c.post_id)!.character_id }] : []);
    }
    if (sql.startsWith('SELECT t.`id`, t.`character_id`, t.`text`, pr.`account_id`')) {
      const list: { id: number; character_id: number; text: string; deleted_at: Date | null }[] = sql.includes('`social_posts`') ? posts : comments;
      const t = list.find((x) => x.id === params[0] && x.deleted_at === null);
      return r(t ? [{ ...t, account_id: prof(t.character_id)!.account_id }] : []);
    }
    if (sql.startsWith('SELECT (SELECT COUNT(*) FROM `social_likes` l JOIN `social_posts` p')) {
      const me = Number(params[0]);
      const n = likes.filter((l) => l.character_id !== me && posts.some((p) => p.id === l.post_id && p.character_id === me && p.deleted_at === null)).length;
      return r([{ likes: n, followers: follows.filter((f) => f.followee_id === me).length }]);
    }
    if (sql.startsWith('SELECT (SELECT COUNT(*) FROM `social_likes`')) {
      return r([{ n: likeCount(Number(params[0])), liked: likes.some((l) => l.post_id === params[1] && l.character_id === params[2]) ? 1 : 0 }]);
    }
    if (sql.includes('GROUP BY `kind`, `target_id`')) {
      const open = reports.filter((x) => x.status === 'open');
      const keys = [...new Set(open.map((x) => `${x.kind}:${x.target_id}`))];
      return r(keys.map((k) => ({ kind: k.split(':')[0], target_id: Number(k.split(':')[1]), n: open.filter((x) => `${x.kind}:${x.target_id}` === k).length, last: now() })));
    }
    if (sql.startsWith('SELECT `reason` FROM `social_reports`')) return r(reports.filter((x) => x.kind === params[0] && x.target_id === params[1] && x.status === 'open'));
    if (sql.startsWith('SELECT `handle`, `bio` AS `text`')) return r(profiles.filter((p) => p.character_id === params[0]).map((p) => ({ handle: p.handle, text: p.bio, image: 0 })));
    if (sql.startsWith('SELECT pr.`handle`, t.`text`')) {
      const list: { id: number; character_id: number; text: string; deleted_at: Date | null; image?: number }[] = sql.includes('`social_posts`') ? posts : comments;
      const t = list.find((x) => x.id === params[0] && x.deleted_at === null);
      return r(t ? [{ handle: prof(t.character_id)!.handle, text: t.text, image: t.image ?? 0 }] : []);
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    const ok = (n: number, insertId = 0) => ({ affectedRows: n, insertId });
    if (sql.startsWith('INSERT IGNORE INTO `social_profiles`')) {
      const [character_id, account_id, handle, display_name, bio, avatar, notify, show_achievements] = params as [number, number, string, string, string, number, number, number];
      if (prof(character_id) || byHandle(handle)) return ok(0);
      profiles.push({ character_id, account_id, handle, display_name, bio, avatar, notify, show_achievements, handle_changed_at: now(), banned_until: null, ban_reason: null });
      return ok(1);
    }
    if (sql.startsWith('UPDATE IGNORE `social_profiles`')) {
      const [handle, display_name, bio, avatar, notify, show_achievements, id] = params as [string, string, string, number, number, number, number];
      const other = byHandle(handle);
      if (other && other.character_id !== id) return ok(0);
      Object.assign(prof(id)!, { handle, display_name, bio, avatar, notify, show_achievements, handle_changed_at: now() });
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `avatar_upload_id` = ?')) {
      prof(Number(params[1]))!.avatar_upload_id = params[0] as number | null;
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `display_name`')) {
      const [display_name, bio, avatar, notify, show_achievements, id] = params as [string, string, number, number, number, number];
      Object.assign(prof(id)!, { display_name, bio, avatar, notify, show_achievements });
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `banned_until` = NULL')) {
      Object.assign(prof(Number(params[1]))!, { banned_until: null, ban_reason: null });
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `banned_until` = DATE_ADD')) {
      Object.assign(prof(Number(params[3]))!, { banned_until: new Date(Date.now() + Number(params[0]) * 86_400_000), ban_reason: params[1] });
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `banned_until` = ?')) {
      Object.assign(prof(Number(params[3]))!, { banned_until: new Date(String(params[0]).replace(' ', 'T')), ban_reason: params[1] });
      return ok(1);
    }
    if (sql.startsWith('INSERT INTO `social_posts`')) {
      const id = posts.length + 1;
      posts.push({ id, character_id: Number(params[0]), text: String(params[1]), image: Number(params[2]), location: String(params[3]), created_at: now(), deleted_at: null, deleted_by: null, delete_reason: null, upload_id: (params[4] as number | null) ?? null });
      return ok(1, id);
    }
    if (sql.startsWith('UPDATE `social_posts` SET `deleted_at` = NOW(), `deleted_by` = ?, `delete_reason`')) {
      const p = posts.find((x) => x.id === params[2] && x.deleted_at === null);
      if (p) Object.assign(p, { deleted_at: now(), delete_reason: params[1] });
      return ok(p ? 1 : 0);
    }
    if (sql.startsWith('UPDATE `social_posts` SET `deleted_at` = NOW()')) {
      const p = posts.find((x) => x.id === params[1] && x.character_id === params[2] && x.deleted_at === null);
      if (p) p.deleted_at = now();
      return ok(p ? 1 : 0);
    }
    if (sql.startsWith('INSERT IGNORE INTO `social_likes`')) {
      if (likes.some((l) => l.post_id === params[0] && l.character_id === params[1])) return ok(0);
      likes.push({ post_id: Number(params[0]), character_id: Number(params[1]), created_at: now() });
      return ok(1);
    }
    if (sql.startsWith('DELETE FROM `social_likes`')) {
      const n = likes.length;
      likes = likes.filter((l) => !(l.post_id === params[0] && l.character_id === params[1]));
      return ok(n - likes.length);
    }
    if (sql.startsWith('INSERT INTO `social_comments`')) {
      const id = comments.length + 1;
      comments.push({ id, post_id: Number(params[0]), character_id: Number(params[1]), text: String(params[2]), created_at: now(), deleted_at: null });
      return ok(1, id);
    }
    if (sql.startsWith('UPDATE `social_comments` SET `deleted_at` = NOW(), `deleted_by` = ?, `delete_reason`')) {
      const c = comments.find((x) => x.id === params[2] && x.deleted_at === null);
      if (c) Object.assign(c, { deleted_at: now(), delete_reason: params[1] });
      return ok(c ? 1 : 0);
    }
    if (sql.startsWith('UPDATE `social_comments` SET `deleted_at` = NOW()')) {
      const c = comments.find((x) => x.id === params[1] && x.deleted_at === null);
      if (c) c.deleted_at = now();
      return ok(c ? 1 : 0);
    }
    if (sql.startsWith('INSERT IGNORE INTO `social_follows`')) {
      if (follows.some((f) => f.follower_id === params[0] && f.followee_id === params[1])) return ok(0);
      follows.push({ follower_id: Number(params[0]), followee_id: Number(params[1]), created_at: now() });
      return ok(1);
    }
    if (sql.startsWith('DELETE FROM `social_follows`')) {
      const n = follows.length;
      follows = follows.filter((f) => !(f.follower_id === params[0] && f.followee_id === params[1]));
      return ok(n - follows.length);
    }
    if (sql.startsWith('INSERT IGNORE INTO `social_reports`')) {
      const [kind, target_id, reporter_character_id, , reason] = params as [string, number, number, number, string];
      if (reports.some((x) => x.kind === kind && x.target_id === target_id && x.reporter_character_id === reporter_character_id)) return ok(0);
      reports.push({ id: reports.length + 1, kind, target_id, reporter_character_id, reason, status: 'open', created_at: now() });
      return ok(1);
    }
    if (sql.startsWith('UPDATE `social_reports`')) {
      const list = reports.filter((x) => x.kind === params[2] && x.target_id === params[3] && x.status === 'open');
      for (const x of list) x.status = String(params[0]);
      return ok(list.length);
    }
    return ok(1);
  },
};

type Ch = import('../src/server/character/character').Character;
let anna: Ch; // src 1
let ben: Ch; // src 2
let mod: Ch; // src 3, Teamlevel 4 mit Tablet
let noTab: Ch; // src 4, ohne Tablet
let S: typeof import('../src/server/laptop/social');
let core: typeof import('../src/server/laptop/social-core');
let E: typeof import('../src/server/core/events');
let settings: typeof import('../src/server/core/server-settings');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const data = (src: number, window: string) => {
  const e = to(src, 'laptop_social_setData').filter((x) => x.args[0] === window).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Record<string, unknown>) : undefined;
};
const mkProfile = (src: number, handle: string) => call('laptop_social_saveProfile', src, handle, `Name ${handle}`, 'Hallo!', 1, true);
const postAs = (src: number, text: string, image = 0, withLoc = false, zone = '', street = '') => call('laptop_social_post', src, text, image, withLoc, zone, street);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/laptop/social');
  core = await import('../src/server/laptop/social-core');
  E = await import('../src/server/core/events');
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/laptop/core')).registerLaptopCore(); // registriert IslaPic
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number, tablet: boolean): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    if (tablet) c.inv.addItem(3, 1);
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  anna = mk(1, 'Anna', 0, true);
  ben = mk(2, 'Ben', 0, true);
  mod = mk(3, 'Mona', 4, true);
  noTab = mk(4, 'Nils', 0, false);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  profiles = [];
  posts = [];
  comments = [];
  likes = [];
  follows = [];
  reports = [];
  uploads = [];
  S.clearSocialState();
  ach.track.length = 0;
  ach.state.length = 0;
  for (const c of [anna, ben, mod, noTab]) E.clearPlayerEventState(c.player);
});

/* ---------- reine Logik ---------- */

describe('Prüflogik (social-core)', () => {
  it('Handle: klein, a–z/0–9/._, Länge, keine reservierten Namen', () => {
    expect(core.validateHandle('@Anna.Test')).toEqual({ handle: 'anna.test' });
    expect(core.validateHandle('ab')).toHaveProperty('error');
    expect(core.validateHandle('a'.repeat(21))).toHaveProperty('error');
    expect(core.validateHandle('anna test')).toHaveProperty('error');
    expect(core.validateHandle('<b>x</b>')).toHaveProperty('error');
    expect(core.validateHandle('.anna')).toHaveProperty('error');
    expect(core.validateHandle('an..na')).toHaveProperty('error');
    expect(core.validateHandle('12345')).toHaveProperty('error');
    expect(core.validateHandle('Admin')).toEqual({ error: 'Dieser Name (@) ist reserviert.' });
    expect(core.validateHandle('support_1')).toEqual({ error: 'Dieser Name (@) ist reserviert.' });
  });

  it('Beitrag: Text oder Bild Pflicht, Länge nach Einstellung, Bild nur aus der Auswahl, kein stilles Kürzen', () => {
    expect(core.validatePost('Hallo  Welt\n', 0, 280)).toEqual({ text: 'Hallo Welt', image: 0 });
    expect(core.validatePost('', 3, 280)).toEqual({ text: '', image: 3 });
    expect(core.validatePost('   ', 0, 280)).toBe('Schreib etwas oder wähle ein Bild.');
    expect(core.validatePost('x'.repeat(281), 0, 280)).toBe('Der Text darf höchstens 280 Zeichen lang sein.');
    expect(core.validatePost('ok', core.SOCIAL_IMAGE_COUNT + 1, 280)).toBe('Bitte ein Bild aus der Auswahl wählen.');
    expect(core.validatePost('ok', -1, 280)).toBe('Bitte ein Bild aus der Auswahl wählen.');
  });

  it('Ort-Tag: bereinigt, gekürzt, „Straße, Gebiet“', () => {
    expect(core.locationTag('Vinewood', 'Vinewood Blvd')).toBe('Vinewood Blvd, Vinewood');
    expect(core.locationTag('', 'Route 68')).toBe('Route 68');
    expect(core.locationTag('a\u0000b', '')).toBe('a b');
    expect(core.locationTag('z'.repeat(200), 's'.repeat(200)).length).toBeLessThanOrEqual(100);
  });

  it('Drossel: eine Meldung je Abstand, dazwischen gezählt', () => {
    const t = new core.NotifyThrottle();
    expect(t.take(1, 60_000, 0)).toBe(0);
    expect(t.take(1, 60_000, 1_000)).toBeNull();
    expect(t.take(1, 60_000, 2_000)).toBeNull();
    expect(t.take(1, 60_000, 61_000)).toBe(2);
    expect(t.take(2, 60_000, 1_000)).toBe(0); // je Empfänger getrennt
  });

  it('Auswahllisten der Oberfläche passen zu den Server-Grenzen', () => {
    const js = readFileSync(join(__dirname, '../ui/src/components/window/laptopApps/social-media.js'), 'utf8');
    const imgs = [...js.matchAll(/\{ img: (\d+),/g)].map((m) => Number(m[1]));
    const avs = [...js.matchAll(/\{ av: (\d+),/g)].map((m) => Number(m[1]));
    expect(imgs).toEqual(Array.from({ length: core.SOCIAL_IMAGE_COUNT }, (_, i) => i + 1));
    expect(avs).toEqual(Array.from({ length: core.SOCIAL_AVATAR_COUNT }, (_, i) => i));
    // keine fremden Bild-URLs, kein v-html in der App
    expect(js).not.toMatch(/https?:\/\//);
    const vue = readFileSync(join(__dirname, '../ui/src/components/window/laptopApps/SOCIAL.vue'), 'utf8');
    expect(vue).not.toContain('v-html');
    expect(vue).not.toMatch(/https?:\/\//);
  });
});

/* ---------- Abläufe über die Events ---------- */

describe('Profil', () => {
  it('anlegen, eindeutiger Handle (ohne Groß/Klein-Unterschied), Profil erst danach nötig', async () => {
    await call('laptop_social_open', 1);
    expect(data(1, 'me')).toMatchObject({ profile: null, imageCount: 18, avatarCount: 16, canModerate: false });
    await mkProfile(1, 'anna');
    expect(profiles[0]).toMatchObject({ character_id: 100, account_id: 10, handle: 'anna', display_name: 'Name anna', avatar: 1, notify: 1 });
    expect((data(1, 'me') as { profile: { handle: string } }).profile.handle).toBe('anna');
    await mkProfile(2, 'ANNA');
    expect(texts(2)).toContain('Der Name @anna ist schon vergeben.');
    expect(profiles).toHaveLength(1);
  });

  it('ohne Tablet keine Aktion', async () => {
    await mkProfile(4, 'nils');
    expect(texts(4)).toContain('Dafür brauchst du ein Tablet.');
    expect(profiles).toHaveLength(0);
  });

  it('@Namen nur alle 7 Tage ändern, Anzeigename jederzeit', async () => {
    await mkProfile(1, 'anna');
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna Neu', 'Bio', 2, false);
    expect(profiles[0]).toMatchObject({ display_name: 'Anna Neu', avatar: 2, notify: 0 });
    await call('laptop_social_saveProfile', 1, 'anna2', 'Anna Neu', 'Bio', 2, false);
    expect(texts(1).some((t) => t.startsWith('Den Namen (@) kannst du nur alle 7 Tage ändern'))).toBe(true);
    expect(profiles[0]!.handle).toBe('anna');
    profiles[0]!.handle_changed_at = new Date(Date.now() - 8 * 86_400_000);
    await call('laptop_social_saveProfile', 1, 'anna2', 'Anna Neu', 'Bio', 2, false);
    expect(profiles[0]!.handle).toBe('anna2');
  });

  it('ungültiges Profilbild wird abgelehnt', async () => {
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', '', 16, true);
    expect(texts(1)).toContain('Bitte ein Profilbild aus der Auswahl wählen.');
  });
});

describe('Beiträge, Feed, Likes, Kommentare, Folgen', () => {
  beforeEach(async () => {
    await mkProfile(1, 'anna');
    await mkProfile(2, 'ben');
    emitted.length = 0;
  });

  it('ohne Profil kein Beitrag', async () => {
    await postAs(3, 'Hallo');
    expect(texts(3)).toContain('Lege zuerst dein IslaPic-Profil an.');
    expect(posts).toHaveLength(0);
  });

  it('Beitrag mit Bild und Ort-Tag erscheint im eigenen Feed und unter „Entdecken“, nicht bei Nicht-Followern', async () => {
    await postAs(1, 'Sonne!', 7, true, 'Del Perro', 'Del Perro Pier');
    expect(posts[0]).toMatchObject({ character_id: 100, text: 'Sonne!', image: 7, location: 'Del Perro Pier, Del Perro' });
    const feed = data(1, 'feed') as { mode: string; posts: { text: string; own: boolean; location: string }[] };
    expect(feed.mode).toBe('following');
    expect(feed.posts[0]).toMatchObject({ text: 'Sonne!', own: true, location: 'Del Perro Pier, Del Perro' });
    await call('laptop_social_feed', 2, 'following', 0);
    expect((data(2, 'feed') as { posts: unknown[] }).posts).toHaveLength(0);
    await call('laptop_social_feed', 2, 'discover', 0);
    expect((data(2, 'feed') as { posts: { own: boolean }[] }).posts[0]!.own).toBe(false);
  });

  it('Ort nur, wenn angehakt', async () => {
    await postAs(1, 'ohne Ort', 0, false, 'Vinewood', 'Vinewood Blvd');
    expect(posts[0]!.location).toBe('');
  });

  it('Abstand zwischen Beiträgen und Tageslimit', async () => {
    await postAs(1, 'eins');
    await postAs(1, 'zwei');
    expect(posts).toHaveLength(1);
    expect(texts(1).some((t) => t.startsWith('Bitte warte noch'))).toBe(true);
    S.clearSocialState();
    for (let i = 0; i < 19; i++) posts.push({ ...posts[0]!, id: posts.length + 1 });
    await postAs(1, 'zu viel');
    expect(texts(1)).toContain('Du hast in den letzten 24 Stunden schon 20 Beiträge veröffentlicht.');
    expect(posts).toHaveLength(20);
  });

  it('Folgen → Feed „Gefolgt“, Benachrichtigung an den Gefolgten; Entfolgen', async () => {
    await postAs(2, 'Bens Beitrag');
    await call('laptop_social_follow', 1, 'ben', true);
    expect(follows).toEqual([expect.objectContaining({ follower_id: 100, followee_id: 200 })]);
    expect(texts(2)).toContain('@anna folgt dir jetzt.');
    expect((data(1, 'profile') as { profile: { isFollowing: boolean; followers: number } }).profile).toMatchObject({ isFollowing: true, followers: 1 });
    feedAuthorLists.length = 0;
    await call('laptop_social_feed', 1, 'following', 0);
    expect((data(1, 'feed') as { posts: { text: string }[] }).posts.map((p) => p.text)).toEqual(['Bens Beitrag']);
    expect(feedAuthorLists).toEqual([[100, 200]]); // Gesamtprüfung 13.12.2026: feste Autorenliste (eigene + Gefolgte)
    await call('laptop_social_follow', 1, 'anna', true);
    expect(texts(1)).toContain('Du kannst dir nicht selbst folgen.');
    await call('laptop_social_follow', 1, 'ben', false);
    expect(follows).toHaveLength(0);
  });

  it('Like zählt einmal, Benachrichtigung gedrosselt mit Zähler; Unlike', async () => {
    await postAs(2, 'Bild', 3);
    const id = posts[0]!.id;
    await call('laptop_social_like', 1, id, true);
    await call('laptop_social_like', 1, id, true);
    expect(likes).toHaveLength(1);
    expect(data(1, 'like')).toEqual({ postId: id, likes: 1, liked: true });
    expect(texts(2).filter((t) => t.includes('gefällt dein Beitrag'))).toHaveLength(1);
    // zweites Ereignis innerhalb der Drossel → keine weitere Meldung
    await call('laptop_social_comment', 1, id, 'Schön!');
    expect(texts(2).filter((t) => t.includes('kommentiert'))).toHaveLength(0);
    await call('laptop_social_like', 1, id, false);
    expect(likes).toHaveLength(0);
    expect(data(1, 'like')).toEqual({ postId: id, likes: 0, liked: false });
  });

  it('Benachrichtigungen abschaltbar, eigene Aktionen lösen keine aus', async () => {
    await postAs(2, 'x');
    emitted.length = 0;
    profiles.find((p) => p.character_id === 200)!.notify = 0;
    await call('laptop_social_like', 1, posts[0]!.id, true);
    expect(texts(2)).toHaveLength(0);
    await call('laptop_social_like', 2, posts[0]!.id, true);
    expect(texts(2)).toHaveLength(0);
  });

  it('Kommentare: Länge, Abstand, löschen (eigener und unter eigenem Beitrag), Escaping bleibt der UI überlassen', async () => {
    await postAs(2, 'Post');
    const id = posts[0]!.id;
    await call('laptop_social_comment', 1, id, '<script>alert(1)</script>');
    expect(comments[0]!.text).toBe('<script>alert(1)</script>'); // als Text gespeichert, Vue escaped bei der Ausgabe
    expect((data(1, 'comments') as { comments: { canDelete: boolean }[] }).comments[0]!.canDelete).toBe(true);
    await call('laptop_social_comment', 1, id, 'zweiter');
    expect(texts(1).some((t) => t.startsWith('Bitte warte noch'))).toBe(true);
    await call('laptop_social_comment', 3, id, 'x'.repeat(201));
    expect(texts(3)).toContain('Der Kommentar darf höchstens 200 Zeichen lang sein.');
    // Ben (Autor des Beitrags) darf Annas Kommentar löschen, Mona nicht
    await mkProfile(3, 'mona');
    await call('laptop_social_deleteComment', 3, comments[0]!.id);
    expect(comments[0]!.deleted_at).toBeNull();
    await call('laptop_social_deleteComment', 2, comments[0]!.id);
    expect(comments[0]!.deleted_at).not.toBeNull();
  });

  it('eigenen Beitrag löschen (Soft Delete), fremden nicht', async () => {
    await postAs(1, 'weg damit');
    const id = posts[0]!.id;
    await call('laptop_social_deletePost', 2, id);
    expect(posts[0]!.deleted_at).toBeNull();
    expect(texts(2)).toContain('Beitrag nicht gefunden oder bereits gelöscht.');
    await call('laptop_social_deletePost', 1, id);
    expect(posts[0]!.deleted_at).not.toBeNull();
    expect(data(1, 'removed')).toEqual({ postId: id });
    expect(posts).toHaveLength(1); // nichts hart gelöscht
  });

  it('Aktivität listet Likes, Kommentare, Follows auf eigene Inhalte', async () => {
    await postAs(1, 'Hallo');
    await call('laptop_social_like', 2, posts[0]!.id, true);
    await call('laptop_social_follow', 2, 'anna', true);
    await call('laptop_social_activity', 1);
    const items = (data(1, 'activity') as { items: { kind: string; handle: string }[] }).items;
    expect(items.map((i) => i.kind).sort()).toEqual(['follow', 'like']);
    expect(items.every((i) => i.handle === 'ben')).toBe(true);
  });
});

describe('Melden und Team', () => {
  beforeEach(async () => {
    await mkProfile(1, 'anna');
    await mkProfile(2, 'ben');
    await postAs(2, 'böser Beitrag');
    emitted.length = 0;
  });

  it('Melden: einmal je Ziel, nicht eigene Inhalte, Team wird informiert', async () => {
    await call('laptop_social_report', 1, 'post', String(posts[0]!.id), 'Beleidigung');
    expect(reports).toEqual([expect.objectContaining({ kind: 'post', target_id: 1, reporter_character_id: 100, reason: 'Beleidigung', status: 'open' })]);
    expect(texts(3).some((t) => t.startsWith('Neue Meldung (Beitrag): Beleidigung'))).toBe(true);
    expect(texts(2).some((t) => t.startsWith('Neue Meldung'))).toBe(false);
    await call('laptop_social_report', 1, 'post', String(posts[0]!.id), 'nochmal');
    expect(texts(1)).toContain('Das hast du bereits gemeldet.');
    await call('laptop_social_report', 2, 'post', String(posts[0]!.id), 'selbst');
    expect(texts(2)).toContain('Eigene Inhalte kannst du nicht melden.');
    await call('laptop_social_report', 1, 'profile', 'ben', 'Fake');
    expect(reports.at(-1)).toMatchObject({ kind: 'profile', target_id: 200 });
  });

  it('Meldelimit je Charakter', async () => {
    for (let i = 0; i < 6; i++) posts.push({ ...posts[0]!, id: posts.length + 1 });
    for (let i = 1; i <= 6; i++) await call('laptop_social_report', 1, 'post', String(i), 'Spam bitte');
    expect(reports).toHaveLength(5);
    expect(texts(1)).toContain('Du hast in kurzer Zeit zu viele Meldungen abgegeben. Bitte warte etwas.');
  });

  it('Team: Meldungsliste, Löschen mit Grund (Admin-Log, Meldungen erledigt, Autor informiert); ohne Recht nichts', async () => {
    await call('laptop_social_report', 1, 'post', '1', 'Beleidigung');
    await call('laptop_social_modReports', 1);
    expect(texts(1)).toContain('Keine Berechtigung');
    await call('laptop_social_modReports', 3);
    const groups = (data(3, 'reports') as { groups: { kind: string; count: number; text: string; handle: string }[] }).groups;
    expect(groups[0]).toMatchObject({ kind: 'post', count: 1, text: 'böser Beitrag', handle: 'ben' });
    await call('laptop_social_modDelete', 1, 'post', 1, 'Regelverstoß');
    expect(posts[0]!.deleted_at).toBeNull();
    await call('laptop_social_modDelete', 3, 'post', 1, 'x');
    expect(texts(3)).toContain('Bitte einen Grund angeben (mind. 3 Zeichen).');
    await call('laptop_social_modDelete', 3, 'post', 1, 'Beleidigung');
    expect(posts[0]).toMatchObject({ delete_reason: 'Beleidigung' });
    expect(reports[0]!.status).toBe('done');
    expect(texts(2)).toContain('Dein Beitrag wurde vom Team entfernt. Grund: Beleidigung');
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'));
    expect(logRow?.params[1]).toBe('IslaPic');
    expect(String(logRow?.params[2])).toContain('Beitrag #1 gelöscht');
  });

  it('Sperren: keine Beiträge/Likes mehr, Beiträge ausgeblendet; Entsperren', async () => {
    await call('laptop_social_modBan', 3, 'ben', true, 3, 'Spam');
    expect(profiles[1]!.banned_until).not.toBeNull();
    expect(texts(2).some((t) => t.startsWith('Dein IslaPic-Profil wurde vom Team für 3 Tage gesperrt'))).toBe(true);
    S.clearSocialState();
    await postAs(2, 'noch einer');
    expect(texts(2).some((t) => t.startsWith('Dein IslaPic-Profil ist bis'))).toBe(true);
    expect(posts).toHaveLength(1);
    await call('laptop_social_feed', 1, 'discover', 0);
    expect((data(1, 'feed') as { posts: unknown[] }).posts).toHaveLength(0);
    await call('laptop_social_follow', 1, 'ben', true);
    expect(texts(1)).toContain('Diesem Profil kann gerade nicht gefolgt werden.');
    await call('laptop_social_modBan', 3, 'ben', false, 0, 'Bewährung');
    expect(profiles[1]!.banned_until).toBeNull();
    await call('laptop_social_feed', 1, 'discover', 0);
    expect((data(1, 'feed') as { posts: unknown[] }).posts).toHaveLength(1);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'))).toHaveLength(2);
  });

  it('dauerhafte Sperre (0 Tage) und Recht social.ban nötig', async () => {
    const { setAdminLevel } = await import('../src/server/core/permissions');
    setAdminLevel(mod.player, 3); // darf moderieren, aber nicht sperren
    await call('laptop_social_modBan', 3, 'ben', true, 0, 'Dauer');
    expect(profiles[1]!.banned_until).toBeNull();
    expect(texts(3)).toContain('Keine Berechtigung');
    setAdminLevel(mod.player, 4);
    await call('laptop_social_modBan', 3, 'ben', true, 0, 'Dauer');
    expect(profiles[1]!.banned_until!.getFullYear()).toBe(2099);
    S.clearSocialState();
    await postAs(2, 'x');
    expect(texts(2).some((t) => t.startsWith('Dein IslaPic-Profil ist dauerhaft gesperrt'))).toBe(true);
  });

  it('Meldungen verwerfen', async () => {
    await call('laptop_social_report', 1, 'post', '1', 'Beleidigung');
    await call('laptop_social_modDismiss', 3, 'post', 1);
    expect(reports[0]!.status).toBe('dismissed');
    expect((data(3, 'reports') as { groups: unknown[] }).groups).toHaveLength(0);
  });
});

describe('Einstellungen', () => {
  it('Höchstlänge Beitrag ist eine Einstellung (Standard 280)', () => {
    expect(settings.settingSpec('social.postMaxLength')).toMatchObject({ default: 280, max: 500 });
    expect(settings.settingSpec('social.postCooldownSeconds')).toMatchObject({ default: 60 });
    expect(settings.settingSpec('social.notifyCooldownSeconds')).toMatchObject({ default: 60 });
  });
});

describe('Erfolge (ACH): IslaPic', () => {
  beforeEach(async () => {
    await mkProfile(1, 'anna');
    await mkProfile(2, 'ben');
    emitted.length = 0;
  });
  const annaPost = () => posts.find((p) => p.character_id === 100)!;

  it('Beitrag zählt nur bei Erfolg (nicht bei Abstand/Ablehnung)', async () => {
    await postAs(1, 'Erster Beitrag');
    await postAs(1, 'Zu schnell'); // Abstand
    await postAs(1, '   '); // ungültig
    await postAs(3, 'ohne Profil');
    expect(ach.track).toEqual([[100, 'socialPosts']]);
  });
  it('Likes und Follower als Zustand: Entliken/erneut Liken treibt nichts hoch, eigene Likes zählen nicht', async () => {
    await postAs(1, 'Hallo');
    const id = annaPost().id;
    await call('laptop_social_like', 1, id, true); // eigenes Like
    expect(ach.state).toEqual([]);
    await call('laptop_social_like', 2, id, true);
    expect(ach.state).toEqual([
      [100, 'socialLikes', 1],
      [100, 'socialFollowers', 0],
    ]);
    await call('laptop_social_like', 2, id, false);
    S.clearSocialState(); // Gesamtprüfung 13.12.2026: Drosselung (SOCIAL_REFRESH_MS) hier aufheben – eigener Test unten
    await call('laptop_social_like', 2, id, true);
    expect(ach.state.filter((x) => x[1] === 'socialLikes').map((x) => x[2])).toEqual([1, 1]);
    S.clearSocialState();
    await call('laptop_social_follow', 2, 'anna', true);
    expect(ach.state.at(-1)).toEqual([100, 'socialFollowers', 1]);
    await call('laptop_social_follow', 2, 'anna', true); // schon gefolgt → keine neue Abfrage
    expect(ach.state).toHaveLength(6);
  });
  it('Gesamtprüfung 13.12.2026 (Perf.): Nachziehen nach Likes/Follows gedrosselt – sofort, dann gebündelt am Fensterende', async () => {
    await postAs(1, 'Hallo');
    const id = annaPost().id;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await call('laptop_social_like', 2, id, true); // sofort
      expect(ach.state.filter((x) => x[1] === 'socialLikes').map((x) => x[2])).toEqual([1]);
      likes.push({ post_id: id, character_id: 300, created_at: new Date() });
      likes.push({ post_id: id, character_id: 400, created_at: new Date() });
      await call('laptop_social_follow', 2, 'anna', true); // innerhalb des Fensters → eingeplant, keine Zählung jetzt
      expect(ach.state.filter((x) => x[1] === 'socialLikes')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(S.SOCIAL_REFRESH_MS);
      // genau ein Nachziehen mit dem exakten Endstand
      expect(ach.state.filter((x) => x[1] === 'socialLikes').map((x) => x[2])).toEqual([1, 3]);
      expect(ach.state.at(-1)).toEqual([100, 'socialFollowers', 1]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Zustands-Lader beim Einloggen (auch für Offline-Zeit)', async () => {
    await postAs(1, 'Hallo');
    likes.push({ post_id: annaPost().id, character_id: 300, created_at: new Date() });
    follows.push({ follower_id: 200, followee_id: 100, created_at: new Date() });
    expect(await ach.loaders.get('islapic')!(100)).toEqual([
      ['socialLikes', 1],
      ['socialFollowers', 1],
    ]);
  });
  it('Profil-Abzeichen: Standard sichtbar, abschaltbar („Erfolge öffentlich zeigen“), für sich selbst immer', async () => {
    expect(profiles.find((p) => p.character_id === 100)!.show_achievements).toBe(1);
    await call('laptop_social_profile', 2, 'anna');
    expect((data(2, 'profile') as { profile: Record<string, unknown> }).profile).toMatchObject({
      achievements: { unlocked: 1, total: 61, recent: ['Ziellinie', 'Petri Heil'] },
      achievementsHidden: false,
    });
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio', 1, true, false);
    expect(profiles.find((p) => p.character_id === 100)!.show_achievements).toBe(0);
    await call('laptop_social_open', 1);
    expect((data(1, 'me') as { profile: { showAchievements: boolean } }).profile.showAchievements).toBe(false);
    await call('laptop_social_profile', 2, 'anna');
    expect((data(2, 'profile') as { profile: Record<string, unknown> }).profile.achievements).toBeNull();
    await call('laptop_social_profile', 1, 'anna');
    expect((data(1, 'profile') as { profile: Record<string, unknown> }).profile).toMatchObject({ achievements: { unlocked: 1 }, achievementsHidden: true });
    // alter Client ohne 7. Argument → wieder sichtbar (Standard an)
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio', 1, true);
    expect(profiles.find((p) => p.character_id === 100)!.show_achievements).toBe(1);
  });
  it('gesperrtes Profil zeigt kein Abzeichen', async () => {
    profiles.find((p) => p.character_id === 100)!.banned_until = new Date(Date.now() + 86_400_000);
    await call('laptop_social_profile', 2, 'anna');
    expect((data(2, 'profile') as { profile: Record<string, unknown> }).profile.achievements).toBeNull();
  });
});

/* ---------- UPLOAD 14.12.2026: eigene Fotos (docs/specs/UPLOAD-bilder.md) ---------- */

describe('Eigene Fotos (UPLOAD)', () => {
  const T_ANNA = 'A'.repeat(31) + 'a';
  const T_BEN = 'B'.repeat(31) + 'b';
  const T_AVATAR = 'C'.repeat(31) + 'c';
  const feedPosts = (src: number) => (data(src, 'feed') as { posts: Record<string, unknown>[] }).posts;
  beforeEach(async () => {
    uploads = [
      { id: 1, token: T_ANNA, character_id: 100, purpose: 'social_post', deleted: false },
      { id: 2, token: T_BEN, character_id: 200, purpose: 'social_post', deleted: false },
      { id: 3, token: T_AVATAR, character_id: 100, purpose: 'social_avatar', deleted: false },
    ];
    await mkProfile(1, 'anna');
    await mkProfile(2, 'ben');
    emitted.length = 0;
  });

  it('Beitrag mit eigenem Foto (auch ohne Text) – Token im Feed, Foto-Verweis gespeichert', async () => {
    await call('laptop_social_post', 1, '', 0, false, '', '', T_ANNA);
    expect(texts(1)).toContain('Beitrag veröffentlicht.');
    expect(posts[0]).toMatchObject({ text: '', image: 0, upload_id: 1 });
    expect(feedPosts(1)[0]).toMatchObject({ photo: T_ANNA, photoRemoved: false, image: 0 });
  });

  it('fremdes, zweckfremdes oder gelöschtes Foto und Foto + Auswahlbild werden abgelehnt (Abstand bleibt frei)', async () => {
    await call('laptop_social_post', 1, 'Hallo', 0, false, '', '', T_BEN);
    await call('laptop_social_post', 1, 'Hallo', 0, false, '', '', T_AVATAR);
    await call('laptop_social_post', 1, 'Hallo', 3, false, '', '', T_ANNA);
    uploads[0]!.deleted = true;
    await call('laptop_social_post', 1, 'Hallo', 0, false, '', '', T_ANNA);
    expect(texts(1)).toEqual([
      'Das Bild wurde nicht gefunden – bitte erneut hochladen.',
      'Das Bild wurde nicht gefunden – bitte erneut hochladen.',
      'Bitte entweder ein eigenes Foto oder ein Bild aus der Auswahl wählen.',
      'Das Bild wurde nicht gefunden – bitte erneut hochladen.',
    ]);
    expect(posts).toHaveLength(0);
    await postAs(1, 'ohne Foto geht sofort');
    expect(posts).toHaveLength(1);
  });

  it('vom Team gelöschtes Foto erscheint als „Bild entfernt“', async () => {
    await call('laptop_social_post', 1, 'Mein Foto', 0, false, '', '', T_ANNA);
    uploads[0]!.deleted = true;
    await call('laptop_social_feed', 2, 'discover', 0);
    expect(feedPosts(2)[0]).toMatchObject({ photo: '', photoRemoved: true, text: 'Mein Foto' });
  });

  it('Profilfoto: setzen, in Profil/Beiträgen/„me“ anzeigen, ohne 7. Argument unverändert, leer = entfernen, fremdes abgelehnt', async () => {
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio', 1, true, true, T_AVATAR);
    expect(profiles.find((p) => p.character_id === 100)!.avatar_upload_id).toBe(3);
    await call('laptop_social_open', 1);
    expect((data(1, 'me') as { profile: Record<string, unknown> }).profile.avatarPhoto).toBe(T_AVATAR);
    await postAs(1, 'Hallo');
    await call('laptop_social_feed', 2, 'discover', 0);
    expect(feedPosts(2)[0]!.avatarPhoto).toBe(T_AVATAR);
    await call('laptop_social_profile', 2, 'anna');
    expect((data(2, 'profile') as { profile: Record<string, unknown> }).profile.avatarPhoto).toBe(T_AVATAR);
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio neu', 1, true, true);
    expect(profiles.find((p) => p.character_id === 100)!.avatar_upload_id).toBe(3);
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio', 1, true, true, T_ANNA);
    expect(texts(1)).toContain('Das Bild wurde nicht gefunden – bitte erneut hochladen.');
    await call('laptop_social_saveProfile', 2, 'ben', 'Ben', 'Bio', 1, true, true, T_AVATAR);
    expect(profiles.find((p) => p.character_id === 200)!.avatar_upload_id ?? null).toBeNull();
    await call('laptop_social_saveProfile', 1, 'anna', 'Anna', 'Bio', 1, true, true, '');
    expect(profiles.find((p) => p.character_id === 100)!.avatar_upload_id).toBeNull();
  });

  it('gesperrtes Profil: Profilfoto ausgeblendet', async () => {
    profiles.find((p) => p.character_id === 100)!.avatar_upload_id = 3;
    profiles.find((p) => p.character_id === 100)!.banned_until = new Date(Date.now() + 86_400_000);
    await call('laptop_social_profile', 2, 'anna');
    expect((data(2, 'profile') as { profile: Record<string, unknown> }).profile.avatarPhoto).toBe('');
  });

  it('„me“ enthält Upload-Angaben und das Team-Recht zum Löschen von Fotos', async () => {
    await call('laptop_social_open', 3);
    const me = data(3, 'me') as { upload: Record<string, unknown>; canDeletePhotos: boolean };
    expect(me.upload).toMatchObject({ enabled: false, maxKb: 1024, maxEdge: 1280 });
    expect(me.canDeletePhotos).toBe(true);
    await call('laptop_social_open', 1);
    expect((data(1, 'me') as { canDeletePhotos: boolean }).canDeletePhotos).toBe(false);
  });

  it('Prüflogik: Foto zählt als Bild, schließt Auswahlbild aus', () => {
    expect(core.validatePost('', 0, 280, true)).toEqual({ text: '', image: 0 });
    expect(core.validatePost('', 0, 280, false)).toBe('Schreib etwas oder wähle ein Bild.');
    expect(core.validatePost('x', 2, 280, true)).toBe('Bitte entweder ein eigenes Foto oder ein Bild aus der Auswahl wählen.');
  });
});
