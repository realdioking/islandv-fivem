import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Staatslotterie (economy/lottery.ts): Lotto-Stand am Würfelpark (einziger Kaufweg), Verkaufsfenster, Handy-App nur Anzeige – 13.12.2026. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();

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
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined, stop: () => undefined }));
/** Zufall steuerbar: Werte werden der Reihe nach entnommen (sonst 0) */
const rolls: number[] = [];
vi.mock('node:crypto', async (orig) => ({ ...(await orig<typeof import('node:crypto')>()), randomInt: (a: number, b?: number) => {
  const v = rolls.shift() ?? 0;
  const [min, max] = b === undefined ? [0, a] : [a, b];
  if (v < min || v >= max) throw new Error(`Testwurf ${v} außerhalb ${min}..${max}`);
  return v;
} }));

/* ---------- Mini-Datenbank ---------- */
interface Draw {
  id: number;
  draw_key: string;
  scheduled_at: string;
  status: string;
  jackpot: number;
  carried_in: number;
  tickets_sold: number;
  revenue: number;
  winner_character_id: number | null;
  winner_ticket_id: number | null;
  payout: number;
  carried_over: number;
  winner_notified: number;
}
interface Ticket {
  id: number;
  draw_id: number;
  character_id: number;
  price: number;
  channel: string;
}
const t = { draws: [] as Draw[], tickets: [] as Ticket[], bank: new Map<number, number>(), moneyLog: [] as SqlParam[][] };
let failTicketInsert = false;
let seq = { draw: 1, ticket: 1 };
const n = (v: SqlParam | undefined) => Number(v);

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const rows = (r: unknown[]) => r as T[];
    if (sql.includes('SELECT `id` FROM `lottery_draws` WHERE `draw_key` = ?')) return rows(t.draws.filter((d) => d.draw_key === params[0]).slice(0, 1));
    if (sql.includes("FROM `lottery_draws` WHERE `status` = 'open'")) return rows(t.draws.filter((d) => d.status === 'open').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at) || a.id - b.id).slice(0, 1));
    if (sql.includes("FROM `lottery_draws` WHERE `status` = 'drawn'")) return rows(t.draws.filter((d) => d.status === 'drawn').sort((a, b) => b.id - a.id).slice(0, 1));
    if (sql.includes('FROM `lottery_draws` WHERE `id` = ? FOR UPDATE')) return rows(t.draws.filter((d) => d.id === n(params[0])).map((d) => ({ ...d })));
    if (sql.includes('COUNT(*) AS `n` FROM `lottery_tickets` WHERE `draw_id` = ? AND `character_id` = ?'))
      return rows([{ n: t.tickets.filter((x) => x.draw_id === n(params[0]) && x.character_id === n(params[1])).length }]);
    if (sql.includes('COUNT(*) AS `n` FROM `lottery_tickets` WHERE `draw_id` = ?')) return rows([{ n: t.tickets.filter((x) => x.draw_id === n(params[0])).length }]);
    if (sql.includes('FROM `lottery_tickets` WHERE `draw_id` = ? ORDER BY `id` LIMIT 1 OFFSET ?'))
      return rows(t.tickets.filter((x) => x.draw_id === n(params[0])).sort((a, b) => a.id - b.id).slice(n(params[1]), n(params[1]) + 1));
    if (sql.includes('SELECT `moneyBank` FROM `characters`')) return rows(t.bank.has(n(params[0])) ? [{ moneyBank: t.bank.get(n(params[0])) }] : []);
    if (sql.includes('SELECT `firstname`, `lastname` FROM `characters`')) return rows([{ firstname: 'Otto', lastname: 'Offline' }]);
    if (sql.includes('FROM `lottery_draws` WHERE `winner_character_id` = ? AND `status` = \'drawn\' AND `winner_notified` = 0'))
      return rows(t.draws.filter((d) => d.winner_character_id === n(params[0]) && d.status === 'drawn' && d.winner_notified === 0).sort((x, y) => x.id - y.id));
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT IGNORE INTO `lottery_draws`') || sql.startsWith('INSERT INTO `lottery_draws`')) {
      if (t.draws.some((d) => d.draw_key === params[0])) {
        if (sql.startsWith('INSERT IGNORE')) return { affectedRows: 0, insertId: 0 };
        throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });
      }
      const id = seq.draw++;
      t.draws.push({ id, draw_key: String(params[0]), scheduled_at: String(params[1]), status: 'open', jackpot: n(params[2]), carried_in: n(params[3]), tickets_sold: 0, revenue: 0, winner_character_id: null, winner_ticket_id: null, payout: 0, carried_over: 0, winner_notified: 1 });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('INSERT INTO `lottery_tickets`')) {
      if (failTicketInsert) throw new Error('DB weg');
      for (let i = 0; i < params.length; i += 4) t.tickets.push({ id: seq.ticket++, draw_id: n(params[i]), character_id: n(params[i + 1]), price: n(params[i + 2]), channel: String(params[i + 3]) });
      return { affectedRows: params.length / 4, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `lottery_draws` SET `tickets_sold` = `tickets_sold` + ?')) {
      const d = t.draws.find((x) => x.id === n(params[3]))!;
      d.tickets_sold += n(params[0]);
      d.revenue += n(params[1]);
      d.jackpot += n(params[2]);
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith("UPDATE `lottery_draws` SET `status` = 'drawn'")) {
      const d = t.draws.find((x) => x.id === n(params[6]))!;
      Object.assign(d, { status: 'drawn', tickets_sold: n(params[0]), winner_character_id: params[1] as number | null, winner_ticket_id: params[2] as number | null, payout: n(params[3]), carried_over: n(params[4]), winner_notified: n(params[5]) });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `lottery_draws` SET `scheduled_at`')) {
      const d = t.draws.find((x) => x.id === n(params[2]) && x.status === 'open');
      if (!d) return { affectedRows: 0, insertId: 0 };
      d.scheduled_at = String(params[0]);
      d.draw_key = String(params[1]);
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?')) {
      const id = n(params[1]);
      if (!t.bank.has(id)) return { affectedRows: 0, insertId: 0 };
      t.bank.set(id, t.bank.get(id)! + n(params[0]));
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `lottery_draws` SET `winner_notified` = 1 WHERE `id` IN')) {
      for (const id of params) {
        const d = t.draws.find((x) => x.id === n(id));
        if (d) d.winner_notified = 1;
      }
      return { affectedRows: params.length, insertId: 0 };
    }
    if (sql.includes('INSERT INTO `log_money`')) t.moneyLog.push([...params]);
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const snap = JSON.stringify({ draws: t.draws, tickets: t.tickets, bank: [...t.bank] });
    try {
      return await fn(fakeDb);
    } catch (e) {
      const s = JSON.parse(snap) as { draws: Draw[]; tickets: Ticket[]; bank: [number, number][] };
      t.draws = s.draws;
      t.tickets = s.tickets;
      t.bank = new Map(s.bank);
      throw e;
    }
  },
};

type Ch = import('../src/server/character/character').Character;
let L: typeof import('../src/server/economy/lottery');
let PAY: typeof import('../src/server/economy/payment');
let tuning: typeof import('../src/server/core/tuning');
let SS: typeof import('../src/server/core/server-settings');
let hooks: typeof import('../src/server/core/hooks').hooks;
let chars: typeof import('../src/server/character/character');
/** Bisherige Werte (vor 13.12.2026: 500 $, 10 Lose) für die Mehrfachlos-Tests */
const legacy = async () => {
  await SS.setSetting(fakeDb, 'lottery.ticketPrice', 500, 1);
  await SS.setSetting(fakeDb, 'lottery.maxTickets', 10, 1);
};
const announceData = () =>
  emitted.filter((e) => e.target === 1 && e.name === 'announce_send').map((e) => JSON.parse(String(e.args[0])) as { sender: string; text: string; color: string; time: number });
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let a: Ch;
let b: Ch;
const HALL = [-698.7243, 271.2017, 83.10873];
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const lastPayment = (src: number) =>
  JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number; price: number; canPayCash: boolean; canPayCard: boolean };
/** zuletzt geöffnetes NativeUI-Menü (Stand oder Rathaus) */
const lastMenu = (src: number) =>
  JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'NativeUI').at(-1)!.args[1])) as { windowTitle: string; options: { function: string; description: string }[] };
let STAND: { x: number; y: number; z: number };
/** Laufende Ziehung in 30 Minuten → Verkaufsfenster offen (unabhängig von der Uhrzeit des Testlaufs) */
const openSales = () => L.reschedule(new Date(Date.now() + 30 * 60_000));
/** Kauf am Stand inkl. Bezahlung (Standard Karte) */
const buy = async (c: Ch, count: number, type: 'cash' | 'card' = 'card') => {
  expect(await L.buyAtStand(c, count)).toBe(true);
  await PAY.settlePayment(c, type, lastPayment(c.player.id as number).transactionId);
};
const openDraw = () => t.draws.find((d) => d.status === 'open')!;

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2, usable: true }]);
  tuning = await import('../src/server/core/tuning');
  SS = await import('../src/server/core/server-settings');
  ({ hooks } = await import('../src/server/core/hooks'));
  L = await import('../src/server/economy/lottery');
  PAY = await import('../src/server/economy/payment');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  STAND = L.LOTTERY_STAND;
  (await import('../src/server/world/cityhall')).registerCityhall();
  L.registerLottery();
  PAY.registerPayment();
  chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Muster';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});

beforeEach(async () => {
  emitted.length = 0;
  rolls.length = 0;
  failTicketInsert = false;
  t.draws = [];
  t.tickets = [];
  t.moneyLog = [];
  t.bank = new Map([[100, 50_000], [200, 50_000], [999, 1_000]]);
  seq = { draw: 1, ticket: 1 };
  tuning.setQuickTest(false);
  SS.resetSettingValues();
  L.resetLottery();
  PAY.clearPayments();
  for (const c of [a, b]) {
    c.moneyBank = 50_000;
    c.moneyHand = 5_000;
    c.flightMode = false;
    c.inv.removeItem(4);
  }
  coords.set(1, [STAND.x, STAND.y, STAND.z]);
  coords.set(2, [STAND.x, STAND.y, STAND.z]);
  await L.loadLottery();
});

describe('Ziehungstermin', () => {
  it('Standard (13.12.2026): täglich 20:00 Serverzeit, strikt nach dem Zeitpunkt', () => {
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 16, 10, 0)))).toBe('2026-12-16 20:00'); // Mittwoch
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 16, 19, 59)))).toBe('2026-12-16 20:00');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 16, 20, 0)))).toBe('2026-12-17 20:00');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 31, 21, 0)))).toBe('2027-01-01 20:00'); // Jahreswechsel
    expect(L.drawKey(L.nextDrawTime(new Date(2027, 2, 27, 21, 0)))).toBe('2027-03-28 20:00'); // Zeitumstellung
    expect(L.scheduleText()).toBe('täglich um 20:00 Uhr');
  });
  it('Wochentag weiterhin wählbar (Sonntag 20:00)', async () => {
    await SS.setSetting(fakeDb, 'lottery.drawWeekday', '0', 1);
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 16, 10, 0)))).toBe('2026-12-20 20:00');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 20, 20, 0)))).toBe('2026-12-27 20:00');
    expect(L.scheduleText()).toBe('sonntags um 20:00 Uhr');
  });
  it('Schnellmodus: alle 10 Minuten', () => {
    tuning.setQuickTest(true);
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 13, 10, 3, 30)))).toBe('2026-12-13 10:10');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 13, 10, 10, 0)))).toBe('2026-12-13 10:20');
  });
  it('legt beim ersten Start genau eine offene Ziehung an; zweites Laden legt keine weitere an', async () => {
    expect(t.draws).toHaveLength(1);
    expect(t.draws[0]!.draw_key).toBe(L.drawKey(L.nextDrawTime(new Date())));
    await L.loadLottery();
    expect(t.draws).toHaveLength(1);
    expect(L.lotteryState().open?.id).toBe(1);
  });
  it('Umstellung wöchentlich → täglich: offene Sonntagsziehung wird mit ihren Losen auf den nächsten Tagestermin vorgezogen', async () => {
    const d = openDraw();
    const later = new Date(Date.now() + 5 * 86_400_000);
    later.setHours(20, 0, 0, 0);
    d.scheduled_at = `${L.drawKey(later)}:00`;
    d.draw_key = L.drawKey(later);
    t.tickets.push(...[1, 2, 3].map(() => ({ id: seq.ticket++, draw_id: d.id, character_id: 100, price: 500, channel: 'phone' })));
    d.tickets_sold = 3;
    d.jackpot = 750;
    L.resetLottery();
    await L.loadLottery();
    expect(d.draw_key).toBe(L.drawKey(L.nextDrawTime(new Date())));
    expect(L.lotteryState().open).toMatchObject({ id: d.id, jackpot: 750, ticketsSold: 3 });
    expect(t.tickets.filter((x) => x.draw_id === d.id)).toHaveLength(3);
    // Altkäufer mit 3 Losen kann nicht mehr dazukaufen (Höchstzahl 1)
    await openSales();
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du hast bereits 3 Lose für diese Ziehung (höchstens 1 Los je Person).');
  });
  it('überfälliger Termin (Server war um 20:00 aus) bleibt stehen und wird nachgeholt', async () => {
    const d = openDraw();
    const past = new Date(Date.now() - 3 * 3_600_000);
    d.scheduled_at = `${L.drawKey(past)}:00`;
    d.draw_key = L.drawKey(past);
    L.resetLottery();
    await L.loadLottery();
    expect(d.draw_key).toBe(L.drawKey(past));
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ drawId: d.id, ticketsSold: 0 });
    expect(openDraw().draw_key).toBe(L.drawKey(L.nextDrawTime(new Date())));
  });
});

describe('Kauf am Lotto-Stand (Würfelpark)', () => {
  beforeEach(() => openSales());

  it('Standard: E am Stand öffnet das Menü; 1 Los für 50.000 $ per Karte; kein „5 Lose“-Eintrag; zweites Los abgelehnt', async () => {
    await call('nativeUI_lotteryBuy1', 1);
    expect(to(1, 'window_show')).toHaveLength(0); // ohne Menü am Stand verworfen
    await pressE(a.player, a);
    const menu = lastMenu(1);
    expect(menu.windowTitle).toBe('Staatslotterie');
    expect(menu.options.map((o) => o.function)).not.toContain('nativeUI_lotteryBuy5');
    expect(menu.options.find((o) => o.function === 'nativeUI_lotteryBuy1')!.description).toBe('Preis: 50.000 $ · bar oder mit Karte · höchstens 1 Los je Ziehung');
    expect(menu.options.find((o) => o.function === 'nativeUI_lotteryInfo')!.description).toContain('Ziehung täglich um 20:00 Uhr');
    await call('nativeUI_lotteryBuy1', 1);
    const pay = lastPayment(1);
    expect(pay).toMatchObject({ price: 50_000, canPayCash: false, canPayCard: true });
    await PAY.settlePayment(a, 'card', pay.transactionId);
    expect(a.moneyBank).toBe(0);
    expect(t.tickets.filter((x) => x.character_id === 100 && x.channel === 'stand' && x.price === 50_000)).toHaveLength(1);
    expect(openDraw()).toMatchObject({ tickets_sold: 1, revenue: 50_000, jackpot: 25_000 });
    expect(notes(1).some((x) => x.startsWith('Du hast 1 Los gekauft (jetzt 1/1)'))).toBe(true);
    emitted.length = 0;
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(notes(1).at(-1)).toBe('Du hast bereits 1 Los für diese Ziehung (höchstens 1 Los je Person).');
  });
  it('Barzahlung: Abbuchung vom Bargeld', async () => {
    a.moneyHand = 60_000;
    expect(await L.buyAtStand(a, 1)).toBe(true);
    const pay = lastPayment(1);
    expect(pay).toMatchObject({ canPayCash: true, canPayCard: true });
    await PAY.settlePayment(a, 'cash', pay.transactionId);
    expect(a.moneyHand).toBe(10_000);
    expect(a.moneyBank).toBe(50_000);
    expect(t.tickets.filter((x) => x.character_id === 100 && x.channel === 'stand')).toHaveLength(1);
  });
  it('zu wenig Geld (bar und Karte): nichts abgebucht, kein Los', async () => {
    a.moneyBank = 49_999;
    expect(await L.buyAtStand(a, 1)).toBe(true);
    await PAY.settlePayment(a, 'cash', lastPayment(1).transactionId);
    expect(notes(1).at(-1)).toBe('Du hast nicht genug Bargeld!');
    expect(await L.buyAtStand(a, 1)).toBe(true);
    await PAY.settlePayment(a, 'card', lastPayment(1).transactionId);
    expect(notes(1).at(-1)).toBe('Du hast nicht genug Geld auf der Bank!');
    expect(a.moneyBank).toBe(49_999);
    expect(a.moneyHand).toBe(5_000);
    expect(t.tickets).toHaveLength(0);
    expect(openDraw()).toMatchObject({ tickets_sold: 0, jackpot: 0 });
  });
  it('DB-Fehler beim Speichern: Erstattung auf demselben Weg', async () => {
    failTicketInsert = true;
    await L.buyAtStand(a, 1);
    await PAY.settlePayment(a, 'card', lastPayment(1).transactionId);
    expect(a.moneyBank).toBe(50_000);
    expect(t.tickets).toHaveLength(0);
    expect(openDraw()).toMatchObject({ tickets_sold: 0, jackpot: 0 });
    expect(notes(1).at(-1)).toBe('Der Kauf konnte nicht abgeschlossen werden – du hast dein Geld zurückbekommen.');
  });
  it('Einstellung bis 10 Lose: 5 Lose per Karte, 50 % in den Jackpot', async () => {
    await legacy();
    await pressE(a.player, a);
    expect(lastMenu(1).options.map((o) => o.function)).toContain('nativeUI_lotteryBuy5');
    await call('nativeUI_lotteryBuy5', 1);
    const pay = lastPayment(1);
    expect(pay.price).toBe(2500);
    await PAY.settlePayment(a, 'card', pay.transactionId);
    expect(a.moneyBank).toBe(47_500);
    expect(t.tickets.filter((x) => x.character_id === 100 && x.channel === 'stand')).toHaveLength(5);
    expect(openDraw()).toMatchObject({ tickets_sold: 5, revenue: 2500, jackpot: 1250 });
    expect(L.lotteryState().open?.jackpot).toBe(1250);
    expect(notes(1).some((x) => x.startsWith('Du hast 5 Lose gekauft (jetzt 5/10)'))).toBe(true);
  });
  it('Höchstzahl: Vorprüfung ohne Zahlung, Prüfung in der Transaktion mit Erstattung', async () => {
    await legacy();
    await buy(a, 5, 'cash');
    await buy(a, 5, 'cash');
    expect(a.moneyHand).toBe(0);
    emitted.length = 0;
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(notes(1).at(-1)).toBe('Du hast bereits 10 Lose für diese Ziehung (höchstens 10 Lose je Person).');
    // Wettlauf: zwei Zahlungsfenster nacheinander geöffnet, das zweite wird nach dem Limit bezahlt
    await buy(b, 5);
    await L.buyAtStand(b, 5);
    const p2 = lastPayment(2);
    t.tickets.push(...Array.from({ length: 5 }, () => ({ id: seq.ticket++, draw_id: openDraw().id, character_id: 200, price: 500, channel: 'stand' })));
    await PAY.settlePayment(b, 'card', p2.transactionId);
    expect(b.moneyBank).toBe(47_500); // zweite Zahlung erstattet
    expect(t.tickets.filter((x) => x.character_id === 200)).toHaveLength(10);
    expect(notes(2)).toContain('Du kannst für diese Ziehung höchstens 10 Lose haben (du hast 10).');
  });
  it('fällige Ziehung: kein Verkauf', async () => {
    await L.reschedule(new Date(Date.now() - 1000));
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(notes(1).at(-1)).toBe('Die Ziehung läuft gerade – bitte versuche es gleich noch einmal.');
  });
});

describe('Nur am NPC (Ortsprüfung serverseitig)', () => {
  beforeEach(() => openSales());

  it('im Rathaus: kein Lotterie-Menüpunkt mehr, kein Kauf', async () => {
    coords.set(1, [...HALL]);
    await pressE(a.player, a);
    const hall = lastMenu(1);
    expect(hall.windowTitle).toBe('Stadthalle');
    expect(hall.options.map((o) => o.function)).toEqual(['nativeUI_close', 'nativeUI_getSocialpay', 'nativeUI_getJoblist']);
    expect(handlers.get('nativeUI_lottery')).toBeUndefined();
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
  });
  it('E nur in 2,5 m; Menüpunkte nur in 6 m', async () => {
    coords.set(1, [STAND.x + 3, STAND.y, STAND.z]);
    await pressE(a.player, a);
    expect(to(1, 'window_show')).toHaveLength(0);
    coords.set(1, [STAND.x + 2, STAND.y, STAND.z]);
    await pressE(a.player, a);
    expect(lastMenu(1).windowTitle).toBe('Staatslotterie');
    coords.set(1, [STAND.x + 10, STAND.y, STAND.z]); // Menü offen, aber weggegangen
    await call('nativeUI_lotteryBuy1', 1);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
    expect(t.tickets).toHaveLength(0);
  });
  it('Zahlungsfenster offen, Stand verlassen: Bezahlung wird erstattet', async () => {
    await L.buyAtStand(a, 1);
    const pay = lastPayment(1);
    coords.set(1, [STAND.x + 20, STAND.y, STAND.z]);
    await PAY.settlePayment(a, 'card', pay.transactionId);
    expect(a.moneyBank).toBe(50_000);
    expect(t.tickets).toHaveLength(0);
    expect(notes(1)).toContain('Du bist nicht mehr am Lotto-Stand.');
  });
});

describe('Verkaufsfenster (ab der ersten Erinnerung bis zur Ziehung)', () => {
  const WINDOW = 'Lose gibt es täglich von 19:00 bis 20:00 Uhr am Lotto-Stand am Würfelpark.';
  const inMin = (m: number) => L.reschedule(new Date(Date.now() + m * 60_000));

  it('außerhalb: Hinweis statt Zahlung; Menü zeigt das Zeitfenster', async () => {
    await inMin(180);
    expect(L.salesOpen()).toBe(false);
    await pressE(a.player, a);
    expect(lastMenu(1).options.find((o) => o.function === 'nativeUI_lotteryBuy1')!.description).toBe(WINDOW);
    await call('nativeUI_lotteryBuy1', 1);
    expect(notes(1).at(-1)).toBe(WINDOW);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
    expect(t.tickets).toHaveLength(0);
  });
  it('Grenzen: 61 min vor der Ziehung zu, 59 min vorher offen; Vorlauf-Einstellung gilt auch für den Verkauf', async () => {
    await inMin(61);
    expect(L.salesOpen()).toBe(false);
    await inMin(59);
    expect(L.salesOpen()).toBe(true);
    await SS.setSetting(fakeDb, 'lottery.reminderLeadMinutes', 30, 1);
    expect(L.salesOpen()).toBe(false);
    expect(L.salesWindowText()).toBe('Lose gibt es täglich von 19:30 bis 20:00 Uhr am Lotto-Stand am Würfelpark.');
    // Erinnerungen aus: Verkaufsfenster bleibt
    await SS.setSetting(fakeDb, 'lottery.reminderEnabled', false, 1);
    await inMin(20);
    expect(L.salesOpen()).toBe(true);
  });
  it('Texte für Wochentag und Schnellmodus', async () => {
    expect(L.salesWindowText()).toBe(WINDOW);
    await SS.setSetting(fakeDb, 'lottery.drawWeekday', '0', 1);
    expect(L.salesWindowText()).toBe('Lose gibt es sonntags von 19:00 bis 20:00 Uhr am Lotto-Stand am Würfelpark.');
    tuning.setQuickTest(true);
    expect(L.salesWindowText()).toBe('Lose gibt es in den letzten 6 Minuten vor jeder Ziehung am Lotto-Stand am Würfelpark (Testmodus).');
  });
  it('vor der Ziehung geöffnetes Zahlungsfenster, nach der Ziehung bezahlt: Erstattung, kein Los in der Folgeziehung', async () => {
    await openSales();
    await L.buyAtStand(a, 1);
    const pay = lastPayment(1);
    await L.reschedule(new Date(Date.now() - 1000));
    await L.runDueDraw();
    await inMin(180); // Folgeziehung sicher außerhalb ihres Verkaufsfensters (unabhängig von der Uhrzeit des Testlaufs)
    await PAY.settlePayment(a, 'card', pay.transactionId);
    expect(a.moneyBank).toBe(50_000);
    expect(t.tickets).toHaveLength(0);
    expect(notes(1)).toContain(WINDOW);
  });
});

describe('Entfernte Kaufwege (Handy-App, Rathaus)', () => {
  it('kein Handy-Kauf mehr; App zeigt nur Daten mit Verkaufshinweis', async () => {
    await openSales();
    expect(handlers.get('lottery_buy')).toBeUndefined();
    expect((L as unknown as Record<string, unknown>).buyByPhone).toBeUndefined();
    expect((L as unknown as Record<string, unknown>).buyAtCityhall).toBeUndefined();
    a.inv.addItem(4, 1);
    await call('lottery_requestData', 1);
    const data = JSON.parse(String(to(1, 'smartphone_setLotteryData').at(-1)!.args[0])) as Record<string, unknown>;
    expect(data).toMatchObject({
      own: 0,
      price: 50_000,
      maxTickets: 1,
      schedule: 'täglich um 20:00 Uhr',
      salesOpen: true,
      sales: 'Lose gibt es täglich von 19:00 bis 20:00 Uhr am Lotto-Stand am Würfelpark. Bezahlt wird bar oder mit Karte.',
    });
  });
  it('Altbestand: vor der Umstellung gekaufte Lose (Rathaus/Handy) zählen weiter für Höchstzahl und Ziehung', async () => {
    const d = openDraw();
    t.tickets.push({ id: seq.ticket++, draw_id: d.id, character_id: 100, price: 50_000, channel: 'phone' });
    t.tickets.push({ id: seq.ticket++, draw_id: d.id, character_id: 200, price: 50_000, channel: 'cityhall' });
    await openSales();
    expect(await L.buyAtStand(a, 1)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du hast bereits 1 Los für diese Ziehung (höchstens 1 Los je Person).');
    await L.reschedule(new Date(Date.now() - 1000));
    rolls.push(25); // kein Gewinner, aber beide Altlose gezählt
    expect(await L.runDueDraw()).toMatchObject({ ticketsSold: 2 });
  });
});

describe('Erinnerungen ab 19:00 alle 15 Minuten (gelb)', () => {
  const at = (h: number, m: number, s = 0) => new Date(2026, 11, 13, h, m, s);
  beforeEach(async () => {
    await L.reschedule(at(20, 0));
    openDraw().jackpot = 25_000;
    L.resetLottery();
    await L.loadLottery(); // Jackpot aus der DB; Termin liegt in der Vergangenheit → bleibt (Nachholen)
    emitted.length = 0;
  });

  it('19:00, 19:15, 19:30, 19:45 je genau eine gelbe Ankündigung an alle; davor/danach nichts', () => {
    expect(L.runDueReminder(at(18, 59, 59))).toBeNull();
    const first = L.runDueReminder(at(19, 0, 10));
    expect(first).toBe(
      'In 60 Minuten (20:00 Uhr) wird die Staatslotterie ausgelost! Jackpot: 25.000 $. Lose für 50.000 $ (höchstens 1 Los je Person) gibt es bis 20:00 Uhr nur am Lotto-Stand am Würfelpark – bar oder mit Karte.',
    );
    expect(L.runDueReminder(at(19, 0, 40))).toBeNull(); // derselbe Takt nur einmal
    expect(L.runDueReminder(at(19, 15, 0))).toContain('In 45 Minuten');
    expect(L.runDueReminder(at(19, 30, 20))).toContain('In 30 Minuten');
    expect(L.runDueReminder(at(19, 45, 5))).toContain('In 15 Minuten');
    expect(L.runDueReminder(at(19, 59, 50))).toBeNull();
    const sent = announceData();
    expect(sent).toHaveLength(4);
    expect(sent.every((x) => x.sender === 'Staatslotterie' && x.color === '#ccaa2f' && x.time === 20_000)).toBe(true);
    expect(emitted.filter((e) => e.target === 2 && e.name === 'announce_send')).toHaveLength(4); // alle Spieler
  });
  it('verpasster Takt (Neustart um 19:20) wird nicht nachgeholt; ausschaltbar; Takt/Vorlauf einstellbar', async () => {
    expect(L.runDueReminder(at(19, 20))).toBeNull();
    expect(L.runDueReminder(at(19, 30))).toContain('In 30 Minuten');
    await SS.setSetting(fakeDb, 'lottery.reminderEnabled', false, 1);
    expect(L.runDueReminder(at(19, 45))).toBeNull();
    await SS.setSetting(fakeDb, 'lottery.reminderEnabled', true, 1);
    await SS.setSetting(fakeDb, 'lottery.reminderLeadMinutes', 30, 1);
    await SS.setSetting(fakeDb, 'lottery.reminderIntervalMinutes', 10, 1);
    expect(L.runDueReminder(at(19, 50))).toContain('In 10 Minuten');
  });
  it('Schnellmodus: ab 6 Minuten vorher alle 2 Minuten', () => {
    tuning.setQuickTest(true);
    expect(L.runDueReminder(at(19, 53))).toBeNull();
    expect(L.runDueReminder(at(19, 54))).toContain('In 6 Minuten');
    expect(L.runDueReminder(at(19, 58))).toContain('In 2 Minuten');
  });
});

describe('Ziehung', () => {
  const makeDue = () => L.reschedule(new Date(Date.now() - 60_000));

  it('nicht fällig → nichts; kein Gewinner → gelbe Ankündigung, Jackpot übertragen, Folgeziehung angelegt', async () => {
    await legacy();
    await openSales();
    await buy(a, 4); // Jackpot 1.000
    expect(await L.runDueDraw()).toBeNull();
    await makeDue();
    rolls.push(25); // ≥ 25 % → kein Gewinner
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: null, payout: 0, carried: 1000, ticketsSold: 4 });
    expect(t.draws[0]).toMatchObject({ status: 'drawn', carried_over: 1000, winner_notified: 1 });
    expect(openDraw()).toMatchObject({ jackpot: 1000, carried_in: 1000, tickets_sold: 0 });
    expect(L.lotteryState().open?.jackpot).toBe(1000);
    const ann = announceData().at(-1)!;
    expect(ann.color).toBe('#ccaa2f');
    expect(ann.text).toMatch(/^Die Staatslotterie wurde ausgelost – kein Gewinner! Der Jackpot von 1\.000 \$ geht in die nächste Ziehung/);
    // erneuter Aufruf ändert nichts mehr (nächster Termin liegt in der Zukunft)
    expect(await L.runDueDraw()).toBeNull();
    expect(t.draws).toHaveLength(2);
  });
  it('keine Lose verkauft: trotzdem Ankündigung der Auslosung', async () => {
    await makeDue();
    await L.runDueDraw();
    expect(announceData().at(-1)!.text).toMatch(/^Die Staatslotterie wurde ausgelost – es wurden keine Lose verkauft\. Nächste Ziehung: /);
  });
  it('Gewinner online: Gutschrift, persönliche Meldung + Handy-Nachricht; öffentlich OHNE Namen', async () => {
    await legacy();
    await openSales();
    await buy(a, 2);
    await buy(b, 2);
    b.inv.addItem(4, 1); // Handy für die Gewinn-Nachricht
    await makeDue();
    rolls.push(0, 3); // gewinnt; 4. Los (Ben)
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: 200, payout: 1000, carried: 0 });
    expect(t.bank.get(200)).toBe(51_000);
    expect(b.moneyBank).toBe(49_000 + 1000);
    expect(t.draws[0]).toMatchObject({ status: 'drawn', winner_character_id: 200, winner_ticket_id: 4, payout: 1000, winner_notified: 1 });
    expect(openDraw().jackpot).toBe(0);
    expect(notes(2).some((x) => x.startsWith('Glückwunsch! Du hast den Jackpot von 1.000 $ gewonnen'))).toBe(true);
    const sms = to(2, 'smartphone_insertNewText').at(-1)!;
    expect(sms.args[0]).toBe('Staatslotterie');
    expect(String(sms.args[1])).toContain('hat den Jackpot von 1.000 $ gewonnen');
    expect(to(1, 'smartphone_insertNewText')).toHaveLength(0);
    const ann = announceData().at(-1)!;
    expect(ann.color).toBe('#ccaa2f');
    expect(ann.text).toMatch(/^Die Staatslotterie wurde ausgelost! Ein Los hat den Jackpot von 1\.000 \$ geknackt/);
    expect(announceData().some((x) => x.text.includes('Ben') || x.text.includes('Muster'))).toBe(false);
    expect(L.lotteryState().lastResult).toMatch(/: Jackpot von 1\.000 \$ gewonnen\.$/);
  });
  it('Gewinner offline: Gutschrift nur in der DB; Meldung beim nächsten Einloggen genau einmal; nach Neustart keine zweite Ziehung', async () => {
    const d = openDraw();
    t.tickets.push({ id: seq.ticket++, draw_id: d.id, character_id: 200, price: 50_000, channel: 'cityhall' });
    d.tickets_sold = 1;
    d.jackpot = 7000;
    await L.loadLottery();
    await makeDue();
    chars.characters.delete(b.player.accountId!); // Ben ist offline
    try {
      rolls.push(10, 0);
      const out = await L.runDueDraw();
      expect(out).toMatchObject({ winnerCharacterId: 200, payout: 7000 });
      expect(t.bank.get(200)).toBe(57_000);
      expect(t.moneyLog.some((p) => p[0] === 200 && p[1] === 57_000 && p[2] === 7000)).toBe(true);
      expect(t.draws[0]!.winner_notified).toBe(0);
      expect(notes(2)).toHaveLength(0);
      expect(announceData().some((x) => x.text.includes('Ben'))).toBe(false);
    } finally {
      chars.characters.set(b.player.accountId!, b);
    }
    // Einloggen: Meldung + Handy-Nachricht, danach vermerkt
    b.inv.addItem(4, 1);
    await hooks.characterLoaded.run(b.player);
    expect(notes(2).filter((x) => x.startsWith('Glückwunsch! Du hast den Jackpot von 7.000 $ gewonnen'))).toHaveLength(1);
    expect(to(2, 'smartphone_insertNewText')).toHaveLength(1);
    expect(t.draws[0]!.winner_notified).toBe(1);
    await hooks.characterLoaded.run(b.player);
    expect(notes(2).filter((x) => x.startsWith('Glückwunsch!'))).toHaveLength(1);
    // „Neustart“: Zustand neu laden – die gezogene Ziehung bleibt gezogen, die neue ist offen und nicht fällig
    L.resetLottery();
    await L.loadLottery();
    expect(L.lotteryState().open?.id).toBe(2);
    expect(L.lotteryState().lastResult).toContain('Jackpot von 7.000 $ gewonnen');
    expect(L.lotteryState().lastResult).not.toContain('Ben');
    expect(await L.runDueDraw()).toBeNull();
    expect(t.bank.get(200)).toBe(57_000);
  });
  it('bereits gezogen (z. B. zweite Instanz): keine Doppelziehung, Zustand neu geladen', async () => {
    await makeDue();
    const d = openDraw();
    d.status = 'drawn';
    t.draws.push({ ...d, id: 9, draw_key: '2099-01-01 20:00', scheduled_at: '2099-01-01 20:00:00', status: 'open' });
    expect(await L.runDueDraw()).toBeNull();
    expect(L.lotteryState().open?.id).toBe(9);
  });
  it('Gesamtprüfung 13.12.2026: belegter Folgetermin (draw_key) → nächster freier Termin statt Endlos-Rollback', async () => {
    await makeDue();
    const d = openDraw();
    const due = L.lotteryState().open!.scheduledAt;
    const blocked = L.nextDrawTime(new Date(Math.max(Date.now(), due.getTime())));
    t.draws.push({ ...d, id: 50, draw_key: L.drawKey(blocked), scheduled_at: `${L.drawKey(blocked)}:00`, status: 'drawn' });
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ drawId: d.id });
    expect(d.status).toBe('drawn');
    expect(openDraw().draw_key).toBe(L.drawKey(L.nextDrawTime(blocked)));
    expect(L.lotteryState().open?.scheduledAt.getTime()).toBe(L.nextDrawTime(blocked).getTime());
  });
  it('Gesamtprüfung 13.12.2026: Verschieben auf einen belegten Termin nimmt den nächsten freien', async () => {
    const target = L.nextDrawTime(new Date(Date.now() + 3 * 86_400_000));
    const d = openDraw();
    t.draws.push({ ...d, id: 51, draw_key: L.drawKey(target), scheduled_at: `${L.drawKey(target)}:00`, status: 'drawn' });
    expect(await L.reschedule(target)).toBe(true);
    expect(d.draw_key).toBe(L.drawKey(L.nextDrawTime(target)));
  });
  it('Gewinnerlos eines gelöschten Charakters: Jackpot wird übertragen', async () => {
    const d = openDraw();
    t.tickets.push({ id: seq.ticket++, draw_id: d.id, character_id: 4242, price: 500, channel: 'cityhall' });
    d.jackpot = 300;
    await L.loadLottery();
    await makeDue();
    rolls.push(0, 0);
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: null, payout: 0, carried: 300 });
  });
});

describe('/lotto', () => {
  it('zeigt Jackpot, Termin, Rhythmus und eigene Lose', async () => {
    const reg = await import('../src/server/chat/registry');
    await reg.commandHandler('/lotto')!({ p: a.player, c: a, message: '/lotto', words: ['/lotto'], check: ['/lotto'] });
    expect(notes(1).at(-1)).toMatch(/^Jackpot: 0 \$ · Nächste Ziehung: \d{2}\.\d{2}\.\d{4} 20:00 \(täglich um 20:00 Uhr\) · Deine Lose: 0\/1 · Lospreis: 50\.000 \$ · Lose gibt es täglich von 19:00 bis 20:00 Uhr am Lotto-Stand am Würfelpark\.$/);
  });
});
