import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ISLAACC (14.12.2026, docs/specs/ISLAACC-islapic-konten.md): IslaPic-Profilsuche und Organisationskonten.
 * Reine Logik (social-accounts-core.ts), Migration V096, Datenbank-Bausteine (social-org.ts), Schließen eines
 * Unternehmens (business/close.ts) und die Abläufe über die echten Client-Events mit einer Speicher-Datenbank.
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

/* ---------- Speicher-Datenbank ---------- */
interface Profile {
  character_id: number;
  account_id: number;
  handle: string;
  display_name: string;
  banned_until: Date | null;
  owner_type: string;
  owner_id: number | null;
  org_key: string | null;
  deleted_at: Date | null;
}
let profiles: Profile[] = [];
let access: { profile_id: number; character_id: number }[] = [];
let posts: { id: number; character_id: number; text: string; actor: number | null; deleted_at: Date | null; delete_reason?: string }[] = [];
let follows: { follower_id: number; followee_id: number }[] = [];
let audit: { profile_id: number; character_id: number; action: string; target: string }[] = [];
let serviceLog: SqlParam[][] = [];
let businessMembers: { businessID: number; memberCharacterID: number; owner: number; coOwner: number }[] = [];
let businesses: { id: number; name: string }[] = [];
let charRows: { id: number; account_id: number; firstname: string; lastname: string; fractionID: number | null; fracRank: number; businessID: number | null }[] = [];
const executed: string[] = [];

const banned = (p: Profile) => p.banned_until !== null && p.banned_until.getTime() > Date.now();
/** LIKE-Muster (Escape „\“) → regulärer Ausdruck, ohne Groß/Klein (Kollation general_ci) */
function likeRe(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '\\') re += pattern[++i]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'is');
}
const searchRow = (p: Profile): Row => ({ character_id: p.character_id, handle: p.handle, display_name: p.display_name, avatar: 0, owner_type: p.owner_type, avatar_token: null, is_following: 0 });
const searchable = (p: Profile) => p.deleted_at === null && !banned(p);

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction(fn) {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const r = (rows: unknown[]) => rows as T[];
    if (sql.startsWith('SELECT `character_id`, `handle` FROM `social_profiles` WHERE `org_key` = ?')) return r(profiles.filter((p) => p.org_key === params[0] && !p.deleted_at));
    if (sql.startsWith('SELECT `character_id` FROM `social_profiles` WHERE `org_key` = ?')) return r(profiles.filter((p) => p.org_key === params[0] && !p.deleted_at));
    if (sql.startsWith('SELECT LEAST(')) return r([{ m: Math.min(0, ...profiles.map((p) => p.character_id)) }]);
    if (sql.startsWith('SELECT 1 AS `x` FROM `social_profiles` WHERE `handle` = ?')) return r(profiles.filter((p) => p.handle === params[0]));
    if (sql.startsWith('SELECT 1 AS `x` FROM `social_account_access`')) return r(access.filter((a) => a.profile_id === params[0] && a.character_id === params[1]));
    if (sql.startsWith("SELECT `owner_id` FROM `social_profiles` WHERE `owner_type` = ?")) return r(profiles.filter((p) => p.owner_type === params[0] && !p.deleted_at && p.org_key));
    if (sql.startsWith('SELECT `character_id`, `handle`, `display_name`'))
      return r(profiles.filter((p) => p.character_id === params[0]).map((p) => ({ ...p, bio: '', avatar: 0, notify: 1, show_achievements: 0, handle_changed_at: null, ban_reason: null, avatar_token: null })));
    if (sql.startsWith('SELECT `owner`, `coOwner`, `bankPermission` FROM `business_member`'))
      return r(businessMembers.filter((m) => m.businessID === params[0] && m.memberCharacterID === params[1]).map((m) => ({ ...m, bankPermission: 0 })));
    if (sql.startsWith('SELECT `name` FROM `business`')) return r(businesses.filter((b) => b.id === params[0]));
    if (sql.startsWith('SELECT `id`, `name` FROM `fraction`')) return r([{ id: 2, name: 'LSPD' }, { id: 12, name: 'Ballas' }]);
    if (sql.startsWith('SELECT `id`, `name` FROM `business`')) return r(businesses);
    if (sql.startsWith('SELECT `id`, `firstname`, `lastname`, `fracRank` FROM `characters`')) return r(charRows.filter((c) => c.account_id === params[0] && c.fractionID === params[1]));
    if (sql.startsWith('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `account_id` = ? AND `businessID`')) return r(charRows.filter((c) => c.account_id === params[0] && c.businessID === params[1]));
    if (sql.startsWith('SELECT COUNT(*) AS `n` FROM `social_posts`')) return r([{ n: posts.filter((p) => p.character_id === params[0]).length }]);
    if (sql.startsWith('SELECT `id`, `name`, `money` FROM `business`')) return r(businesses.filter((b) => b.id === params[0]).map((b) => ({ ...b, money: 0 })));
    if (sql.includes(') UNION (')) {
      // Stufe 1: Präfix Handle bzw. Anzeigename
      const [, h, , , d] = params as string[];
      return r(profiles.filter(searchable).filter((p) => likeRe(h!).test(p.handle) || likeRe(d!).test(p.display_name)).map(searchRow));
    }
    if (sql.includes('AND (pr.`display_name` LIKE ? OR pr.`handle` LIKE ? OR pr.`handle` LIKE ?)')) {
      const [, d, h1, h2] = params as string[];
      return r(profiles.filter(searchable).filter((p) => likeRe(d!).test(p.display_name) || likeRe(h1!).test(p.handle) || likeRe(h2!).test(p.handle)).map(searchRow));
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push(sql);
    const ok = (n: number, insertId = 0) => ({ affectedRows: n, insertId });
    if (sql.startsWith('INSERT IGNORE INTO `social_profiles` (`character_id`, `account_id`, `handle`, `display_name`, `bio`, `avatar`, `notify`, `show_achievements`, `created_at`, `handle_changed_at`, `owner_type`')) {
      const [id, handle, display_name, type, ownerId, key] = params as [number, string, string, string, number, string];
      if (profiles.some((p) => p.character_id === id || p.handle === handle || (p.org_key !== null && p.org_key === key))) return ok(0);
      profiles.push({ character_id: id, account_id: 0, handle, display_name, banned_until: null, owner_type: type, owner_id: ownerId, org_key: key, deleted_at: null });
      return ok(1);
    }
    if (sql.startsWith('INSERT INTO `social_posts`')) {
      const id = posts.length + 1;
      posts.push({ id, character_id: Number(params[0]), text: String(params[1]), actor: (params[5] as number | null) ?? null, deleted_at: null });
      return ok(1, id);
    }
    if (sql.startsWith('INSERT INTO `social_account_log`')) {
      audit.push({ profile_id: Number(params[0]), character_id: Number(params[1]), action: String(params[3]), target: String(params[4]) });
      return ok(1);
    }
    if (sql.startsWith('INSERT INTO `faction_service_log`')) {
      serviceLog.push([...params]);
      return ok(1);
    }
    if (sql.startsWith('INSERT IGNORE INTO `social_account_access`')) {
      if (access.some((a) => a.profile_id === params[0] && a.character_id === params[1])) return ok(0);
      access.push({ profile_id: Number(params[0]), character_id: Number(params[1]) });
      return ok(1);
    }
    if (sql.startsWith('DELETE FROM `social_account_access` WHERE `profile_id` = ? AND `character_id` = ?')) {
      const n = access.length;
      access = access.filter((a) => !(a.profile_id === params[0] && a.character_id === params[1]));
      return ok(n - access.length);
    }
    if (sql.startsWith('DELETE FROM `social_account_access` WHERE `profile_id` = ?')) {
      const n = access.length;
      access = access.filter((a) => a.profile_id !== params[0]);
      return ok(n - access.length);
    }
    if (sql.startsWith('UPDATE `social_posts` SET `deleted_at` = NOW(), `deleted_by` = 0')) {
      const list = posts.filter((p) => p.character_id === params[1] && !p.deleted_at);
      for (const p of list) Object.assign(p, { deleted_at: new Date(), delete_reason: String(params[0]) });
      return ok(list.length);
    }
    if (sql.startsWith('DELETE FROM `social_follows` WHERE `follower_id` = ? OR')) {
      const n = follows.length;
      follows = follows.filter((f) => f.follower_id !== params[0] && f.followee_id !== params[1]);
      return ok(n - follows.length);
    }
    if (sql.startsWith('UPDATE `social_profiles` SET `deleted_at` = NOW(), `org_key` = NULL')) {
      const p = profiles.find((x) => x.character_id === params[3])!;
      Object.assign(p, { deleted_at: new Date(), org_key: null, handle: String(params[0]), banned_until: new Date(String(params[1]).replace(' ', 'T')) });
      return ok(1);
    }
    return ok(1);
  },
};

type Ch = import('../src/server/character/character').Character;
let leader: Ch; // src 1: LSPD Rang 12
let officer: Ch; // src 2: LSPD Rang 11
let rookie: Ch; // src 3: LSPD Rang 3
let owner: Ch; // src 4: Unternehmen 7, Besitzer
let worker: Ch; // src 5: Unternehmen 7, Mitarbeiter
let core: typeof import('../src/server/laptop/social-accounts-core');
let A: typeof import('../src/server/laptop/social-accounts');
let O: typeof import('../src/server/laptop/social-org');
let S: typeof import('../src/server/laptop/social');
let E: typeof import('../src/server/core/events');
let settings: typeof import('../src/server/core/server-settings');

const texts = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number, event: string, window?: string) => {
  const e = emitted.filter((x) => x.target === src && x.name === event && (window === undefined || x.args[0] === window)).at(-1);
  return e ? (JSON.parse(String(e.args[window === undefined ? 0 : 1])) as Record<string, unknown>) : undefined;
};
const org = (type: string, ownerId: number) => profiles.find((p) => p.org_key === `${type}:${ownerId}`);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  core = await import('../src/server/laptop/social-accounts-core');
  A = await import('../src/server/laptop/social-accounts');
  O = await import('../src/server/laptop/social-org');
  S = await import('../src/server/laptop/social');
  E = await import('../src/server/core/events');
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/laptop/core')).registerLaptopCore(); // registriert IslaPic samt Organisationskonten
  const F = await import('../src/server/fraction/core');
  F.setFractions([{ id: 2, name: 'LSPD' } as unknown as import('../src/server/fraction/core').Fraction, { id: 12, name: 'Ballas' } as unknown as import('../src/server/fraction/core').Fraction]);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.inv.addItem(3, 1); // Tablet
    chars.characters.set(p.accountId, c);
    return c;
  };
  leader = mk(1, 'Lea');
  officer = mk(2, 'Olaf');
  rookie = mk(3, 'Rudi');
  owner = mk(4, 'Otto');
  worker = mk(5, 'Wanda');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  profiles = [];
  access = [];
  posts = [];
  follows = [];
  audit = [];
  serviceLog = [];
  businesses = [{ id: 7, name: 'Autohaus Meyer' }];
  businessMembers = [
    { businessID: 7, memberCharacterID: 400, owner: 1, coOwner: 0 },
    { businessID: 7, memberCharacterID: 500, owner: 0, coOwner: 1 },
  ];
  A.resetOrgAccounts();
  S.clearSocialState();
  const set = (c: Ch, o: Partial<Ch>) => Object.assign(c, { fractionId: 0, fracRank: 0, duty: false, suspend: null, businessId: 0, inBusiness: false }, o);
  set(leader, { fractionId: 2, fracRank: 12, duty: true });
  set(officer, { fractionId: 2, fracRank: 11, duty: true });
  set(rookie, { fractionId: 2, fracRank: 3, duty: true });
  set(owner, { businessId: 7, inBusiness: true });
  set(worker, { businessId: 7, inBusiness: true });
  charRows = [leader, officer, rookie, owner, worker].map((c) => ({
    id: c.characterId,
    account_id: c.accountId,
    firstname: c.firstname,
    lastname: c.lastname,
    fractionID: c.fractionId || null,
    fracRank: c.fracRank,
    businessID: c.businessId || null,
  }));
  for (const c of [leader, officer, rookie, owner, worker]) E.clearPlayerEventState(c.player);
});

/* ---------- reine Logik ---------- */

describe('Prüflogik (social-accounts-core)', () => {
  it('Handle aus dem Namen: klein, Umlaute, Wörter mit „_“, zu lang → Anfangsbuchstaben, Ersatz bei Kollision', () => {
    expect(core.orgHandleBase('LSPD')).toBe('lspd');
    expect(core.orgHandleBase('Autohaus Müller')).toBe('autohaus_mueller');
    expect(core.orgHandleBase('Autohaus Müller & Söhne')).toBe('ams'); // 23 Zeichen → Anfangsbuchstaben
    expect(core.orgHandleBase('Los Santos Police Department')).toBe('lspd');
    expect(core.orgHandleBase('Café Größe')).toBe('cafe_groesse');
    expect(core.orgHandleCandidates('LSPD', 'faction', 2).slice(0, 3)).toEqual(['lspd', 'lspd_2', 'lspd_3']);
    // reserviert / ungültig → Ersatz „fraktion_<id>“ bzw. „firma_<id>“
    expect(core.orgHandleCandidates('Support', 'business', 9)).toEqual(['firma_9']);
    expect(core.orgHandleCandidates('!!!', 'faction', 5)).toEqual(['fraktion_5']);
    // zu kurz → mit Typ ergänzt
    expect(core.orgHandleCandidates('GO', 'business', 3)[0]).toBe('go_firma');
    for (const h of core.orgHandleCandidates('Ein sehr langer Unternehmensname mit vielen Worten', 'business', 1)) expect(h.length).toBeLessThanOrEqual(20);
    expect(core.orgDisplayName('  LSPD ', 'faction', 2)).toBe('LSPD');
    expect(core.orgDisplayName('', 'business', 7)).toBe('Unternehmen 7');
  });

  it('Zugriffsregeln: R12 immer, R11 nur mit Vergabe, ohne Mitgliedschaft nie, Suspendierte nie; Unternehmen: Besitzer immer', () => {
    const rules = { factionRank: 12, businessManagers: false };
    const f = (o: Partial<import('../src/server/laptop/social-accounts-core').OrgAccessInput>) =>
      core.orgAccess({ type: 'faction', member: true, rank: 0, owner: false, manager: false, suspended: false, granted: false, ...o }, rules);
    expect(f({ rank: 12 })).toEqual({ access: true, byRank: true, canGrant: true });
    expect(f({ rank: 11 })).toEqual({ access: false, byRank: false, canGrant: false });
    expect(f({ rank: 11, granted: true })).toEqual({ access: true, byRank: false, canGrant: false });
    expect(f({ rank: 12, member: false })).toEqual({ access: false, byRank: false, canGrant: false });
    expect(f({ rank: 3, granted: true, member: false }).access).toBe(false); // Austritt: alte Vergabe zählt nicht
    expect(f({ rank: 12, suspended: true })).toEqual({ access: false, byRank: true, canGrant: false });
    expect(core.orgAccess({ type: 'faction', member: true, rank: 10, owner: false, manager: false, suspended: false, granted: false }, { factionRank: 10, businessManagers: false }).access).toBe(true);
    const b = (o: Partial<import('../src/server/laptop/social-accounts-core').OrgAccessInput>, managers = false) =>
      core.orgAccess({ type: 'business', member: true, rank: 0, owner: false, manager: false, suspended: false, granted: false, ...o }, { factionRank: 12, businessManagers: managers });
    expect(b({ owner: true })).toEqual({ access: true, byRank: true, canGrant: true });
    expect(b({ manager: true }).access).toBe(false);
    expect(b({ manager: true }, true)).toEqual({ access: true, byRank: true, canGrant: true });
    expect(b({ granted: true })).toEqual({ access: true, byRank: false, canGrant: false });
  });

  it('Suchbegriff und LIKE-Maskierung', () => {
    expect(core.searchTerm(' @an ')).toEqual({ term: 'an' });
    expect(core.searchTerm('a')).toHaveProperty('error');
    expect(core.searchTerm('@')).toHaveProperty('error');
    expect((core.searchTerm('x'.repeat(80)) as { term: string }).term).toHaveLength(32);
    expect(core.escapeLike('a_b%c\\d')).toBe('a\\_b\\%c\\\\d');
  });

  it('Gangs (ID ≥ 11) sind eine eigene, abschaltbare Gruppe', () => {
    expect(core.factionGroup(7)).toBe('faction');
    expect(core.factionGroup(12)).toBe('gang');
  });
});

/* ---------- Migration ---------- */

describe('Migration V096', () => {
  it('Spalten, Indizes (org_key eindeutig), BIGINT für Meldungen, Zugriff- und Protokolltabelle', async () => {
    const { ISLAACC_MIGRATIONS, ISLAACC_COLUMNS } = await import('../src/server/migrations/v096-islapic-accounts');
    const sql: string[] = [];
    const added: string[] = [];
    await ISLAACC_MIGRATIONS[0]!.up({
      db: { query: async () => [], execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }) },
      allowStructural: false,
      columnExists: async () => false,
      tableExists: async () => true,
      rowCount: async () => 0,
      addColumnIfMissing: async (t: string, c: string) => (added.push(`${t}.${c}`), true),
      log: () => undefined,
    });
    expect(ISLAACC_MIGRATIONS[0]!.version).toBe(96);
    expect(added).toEqual(ISLAACC_COLUMNS.map(([t, c]) => `${t}.${c}`));
    expect(added).toEqual(expect.arrayContaining(['social_profiles.owner_type', 'social_profiles.owner_id', 'social_profiles.org_key', 'social_posts.actor_character_id', 'social_comments.actor_character_id']));
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS `uq_social_profiles_org` ON `social_profiles` (`org_key`)');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS `idx_social_profiles_name` ON `social_profiles` (`display_name`)');
    expect(sql.find((s) => s.includes('MODIFY `target_id` BIGINT'))).toBeTruthy();
    expect(sql.find((s) => s.includes('CREATE TABLE IF NOT EXISTS `social_account_access`'))).toContain('PRIMARY KEY (`profile_id`, `character_id`)');
    expect(sql.find((s) => s.includes('CREATE TABLE IF NOT EXISTS `social_account_log`'))).toBeTruthy();
    // ohne IslaPic-Tabellen: nichts an fremden Tabellen
    const sql2: string[] = [];
    await ISLAACC_MIGRATIONS[0]!.up({
      db: { query: async () => [], execute: async (s: string) => (sql2.push(s), { affectedRows: 0, insertId: 0 }) },
      allowStructural: false,
      columnExists: async () => false,
      tableExists: async () => false,
      rowCount: async () => 0,
      addColumnIfMissing: async () => true,
      log: () => undefined,
    });
    expect(sql2.every((s) => s.startsWith('CREATE TABLE IF NOT EXISTS'))).toBe(true);
  });
});

/* ---------- Datenbank-Bausteine ---------- */

describe('Organisationskonten anlegen/auflösen (social-org)', () => {
  it('Anlage ist idempotent (nacheinander und gleichzeitig), negative IDs, freier Handle', async () => {
    profiles.push({ character_id: 100, account_id: 10, handle: 'lspd', display_name: 'Ein Spieler', banned_until: null, owner_type: 'character', owner_id: null, org_key: null, deleted_at: null });
    const [a, b] = await Promise.all([O.ensureOrgProfile(fakeDb, 'faction', 2, 'LSPD'), O.ensureOrgProfile(fakeDb, 'faction', 2, 'LSPD')]);
    expect(a).toEqual({ id: -1, handle: 'lspd_2', created: true });
    expect(b).toEqual(a);
    expect(await O.ensureOrgProfile(fakeDb, 'faction', 2, 'LSPD')).toEqual({ id: -1, handle: 'lspd_2', created: false });
    expect(await O.ensureOrgProfile(fakeDb, 'business', 7, 'Autohaus Meyer')).toEqual({ id: -2, handle: 'autohaus_meyer', created: true });
    expect(profiles.filter((p) => p.owner_type !== 'character')).toHaveLength(2);
  });

  it('Abgleich: fehlende anlegen, verwaiste auflösen, leere Liste löst nichts auf, abgeschaltete Typen nicht anlegen', async () => {
    await O.ensureOrgProfile(fakeDb, 'business', 3, 'Alte Firma');
    const tx = <T>(fn: (q: Queryable) => Promise<T>) => fakeDb.transaction(fn);
    expect(await O.syncOrgType(fakeDb, tx, { type: 'business', existing: [], wanted: () => true })).toEqual({ created: 0, deleted: 0, skipped: 'keine Organisationen gefunden' });
    expect(org('business', 3)).toBeTruthy();
    const res = await O.syncOrgType(fakeDb, tx, { type: 'business', existing: [{ ownerId: 7, name: 'Autohaus Meyer' }, { ownerId: 8, name: 'Bäckerei' }], wanted: (s) => s.ownerId !== 8 });
    expect(res).toEqual({ created: 1, deleted: 1 });
    expect(org('business', 3)).toBeUndefined();
    expect(org('business', 7)?.handle).toBe('autohaus_meyer');
    expect(org('business', 8)).toBeUndefined();
    // zweiter Lauf ändert nichts (idempotent)
    expect(await O.syncOrgType(fakeDb, tx, { type: 'business', existing: [{ ownerId: 7, name: 'Autohaus Meyer' }], wanted: () => true })).toEqual({ created: 0, deleted: 0 });
  });

  it('Auflösen: Beiträge weich gelöscht, Follows/Zugriffe entfernt, Profil ausgeblendet und Handle frei', async () => {
    const pr = (await O.ensureOrgProfile(fakeDb, 'business', 7, 'Autohaus Meyer'))!;
    posts.push({ id: 1, character_id: pr.id, text: 'Angebot', actor: 500, deleted_at: null });
    follows.push({ follower_id: 100, followee_id: pr.id });
    access.push({ profile_id: pr.id, character_id: 500 });
    expect(await O.deleteOrgProfileRecords(fakeDb, 'business', 7)).toBe(pr.id);
    expect(posts[0]).toMatchObject({ delete_reason: O.ORG_DELETE_REASON });
    expect(posts[0]!.deleted_at).not.toBeNull();
    expect(follows).toEqual([]);
    expect(access).toEqual([]);
    const p = profiles.find((x) => x.character_id === pr.id)!;
    expect(p).toMatchObject({ org_key: null, handle: `~${-pr.id}` });
    expect(p.deleted_at).not.toBeNull();
    expect(banned(p)).toBe(true);
    expect(await O.deleteOrgProfileRecords(fakeDb, 'business', 7)).toBeNull();
    // neu gegründet (gleiche ID): neues Konto, alter Handle wieder frei
    expect((await O.ensureOrgProfile(fakeDb, 'business', 7, 'Autohaus Meyer'))?.handle).toBe('autohaus_meyer');
  });

  it('Schließen eines Unternehmens (close.ts) löst das Konto in derselben Transaktion auf – vor dem Löschen der Firma', async () => {
    await O.ensureOrgProfile(fakeDb, 'business', 7, 'Autohaus Meyer');
    const { deleteBusinessRecords } = await import('../src/server/business/close');
    executed.length = 0;
    const res = await deleteBusinessRecords(fakeDb, 7, 400);
    expect(res?.name).toBe('Autohaus Meyer');
    expect(org('business', 7)).toBeUndefined();
    const iProfile = executed.findIndex((s) => s.startsWith('UPDATE `social_profiles` SET `deleted_at` = NOW()'));
    expect(iProfile).toBeGreaterThan(-1);
    expect(executed.at(-1)).toBe('DELETE FROM `business` WHERE `id` = ?');
  });
});

/* ---------- Abläufe über die Events ---------- */

describe('Kontowechsel und Zugriff (Fraktion)', () => {
  it('R12 wechselt (Konto wird bei Bedarf angelegt), R11 ohne Vergabe nicht', async () => {
    await call('laptop_social_switchAccount', 2, 'faction');
    expect(texts(2)).toContain('Auf dieses Konto hast du keinen Zugriff.');
    expect(A.actingOrg(officer)).toBeUndefined();
    await call('laptop_social_switchAccount', 1, 'faction');
    expect(org('faction', 2)?.handle).toBe('lspd');
    expect(A.actingId(leader)).toBe(org('faction', 2)!.character_id);
    expect(texts(1)).toContain('Du handelst jetzt als @lspd.');
    const me = lastData(1, 'laptop_social_setData', 'me') as { acting: unknown; accounts: { key: string; active: boolean }[] };
    expect(me.acting).toEqual({ kind: 'faction', handle: 'lspd' });
    expect(me.accounts.map((a) => [a.key, a.active])).toEqual([
      ['own', false],
      ['faction', true],
    ]);
    expect(audit.map((x) => x.action)).toEqual(['switch']);
    await call('laptop_social_switchAccount', 1, 'own');
    expect(A.actingOrg(leader)).toBeUndefined();
  });

  it('Vergabe durch R12 im Verwalten-Fenster (Dienstprotokoll), R11 darf nicht vergeben, Beitrag im Namen des Kontos mit Audit', async () => {
    // R11 darf nicht vergeben – Knopf ausgeblendet
    await call('laptop_islapicAccess_open', 2, 'faction', rookie.accountId);
    expect(lastData(2, 'laptop_islapicAccess_setData')).toMatchObject({ hidden: true });
    await call('laptop_islapicAccess_set', 2, 'faction', rookie.accountId, true);
    expect(access).toEqual([]);
    // R12 vergibt an R11
    await call('laptop_islapicAccess_open', 1, 'faction', officer.accountId);
    expect(lastData(1, 'laptop_islapicAccess_setData')).toMatchObject({ kind: 'faction', accountId: officer.accountId, handle: 'lspd', granted: false, byRank: false, editable: true });
    await call('laptop_islapicAccess_set', 1, 'faction', officer.accountId, true);
    const pid = org('faction', 2)!.character_id;
    expect(access).toEqual([{ profile_id: pid, character_id: officer.characterId }]);
    expect(lastData(1, 'laptop_islapicAccess_setData')).toMatchObject({ granted: true });
    const { flushServiceLog } = await import('../src/server/fraction/service-log');
    await flushServiceLog();
    expect(serviceLog.map((r) => r.slice(0, 3))).toEqual([[2, leader.characterId, 'member_islapic']]);
    expect(texts(2).some((t) => t.includes('hat dir den Zugriff auf das IslaPic-Konto @lspd gegeben'))).toBe(true);
    // andere R12 sind „immer“ – nicht änderbar
    await call('laptop_islapicAccess_open', 1, 'faction', leader.accountId);
    expect(lastData(1, 'laptop_islapicAccess_setData')).toMatchObject({ byRank: true, editable: false });

    // R11 wechselt und postet als @lspd
    await call('laptop_social_switchAccount', 2, 'faction');
    expect(A.actingId(officer)).toBe(pid);
    await call('laptop_social_post', 2, 'Verkehrskontrolle am Pier', 0, false, '', '', '');
    expect(posts).toEqual([expect.objectContaining({ character_id: pid, text: 'Verkehrskontrolle am Pier', actor: officer.characterId })]);
    await A.flushOrgAudit();
    expect(audit.filter((x) => x.action === 'post')).toEqual([{ profile_id: pid, character_id: officer.characterId, action: 'post', target: '#1' }]);
  });

  it('Austritt/Entlassung: Zugriff verfällt sofort, die Aktion wird NICHT im Namen des Kontos ausgeführt', async () => {
    await call('laptop_social_switchAccount', 1, 'faction');
    const pid = org('faction', 2)!.character_id;
    access.push({ profile_id: pid, character_id: officer.characterId });
    await call('laptop_social_switchAccount', 2, 'faction');
    expect(A.actingId(officer)).toBe(pid);
    officer.fractionId = 0; // entlassen
    officer.fracRank = 0;
    await call('laptop_social_post', 2, 'Darf nicht erscheinen', 0, false, '', '', '');
    expect(posts).toEqual([]);
    expect(A.actingOrg(officer)).toBeUndefined();
    expect(texts(2)).toContain('Du hast keinen Zugriff mehr auf das Konto @lspd – du nutzt wieder dein eigenes Profil.');
  });

  it('Entzug wirkt sofort auch auf eine laufende Sitzung; Rangverlust unter R12 ohne Vergabe beendet den Zugriff', async () => {
    await call('laptop_social_switchAccount', 1, 'faction');
    const pid = org('faction', 2)!.character_id;
    await call('laptop_islapicAccess_set', 1, 'faction', officer.accountId, true);
    await call('laptop_social_switchAccount', 2, 'faction');
    await call('laptop_islapicAccess_set', 1, 'faction', officer.accountId, false);
    expect(access).toEqual([]);
    expect(A.actingOrg(officer)).toBeUndefined();
    // Leitung degradiert
    leader.fracRank = 11;
    await call('laptop_social_post', 1, 'Test', 0, false, '', '', '');
    expect(posts.filter((p) => p.character_id === pid)).toEqual([]);
    expect(A.actingOrg(leader)).toBeUndefined();
  });

  it('Gangs lassen sich per Einstellung abschalten (kein Konto, kein Wechsel)', async () => {
    Object.assign(rookie, { fractionId: 12, fracRank: 12 });
    await settings.setSetting(fakeDb, 'social.orgGangs', false, 0);
    try {
      await call('laptop_social_switchAccount', 3, 'faction');
      expect(texts(3)).toContain('Auf dieses Konto hast du keinen Zugriff.');
      expect(org('faction', 12)).toBeUndefined();
    } finally {
      await settings.setSetting(fakeDb, 'social.orgGangs', null, 0);
    }
  });
});

describe('Kontowechsel und Zugriff (Unternehmen)', () => {
  it('Besitzer immer, Mitarbeiter nur mit Vergabe; Austritt aus dem Unternehmen löscht die Vergabe; Schließen beendet den Zugriff', async () => {
    await call('laptop_social_switchAccount', 5, 'business');
    expect(texts(5)).toContain('Auf dieses Konto hast du keinen Zugriff.');
    await call('laptop_social_switchAccount', 4, 'business');
    const pid = org('business', 7)!.character_id;
    expect(A.actingId(owner)).toBe(pid);
    await call('laptop_islapicAccess_set', 4, 'business', worker.accountId, true);
    expect(access).toEqual([{ profile_id: pid, character_id: worker.characterId }]);
    await call('laptop_social_switchAccount', 5, 'business');
    expect(A.actingId(worker)).toBe(pid);
    // Austritt: Mitgliedseintrag weg + Ereignis → Vergabe gelöscht, Sitzung beendet
    const { emitBusinessMemberChanged } = await import('../src/server/laptop/company');
    businessMembers = businessMembers.filter((m) => m.memberCharacterID !== worker.characterId);
    emitBusinessMemberChanged(7, worker.characterId, null);
    await new Promise((r) => setTimeout(r, 0));
    expect(access).toEqual([]);
    expect(A.actingOrg(worker)).toBeUndefined();
    // Schließen: Konto aufgelöst → nächste Aktion des Besitzers läuft nicht mehr als Konto
    const { deleteBusinessRecords } = await import('../src/server/business/close');
    await deleteBusinessRecords(fakeDb, 7, owner.characterId);
    await call('laptop_social_post', 4, 'Noch offen?', 0, false, '', '', '');
    expect(posts).toEqual([]);
    expect(A.actingOrg(owner)).toBeUndefined();
  });

  it('Gründung (Besitzer eingetragen) legt das Konto an', async () => {
    businesses.push({ id: 9, name: 'Neue Firma' });
    const { emitBusinessMemberChanged } = await import('../src/server/laptop/company');
    emitBusinessMemberChanged(9, owner.characterId, { owner: true, coOwner: false, bankPermission: false });
    for (let i = 0; i < 10 && !org('business', 9); i++) await new Promise((r) => setTimeout(r, 0));
    expect(org('business', 9)?.handle).toBe('neue_firma');
  });
});

describe('Profilsuche', () => {
  const add = (id: number, handle: string, name: string, extra: Partial<Profile> = {}) =>
    profiles.push({ character_id: id, account_id: id, handle, display_name: name, banned_until: null, owner_type: 'character', owner_id: null, org_key: null, deleted_at: null, ...extra });

  it('Präfix von Handle/Anzeigename, Wortanfang im Namen, Handle-Teil; gesperrte und aufgelöste Profile ausgeblendet', async () => {
    add(100, 'anna.schmidt', 'Anna Schmidt');
    add(101, 'bigmax', 'Big Max');
    add(102, 'maxi', 'Maxi', { banned_until: new Date(Date.now() + 86_400_000) });
    add(103, 'max', 'Max Muster');
    add(-5, '~5', 'Alte Firma Max', { owner_type: 'business', deleted_at: new Date() });
    add(-6, 'max_motors', 'Max Motors', { owner_type: 'business', org_key: 'business:6' });
    add(104, 'tom_maxwell', 'Tom');
    await call('laptop_social_search', 1, 'max');
    const res = lastData(1, 'laptop_social_setData', 'search') as { results: { handle: string; org: string }[]; error: string };
    expect(res.error).toBe('');
    // exakter Handle zuerst, dann Handle-Präfix, dann Rest
    expect(res.results.map((r) => r.handle)).toEqual(['max', 'max_motors', 'bigmax', 'tom_maxwell']);
    expect(res.results.find((r) => r.handle === 'max_motors')?.org).toBe('business');
    await call('laptop_social_search', 1, '@ANNA');
    expect((lastData(1, 'laptop_social_setData', 'search') as { results: { handle: string }[] }).results.map((r) => r.handle)).toEqual(['anna.schmidt']);
    await call('laptop_social_search', 1, 'schm');
    expect((lastData(1, 'laptop_social_setData', 'search') as { results: { handle: string }[] }).results.map((r) => r.handle)).toEqual(['anna.schmidt']);
    await call('laptop_social_search', 1, 'a');
    expect(lastData(1, 'laptop_social_setData', 'search')).toMatchObject({ results: [], error: 'Bitte mindestens 2 Zeichen eingeben.' });
  });

  it('Platzhalter im Suchbegriff werden maskiert', async () => {
    add(100, 'a_b', 'X');
    add(101, 'axb', 'Y');
    await call('laptop_social_search', 1, 'a_');
    expect((lastData(1, 'laptop_social_setData', 'search') as { results: { handle: string }[] }).results.map((r) => r.handle)).toEqual(['a_b']);
  });
});
