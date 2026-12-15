import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Testserver: Aktionen an sich selbst (core/self-target.ts).
 * Je Bereich eine Stichprobe auf dem Testserver plus Gegenprobe live (kein Testserver → weiterhin abgelehnt).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const globalState = new Map<string, unknown>();
let testServer = false;
let settingRows: Row[] = [];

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
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
  GlobalState: { set: (k: string, v: unknown) => globalState.set(k, v) },
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerPing: () => 30,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetPlayerRoutingBucket: () => 0,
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
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('server_setting') ? settingRows : []) as T[];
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
let a: Ch;
let b: Ch;
let S: typeof import('../src/server/core/self-target');
let I: typeof import('../src/server/interaction');
let settings: typeof import('../src/server/core/server-settings');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1 },
    { itemID: 50, name: 'Kabelbinder', type_id: 6, weight: 0.1 },
    { itemID: 60, name: 'Wasser', type_id: 6, weight: 0.5 },
  ]);
  S = await import('../src/server/core/self-target');
  settings = await import('../src/server/core/server-settings');
  I = await import('../src/server/interaction');
  I.registerInteraction();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});
beforeEach(async () => {
  vi.useFakeTimers({ now: Date.now() });
  emitted.length = 0;
  executed.length = 0;
  testServer = false;
  settingRows = [];
  await settings.loadSettings(fakeDb);
  for (const c of [a, b]) {
    Object.assign(c, { dead: false, respawn: false, fractionId: 0, fracRank: 0, duty: false, moneyHand: 0, moneyBank: 0, cuffed: false, policeCuffed: false, itemUse: false, smgKnockdown: false });
    c.inv.removeItems();
  }
  coords.set('1', [100, 0, 30]);
  coords.set('2', [300, 0, 30]);
});
afterEach(() => vi.useRealTimers());

describe('Schalter allowSelfTarget', () => {
  it('live immer aus – auch wenn die Einstellung an ist', () => {
    expect(S.allowSelfTarget()).toBe(false);
    expect(S.selfBlocked(a, a)).toBe(true);
    expect(S.isAllowedSelf(a, a)).toBe(false);
  });
  it('Testserver: Standard an; andere Ziele bleiben unberührt', () => {
    testServer = true;
    expect(S.allowSelfTarget()).toBe(true);
    expect(S.selfBlocked(a, a)).toBe(false);
    expect(S.isAllowedSelf(a, a)).toBe(true);
    expect(S.selfBlocked(a, b)).toBe(false);
    expect(S.isAllowedSelf(a, b)).toBe(false);
  });
  it('Testserver mit Einstellung aus: abgelehnt; Global-State folgt der Einstellung', async () => {
    testServer = true;
    S.registerSelfTarget();
    expect(globalState.get('ivSelfTarget')).toBe(true);
    settingRows = [{ key: 'test.allowSelfTarget', value: 'false' }];
    await settings.loadSettings(fakeDb);
    expect(S.allowSelfTarget()).toBe(false);
    expect(globalState.get('ivSelfTarget')).toBe(false);
  });
});

describe('X-Menü an sich selbst', () => {
  it('Festnehmen: live nichts, Testserver fesseln und (gefesselt) wieder lösen', async () => {
    a.fractionId = 2;
    await call('menu_ped_cuff', 1, a.accountId);
    expect(a.policeCuffed).toBe(false);
    testServer = true;
    await call('menu_ped_cuff', 1, a.accountId);
    expect(a.policeCuffed).toBe(true);
    expect(to(1, 'player_setCuffed').at(-1)!.args).toEqual([true]);
    await call('menu_ped_cuff', 1, a.accountId);
    expect(a.policeCuffed).toBe(false);
    expect(to(1, 'player_setCuffed').at(-1)!.args).toEqual([false]);
  });
  it('Zivil fesselt sich nur mit Kabelbinder und verbraucht ihn', async () => {
    testServer = true;
    await call('menu_ped_cuff', 1, a.accountId);
    expect(a.cuffed).toBe(false);
    a.inv.addItem(50, 1);
    await call('menu_ped_cuff', 1, a.accountId);
    expect(a.cuffed).toBe(true);
    expect(a.inv.getItemAmount(50)).toBe(0);
  });
  it('Gefesselt dürfen andere Aktionen an sich selbst weiterhin nicht laufen', async () => {
    testServer = true;
    a.policeCuffed = true;
    await call('menu_ped_giveMoney', 1, a.accountId);
    expect(to(1, 'hud_show').length).toBe(0);
  });
  it('Geld an sich selbst: live kein Fenster; Testserver Nullsumme', async () => {
    a.moneyHand = 500;
    await call('menu_ped_giveMoney', 1, a.accountId);
    expect(to(1, 'hud_show').length).toBe(0);
    testServer = true;
    await call('menu_ped_giveMoney', 1, a.accountId);
    expect(to(1, 'hud_show').at(-1)!.args).toEqual(['GiveMoney', a.accountId]);
    await call('giveMoney_sendMoney', 1, 200, a.accountId);
    expect(a.moneyHand).toBe(500);
  });
  it('Durchsuchen: Testserver ohne Fesseln, live abgelehnt', async () => {
    const other = await import('../src/server/inventory/other');
    expect(other.canSearch(a, a)).toBe(false);
    expect(other.canDropOther(a, a)).toBe(false);
    testServer = true;
    expect(other.canSearch(a, a)).toBe(true);
    expect(other.canDropOther(a, a)).toBe(true);
    // fremde Person ohne Fesseln bleibt auch auf dem Testserver gesperrt
    coords.set('2', [100, 1, 30]);
    expect(other.canSearch(a, b)).toBe(false);
  });
});

describe('Gegenstand an sich selbst geben', () => {
  it('Testserver: Bestand bleibt gleich (keine Verdopplung, kein Verlust); live abgelehnt', async () => {
    const inv = await import('../src/server/inventory');
    a.inv.addItem(60, 3);
    await inv.giveItem(a.player, a, 60, 2, a.accountId);
    expect(a.inv.getItemAmount(60)).toBe(3);
    expect(notes(1).at(-1)!.text).toContain('zu weit');
    testServer = true;
    await inv.giveItem(a.player, a, 60, 2, a.accountId);
    expect(a.inv.getItemAmount(60)).toBe(3);
    expect(notes(1).at(-1)!.text).toContain('selbst');
    await inv.giveItem(a.player, a, 60, 5, a.accountId); // mehr als vorhanden: still abgelehnt
    expect(a.inv.getItemAmount(60)).toBe(3);
  });
});

describe('Admin: Ziel man selbst', () => {
  it('canTarget: live nur gegen niedrigere Ränge, Testserver auch gegen sich selbst', async () => {
    const { canTarget } = await import('../src/server/admin/target');
    const { setAdminLevel } = await import('../src/server/core/permissions');
    setAdminLevel(a.player, 4);
    expect(await canTarget(a.player, a.accountId)).toBe(false);
    testServer = true;
    expect(await canTarget(a.player, a.accountId)).toBe(true);
  });
  it('Zeitbann gegen sich selbst bleibt auch auf dem Testserver gesperrt', async () => {
    const { tbanAction } = await import('../src/server/admin/commands/warn');
    const { setAdminLevel } = await import('../src/server/core/permissions');
    setAdminLevel(a.player, 8);
    testServer = true;
    const err = await tbanAction(a.player, { online: a, accountId: a.accountId, displayName: 'Anna Test' }, 1, 'Test');
    expect(err).toContain('selbst');
  });
});

describe('Laptop: DMV-Lizenz an sich selbst', () => {
  it('live abgelehnt, Testserver ausgestellt', async () => {
    const driving = await import('../src/server/laptop/driving');
    Object.assign(a, { fractionId: 4, fracRank: 12, duty: true, car: false });
    await driving.giveLicense(a.player, a, 'Anna Test', 1);
    expect(a.car).toBe(false);
    expect(notes(1).at(-1)!.text).toContain('selbst');
    testServer = true;
    // DMVLIZENZ 15.12.2026: Gebühr 0 → ohne Zahlungsfenster (Zahlung selbst: tests/laptop-services.test.ts)
    const st = await import('../src/server/core/server-settings');
    await st.setSetting(fakeDb, 'dmv.licensePrice.car', 0, 1);
    await driving.giveLicense(a.player, a, 'Anna Test', 1);
    st.resetSettingValues();
    expect(a.car).toBe(true);
    expect(executed.some((e) => e.sql.includes('SET `car` = 1') && e.params[0] === a.characterId)).toBe(true);
  });
});

describe('Handy: Überweisung an sich selbst', () => {
  it('live abgelehnt; Testserver nur die Gebühr geht ab', async () => {
    const banking = await import('../src/server/phone/banking');
    a.inv.addItem(4, 1);
    a.moneyBank = 10_000;
    expect(banking.phoneTransfer(a, 'Anna Test', 1000)).toBe(false);
    expect(a.moneyBank).toBe(10_000);
    testServer = true;
    expect(banking.phoneTransfer(a, 'Anna Test', 1000)).toBe(true);
    expect(a.moneyBank).toBe(10_000 - banking.transferFee(1000));
  });
});

describe('Item auf die nächste Person (Kochsalz/Alkoholtest)', () => {
  it('ohne andere Person: live „niemand in der Nähe“, Testserver man selbst', async () => {
    const field = await import('../src/server/death/field-items');
    Object.assign(a, { fractionId: 2, fracRank: 5 });
    expect(field.useAlcoholTest(a.player, a)).toBe(false);
    expect(notes(1).at(-1)!.text).toContain('niemand');
    testServer = true;
    expect(field.useAlcoholTest(a.player, a)).toBe(true);
  });
});
