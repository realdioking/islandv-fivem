import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Zeitgeber changePlayerStates, checkUnreadEmails, changePlayerTraining (SaveThreads.cs). */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const health = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  SetEntityHealth: (e: number, h: number) => health.set(e, h),
  GetEntityHealth: (e: number) => health.get(e) ?? 200,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let unread = 0;
/** Gesamtprüfung 13.12.2026: Ungelesen-Zähler als Sammelabfrage (IN + GROUP BY) – Fake liefert je ID eine Zeile */
const queries: { sql: string; params: readonly SqlParam[] }[] = [];
const unreadById = new Map<number, number>();
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queries.push({ sql, params });
    if (sql.includes('GROUP BY `character_id`')) {
      return params
        .map((id) => ({ character_id: Number(id), count: unreadById.get(Number(id)) ?? unread }))
        .filter((r) => r.count > 0) as unknown as T[];
    }
    return [{ count: unread }] as unknown as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};
type Ch = import('../src/server/character/character').Character;
let c: Ch;
let S: typeof import('../src/server/character/states');
const to = (name: string) => emitted.filter((e) => e.target === 1 && e.name === name);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/character/states');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  c = new chars.Character(p, 10, 100);
  c.loaded = true;
  c.online = true;
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  Object.assign(c, { foodLevel: 50, thirstLevel: 50, cooldownEat: false, cooldownDrink: false, aduty: false, dead: false, inPrison: false, pedId: 0, health: 100, trainingLevel: 100 });
});

describe('changePlayerStates', () => {
  it('Hunger und Durst −1, Anzeige an den Client', () => {
    S.stateTick(c);
    expect([c.foodLevel, c.thirstLevel]).toEqual([49, 49]);
    expect(to('stats_setHealthLevel')[0]!.args).toEqual([49, 49]);
    expect(to('stats_setTrainingLevel')[0]!.args).toEqual([100]);
  });
  it('Abklingzeit nach dem Essen/Trinken, Admindienst, Häftling, Ped: kein Abzug', () => {
    c.cooldownEat = true;
    S.stateTick(c);
    expect([c.foodLevel, c.thirstLevel]).toEqual([50, 49]);
    c.aduty = true;
    S.stateTick(c);
    expect(c.thirstLevel).toBe(49);
    c.aduty = false;
    c.inPrison = true;
    S.stateTick(c);
    c.inPrison = false;
    c.pedId = 5;
    S.stateTick(c);
    expect(c.thirstLevel).toBe(49);
  });
  it('Gesamtprüfung 13.12.2026: Abklingzeit als Zeitstempel – überlappende Pausen verlängern nur', () => {
    const t = 1_000_000_000;
    c.startEatCooldown(15 * 60_000, t);
    c.startEatCooldown(5 * 60_000, t + 60_000); // kürzere, spätere Pause
    c.startDrinkCooldown(2 * 60_000, t);
    S.stateTick(c, t + 6 * 60_000);
    expect([c.foodLevel, c.thirstLevel]).toEqual([50, 49]);
    S.stateTick(c, t + 15 * 60_000);
    expect([c.foodLevel, c.thirstLevel]).toEqual([49, 48]);
    c.startEatCooldown(20 * 60_000, t + 16 * 60_000); // längere Pause ersetzt die abgelaufene
    expect(c.cooldownEatUntil).toBe(t + 36 * 60_000);
  });
  it('Schaden alle 3 Minuten, je 5 für Hunger und Durst, nicht unter 20', () => {
    c.foodLevel = 0;
    c.thirstLevel = 0;
    const t0 = 1_000_000_000;
    S.stateTick(c, t0);
    expect(c.health).toBe(90);
    S.stateTick(c, t0 + 60_000);
    expect(c.health).toBe(90);
    S.stateTick(c, t0 + 180_000);
    expect(c.health).toBe(80);
    c.health = 24;
    S.stateTick(c, t0 + 360_000);
    expect(c.health).toBe(20);
    S.stateTick(c, t0 + 540_000);
    expect(c.health).toBe(20);
  });
});

describe('checkUnreadEmails', () => {
  it('Hinweis nur bei ungelesenen E-Mails, nicht wenn tot', async () => {
    unread = 0;
    await S.emailTick(c);
    expect(to('notification_send')).toHaveLength(0);
    unread = 3;
    await S.emailTick(c);
    expect(JSON.parse(String(to('notification_send')[0]!.args[0])).text).toBe('Sie haben 3 ungelesene E-Mail(s)!');
    c.dead = true;
    emitted.length = 0;
    await S.emailTick(c);
    expect(to('notification_send')).toHaveLength(0);
  });
});

describe('checkUnreadEmails gebündelt (Gesamtprüfung 13.12.2026)', () => {
  it('eine Abfrage für alle Spieler, Hinweis je Spieler mit eigener Anzahl, Übersprungene nicht abgefragt', async () => {
    const chars = await import('../src/server/character/character');
    const { players } = await import('../src/server/core/player');
    const mk = (src: number, id: number) => {
      const p = players.get(src);
      p.accountId = 1000 + src;
      const ch = new chars.Character(p, 1000 + src, id);
      Object.assign(ch, { loaded: true, online: true, dead: false, inPrison: false, pedId: 0 });
      return ch;
    };
    const a = mk(2, 201);
    const b = mk(3, 202);
    const jailed = mk(4, 203);
    jailed.inPrison = true;
    unread = 0;
    unreadById.clear();
    unreadById.set(201, 2);
    queries.length = 0;
    await S.emailTickAll([c, a, b, jailed]);
    expect(queries).toHaveLength(1);
    expect(queries[0]!.sql).toMatch(/WHERE `character_id` IN \(\?, \?, \?\) AND `read` = 0 GROUP BY `character_id`/);
    expect(queries[0]!.params).toEqual([100, 201, 202]);
    const notes = emitted.filter((e) => e.name === 'notification_send');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.target).toBe(2);
    expect(JSON.parse(String(notes[0]!.args[0])).text).toBe('Sie haben 2 ungelesene E-Mail(s)!');
    queries.length = 0;
    await S.emailTickAll([jailed]);
    expect(queries).toHaveLength(0);
    unreadById.clear();
  });
});

describe('TRAIN2: Tagesabbau statt stündlich −10', () => {
  it('erster Aufruf merkt nur den Tag, danach −5 je Online-Tag (Offline-Tage zählen nicht), nie unter 90', async () => {
    Object.assign(c, { trainingLevel: 125, trainingDecayDay: '' });
    S.trainingTick(c, '2026-12-19');
    expect(c.trainingLevel).toBe(125);
    expect(c.trainingDecayDay).toBe('2026-12-19');
    S.trainingTick(c, '2026-12-19');
    expect(c.trainingLevel).toBe(125);
    S.trainingTick(c, '2026-12-20');
    expect(c.trainingLevel).toBe(120);
    expect(to('updatePlayerTraining').at(-1)!.args).toEqual([120]);
    const save = executed.at(-1)!;
    expect(save.sql).toContain('`training_decay_day` = ?');
    expect(save.params).toEqual([120, 0, 0, null, '2026-12-20', 100]);
    S.trainingTick(c, '2027-01-02'); // 13 Tage Pause → nur ein Online-Tag: −5
    expect(c.trainingLevel).toBe(115);
    S.trainingTick(c, '2027-01-02');
    expect(c.trainingLevel).toBe(115);
    for (const d of ['03', '04', '05', '06', '07', '08']) S.trainingTick(c, `2027-01-${d}`);
    expect(c.trainingLevel).toBe(90);
    S.trainingTick(c, '2027-01-09');
    expect(c.trainingLevel).toBe(90);
  });
  it('Altbestand außerhalb 90–125 wird in den Bereich gesetzt', () => {
    Object.assign(c, { trainingLevel: -40, trainingDecayDay: '2026-12-19' });
    S.trainingTick(c, '2026-12-19');
    expect(c.trainingLevel).toBe(90);
  });
});

describe('TRAIN2: Essen/Trinken unter 10 % → −10', () => {
  it('je Bedürfnis einmal beim Unterschreiten, nicht jede Minute', () => {
    Object.assign(c, { trainingLevel: 115, foodLevel: 10, thirstLevel: 30, cooldownEatUntil: 0, cooldownDrinkUntil: 0 });
    S.stateTick(c, Date.now() + 50 * 86_400_000);
    expect(c.foodLevel).toBe(9);
    expect(c.trainingLevel).toBe(105);
    S.stateTick(c, Date.now() + 50 * 86_400_000);
    expect(c.trainingLevel).toBe(105);
    Object.assign(c, { thirstLevel: 10 });
    S.stateTick(c, Date.now() + 50 * 86_400_000);
    expect(c.trainingLevel).toBe(95);
    Object.assign(c, { foodLevel: 10, thirstLevel: 10 });
    S.stateTick(c, Date.now() + 50 * 86_400_000);
    expect(c.trainingLevel).toBe(90);
  });
});

describe('13.12.2026: Einstellungen (/settings) wirken live', () => {
  it('Hungerschaden, Intervall und Trainingsabbau aus den Einstellungen', async () => {
    const T0 = Date.now() + 10 * 86_400_000;
    const SS = await import('../src/server/core/server-settings');
    try {
      await SS.setSetting(fakeDb, 'character.hungerDamage', 8, 1);
      await SS.setSetting(fakeDb, 'training.decayPerDay', 3, 1);
      Object.assign(c, { foodLevel: 0, thirstLevel: 50 });
      S.stateTick(c, T0);
      expect(c.health).toBe(92);
      // Intervall 3 Minuten (Standard): 2 Minuten später kein weiterer Schaden, mit 1 Minute schon
      S.stateTick(c, T0 + 120_000);
      expect(c.health).toBe(92);
      await SS.setSetting(fakeDb, 'character.hungerDamageInterval', 1, 1);
      S.stateTick(c, T0 + 120_000);
      expect(c.health).toBe(84);
      Object.assign(c, { trainingLevel: 110, trainingDecayDay: '2026-12-01' });
      S.trainingTick(c, '2026-12-02');
      expect(c.trainingLevel).toBe(107);
      await SS.setSetting(fakeDb, 'training.decayPerDay', 0, 1);
      S.trainingTick(c, '2026-12-05');
      expect(c.trainingLevel).toBe(107);
    } finally {
      SS.resetSettingValues();
    }
  });
});
