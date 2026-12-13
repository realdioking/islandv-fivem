import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Phase 3 Heat: Anstieg, Schwellen-Hinweise an SAPD/FIB im Dienst, Abbau, Standortwechsel, Bestechung. */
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
let civ: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const hints = (src: number) => emitted.filter((e) => e.target === src && e.name === 'heat_hint');
const LAB = { x: 1000, y: 1000, z: 30 };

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
  civ = mk(2, 0);
  mk(3, 2, true);
  mk(4, 3, false);
});
beforeEach(() => {
  emitted.length = 0;
  H.resetHeatForTests();
  gang.moneyHand = 20_000;
});

describe('Heat', () => {
  it('Gang → Fraktions-Heat, Zivilist → Charakter-Heat', () => {
    expect(H.subjectOf(gang)).toBe('f:12');
    expect(H.subjectOf(civ)).toBe('c:200');
    H.addHeatFor(gang, 5, LAB);
    expect(H.heatOf('f:12')).toBe(5);
  });
  it('Tipp ab 40, Razzia ab 80 – je einmal, nur an Polizei im Dienst, Gebiet in der Nähe', () => {
    H.addHeat('f:12', 39, LAB, 0, () => 0.5);
    expect(notes(3)).toEqual([]);
    H.addHeat('f:12', 1, LAB, 0, () => 0.5);
    H.addHeat('f:12', 1, LAB, 0, () => 0.5);
    expect(notes(3)).toHaveLength(1);
    expect(notes(3)[0]).toContain('Anonymer Tipp');
    expect(notes(4)).toEqual([]); // FIB außer Dienst
    const [, x, y, , radius] = hints(3)[0]!.args as number[];
    expect(Math.hypot(x! - LAB.x, y! - LAB.y)).toBeLessThanOrEqual(300);
    expect(radius).toBe(500);
    H.addHeat('f:12', 40, LAB, 0, () => 0.5);
    expect(notes(3).at(-1)).toContain('Razzia-Hinweis');
    expect(H.heatOf('f:12')).toBe(81);
    H.addHeat('f:12', 50, LAB, 0, () => 0.5);
    expect(H.heatOf('f:12')).toBe(H.MAX_HEAT);
    expect(notes(3)).toHaveLength(2);
  });
  it('Abbau alle 10 min; Hinweis erst nach deutlichem Absinken wieder scharf', () => {
    H.addHeat('f:12', 45, LAB, 0, () => 0.5);
    expect(notes(3)).toHaveLength(1);
    H.decayHeat(); // 42
    H.addHeat('f:12', 1, LAB, 0, () => 0.5);
    expect(notes(3)).toHaveLength(1); // noch nicht erneut
    for (let i = 0; i < 4; i++) H.decayHeat(); // 43 → 31 (< 30? nein) → weiter
    H.decayHeat(); // 28 → unter 30: wieder scharf
    H.addHeat('f:12', 15, LAB, 0, () => 0.5);
    expect(notes(3)).toHaveLength(2);
    for (let i = 0; i < 20; i++) H.decayHeat();
    expect(H.heatEntry('f:12')).toBeUndefined();
  });
  it('Standortwechsel > 1 km senkt die Heat um 30 % (höchstens alle 6 h)', () => {
    H.addHeat('c:200', 30, LAB, 0);
    H.addHeat('c:200', 1, { x: 5000, y: 1000, z: 30 }, 1000);
    expect(H.heatOf('c:200')).toBeCloseTo(22);
    H.addHeat('c:200', 1, LAB, 2000);
    expect(H.heatOf('c:200')).toBeCloseTo(23);
  });
  it('Bestechung: $10.000 bar gegen −25, danach 1 h Pause', () => {
    expect(H.bribe(gang, 0)).toBe('Hier gibt es nichts zu vertuschen.');
    H.addHeat('f:12', 60, LAB, 0);
    expect(H.bribe(gang, 10)).toBeNull();
    expect(gang.moneyHand).toBe(10_000);
    expect(H.heatOf('f:12')).toBe(35);
    expect(H.bribe(gang, 20)).toContain('später');
    gang.moneyHand = 100;
    expect(H.bribe(gang, 4_000_000)).toContain('10000');
  });
  it('Preisaufschlag beim Händler nach eigener (Gang-)Heat, Razzia setzt zurück', () => {
    expect(H.heatPriceFactor(gang)).toBe(1);
    H.addHeat('f:12', 50, LAB, 0);
    expect(H.heatPriceFactor(gang)).toBeCloseTo(1.2);
    H.addHeat('f:12', 80, LAB, 0);
    expect(H.heatPriceFactor(gang)).toBeCloseTo(1.4);
    H.resetHeat('f:12');
    expect(H.heatOf('f:12')).toBe(0);
  });
  it('13.12.2026 V8: Heat-Aufschlag nur für Drogen/Gold, Waffen fest; Camper-Heat 1,5 je Kochen', () => {
    H.addHeat('f:12', 100, LAB, 0, () => 0.5);
    for (const drugOrGold of [27, 57, 71]) expect(H.heatPriceFactorFor(gang, drugOrGold)).toBeCloseTo(1.4);
    for (const weapon of [11, 33, 255, 337]) expect(H.heatPriceFactorFor(gang, weapon)).toBe(1);
    expect(H.heatPriceFactorFor(gang, 72)).toBe(1); // Papiere: weder Droge noch Gold
    expect(H.HEAT.camperCook).toBe(1.5);
    expect(H.HEAT.camperCookFiltered).toBe(0.6);
    H.resetHeat('f:12');
  });
});

describe('Speichern (12.12.2026)', () => {
  it('Heat wird mit 2 Nachkommastellen gespeichert (vorher auf ganze Zahlen gerundet)', async () => {
    H.addHeat('f:12', 12.346, LAB, 0, () => 0.5);
    const calls: unknown[][] = [];
    const q = { query: async () => [], execute: async (_sql: string, params: unknown[]) => (calls.push(params), { affectedRows: 1, insertId: 0 }) };
    await H.saveHeat(q as unknown as import('../src/server/core/db').Queryable);
    expect(calls.find((p) => p[0] === 'f:12')![1]).toBe(12.35);
  });
  it('Gesamtprüfung 13.12.2026: Schreibfehler → Eintrag bleibt geändert und wird beim nächsten Speichern erneut geschrieben', async () => {
    H.addHeat('f:12', 5, LAB, 0, () => 0.5);
    let fail = true;
    const calls: unknown[][] = [];
    const q = {
      query: async () => [],
      execute: async (_sql: string, params: unknown[]) => {
        if (fail) throw new Error('DB weg');
        calls.push(params);
        return { affectedRows: 1, insertId: 0 };
      },
    };
    await H.saveHeat(q as unknown as import('../src/server/core/db').Queryable);
    expect(calls).toHaveLength(0);
    fail = false;
    await H.saveHeat(q as unknown as import('../src/server/core/db').Queryable);
    expect(calls.some((p) => p[0] === 'f:12')).toBe(true);
  });
});
