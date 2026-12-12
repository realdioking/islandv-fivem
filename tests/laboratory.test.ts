import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-02 Paket c – Fraktionslabore. */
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
const LAB = { id: 3, fraction_id: 13, x: 100, y: 0, z: 0, xx: 500, yy: 0, zz: 0, inv_x: 505, inv_y: 0, inv_z: 0, item_id: 60, item_id2: 61, item_id3: null, amount: 1, amount2: 2, amount3: 0, getitem_id: 27, getamount: 2, locked: 1, breakable_cooldown_until: null };
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `fraction_laboratory`')) return [LAB] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let L: typeof import('../src/server/fraction/laboratory');
let slots: typeof import('../src/server/inventory/slots');
let member: Ch;
let rival: Ch;
let cop: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 27, name: 'Kokain', weight: 0.15 },
    { itemID: 60, name: 'Kokainpaste', weight: 0.25 },
    { itemID: 61, name: 'Baggy', weight: 0.1 },
    { itemID: 66, name: 'Schweißbrenner', weight: 1, usable: true },
    { itemID: 5, name: 'Wasser', weight: 0.5 },
  ]);
  L = await import('../src/server/fraction/laboratory');
  slots = await import('../src/server/inventory/slots');
  await L.loadLaboratories(fakeDb);
  L.registerLaboratories();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  member = mk(1, 13, 2);
  rival = mk(2, 14, 7);
  cop = mk(3, 2, 6);
  for (const c of [member, rival, cop]) await L.loadLabBagForTests(c);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
});

describe('Labor', () => {
  it('lädt Rohstoffe, Produkt und Zustand', () => {
    const lab = L.labById(3)!;
    expect(lab.inputs).toEqual([{ itemId: 60, amount: 1 }, { itemId: 61, amount: 2 }]);
    expect(lab.outputItem).toBe(27);
    expect(lab.locked).toBe(true);
    expect(L.canUseItem(lab, 27)).toBe(true);
    expect(L.canUseItem(lab, 5)).toBe(false);
  });
  it('E/L: nur eigene Fraktion schließt auf und betritt, eigener Bucket', () => {
    const lab = L.labById(3)!;
    coords.set(1, [100, 0, 0]);
    expect(L.pressELab(member.player, member)).toBe(true);
    expect(notes(1)).toContain('Das Labor ist abgeschlossen!');
    coords.set(2, [100, 0, 0]);
    expect(L.pressLLab(rival.player, rival)).toBe(false);
    expect(L.pressLLab(member.player, member)).toBe(true);
    expect(lab.locked).toBe(false);
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `fraction_laboratory` SET `locked` = ? WHERE `id` = ?', params: [0, 3] });
    L.pressELab(member.player, member);
    expect(coords.get(1)).toEqual([500, 0, 0]);
    expect(buckets.get(1)).toBe(L.LAB_BUCKET_BASE + 13);
    L.pressELab(rival.player, rival);
    expect(notes(2)).toContain('Du hast keinen Zugang zu diesem Labor!');
  });
  it('Lager nur am eigenen Lagerpunkt, nur Labor-Items, 400 kg (SEC-69)', () => {
    const slot = slots.inventorySlot(11)!;
    const ctx = (c: Ch, itemId: number, amount = 1) => ({ p: c.player, c, oldInv: 1, newInv: 11, itemId, amount, typeId: 3, weight: 0 });
    coords.set(1, [505, 0, 0]);
    expect(slot.accept!(ctx(member, 60))).toBe(true);
    expect(slot.accept!(ctx(member, 5))).toBe(false);
    expect(slot.accept!(ctx(member, 60, 2000))).toBe(false); // 500 kg
    expect(notes(1)).toContain('Das Labor ist voll!');
    coords.set(2, [505, 0, 0]);
    expect(slot.accept!(ctx(rival, 60))).toBe(false); // falsche Dimension/Fraktion
  });
  it('Produktion: 1 Paste + 2 Baggys → 2 Kokain, sonst nichts', () => {
    const lab = L.labById(3)!;
    const bag = L.labBagOf(member)!;
    bag.add(60, 1);
    bag.add(61, 3);
    expect(L.produce(lab, bag)).toBe(true);
    expect([bag.amount(60), bag.amount(61), bag.amount(27)]).toEqual([0, 1, 2]);
    expect(L.produce(lab, bag)).toBe(false);
  });
  it('Schweißbrenner: Rang 7, 10 min, dann offen, Sperre 24 h, 5 % Loot, Entnahme ohne Doppelung (BUG-94)', async () => {
    const lab = L.labById(3)!;
    lab.locked = true;
    const bag = L.labBagOf(member)!;
    bag.clear();
    bag.add(27, 100);
    coords.set(3, [100, 0, 0]);
    buckets.set(3, 0);
    cop.fracRank = 6;
    expect(L.torchAtLab(cop.player, cop)).toBe(true);
    expect(notes(3)).toContain('Du hast keine Berechtigung, ein Labor anzugreifen!');
    cop.fracRank = 7;
    cop.inv.addItem(66, 1);
    expect(L.torchAtLab(cop.player, cop)).toBe(true);
    expect(cop.inv.getItemAmount(66)).toBe(0);
    expect(notes(1)).toContain('Euer Labor wird aufgebrochen!');
    await vi.advanceTimersByTimeAsync(L.BREAK_MS() + 1000);
    expect(lab.locked).toBe(false);
    expect(L.canBeAttacked(lab)).toBe(false);
    expect(bag.amount(27)).toBe(95);
    expect(L.lootOf(3)!.get(27)).toBe(5);
    expect(notes(3)).toContain('Die Tür ist aufgebrochen. Ihr habt Zugriff auf das Loot-Inventar.');
    const loot = slots.inventorySlot(16)!;
    const ctx = { p: cop.player, c: cop, oldInv: 16, newInv: 1, itemId: 27, amount: 5, typeId: 3, weight: 0.75 };
    expect(loot.release!(ctx)).toBe('ok');
    expect(L.lootOf(3)!.has(27)).toBe(false);
    expect(cop.inv.getItemAmount(27)).toBe(0); // nur release – das Ziel legt es ab, nicht der Loot (keine Doppelung)
    expect(loot.release!(ctx)).toBe('fail');
  });
  it('Abbruch mit E gibt das Labor sofort frei', async () => {
    const lab = L.labById(3)!;
    lab.locked = true;
    lab.cooldownUntil = null;
    rival.inv.addItem(66, 1);
    coords.set(2, [100, 0, 0]);
    buckets.set(2, 0);
    expect(L.torchAtLab(rival.player, rival)).toBe(true);
    rival.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(rival.itemUse).toBe(false);
    expect(lab.locked).toBe(true);
    cop.inv.addItem(66, 1);
    cop.itemUse = false;
    expect(L.torchAtLab(cop.player, cop)).toBe(true); // nicht mehr blockiert
    cop.task += 1;
    await vi.advanceTimersByTimeAsync(1000);
  });
});
