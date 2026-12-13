import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-01 Geldautomaten. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const health = new Map<number, number>();
const bucket = new Map<string, number>();
const headings = new Map<number, number>();

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerPing: () => 30,
  GetEntityHealth: (ped: number) => health.get(ped) ?? 200,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: (ped: number) => headings.get(ped) ?? 0,
  SetEntityHeading: () => undefined,
  GetPlayerRoutingBucket: (src: string) => bucket.get(String(src)) ?? 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  RemoveWeaponFromPed: () => undefined,
  RemoveAllPedWeapons: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetSelectedPedWeapon: () => hashOf('WEAPON_PISTOL'),
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  NetworkGetEntityOwner: (e: number) => e,
  CancelEvent: () => undefined,
  CreateObjectNoOffset: () => 500,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DeleteEntity: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let interactionRows: Row[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('fraction_interaction') ? interactionRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Opfer
let b: Ch; // Täter / Medic
let A: typeof import('../src/server/economy/atm');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1 },
    { itemID: 7, name: 'Defibrilator', type_id: 6, weight: 1 },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 50, name: 'Kabelbinder', type_id: 6, weight: 0.1 },
    { itemID: 203, name: 'Sack', type_id: 6, weight: 0.2 },
  ]);
  A = await import('../src/server/economy/atm');
  (await import('../src/server/keypress')).registerKeypress();
  A.registerAtm();
  A.setAtms([{ id: 1, x: 100, y: 0, z: 30, name: 'Test' }]);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, bank: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.bankId = bank;
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna', 'IV-1');
  b = mk(2, 'Ben', 'IV-2');
});
beforeEach(() => {
  emitted.length = 0;
  for (const c of [a, b]) {
    c.moneyHand = 100;
    c.moneyBank = 1000;
    c.atmHistory.length = 0;
    c.dead = false;
  }
  coords.set('1', [100, 0.2, 30]);
  coords.set('2', [300, 0, 30]);
});

const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

describe('Geldautomat', () => {
  it('E am Automaten öffnet das Fenster mit Kontoauszug (null wenn leer)', async () => {
    const { pressE } = await import('../src/server/keypress/press-e');
    await pressE(a.player, a);
    const w = to(1, 'window_show').at(-1)!.args;
    expect(w[0]).toBe('Atm');
    expect(JSON.parse(String(w[1]))).toMatchObject({ bankID: 'IV-1', bankMoney: 1000, handMoney: 100, history: null });
    await pressE(b.player, b);
    expect(to(2, 'window_show').length).toBe(0);
  });
  it('abheben/einzahlen mit Prüfung und Kontoauszug mit Zeit', async () => {
    await call('atm_withdraw', 1, '250.5');
    // Phase 3: ganze Dollar – 250,5 wird kaufmännisch auf 251 gerundet
    expect(a.moneyBank).toBe(749);
    expect(a.moneyHand).toBe(351);
    expect(a.atmHistory[0]!.time).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
    await call('atm_deposit', 1, 1000);
    expect(notes(1).at(-1)!.text).toContain('nicht');
    await call('atm_deposit', 1, 50);
    expect(a.moneyHand).toBe(301);
  });
  it('SEC-01: negative und ungültige Beträge werden verworfen', async () => {
    await call('atm_transfer', 1, 'IV-2', -500);
    await call('atm_withdraw', 1, -500);
    await call('atm_deposit', 1, 'NaN');
    expect([a.moneyBank, a.moneyHand, b.moneyBank]).toEqual([1000, 100, 1000]);
  });
  it('Überweisung nur an eingeloggte Konten, sonst Hinweis (BUG-44)', async () => {
    await call('atm_transfer', 1, 'IV-2', 300);
    expect([a.moneyBank, b.moneyBank]).toEqual([700, 1300]);
    await call('atm_transfer', 1, 'IV-999', 100);
    expect(a.moneyBank).toBe(700);
    expect(notes(1).at(-1)!.text).toContain('nicht gefunden');
  });
  it('Gesamtprüfung 13.12.2026: Empfänger im Ausloggfenster (online = false) oder noch nicht geladen → keine Gutschrift', async () => {
    const before = [a.moneyBank, b.moneyBank];
    b.online = false;
    await call('atm_transfer', 1, 'IV-2', 100);
    b.online = true;
    b.loaded = false;
    await call('atm_transfer', 1, 'IV-2', 100);
    b.loaded = true;
    expect([a.moneyBank, b.moneyBank]).toEqual(before);
    expect(notes(1).at(-1)!.text).toContain('nicht erreichbar');
  });
  it('SEC-38: Eingaben nur am Automaten', async () => {
    await call('atm_withdraw', 2, 100);
    expect(b.moneyBank).toBe(1000);
  });
});

describe('Betreiberwunsch 13.12.2026 (nächster Geldautomat): Positionsliste an den Client', () => {
  it('nach dem Laden des Charakters genau ein atm_blipList mit Schalter und kompakter Liste [[x,y,z]]', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    expect(hooks.characterLoaded.names()).toContain('atm-blip');
    A.setAtms([
      { id: 1, x: 100, y: 0, z: 30, name: 'Test' },
      { id: 2, x: -12.345, y: 678.91, z: 2.04, name: 'Zwei' },
    ]);
    await hooks.characterLoaded.run(a.player);
    const sent = to(1, 'atm_blipList');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.args[0]).toBe(true);
    expect(JSON.parse(String(sent[0]!.args[1]))).toEqual([
      [100, 0, 30],
      [-12.3, 678.9, 2],
    ]);
    expect(to(2, 'atm_blipList')).toHaveLength(0);
    A.setAtms([{ id: 1, x: 100, y: 0, z: 30, name: 'Test' }]);
  });

  it('Einstellung atm.nearestBlip (Wirtschaft, Standard an): Abschalten schickt allen geladenen Charakteren eine leere Liste', async () => {
    const S = await import('../src/server/core/server-settings');
    const spec = S.settingSpec('atm.nearestBlip')!;
    expect(spec).toMatchObject({ type: 'bool', default: true, category: 'Wirtschaft' });
    await S.setSetting(fakeDb, 'atm.nearestBlip', false, 1);
    expect(A.nearestBlipEnabled()).toBe(false);
    for (const src of [1, 2]) {
      const last = to(src, 'atm_blipList').at(-1)!;
      expect(last.args).toEqual([false, '[]']);
    }
    await S.setSetting(fakeDb, 'atm.nearestBlip', null, 1);
    expect(to(1, 'atm_blipList').at(-1)!.args[0]).toBe(true);
  });
});
