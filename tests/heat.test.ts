import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Phase 3 Händler-Heat: Umsatz → Heat → Preisaufschlag, Hinweise an SAPD/FIB im Dienst, Abbau, Razzia-Schließung, Bestechung. */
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
let H: typeof import('../src/server/fraction/heat');
let gang: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const hints = (src: number) => emitted.filter((e) => e.target === src && e.name === 'heat_hint');

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as unknown as import('../src/server/core/db').Database);
  H = await import('../src/server/fraction/heat');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number, duty = false): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty, moneyHand: 20_000 });
    chars.characters.set(p.accountId, c);
    return c;
  };
  gang = mk(1, 12);
  mk(2, 0);
  mk(3, 2, true);
  mk(4, 3, false);
});
beforeEach(() => {
  emitted.length = 0;
  H.resetHeatForTests();
  gang.moneyHand = 20_000;
});

const POS = { x: 1000, y: 1000, z: 30 };

describe('Händler-Heat', () => {
  it('steigt mit dem Umsatz (1 je $ 5.000, Waffenhändler je $ 25.000) und erhöht den Preis bis +40 %', () => {
    H.addSaleHeat(2, POS, 50_000, false);
    expect(H.heatOf(2)).toBe(10);
    expect(H.heatPriceFactor(2)).toBeCloseTo(1.04);
    H.addSaleHeat(6, POS, 250_000, true);
    expect(H.heatOf(6)).toBe(10);
    H.addSaleHeat(2, POS, 10_000_000, false);
    expect(H.heatOf(2)).toBe(H.MAX_HEAT);
    expect(H.heatPriceFactor(2)).toBeCloseTo(1.4);
  });
  it('Tipp ab 40, Razzia-Hinweis ab 80 – je einmal, nur an Polizei im Dienst, Gebiet in der Nähe', () => {
    H.addSaleHeat(2, POS, 195_000, false, () => 0.5); // 39
    expect(notes(3)).toEqual([]);
    H.addSaleHeat(2, POS, 5_000, false, () => 0.5);
    H.addSaleHeat(2, POS, 5_000, false, () => 0.5);
    expect(notes(3)).toHaveLength(1);
    expect(notes(3)[0]).toContain('Anonymer Tipp');
    expect(notes(4)).toEqual([]); // FIB außer Dienst
    const [, x, y, , radius] = hints(3)[0]!.args as number[];
    expect(Math.hypot(x! - POS.x, y! - POS.y)).toBeLessThanOrEqual(300);
    expect(radius).toBe(500);
    H.addSaleHeat(2, POS, 200_000, false, () => 0.5);
    expect(notes(3).at(-1)).toContain('Razzia-Hinweis');
    expect(notes(3)).toHaveLength(2);
  });
  it('Abbau 2 je 10 min; Hinweis erst nach deutlichem Absinken wieder scharf', () => {
    H.addSaleHeat(2, POS, 225_000, false, () => 0.5); // 45
    expect(notes(3)).toHaveLength(1);
    H.decayHeat(); // 43
    H.addSaleHeat(2, POS, 5_000, false, () => 0.5);
    expect(notes(3)).toHaveLength(1);
    for (let i = 0; i < 8; i++) H.decayHeat(); // 44 → 28: wieder scharf
    H.addSaleHeat(2, POS, 75_000, false, () => 0.5);
    expect(notes(3)).toHaveLength(2);
    for (let i = 0; i < 30; i++) H.decayHeat();
    expect(H.heatOf(2)).toBe(0);
  });
  it('Razzia: Heat 0 und 3 h geschlossen', () => {
    H.addSaleHeat(2, POS, 300_000, false);
    H.closeDealer(2, 1_000);
    expect(H.heatOf(2)).toBe(0);
    expect(H.isClosed(2, 1_000 + 3 * 3_600_000 - 1)).toBe(true);
    expect(H.isClosed(2, 1_000 + 3 * 3_600_000)).toBe(false);
  });
  it('Bestechung am Händler: $10.000 bar gegen −25, danach 1 h Pause', () => {
    expect(H.bribe(gang, 2, 0)).toBe('Hier gibt es nichts zu vertuschen.');
    H.addSaleHeat(2, POS, 300_000, false);
    expect(H.bribe(gang, 2, 10)).toBeNull();
    expect(gang.moneyHand).toBe(10_000);
    expect(H.heatOf(2)).toBe(35);
    expect(H.bribe(gang, 2, 20)).toContain('später');
    gang.moneyHand = 100;
    expect(H.bribe(gang, 2, 4_000_000)).toContain('10000');
  });
});
