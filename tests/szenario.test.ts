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
  // SZCAP: Fahrzeug-Dimension und Treffer (weapons/damage.ts)
  GetEntityRoutingBucket: (e: number) => buckets.get(e) ?? 0,
  NetworkGetEntityFromNetworkId: (id: number) => id,
  IsPedAPlayer: () => true,
  NetworkGetEntityOwner: (e: number) => e,
  GetPedArmour: () => 0,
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
    expect(notes(10)).toContain('Es wurde ein Überfall auf das Staatsbank Tresor gemeldet! Cap: Staat 10 / Angreifer 10');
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

/* Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap) */
describe('Dynamisches Szenario-Cap', () => {
  type Cap = typeof import('../src/server/fraction/szenario-cap');
  let C: Cap;
  let perm: typeof import('../src/server/core/permissions');
  let settings: typeof import('../src/server/core/server-settings');
  let registry: typeof import('../src/server/chat/registry');
  beforeAll(async () => {
    C = await import('../src/server/fraction/szenario-cap');
    perm = await import('../src/server/core/permissions');
    settings = await import('../src/server/core/server-settings');
    registry = await import('../src/server/chat/registry');
  });
  beforeEach(() => settings.resetSettingValues());
  const base = { dynamic: true, baseState: 10, baseBad: 10, history: 5, step: 1, maxBonus: 5 };
  const payloads = (src: number) => to(src, 'szenario_cap_update').map((e) => JSON.parse(String(e.args[0])) as Record<string, unknown>);
  const results = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `szenario_result`'));
  /** bisherige Regel (vor SZCAP): ohne Gefecht werten */
  const oldRule = () => settings.setSetting(fakeDb, 'szenario.capCountWithoutFight', true, 0);
  const startGang = () => {
    gang.inv.addItem(66);
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, new Date(), () => 0.9);
    expect(Z.szenarioActive()).toBe(true);
  };

  it('computeCaps: Saldo aus den letzten N, Bonus je Überhang mit Obergrenze, aus = Grundwert', () => {
    expect(C.computeCaps([], base)).toMatchObject({ stateMax: 10, badMax: 10, saldo: 0 });
    expect(C.computeCaps(['bad', 'bad', 'bad', 'state'], base)).toMatchObject({ stateMax: 12, badMax: 10, badWins: 3, stateWins: 1, saldo: 2 });
    expect(C.computeCaps(['state', 'state', 'state', 'state'], base)).toMatchObject({ stateMax: 10, badMax: 14, saldo: -4 });
    expect(C.computeCaps(['bad', 'bad', 'bad', 'bad', 'bad', 'bad', 'bad'], base)).toMatchObject({ stateMax: 15, badWins: 5 }); // nur letzte 5
    expect(C.computeCaps(['bad', 'bad', 'bad', 'bad'], { ...base, step: 2 })).toMatchObject({ stateMax: 15 }); // min(8, 5)
    expect(C.computeCaps(['state', 'state', 'bad', 'bad', 'bad'], { ...base, history: 2 })).toMatchObject({ stateMax: 10, badMax: 12 });
    expect(C.computeCaps(['bad', 'bad', 'bad'], { ...base, dynamic: false })).toMatchObject({ stateMax: 10, badMax: 10, saldo: 3 });
    expect(C.computeCaps(['bad', 'state'], base)).toMatchObject({ stateMax: 10, badMax: 10 });
  });

  it('trackCount: Spitzenwerte, Meldung erst nach der Kulanzzeit und nur einmal, Unterschreiten setzt die Zeit zurück', () => {
    const cap = C.newCapRun({ stateMax: 2, badMax: 3 });
    expect(C.trackCount(cap, 'state', 3, 0, 30_000)).toBe(false);
    expect(C.trackCount(cap, 'state', 2, 20_000, 30_000)).toBe(false); // wieder unter der Grenze
    expect(C.trackCount(cap, 'state', 4, 25_000, 30_000)).toBe(false);
    expect(C.trackCount(cap, 'state', 4, 50_000, 30_000)).toBe(false); // erst 25 s am Stück
    expect(C.trackCount(cap, 'state', 4, 55_000, 30_000)).toBe(true);
    expect(C.trackCount(cap, 'state', 5, 90_000, 30_000)).toBe(false); // nur einmal je Lauf
    expect(C.trackCount(cap, 'bad', 3, 90_000, 30_000)).toBe(false); // gleich Grenze = erlaubt
    expect(cap).toMatchObject({ statePeak: 5, badPeak: 3, overReported: { state: true, bad: false } });
  });

  it('Tresor aufgebrochen → Angreifer-Sieg gespeichert (bisherige Regel); nächster Start: Staat +1', async () => {
    await oldRule();
    startGang();
    expect(notes(1).at(-1)).toBe('Überfall gestartet. Cap: Staat 10 / Angreifer 10');
    for (const c of cops) at(c.player.id, 900, 0, 0); // Staat außerhalb
    at(10, 12, 0, 0);
    Z.capTick();
    expect(payloads(1).at(-1)).toEqual({ stateCap: 1, badCap: 1, stateMax: 10, badMax: 10, badName: 'Fraktion 13' });
    expect(payloads(10).at(-1)).toEqual({ stateCap: 1, badCap: 1, stateMax: 10, badMax: 10, badName: null }); // Staat sieht „Angreifer“
    await vi.advanceTimersByTimeAsync(90_000);
    expect(Z.szenarioActive()).toBe(false);
    expect(results()).toHaveLength(1);
    expect(results()[0]!.params.slice(0, 9)).toEqual([2, 13, 'bad', 1, 1, 10, 10, 0, 0]);
    expect(results()[0]!.params.slice(13)).toEqual([0, 0, 0, 'done', 'old_rule', 0, 0]); // kein Gefecht → keine Beteiligten

    expect(C.capHistoryOf(13)).toEqual(['bad']);
    Z.szenarioById(2)!.cooldownUntil = null;
    Z.resetSzenarioState(); // globale Sperre – Bilanz danach wieder setzen
    for (let i = 0; i < 3; i++) await C.recordSzenarioResult(2, 13, 'bad', C.newCapRun({ stateMax: 10, badMax: 10 }));
    emitted.length = 0;
    startGang();
    expect(notes(10)).toContain('Es wurde ein Überfall auf das Staatsbank Tresor gemeldet! Cap: Staat 13 / Angreifer 10');
    expect(Z.runningSzenario()!.cap).toMatchObject({ stateMax: 13, badMax: 10 });
    for (const c of cops) at(c.player.id, 0, 0, 0);
    gang.task += 1; // Lauf beenden, damit nichts in den nächsten Test läuft
    await vi.advanceTimersByTimeAsync(1000);
  });

  it('Gesamtprüfung 13.12.2026 (Perf.): Cap-Anzeige nur bei Änderung senden, unverändert höchstens alle 30 s', async () => {
    Z.resetSzenarioState();
    startGang();
    for (const c of cops) at(c.player.id, 900, 0, 0);
    at(10, 12, 0, 0);
    const count = (src: number) => to(src, 'szenario_cap_update').length;
    Z.capTick();
    const first = [count(1), count(10)];
    expect(first[0]).toBeGreaterThan(0);
    Z.capTick();
    Z.capTick();
    expect([count(1), count(10)]).toEqual(first); // unverändert → nichts gesendet
    at(cops[1]!.player.id, 12, 0, 0); // zweiter Beamter kommt dazu → neuer Stand
    Z.capTick();
    expect(count(1)).toBe(first[0]! + 1);
    expect(payloads(1).at(-1)).toMatchObject({ stateCap: 2, badCap: 1 });
    await vi.advanceTimersByTimeAsync(Z.CAP_RESEND_MS);
    const before = count(1);
    expect(Z.szenarioActive()).toBe(true);
    Z.capTick();
    expect(count(1)).toBe(before + 1); // Sicherheitsnetz
    for (const c of cops) at(c.player.id, 900, 0, 0);
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
  });

  it('Gesamtprüfung 13.12.2026: Abbruch ohne Staat im Umkreis zählt nicht; kurze Sperre nach jedem Abbruch', async () => {
    for (const c of cops) at(c.player.id, 900, 0, 0); // Staat nie in der Nähe
    for (let i = 0; i < 5; i++) {
      Z.resetSzenarioState(); // Abbruch-Sperre aufheben, Bilanz zurücksetzen (wie Neustart) – Bilanz darf nicht wachsen
      startGang();
      Z.capTick();
      gang.task += 1; // Selbstabbruch
      await vi.advanceTimersByTimeAsync(1000);
      expect(Z.szenarioActive()).toBe(false);
    }
    // SZCAP: gespeichert, aber nicht gewertet (keine Begegnung)
    expect(results().map((r) => [r.params[2], r.params[17]])).toEqual(Array.from({ length: 5 }, () => ['none', 'no_encounter']));
    expect(C.capHistoryOf(13)).toEqual([]);
    // Sperre nach dem Abbruch (Standard 10 min), danach wieder startbar
    gang.inv.addItem(66);
    Z.torchSzenario(gang.player, gang, new Date());
    expect(notes(1).at(-1)).toMatch(/^Dieses Szenario wurde gerade abgebrochen\. Neuer Versuch ab /);
    expect(Z.szenarioActive()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    Z.torchSzenario(gang.player, gang, new Date());
    expect(Z.szenarioActive()).toBe(true);
    // Einstellung 0 = keine Sperre
    await settings.setSetting(fakeDb, 'szenario.abortCooldownMinutes', 0, 0);
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    Z.torchSzenario(gang.player, gang, new Date());
    expect(Z.szenarioActive()).toBe(true);
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
  });

  it('Gesamtprüfung 13.12.2026: Abbruch, während der Staat im Umkreis ist (auch erst beim Abbruch) → Staatssieg (bisherige Regel)', async () => {
    await oldRule();
    for (const c of cops) at(c.player.id, 900, 0, 0);
    startGang();
    Z.capTick(); // noch kein Staat da
    at(10, 12, 0, 0); // Beamter kommt an, Abbruch vor dem nächsten Cap-Takt
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(results()).toHaveLength(1);
    expect(results()[0]!.params.slice(0, 4)).toEqual([2, 13, 'state', 1]);
  });

  it('Abbruch → Staatssieg gespeichert (bisherige Regel); danach Angreifer +1, mit Fraktionsnamen für alle (Einstellung)', async () => {
    await oldRule();
    for (const c of cops) at(c.player.id, 0, 0, 0); // Gesamtprüfung 13.12.2026: Staat im Umkreis
    startGang();
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(Z.szenarioActive()).toBe(false);
    expect(results()).toHaveLength(1);
    expect(results()[0]!.params.slice(0, 3)).toEqual([2, 13, 'state']);
    expect(C.capHistoryOf(13)).toEqual(['state']);
    Z.resetSzenarioState();
    await C.recordSzenarioResult(2, 13, 'state', C.newCapRun({ stateMax: 10, badMax: 10 }));
    await settings.setSetting(fakeDb, 'szenario.capShowFractionName', true, 0);
    emitted.length = 0;
    startGang();
    Z.capTick();
    expect(payloads(10).at(-1)).toMatchObject({ badMax: 11, stateMax: 10, badName: 'Fraktion 13' });
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
  });

  it('Überschreitung: nach 30 s einmal Team + Spieler der Seite informiert, im Ergebnis vermerkt, keine Strafe', async () => {
    const admin = cops[12]!; // GOV, zählt nicht zum Staat-Cap
    perm.setAdminLevel(admin.player, 3);
    try {
      startGang();
      Z.capTick(); // 12 Beamte (SAPD/FIB) im Umkreis, Grenze 10
      expect(payloads(10).at(-1)).toMatchObject({ stateCap: 12, stateMax: 10 });
      expect(notes(10).filter((t) => t.startsWith('Cap überschritten'))).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(31_000);
      Z.capTick();
      const team = notes(admin.player.id).filter((t) => t.includes('über dem Cap'));
      expect(team).toEqual(['Staatsbank gegen Fraktion 13 (13): Staat seit über 30 s über dem Cap (12/10).']);
      expect(notes(10)).toContain('Cap überschritten (12/10)');
      expect(notes(1).filter((t) => t.startsWith('Cap überschritten'))).toHaveLength(0); // Angreifer nicht betroffen
      await vi.advanceTimersByTimeAsync(2000);
      Z.capTick();
      expect(notes(admin.player.id).filter((t) => t.includes('über dem Cap'))).toHaveLength(1);
      expect(notes(10).filter((t) => t.startsWith('Cap überschritten'))).toHaveLength(1);
      expect(Z.szenarioActive()).toBe(true); // Lauf geht weiter
      await vi.advanceTimersByTimeAsync(90_000);
      expect(results()[0]!.params.slice(0, 9)).toEqual([2, 13, 'none', 12, 1, 10, 10, 1, 0]); // SZCAP: Begegnung ohne Gefecht – nicht gewertet
      expect(results()[0]!.params[17]).toBe('no_fight');
    } finally {
      perm.setAdminLevel(admin.player, 0);
    }
  });

  it('Zivilisten-Start (Flecca) hat kein Cap und speichert kein Ergebnis', async () => {
    const fl = Z.parseSzenario(row({ id: 3, isBadfrak: 0, isZivi: 1 }), NOW);
    Z.setSzenarios([fl]);
    civ.inv.addItem(66);
    at(3, 10, 0, 0);
    Z.torchSzenario(civ.player, civ, new Date(), () => 0.9);
    expect(Z.runningSzenario()!.cap).toBeUndefined();
    expect(notes(10)).toContain('Es wurde ein Überfall auf das Staatsbank Tresor gemeldet!');
    await vi.advanceTimersByTimeAsync(90_000);
    expect(results()).toHaveLength(0);
  });

  it('Laden beim Serverstart: letzte Ergebnisse je Fraktion, Fehler → Grundwerte', async () => {
    const rows = [
      { fraction_id: 13, winner: 'bad' },
      { fraction_id: 13, winner: 'bad' },
      { fraction_id: 31, winner: 'state' },
      { fraction_id: 31, winner: 'kaputt' },
    ];
    let sql = '';
    await C.loadSzenarioResults({
      async query<T extends Row = Row>(s: string, p: readonly SqlParam[] = []): Promise<T[]> {
        if (!s.includes('ROW_NUMBER')) return [] as T[]; // SZCAP: letzte Ergebnisse für /szenariocap
        sql = s;
        expect(p).toEqual([C.HISTORY_KEEP]);
        return rows as unknown as T[];
      },
      execute: fakeDb.execute,
    });
    expect(sql).toContain('`ignored` = 0');
    expect(C.capHistoryOf(13)).toEqual(['bad', 'bad']);
    expect(C.capHistoryOf(31)).toEqual(['state']);
    expect(C.capsForFraction(13)).toMatchObject({ stateMax: 12, badMax: 10 });
    await C.loadSzenarioResults({ query: () => Promise.reject(new Error('Tabelle fehlt')), execute: fakeDb.execute });
    expect(C.capsForFraction(13)).toMatchObject({ stateMax: 10, badMax: 10 });
  });

  it('/szenariocap: Rechte, Bilanz-Anzeige, Reset nur Projektleitung (markiert statt löscht, Admin-Log)', async () => {
    const run = (c: Ch, msg: string) => registry.commandHandler('/szenariocap')!({ p: c.player, c, message: msg, words: msg.split(' '), check: msg.toLowerCase().split(' ') });
    const admin = cops[13]!;
    for (const w of ['bad', 'bad', 'state'] as const) await C.recordSzenarioResult(2, 13, w, C.newCapRun({ stateMax: 10, badMax: 10 }));
    executed.length = 0;
    try {
      await run(admin, '/szenariocap');
      expect(notes(admin.player.id).at(-1)).toBe('Du hast keine Berechtigung für diesen Befehl!');
      perm.setAdminLevel(admin.player, 3);
      await run(admin, '/szenariocap');
      expect(notes(admin.player.id)).toContain('Fraktion 13 (13): 2 Siege Angreifer / 1 Siege Staat → Cap Staat 11 / Fraktion 13 10');
      await run(admin, '/szenariocap reset 13');
      expect(notes(admin.player.id).at(-1)).toBe('Du hast keine Berechtigung für diesen Befehl!');
      expect(executed).toHaveLength(0);
      perm.setAdminLevel(admin.player, 8);
      await run(admin, '/szenariocap reset abc');
      expect(notes(admin.player.id).at(-1)).toBe('Benutzung: /szenariocap reset [Fraktions-ID]');
      await run(admin, '/szenariocap reset 13');
      expect(executed[0]).toMatchObject({ sql: 'UPDATE `szenario_result` SET `ignored` = 1 WHERE `fraction_id` = ? AND `ignored` = 0', params: [13] });
      expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`') && String(e.params[2]).includes('Szenario-Bilanz von Fraktion 13 (13) zurückgesetzt'))).toBe(true);
      expect(executed.some((e) => /DELETE/i.test(e.sql))).toBe(false);
      expect(C.capHistoryOf(13)).toEqual([]);
      await run(admin, '/szenariocap');
      expect(notes(admin.player.id).at(-1)).toBe('Noch keine Szenario-Ergebnisse gespeichert.');
    } finally {
      perm.setAdminLevel(admin.player, 0);
    }
  });
});

/* SZCAP (Betreiberwunsch 14.12.2026): Wertung nach Begegnung, Gefecht und Lebenden */
describe('SZCAP Begegnung und Gefecht', () => {
  type Cap = typeof import('../src/server/fraction/szenario-cap');
  let C: Cap;
  let V: typeof import('../src/server/vehicles/vehicle');
  let H: typeof import('../src/server/core/hooks');
  let D: typeof import('../src/server/weapons/damage');
  let settings: typeof import('../src/server/core/server-settings');
  let perm: typeof import('../src/server/core/permissions');
  let registry: typeof import('../src/server/chat/registry');
  beforeAll(async () => {
    C = await import('../src/server/fraction/szenario-cap');
    V = await import('../src/server/vehicles/vehicle');
    H = await import('../src/server/core/hooks');
    D = await import('../src/server/weapons/damage');
    settings = await import('../src/server/core/server-settings');
    perm = await import('../src/server/core/permissions');
    registry = await import('../src/server/chat/registry');
  });
  beforeEach(() => {
    settings.resetSettingValues();
    V.clearVehicles();
    buckets.clear();
    for (const c of [gang, civ, ...cops]) {
      c.smgKnockdown = false;
      c.aduty = false;
      c.specialduty = false;
    }
    for (const c of cops) at(c.player.id, 900, 0, 0); // Staat zunächst weit weg
    at(3, 900, 0, 0);
  });
  const results = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `szenario_result`'));
  /**
   * Spalten ab state_members_peak: [Anwesende Staat, Anwesende Angreifer, Fahrzeuge Staat, Fahrzeuge Angreifer, Gefecht,
   * lebende Beteiligte Staat, lebende Beteiligte Angreifer, Ausgang, Grund, Beteiligte Staat, Beteiligte Angreifer (V083)]
   */
  const tail = () => results()[0]!.params.slice(9);
  const startGang = () => {
    gang.inv.addItem(66);
    at(1, 10, 0, 0);
    Z.torchSzenario(gang.player, gang, new Date(), () => 0.9);
    expect(Z.szenarioActive()).toBe(true);
  };
  const vehicle = (id: number, fractionID: number, pos: [number, number, number], bucket = 0) => {
    const v = new V.IvVehicle({ id, typeId: 1, vehicleName: 'police', displayName: 'Police', fractionID, numberPlate: 'SZ' + id, x: 0, y: 0, z: 0, r: 0 });
    v.entity = 5000 + id;
    coords.set(v.entity, pos);
    buckets.set(v.entity, bucket);
    V.addVehicle(v);
    return v;
  };
  const hit = (a: Ch, v: Ch) => H.hooks.playerHit.run(a.player, v.player, 0);
  const fight = () => Z.runningSzenario()!.cap!.fight;
  const done = () => vi.advanceTimersByTimeAsync(90_000);
  const abort = async () => {
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
  };

  it('keine Begegnung (Staat nie im Umkreis) → gespeichert, aber nicht gewertet', async () => {
    startGang();
    Z.capTick();
    await done();
    expect(results()[0]!.params[2]).toBe('none');
    expect(tail()).toEqual([0, 1, 0, 0, 0, 0, 0, 'done', 'no_encounter', 0, 0]); // Starter ohne Gefecht = nicht beteiligt
    expect(C.capHistoryOf(13)).toEqual([]);
  });

  it('Begegnung ohne Gefecht: Spitzen Mitglieder/Fahrzeuge (nur im Umkreis, gleiche Dimension, Staat im Dienst) – nicht gewertet', async () => {
    at(10, 12, 0, 0);
    at(11, 14, 0, 0);
    at(12, 16, 0, 0);
    cops[2]!.duty = false; // außer Dienst: zählt fürs Cap (Bestand), nicht als Mitglied der Begegnung
    vehicle(1, 2, [20, 0, 0]); // Streifenwagen im Umkreis
    vehicle(2, 13, [15, 0, 0]); // Fahrzeug der Angreifer
    vehicle(3, 3, [500, 0, 0]); // FIB außerhalb
    vehicle(4, 2, [20, 0, 0], 7); // andere Dimension
    vehicle(5, 0, [20, 0, 0]); // Privatfahrzeug
    startGang();
    Z.capTick();
    expect(Z.runningSzenario()!.cap).toMatchObject({ encounter: true, fight: false, stateMembersPeak: 2, stateVehiclesPeak: 1, badVehiclesPeak: 1 });
    await done();
    expect(results()[0]!.params.slice(2, 4)).toEqual(['none', 3]); // state_peak (Cap) zählt den Beamten außer Dienst mit
    expect(tail()).toEqual([2, 1, 1, 1, 0, 0, 0, 'done', 'no_fight', 0, 0]);
    expect(C.capHistoryOf(13)).toEqual([]);
  });

  it('Begegnung auch nur über Fahrzeuge; Dimension des Starters zählt', () => {
    const cap = C.newCapRun({ stateMax: 10, badMax: 10 });
    expect(C.trackEncounter(cap, { stateMembers: 0, badMembers: 1, stateVehicles: 0, badVehicles: 0 })).toBe(false);
    expect(C.trackEncounter(cap, { stateMembers: 0, badMembers: 0, stateVehicles: 2, badVehicles: 1 })).toBe(true);
    expect(C.trackEncounter(cap, { stateMembers: 3, badMembers: 1, stateVehicles: 0, badVehicles: 0 })).toBe(false); // nur einmal „beginnt“
    expect(cap).toMatchObject({ encounter: true, stateMembersPeak: 3, badMembersPeak: 1, stateVehiclesPeak: 2, badVehiclesPeak: 1 });
    // Beamter am Ort, aber in einer anderen Dimension → keine Begegnung
    buckets.set(10, 5);
    at(10, 12, 0, 0);
    startGang();
    Z.capTick();
    expect(Z.runningSzenario()!.cap!.encounter).toBe(false);
  });

  it('Gefecht nur zwischen den Seiten im Umkreis: kein Friendly Fire, keine Unbeteiligten, nicht außerhalb, kein Admindienst', async () => {
    at(10, 12, 0, 0);
    at(12, 14, 0, 0);
    at(22, 12, 0, 0); // GOV: nicht Staat-Seite
    at(3, 12, 0, 0); // Zivilist
    at(11, 500, 0, 0); // Beamter außerhalb
    startGang();
    await hit(cops[0]!, cops[2]!); // Friendly Fire Staat
    await hit(cops[12]!, gang); // GOV
    await hit(gang, civ); // Unbeteiligter
    await hit(civ, gang);
    await hit(cops[1]!, gang); // außerhalb des Umkreises
    await hit(gang, cops[1]!);
    cops[0]!.duty = false;
    await hit(cops[0]!, gang); // außer Dienst = unbeteiligt
    cops[0]!.duty = true;
    cops[0]!.aduty = true;
    await hit(cops[0]!, gang); // Admindienst
    cops[0]!.aduty = false;
    buckets.set(12, 3);
    await hit(cops[2]!, gang); // andere Dimension
    expect(fight()).toBe(false);
    await hit(gang, cops[0]!); // Angreifer trifft Beamten
    expect(fight()).toBe(true);
    expect(Z.runningSzenario()!.cap!.encounter).toBe(true);
    await abort();
  });

  it('Treffer über weapons/damage.ts lösen den Hook aus (nach Distanzprüfung)', async () => {
    at(10, 12, 0, 0);
    startGang();
    D.handleWeaponDamage(gang.player, { hitGlobalId: 10, weaponType: 0xa2719263 | 0, weaponDamage: 50 }); // Faust aus 2 m
    await Promise.resolve();
    expect(fight()).toBe(true);
    await abort();
    // verworfener Treffer (Faust aus 30 m) zählt nicht
    Z.resetSzenarioState();
    at(10, 40, 0, 0);
    startGang();
    D.handleWeaponDamage(gang.player, { hitGlobalId: 10, weaponType: 0xa2719263 | 0, weaponDamage: 50 });
    await Promise.resolve();
    expect(fight()).toBe(false);
    await abort();
  });

  it('Sieger nach lebenden Beteiligten im Umkreis: Staat mehr → Staatssieg trotz Tresor auf; Bewusstlose/Tote zählen nicht', async () => {
    for (const src of [10, 11, 12]) at(src, 12, 0, 0);
    startGang();
    Z.capTick();
    await hit(cops[0]!, gang);
    await hit(cops[1]!, gang);
    await hit(gang, cops[2]!); // getroffen werden macht ebenfalls beteiligt
    await done();
    expect(results()[0]!.params[2]).toBe('state');
    expect(tail().slice(4)).toEqual([1, 3, 1, 'done', 'fight', 3, 1]);
    expect(C.capHistoryOf(13)).toEqual(['state']);
    expect(C.capEntriesOf(13)[0]).toEqual({ winner: 'state', fight: true, aliveState: 3, aliveBad: 1 });
    // zweiter Lauf: Beamte niedergestreckt/tot → Angreifer gewinnen trotz Abbruch
    Z.szenarioById(2)!.cooldownUntil = null; // Cooldown nach Tresor auf
    Z.resetSzenarioState();
    executed.length = 0;
    startGang();
    await hit(gang, cops[0]!);
    cops[0]!.dead = true;
    cops[1]!.smgKnockdown = true;
    cops[2]!.dead = true;
    await abort();
    expect(results()[0]!.params[2]).toBe('bad');
    expect(tail().slice(4)).toEqual([1, 0, 1, 'abort', 'fight', 1, 1]);
  });

  it('Gleichstand → Ausgang entscheidet (Tresor auf = Angreifer, Abbruch = Staat)', async () => {
    at(10, 12, 0, 0);
    startGang();
    await hit(cops[0]!, gang);
    await done();
    expect(results()[0]!.params[2]).toBe('bad');
    expect(tail().slice(5)).toEqual([1, 1, 'done', 'fight_tie', 1, 1]);
    Z.szenarioById(2)!.cooldownUntil = null; // Cooldown nach Tresor auf
    Z.resetSzenarioState();
    executed.length = 0;
    startGang();
    await hit(cops[0]!, gang);
    await abort();
    expect(results()[0]!.params[2]).toBe('state');
    expect(tail().slice(5)).toEqual([1, 1, 'abort', 'fight_tie', 1, 1]);
  });

  it('decideResult: Tabelle inkl. bisheriger Regel (capCountWithoutFight)', () => {
    const mk = (encounter: boolean, f: boolean, statePeak = 0) => ({ ...C.newCapRun({ stateMax: 10, badMax: 10 }), encounter, fight: f, statePeak });
    const d = (cap: ReturnType<typeof mk>, o: 'done' | 'abort', s: number, b: number, old = false) => {
      const r = C.decideResult(cap, o, { state: s, bad: b }, old);
      return [r.winner, r.reason];
    };
    expect(d(mk(true, true), 'done', 3, 2)).toEqual(['state', 'fight']);
    expect(d(mk(true, true), 'abort', 1, 2)).toEqual(['bad', 'fight']);
    expect(d(mk(true, true), 'abort', 0, 0)).toEqual(['state', 'fight_tie']);
    expect(d(mk(true, false), 'done', 5, 1)).toEqual([null, 'no_fight']);
    expect(d(mk(false, false), 'abort', 0, 1)).toEqual([null, 'no_encounter']);
    expect(d(mk(true, false, 2), 'abort', 2, 1, true)).toEqual(['state', 'old_rule']);
    expect(d(mk(false, false, 0), 'abort', 0, 1, true)).toEqual([null, 'no_state']);
    expect(d(mk(false, false, 0), 'done', 0, 1, true)).toEqual(['bad', 'old_rule']);
    expect(d(mk(true, true), 'done', 1, 3, true)).toEqual(['bad', 'fight']); // Gefecht geht der alten Regel vor
  });

  it('Gewichtung nach Deutlichkeit (Einstellung, Standard aus): knapper Sieg zählt anteilig, abgerundet', () => {
    const base = { dynamic: true, baseState: 10, baseBad: 10, history: 5, step: 1, maxBonus: 5 };
    const close = { winner: 'bad' as const, fight: true, aliveState: 2, aliveBad: 3 };
    const clear = { winner: 'bad' as const, fight: true, aliveState: 2, aliveBad: 4 };
    expect(C.isClearWin(clear)).toBe(true);
    expect(C.isClearWin(close)).toBe(false);
    expect(C.isClearWin({ winner: 'state', fight: true, aliveState: 1, aliveBad: 0 })).toBe(true);
    expect(C.isClearWin({ ...clear, fight: false })).toBe(false);
    expect(C.computeCaps([close, close], base)).toMatchObject({ stateMax: 12, saldo: 2 }); // Standard 100 % = wie bisher
    const w = { ...base, closeWinPercent: 50, clearWinRatioPercent: 200 };
    expect(C.computeCaps([close], w)).toMatchObject({ stateMax: 10, saldo: 0.5 }); // halber Platz → abgerundet
    expect(C.computeCaps([close, close], w)).toMatchObject({ stateMax: 11, saldo: 1 });
    expect(C.computeCaps([clear, close], w)).toMatchObject({ stateMax: 11, saldo: 1.5 });
    expect(C.computeCaps(['bad', close], w)).toMatchObject({ stateMax: 11 }); // ohne Gefecht (bisherige Regel) voll
    const third = { ...w, closeWinPercent: 30 };
    expect(C.computeCaps([close, close, close, close], third)).toMatchObject({ stateMax: 11 }); // 120 % → 1 (ganzzahlig, ohne Gleitkomma-Rest)
    expect(C.computeCaps([close, close, close], { ...w, closeWinPercent: 34 })).toMatchObject({ stateMax: 11 });
    expect(C.computeCaps([close, { ...close, winner: 'state', aliveState: 3, aliveBad: 2 }], w)).toMatchObject({ stateMax: 10, badMax: 10, saldo: 0 });
  });

  it('Persistenz: Laden mit neuen Spalten (nur gewertete in der Bilanz), letzte Ergebnisse in /szenariocap', async () => {
    const queries: string[] = [];
    await C.loadSzenarioResults({
      async query<T extends Row = Row>(s: string): Promise<T[]> {
        queries.push(s);
        if (s.includes('ROW_NUMBER'))
          return [
            { fraction_id: 13, winner: 'state', fight: 1, state_alive: 4, bad_alive: 1 },
            { fraction_id: 13, winner: 'bad', fight: null, state_alive: null, bad_alive: null }, // Altbestand vor V082
          ] as unknown as T[];
        return [
          {
            szenario_id: 2, fraction_id: 13, winner: 'state', reason: 'fight', outcome: 'done', fight: 1, state_members_peak: 6, bad_members_peak: 5,
            state_vehicles_peak: 2, bad_vehicles_peak: 1, state_alive: 4, bad_alive: 1, state_involved: 5, bad_involved: 3, created_at: '2026-12-14 20:15:00',
          },
          {
            szenario_id: 2, fraction_id: 13, winner: 'none', reason: 'no_fight', outcome: 'abort', fight: 0, state_members_peak: 3, bad_members_peak: 4,
            state_vehicles_peak: 1, bad_vehicles_peak: 0, state_alive: 3, bad_alive: 4, created_at: '2026-12-14 19:00:00',
          },
          { szenario_id: 2, fraction_id: 13, winner: 'bad', reason: null, outcome: null, fight: 0, created_at: '2026-12-13 18:00:00' },
        ] as unknown as T[];
      },
      execute: fakeDb.execute,
    });
    expect(queries[0]).toContain("`winner` IN ('state', 'bad')");
    expect(queries[1]).toContain('LIMIT ?');
    expect(queries[1]).toContain('`state_involved`, `bad_involved`');
    expect(C.capEntriesOf(13)).toEqual([
      { winner: 'state', fight: true, aliveState: 4, aliveBad: 1 },
      { winner: 'bad', fight: false, aliveState: 0, aliveBad: 0 },
    ]);
    const lines = C.recentCapResults().map(C.resultLine);
    expect(lines).toEqual([
      '14.12. 20:15 Szenario 2 gegen Fraktion 13: Sieg Staat (Gefecht – mehr lebende Beteiligte; Tresor auf) – Beteiligte 5/3, lebende Beteiligte am Ende 4/1, Gefecht ja, anwesend max. 6/5, Fahrzeuge 2/1',
      '14.12. 19:00 Szenario 2 gegen Fraktion 13: ohne Wertung (Begegnung ohne Gefecht – nicht gewertet; abgebrochen) – Beteiligte 0/0, lebende Beteiligte am Ende 3/4, Gefecht nein, anwesend max. 3/4, Fahrzeuge 1/0',
      '13.12. 18:00 Szenario 2 gegen Fraktion 13: Sieg Fraktion 13 (ohne Gefecht nach bisheriger Regel; Tresor auf) – Beteiligte 0/0, lebende Beteiligte am Ende 0/0, Gefecht nein, anwesend max. 0/0, Fahrzeuge 0/0',

    ]);
    // /szenariocap zeigt die letzten Ergebnisse unter der Bilanz
    const admin = cops[13]!;
    perm.setAdminLevel(admin.player, 3);
    try {
      const msg = '/szenariocap';
      await registry.commandHandler(msg)!({ p: admin.player, c: admin, message: msg, words: [msg], check: [msg] });
      const shown = notes(admin.player.id);
      expect(shown).toContain('Fraktion 13 (13): 1 Siege Angreifer / 1 Siege Staat → Cap Staat 10 / Fraktion 13 10');
      expect(shown).toContain('Letzte 3 Szenarien (Zahlen Staat/Angreifer):');
      expect(shown.at(-1)).toBe(lines[2]);
    } finally {
      perm.setAdminLevel(admin.player, 0);
    }
    // laufendes Speichern: nicht gewertetes Ergebnis landet in der Liste, nicht in der Bilanz
    startGang();
    await done();
    expect(C.recentCapResults()[0]).toMatchObject({ winner: null, reason: 'no_encounter', outcome: 'done' });
    expect(C.capEntriesOf(13)).toHaveLength(2);
  });

  /* Betreiber-Entscheidungen 14.12.2026 */
  it('nur Beteiligte zählen: Zuschauer im Umkreis nicht, Friendly Fire macht nicht beteiligt, Getroffene schon', async () => {
    for (const src of [10, 11, 12, 13]) at(src, 12, 0, 0); // vier Beamte im Dienst am Ort
    startGang();
    Z.capTick();
    await hit(cops[0]!, gang); // Schütze + Getroffener beteiligt
    await hit(cops[1]!, cops[2]!); // Friendly Fire: beide nicht beteiligt
    await hit(gang, cops[3]!); // getroffen = beteiligt
    const cap = Z.runningSzenario()!.cap!;
    expect(C.involvedCounts(cap)).toEqual({ state: 2, bad: 1 });
    expect([...cap.involved.keys()].sort()).toEqual([gang.characterId, cops[0]!.characterId, cops[3]!.characterId].sort());
    expect(cap.stateMembersPeak).toBe(4); // anwesend bleibt Information
    await done();
    // ohne Zuschauer: 2 lebende Beteiligte Staat gegen 1 → Staat; mit Zuschauern wären es 4/1 gewesen
    expect(results()[0]!.params[2]).toBe('state');
    expect(tail()).toEqual([4, 1, 0, 0, 1, 2, 1, 'done', 'fight', 2, 1]);
  });

  it('Zuschauer entscheiden kein Gefecht: 1 gegen 1 Beteiligte trotz 3 zusehender Beamter = Gleichstand', async () => {
    for (const src of [10, 11, 12]) at(src, 12, 0, 0);
    startGang();
    await hit(gang, cops[0]!);
    await done();
    expect(results()[0]!.params[2]).toBe('bad'); // Gleichstand, Tresor auf
    expect(tail().slice(5, 9)).toEqual([1, 1, 'done', 'fight_tie']);
  });

  it('Beteiligte außerhalb des Umkreises (Rückzug) oder nach Dienstende zählen nicht als lebend', async () => {
    human.fractionId = 13; // zweiter Angreifer
    try {
      at(2, 12, 0, 0);
      for (const src of [10, 11]) at(src, 12, 0, 0);
      startGang();
      await hit(gang, cops[0]!);
      await hit(human, cops[1]!);
      at(2, 500, 0, 0); // zweiter Angreifer zieht sich zurück
      cops[1]!.duty = false; // Beamter geht außer Dienst → keine Staat-Seite mehr
      await done();
      expect(tail().slice(5)).toEqual([1, 1, 'done', 'fight_tie', 2, 2]);
    } finally {
      human.fractionId = 31;
    }
  });

  it('Zeitfenster szenario.capInvolvedMinutes: alte Beteiligung verfällt (Standard 0 = bis Ende beteiligt)', async () => {
    const cap = C.newCapRun({ stateMax: 10, badMax: 10 });
    C.markInvolved(cap, 1, 'state', 0);
    expect(C.isInvolved(cap, 1, 'state', 3_600_000, 0)).toBe(true);
    expect(C.isInvolved(cap, 1, 'state', 61_000, 60_000)).toBe(false);
    expect(C.isInvolved(cap, 1, 'bad', 0, 0)).toBe(false); // falsche Seite
    C.markInvolved(cap, 1, 'state', 50_000);
    expect(C.isInvolved(cap, 1, 'state', 61_000, 60_000)).toBe(true);
    // im Lauf: cops[0] trifft zu Beginn, cops[1] kurz vor Ende; Fenster 1 min → nur cops[1] zählt
    await settings.setSetting(fakeDb, 'szenario.capInvolvedMinutes', 1, 1);
    for (const src of [10, 11]) at(src, 12, 0, 0);
    startGang();
    await hit(cops[0]!, gang);
    await vi.advanceTimersByTimeAsync(75_000);
    await hit(cops[1]!, gang);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(tail().slice(5)).toEqual([1, 1, 'done', 'fight_tie', 2, 1]);
  });

  it('Staatsseite: LSPD/FIB/Army im Dienst; DOJ/GOV und andere nur im Spezialdienst (Specialduty)', async () => {
    const st = (fractionId: number, duty: boolean, specialduty: boolean) => Z.isStateOnDuty({ fractionId, duty, specialduty });
    expect([2, 3, 7].map((f) => st(f, true, false))).toEqual([true, true, true]);
    expect([2, 3, 7].map((f) => st(f, false, false))).toEqual([false, false, false]);
    expect(st(6, true, false)).toBe(false); // DOJ/GOV normales Mitglied im Dienst
    expect(st(6, true, true)).toBe(true); // Secret Service im Spezialdienst
    expect(st(6, false, true)).toBe(false); // Spezialdienst ohne Dienst (inkonsistent) zählt nicht
    expect(st(1, true, false)).toBe(false); // SAMD
    // im Lauf: GOV ohne Spezialdienst trifft → kein Gefecht, nicht beteiligt; mit Spezialdienst → Gefecht
    const gov = cops[12]!;
    at(gov.player.id, 12, 0, 0);
    startGang();
    await hit(gov, gang);
    await hit(gang, gov);
    expect(fight()).toBe(false);
    expect(Z.runningSzenario()!.cap!.involved.size).toBe(0);
    gov.specialduty = true;
    await hit(gov, gang);
    expect(fight()).toBe(true);
    expect(C.involvedCounts(Z.runningSzenario()!.cap!)).toEqual({ state: 1, bad: 1 });
    await done();
    expect(tail().slice(5)).toEqual([1, 1, 'done', 'fight_tie', 1, 1]);
  });

  it('Gewichtung in /settings: Kategorie, Beschriftung, Grenzen, Standard aus, live wirksam', async () => {
    const close = settings.settingSpec('szenario.capCloseWinPercent')!;
    const ratio = settings.settingSpec('szenario.capClearWinRatioPercent')!;
    const win = settings.settingSpec('szenario.capInvolvedMinutes')!;
    for (const s of [close, ratio, win]) {
      expect(s.category).toBe('Szenarien');
      expect(s.hint).toBeTruthy();
    }
    expect(close).toMatchObject({ type: 'int', default: 100, min: 0, max: 100 });
    expect(ratio).toMatchObject({ type: 'int', default: 200, min: 100, max: 1000 });
    expect(win).toMatchObject({ type: 'int', default: 0, min: 0, max: 60 });
    expect(close.label).toContain('knapper Gefechtssieg');
    expect(ratio.label).toContain('deutlich');
    expect(await settings.setSetting(fakeDb, 'szenario.capCloseWinPercent', 150, 1)).toEqual({ error: 'Erlaubt: 0–100.' });
    // zwei knappe Angreifer-Siege (3 gegen 2 Lebende): Standard = voll → Staat +2; mit 50 % → +1 (sofort, ohne Neustart)
    const entry = { winner: 'bad' as const, fight: true, aliveState: 2, aliveBad: 3 };
    for (let i = 0; i < 2; i++) {
      const cap = C.newCapRun({ stateMax: 10, badMax: 10 });
      cap.fight = true;
      await C.recordSzenarioResult(2, 13, { winner: 'bad', reason: 'fight', outcome: 'done', aliveState: entry.aliveState, aliveBad: entry.aliveBad }, cap);
    }
    expect(C.capsForFraction(13).stateMax).toBe(12);
    expect(C.capInfoLines()[0]).not.toContain('knapper Gefechtssieg');
    await settings.setSetting(fakeDb, 'szenario.capCloseWinPercent', 50, 1);
    expect(C.capsForFraction(13).stateMax).toBe(11);
    expect(C.capInfoLines()[0]).toContain('knapper Gefechtssieg zählt 50 % (deutlich ab 200 %)');
    // Schwelle „deutlich“ auf 150 %: 3 gegen 2 gilt nun als deutlich → wieder voll
    await settings.setSetting(fakeDb, 'szenario.capClearWinRatioPercent', 150, 1);
    expect(C.capsForFraction(13).stateMax).toBe(12);
    // neuer Lauf übernimmt die Grenze beim Start
    startGang();
    expect(Z.runningSzenario()!.cap!.stateMax).toBe(12);
    await abort();
  });
});

