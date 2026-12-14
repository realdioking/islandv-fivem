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
/** Gesamtprüfung 13.12.2026: Schreiben anhalten, bis der Test es freigibt (laufender Offline-Zähler) */
let writeGate: Promise<void> | null = null;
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
    if (writeGate) await writeGate;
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
  writeGate = null;
});

describe('Definitionen', () => {
  it('50–80 Erfolge (inkl. ACH-Erweiterung), eindeutige IDs (≤ 48 Zeichen, passt zu V053), Zielwert ≥ 1, Symbol und Texte vorhanden', () => {
    expect(A.ACHIEVEMENTS.length).toBeGreaterThanOrEqual(50);
    expect(A.ACHIEVEMENTS.length).toBeLessThanOrEqual(80);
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

    await onClientHandlers.get('achievements_request')!(c.player);
    const sent = events.find((e) => e.name === 'smartphone_setAchievements')!;
    const data = JSON.parse(String(sent.args[0]));
    expect(data.total).toBe(A.ACHIEVEMENTS.length);
    expect(data.unlocked).toBe(2);
    expect(data.list[0]).toMatchObject({ id: 'tutorial_done', unlocked: true, unlockedAt: '13.12.2026' });
    expect(data.season).toBeNull(); // ohne Saison-Anbieter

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
    ['modules.ts', 'registerAchievements(onShopFightEnd)'], // Modul-Manifest (14.12.2026): Einträge stehen in modules.ts statt main.ts
    // ACH-Erweiterung (13.12.2026)
    ['races/races.ts', "trackAchievement(c, 'racesFinished')"],
    ['races/races.ts', "trackAchievement(c, 'raceWeeklyBests')"],
    ['races/races.ts', "trackAchievement(charById(ranked[0].characterId), 'raceGroupWins')"],
    ['economy/hunting.ts', "if (hasHuntingLicense(c)) trackAchievement(c, 'huntKills')"],
    ['economy/competitions.ts', "trackAchievementById(x.characterId, 'compTournamentWins')"],
    ['economy/competitions.ts', "trackAchievementById(x.characterId, 'compWeeklyWins')"],
    ['economy/competitions.ts', 'setAchievementSeasonProvider(seasonEntries)'],
    ['vehicles/maintenance.ts', "trackAchievementById(c.characterId, 'maintenanceJobs')"],
    ['fraction/duty-time.ts', "trackAchievement(c, 'dutyMinutes', minutes)"],
    ['laptop/social.ts', "trackAchievement(c, 'socialPosts')"],
    ['laptop/social.ts', "addAchievementStateLoader('islapic', socialAchievementStats)"],
    ['crime/contracts.ts', "trackAchievementById(x.characterId, 'contractsDone')"],
  ])('%s enthält %s', (file, call) => {
    expect(src(file)).toContain(call);
  });
});

describe('ACH-Erweiterung: Kategorien, Einheiten, Zustände', () => {
  it('neue Kategorien Sport/Gemeinschaft/Untergrund; Einbruch, Schmuggel, Geldwäsche nur in „Untergrund“ (CRIMEX)', () => {
    const cats = new Set(A.ACHIEVEMENTS.map((a) => a.category));
    for (const c of ['Sport', 'Gemeinschaft', 'Untergrund']) expect(cats.has(c as never)).toBe(true);
    const stats = new Set<string>(A.ACHIEVEMENTS.map((a) => a.stat));
    for (const s of ['racesFinished', 'raceGroupWins', 'raceWeeklyBests', 'compPodiums', 'compWeeklyWins', 'compTournamentWins', 'huntKills', 'maintenanceJobs', 'dutyMinutes', 'socialPosts', 'socialLikes', 'socialFollowers', 'contractsDone']) {
      expect(stats.has(s)).toBe(true);
    }
    // CRIMEX 13.12.2026: Betreiberwunsch – Erfolge für Einbruch, Schmuggel, Geldwäsche jetzt vorhanden, aber nur in „Untergrund“
    // (vorher ausdrücklich keine; Details tests/crimex-achievements.test.ts)
    const crime = A.ACHIEVEMENTS.filter((a) => /burglary|smuggl|launder/i.test(`${a.id} ${a.stat}`));
    expect(crime.length).toBe(9);
    expect(crime.every((a) => a.category === 'Untergrund')).toBe(true);
    // jede Kategorie mehrstufig: jeder neue Zähler hat mindestens zwei Stufen
    for (const s of ['racesFinished', 'raceGroupWins', 'raceWeeklyBests', 'compPodiums', 'compWeeklyWins', 'compTournamentWins', 'huntKills', 'maintenanceJobs', 'dutyMinutes', 'socialPosts', 'socialLikes', 'socialFollowers', 'contractsDone']) {
      expect(A.ACHIEVEMENTS.filter((a) => a.stat === s).length).toBeGreaterThanOrEqual(2);
    }
  });
  it('Dienstzeit zählt intern in Minuten, Anzeige in Stunden (Einheit „Std.“)', async () => {
    const c = makeChar(20);
    await A.loadAchievements(20, fakeDb);
    A.trackAchievement(asChar(c), 'dutyMinutes', 599);
    let v = A.achievementList(asChar(c)).list.find((x) => x.id === 'duty_10h')!;
    expect(v).toMatchObject({ progress: 9, target: 10, unit: 'Std.', unlocked: false });
    A.trackAchievement(asChar(c), 'dutyMinutes', 1);
    v = A.achievementList(asChar(c)).list.find((x) => x.id === 'duty_10h')!;
    expect(v).toMatchObject({ progress: 10, target: 10, unlocked: true });
    expect(notes.at(-1)!.text).toContain('Im Dienst');
    expect(A.achievementList(asChar(c)).list.find((x) => x.id === 'race_1')!.unit).toBe('');
  });
  it('setAchievementState: nur nach oben, Meldung bei Freischaltung, ohne geladenen Stand ohne Wirkung', async () => {
    const c = makeChar(21);
    A.setAchievementState(asChar(c), 'socialFollowers', 50);
    expect(notes).toHaveLength(0);
    await A.loadAchievements(21, fakeDb);
    A.setAchievementState(asChar(c), 'socialFollowers', 12);
    expect(notes.map((n) => n.text.split(' – ')[0])).toEqual(['Bekanntes Profil']);
    A.setAchievementState(asChar(c), 'socialFollowers', 3); // Entfolgen nimmt nichts weg
    expect(A.achievementList(asChar(c)).list.find((x) => x.id === 'social_followers_50')!.progress).toBe(12);
  });
});

describe('ACH-Erweiterung: trackAchievementById (Empfänger evtl. offline)', () => {
  it('online mit geladenem Stand: im Speicher mit Meldung, kein DB-Zugriff', async () => {
    const c = makeChar(22);
    onlineChars.set(c.accountId, c);
    await A.loadAchievements(22, fakeDb);
    statements.length = 0;
    await A.trackAchievementById(22, 'contractsDone', 1, fakeDb);
    expect(notes.map((n) => n.text.split(' – ')[0])).toEqual(['Auftrag erledigt']);
    expect(statements).toHaveLength(0);
  });
  it('offline: lesen, erhöhen, sofort schreiben – nacheinander, ohne Rückschritt; ungültige Aufrufe ignoriert', async () => {
    table.set('23:comp_win_1', { progress: 0, unlocked_at: null });
    await Promise.all([A.trackAchievementById(23, 'compWeeklyWins', 1, fakeDb), A.trackAchievementById(23, 'compWeeklyWins', 1, fakeDb)]);
    expect(table.get('23:comp_win_1')!.unlocked_at).not.toBeNull();
    expect(table.get('23:comp_win_10')!.progress).toBe(2);
    expect(A.achievementEntryForTests(23)).toBeUndefined(); // nicht als geladen eingetragen
    expect(notes).toHaveLength(0); // offline: keine Meldung
    await A.trackAchievementById(0, 'compWeeklyWins', 1, fakeDb);
    await A.trackAchievementById(23, 'compWeeklyWins', 0, fakeDb);
    expect(table.get('23:comp_win_10')!.progress).toBe(2);
  });
  it('DB-Fehler offline: wird geloggt, wirft nicht', async () => {
    failWrites = true;
    await expect(A.trackAchievementById(24, 'compPodiums', 1, fakeDb)).resolves.toBeUndefined();
    expect(table.has('24:comp_podium_1')).toBe(false);
  });
  it('Gesamtprüfung 13.12.2026: Login wartet auf laufenden Offline-Zähler; Zähler während des Ladens landen im geladenen Stand', async () => {
    table.set('25:comp_win_1', { progress: 0, unlocked_at: null });
    let release = () => undefined as void;
    writeGate = new Promise<void>((r) => (release = r));
    const t1 = A.trackAchievementById(25, 'compWeeklyWins', 1, fakeDb); // offline, Schreiben hängt
    const login = A.loadAchievementsOnLogin(25, fakeDb);
    const t2 = A.trackAchievementById(25, 'compWeeklyWins', 1, fakeDb); // trifft während des Ladens ein
    await Promise.resolve();
    expect(A.achievementEntryForTests(25)).toBeUndefined(); // Laden wartet noch auf den Offline-Zähler
    release();
    writeGate = null;
    await Promise.all([t1, login, t2]);
    expect(A.achievementEntryForTests(25)!.stats.get('compWeeklyWins')).toBe(2);
    await A.saveAchievements(25, fakeDb);
    expect(table.get('25:comp_win_10')!.progress).toBe(2);
  });
  it('Gesamtprüfung 13.12.2026: Verlassen über die Kette – Zähler zwischen Speichern und Verwerfen geht nicht verloren', async () => {
    A.registerAchievements();
    const c = makeChar(26);
    onlineChars.set(c.accountId, c);
    await hookFns.characterLoaded.at(-1)!(c.player);
    A.trackAchievement(asChar(c), 'compWeeklyWins');
    let release = () => undefined as void;
    writeGate = new Promise<void>((r) => (release = r));
    const leaving = hookFns.playerLeaving.at(-1)!(c.player);
    onlineChars.delete(c.accountId);
    const late = A.trackAchievementById(26, 'compWeeklyWins', 1, fakeDb); // während des Speicherns beim Verlassen
    release();
    writeGate = null;
    await Promise.all([leaving, late]);
    expect(A.achievementEntryForTests(26)).toBeUndefined();
    expect(table.get('26:comp_win_10')!.progress).toBe(2);
  });
});

describe('ACH-Erweiterung: Zustands-Lader beim Laden, Saison, Abzeichen', () => {
  it('Lader anderer Systeme (IslaPic) laufen beim Laden; ein Fehler stört das Laden nicht', async () => {
    A.registerAchievements();
    A.addAchievementStateLoader('kaputt', async () => {
      throw new Error('DB weg');
    });
    A.addAchievementStateLoader('islapic', async () => [
      ['socialLikes', 120],
      ['socialFollowers', 4],
    ]);
    const c = makeChar(30);
    onlineChars.set(c.accountId, c);
    await hookFns.characterLoaded.at(-1)!(c.player);
    const list = A.achievementList(asChar(c)).list;
    expect(list.find((x) => x.id === 'social_likes_100')!.unlocked).toBe(true);
    expect(list.find((x) => x.id === 'social_followers_10')).toMatchObject({ progress: 4, unlocked: false });
    expect(notes.some((n) => n.text.includes('Beliebt'))).toBe(true);
  });
  it('Saison-Ziele: live vom Anbieter, nur Anzeige; Fehler blendet nur die Saison aus', async () => {
    const c = makeChar(31);
    await A.loadAchievements(31, fakeDb);
    expect((await A.achievementData(asChar(c))).season).toBeNull();
    A.setAchievementSeasonProvider(async (id) => ({ name: 'Winter 2026', label: '01.12.2026 – 31.12.2026', daysLeft: 19, entries: id === 31 ? 57 : 0 }));
    const d = await A.achievementData(asChar(c));
    expect(d.season).toMatchObject({ name: 'Winter 2026', daysLeft: 19 });
    expect(d.season!.goals.map((g) => [g.id, g.progress, g.unlocked])).toEqual([
      ['season_10', 10, true],
      ['season_50', 50, true],
      ['season_150', 57, false],
    ]);
    expect(d.total).toBe(A.ACHIEVEMENTS.length); // Saison zählt nicht in die Gesamtzahl
    A.setAchievementSeasonProvider(async () => {
      throw new Error('DB weg');
    });
    const e = await A.achievementData(asChar(c));
    expect(e.season).toBeNull();
    expect(e.list.length).toBe(A.ACHIEVEMENTS.length);
  });
  it('Abzeichen: geladener Stand (auch ungespeichert) oder DB; bis zu 3 neueste Titel', async () => {
    table.set('40:tutorial_done', { progress: 1, unlocked_at: '2026-12-01 10:00:00' });
    table.set('40:fish_1', { progress: 1, unlocked_at: '2026-12-10 10:00:00' });
    table.set('40:race_1', { progress: 1, unlocked_at: '2026-12-12 10:00:00' });
    table.set('40:level_5', { progress: 5, unlocked_at: '2026-12-11 10:00:00' });
    table.set('40:harvest_100', { progress: 20, unlocked_at: null });
    table.set('40:entfernt', { progress: 1, unlocked_at: '2026-12-13 10:00:00' });
    expect(await A.achievementBadge(40, fakeDb)).toEqual({ unlocked: 4, total: A.ACHIEVEMENTS.length, recent: ['Ziellinie', 'Angekommen', 'Petri Heil'] });
    const c = makeChar(40);
    await A.loadAchievements(40, fakeDb);
    A.trackAchievement(asChar(c), 'raceGroupWins');
    statements.length = 0;
    const b = await A.achievementBadge(40, fakeDb);
    expect(b.unlocked).toBe(5);
    expect(b.recent[0]).toBe('Erster im Ziel');
    expect(statements).toHaveLength(0);
    expect(await A.achievementBadge(41, fakeDb)).toEqual({ unlocked: 0, total: A.ACHIEVEMENTS.length, recent: [] });
  });
});
