import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Staatslotterie (economy/lottery.ts, Rathaus-Menü world/cityhall.ts, Handy-App) – 13.12.2026. */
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
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT IGNORE INTO `lottery_draws`') || sql.startsWith('INSERT INTO `lottery_draws`')) {
      if (t.draws.some((d) => d.draw_key === params[0])) {
        if (sql.startsWith('INSERT IGNORE')) return { affectedRows: 0, insertId: 0 };
        throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });
      }
      const id = seq.draw++;
      t.draws.push({ id, draw_key: String(params[0]), scheduled_at: String(params[1]), status: 'open', jackpot: n(params[2]), carried_in: n(params[3]), tickets_sold: 0, revenue: 0, winner_character_id: null, winner_ticket_id: null, payout: 0, carried_over: 0 });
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
      const d = t.draws.find((x) => x.id === n(params[5]))!;
      Object.assign(d, { status: 'drawn', tickets_sold: n(params[0]), winner_character_id: params[1] as number | null, winner_ticket_id: params[2] as number | null, payout: n(params[3]), carried_over: n(params[4]) });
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
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let a: Ch;
let b: Ch;
const HALL = [-698.7243, 271.2017, 83.10873];
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const announces = () => emitted.filter((e) => e.target === 1 && e.name === 'announce_send').map((e) => String(e.args.join(' ')));
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const lastPayment = (src: number) => JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number; price: number };
const openDraw = () => t.draws.find((d) => d.status === 'open')!;

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2, usable: true }]);
  tuning = await import('../src/server/core/tuning');
  L = await import('../src/server/economy/lottery');
  PAY = await import('../src/server/economy/payment');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  (await import('../src/server/world/cityhall')).registerCityhall();
  L.registerLottery();
  PAY.registerPayment();
  const chars = await import('../src/server/character/character');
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
  L.resetLottery();
  PAY.clearPayments();
  for (const c of [a, b]) {
    c.moneyBank = 50_000;
    c.moneyHand = 5_000;
    c.flightMode = false;
    c.inv.removeItem(4);
  }
  coords.set(1, [...HALL]);
  coords.set(2, [...HALL]);
  await L.loadLottery();
});

describe('Ziehungstermin', () => {
  it('Standard Sonntag 20:00 Serverzeit, strikt nach dem Zeitpunkt', () => {
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 16, 10, 0)))).toBe('2026-12-20 20:00'); // Mittwoch
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 20, 19, 59)))).toBe('2026-12-20 20:00');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 20, 20, 0)))).toBe('2026-12-27 20:00');
  });
  it('Schnellmodus: alle 10 Minuten', () => {
    tuning.setQuickTest(true);
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 13, 10, 3, 30)))).toBe('2026-12-13 10:10');
    expect(L.drawKey(L.nextDrawTime(new Date(2026, 11, 13, 10, 10, 0)))).toBe('2026-12-13 10:20');
  });
  it('legt beim ersten Start genau eine offene Ziehung an; zweites Laden legt keine weitere an', async () => {
    expect(t.draws).toHaveLength(1);
    await L.loadLottery();
    expect(t.draws).toHaveLength(1);
    expect(L.lotteryState().open?.id).toBe(1);
  });
});

describe('Kauf im Rathaus', () => {
  it('Menüpunkt nur nach dem Rathausmenü; 5 Lose per Karte: Geld ab, Lose gespeichert, 50 % in den Jackpot', async () => {
    await call('nativeUI_lottery', 1);
    expect(to(1, 'nativeUI_sendData')).toHaveLength(0); // ohne Rathausmenü verworfen
    await pressE(a.player, a);
    const menu = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { function: string }[] };
    expect(menu.options.map((o) => o.function)).toContain('nativeUI_lottery');
    await call('nativeUI_lottery', 1);
    const sub = JSON.parse(String(to(1, 'nativeUI_sendData').at(-1)!.args[0])) as { windowTitle: string; options: { function: string }[] };
    expect(sub.windowTitle).toBe('Staatslotterie');
    await call('nativeUI_lotteryBuy5', 1);
    const pay = lastPayment(1);
    expect(pay.price).toBe(2500);
    await PAY.settlePayment(a, 'card', pay.transactionId);
    expect(a.moneyBank).toBe(47_500);
    expect(t.tickets.filter((x) => x.character_id === 100 && x.channel === 'cityhall')).toHaveLength(5);
    expect(openDraw()).toMatchObject({ tickets_sold: 5, revenue: 2500, jackpot: 1250 });
    expect(L.lotteryState().open?.jackpot).toBe(1250);
    expect(notes(1).some((x) => x.startsWith('Du hast 5 Lose gekauft (jetzt 5/10)'))).toBe(true);
  });
  it('höchstens 10 Lose je Ziehung: Vorprüfung ohne Zahlung, Prüfung in der Transaktion mit Erstattung', async () => {
    await L.buyAtCityhall(a, 5);
    await PAY.settlePayment(a, 'cash', lastPayment(1).transactionId);
    await L.buyAtCityhall(a, 5);
    const second = lastPayment(1);
    await PAY.settlePayment(a, 'cash', second.transactionId);
    expect(a.moneyHand).toBe(0);
    emitted.length = 0;
    await L.buyAtCityhall(a, 1);
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(notes(1).at(-1)).toBe('Du hast bereits 10 von 10 Losen für diese Ziehung.');
    // Wettlauf: zwei Zahlungsfenster nacheinander geöffnet, das zweite wird nach dem Limit bezahlt
    await L.buyAtCityhall(b, 5);
    const p1 = lastPayment(2);
    await PAY.settlePayment(b, 'card', p1.transactionId);
    await L.buyAtCityhall(b, 5);
    const p2 = lastPayment(2);
    t.tickets.push(...Array.from({ length: 5 }, () => ({ id: seq.ticket++, draw_id: openDraw().id, character_id: 200, price: 500, channel: 'phone' })));
    await PAY.settlePayment(b, 'card', p2.transactionId);
    expect(b.moneyBank).toBe(47_500); // zweite Zahlung erstattet
    expect(t.tickets.filter((x) => x.character_id === 200)).toHaveLength(10);
    expect(notes(2)).toContain('Du kannst für diese Ziehung höchstens 10 Lose haben (du hast 10).');
  });
  it('fällige Ziehung: kein Verkauf', async () => {
    openDraw();
    await L.reschedule(new Date(Date.now() - 1000));
    await L.buyAtCityhall(a, 1);
    expect(notes(1).at(-1)).toBe('Die Ziehung läuft gerade – bitte versuche es gleich noch einmal.');
  });
});

describe('Handy-App', () => {
  it('nur mit Handy ohne Flugmodus; Kauf vom Bankkonto, App-Daten zurück', async () => {
    await call('lottery_buy', 1, 2);
    expect(t.tickets).toHaveLength(0);
    a.inv.addItem(4, 1);
    a.flightMode = true;
    await call('lottery_buy', 1, 2);
    expect(t.tickets).toHaveLength(0);
    a.flightMode = false;
    await call('lottery_buy', 1, 2);
    expect(a.moneyBank).toBe(49_000);
    expect(t.tickets.filter((x) => x.channel === 'phone')).toHaveLength(2);
    const data = JSON.parse(String(to(1, 'smartphone_setLotteryData').at(-1)!.args[0])) as { own: number; jackpot: number; price: number; maxTickets: number };
    expect(data).toMatchObject({ own: 2, jackpot: 500, price: 500, maxTickets: 10 });
    await call('lottery_buy', 1, 0); // ungültige Anzahl
    expect(t.tickets).toHaveLength(2);
  });
  it('zu wenig Geld: nichts gebucht; DB-Fehler beim Speichern: Rückbuchung', async () => {
    a.inv.addItem(4, 1);
    a.moneyBank = 400;
    expect(await L.buyByPhone(a, 1)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du hast nicht genug Geld auf der Bank!');
    a.moneyBank = 10_000;
    failTicketInsert = true;
    expect(await L.buyByPhone(a, 3)).toBe(false);
    expect(a.moneyBank).toBe(10_000);
    expect(t.tickets).toHaveLength(0);
    expect(openDraw()).toMatchObject({ tickets_sold: 0, jackpot: 0 });
    expect(notes(1).at(-1)).toBe('Der Kauf konnte nicht abgeschlossen werden – das Geld wurde zurückgebucht.');
  });
});

describe('Ziehung', () => {
  const makeDue = () => L.reschedule(new Date(Date.now() - 60_000));

  it('nicht fällig → nichts; kein Gewinner → Jackpot übertragen, Folgeziehung angelegt', async () => {
    a.inv.addItem(4, 1);
    await L.buyByPhone(a, 4); // Jackpot 1.000
    expect(await L.runDueDraw()).toBeNull();
    await makeDue();
    rolls.push(25); // ≥ 25 % → kein Gewinner
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: null, payout: 0, carried: 1000, ticketsSold: 4 });
    expect(t.draws[0]).toMatchObject({ status: 'drawn', carried_over: 1000 });
    expect(openDraw()).toMatchObject({ jackpot: 1000, carried_in: 1000, tickets_sold: 0 });
    expect(L.lotteryState().open?.jackpot).toBe(1000);
    expect(announces().some((x) => x.includes('Kein Gewinner') && x.includes('1.000 $'))).toBe(true);
    // erneuter Aufruf ändert nichts mehr (nächster Termin liegt in der Zukunft)
    expect(await L.runDueDraw()).toBeNull();
    expect(t.draws).toHaveLength(2);
  });
  it('Gewinner online: DB-Gutschrift in der Transaktion und geladenes Konto erhöht', async () => {
    a.inv.addItem(4, 1);
    b.inv.addItem(4, 1);
    await L.buyByPhone(a, 2);
    await L.buyByPhone(b, 2);
    await makeDue();
    rolls.push(0, 3); // gewinnt; 4. Los (Ben)
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: 200, payout: 1000, carried: 0 });
    expect(t.bank.get(200)).toBe(51_000);
    expect(b.moneyBank).toBe(49_000 + 1000);
    expect(t.draws[0]).toMatchObject({ status: 'drawn', winner_character_id: 200, winner_ticket_id: 4, payout: 1000 });
    expect(openDraw().jackpot).toBe(0);
    expect(notes(2).some((x) => x.startsWith('Glückwunsch! Du hast den Jackpot von 1.000 $ gewonnen'))).toBe(true);
    expect(announces().some((x) => x.includes('Ben Muster gewinnt den Jackpot von 1.000 $'))).toBe(true);
  });
  it('Gewinner offline: Gutschrift nur in der DB, log_money; nach Neustart keine zweite Ziehung', async () => {
    const d = openDraw();
    t.tickets.push({ id: seq.ticket++, draw_id: d.id, character_id: 999, price: 500, channel: 'cityhall' });
    d.tickets_sold = 1;
    d.jackpot = 7000;
    await L.loadLottery();
    await makeDue();
    rolls.push(10, 0);
    const out = await L.runDueDraw();
    expect(out).toMatchObject({ winnerCharacterId: 999, payout: 7000 });
    expect(t.bank.get(999)).toBe(8000);
    expect(t.moneyLog.some((p) => p[0] === 999 && p[1] === 8000 && p[2] === 7000)).toBe(true);
    expect(announces().some((x) => x.includes('Otto Offline gewinnt'))).toBe(true);
    // „Neustart“: Zustand neu laden – die gezogene Ziehung bleibt gezogen, die neue ist offen und nicht fällig
    L.resetLottery();
    await L.loadLottery();
    expect(L.lotteryState().open?.id).toBe(2);
    expect(L.lotteryState().lastResult).toContain('Otto Offline hat 7.000 $ gewonnen');
    expect(await L.runDueDraw()).toBeNull();
    expect(t.bank.get(999)).toBe(8000);
  });
  it('bereits gezogen (z. B. zweite Instanz): keine Doppelziehung, Zustand neu geladen', async () => {
    await makeDue();
    const d = openDraw();
    d.status = 'drawn';
    t.draws.push({ ...d, id: 9, draw_key: '2099-01-01 20:00', scheduled_at: '2099-01-01 20:00:00', status: 'open' });
    expect(await L.runDueDraw()).toBeNull();
    expect(L.lotteryState().open?.id).toBe(9);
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

describe('/lotto und Rathaus-Info', () => {
  it('zeigt Jackpot, Termin und eigene Lose', async () => {
    const reg = await import('../src/server/chat/registry');
    await reg.commandHandler('/lotto')!({ p: a.player, c: a, message: '/lotto', words: ['/lotto'], check: ['/lotto'] });
    expect(notes(1).at(-1)).toMatch(/^Jackpot: 0 \$ · Nächste Ziehung: \d{2}\.\d{2}\.\d{4} 20:00 · Deine Lose: 0\/10 · Lospreis: 500 \$$/);
  });
});
