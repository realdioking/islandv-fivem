import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * PLY-06 Tastenbelegung (Server) und Animationskern – Ablauftests mit nachgebildeten FiveM-Globals.
 * Ersetzt keinen Test auf einem echten FXServer (siehe docs/STATUS.md).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const shared = new Map<string, Map<string, unknown>>();
const coords = new Map<string, number[]>();
let vehicleOf = 0;
let weapon = 0xa2719263;

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? 'false' : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => vehicleOf,
  GetSelectedPedWeapon: () => weapon,
  Player: (src: string) => {
    if (!shared.has(String(src))) shared.set(String(src), new Map());
    const m = shared.get(String(src))!;
    return { state: { set: (k: string, v: unknown) => m.set(k, v) } };
  },
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query(): Promise<Row[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let c1: Ch;
let c2: Ch;

async function press(src: number, name: string, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  (await import('../src/server/keypress')).registerKeypress();
  const mk = (src: number, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `acc${src}`;
    p.data.set('adminlevel', level);
    p.data.set('voiceRange', 'Flüstern');
    const c = new chars.Character(p, p.accountId, src * 100);
    chars.characters.set(p.accountId, c);
    return c;
  };
  c1 = mk(1, 8);
  c2 = mk(2, 0);
  coords.set('2', [10, 0, 0]);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  vehicleOf = 0;
});

describe('Tasten (PLY-06)', () => {
  it('F12 schaltet den Admindienst und protokolliert die Taste', async () => {
    await press(1, 'press_f12');
    expect(c1.aduty).toBe(true);
    expect(executed.some((e) => e.sql.includes('`log_keypresss`') && e.params[1] === 'F12')).toBe(true);
    await press(2, 'press_f12'); // Level 0
    expect(c2.aduty).toBe(false);
  });

  it('F7 nur ab Level 5 und unbewaffnet', async () => {
    weapon = 0x1b06d571;
    await press(1, 'press_f7');
    expect(to(1, 'player_aShow')).toHaveLength(0);
    weapon = 0xa2719263;
    const before = c1.showName;
    await press(1, 'press_f7');
    expect(c1.showName).toBe(!before);
  });

  it('Y wechselt die Sprachreichweite; Megafon nur im Fraktionsdienst', async () => {
    await press(2, 'press_y');
    await press(2, 'press_y');
    expect(to(2, 'stats_voiceRange').map((e) => e.args[0])).toEqual([2, 3]);
    await press(2, 'press_y'); // kein Dienst → zurück auf Flüstern
    expect(to(2, 'stats_voiceRange').at(-1)!.args).toEqual([1]);
    c2.fractionId = 2;
    c2.duty = true;
    await press(2, 'press_y');
    await press(2, 'press_y');
    await press(2, 'press_y');
    expect(to(2, 'stats_voiceRange').at(-1)!.args).toEqual([4]);
  });

  it('J setzt den Helm ab und wieder auf (nicht im Fahrzeug)', async () => {
    c2.skin.prop[0] = { drawable: 17, texture: 2 };
    await press(2, 'press_j');
    expect(to(2, 'iv:skin:prop').at(-1)!.args).toEqual([0, -1, 0]);
    await press(2, 'press_j');
    expect(to(2, 'iv:skin:prop').at(-1)!.args).toEqual([0, 17, 2]);
    vehicleOf = 5;
    await press(2, 'press_j');
    expect(to(2, 'iv:skin:prop')).toHaveLength(2);
  });

  it('H spielt Hände-hoch und stoppt nach 3 s (playAnimation-Standarddauer)', async () => {
    vi.useFakeTimers();
    await press(2, 'press_h');
    expect(to(2, 'iv:anim:play').at(-1)!.args).toEqual(['mp_pol_bust_out', 'guard_handsup_loop', 49, true]);
    expect(c2.animation).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(c2.animation).toBe(false);
    expect(emitted.some((e) => e.name === 'Client:SyncStopAnim' && e.target === -1)).toBe(true);
    vi.useRealTimers();
    c2.handUp = false;
  });

  it('M setzt die Maske nur außerhalb des Medic-Dienstes', async () => {
    c2.fractionId = 1;
    c2.duty = true;
    c2.masked = false;
    await press(2, 'press_m');
    expect(c2.masked).toBe(false);
    c2.duty = false;
    c2.skin.cloth[1] = { drawable: 52, texture: 0 };
    await press(2, 'press_m');
    expect(c2.masked).toBe(true);
    expect(to(2, 'iv:skin:component').at(-1)!.args).toEqual([1, 52, 0]);
  });

  it('E bricht eine laufende Item-Aktion ab', async () => {
    c2.itemUse = true;
    c2.animation = true;
    const t = c2.task;
    await press(2, 'press_eWeste');
    expect(c2.itemUse).toBe(false);
    expect(c2.task).toBe(t + 1);
    expect(to(2, 'Client:StopAnimSmooth')).toHaveLength(1); // weich ausblenden statt hart abschneiden
    expect(to(2, 'Client:StopAnimInstant')).toHaveLength(0);
  });

  it('Zeigen wird an andere Spieler verteilt, nicht an sich selbst', async () => {
    await press(1, 'fpsync.update', 0.5, 0.25);
    expect(to(2, 'fpsync.update').at(-1)!.args).toEqual([1, 0.5, 0.25]);
    expect(to(1, 'fpsync.update')).toHaveLength(0);
    expect(shared.get('1')!.get('fingerpoint')).toBe(true);
    await press(1, 'pointingStop');
    expect(shared.get('1')!.get('fingerpoint')).toBe(false);
  });

  it('P lädt den Spieler bei allen im Umkreis von 50 m neu', async () => {
    await press(1, 'refreshPlayerPosition');
    expect(to(1, 'player_refresh').at(-1)!.args).toEqual([1]);
    expect(to(2, 'player_refresh').at(-1)!.args).toEqual([1]);
  });
});
