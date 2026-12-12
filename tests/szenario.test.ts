import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-03 Szenarien, Tresor-Hack, Asservatenkammer, Ladenraub. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const created: { model: number; z: number; obj: number }[] = [];
const rotated = new Map<number, number>();
let nextObj = 1000;

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  CreateObjectNoOffset: (model: number, _x: number, _y: number, z: number) => {
    const obj = nextObj++;
    created.push({ model, z, obj });
    return obj;
  },
  SetEntityRotation: (e: number, pitch: number) => rotated.set(e, pitch),
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);
const selected = new Map<number, number>();
Object.assign(g, {
  GetHashKey: hash,
  GetSelectedPedWeapon: (ped: number) => selected.get(ped) ?? hash('WEAPON_UNARMED'),
  GetVehiclePedIsIn: () => 0,
  NetworkGetNetworkIdFromEntity: (e: number) => e,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(_sql: string): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let Z: typeof import('../src/server/fraction/szenario');
let R: typeof import('../src/server/economy/shoprob');
let Shop: typeof import('../src/server/economy/shop');
let slots: typeof import('../src/server/inventory/slots');
let cont: typeof import('../src/server/inventory/containers');
let svc: typeof import('../src/server/phone/service');
let gang: Ch; // 13
let human: Ch; // 31
let civ: Ch;
const cops: Ch[] = [];
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const at = (src: number, x: number, y: number, z: number) => coords.set(src, [x, y, z]);
const NOW = new Date(2026, 11, 12, 15, 0, 0);

const row = (over: Record<string, unknown> = {}) => ({
  id: 2, name: 'Staatsbank', lastDone: null, cooldown_hours: 8, cooldown_reset_minutes: 90, trigger_item_id: 66, isBadfrak: 1, isZivi: 0,
  min_online_json: null, storage_items_json: JSON.stringify([[{ item_id: 300, min: 5, max: 5 }], [{ item_id: 301, min: 1, max: 1 }]]),
  progress_phase_seconds: 90, notify_fraction_ids: '2,3', notify_message: 'Staatsbank', storage_open_minutes: 30, has_safe: 1,
  safe_position_json: JSON.stringify({ x: 50, y: 0, z: 0 }), safe_trigger_item_id: 232, safe_progress_seconds: 180, safe_open_minutes: 180,
  locations_json: JSON.stringify([
    { x: 10, y: 0, z: 0, radius: 2, type: 'trigger', storage_index: 0 },
    { x: 20, y: 0, z: 0, radius: 2, type: 'storage', storage_index: 0 },
    { x: 30, y: 0, z: 0, radius: 2, type: 'storage', storage_index: 1 },
  ]),
  safe_teleport_positions_json: JSON.stringify([{ x: 60, y: 0, z: 0 }, { x: 70, y: 0, z: 0 }]),
  ...over,
});

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: NOW });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 66, name: 'Schweißbrenner', weight: 1, usable: true },
    { itemID: 77, name: 'Brechstange', weight: 1, usable: true },
    { itemID: 232, name: 'Hacking Tool', weight: 0.5, usable: true },
    { itemID: 300, name: 'Goldbarren', weight: 1 },
    { itemID: 301, name: 'Schmuck', weight: 1 },
  ]);
  Z = await import('../src/server/fraction/szenario');
  R = await import('../src/server/economy/shoprob');
  Shop = await import('../src/server/economy/shop');
  slots = await import('../src/server/inventory/slots');
  cont = await import('../src/server/inventory/containers');
  svc = await import('../src/server/phone/service');
  const lab = await import('../src/server/fraction/laboratory');
  lab.registerLaboratories();
  Z.registerSzenarios();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'P' + src;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  gang = mk(1, 13, 10);
  human = mk(2, 31);
  civ = mk(3, 0);
  for (let i = 0; i < 16; i++) cops.push(mk(10 + i, i < 8 ? 2 : i < 12 ? 3 : 6));
  for (const c of cops) c.gtf = c.fractionId === 6; // GOV zählt nur mit GTF (getOnline)
});
beforeEach(() => {
  vi.setSystemTime(NOW);
  emitted.length = 0;
  executed.length = 0;
  Z.resetSzenarioState();
  R.resetShopRob();
  const s = Z.parseSzenario(row(), NOW);
  Z.rollStorages(s, () => 0);
  Z.setSzenarios([s]);
  for (const c of [gang, human, civ, ...cops]) {
    c.itemUse = false;
    c.task = 0;
    c.dead = false;
    c.duty = true;
    for (const id of [66, 77, 232, 300, 301]) c.inv.removeItem(id);
  }
});

describe('Szenario laden und Regeln', () => {
  it('Standardwerte, Cooldown aus lastDone (neu/alt), Fraktionsregeln, Zeittext', () => {
    const s = Z.parseSzenario({ id: 1, progress_phase_seconds: 0, progress_phase1_seconds: 60, progress_phase2_seconds: 30, cooldown_hours: null }, NOW);
    expect(s).toMatchObject({ cooldownHours: 8, resetMinutes: 90, triggerItemId: 66, progressSeconds: 90, storageOpenMinutes: 30, safeOpenMinutes: 180 });
    const future = Z.parseSzenario({ id: 1, lastDone: new Date(2026, 11, 12, 18, 0) }, NOW);
    expect(Z.inCooldown(future, NOW.getTime())).toBe(true);
    const legacy = Z.parseSzenario({ id: 1, lastDone: new Date(2026, 11, 12, 10, 0) }, NOW);
    expect(legacy.cooldownUntil!.getHours()).toBe(18);
    const off = Z.parseSzenario({ id: 1, cooldown_hours: 0, lastDone: new Date(2026, 11, 12, 18, 0) }, NOW);
    expect(Z.inCooldown(off, NOW.getTime())).toBe(false); // BUG-112: ≤ 0 sperrte für immer
    const both = { ...s, isBadfrak: true, isZivi: true };
    expect([0, 5, 11].map((f) => Z.fractionAllowed(both, f))).toEqual([true, false, true]);
    expect(Z.fractionAllowed({ ...s, isBadfrak: false, isZivi: false }, 11)).toBe(false);
    expect(Z.untilText(new Date(2026, 11, 12, 18, 5), NOW)).toBe('18:05 Uhr');
    expect(Z.untilText(new Date(2026, 11, 13, 8, 0), NOW)).toBe('13.12. 08:00 Uhr');
  });
});

describe('Schweißbrenner-Start', () => {
  it('kein Trigger, falsche Fraktion, Mindestanzahl', () => {
    gang.inv.addItem(66);
    at(1, 500, 0, 0);
    Z.torchSzenario(gang.player, gang, NOW);
    expect(notes(1)).toContain('Du bist nicht an einer Szenario-Position oder der Trigger-Bereich wurde nicht getroffen.');
    at(3, 10, 0, 0);
    Z.torchSzenario(civ.player, civ, NOW);
    expect(notes(3)).toContain('Deine Fraktion darf dieses Szenario nicht starten.');
    Z.szenarioById(2)!.minOnline = { fractionIds: [2], min: 99 };
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, NOW);
    expect(notes(1)).toContain('Du kannst derzeit kein weiteres Scenario machen!');
  });
  it('Erfolg: Lager offen, Cooldown gespeichert, globale Sperre, Meldungen', async () => {
    gang.inv.addItem(66, 2);
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, NOW, () => 0.5);
    expect(Z.szenarioActive()).toBe(true);
    expect(notes(10)).toContain('Es wurde ein Überfall auf das Staatsbank Tresor gemeldet!');
    expect(notes(24)).toHaveLength(0); // GOV nicht in notify_fraction_ids
    await vi.advanceTimersByTimeAsync(90_000);
    expect(Z.szenarioActive()).toBe(false);
    expect(gang.inv.getItemAmount(66)).toBe(1);
    expect(notes(1)).toContain('Das Staatsbank Tresor wurde aufgebrochen!');
    expect(Z.szenarioById(2)!.open.has(0)).toBe(true);
    expect(executed.some((e) => e.sql.includes('UPDATE `szenario` SET `lastDone`'))).toBe(true);
    Z.torchSzenario(gang.player, gang, new Date());
    expect(notes(1).at(-1)).toMatch(/^Dieses Szenario kann erst wieder angegriffen werden \(Cooldown bis /);
    Z.szenarioById(2)!.cooldownUntil = null;
    Z.torchSzenario(gang.player, gang, new Date());
    expect(notes(1).at(-1)).toMatch(/^Ein anderes Szenario wurde gerade abgeschlossen/);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(Z.szenarioById(2)!.open.size).toBe(0);
  });
  it('Abbruch mit E: Sperre sofort frei, keine weiteren Überfall-Meldungen (BUG-108)', async () => {
    gang.inv.addItem(66);
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, NOW);
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(Z.szenarioActive()).toBe(false);
    emitted.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(notes(10)).toHaveLength(0);
    expect(gang.inv.getItemAmount(66)).toBe(1);
  });
});

describe('Szenario-Lager', () => {
  const move = (c: Ch, code: number, itemId: number, amount: number) =>
    slots.inventorySlot(code)!.release!({ p: c.player, c, oldInv: code, newInv: 0, itemId, amount, typeId: 0, weight: amount });
  it('Staatsbank nur offen und am Lager, Entnahme aus dem Lager am Standort (BUG-107)', () => {
    const sz = Z.szenarioById(2)!;
    at(1, 20, 0, 0);
    expect(cont.findContainers(gang.player, gang).has('stateBank')).toBe(false);
    expect(move(gang, 6, 300, 1)).toBe('abort');
    sz.open.add(0);
    expect(cont.findContainers(gang.player, gang).get('stateBank')!.items).toEqual([[300, 5]]);
    expect(move(gang, 6, 300, 6)).toBe('fail');
    expect(move(gang, 6, 300, 5)).toBe('ok');
    expect(sz.storages.get(0)!.size).toBe(0);
    at(1, 30, 0, 0); // Lager 1 ist zu
    expect(move(gang, 6, 301, 1)).toBe('abort');
    at(2, 20, 0, 0);
    expect(move(human, 6, 300, 1)).toBe('abort'); // Fraktion 31 nicht Staatsbank
  });
  it('Flecca über Platz 11 ohne Itemverlust im Labor (BUG-107)', () => {
    const fl = Z.parseSzenario(row({ id: 3 }), NOW);
    Z.rollStorages(fl, () => 0);
    fl.open.add(0);
    Z.setSzenarios([Z.szenarioById(2)!, fl]);
    at(3, 20, 0, 0);
    expect(cont.findContainers(civ.player, civ).get('flecca')!.items).toEqual([[300, 5]]);
    expect(move(civ, 11, 300, 2)).toBe('ok');
    expect(fl.storages.get(0)!.get(300)).toBe(3);
    at(1, 20, 0, 0);
    expect(move(gang, 11, 300, 1)).toBe('abort');
  });
});

describe('Tresor-Hack und Teleport', () => {
  it('Hack öffnet den Tresor, Sperre endet mit dem Tresor (BUG-109)', async () => {
    gang.inv.addItem(232);
    at(1, 50, 0, 0);
    Z.useHackTool(gang.player, gang, () => 0.9);
    expect(Z.szenarioActive()).toBe(true);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(notes(1)).toContain('Schloss gehackt!');
    expect(gang.itemUse).toBe(false);
    expect(gang.inv.getItemAmount(232)).toBe(1);
    at(1, 60, 0, 0);
    expect(Z.pressESafeTeleport(gang.player)).toBe(true);
    expect(coords.get(1)).toEqual([70, 0, 0]);
    await vi.advanceTimersByTimeAsync(180 * 60_000);
    expect(Z.szenarioActive()).toBe(false);
    expect(Z.pressESafeTeleport(gang.player)).toBe(false);
  });
});

describe('Asservatenkammer', () => {
  it('zu wenig Staat im Dienst, dann Aufbruch; Lager nach 10 min wieder zu (BUG-109)', async () => {
    gang.inv.addItem(77);
    at(1, Z.EVIDENCE_POS.x, Z.EVIDENCE_POS.y, Z.EVIDENCE_POS.z);
    cops[0]!.duty = false;
    Z.useCrowbar(gang.player, gang);
    expect(notes(1)).toContain('Die Kammer kann nicht aufgebrochen werden!');
    cops[0]!.duty = true;
    Z.useCrowbar(gang.player, gang);
    expect(notes(10)).toContain('Die Asservatenkammer wird aufgebrochen!');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(gang.inv.getItemAmount(77)).toBe(0);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(Z.lspdStorageOpen).toBe(true);
    expect(notes(1)).toContain('Du hast das Schloss aufgebrochen!');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(Z.lspdStorageOpen).toBe(false);
    expect(Z.szenarioActive()).toBe(false);
  });
});

describe('Ladenraub /rob', () => {
  const shop = () => ({
    id: 9, name: 'LTD', description: 'Grove', x: 200, y: 0, z: 0, r: 0, fill: { x: 0, y: 0, z: 0 }, owningFrac: 0, ownerBusinessId: 0,
    isGunstore: false, shoprobAllowed: true, sellable: false, price: 0, items: new Map(),
  });
  it('Waffe nötig, Szenario blockiert (BUG-110), Beute alle 20 s, Ende beim Verlassen', async () => {
    Shop.setShops([shop()]);
    at(3, 200, 1, 0);
    civ.moneyHand = 0;
    R.rob(civ.player, civ, () => 0);
    expect(svc.serviceCalls('lspd').size).toBe(0);
    selected.set(3, hash('WEAPON_PISTOL'));
    gang.inv.addItem(66);
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, NOW);
    R.rob(civ.player, civ, () => 0);
    expect(notes(3)).toContain('Du kannst den Laden derzeit nicht ausrauben!');
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    R.rob(civ.player, civ, () => 0);
    expect(notes(10)).toContain('Es wird ein Laden ausgeraubt. Laden: Grove');
    expect([...svc.serviceCalls('lspd').values()].at(-1)).toMatchObject({ name: 'Ladenbesitzer', text: 'Hilfe mein Laden wird überfallen!' });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(civ.moneyHand).toBe(400);
    at(3, 300, 0, 0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(notes(3)).toContain('Du hast aufgehört den Laden auszurauben!');
    at(3, 200, 1, 0);
    R.rob(civ.player, civ, () => 0); // Laden 2 h gesperrt
    expect(civ.moneyHand).toBe(400);
    expect(R.shopRobCooldown(Date.now() + 16 * 60_000)).toBe(true);
    expect(R.shopRobCooldown(Date.now() + 121 * 60_000)).toBe(false);
  });
});
