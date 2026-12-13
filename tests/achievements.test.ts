import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Erfolge/Achievements (character/achievements.ts, V053, Profil-App) – 13.12.2026. */

const notes: { player: unknown; color: string; header: string; text: string }[] = [];
const events: { player: unknown; name: string; args: unknown[] }[] = [];
const onClientHandlers = new Map<string, (p: unknown, ...a: unknown[]) => unknown>();
const commands = new Map<string, (ctx: { p: unknown; c: unknown }) => unknown>();
const hookFns = { characterLoaded: [] as ((p: unknown) => unknown)[], playerLeaving: [] as ((p: unknown) => unknown)[] };
const timers: string[] = [];
const onlineChars = new Map<number, FakeChar>(); // Account-ID → Charakter

vi.mock('../src/server/core/notify', () => ({
  notify: (player: unknown, color: string, header: string, text: string) => notes.push({ player, color, header, text }),
}));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));
vi.mock('../src/server/core/timers', () => ({ every: (name: string) => timers.push(name) }));
vi.mock('../src/server/core/events', () => ({ onClient: (name: string, _s: unknown, fn: (p: unknown, ...a: unknown[]) => unknown) => onClientHandlers.set(name, fn) }));
vi.mock('../src/server/chat/registry', () => ({ command: (name: string, fn: (ctx: { p: unknown; c: unknown }) => unknown) => commands.set(name, fn) }));
vi.mock('../src/server/core/hooks', () => ({
  hooks: {
    characterLoaded: { add: (_n: string, fn: (p: unknown) => unknown) => hookFns.characterLoaded.push(fn) },
    playerLeaving: { add: (_n: string, fn: (p: unknown) => unknown) => hookFns.playerLeaving.push(fn) },
  },
}));
vi.mock('../src/server/character/character', () => ({
  characters: onlineChars,
  characterOf: (p: { char?: FakeChar }) => p.char,
}));

/* ---------- Mini-Datenbank character_achievements ---------- */
const table = new Map<string, { progress: number; unlocked_at: string | null }>(); // "char:ach"
const statements: { sql: string; params: readonly SqlParam[] }[] = [];
let failWrites = false;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    statements.push({ sql, params });
    if (!sql.includes('FROM `character_achievements` WHERE `character_id` = ?')) throw new Error('unerwartet: ' + sql);
    const out: Row[] = [];
    for (const [k, v] of table) {
      const [cid, aid] = k.split(':');
      if (Number(cid) === Number(params[0])) out.push({ achievement_id: aid!, progress: v.progress, unlocked_at: v.unlocked_at });
    }
    return out as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    statements.push({ sql, params });
    if (failWrites) throw new Error('DB weg');
    if (!sql.startsWith('INSERT INTO `character_achievements`')) throw new Error('unerwartet: ' + sql);
    for (let i = 0; i < params.length; i += 4) {
      const key = `${params[i]}:${params[i + 1]}`;
      const old = table.get(key);
      const progress = Math.max(old?.progress ?? 0, Number(params[i + 2]));
      table.set(key, { progress, unlocked_at: old?.unlocked_at ?? (params[i + 3] as string | null) });
    }
    return { affectedRows: params.length / 4, insertId: 0 };
  },
};
vi.mock('../src/server/core/db', () => ({ db: () => fakeDb }));

const A = await import('../src/server/character/achievements');

interface FakeChar {
  characterId: number;
  accountId: number;
  fullName: string;
  loaded: boolean;
  online: boolean;
  player: { id: number; char?: FakeChar; triggerEvent: (name: string, ...args: unknown[]) => void };
  level: number;
  car: boolean;
  truck: boolean;
  bike: boolean;
  boat: boolean;
  planeA: boolean;
  planeB: boolean;
  transport: boolean;
  ownHouse: number;
  marriedCharacterId: number;
  fractionId: number;
}
function makeChar(id: number, extra: Partial<FakeChar> = {}): FakeChar {
  const c: FakeChar = {
    characterId: id,
    accountId: 100 + id,
    fullName: `Test ${id}`,
    loaded: true,
    online: true,
    player: { id, triggerEvent: (name: string, ...args: unknown[]) => events.push({ player: c.player, name, args }) },
    level: 1,
    car: false,
    truck: false,
    bike: false,
    boat: false,
    planeA: false,
    planeB: false,
    transport: false,
    ownHouse: -1,
    marriedCharacterId: 0,
    fractionId: 0,
    ...extra,
  };
  c.player.char = c;
  return c;
}
type Ch = Parameters<typeof A.trackAchievement>[0];
const asChar = (c: FakeChar) => c as unknown as NonNullable<Ch>;

beforeEach(() => {
  A.resetAchievementsForTests();
  notes.length = 0;
  events.length = 0;
  statements.length = 0;
  table.clear();
  onlineChars.clear();
  failWrites = false;
});

describe('Definitionen', () => {
  it('20–30 Erfolge, eindeutige IDs (≤ 48 Zeichen, passt zu V053), Zielwert ≥ 1, Symbol und Texte vorhanden', () => {
    expect(A.ACHIEVEMENTS.length).toBeGreaterThanOrEqual(20);
    expect(A.ACHIEVEMENTS.length).toBeLessThanOrEqual(30);
    const ids = A.ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of A.ACHIEVEMENTS) {
      expect(a.id).toMatch(/^[a-z0-9_]{1,48}$/);
      expect(Number.isInteger(a.target) && a.target >= 1).toBe(true);
      expect(a.icon).toMatch(/^fas fa-/);
      expect(a.title.length).toBeGreaterThan(0);
      expect(a.description.length).toBeGreaterThan(0);
    }
  });
  it('keine Belohnung: Definitionen haben weder Geld- noch Item-Felder', () => {
    for (const a of A.ACHIEVEMENTS) expect(Object.keys(a).sort()).toEqual(['category', 'description', 'icon', 'id', 'stat', 'target', 'title']);
  });
});

describe('Zähler und Freischaltung', () => {
  it('Stufen teilen sich den Zähler; Freischaltung genau beim Zielwert mit Meldung und Ton', async () => {
    const c = makeChar(1);
    await A.loadAchievements(1, fakeDb);
    for (let i = 0; i < 99; i++) A.trackAchievement(asChar(c), 'harvests');
    expect(notes).toHaveLength(0);
    A.trackAchievement(asChar(c), 'harvests');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toContain('Grüner Daumen');
    expect(events.some((e) => e.name === 'sound_play')).toBe(true);
    const list = A.achievementList(asChar(c)).list;
    expect(list.find((x) => x.id === 'harvest_100')).toMatchObject({ unlocked: true, progress: 100 });
    expect(list.find((x) => x.id === 'harvest_1000')).toMatchObject({ unlocked: false, progress: 100, target: 1000 });
    A.trackAchievement(asChar(c), 'harvests');
    expect(notes).toHaveLength(1); // keine zweite Meldung
  });
  it('mehrere Einheiten auf einmal (Lose) und ungültige Schritte', async () => {
    const c = makeChar(2);
    await A.loadAchievements(2, fakeDb);
    A.trackAchievement(asChar(c), 'lotteryTickets', 0);
    A.trackAchievement(asChar(c), 'lotteryTickets', -5);
    A.trackAchievement(asChar(c), 'lotteryTickets', 1.5);
    expect(A.achievementList(asChar(c)).list.find((x) => x.id === 'lottery_1')!.progress).toBe(0);
    A.trackAchievement(asChar(c), 'lotteryTickets', 5);
    expect(A.achievementList(asChar(c)).list.find((x) => x.id === 'lottery_50')!.progress).toBe(5);
    expect(notes.map((n) => n.text.split(' – ')[0])).toEqual(['Glücksspieler']);
  });
  it('ohne geladenen Stand kein Fortschritt (z. B. Ladefehler)', () => {
    const c = makeChar(3);
    A.trackAchievement(asChar(c), 'fishCaught');
    A.trackAchievement(undefined, 'fishCaught');
    expect(A.achievementEntryForTests(3)).toBeUndefined();
    expect(notes).toHaveLength(0);
  });
});

describe('Zustands-Erfolge', () => {
  it('Sozialstufe, Lizenzen, Haus und Ehe; viele gleichzeitig → eine Sammelmeldung', async () => {
    const c = makeChar(4, { level: 12, car: true, ownHouse: 7, marriedCharacterId: 9 });
    await A.loadAchievements(4, fakeDb);
    A.checkStateAchievements(asChar(c));
    const unlocked = A.achievementList(asChar(c)).list.filter((x) => x.unlocked).map((x) => x.id);
    expect(unlocked.sort()).toEqual(['house_owner', 'level_10', 'level_5', 'license_car', 'married']);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toMatch(/^5 Erfolge freigeschaltet/);
    expect(A.achievementList(asChar(c)).list.find((x) => x.id === 'licenses_all')).toMatchObject({ progress: 1, target: 7 });
  });
  it('Zustandswerte zählen nur nach oben (Scheidung/Hausverkauf nehmen nichts weg)', async () => {
    const c = makeChar(5, { marriedCharacterId: 3, ownHouse: 2 });
    await A.loadAchievements(5, fakeDb);
    A.checkStateAchievements(asChar(c));
    c.marriedCharacterId = 0;
    c.ownHouse = -1;
    A.checkStateAchievements(asChar(c));
    const list = A.achievementList(asChar(c)).list;
    expect(list.find((x) => x.id === 'married')!.unlocked).toBe(true);
    expect(list.find((x) => x.id === 'house_owner')!.unlocked).toBe(true);
  });
  it('trackPayday zählt den Payday und prüft die Sozialstufe', async () => {
    const c = makeChar(6, { level: 5 });
    await A.loadAchievements(6, fakeDb);
    for (let i = 0; i < 10; i++) A.trackPayday(asChar(c));
    const list = A.achievementList(asChar(c)).list;
    expect(list.find((x) => x.id === 'payday_10')!.unlocked).toBe(true);
    expect(list.find((x) => x.id === 'level_5')!.unlocked).toBe(true);
  });
});

describe('Persistenz (gebündelt)', () => {
  it('kein Schreiben je Inkrement; ein INSERT … ON DUPLICATE KEY je Charakter mit nur geänderten Zeilen', async () => {
    const c = makeChar(7);
    await A.loadAchievements(7, fakeDb);
    statements.length = 0;
    for (let i = 0; i < 25; i++) A.trackAchievement(asChar(c), 'routeStops');
    expect(statements).toHaveLength(0);
    expect(await A.saveAchievements(7, fakeDb)).toBe(3); // route_1 (frei), route_100, route_500
    expect(statements).toHaveLength(1);
    expect(statements[0]!.sql).toMatch(/ON DUPLICATE KEY UPDATE `progress` = GREATEST/);
    expect(table.get('7:route_1')).toMatchObject({ progress: 1 });
    expect(table.get('7:route_1')!.unlocked_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(table.get('7:route_100')).toEqual({ progress: 25, unlocked_at: null });
    expect(await A.saveAchievements(7, fakeDb)).toBe(0); // nichts mehr offen
    A.trackAchievement(asChar(c), 'routeStops');
    expect(await A.saveAchievements(7, fakeDb)).toBe(2); // route_1 bleibt unverändert
  });
  it('Schreibfehler: Zeilen bleiben markiert und werden später geschrieben', async () => {
    const c = makeChar(8);
    await A.loadAchievements(8, fakeDb);
    A.trackAchievement(asChar(c), 'fishCaught');
    failWrites = true;
    await expect(A.saveAchievements(8, fakeDb)).rejects.toThrow('DB weg');
    failWrites = false;
    expect(await A.saveAchievements(8, fakeDb)).toBe(3);
    expect(table.get('8:fish_1')!.unlocked_at).not.toBeNull();
  });
  it('Laden: Zählerstand = höchster Fortschritt, freigeschaltete melden sich nicht erneut, fremde IDs ignoriert', async () => {
    table.set('9:fish_1', { progress: 1, unlocked_at: '2026-12-10 18:30:00' });
    table.set('9:fish_100', { progress: 42, unlocked_at: null });
    table.set('9:alter_erfolg', { progress: 3, unlocked_at: null });
    const c = makeChar(9);
    await A.loadAchievements(9, fakeDb);
    A.trackAchievement(asChar(c), 'fishCaught');
    const list = A.achievementList(asChar(c)).list;
    expect(list.find((x) => x.id === 'fish_1')).toMatchObject({ unlocked: true, unlockedAt: '10.12.2026' });
    expect(list.find((x) => x.id === 'fish_100')!.progress).toBe(43);
    expect(list.find((x) => x.id === 'fish_500')!.progress).toBe(43);
    expect(notes).toHaveLength(0);
    expect(list.some((x) => x.id === 'alter_erfolg')).toBe(false);
  });
  it('Speicherlauf verwirft Einträge abgemeldeter Charaktere erst nach dem Schreiben', async () => {
    const online = makeChar(10);
    const gone = makeChar(11);
    onlineChars.set(online.accountId, online);
    await A.loadAchievements(10, fakeDb);
    await A.loadAchievements(11, fakeDb);
    A.trackAchievement(asChar(gone), 'paintballKills');
    await A.saveAllAchievements(fakeDb);
    expect(table.has('11:paintball_10')).toBe(true);
    expect(A.achievementEntryForTests(11)).toBeUndefined();
    expect(A.achievementEntryForTests(10)).toBeDefined();
  });
});

describe('Gangwar (Listener onShopFightEnd)', () => {
  it('zählt nur Teilnehmer der Siegerseite, die noch in der Fraktion sind', async () => {
    const def = makeChar(12, { fractionId: 3 });
    const att = makeChar(13, { fractionId: 4 });
    const left = makeChar(14, { fractionId: 0 });
    for (const c of [def, att, left]) {
      onlineChars.set(c.accountId, c);
      await A.loadAchievements(c.characterId, fakeDb);
    }
    const fight = { ownerId: 3, attackerId: 4, defenders: new Set([12, 14]), attackers: new Set([13]) } as unknown as Parameters<typeof A.handleShopFightEnd>[0];
    A.handleShopFightEnd(fight, 3);
    expect(A.achievementList(asChar(def)).list.find((x) => x.id === 'gangwar_1')!.unlocked).toBe(true);
    expect(A.achievementList(asChar(att)).list.find((x) => x.id === 'gangwar_1')!.unlocked).toBe(false);
    expect(A.achievementList(asChar(left)).list.find((x) => x.id === 'gangwar_1')!.unlocked).toBe(false);
  });
});

describe('Anmeldung, Handy und /erfolge', () => {
  it('registriert Hooks, Timer, Event, Befehl und Gangwar-Listener; Laden/Verlassen über die Hooks', async () => {
    let listener: unknown;
    A.registerAchievements((fn) => (listener = fn));
    expect(listener).toBe(A.handleShopFightEnd);
    expect(timers).toEqual(expect.arrayContaining(['achievementsState', 'achievementsSave']));
    expect(onClientHandlers.has('achievements_request')).toBe(true);
    expect(commands.has('/erfolge')).toBe(true);

    table.set('15:tutorial_done', { progress: 1, unlocked_at: '2026-12-13 10:00:00' });
    const c = makeChar(15, { level: 5 });
    onlineChars.set(c.accountId, c);
    await hookFns.characterLoaded[0]!(c.player);
    expect(notes.map((n) => n.text.split(' – ')[0])).toEqual(['Angekommen']); // level_5 beim Laden geprüft

    onClientHandlers.get('achievements_request')!(c.player);
    const sent = events.find((e) => e.name === 'smartphone_setAchievements')!;
    const data = JSON.parse(String(sent.args[0]));
    expect(data.total).toBe(A.ACHIEVEMENTS.length);
    expect(data.unlocked).toBe(2);
    expect(data.list[0]).toMatchObject({ id: 'tutorial_done', unlocked: true, unlockedAt: '13.12.2026' });

    await commands.get('/erfolge')!({ p: c.player, c });
    expect(notes.at(-1)!.text).toMatch(/^2 von \d+ Erfolgen freigeschaltet\. Zuletzt: /);

    A.trackAchievement(asChar(c), 'fishCaught');
    await hookFns.playerLeaving[0]!(c.player);
    expect(table.get('15:fish_1')!.unlocked_at).not.toBeNull();
    expect(table.get('15:level_5')!.progress).toBe(5);
    expect(A.achievementEntryForTests(15)).toBeUndefined();
  });
});

describe('Ereignisquellen (je eine additive Zeile)', () => {
  const src = (f: string) => readFileSync(new URL(`../src/server/${f}`, import.meta.url), 'utf8');
  it.each([
    ['economy/route-jobs.ts', "trackAchievement(c, 'routeStops')"],
    ['economy/farming.ts', "trackAchievement(c, 'harvests')"],
    ['economy/fishing.ts', "trackAchievement(c, 'fishCaught')"],
    ['economy/payday.ts', 'trackPayday(c)'],
    ['economy/lottery.ts', "trackAchievement(c, 'lotteryTickets', count)"],
    ['vehicles/dealer.ts', "trackAchievement(cc, 'vehiclesBought')"],
    ['character/tutorial.ts', "trackAchievement(c, 'tutorial')"],
    ['events/paintball.ts', "trackAchievement(killer, 'paintballKills')"],
    ['main.ts', 'registerAchievements(onShopFightEnd)'],
  ])('%s enthält %s', (file, call) => {
    expect(src(file)).toContain(call);
  });
});
