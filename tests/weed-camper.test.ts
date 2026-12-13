import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-02 Paket b – Weed-Anbau und Kokain-Küche im Camper. */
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

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let insertId = 500;
const loadUpdates: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `weed_plant`'))
      return [
        { id: 7, accID: 10, characterID: 100, x: 50, y: 0, z: 1, restTime: 0, maxTime: 28800, destroyTime: 600, giveAmountMax: 3 },
        { id: 8, accID: 10, characterID: 100, x: 60, y: 0, z: 1, restTime: 9000, maxTime: 28800, destroyTime: 86400, giveAmountMax: null },
      ] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: sql.startsWith('INSERT') ? insertId++ : 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let W: typeof import('../src/server/fraction/weed');
let K: typeof import('../src/server/fraction/camper');
let V: typeof import('../src/server/vehicles/vehicle');
let use: typeof import('../src/server/inventory/use/registry');
let slots: typeof import('../src/server/inventory/slots');
let gang: Ch;
let civ: Ch;
let cop: Ch;
let fib: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 6, name: 'Weed Samen', weight: 0.01, type_id: 5, usable: true },
    { itemID: 8, name: 'Nasse Weed Knospe', weight: 0.2 },
    { itemID: 27, name: 'Kokain', weight: 0.15 },
    { itemID: 58, name: 'Heckenschere', weight: 0.1, usable: true },
    { itemID: 60, name: 'Kokainpaste', weight: 0.25 },
    { itemID: 61, name: 'Baggy', weight: 0.1 },
    { itemID: 128, name: 'Labor Equipment', weight: 1.2 },
    { itemID: 129, name: 'Gaskartusche', weight: 1.2 },
    { itemID: 228, name: 'Luftfilter', weight: 1.5 },
    { itemID: 5, name: 'Wasser', weight: 0.5 },
  ]);
  W = await import('../src/server/fraction/weed');
  K = await import('../src/server/fraction/camper');
  V = await import('../src/server/vehicles/vehicle');
  use = await import('../src/server/inventory/use/registry');
  slots = await import('../src/server/inventory/slots');
  await W.loadWeed(fakeDb, () => 0);
  loadUpdates.push(...executed.filter((e) => e.sql.includes('giveAmountMax')));
  W.registerWeed();
  K.registerCamper();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'T' + src;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  gang = mk(1, 13);
  civ = mk(2, 0);
  cop = mk(3, 2, 5);
  fib = mk(4, 3);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  for (const c of [gang, civ, cop, fib]) {
    c.itemUse = false;
    c.task = 0;
    for (const id of [6, 8, 58]) c.inv.removeItem(id);
  }
});

describe('Weed laden und wachsen', () => {
  it('Stufe aus der Restzeit, passendes Modell (reif: gedreht, 1 m tiefer)', () => {
    expect(W.stageOf(0, 28800)).toBe(3);
    expect(W.stageOf(9600, 28800)).toBe(2);
    expect(W.stageOf(9601, 28800)).toBe(1);
    const ripe = W.plantById(7)!;
    expect(ripe.evolution).toBe(3);
    expect(rotated.get(ripe.obj)).toBe(180);
    expect(created.find((o) => o.obj === ripe.obj)!.z).toBe(0);
    expect(W.plantById(8)!.evolution).toBe(2);
    expect(W.rollYield(true, () => 0.9)).toBe(3); // Next(1,10)=9 → Next(2,4)
    expect(W.rollYield(false, () => 0.8)).toBe(2); // Next(1,10)=8
  });
  it('V032: gespeicherte Erntemenge wird übernommen, fehlende einmal gewürfelt und gespeichert (OPEN-D3)', () => {
    expect(W.plantById(7)!.giveAmountMax).toBe(3);
    expect(W.plantById(8)!.giveAmountMax).toBe(1); // random 0 → Next(1,10)=1 → 1
    expect(loadUpdates).toEqual([{ sql: 'UPDATE `weed_plant` SET `giveAmountMax` = ? WHERE `id` = ?', params: [1, 8] }]);
  });
  it('Wachstum speichert per ID, Modell nur beim Stufenwechsel neu (BUG-90/91), Geruch für SAPD/FIB in 20 m', async () => {
    coords.set(3, [62, 0, 1]);
    coords.set(4, [500, 0, 0]);
    const pl = W.plantById(8)!;
    const before = pl.obj;
    await W.growPlant(pl, 600);
    expect(pl.obj).toBe(before); // weiter Stufe 2
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `weed_plant` SET `restTime` = ? WHERE `id` = ?', params: [8400, 8] });
    expect(notes(3)).toContain('Du nimmst einen komischen Geruch wahr!');
    expect(notes(4)).toHaveLength(0);
    pl.restTime = 300;
    await W.growPlant(pl, 600);
    expect(pl.restTime).toBe(0);
    expect(pl.evolution).toBe(3);
    expect(pl.obj).not.toBe(before);
  });
  it('reife Pflanze verrottet nach Ablauf', async () => {
    const pl = W.plantById(7)!;
    await W.growPlant(pl, 600);
    expect(W.plantById(7)).toBeUndefined();
    expect(executed.at(-1)).toEqual({ sql: 'DELETE FROM `weed_plant` WHERE `id` = ?', params: [7] });
  });
});

describe('Pflanzen (Item 6)', () => {
  it('Gang pflanzt: 15 s, Item weg, Insert mit 8 h und 24 h, Abstand 1,8 m', async () => {
    coords.set(1, [0, 0, 1]);
    gang.inv.addItem(6, 2);
    await use.dispatchItemUse(gang.player, gang, 6);
    expect(notes(1)).toContain('Du hast eine Pflanze gesetzt!');
    expect(gang.inv.getItemAmount(6)).toBe(2);
    await vi.advanceTimersByTimeAsync(15000);
    expect(gang.inv.getItemAmount(6)).toBe(1);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `weed_plant`'))!;
    expect(ins.params.slice(0, 8)).toEqual([10, 100, 0, 0, 1, 28800, 28800, 86400]);
    expect([1, 2, 3]).toContain(ins.params[8]); // V032: Erntemenge wird mitgespeichert
    expect(W.plantCountOf(100)).toBe(2);
    emitted.length = 0;
    coords.set(1, [1, 0, 1]);
    await use.dispatchItemUse(gang.player, gang, 6);
    expect(notes(1)).toContain('Du kannst hier keine Samen pflanzen!');
  });
  it('Limits: Zivilist 40, SAPD gar nicht, Fraktion 1 ab Rang 4 nur im Feld (10)', () => {
    expect(W.plantLimit(civ, { x: 0, y: 0, z: 0 })).toBe(40);
    expect(W.plantLimit(gang, { x: 0, y: 0, z: 0 })).toBe(50);
    expect(W.plantLimit(cop, { x: 0, y: 0, z: 0 })).toBeNull();
    const f1 = { fractionId: 1, fracRank: 4 } as Ch;
    expect(W.plantLimit(f1, { x: 830, y: 5360, z: 0 })).toBe(10);
    expect(W.plantLimit(f1, { x: 0, y: 0, z: 0 })).toBeNull();
    expect(W.plantLimit({ fractionId: 1, fracRank: 3 } as Ch, { x: 830, y: 5360, z: 0 })).toBeNull();
  });
  it('Abbruch mit E (Task) setzt keine Pflanze', async () => {
    coords.set(2, [300, 0, 1]);
    civ.inv.addItem(6, 1);
    await use.dispatchItemUse(civ.player, civ, 6);
    civ.task += 1;
    await vi.advanceTimersByTimeAsync(15000);
    expect(civ.inv.getItemAmount(6)).toBe(1);
    expect(W.plantCountOf(200)).toBe(0);
  });
});

describe('Ernte und Heckenschere', () => {
  it('nur der Besitzer erntet reife Pflanzen mit E', async () => {
    const pl = W.plantById(8)!;
    pl.giveAmountMax = 2;
    coords.set(2, [60, 0, 1]);
    expect(W.pressEHarvest(civ.player, civ)).toBe(false); // fremde Pflanze
    coords.set(1, [60, 0, 1]);
    expect(W.pressEHarvest(gang.player, gang)).toBe(true);
    expect(gang.inv.getItemAmount(8)).toBe(2);
    expect(W.plantById(8)).toBeUndefined();
    expect(notes(1)).toContain('Du hast die Pflanze geerntet!');
  });
  it('SAPD ab Rang 5 entfernt alle Pflanzen in 5 m', async () => {
    const own = [...W.allPlants()].find((p) => p.charId === 100)!;
    coords.set(3, [own.x + 2, own.y, own.z]);
    cop.inv.addItem(58, 1);
    await use.dispatchItemUse(cop.player, cop, 58);
    await vi.advanceTimersByTimeAsync(2000);
    expect(W.plantById(own.id)).toBeUndefined();
    expect(notes(3)).toContain('Pflanze entfernt');
    expect(cop.inv.getItemAmount(58)).toBe(1);
  });
});

describe('Camper', () => {
  let camper: import('../src/server/vehicles/vehicle').IvVehicle;
  beforeAll(() => {
    camper = new V.IvVehicle({ id: 900, typeId: 668, maxWeight: 50, displayName: 'Journey' });
    camper.entity = 77;
    coords.set(77, [1000, 0, 0]);
    V.addVehicle(camper);
  });
  it('E betritt den offenen Camper (Bucket, IPL), verschlossen nicht; Ausgang an der Tür', async () => {
    coords.set(1, [1002, 0, 0]);
    camper.locked = true;
    expect(K.pressECamper(gang.player, gang)).toBe(true);
    expect(notes(1)).toContain('Der Camper ist abgeschlossen!');
    expect(gang.inCamper).toBe(false);
    camper.locked = false;
    K.pressECamper(gang.player, gang);
    expect(gang.inCamper).toBe(true);
    expect(gang.camperId).toBe(900);
    expect(buckets.get(1)).toBe(K.CAMPER_BUCKET_BASE + 900);
    expect(to(1, 'house_setIPL')[0]!.args).toEqual(['TrevorsTrailerTidy']);
    expect(coords.get(1)).toEqual([1972.9081, 3816.4622, 33.42874]);
    K.pressECamper(gang.player, gang);
    expect(gang.inCamper).toBe(false);
    expect(buckets.get(1)).toBe(0);
    expect(coords.get(1)).toEqual([1000.5, 0.5, 0]);
  });
  it('BUG-93: Camper weg → Ausgang an der Einstiegsstelle', () => {
    coords.set(1, [1002, 0, 0]);
    K.pressECamper(gang.player, gang);
    camper.entity = 0;
    K.pressECamper(gang.player, gang);
    expect(gang.inCamper).toBe(false);
    expect(coords.get(1)).toEqual([1000.5, 0.5, 0]);
    camper.entity = 77;
  });
  it('Lager: nur Koch-Items, 80 kg, SAPD unter Rang 3 nimmt nichts heraus', async () => {
    coords.set(1, [1002, 0, 0]);
    K.pressECamper(gang.player, gang);
    const { findContainers } = await import('../src/server/inventory/containers');
    const found = findContainers(gang.player, gang);
    expect(found.get('camper')!.maxWeight).toBe(80);
    const ctx = (itemId: number, weight: number, c = gang) => ({ p: c.player, c, oldInv: 1, newInv: 7, itemId, amount: 1, typeId: 900, weight });
    const camperSlot = slots.inventorySlot(7)!;
    expect(camperSlot.accept!(ctx(5, 0.5))).toBe(false);
    expect(camperSlot.accept!(ctx(60, 0.25))).toBe(true);
    expect(camperSlot.accept!(ctx(128, 81))).toBe(false);
    camper.camper!.add(60, 1);
    const rookie = { ...gang, fractionId: 2, fracRank: 2, inCamper: true, camperId: 900 } as unknown as Ch;
    expect(camperSlot.release!({ ...ctx(60, 0.25), c: rookie })).toBe('abort');
    expect(camperSlot.release!(ctx(60, 0.25))).toBe('ok');
    K.pressECamper(gang.player, gang);
  });
  it('Kochen: 1 Paste + 1 Baggy → 1 Kokain, Geruch für FIB in 10 m, Luftfilter im Camper wirkt (BUG-92)', () => {
    const bag = camper.camper!;
    bag.clear();
    camper.airCleanerAmount = 0;
    coords.set(4, [1005, 0, 0]);
    expect(K.cookOnce(camper, () => 0.5)).toBe(false); // nichts drin
    bag.add(60, 2);
    bag.add(61, 2);
    bag.add(128, 1);
    bag.add(129, 1);
    // Würfe: Menge (0 → 1), Zerstörung (0.5 → 500)
    const seq = [0, 0.5];
    expect(K.cookOnce(camper, () => seq.shift()!)).toBe(true);
    expect(bag.amount(27)).toBe(1);
    expect(bag.amount(60)).toBe(1);
    expect(bag.amount(61)).toBe(1);
    expect(notes(4)).toContain('Es riecht hier komisch!');
    emitted.length = 0;
    bag.add(228, 1);
    const seq2 = [0, 0.1, 0.5]; // Menge, Filter-Chance 10 (≤ 60 → still), Zerstörung
    expect(K.cookOnce(camper, () => seq2.shift()!)).toBe(true);
    expect(notes(4)).toHaveLength(0);
    expect(camper.airCleanerAmount).toBe(1);
    expect(bag.amount(27)).toBe(2);
  });
  it('13.12.2026 V7: kocht nur mit Besitzer/Gangmitglied online, höchstens 1 Camper je Gang bzw. Zivilist, Heat 1,5', async () => {
    const H = await import('../src/server/fraction/heat');
    H.resetHeatForTests();
    const second = new V.IvVehicle({ id: 901, typeId: 668, maxWeight: 50, displayName: 'Journey' });
    second.entity = 78;
    coords.set(78, [3000, 0, 0]);
    V.addVehicle(second);
    const fill = (v: typeof camper) => {
      v.camper!.clear();
      v.trunk.clear();
      v.camper!.add(60, 5);
      v.camper!.add(61, 5);
      v.camper!.add(128, 1);
      v.camper!.add(129, 1);
    };
    fill(camper);
    fill(second);
    camper.fractionId = 0;
    camper.ownerCharacterId = civ.characterId;
    second.fractionId = 0;
    second.ownerCharacterId = civ.characterId;
    // Besitzer offline: kein Kochen
    civ.loaded = false;
    expect(K.cookTick(() => 0.5)).toBe(0);
    expect(camper.camper!.amount(27)).toBe(0);
    civ.loaded = true;
    // zwei Camper desselben Zivilisten: nur einer kocht, der zweite behält seinen Inhalt
    expect(K.cookTick(() => 0.5)).toBe(1);
    expect(camper.camper!.amount(27)).toBe(1);
    expect(second.camper!.amount(27)).toBe(0);
    expect(second.camper!.amount(60)).toBe(5);
    expect(H.heatOf(`c:${civ.characterId}`)).toBeCloseTo(1.5);
    // Gang-Camper: ein Mitglied der Gang online genügt; eigenes Limit je Gang
    second.fractionId = 13;
    second.ownerCharacterId = 0;
    expect(K.camperOwnerOnline(second)).toBe(true);
    expect(K.cookTick(() => 0.5)).toBe(2);
    expect(second.camper!.amount(27)).toBe(1);
    expect(H.heatOf('f:13')).toBeCloseTo(1.5);
    second.fractionId = 14; // keine Mitglieder online
    expect(K.camperOwnerOnline(second)).toBe(false);
    expect(K.cookTick(() => 0.5)).toBe(1);
    expect(second.camper!.amount(27)).toBe(1);
    second.entity = 0;
  });
});
