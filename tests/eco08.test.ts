import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** ECO-08 Casino: Roulette, Slots. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let C: typeof import('../src/server/economy/casino');
let a: Ch;
let b: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await Promise.resolve();
};
const at = (src: number, x: number, y: number) => coords.set(src, [x, y, 0]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 121, name: 'Casino Token', weight: 0 }]);
  C = await import('../src/server/economy/casino');
  C.registerCasino();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1);
  b = mk(2);
});
beforeEach(() => {
  emitted.length = 0;
  C.resetCasino();
  C.setCasinoData([{ x: 0, y: 0, z: 0 }], [{ x: 100, y: 0, z: 0 }]);
  for (const c of [a, b]) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
  }
  at(1, 1, 0);
  at(2, 1, 0);
});

describe('Roulette-Quoten', () => {
  it('Einzelzahl 5×, Null 7×, Spalten/Dutzende 3×, einfache Chancen 2×, Null verliert außen', () => {
    expect(C.roulettePrice(17, 17)).toBe(5);
    expect(C.roulettePrice(0, 0)).toBe(7);
    expect(C.roulettePrice(17, 18)).toBe(0);
    expect(C.roulettePrice(37, 36)).toBe(3);
    expect(C.roulettePrice(38, 35)).toBe(3);
    expect(C.roulettePrice(39, 34)).toBe(3);
    expect(C.roulettePrice(40, 12)).toBe(3);
    expect(C.roulettePrice(41, 13)).toBe(3);
    expect(C.roulettePrice(42, 24)).toBe(0);
    expect(C.roulettePrice(43, 18)).toBe(2);
    expect(C.roulettePrice(44, 2)).toBe(2);
    expect(C.roulettePrice(45, 11)).toBe(2);
    expect(C.roulettePrice(46, 1)).toBe(2);
    expect(C.roulettePrice(47, 1)).toBe(2);
    expect(C.roulettePrice(48, 19)).toBe(2);
    for (let f = 37; f <= 48; f++) expect(C.roulettePrice(f, 0)).toBe(0);
  });
});

describe('Roulette', () => {
  it('E am Tisch öffnet Fenster; Einsatz, 2-Wetten-Grenze, Auszahlung brutto, Verlust', async () => {
    a.inv.addItem(121, 1000);
    await fire('roulette_setBet', 1, 46, 100);
    expect(a.inv.getItemAmount(121)).toBe(1000); // ohne Fenster
    expect(C.pressERoulette(a.player, a)).toBe(true);
    expect(JSON.parse(String(to(1, 'window_show')[0]!.args[1]))).toEqual({ token: 1000, maximalToken: 50000, placeBetAllowed: true });
    await fire('roulette_setBet', 1, 46, 100);
    await fire('roulette_setBet', 1, 17, 50);
    await fire('roulette_setBet', 1, 18, 50);
    expect(notes(1)).toEqual(['Du hast 100 Token gesetzt!', 'Du hast 50 Token gesetzt!', 'Du kannst keine Wette mehr platzieren!']);
    expect(a.inv.getItemAmount(121)).toBe(850);
    C.closeBet();
    expect(to(1, 'roulette_stopBet')).toHaveLength(1);
    C.resolveRoulette(1); // Rot gewinnt (100 × 2), 17 verliert
    expect(a.inv.getItemAmount(121)).toBe(1050);
    expect(to(1, 'roulette_setResult').map((e) => e.args[0])).toEqual([200, -50]);
    expect(notes(1)).toContain('Gewonnen hat die Zahl: 1');
  });

  it('SEC-82: Einsatz über Bestand, negativ, über 50000, außerhalb der Setzphase, zu weit weg', async () => {
    a.inv.addItem(121, 1);
    C.pressERoulette(a.player, a);
    await fire('roulette_setBet', 1, 46, 1_000_000_000);
    await fire('roulette_setBet', 1, 46, -500);
    await fire('roulette_setBet', 1, 49, 1);
    expect(a.inv.getItemAmount(121)).toBe(1);
    a.inv.addItem(121, 60000);
    await fire('roulette_setBet', 1, 46, 50001);
    expect(a.inv.getItemAmount(121)).toBe(60001);
    C.closeBet();
    await fire('roulette_setBet', 1, 46, 10);
    expect(a.inv.getItemAmount(121)).toBe(60001);
    C.openBet();
    at(1, 50, 0);
    await fire('roulette_setBet', 1, 46, 10);
    expect(a.inv.getItemAmount(121)).toBe(60001);
    at(1, 1, 0);
    await fire('roulette_close', 1);
    await fire('roulette_setBet', 1, 46, 10);
    expect(a.inv.getItemAmount(121)).toBe(60001);
  });

  it('Takt 35/15/15 s, Spieler mehrfach am Tisch nur einmal benachrichtigt', () => {
    C.pressERoulette(b.player, b);
    C.pressERoulette(b.player, b);
    vi.advanceTimersByTime(C.BET_MS);
    expect(C.roulette.phase).toBe('spin');
    expect(notes(2).filter((t) => t === 'Die Kugel rollt!')).toHaveLength(1);
    vi.advanceTimersByTime(C.SPIN_MS);
    expect(C.roulette.phase).toBe('pause');
    vi.advanceTimersByTime(C.PAUSE_MS);
    expect(C.roulette.phase).toBe('bet');
    expect(notes(2)).toContain('Die neue Runde hat begonnen!');
  });
});

describe('Slots', () => {
  it('Symboltabelle und Gewinne wie Bestand', () => {
    expect([1, 2, 3, 10, 13, 47, 99].map(C.slotSymbol)).toEqual([0, 1, 2, 9, 0, 2, 7]);
    expect(C.slotMultiplier(1, 1, 1)).toBe(50);
    expect(C.slotMultiplier(0, 0, 0)).toBe(3);
    expect(C.slotMultiplier(9, 9, 9)).toBe(0);
    expect(C.slotMultiplier(5, 0, 0)).toBe(2);
    expect(C.slotMultiplier(5, 4, 4)).toBe(0);
    expect(C.slotMultiplier(5, 4, 0)).toBe(1);
  });

  it('E am Automaten: zu wenig Token; Spin bucht sofort ab, Ergebnis nach 6375 ms, kein Parallelspin', async () => {
    at(1, 101, 0);
    a.inv.addItem(121, 4999);
    expect(C.pressESlots(a.player, a)).toBe(true);
    expect(notes(1)).toContain('Du hast nicht genug Token!');
    a.inv.addItem(121, 15001);
    C.pressESlots(a.player, a);
    expect(to(1, 'window_show').at(-1)!.args).toEqual(['Slots', '20000']);
    const r = [0, 0, 0].map(() => (2 - 1 + 0.5) / 99); // Walze 2 → Jackpot
    let i = 0;
    C.startSlots(a.player, a, 10000, () => r[i++]!);
    expect(a.inv.getItemAmount(121)).toBe(10000);
    C.startSlots(a.player, a, 5000);
    expect(a.inv.getItemAmount(121)).toBe(10000);
    vi.advanceTimersByTime(6374);
    expect(to(1, 'slots_setresult')).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(to(1, 'slots_setresult')[0]!.args).toEqual([1, 1, 1, 500000]);
    expect(a.inv.getItemAmount(121)).toBe(510000);
  });

  it('SEC-82: Einsatz außerhalb 5000–15000, über Bestand oder fern vom Automaten wird abgelehnt', async () => {
    at(1, 101, 0);
    a.inv.addItem(121, 6000);
    await fire('slots_start', 1, 1_000_000_000);
    await fire('slots_start', 1, -5000);
    await fire('slots_start', 1, 4999);
    await fire('slots_start', 1, 7000);
    expect(a.inv.getItemAmount(121)).toBe(6000);
    at(1, 50, 0);
    await fire('slots_start', 1, 5000);
    expect(a.inv.getItemAmount(121)).toBe(6000);
  });
});
