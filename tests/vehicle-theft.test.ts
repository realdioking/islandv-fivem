import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Fahrzeugdiebstahl „NPC + Spieler temporär“ (12.12.2026, src/server/vehicles/theft.ts): Ziele, Polizei-Mindestzahl,
 * Alarm/Leitstelle, Aufbrechen/Kurzschließen (serverseitig geprüft), Hehler (nur Badfraks, Klasse, Cooldown, Limit),
 * verlassene Spielerfahrzeuge → Verwahrstelle. Natives und Nachbarsysteme sind nachgebildet.
 */
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, number[]>();
const pop = new Map<number, number>();
const models = new Map<number, number>();
const types = new Map<number, string>();
const seats = new Map<number, Map<number, number>>();
const inVeh = new Map<number, number>();
const states = new Map<number, Record<string, unknown>>();
const locks = new Map<number, number>();
const deleted: number[] = [];
const buckets = new Map<number, number>();
const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toLowerCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};
Object.assign(g, {
  GetConvar: (_n: string, fb: string) => fb,
  GetHashKey: hashOf,
  DoesEntityExist: (e: number) => coords.has(e),
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetAllVehicles: () => [...coords.keys()].filter((e) => e >= 500),
  GetEntityRoutingBucket: (e: number) => buckets.get(e) ?? 0,
  GetEntityPopulationType: (e: number) => pop.get(e) ?? 7,
  GetEntityModel: (e: number) => models.get(e) ?? 0,
  GetVehicleType: (e: number) => types.get(e) ?? 'automobile',
  GetPedInVehicleSeat: (v: number, s: number) => seats.get(v)?.get(s) ?? 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  SetVehicleDoorsLocked: (e: number, l: number) => locks.set(e, l),
  SetEntityOrphanMode: () => undefined,
  SetVehicleAlarm: () => undefined,
  NetworkGetNetworkIdFromEntity: (e: number) => e + 10_000,
  DeleteEntity: (e: number) => {
    deleted.push(e);
    coords.delete(e);
  },
  Entity: (e: number) => ({
    state: {
      set: (k: string, v: unknown) => {
        const s = states.get(e) ?? {};
        s[k] = v;
        states.set(e, s);
      },
    },
  }),
});

const notes: { text: string }[] = [];
const calls: { name: string; text: string }[] = [];
const uses: { ms: number; done: () => void; onCancel?: () => void }[] = [];
let police = 5;
const impounded: number[] = [];
const rentalEntities = new Set<number>();
const ivVehicles = new Map<number, FakeVeh>();
const characters = new Map<number, FakeChar>();
let doorTarget = false;
const pressE: ((p: unknown, c: unknown) => unknown)[] = [];
const clientEvents = new Map<string, (...a: unknown[]) => unknown>();
const expected: string[] = [];

vi.mock('../src/server/core/notify', () => ({ notify: (_p: unknown, _c: string, _h: string, text: string) => notes.push({ text }) }));
vi.mock('../src/server/character/character', () => ({ characters, characterOf: (p: { c: FakeChar }) => p.c }));
vi.mock('../src/server/character/animation', () => ({ stopAnimation: () => undefined }));
vi.mock('../src/server/core/db', () => ({
  db: () => ({
    query: async (sql: string) =>
      sql.includes('FROM `vehicles`')
        ? [
            { vehicleName: 'asea', displayName: 'Declasse Asea', price: 5000 },
            { vehicleName: 'zentorno', displayName: 'Pegassi Zentorno', price: 725000 },
            { vehicleName: 'buffalo', displayName: 'Bravado Buffalo', price: 35000 },
          ]
        : [],
    execute: async () => ({ affectedRows: 1, insertId: 0 }),
  }),
}));
vi.mock('../src/server/core/events', () => ({
  onClient: (n: string, _s: unknown, fn: (...a: unknown[]) => unknown) => clientEvents.set(n, fn),
  expectCallback: (_p: unknown, n: string) => expected.push(n),
}));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));
vi.mock('../src/server/core/world-entities', () => ({ createWorldPed: () => 1 }));
vi.mock('../src/server/fraction/core', () => ({ onlineOnDuty: (f: number) => (f === 2 ? police : 0) }));
vi.mock('../src/server/inventory/use/common', () => ({
  canStartUse: (c: FakeChar) => !c.itemUse,
  startTimedUse: (c: FakeChar, _item: number, u: { ms: number; done: () => void; onCancel?: () => void }) => {
    c.itemUse = true;
    uses.push(u);
  },
}));
vi.mock('../src/server/inventory/use/registry', () => ({ interceptItemUse: () => undefined }));
vi.mock('../src/server/keypress/press-e', () => ({ onPressE: (_n: string, fn: (p: unknown, c: unknown) => unknown) => pressE.push(fn) }));
vi.mock('../src/server/phone/service', () => ({ addLspdCall: (name: string, text: string) => calls.push({ name, text }) }));
vi.mock('../src/server/world/doors', () => ({ lockpickHasDoorOrCuffTarget: () => doorTarget }));
vi.mock('../src/server/vehicles/garage', () => ({
  impoundVehicle: async (v: FakeVeh) => {
    impounded.push(v.id);
    return true;
  },
  stillSpawned: (v: FakeVeh) => ivVehicles.get(v.entity) === v,
}));
vi.mock('../src/server/vehicles/rental', () => ({ isRentalEntity: (e: number) => rentalEntities.has(e) }));
vi.mock('../src/server/vehicles/special', () => ({ specialVehicleOf: () => undefined }));
vi.mock('../src/server/vehicles/vehicle', () => ({
  vehicleByEntity: (e: number) => ivVehicles.get(e),
  vehicleById: (id: number) => [...ivVehicles.values()].find((v) => v.id === id),
}));
vi.mock('../src/server/vehicles/access', () => ({
  canUseInside: (c: FakeChar, v: FakeVeh) => (v.ownerCharacterId === c.characterId || v.keys.has(c.characterId) ? 'owner' : null),
}));

interface FakeVeh {
  id: number;
  entity: number;
  ownerCharacterId: number;
  fractionId: number;
  businessId: number;
  keys: Set<number>;
  locked: boolean;
  engine: boolean;
  alarm: boolean;
  displayName: string;
  plate: string;
  exists(): boolean;
  position(): { x: number; y: number; z: number };
  setLocked(l: boolean, persist: boolean): void;
  setEngine(on: boolean, persist: boolean): void;
}
interface FakeChar {
  characterId: number;
  accountId: number;
  fractionId: number;
  itemUse: boolean;
  loaded: boolean;
  duty: boolean;
  specialduty: boolean;
  player: FakePlayer;
  inv: { hasItem: (id: number) => boolean; takeItem: (id: number, n: number) => void };
  money: number;
  lockpicks: number;
  handTransaction(title: string, amount: number): void;
}
interface FakePlayer {
  ped: number;
  c?: FakeChar;
  pos: { x: number; y: number; z: number };
  dimension: number;
  events: string[];
  distanceTo(o: { x: number; y: number; z: number }): number;
  triggerEvent(name: string, ...a: unknown[]): void;
}

const T = await import('../src/server/vehicles/theft');

function makeChar(id: number, fractionId = 0): FakeChar {
  const p: FakePlayer = {
    ped: id,
    pos: { x: 0, y: 0, z: 0 },
    dimension: 0,
    events: [],
    distanceTo(o) {
      return Math.hypot(o.x - this.pos.x, o.y - this.pos.y, o.z - this.pos.z);
    },
    triggerEvent(name) {
      this.events.push(name);
    },
  };
  const c: FakeChar = {
    characterId: id,
    accountId: id,
    fractionId,
    itemUse: false,
    loaded: true,
    duty: false,
    specialduty: false,
    player: p,
    money: 0,
    lockpicks: 3,
    inv: {
      hasItem: () => c.lockpicks > 0,
      takeItem: (_id, n) => (c.lockpicks -= n),
    },
    handTransaction(_t, amount) {
      this.money += amount;
    },
  };
  p.c = c;
  characters.set(id, c);
  return c;
}
function npcCar(ent: number, at: number[], model = 'asea', population = 2): number {
  coords.set(ent, at);
  pop.set(ent, population);
  models.set(ent, hashOf(model) >>> 0);
  return ent;
}
function playerCar(ent: number, id: number, owner: number, at: number[], extra: Partial<FakeVeh> = {}): FakeVeh {
  coords.set(ent, at);
  const v: FakeVeh = {
    id,
    entity: ent,
    ownerCharacterId: owner,
    fractionId: 0,
    businessId: 0,
    keys: new Set(),
    locked: true,
    engine: false,
    alarm: false,
    displayName: 'Bravado Buffalo',
    plate: 'ABC123',
    exists: () => coords.has(ent),
    position: () => {
      const [x, y, z] = coords.get(ent) ?? [0, 0, 0];
      return { x: x!, y: y!, z: z! };
    },
    setLocked(l) {
      this.locked = l;
    },
    setEngine(on) {
      this.engine = on;
    },
    ...extra,
  };
  ivVehicles.set(ent, v);
  return v;
}
const never = () => 0.99; // kein Abbruch, kein Verlust
const always = () => 0; // Abbruch und Verlust

beforeEach(() => {
  T.resetTheft();
  for (const m of [coords, pop, models, types, seats, inVeh, states, locks, ivVehicles, characters, buckets]) m.clear();
  rentalEntities.clear();
  notes.length = 0;
  calls.length = 0;
  uses.length = 0;
  impounded.length = 0;
  deleted.length = 0;
  expected.length = 0;
  police = 5;
  doorTarget = false;
});

describe('Klassen und Preise', () => {
  it('Klasse nach Katalogpreis, unbekannt = null', () => {
    expect(T.classOfPrice(0)).toBeNull();
    expect(T.classOfPrice(1)).toBeNull();
    expect(T.classOfPrice(19_999)).toBe(1);
    expect(T.classOfPrice(20_000)).toBe(2);
    expect(T.classOfPrice(74_999)).toBe(2);
    expect(T.classOfPrice(75_000)).toBe(3);
    expect(T.classOfPrice(250_000)).toBe(4);
  });
  it('Standardpreise je Klasse aus den Einstellungen', () => {
    expect([1, 2, 3, 4].map((k) => T.payoutFor(k as 1))).toEqual([800, 1500, 3000, 5000]);
  });
});

describe('Ziele', () => {
  it('NPC-Fahrzeug ja, Missions-/Serverfahrzeug nein, Einsatzfahrzeug nein, Mietwagen nein, Flugzeug nein', () => {
    const c = makeChar(1);
    expect(T.checkTarget(c as never, npcCar(501, [0, 0, 0]))).toMatchObject({ ok: true, kind: 'npc' });
    expect(T.checkTarget(c as never, npcCar(502, [0, 0, 0], 'asea', 7)).ok).toBe(false);
    expect(T.checkTarget(c as never, npcCar(503, [0, 0, 0], 'police')).ok).toBe(false);
    rentalEntities.add(npcCar(504, [0, 0, 0]));
    expect(T.checkTarget(c as never, 504).ok).toBe(false);
    types.set(npcCar(505, [0, 0, 0]), 'plane');
    expect(T.checkTarget(c as never, 505).ok).toBe(false);
  });
  it('Spielerfahrzeug ja; Fraktionsfahrzeug und eigenes/Schlüssel nein', () => {
    const c = makeChar(1);
    expect(T.checkTarget(c as never, playerCar(510, 77, 9, [0, 0, 0]).entity)).toMatchObject({ ok: true, kind: 'player' });
    expect(T.checkTarget(c as never, playerCar(511, 78, 0, [0, 0, 0], { fractionId: 2 }).entity).ok).toBe(false);
    expect(T.checkTarget(c as never, playerCar(512, 79, 1, [0, 0, 0]).entity).ok).toBe(false);
    const k = playerCar(513, 80, 9, [0, 0, 0]);
    k.keys.add(1);
    expect(T.checkTarget(c as never, 513).ok).toBe(false);
  });
});

describe('Aufbrechen und Kurzschließen', () => {
  it('Tür-/Fessel-Ziel hat Vorrang (bisheriges Dietrich-Verhalten)', () => {
    const c = makeChar(1);
    npcCar(501, [1, 0, 0]);
    doorTarget = true;
    expect(T.interceptLockpick(c.player as never, c as never)).toBe(false);
    expect(uses).toHaveLength(0);
  });
  it('NPC: aufbrechen → offen, Motor aus; kurzschließen → Motor an (Server-State-Bag)', () => {
    const c = makeChar(1);
    npcCar(501, [1, 0, 0]);
    expect(T.startBreakIn(c.player as never, c as never, never)).toBe(true);
    expect(uses[0]!.ms).toBe(20_000);
    uses[0]!.done();
    expect(locks.get(501)).toBe(1);
    expect(states.get(501)!.engine).toBe(false);
    expect(T.theftOf(501)).toMatchObject({ opened: true, hotwired: false, kind: 'npc', thiefCharacterId: 1 });
    expect(calls).toHaveLength(0); // NPC: keine Leitstelle
    inVeh.set(1, 501);
    seats.set(501, new Map([[-1, 1]]));
    expect(T.startHotwire(c.player as never, c as never, never)).toBe(true);
    expect(uses[1]!.ms).toBe(25_000);
    uses[1]!.done();
    expect(states.get(501)!.engine).toBe(true);
    expect(T.theftOf(501)!.hotwired).toBe(true);
  });
  it('Abbruch mit Verlust des Dietrichs; weggegangen → nichts passiert', () => {
    const c = makeChar(1);
    npcCar(501, [1, 0, 0]);
    T.startBreakIn(c.player as never, c as never, always);
    uses[0]!.done();
    expect(c.lockpicks).toBe(2);
    expect(T.theftOf(501)).toBeUndefined();
    expect(notes.at(-1)!.text).toContain('abgebrochen');
    c.itemUse = false;
    T.startBreakIn(c.player as never, c as never, never);
    c.player.pos = { x: 50, y: 0, z: 0 };
    uses[1]!.done();
    expect(T.theftOf(501)).toBeUndefined();
  });
  it('Doppelaktion: zweiter Dieb am selben Fahrzeug wird abgewiesen', () => {
    const a = makeChar(1);
    const b = makeChar(2);
    npcCar(501, [1, 0, 0]);
    T.startBreakIn(a.player as never, a as never, never);
    T.startBreakIn(b.player as never, b as never, never);
    expect(uses).toHaveLength(1);
    expect(notes.at(-1)!.text).toContain('schon jemand');
  });
  it('Spielerfahrzeug: zu wenig Polizei → nein; sonst Alarm + Leitstelle, längere Dauer', () => {
    const c = makeChar(1);
    const cop = makeChar(5, 2);
    cop.duty = true;
    const v = playerCar(510, 77, 9, [1, 0, 0]);
    police = 1;
    T.startBreakIn(c.player as never, c as never, never);
    expect(uses).toHaveLength(0);
    expect(notes.at(-1)!.text).toContain('zu wenig Polizisten');
    police = 2;
    T.startBreakIn(c.player as never, c as never, never);
    expect(uses[0]!.ms).toBe(60_000);
    expect(calls).toEqual([{ name: 'Fahrzeugalarm', text: 'Fahrzeugaufbruch: Bravado Buffalo, Kennzeichen ABC123' }]);
    expect(cop.player.events).toContain('veh_startAlarm');
    uses[0]!.done();
    expect(v.locked).toBe(false);
    inVeh.set(1, 510);
    seats.set(510, new Map([[-1, 1]]));
    T.startHotwire(c.player as never, c as never, never);
    uses[1]!.done();
    expect(v.engine).toBe(true);
    expect(calls).toHaveLength(1); // Alarm nur einmal je Diebstahl
  });
});

describe('Hehler', () => {
  const atFence = (c: FakeChar) => (c.player.pos = { x: T.FENCE.x + 1, y: T.FENCE.y, z: T.FENCE.z });
  function stolenNpc(c: FakeChar, ent = 501, model = 'asea'): void {
    npcCar(ent, [T.FENCE.x + 5, T.FENCE.y, T.FENCE.z], model);
    c.player.pos = { x: T.FENCE.x + 5, y: T.FENCE.y + 1, z: T.FENCE.z };
    T.startBreakIn(c.player as never, c as never, never);
    uses.at(-1)!.done();
    c.itemUse = false;
    inVeh.set(c.player.ped, ent);
    seats.set(ent, new Map([[-1, c.player.ped]]));
    T.startHotwire(c.player as never, c as never, never);
    uses.at(-1)!.done();
    c.itemUse = false;
    inVeh.delete(c.player.ped);
    seats.delete(ent);
    atFence(c);
  }
  it('nur Badfraks (Gangs 11–40)', async () => {
    const c = makeChar(1, 0);
    stolenNpc(c);
    expect(await T.checkFenceSale(c.player as never, c as never)).toMatchObject({ ok: false });
    c.fractionId = 2;
    expect((await T.checkFenceSale(c.player as never, c as never)).ok).toBe(false);
    c.fractionId = 12;
    expect(await T.checkFenceSale(c.player as never, c as never)).toMatchObject({ ok: true, price: 800, cls: 1 });
  });
  it('Verkauf: Fahrzeug weg, Geld, dann Cooldown; Klasse nach Katalog', async () => {
    const c = makeChar(1, 12);
    stolenNpc(c, 501, 'zentorno');
    await T.openFence(c.player as never, c as never);
    expect(expected).toContain('theft_fence_sell');
    expect(await T.sellToFence(c.player as never, c as never)).toBe(true);
    expect(c.money).toBe(5000);
    expect(deleted).toContain(501);
    expect(T.theftOf(501)).toBeUndefined();
    stolenNpc(c, 502);
    const chk = await T.checkFenceSale(c.player as never, c as never);
    expect(chk.ok).toBe(false);
    expect((chk as { reason: string }).reason).toContain('Minuten');
    // ohne geöffnetes Angebot kein Verkauf (Client kann das Event nicht einfach schicken)
    expect(await T.sellToFence(c.player as never, c as never)).toBe(false);
    expect(c.money).toBe(5000);
  });
  it('Tageslimit je Charakter', async () => {
    const c = makeChar(1, 12);
    const day = new Date(2026, 11, 12, 10).getTime();
    for (let i = 0; i < 3; i++) {
      stolenNpc(c, 501 + i);
      await T.openFence(c.player as never, c as never);
      expect(await T.sellToFence(c.player as never, c as never, day + i * 31 * 60_000)).toBe(true);
    }
    stolenNpc(c, 510);
    const chk = await T.checkFenceSale(c.player as never, c as never, day + 4 * 31 * 60_000);
    expect((chk as { reason: string }).reason).toContain('Für heute');
    expect(T.salesToday(1, day + 24 * 3_600_000)).toBe(0);
  });
  it('Spielerfahrzeuge kauft der Hehler nicht', async () => {
    const c = makeChar(1, 12);
    const v = playerCar(520, 90, 9, [T.FENCE.x + 5, T.FENCE.y, T.FENCE.z]);
    c.player.pos = { x: T.FENCE.x + 5, y: T.FENCE.y + 1, z: T.FENCE.z };
    T.startBreakIn(c.player as never, c as never, never);
    uses.at(-1)!.done();
    atFence(c);
    const chk = await T.checkFenceSale(c.player as never, c as never);
    expect((chk as { reason: string }).reason).toContain('Zugelassene Wagen');
    expect(v.ownerCharacterId).toBe(9);
  });
});

describe('Verlassene Spielerfahrzeuge', () => {
  function steal(): { c: FakeChar; v: FakeVeh } {
    const c = makeChar(1);
    const owner = makeChar(9);
    owner.player.pos = { x: 500, y: 0, z: 0 }; // weit weg (Eigentümer in der Nähe beendet den Diebstahl)
    const v = playerCar(510, 77, 9, [1, 0, 0]);
    T.startBreakIn(c.player as never, c as never, never);
    uses.at(-1)!.done();
    c.itemUse = false;
    inVeh.set(1, 510);
    seats.set(510, new Map([[-1, 1]]));
    T.startHotwire(c.player as never, c as never, never);
    uses.at(-1)!.done();
    return { c, v };
  }
  it('kurzgeschlossen und 10 min leer → Verwahrstelle, Eigentümer informiert', async () => {
    steal();
    const t0 = 1_000_000;
    await T.theftTick(t0); // Dieb sitzt noch drin
    seats.delete(510);
    await T.theftTick(t0 + 60_000);
    await T.theftTick(t0 + 60_000 + 9 * 60_000);
    expect(impounded).toEqual([]);
    await T.theftTick(t0 + 60_000 + 10 * 60_000);
    expect(impounded).toEqual([77]);
    expect(notes.at(-1)!.text).toContain('Verwahrstelle');
  });
  it('Eigentümer sitzt wieder drin → zurückgeholt, kein Abschleppen', async () => {
    steal();
    seats.set(510, new Map([[-1, 9]]));
    await T.theftTick(1_000_000);
    expect(T.theftOf(510)).toBeUndefined();
    seats.delete(510);
    await T.theftTick(1_000_000 + 60 * 60_000);
    expect(impounded).toEqual([]);
  });
  it('12.12.2026: Eigentümer steht am leeren Fahrzeug → Diebstahl beendet', async () => {
    steal();
    seats.delete(510);
    characters.get(9)!.player.pos = { x: 2, y: 0, z: 0 };
    await T.theftTick(1_000_000);
    expect(T.theftOf(510)).toBeUndefined();
    await T.theftTick(1_000_000 + 60 * 60_000);
    expect(impounded).toEqual([]);
  });
  it('12.12.2026: Eigentümer schließt per L ab/auf → Diebstahl beendet; Fremder nicht', () => {
    const { c, v } = steal();
    T.theftRecoveredBy(c as never, v as never); // Dieb hat keinen Schlüssel
    expect(T.theftOf(510)).toBeDefined();
    T.theftRecoveredBy(characters.get(9) as never, v as never);
    expect(T.theftOf(510)).toBeUndefined();
  });
});

describe('12.12.2026: Aufräumen', () => {
  it('Fehlschlag/Abbruch am Spielerfahrzeug ohne geöffnetes Schloss → Eintrag weg, Alarm nicht doppelt', () => {
    const c = makeChar(1);
    playerCar(510, 77, 9, [1, 0, 0]);
    T.startBreakIn(c.player as never, c as never, always);
    expect(T.theftOf(510)).toBeDefined();
    uses[0]!.done();
    expect(T.theftOf(510)).toBeUndefined();
    expect(calls).toHaveLength(1);
    c.itemUse = false;
    c.lockpicks = 3;
    T.startBreakIn(c.player as never, c as never, never);
    expect(calls).toHaveLength(1); // Alarm läuft noch – keine zweite Leitstellenmeldung
    uses[1]!.onCancel!();
    expect(T.theftOf(510)).toBeUndefined();
  });
  it('NPC-Fahrzeug: nach 15 min leer gelöscht, Eintrag entfernt; besetzt bleibt es', async () => {
    const c = makeChar(1);
    npcCar(501, [1, 0, 0]);
    T.startBreakIn(c.player as never, c as never, never);
    uses[0]!.done();
    expect(T.theftOf(501)).toBeDefined();
    const t0 = 2_000_000;
    seats.set(501, new Map([[-1, 1]]));
    await T.theftTick(t0);
    await T.theftTick(t0 + 30 * 60_000);
    expect(deleted).not.toContain(501);
    seats.delete(501);
    await T.theftTick(t0 + 31 * 60_000);
    await T.theftTick(t0 + 31 * 60_000 + 14 * 60_000);
    expect(T.theftOf(501)).toBeDefined();
    await T.theftTick(t0 + 31 * 60_000 + 15 * 60_000);
    expect(deleted).toContain(501);
    expect(T.theftOf(501)).toBeUndefined();
  });
  it('nächstes Fahrzeug nur im eigenen Routing-Bucket', () => {
    const c = makeChar(1);
    npcCar(501, [1, 0, 0]);
    buckets.set(501, 7);
    expect(T.nearestVehicle(c.player as never)).toBe(0);
    c.player.dimension = 7;
    expect(T.nearestVehicle(c.player as never)).toBe(501);
  });
});
