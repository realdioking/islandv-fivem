import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** WRL-06 Taxameter (13.12.2026): Start, serverseitige Streckenmessung, Sprungschutz, Höchstpreis, Abrechnung/Abbruch. */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const inVeh = new Map<number, number>();
const seats = new Map<number, Map<number, number>>();
const deleted: number[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => seats.get(veh)?.get(seat) ?? 0,
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let TM: typeof import('../src/server/world/taxi-meter');
let T: typeof import('../src/server/world/taxi');
let PS: typeof import('../src/server/phone/service');
let PAY: typeof import('../src/server/economy/payment');
let SS: typeof import('../src/server/core/server-settings');
let PL: typeof import('../src/server/core/player');
let chars: typeof import('../src/server/character/character');
let driver: Ch;
let guest: Ch;
let guest2: Ch;
const VEH = 500;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const moveVeh = (x: number, y = 0) => coords.set(VEH, [x, y, 0]);
const sit = (c: Ch, seat: number) => {
  inVeh.set(c.player.ped, VEH);
  const m = seats.get(VEH) ?? new Map<number, number>();
  m.set(seat, c.player.ped);
  seats.set(VEH, m);
};
const leave = (c: Ch) => {
  inVeh.delete(c.player.ped);
  const m = seats.get(VEH)!;
  for (const [s, ped] of m) if (ped === c.player.ped) m.delete(s);
};
const paymentId = (src: number) => {
  const ev = to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1);
  return ev ? (JSON.parse(String(ev.args[1])) as { transactionId: number; price: number }) : undefined;
};

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  TM = await import('../src/server/world/taxi-meter');
  T = await import('../src/server/world/taxi');
  PS = await import('../src/server/phone/service');
  PAY = await import('../src/server/economy/payment');
  SS = await import('../src/server/core/server-settings');
  PL = await import('../src/server/core/player');
  chars = await import('../src/server/character/character');
});

function mk(src: number): Ch {
  const p = PL.players.get(src);
  p.accountId = src * 10;
  const c = new chars.Character(p, p.accountId, src * 100);
  c.loaded = true;
  c.online = true;
  c.firstname = 'Test';
  c.lastname = String(src);
  chars.characters.set(p.accountId, c);
  return c;
}

beforeEach(() => {
  emitted.length = 0;
  inVeh.clear();
  seats.clear();
  deleted.length = 0;
  chars.characters.clear();
  for (const p of PL.players.all()) PL.players.remove(p.id);
  TM.clearTaxiMeters();
  PAY.clearPayments();
  PS.taxiDrivers.clear();
  SS.resetSettingValues();
  driver = mk(1);
  guest = mk(2);
  guest2 = mk(3);
  driver.jobId = T.TAXI_JOB;
  driver.inJob = true;
  PS.taxiDrivers.set(driver.characterId, { costDriveTo: 50, costPerKM: 100 });
  guest.moneyHand = 5000;
  guest.moneyBank = 5000;
  moveVeh(0);
  sit(driver, -1);
  sit(guest, 0);
});

describe('Taxameter – Start', () => {
  it('nur im Taxidienst, am Steuer, mit Fahrgast; mehrere Fahrgäste → Sitz angeben', () => {
    PS.taxiDrivers.clear();
    expect(TM.startTaxiMeter(driver.player, driver)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du bist nicht im Taxidienst!');
    PS.taxiDrivers.set(driver.characterId, { costDriveTo: 50, costPerKM: 100 });
    leave(driver);
    sit(driver, 1);
    expect(TM.startTaxiMeter(driver.player, driver)).toBe(false);
    leave(driver);
    sit(driver, -1);
    sit(guest2, 1);
    expect(TM.startTaxiMeter(driver.player, driver)).toBe(false);
    expect(notes(1).at(-1)).toContain('Mehrere Fahrgäste');
    expect(TM.startTaxiMeter(driver.player, driver, 3)).toBe(false); // Sitz 3 leer
    expect(TM.startTaxiMeter(driver.player, driver, 2)).toBe(true);
    expect(TM.taxiMeterOf(driver.characterId)?.passengerCharacterId).toBe(guest2.characterId);
    expect(TM.startTaxiMeter(driver.player, driver, 1)).toBe(false); // läuft bereits
  });
  it('ohne Fahrgast kein Start; Anzeige an Fahrer und Fahrgast', () => {
    leave(guest);
    expect(TM.startTaxiMeter(driver.player, driver)).toBe(false);
    sit(guest, 0);
    expect(TM.startTaxiMeter(driver.player, driver)).toBe(true);
    expect(JSON.parse(String(to(1, 'taxi_meter_update')[0]!.args[0]))).toEqual({ km: 0, price: 0, perKm: 100, maxFare: 2500 });
    expect(to(2, 'taxi_meter_update')).toHaveLength(1);
  });
});

describe('Taxameter – Messung und Abrechnung', () => {
  it('Strecke aus Serverabtastung, HUD nur bei Änderung, Abrechnung per Zahlungsfenster an den Fahrer (Bar)', async () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(100);
    TM.sampleTaxiMeters(t0 + 5_000);
    moveVeh(200);
    TM.sampleTaxiMeters(t0 + 10_000);
    TM.sampleTaxiMeters(t0 + 15_000); // keine Bewegung → keine neue Anzeige
    expect(to(2, 'taxi_meter_update')).toHaveLength(3);
    expect(JSON.parse(String(to(2, 'taxi_meter_update').at(-1)!.args[0]))).toMatchObject({ km: 0.2, price: 20 });
    expect(TM.finishTaxiMeter(driver.characterId, t0 + 16_000)).toBe(20);
    expect(to(2, 'taxi_meter_hide')).toHaveLength(1);
    const pay = paymentId(2)!;
    expect(pay.price).toBe(20);
    const hand = driver.moneyHand;
    await PAY.settlePayment(guest, 'cash', pay.transactionId);
    expect(guest.moneyHand).toBe(4980);
    expect(driver.moneyHand).toBe(hand + 20);
    expect(notes(1).at(-1)).toBe('Der Fahrgast hat $20 bezahlt.');
  });
  it('Karte geht aufs Konto des Fahrers; Höchstpreis begrenzt', async () => {
    await SS.setSetting(fakeDb, 'taxi.maxFare', 150, 1);
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    for (let i = 1; i <= 6; i++) {
      moveVeh(i * 100);
      TM.sampleTaxiMeters(t0 + i * 5_000);
    }
    expect(TM.finishTaxiMeter(driver.characterId, t0 + 31_000)).toBe(60);
    // Neue Fahrt mit langer Strecke → Deckel 150
    TM.startTaxiMeter(driver.player, driver);
    for (let i = 1; i <= 20; i++) {
      moveVeh(600 + i * 200);
      TM.sampleTaxiMeters(t0 + 40_000 + i * 5_000);
    }
    expect(TM.finishTaxiMeter(driver.characterId, t0 + 200_000)).toBe(150);
    const bank = driver.moneyBank;
    await PAY.settlePayment(guest, 'card', paymentId(2)!.transactionId);
    expect(driver.moneyBank).toBe(bank + 150);
    expect(guest.moneyBank).toBe(4850);
  });
  it('Aussteigen des Fahrgasts beendet die Fahrt und öffnet das Zahlungsfenster', () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(150);
    TM.sampleTaxiMeters(t0 + 5_000);
    leave(guest);
    TM.sampleTaxiMeters(t0 + 10_000);
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    expect(paymentId(2)?.price).toBe(15);
  });
  it('0 $ → kein Zahlungsfenster', () => {
    TM.startTaxiMeter(driver.player, driver);
    expect(TM.finishTaxiMeter(driver.characterId)).toBe(0);
    expect(paymentId(2)).toBeUndefined();
  });
});

describe('Taxameter – ohne Buchung', () => {
  it('Ablehnung im Zahlungsfenster: nichts gebucht, Fahrer informiert', async () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(500);
    TM.sampleTaxiMeters(t0 + 10_000);
    TM.finishTaxiMeter(driver.characterId, t0 + 11_000);
    const before = [guest.moneyHand, guest.moneyBank, driver.moneyHand, driver.moneyBank];
    await PAY.settlePayment(guest, 'cancel', paymentId(2)!.transactionId);
    expect([guest.moneyHand, guest.moneyBank, driver.moneyHand, driver.moneyBank]).toEqual(before);
    expect(notes(1).at(-1)).toBe('Der Fahrgast hat die Taxifahrt nicht bezahlt.');
  });
  it('Fahrer offline beim Bezahlen: Zahlung wird erstattet', async () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(500);
    TM.sampleTaxiMeters(t0 + 10_000);
    TM.finishTaxiMeter(driver.characterId, t0 + 11_000);
    PL.players.remove(1);
    await PAY.settlePayment(guest, 'cash', paymentId(2)!.transactionId);
    expect(guest.moneyHand).toBe(5000);
  });
  it('Teleport/Sprung: Fahrt ungültig, kein Zahlungsfenster', () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(100);
    TM.sampleTaxiMeters(t0 + 5_000);
    moveVeh(5_000); // 4,9 km in 5 s
    TM.sampleTaxiMeters(t0 + 10_000);
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    expect(paymentId(2)).toBeUndefined();
    expect(to(2, 'taxi_meter_hide')).toHaveLength(1);
  });
  it('Sprung in der letzten Teilstrecke beim Beenden wird ebenfalls erkannt', () => {
    const t0 = Date.now();
    TM.startTaxiMeter(driver.player, driver);
    moveVeh(9_000);
    expect(TM.finishTaxiMeter(driver.characterId, t0 + 2_000)).toBe(0);
    expect(paymentId(2)).toBeUndefined();
  });
  it('Disconnect von Fahrgast oder Fahrer, Dienstende, Abbruch durch den Fahrer: Fahrt endet ohne Buchung', () => {
    TM.startTaxiMeter(driver.player, driver);
    TM.taxiMeterPlayerLeaving(guest.player);
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    TM.startTaxiMeter(driver.player, driver);
    PL.players.remove(1);
    TM.sampleTaxiMeters();
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    PL.players.get(1);
    TM.startTaxiMeter(driver.player, driver);
    T.clearTaxiDuty(driver);
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    PS.taxiDrivers.set(driver.characterId, { costDriveTo: 50, costPerKM: 100 });
    TM.startTaxiMeter(driver.player, driver);
    TM.cancelTaxiMeter(driver.characterId, 'Test');
    expect(TM.taxiMeterOf(driver.characterId)).toBeUndefined();
    expect(paymentId(2)).toBeUndefined();
  });
  it('fareFor rundet kaufmännisch und deckelt', () => {
    expect(TM.fareFor(1_005, 10)).toBe(10);
    expect(TM.fareFor(1_050, 10)).toBe(11);
    expect(TM.fareFor(1_000_000, 100)).toBe(2500);
  });
});
