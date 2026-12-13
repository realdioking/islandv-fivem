import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Finanzierung/Kredite (economy/loans.ts, V050): Konditionen, Hauskauf, Payday-Raten, Mahnung, Pfändung, Tilgung, Sperren. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const inVeh = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  GetHashKey: () => 1,
  CreateVehicleServerSetter: () => 77,
  SetEntityRoutingBucket: () => undefined,
  SetVehicleColours: () => undefined,
  DeleteEntity: () => undefined,
  Entity: () => ({ state: { set: () => undefined } }),
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[]; tx: boolean }[] = [];
let inTx = false;
let nextLoanId = 900;
/** affectedRows für Anweisungen, die diesen Text enthalten (Standard 1) */
const affected = new Map<string, number>();
const fakeDb = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params, tx: inTx });
    const insertId = sql.startsWith('INSERT INTO `loans`') ? ++nextLoanId : 1;
    for (const [k, v] of affected) if (sql.includes(k)) return { affectedRows: v, insertId };
    return { affectedRows: 1, insertId };
  },
  async transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    inTx = true;
    try {
      return await fn(fakeDb as unknown as Queryable);
    } finally {
      inTx = false;
    }
  },
};

type Ch = import('../src/server/character/character').Character;
let L: typeof import('../src/server/economy/loans');
let H: typeof import('../src/server/housing/houses');
let PAY: typeof import('../src/server/economy/payment');
let V: typeof import('../src/server/vehicles/vehicle');
let commandHandler: typeof import('../src/server/chat/registry').commandHandler;
let dispatchItemUse: typeof import('../src/server/inventory/use/registry').dispatchItemUse;
let anna: Ch; // Charakter 100, Spieler 1
let max: Ch; // Charakter 300, Spieler 3 (Makler)

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const lastWindow = (src: number) => to(src, 'window_show').at(-1);
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const titles = () => anna.atmHistory.map((x) => `${x.title}:${x.amount}`);

function loan(over: Partial<import('../src/server/economy/loans').Loan> = {}): import('../src/server/economy/loans').Loan {
  return {
    id: 1,
    characterId: 100,
    kind: 'vehicle',
    assetId: 11,
    label: 'Sultan',
    principal: 2000,
    totalDue: 2160,
    installment: 1000,
    remaining: 1500,
    termPaydays: 2,
    paidCount: 0,
    missedInRow: 0,
    status: 'active',
    seized: false,
    forfeitAt: null,
    ...over,
  };
}

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([{ itemID: 96, name: 'Vertrag', type_id: 6, weight: 0.1, usable: true }]);
  L = await import('../src/server/economy/loans');
  H = await import('../src/server/housing/houses');
  PAY = await import('../src/server/economy/payment');
  V = await import('../src/server/vehicles/vehicle');
  ({ commandHandler } = await import('../src/server/chat/registry'));
  ({ dispatchItemUse } = await import('../src/server/inventory/use/registry'));
  (await import('../src/server/inventory')).registerInventory();
  (await import('../src/server/housing/broker')).registerBroker();
  L.registerLoans();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  anna = mk(1, 'Anna');
  max = mk(3, 'Max');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  affected.clear();
  inVeh.clear();
  L.clearLoans();
  PAY.clearPayments();
  V.clearVehicles();
  coords.set(1, [0, 0, 0]);
  coords.set(3, [0, 1, 0]);
  anna.atmHistory.length = 0;
  anna.moneyBank = 0;
  anna.moneyHand = 0;
  anna.level = 4;
  anna.ownHouse = 0;
  max.jobId = 4;
  max.inv.items.clear();
  H.setHouses([H.newHouse({ id: 5, x: 0, y: 0, z: 0, price: 100_000, open: 1 })]);
});

describe('Konditionen', () => {
  it('Anzahlung, Kreditbetrag, Zinsen gesamt, Rate je Payday (kaufmännisch gerundet)', () => {
    expect(L.quote(100_000, 20, 20, 8)).toEqual({
      price: 100_000, downPercent: 20, downPayment: 20_000, principal: 80_000, interestPercent: 8, interest: 6400, totalDue: 86_400, installment: 4320, term: 20,
    });
    expect(L.quote(33_333, 25, 40, 8).installment).toBe(675); // 25000 + 2000 = 27000 / 40 = 675
  });
  it('Mindestanzahlung, Laufzeiten, Höchstkredit nach Visum, ein offener Kredit je Art', () => {
    expect(L.checkFinance(anna, 'house', 100_000, 10, 20)).toEqual({ error: 'Die Anzahlung muss zwischen 20 % und 90 % liegen.' });
    expect(L.checkFinance(anna, 'house', 100_000, 20, 15)).toEqual({ error: 'Ungültige Laufzeit.' });
    anna.level = 2; // Höchstkredit 50.000
    expect(L.checkFinance(anna, 'house', 100_000, 20, 20)).toMatchObject({ error: expect.stringContaining('50000$') });
    expect(L.checkFinance(anna, 'house', 100_000, 50, 20)).toMatchObject({ quote: { principal: 50_000 } });
    L.rememberLoan(loan({ kind: 'house', assetId: 7 }));
    expect(L.checkFinance(anna, 'house', 100_000, 50, 20)).toEqual({ error: 'Du hast bereits einen offenen Hauskredit.' });
    expect('quote' in L.checkFinance(anna, 'vehicle', 100_000, 50, 20)).toBe(true);
    expect(L.financeInfo(anna, 'house')).toMatchObject({ enabled: true, minDownPercent: 20, terms: [10, 20, 40], maxLoan: 50_000, hasOpenLoan: true });
  });
});

describe('Hauskauf mit Finanzierung', () => {
  it('Anzahlung per Karte; Haus, Kredit und Anzahlung in einer Transaktion; danach gesperrt', async () => {
    anna.moneyBank = 30_000;
    await L.buyHouseFinanced(anna.player, anna, 5, 20, 20);
    const pay = JSON.parse(String(lastWindow(1)!.args[1])) as { transactionId: number; price: number; description: string };
    expect(lastWindow(1)!.args[0]).toBe('PaymentSelection');
    expect(pay.price).toBe(20_000);
    expect(pay.description).toContain('20 Raten à 4320$');
    await PAY.settlePayment(anna, 'card', pay.transactionId);
    const h = H.houseById(5)!;
    expect(h.sold).toBe(true);
    expect(h.ownerCharacterId).toBe(100);
    expect(anna.ownHouse).toBe(5);
    expect(anna.moneyBank).toBe(10_000);
    const txSql = executed.filter((e) => e.tx).map((e) => e.sql.slice(0, 36));
    expect(txSql).toEqual([
      'UPDATE `house` SET `ownerCharacterID',
      'UPDATE `characters` SET `ownHouse` =',
      'INSERT INTO `loans` (`character_id`,',
      'INSERT INTO `loan_log` (`loan_id`, `',
      'UPDATE `characters` SET `moneyBank` ',
    ]);
    expect(sqls('INSERT INTO `loans`')[0]!.params).toEqual([100, 'house', 5, 'Haus 5', 100_000, 20_000, 80_000, 8, 86_400, 4320, 86_400, 20]);
    expect(sqls('`moneyBank` = `moneyBank` +')[0]!.params).toEqual([-20_000, 100]);
    expect(L.hasOpenLoan('house', 5)).toBe(true);
    expect(L.openLoanOf(100, 'house')).toMatchObject({ remaining: 86_400, installment: 4320, status: 'active' });
  });
  it('DB lehnt ab (Haus inzwischen verkauft) → Rückabwicklung und Erstattung', async () => {
    anna.moneyBank = 30_000;
    affected.set('UPDATE `house` SET `ownerCharacterID`', 0);
    await L.buyHouseFinanced(anna.player, anna, 5, 20, 20);
    const pay = JSON.parse(String(lastWindow(1)!.args[1])) as { transactionId: number };
    await PAY.settlePayment(anna, 'card', pay.transactionId);
    expect(H.houseById(5)!.sold).toBe(false);
    expect(anna.ownHouse).toBe(0);
    expect(anna.moneyBank).toBe(30_000);
    expect(L.hasOpenLoan('house', 5)).toBe(false);
  });
  it('zu weit weg, schon verkauft, Höchstkredit überschritten → keine Zahlung', async () => {
    anna.level = 1;
    await L.buyHouseFinanced(anna.player, anna, 5, 20, 20);
    expect(notes(1).at(-1)).toContain('Höchstkredit');
    coords.set(1, [50, 50, 0]);
    anna.level = 4;
    await L.buyHouseFinanced(anna.player, anna, 5, 20, 20);
    expect(to(1, 'window_show')).toEqual([]);
  });
});

describe('Autohaus mit Finanzierung', () => {
  it('Fenster bietet Finanzierung an; Kauf legt Fahrzeug und Kredit in einer Transaktion an (Anzahlung bar)', async () => {
    const D = await import('../src/server/vehicles/dealer');
    const offer = { vehId: 42, displayName: 'Sultan', model: 'sultan', price: 50_000, fuelType: 2, maxFuel: 60, weight: 50, tax: 100, vehType: 0, limit: -1 };
    const dealer = { id: 3, name: 'PDM', ped: '', x: 0, y: 0, z: 0, r: 0, money: 0, cam: { x: 0, y: 0, z: 0 }, veh: { x: 0, y: 0, z: 0, r: 0 }, maxVehicles: 1, ignoreReroll: true, nextRotate: new Date(0), offers: [offer] };
    D.setDealers([dealer]);
    D.clearDealerSessions();
    await D.openDealer(anna.player, anna, dealer);
    const data = JSON.parse(String(lastWindow(1)!.args[1])) as { finance: Record<string, unknown> };
    expect(data.finance).toMatchObject({ enabled: true, minDownPercent: 20, maxLoan: 100_000, hasOpenLoan: false });
    anna.moneyHand = 20_000;
    await D.buyPrivate(anna.player, anna, 3, 42, { downPercent: 30, term: 10 });
    const pay = JSON.parse(String(lastWindow(1)!.args[1])) as { transactionId: number; price: number };
    expect(pay.price).toBe(15_000);
    await PAY.settlePayment(anna, 'cash', pay.transactionId);
    expect(anna.moneyHand).toBe(5000);
    expect(executed.filter((e) => e.tx).map((e) => e.sql.slice(0, 36))).toEqual([
      'INSERT INTO `character_vehicles` (`v',
      'INSERT INTO `loans` (`character_id`,',
      'INSERT INTO `loan_log` (`loan_id`, `',
      'UPDATE `characters` SET `moneyHand` ',
    ]);
    // Kredit 35.000 + 8 % = 37.800 in 10 Raten
    expect(L.openLoanOf(100, 'vehicle')).toMatchObject({ assetId: 1, label: 'Sultan', remaining: 37_800, installment: 3780 });
    expect(notes(1).some((t) => t.includes('10 Raten à 3780$'))).toBe(true);
    // zweite Finanzierung derselben Art abgelehnt, ohne Zahlungsfenster
    emitted.length = 0;
    await D.openDealer(anna.player, anna, dealer);
    emitted.length = 0;
    await D.buyPrivate(anna.player, anna, 3, 42, { downPercent: 30, term: 10 });
    expect(notes(1).at(-1)).toBe('Du hast bereits einen offenen Fahrzeugkredit.');
    expect(to(1, 'window_show')).toEqual([]);
    D.clearDealerSessions();
  });
});

describe('Payday-Rate, Mahnung, Pfändung, Tilgung', () => {
  it('Rate wird abgebucht (Abrechnungszeile), letzte Rate ist der Rest, danach abgeschlossen', async () => {
    L.rememberLoan(loan());
    anna.moneyBank = 5000;
    await L.chargeLoanInstallments(anna);
    expect(anna.moneyBank).toBe(4000);
    expect(titles()).toEqual(['Kreditrate Sultan:-1000']);
    expect(sqls('UPDATE `loans` SET `remaining`')[0]!.params).toEqual([500, 'active', 1, 0, 1, 1500]);
    await L.chargeLoanInstallments(anna);
    expect(anna.moneyBank).toBe(3500);
    expect(sqls('UPDATE `loans` SET `remaining`')[1]!.params).toEqual([0, 'paid', null, 1, 1, 500]);
    expect(L.hasOpenLoan('vehicle', 11)).toBe(false);
    expect(notes(1).at(-1)).toContain('vollständig abbezahlt');
  });
  it('Stand in der DB geändert → Abbuchung wird erstattet', async () => {
    L.rememberLoan(loan());
    anna.moneyBank = 5000;
    affected.set('UPDATE `loans` SET `remaining`', 0);
    await L.chargeLoanInstallments(anna);
    expect(anna.moneyBank).toBe(5000);
    expect(L.openLoanOf(100, 'vehicle')!.remaining).toBe(1500);
  });
  it('nicht gedeckt → Mahnung; nach 3 in Folge Pfändung: Fahrzeug in die Verwahrstelle, Tilgung nur vollständig', async () => {
    L.rememberLoan(loan());
    anna.moneyBank = 100;
    await L.chargeLoanInstallments(anna);
    await L.chargeLoanInstallments(anna);
    expect(notes(1).at(-1)).toContain('Mahnung 2/3');
    expect(L.isSeized('vehicle', 11)).toBe(false);
    await L.chargeLoanInstallments(anna);
    expect(titles()).toEqual(['Kreditrate Sultan nicht gedeckt – Mahnung 1/3:0', 'Kreditrate Sultan nicht gedeckt – Mahnung 2/3:0', 'Kreditrate Sultan nicht gedeckt – Mahnung 3/3:0']);
    expect(L.isSeized('vehicle', 11)).toBe(true);
    expect(sqls("SET `status` = 'defaulted'")).toHaveLength(1);
    expect(sqls('UPDATE `character_vehicles` SET `inGarage` = 1, `towed` = 1')[0]!.params).toEqual([11]);
    expect(L.openLoanOf(100, 'vehicle')!.seized).toBe(true);
    expect(notes(1).at(-1)).toContain('Verwahrstelle');
    // gepfändet: keine weiteren Raten, Teiltilgung abgelehnt
    anna.moneyBank = 1000;
    await L.chargeLoanInstallments(anna);
    expect(anna.moneyBank).toBe(1000);
    await L.repayLoan(anna, 'vehicle', 500);
    expect(notes(1).at(-1)).toContain('nur die vollständige Tilgung');
    anna.moneyBank = 2000;
    await L.repayLoan(anna, 'vehicle', null);
    expect(anna.moneyBank).toBe(500);
    expect(L.isSeized('vehicle', 11)).toBe(false);
    expect(notes(1).at(-1)).toContain('Sperre in der Verwahrstelle ist aufgehoben');
  });
  it('eine bezahlte Rate setzt die Mahnungen zurück; Sondertilgung senkt die Restschuld', async () => {
    L.rememberLoan(loan({ remaining: 5000 }));
    anna.moneyBank = 0;
    await L.chargeLoanInstallments(anna);
    anna.moneyBank = 1000;
    await L.chargeLoanInstallments(anna);
    expect(L.openLoanOf(100, 'vehicle')!.missedInRow).toBe(0);
    anna.moneyBank = 1500;
    await commandHandler('/kredit')!({ p: anna.player, c: anna, message: '/kredit tilgen fahrzeug 1500', words: ['/kredit', 'tilgen', 'fahrzeug', '1500'], check: [] });
    expect(L.openLoanOf(100, 'vehicle')!.remaining).toBe(2500);
    expect(anna.moneyBank).toBe(0);
    expect(notes(1).at(-1)).toBe('Sondertilgung von 1500$ gebucht. Restschuld: 2500$.');
  });
  it('/kredit zeigt Übersicht mit Tilgen-Eintrag; der Menü-Callback tilgt vollständig', async () => {
    L.rememberLoan(loan());
    await commandHandler('/kredit')!({ p: anna.player, c: anna, message: '/kredit', words: ['/kredit'], check: [] });
    const menu = JSON.parse(String(lastWindow(1)!.args[1])) as { windowTitle: string; options: { title: string; function: string; description: string }[] };
    expect(menu.windowTitle).toBe('Kredite');
    expect(menu.options[1]!.description).toContain('Restschuld 1500$');
    expect(menu.options[2]).toMatchObject({ function: 'loan_repayVehicle' });
    anna.moneyBank = 1500;
    (g as { source: number }).source = 1;
    for (const f of handlers.get('loan_repayVehicle') ?? []) await f();
    expect(L.hasOpenLoan('vehicle', 11)).toBe(false);
    expect(anna.moneyBank).toBe(0);
  });
});

describe('Haus: Versiegelung und Rückfall an den Staat', () => {
  it('gepfändet: Tür lässt sich nicht aufschließen; nach Ablauf der Frist an den Staat, Überschuss an den Eigentümer', async () => {
    const h = H.houseById(5)!;
    Object.assign(h, { sold: true, ownerCharacterId: 100, income: 300 });
    anna.ownHouse = 5;
    L.rememberLoan(loan({ kind: 'house', assetId: 5, label: 'Haus 5', remaining: 20_000, status: 'defaulted', forfeitAt: new Date(Date.now() + 60_000) }));
    await H.changeLock(anna.player, anna, 5);
    expect(h.open).toBe(true);
    expect(notes(1).at(-1)).toContain('versiegelt');
    await L.loanMaintenance();
    expect(h.sold).toBe(true); // Frist noch nicht abgelaufen
    await L.loanMaintenance(new Date(Date.now() + 120_000));
    expect(h.sold).toBe(false);
    expect(h.ownerCharacterId).toBe(0);
    expect(anna.ownHouse).toBe(0);
    // 50 % von 100.000 = 50.000 − 20.000 Restschuld + 300 Mieteinnahmen
    expect(anna.moneyBank).toBe(30_300);
    expect(sqls("SET `status` = 'forfeited'")).toHaveLength(1);
    expect(sqls('`moneyBank` = `moneyBank` +')[0]!.params).toEqual([30_300, 100]);
    expect(L.hasOpenLoan('house', 5)).toBe(false);
  });
});

describe('Verkaufssperre während der Laufzeit', () => {
  it('Makler-Vertrag für finanziertes Fahrzeug und Haus abgelehnt', async () => {
    const car = { id: 11, entity: 55, ownerCharacterId: 100, price: 40_000, nontradeable: false, keys: new Set<number>(), despawn: () => undefined } as unknown as import('../src/server/vehicles/vehicle').IvVehicle;
    V.addVehicle(car);
    L.rememberLoan(loan());
    inVeh.set(3, 55);
    max.inv.addItem(96, 1);
    await dispatchItemUse(max.player, max, 96);
    expect(notes(3).at(-1)).toBe(L.LOAN_LOCK_TEXT);
    expect(max.inv.getItemAmount(96)).toBe(1); // Vertrag nicht verbraucht
    inVeh.clear();
    Object.assign(H.houseById(5)!, { sold: true, ownerCharacterId: 100 });
    L.rememberLoan(loan({ id: 2, kind: 'house', assetId: 5 }));
    await dispatchItemUse(max.player, max, 96);
    expect(notes(3).at(-1)).toBe(L.LOAN_LOCK_TEXT);
    expect(to(3, 'window_show')).toEqual([]);
  });
});
