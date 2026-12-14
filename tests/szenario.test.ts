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

  it('Tresor aufgebrochen → Angreifer-Sieg gespeichert; nächster Start: Staat +1', async () => {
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
    expect(results()[0]!.params).toEqual([2, 13, 'bad', 1, 1, 10, 10, 0, 0]);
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
    expect(results()).toHaveLength(0);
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

  it('Gesamtprüfung 13.12.2026: Abbruch, während der Staat im Umkreis ist (auch erst beim Abbruch) → Staatssieg', async () => {
    for (const c of cops) at(c.player.id, 900, 0, 0);
    startGang();
    Z.capTick(); // noch kein Staat da
    at(10, 12, 0, 0); // Beamter kommt an, Abbruch vor dem nächsten Cap-Takt
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(results()).toHaveLength(1);
    expect(results()[0]!.params.slice(0, 4)).toEqual([2, 13, 'state', 1]);
  });

  it('Abbruch → Staatssieg gespeichert; danach Angreifer +1, mit Fraktionsnamen für alle (Einstellung)', async () => {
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
      expect(results()[0]!.params).toEqual([2, 13, 'bad', 12, 1, 10, 10, 1, 0]);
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
