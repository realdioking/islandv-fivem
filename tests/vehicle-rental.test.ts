import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Mietwagen „NPC + Business“ (12.12.2026, src/server/vehicles/rental.ts): Preise/Kaution, ein Mietwagen je Charakter,
 * Warnung 5 min vorher, Mietende/Rückgabe mit Schadensabzug, Schlüssel nur für den Mieter, Menü-Token serverseitig,
 * Firmenflotte (Verwaltung nur Inhaber/Mitinhaber, Preisgrenzen, Einnahmen aufs Firmenkonto, ohne Tabelle im Speicher).
 */
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, number[]>();
const health = new Map<number, [number, number]>();
const seats = new Map<number, Map<number, number>>();
const locks = new Map<number, number>();
const deleted: number[] = [];
let nextEnt = 700;
Object.assign(g, {
  GetConvar: (_n: string, fb: string) => fb,
  GetHashKey: (s: string) => s.length,
  DoesEntityExist: (e: number) => coords.has(e),
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetAllVehicles: () => [...coords.keys()],
  GetVehicleEngineHealth: (e: number) => health.get(e)?.[0] ?? 1000,
  GetVehicleBodyHealth: (e: number) => health.get(e)?.[1] ?? 1000,
  GetPedInVehicleSeat: (v: number, s: number) => seats.get(v)?.get(s) ?? 0,
  GetVehiclePedIsIn: () => 0,
  CreateVehicleServerSetter: (_h: number, _t: string, x: number, y: number, z: number) => {
    const e = nextEnt++;
    coords.set(e, [x, y, z]);
    return e;
  },
  SetEntityRoutingBucket: () => undefined,
  GetEntityRoutingBucket: () => 0, // 13.12.2026 Schließ-Rückmeldung (vehicles/lock-feedback.ts)
  NetworkGetNetworkIdFromEntity: (e: number) => e + 5000,
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleColours: () => undefined,
  SetVehicleDoorsLocked: (e: number, l: number) => locks.set(e, l),
  DeleteEntity: (e: number) => {
    deleted.push(e);
    coords.delete(e);
  },
  Entity: () => ({ state: { set: () => undefined } }),
});

const notes: { text: string }[] = [];
const payments: { price: number; onPaid: (c: unknown, t: string) => Promise<void> }[] = [];
const bizBank: { id: number; amount: number }[] = [];
const characters = new Map<number, FakeChar>();
const members = new Map<string, { owner: boolean; coOwner: boolean }>();
let fleetTable: 'missing' | { vehicleID: number; businessID: number; pricePerHour: number }[] = 'missing';
const sql: { sql: string; params: unknown[] }[] = [];
const bizVehicles = new Map<number, { id: number; businessID: number; inGarage: number; numberPlate: string; displayName: string }>();
const spawnedBiz = new Map<number, FakeVeh>();
const garageReturns: number[] = [];
/** 12.12.2026: Fehlerfälle (Buchung wirft, Zurückstellen wirft, Verbindung während des Ausparkens getrennt) */
let bankThrows = false;
let returnThrows = 0;
let onTakeOut: (() => void) | null = null;

vi.mock('../src/server/core/notify', () => ({ notify: (_p: unknown, _c: string, _h: string, text: string) => notes.push({ text }) }));
vi.mock('../src/server/character/character', () => ({ characters, characterOf: (p: { c: FakeChar }) => p.c }));
vi.mock('../src/server/business/bank', () => ({
  businessBankTransaction: async (id: number, _t: string, amount: number) => {
    if (bankThrows) throw new Error('DB weg');
    bizBank.push({ id, amount });
    return id !== 404;
  },
}));
vi.mock('../src/server/chat/registry', () => ({ command: () => undefined }));
vi.mock('../src/server/core/events', () => ({ onClient: () => undefined }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));
vi.mock('../src/server/core/world-entities', () => ({ createWorldPed: () => 1, addBlip: () => 1 }));
vi.mock('../src/server/economy/payment', () => ({
  requestPayment: (_c: unknown, _t: string, _d: string, price: number, onPaid: (c: unknown, t: string) => Promise<void>) => payments.push({ price, onPaid }),
}));
vi.mock('../src/server/keypress/press-e', () => ({ onPressE: () => undefined }));
vi.mock('../src/server/keypress/press-l', () => ({ onPressL: () => undefined, PressLOrder: { Vehicle: 50 } }));
vi.mock('../src/server/laptop/company', () => ({ member: async (b: number, c: number) => members.get(`${b}:${c}`) }));
vi.mock('../src/server/vehicles/dealer', () => ({ TEST_DRIVE: { spawn: { x: -980, y: -3348, z: 14.8 }, heading: 60 } }));
vi.mock('../src/server/vehicles/garage', () => ({
  garageById: () => ({ spawns: [{ x: -1055, y: -2654, z: 13.4, r: 147 }] }),
  freeSpawn: (s: { x: number; y: number; z: number; r: number }[]) =>
    s.find((p) => [...coords.values()].every(([x, y]) => Math.hypot(x! - p.x, y! - p.y) > 1.5)),
  takeOutSilently: async (vehId: number) => {
    onTakeOut?.();
    const row = bizVehicles.get(vehId);
    if (!row || row.inGarage !== 1) return null;
    row.inGarage = 0;
    const ent = nextEnt++;
    coords.set(ent, [-980, -3348, 14.8]);
    const v: FakeVeh = { id: vehId, entity: ent, ownerCharacterId: 0, businessId: row.businessID, keys: new Set(), plate: row.numberPlate, displayName: row.displayName, locked: false, setLocked(l) { this.locked = l; } };
    spawnedBiz.set(vehId, v);
    return v;
  },
  returnToGarage: async (v: FakeVeh) => {
    if (returnThrows > 0) {
      returnThrows--;
      throw new Error('flushStorage');
    }
    garageReturns.push(v.id);
    spawnedBiz.delete(v.id);
    coords.delete(v.entity);
    const row = bizVehicles.get(v.id);
    if (row) row.inGarage = 1;
    return true;
  },
}));
vi.mock('../src/server/vehicles/vehicle', () => ({ vehicleById: (id: number) => spawnedBiz.get(id) }));
vi.mock('../src/server/core/db', () => ({
  db: () => ({
    query: async (s: string, params: unknown[] = []) => {
      sql.push({ sql: s, params });
      if (s.includes('`business_rental_fleet`')) {
        if (fleetTable === 'missing') throw Object.assign(new Error("Table 'x.business_rental_fleet' doesn't exist"), { code: 'ER_NO_SUCH_TABLE', errno: 1146 });
        return fleetTable;
      }
      if (s.includes('INNER JOIN `business` b')) {
        return [...bizVehicles.values()].filter((r) => (params as number[]).includes(r.id) && r.inGarage === 1).map((r) => ({ ...r, businessName: 'Rent GmbH' }));
      }
      if (s.startsWith('SELECT cv.`id`, cv.`numberPlate`')) return [...bizVehicles.values()].filter((r) => r.businessID === params[0]);
      if (s.startsWith('SELECT 1 FROM `character_vehicles`')) return [...bizVehicles.values()].filter((r) => r.id === params[0] && r.businessID === params[1]);
      return [];
    },
    execute: async (s: string, params: unknown[] = []) => {
      sql.push({ sql: s, params });
      return { affectedRows: 1, insertId: 0 };
    },
  }),
}));

interface FakeVeh {
  id: number;
  entity: number;
  ownerCharacterId: number;
  businessId: number;
  keys: Set<number>;
  plate: string;
  displayName: string;
  locked: boolean;
  setLocked(l: boolean, persist?: boolean): void;
}
interface FakeChar {
  characterId: number;
  accountId: number;
  businessId: number;
  inBusiness: boolean;
  bank: number;
  player: FakePlayer;
  bankTransaction(t: string, amount: number): void;
}
interface FakePlayer {
  ped: number;
  c?: FakeChar;
  pos: { x: number; y: number; z: number };
  sent: { name: string; args: unknown[] }[];
  distanceTo(o: { x: number; y: number; z: number }): number;
  triggerEvent(name: string, ...a: unknown[]): void;
}

const R = await import('../src/server/vehicles/rental');
const A = await import('../src/server/vehicles/access');
const special = await import('../src/server/vehicles/special');
const LSIA = R.STATIONS[0]!;

function makeChar(id: number): FakeChar {
  const p: FakePlayer = {
    ped: id,
    pos: { x: LSIA.ped.x + 1, y: LSIA.ped.y, z: LSIA.ped.z },
    sent: [],
    distanceTo(o) {
      return Math.hypot(o.x - this.pos.x, o.y - this.pos.y, o.z - this.pos.z);
    },
    triggerEvent(name, ...args) {
      this.sent.push({ name, args });
    },
  };
  const c: FakeChar = {
    characterId: id,
    accountId: id,
    businessId: 0,
    inBusiness: false,
    bank: 0,
    player: p,
    bankTransaction(_t, amount) {
      this.bank += amount;
    },
  };
  p.c = c;
  characters.set(id, c);
  return c;
}
const city = { kind: 'city', model: 'panto', name: 'Benefactor Panto', pricePerHour: 150 } as const;
/** Menüdaten (window_show/nativeUI_sendData) → Optionen */
const lastMenu = (c: FakeChar) => {
  const m = [...c.player.sent].reverse().find((x) => x.name === 'window_show' || x.name === 'nativeUI_sendData')!;
  return JSON.parse(String(m.args.at(-1))) as { windowTitle: string; options: { title: string; function: string }[] };
};
const token = (fn: string) => fn.split('|')[1]!;

beforeEach(() => {
  R.resetRental();
  special.clearSpecialVehicles();
  for (const m of [coords, health, seats, locks, characters, members, bizVehicles, spawnedBiz]) m.clear();
  for (const a of [notes, payments, bizBank, sql, deleted, garageReturns]) a.length = 0;
  fleetTable = 'missing';
  bankThrows = false;
  returnThrows = 0;
  onTakeOut = null;
});

describe('Preise und Kaution', () => {
  it('Gesamtpreis = Stunden × Preis + Kaution (ganze Dollar)', () => {
    expect(R.totalPrice(150, 3, 1000)).toBe(1450);
    expect(R.totalPrice(33.3, 3, 0)).toBe(100);
  });
  it('Schaden aus Motor/Karosserie; leichte Kratzer zählen nicht', () => {
    coords.set(1, [0, 0, 0]);
    health.set(1, [1000, 985]);
    expect(R.damageOf(1)).toBe(0);
    health.set(1, [500, 900]);
    expect(R.damageOf(1)).toBe(0.5);
    health.set(1, [-4000, 1000]);
    expect(R.damageOf(1)).toBe(1);
  });
  it('Kaution: Rückgabe voll minus Schaden, ohne Rückgabe einbehalten', () => {
    expect(R.depositRefund(1000, 0, true)).toBe(1000);
    expect(R.depositRefund(1000, 0.25, true)).toBe(750);
    expect(R.depositRefund(1000, 1, true)).toBe(0);
    expect(R.depositRefund(1000, 0, false)).toBe(0);
  });
});

describe('Stadtverleih', () => {
  it('mieten: Fahrzeug an der Verleihstelle, Schlüssel nur für den Mieter, max. 1 je Charakter', async () => {
    const c = makeChar(1);
    const r = await R.startRental(c as never, 'lsia', city, 2, 1000);
    expect(r.plate).toMatch(/^MIET\d{4}$/);
    const sv = special.specialVehicleOf(r.entity)!;
    expect(sv).toMatchObject({ id: R.RENTAL_VEHICLE_ID, accountId: 1, locked: true });
    expect(R.isRentalEntity(r.entity)).toBe(true);
    await expect(R.startRental(c as never, 'lsia', city, 1, 1000)).rejects.toThrow();
    expect(notes.at(-1)!.text).toContain('bereits einen Mietwagen');
    // L von außen: nur der Mieter
    const other = makeChar(2);
    other.player.pos = { x: -980, y: -3348, z: 14.8 };
    expect(R.pressLRental(other.player as never, other as never)).toBe(false);
    c.player.pos = { x: -980, y: -3347, z: 14.8 };
    expect(R.pressLRental(c.player as never, c as never)).toBe(true);
    expect(sv.locked).toBe(false);
  });
  it('ungültige Dauer und Entfernung werden abgelehnt (Zahlung wird dann erstattet)', async () => {
    const c = makeChar(1);
    await expect(R.startRental(c as never, 'lsia', city, 5, 1000)).rejects.toThrow();
    c.player.pos = { x: 0, y: 0, z: 0 };
    await expect(R.startRental(c as never, 'lsia', city, 1, 1000)).rejects.toThrow();
    expect(R.rentalOf(1)).toBeUndefined();
  });
  it('Rückgabe an der Verleihstelle: Kaution abzüglich Schaden, Fahrzeug gelöscht', async () => {
    const c = makeChar(1);
    const r = await R.startRental(c as never, 'lsia', city, 1, 1000);
    health.set(r.entity, [800, 1000]);
    expect(await R.endRental(r, 'return')).toBe(800);
    expect(c.bank).toBe(800);
    expect(deleted).toContain(r.entity);
    expect(R.rentalOf(1)).toBeUndefined();
    expect(await R.endRental(r, 'return')).toBe(0); // idempotent
    expect(c.bank).toBe(800);
  });
  it('Warnung 5 min vorher, Ende fern der Verleihstelle → Kaution einbehalten', async () => {
    const c = makeChar(1);
    const r = await R.startRental(c as never, 'lsia', city, 1, 1000);
    coords.set(r.entity, [0, 0, 0]);
    await R.rentalTick(r.endsAt - 6 * 60_000);
    expect(notes.some((n) => n.text.includes('5 Minuten'))).toBe(false);
    await R.rentalTick(r.endsAt - 4 * 60_000);
    expect(notes.filter((n) => n.text.includes('5 Minuten'))).toHaveLength(1);
    await R.rentalTick(r.endsAt - 3 * 60_000);
    expect(notes.filter((n) => n.text.includes('5 Minuten'))).toHaveLength(1);
    await R.rentalTick(r.endsAt);
    expect(R.rentalOf(1)).toBeUndefined();
    expect(c.bank).toBe(0);
    expect(deleted).toContain(r.entity);
  });
  it('Ende mit leerem Fahrzeug an einer Verleihstelle zählt als Rückgabe', async () => {
    const c = makeChar(1);
    const r = await R.startRental(c as never, 'lsia', city, 1, 1000);
    await R.rentalTick(r.endsAt + 1);
    expect(c.bank).toBe(1000);
  });
  it('Menü: unbekannte Token werden ignoriert; Auswahl → Dauer → Zahlung mit Server-Preis', async () => {
    const c = makeChar(1);
    await R.openStation(c.player as never, c as never, LSIA);
    const main = lastMenu(c);
    expect(main.options.map((o) => o.title)).toContain('Benefactor Panto – $150/h');
    await R.handleMenu(c.player as never, c as never, 'a99');
    expect(payments).toHaveLength(0);
    await R.handleMenu(c.player as never, c as never, token(main.options[1]!.function));
    const hours = lastMenu(c);
    expect(hours.options[3]!.title).toBe('3 Stunden – $1450');
    await R.handleMenu(c.player as never, c as never, token(hours.options[3]!.function));
    expect(payments.map((x) => x.price)).toEqual([1450]);
    await payments[0]!.onPaid(c, 'card');
    expect(R.rentalOf(1)).toMatchObject({ kind: 'city', deposit: 1000 });
    // weggegangen: Menü gilt nicht mehr
    await R.openStation(c.player as never, c as never, LSIA);
    c.player.pos = { x: 0, y: 0, z: 0 };
    await R.handleMenu(c.player as never, c as never, 'a1');
    expect(R.rentalOf(1)).toBeDefined();
  });
});

describe('Firmenverleih', () => {
  beforeEach(() => {
    bizVehicles.set(55, { id: 55, businessID: 7, inGarage: 1, numberPlate: 'BIZ55', displayName: 'Karin Futo' });
  });
  it('Verwaltung nur Inhaber/Mitinhaber; ohne Tabelle nur im Speicher; Preis begrenzt', async () => {
    const boss = makeChar(3);
    boss.inBusiness = true;
    boss.businessId = 7;
    await R.openFleetMenu(boss.player as never, boss as never);
    expect(notes.at(-1)!.text).toContain('Nur Inhaber');
    members.set('7:3', { owner: true, coOwner: false });
    await R.openFleetMenu(boss.player as never, boss as never);
    expect(R.fleetIsPersistent()).toBe(false);
    const list = lastMenu(boss);
    expect(list.options[1]!.title).toContain('nicht im Verleih');
    await R.handleMenu(boss.player as never, boss as never, token(list.options[1]!.function));
    await R.handleMenu(boss.player as never, boss as never, token(lastMenu(boss).options[1]!.function)); // in den Verleih
    expect(R.fleetEntry(55)).toEqual({ vehId: 55, businessId: 7, pricePerHour: 150 });
    expect(sql.some((s) => s.sql.startsWith('INSERT INTO `business_rental_fleet`'))).toBe(false);
    const plus100 = lastMenu(boss).options.find((o) => o.title === 'Preis +100')!;
    for (let i = 0; i < 60; i++) await R.handleMenu(boss.player as never, boss as never, token(plus100.function));
    expect(R.fleetEntry(55)!.pricePerHour).toBe(5000);
    // fremdes Firmenfahrzeug: keine Aktion
    bizVehicles.set(56, { id: 56, businessID: 8, inGarage: 1, numberPlate: 'X', displayName: 'Y' });
    expect(await R.businessOffers()).toHaveLength(1);
  });
  it('mit Tabelle: Freigabe wird gespeichert', async () => {
    fleetTable = [];
    const boss = makeChar(3);
    boss.inBusiness = true;
    boss.businessId = 7;
    members.set('7:3', { owner: false, coOwner: true });
    await R.openFleetMenu(boss.player as never, boss as never);
    await R.handleMenu(boss.player as never, boss as never, token(lastMenu(boss).options[1]!.function));
    await R.handleMenu(boss.player as never, boss as never, token(lastMenu(boss).options[1]!.function));
    expect(R.fleetIsPersistent()).toBe(true);
    expect(sql.find((s) => s.sql.startsWith('INSERT INTO `business_rental_fleet`'))!.params).toEqual([55, 7, 150]);
  });
  it('Kunde mietet Firmenwagen: Miete aufs Firmenkonto, Schlüssel nur im Speicher, Ende → zurück in die Garage', async () => {
    fleetTable = [{ vehicleID: 55, businessID: 7, pricePerHour: 200 }];
    const c = makeChar(1);
    const [offer] = await R.businessOffers();
    expect(offer).toMatchObject({ vehId: 55, businessId: 7, pricePerHour: 200, businessName: 'Rent GmbH' });
    const r = await R.startRental(c as never, 'lsia', offer!, 3, 1000);
    expect(bizBank).toEqual([{ id: 7, amount: 600 }]);
    const v = spawnedBiz.get(55)!;
    expect(v.keys.has(1)).toBe(true);
    expect(sql.some((s) => s.sql.includes('vehicle_key'))).toBe(false);
    expect(await R.businessOffers()).toHaveLength(0); // ausgeparkt = nicht im Angebot
    health.set(r.entity, [700, 1000]);
    expect(await R.endRental(r, 'return')).toBe(700);
    expect(v.keys.has(1)).toBe(false);
    expect(garageReturns).toEqual([55]);
    expect(bizBank.at(-1)).toEqual({ id: 7, amount: 300 }); // einbehaltene Kaution an die Firma
  });
  it('Preis inzwischen geändert → Miete abgelehnt (Zahlung wird erstattet)', async () => {
    fleetTable = [{ vehicleID: 55, businessID: 7, pricePerHour: 200 }];
    const c = makeChar(1);
    const [offer] = await R.businessOffers();
    await expect(R.startRental(c as never, 'lsia', { ...offer!, pricePerHour: 100 }, 1, 1000)).rejects.toThrow();
    expect(bizBank).toEqual([]);
    expect(bizVehicles.get(55)!.inGarage).toBe(1);
  });
});

describe('12.12.2026: Firmenmiete – Sperren und Fehlerfälle', () => {
  beforeEach(() => {
    bizVehicles.set(55, { id: 55, businessID: 7, inGarage: 1, numberPlate: 'BIZ55', displayName: 'Karin Futo' });
    fleetTable = [{ vehicleID: 55, businessID: 7, pricePerHour: 200 }];
  });
  async function rent(c: FakeChar) {
    const [offer] = await R.businessOffers();
    return R.startRental(c as never, 'lsia', offer!, 1, 1000);
  }
  it('vermietet: nur der Mieter hat Zugriff (Firmenmitglied gesperrt), Behälter nur mit echtem Schlüssel', async () => {
    const c = makeChar(1);
    const member = makeChar(2);
    expect(R.isRentedVehicle(55)).toBe(false);
    await rent(c);
    const v = spawnedBiz.get(55)!;
    expect(R.isRentedVehicle(55)).toBe(true);
    expect(A.rentedToOther(member as never, v as never)).toBe(true);
    expect(A.rentedToOther(c as never, v as never)).toBe(false);
    expect(A.canLockOutside(member as never, v as never)).toBe(false);
    expect(A.canUseInside(member as never, v as never)).toBeNull();
    // Mieter: Schlüssel zählt vor der Fraktionsregel (auch mit Fraktion ≠ 0)
    expect(A.canUseInside({ ...c, fractionId: 5 } as never, v as never)).toBe('key');
    // nur Speicher-Mietschlüssel → kein Kofferraum/Handschuhfach
    expect(A.rentalLookup().rentalKeyOnly(c as never, v as never)).toBe(true);
    expect(A.rentalLookup().rentalKeyOnly(member as never, v as never)).toBe(false);
  });
  it('Fahrzeug von Dritten entfernt → volle Kaution an den Mieter, nichts an die Firma', async () => {
    const c = makeChar(1);
    await rent(c);
    const v = spawnedBiz.get(55)!;
    spawnedBiz.delete(55); // z. B. Admin/Verwaltung hat den Wagen eingezogen
    coords.delete(v.entity);
    await R.rentalTick();
    expect(R.rentalOf(1)).toBeUndefined();
    expect(c.bank).toBe(1000);
    expect(bizBank).toEqual([{ id: 7, amount: 200 }]); // nur die Miete
  });
  it('Mieter parkt selbst ein → Kaution laut Einbehalt (an die Firma)', async () => {
    const c = makeChar(1);
    await rent(c);
    const v = spawnedBiz.get(55)!;
    A.rentalLookup().parkedByRenter(55);
    spawnedBiz.delete(55);
    coords.delete(v.entity);
    await R.rentalTick();
    expect(c.bank).toBe(0);
    expect(bizBank.at(-1)).toEqual({ id: 7, amount: 1000 });
  });
  it('Zurückstellen wirft → Kaution trotzdem erstattet, nächster Versuch stellt zurück', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const c = makeChar(1);
      const r = await rent(c);
      returnThrows = 1;
      const p = R.endRental(r, 'return');
      await vi.advanceTimersByTimeAsync(2000);
      expect(await p).toBe(1000);
      expect(c.bank).toBe(1000);
      expect(garageReturns).toEqual([55]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Tick: Fehler bei einer Miete bricht die übrigen nicht ab', async () => {
    const a = makeChar(1);
    const b = makeChar(2);
    const ra = await R.startRental(a as never, 'lsia', city, 1, 1000);
    const ein = R.STATIONS[1]!;
    b.player.pos = { x: ein.ped.x + 1, y: ein.ped.y, z: ein.ped.z };
    const rb = await R.startRental(b as never, 'einreise', city, 1, 1000);
    a.bankTransaction = () => {
      throw new Error('kaputt');
    };
    await R.rentalTick(Math.max(ra.endsAt, rb.endsAt) + 1); // beide abgelaufen – auf langsamen Rechnern startet rb Millisekunden später
    expect(R.rentalOf(1)).toBeUndefined();
    expect(R.rentalOf(2)).toBeUndefined();
    expect(b.bank).toBe(1000); // zweite Miete trotz Fehler der ersten abgerechnet (an der Verleihstelle = Rückgabe)
    expect(deleted).toContain(rb.entity);
  });
  it('Buchung wirft → Fahrzeug zurück in die Garage, Fehler weitergereicht (Zahlung wird erstattet)', async () => {
    const c = makeChar(1);
    bankThrows = true;
    await expect(rent(c)).rejects.toThrow('DB weg');
    expect(garageReturns).toEqual([55]);
    expect(bizVehicles.get(55)!.inGarage).toBe(1);
    expect(R.rentalOf(1)).toBeUndefined();
  });
  it('Verbindung während des Ausparkens getrennt → Fahrzeug zurück, keine Miete, keine Buchung', async () => {
    const c = makeChar(1);
    onTakeOut = () => characters.delete(1);
    await expect(rent(c)).rejects.toThrow('nicht mehr online');
    expect(garageReturns).toEqual([55]);
    expect(bizBank).toEqual([]);
    expect(R.rentalOf(1)).toBeUndefined();
  });
});
