import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Phase 3: Feiertage nach Datum (Ostern, Halloween, Weihnachten) und Admin-Event-Framework. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetEntityHealth: () => undefined,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

type Ch = import('../src/server/character/character').Character;
let HD: typeof import('../src/server/events/holidays');
let EF: typeof import('../src/server/events/event-framework');
let W: typeof import('../src/server/core/world');
let host: Ch;
let a: Ch;
let b: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as unknown as import('../src/server/core/db').Database);
  HD = await import('../src/server/events/holidays');
  EF = await import('../src/server/events/event-framework');
  W = await import('../src/server/core/world');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: first, lastname: 'Test', moneyBank: 0 });
    chars.characters.set(p.accountId, c);
    return c;
  };
  host = mk(1, 'Host');
  a = mk(2, 'Anna');
  b = mk(3, 'Ben');
});
beforeEach(() => {
  emitted.length = 0;
  EF.resetEventFramework();
  HD.resetHolidays();
  W.world.weather = 'EXTRASUNNY';
  W.world.eventName = '';
});

describe('Feiertage', () => {
  it('Ostersonntag richtig berechnet; Eiersuche Karfreitag bis Ostermontag', () => {
    const iso = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    expect([2021, 2026, 2027, 2028].map((y) => iso(HD.easterSunday(y)))).toEqual(['2021-4-4', '2026-4-5', '2027-3-28', '2028-4-16']);
    expect(HD.isEaster(new Date(2021, 3, 2))).toBe(true); // Bestand 2.–5. April 2021 = Karfreitag–Ostermontag
    expect(HD.isEaster(new Date(2021, 3, 5))).toBe(true);
    expect(HD.isEaster(new Date(2021, 3, 6))).toBe(false);
    expect(HD.isEaster(new Date(2026, 3, 2))).toBe(false); // 2026: Karfreitag ist der 3.4.
    expect(HD.isEaster(new Date(2026, 3, 3))).toBe(true);
  });
  it('Weihnachten XMAS, Halloween-Tag HALLOWEEN; danach altes Wetter zurück', () => {
    W.world.weather = 'CLEAR';
    HD.tickHolidays(new Date(2026, 11, 24, 12));
    expect(W.world.weather).toBe('XMAS');
    expect(emitted.filter((e) => e.name === 'player_weather').map((e) => e.args[0])).toEqual(['XMAS']);
    HD.tickHolidays(new Date(2026, 11, 27, 12));
    expect(W.world.weather).toBe('CLEAR');
    HD.tickHolidays(new Date(2026, 9, 31, 20));
    expect(W.world.weather).toBe('HALLOWEEN');
  });
  it('Admin ändert das Wetter am Feiertag: nach dem Feiertag bleibt seine Wahl; laufendes Admin-Event bleibt unberührt', () => {
    HD.tickHolidays(new Date(2026, 11, 24));
    W.world.weather = 'RAIN'; // /weather
    HD.tickHolidays(new Date(2026, 11, 27));
    expect(W.world.weather).toBe('RAIN');
    W.world.eventName = 'halloween';
    HD.tickHolidays(new Date(2026, 11, 25));
    expect(W.world.weather).toBe('RAIN');
  });
});

describe('Event-Framework', () => {
  it('anlegen, anmelden, Anmeldung schließen, nur ein Event zur Zeit', () => {
    coords.set(1, [100, 200, 30]);
    expect(EF.createEvent(host, '  Rennen <b>  ')).toBeNull();
    expect(EF.currentEvent()!.name).toBe('Rennen b');
    expect(notes(2)[0]).toContain('/eventjoin');
    expect(EF.createEvent(host, 'Zweites')).toContain('läuft bereits');
    expect(EF.join(a)).toBeNull();
    expect(EF.join(a)).toBe('Du bist bereits angemeldet.');
    EF.currentEvent()!.open = false;
    expect(EF.join(b)).toBe('Die Anmeldung ist geschlossen.');
  });
  it('Teleport merkt den Standort, back/leave bringt zurück', () => {
    coords.set(1, [100, 200, 30]);
    EF.createEvent(host, 'Versteck');
    coords.set(2, [5, 5, 5]);
    EF.join(a);
    expect(EF.teleportAll()).toBe(1);
    expect(coords.get(2)).toEqual([100, 200, 30]);
    expect(EF.backAll()).toBe(1);
    expect(coords.get(2)).toEqual([5, 5, 5]);
    EF.teleportAll();
    expect(EF.leave(a)).toBeNull();
    expect(coords.get(2)).toEqual([5, 5, 5]);
  });
  it('Punkte, Rangliste, Geldpreis je Platz einmal (max. 50.000), Ende meldet Rangliste', () => {
    EF.createEvent(host, 'Quiz');
    EF.join(a);
    EF.join(b);
    expect(EF.addPoints(a, 3)).toBeNull();
    EF.addPoints(b, 5);
    expect(EF.addPoints(host, 1)).toBe('Diese Person ist nicht angemeldet.');
    expect(EF.rankingText(EF.currentEvent()!)).toBe('1. Ben Test (5) · 2. Anna Test (3)');
    expect(EF.reward(1, 60_000)).toEqual({ error: 'Betrag 1 bis 50000 $.' });
    const r = EF.reward(1, 1000);
    expect('winner' in r && r.winner.name).toBe('Ben Test');
    expect(b.moneyBank).toBe(1000);
    expect(EF.reward(1, 1000)).toEqual({ error: 'Platz 1 wurde schon belohnt.' });
    expect(EF.reward(3, 10)).toEqual({ error: 'Es gibt keinen Platz 3.' });
    expect(EF.endEvent()).toBe('1. Ben Test (5) · 2. Anna Test (3)');
    expect(notes(2).at(-1)).toContain('1. Ben Test');
    expect(EF.currentEvent()).toBeNull();
  });
});
