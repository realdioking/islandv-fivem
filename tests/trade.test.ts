import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ECO2 (14.12.2026): sicherer Tausch Zug um Zug (economy/trade.ts) – Anfrage/Annahme, Angebot und Reservierung,
 * Bereit-Rücksetzung, atomare Buchung, Dupe-Versuche (Item während des Tauschs abgelegt/gegeben/benutzt/verschoben,
 * gleichzeitige Bestätigung, Disconnect, Entfernung), Platz- und Taschenregeln, Bargeld.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const vehicleOf = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetPlayerPing: () => 30,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetVehiclePedIsIn: (ped: number) => vehicleOf.get(ped) ?? 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  FreezeEntityPosition: () => undefined,
  ClearPedTasks: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [] as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let T: typeof import('../src/server/economy/trade');
let R: typeof import('../src/server/inventory/reservations');
let INV: typeof import('../src/server/inventory');
let hooks: typeof import('../src/server/core/hooks')['hooks'];
let a: Ch;
let b: Ch;
let c3: Ch;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
async function fire(src: number, name: string, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await new Promise((r) => setTimeout(r, 0));
}

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 1, name: 'Brot', weight: 0.5, usable: true },
    { itemID: 2, name: 'Stein', weight: 4 },
    { itemID: 3, name: 'Feder', weight: 0.1 },
    { itemID: 25, name: 'Großer Rucksack Tasche', weight: 1 },
    { itemID: 238, name: 'Militärtasche', weight: 2 },
    { itemID: 202, name: 'Rucksack', weight: 2 },
    { itemID: 212, name: 'Unverschiebbar', weight: 0 },
  ]);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  INV = await import('../src/server/inventory');
  INV.registerInventory();
  T = await import('../src/server/economy/trade');
  R = await import('../src/server/inventory/reservations');
  hooks = (await import('../src/server/core/hooks')).hooks;
  T.registerTrade();
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
  c3 = mk(3, 'Carl');
});

beforeEach(() => {
  T.resetTrades();
  R.resetReservations();
  emitted.length = 0;
  executed.length = 0;
  vehicleOf.clear();
  for (const c of [a, b, c3]) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.itemUse = false;
    c.dead = false;
    c.cuffed = false;
    c.online = true;
    c.moneyHand = 0;
  }
  coords.set('1', [0, 0, 0]);
  coords.set('2', [1, 0, 0]);
  coords.set('3', [50, 0, 0]);
});

/** Anfrage A → B, B nimmt an (eigene Uhr, damit das Anfrage-Ratenlimit nicht greift) */
let clock = 10_000_000;
function open(): import('../src/server/economy/trade').Trade {
  clock += 20_000;
  expect(T.requestTrade(a, b, clock)).toBeNull();
  T.answerTrade(b, a.accountId, true, clock + 1);
  const t = T.tradeOf(a.characterId)!;
  expect(t).toBeDefined();
  return t;
}
function readyBoth(): void {
  T.setReady(a, true);
  T.setReady(b, true);
}

describe('Anfrage und Öffnen', () => {
  it('Anfrage mit Ja/Nein-Dialog, Annahme öffnet das Fenster bei beiden', () => {
    expect(T.requestTrade(a, b, 1_000_000)).toBeNull();
    const yn = to(2, 'hud_show').at(-1)!;
    expect(yn.args[0]).toBe('YesNo');
    expect(JSON.parse(String(yn.args[1]))).toMatchObject({ function: 'yesNo_trade', id: a.accountId });
    T.answerTrade(b, a.accountId, true, 1_000_001);
    expect(to(1, 'window_show').at(-1)!.args[0]).toBe('Trade');
    expect(to(2, 'window_show').at(-1)!.args[0]).toBe('Trade');
    const view = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(view.other.name).toBe('Ben Test');
  });

  it('abgelehnt, abgelaufen, zu weit weg, Ratenlimit, gefesselt, im Fahrzeug, sich selbst', () => {
    expect(T.requestTrade(a, a, 1)).toBe('Es ist niemand in deiner Nähe!');
    expect(T.requestTrade(a, c3, 1_000_000)).toBe('Du bist zu weit entfernt!');
    expect(T.requestTrade(a, b, 1_000_000)).toBeNull();
    expect(T.requestTrade(a, b, 1_005_000)).toMatch(/warte kurz/); // Ratenlimit (10 s je Anfragendem)
    T.answerTrade(b, a.accountId, false, 1_005_001);
    expect(T.requestTrade(a, b, 1_020_000)).toBeNull();
    T.answerTrade(b, a.accountId, false, 1_020_001);
    expect(notes(1)).toContain('Ben Test hat den Tausch abgelehnt.');
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    expect(T.requestTrade(a, b, 1_040_000)).toBeNull();
    T.answerTrade(b, a.accountId, true, 1_040_000 + T.REQUEST_TIMEOUT_MS + 1);
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    b.cuffed = true;
    expect(T.requestTrade(a, b, 1_100_000)).toBe('Ben Test ist gefesselt.');
    b.cuffed = false;
    vehicleOf.set(1, 99);
    expect(T.requestTrade(a, b, 1_200_000)).toMatch(/Fahrzeug/);
  });

  it('X-Menü und /tausch nutzen dieselbe Anfrage (Event menu_ped_trade mit Account-ID)', async () => {
    await fire(1, 'menu_ped_trade', b.accountId);
    expect(JSON.parse(String(to(2, 'hud_show').at(-1)!.args[1])).function).toBe('yesNo_trade');
    expect(T.findTradeTarget(a, ['/tausch', String(b.accountId)])).toBe(b);
    expect(T.findTradeTarget(a, ['/tausch', 'ben', 'test'])).toBe(b);
    expect(T.findTradeTarget(a, ['/tausch', 'carl', 'test'])).toBeUndefined(); // nicht in der Nähe
  });
});

describe('Angebot, Reservierung, Bereit', () => {
  it('jede Änderung setzt Bereit und Bestätigung beider Seiten zurück', () => {
    a.inv.addItem(1, 5);
    const t = open();
    expect(T.setOfferItem(a, 1, 2)).toBeNull();
    readyBoth();
    expect(t.a.ready && t.b.ready).toBe(true);
    expect(T.setOfferItem(a, 1, 3)).toBeNull();
    expect(t.a.ready || t.b.ready).toBe(false);
    readyBoth();
    expect(T.confirmTrade(a)).toBe('waiting');
    b.moneyHand = 100;
    expect(T.setOfferCash(b, 50)).toBeNull();
    expect(t.a.confirmed || t.a.ready || t.b.ready).toBe(false);
    expect(T.confirmTrade(b)).toBeNull(); // nicht bereit → ignoriert
  });

  it('Grenzen: mehr als vorhanden, unbekannt, nicht verschiebbar, zu viel Bargeld', () => {
    a.inv.addItem(1, 2);
    a.inv.addItem(212, 1);
    a.moneyHand = 10;
    open();
    expect(T.setOfferItem(a, 1, 3)).toBe('So viele hast du nicht in deiner Tasche.');
    expect(T.setOfferItem(a, 999, 1)).toBe('Unbekannter Gegenstand.');
    expect(T.setOfferItem(a, 212, 1)).toBe('Dieser Gegenstand kann nicht getauscht werden.');
    expect(T.setOfferCash(a, 11)).toBe('So viel Bargeld hast du nicht bei dir.');
    expect(T.setOfferCash(a, -5)).toMatch(/Bargeld/);
  });

  it('reservierte Stück: Ablegen, Geben, Verschieben und Benutzen gesperrt, Rest frei', async () => {
    a.inv.addItem(1, 3);
    open();
    T.setOfferItem(a, 1, 2);
    expect(R.reservedAmount(a.characterId, 1)).toBe(2);
    INV.dropItem(a.player, a, 1, 2, 0, 0);
    expect(a.inv.getItemAmount(1)).toBe(3);
    expect(notes(1)).toContain(R.RESERVED_TEXT);
    a.inv.takeItem(1, 1); // das freie Stück ist anderweitig weg – übrig sind nur reservierte
    emitted.length = 0;
    await INV.giveItem(a.player, a, 1, 1, b.accountId);
    expect(b.inv.getItemAmount(1)).toBe(0);
    expect(notes(1)).toContain(R.RESERVED_TEXT);
    expect(INV.moveItem(a.player, a, 0, 1, 1, 1, 0)).toBe(false);
    await fire(1, 'inventory_useItem', 1);
    expect(a.inv.getItemAmount(1)).toBe(2);
    T.cancelTradeOf(a, 'Test');
    expect(R.reservedAmount(a.characterId, 1)).toBe(0);
  });
});

describe('Abschluss', () => {
  it('beide bestätigen → Items und Bargeld atomar gebucht, Protokoll geschrieben, Fenster zu', () => {
    a.inv.addItem(1, 4);
    b.inv.addItem(3, 10);
    a.moneyHand = 500;
    b.moneyHand = 20;
    open();
    T.setOfferItem(a, 1, 3);
    T.setOfferCash(a, 200);
    T.setOfferItem(b, 3, 10);
    readyBoth();
    expect(T.confirmTrade(a)).toBe('waiting');
    expect(T.confirmTrade(b)).toBe('done');
    expect(a.inv.getItemAmount(1)).toBe(1);
    expect(a.inv.getItemAmount(3)).toBe(10);
    expect(b.inv.getItemAmount(1)).toBe(3);
    expect(b.inv.getItemAmount(3)).toBe(0);
    expect(a.moneyHand).toBe(300);
    expect(b.moneyHand).toBe(220);
    expect(executed.filter((e) => e.sql.includes('`log_itemsgiven`'))).toHaveLength(2);
    expect(executed.filter((e) => e.sql.includes('`log_money`'))).toHaveLength(2);
    expect(to(1, 'window_close').at(-1)!.args).toEqual(['Trade']);
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    expect(R.reservedAmount(a.characterId, 1)).toBe(0);
  });

  it('gleichzeitige/doppelte Bestätigung bucht genau einmal', async () => {
    a.inv.addItem(1, 2);
    open();
    T.setOfferItem(a, 1, 2);
    readyBoth();
    await Promise.all([fire(1, 'trade_confirm'), fire(2, 'trade_confirm'), fire(1, 'trade_confirm'), fire(2, 'trade_confirm')]);
    expect(a.inv.getItemAmount(1)).toBe(0);
    expect(b.inv.getItemAmount(1)).toBe(2);
    expect(executed.filter((e) => e.sql.includes('`log_itemsgiven`'))).toHaveLength(1);
  });

  it('Dupe-Versuch: Item zwischendurch auf anderem Weg weg (z. B. Hehler) → nichts gebucht', () => {
    a.inv.addItem(1, 2);
    b.inv.addItem(3, 1);
    open();
    T.setOfferItem(a, 1, 2);
    T.setOfferItem(b, 3, 1);
    readyBoth();
    T.confirmTrade(a);
    a.inv.takeItem(1, 1); // an der Reservierung vorbei entnommen
    expect(T.confirmTrade(b)).toBe('failed');
    expect(a.inv.getItemAmount(1)).toBe(1);
    expect(b.inv.getItemAmount(1)).toBe(0);
    expect(b.inv.getItemAmount(3)).toBe(1);
    expect(a.inv.getItemAmount(3)).toBe(0);
    expect(notes(2).some((t) => t.includes('nichts wurde gebucht'))).toBe(true);
    expect(T.tradeOf(a.characterId)).toBeUndefined();
  });

  it('Bargeld inzwischen ausgegeben → nichts gebucht', () => {
    a.moneyHand = 100;
    b.inv.addItem(1, 1);
    open();
    T.setOfferCash(a, 100);
    T.setOfferItem(b, 1, 1);
    readyBoth();
    T.confirmTrade(b);
    a.moneyHand = 50;
    expect(T.confirmTrade(a)).toBe('failed');
    expect(a.moneyHand).toBe(50);
    expect(b.inv.getItemAmount(1)).toBe(1);
  });

  it('Empfänger kann nicht so viel tragen → nichts gebucht; mit Abgabe der eigenen Last passt es', () => {
    a.inv.addItem(2, 2); // 8 kg
    b.inv.addItem(2, 2); // 8 kg beim Empfänger, max. 10
    open();
    T.setOfferItem(a, 2, 1);
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('failed');
    expect(a.inv.getItemAmount(2)).toBe(2);
    open();
    T.setOfferItem(a, 2, 1);
    T.setOfferItem(b, 2, 1); // Stein gegen Stein: B gibt erst ab, dann passt es
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('done');
    expect(a.inv.getItemAmount(2)).toBe(2);
    expect(b.inv.getItemAmount(2)).toBe(2);
  });

  it('Taschenregeln: Rucksack mit Inhalt nicht tauschbar, zweiter Rucksack nicht annehmbar', () => {
    a.inv.addItem(238, 1);
    a.inv.addBackpackItem(3, 1);
    b.inv.addItem(202, 1);
    open();
    T.setOfferItem(a, 238, 1);
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('failed');
    expect(notes(1).some((t) => t.includes('solange sich noch Gegenstände darin befinden'))).toBe(true);
    a.inv.removeBackpackItems();
    open();
    T.setOfferItem(a, 238, 1);
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('failed');
    expect(notes(2).some((t) => t.includes('bereits einen anderen Rucksack'))).toBe(true);
    // Tausch Rucksack gegen Rucksack geht (beide geben ihren ab)
    open();
    T.setOfferItem(a, 238, 1);
    T.setOfferItem(b, 202, 1);
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('done');
    expect(a.inv.getItemAmount(202)).toBe(1);
    expect(b.inv.getItemAmount(238)).toBe(1);
  });

  it('itemUse (Dupe-Sperre) beim Abschluss → nichts gebucht', () => {
    a.inv.addItem(1, 1);
    open();
    T.setOfferItem(a, 1, 1);
    readyBoth();
    T.confirmTrade(a);
    a.itemUse = true;
    expect(T.confirmTrade(b)).toBe('failed');
    expect(a.inv.getItemAmount(1)).toBe(1);
  });

  it('leerer Tausch wird nicht gebucht', () => {
    open();
    readyBoth();
    T.confirmTrade(a);
    expect(T.confirmTrade(b)).toBe('failed');
  });
});

describe('Abbruch', () => {
  it('Disconnect: Tausch beendet, Reservierung frei, Gegenüber informiert, nichts gebucht', async () => {
    a.inv.addItem(1, 2);
    open();
    T.setOfferItem(a, 1, 2);
    readyBoth();
    T.confirmTrade(a);
    await hooks.playerLeaving.run(b.player);
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    expect(R.reservedAmount(a.characterId, 1)).toBe(0);
    expect(notes(1).some((t) => t.includes('Verbindung getrennt'))).toBe(true);
    expect(T.confirmTrade(b)).toBeNull();
    expect(a.inv.getItemAmount(1)).toBe(2);
  });

  it('Entfernung, Tod und Zeitlimit brechen ab (Prüfung tradeWatch)', () => {
    open();
    coords.set('2', [10, 0, 0]);
    T.tradeWatch();
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    coords.set('2', [1, 0, 0]);
    open();
    b.dead = true;
    T.tradeWatch();
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    b.dead = false;
    const t = open();
    T.tradeWatch(t.startedAt + T.TRADE_TIMEOUT_MS + 1);
    expect(T.tradeOf(a.characterId)).toBeUndefined();
  });

  it('Abbrechen per Event schließt bei beiden; zweiter Tausch erst nach Ende', async () => {
    open();
    expect(T.requestTrade(c3, a, 2_000_000)).not.toBeNull(); // zu weit / schon im Tausch
    await fire(2, 'trade_cancel');
    expect(T.tradeOf(a.characterId)).toBeUndefined();
    expect(to(1, 'window_close').at(-1)!.args).toEqual(['Trade']);
  });
});

describe('Durchspielen', () => {
  it('planTrade verändert die echten Inventare nicht', async () => {
    a.inv.addItem(1, 2);
    b.inv.addItem(3, 1);
    const t = open();
    T.setOfferItem(a, 1, 2);
    T.setOfferItem(b, 3, 1);
    await new Promise((r) => setTimeout(r, 0));
    executed.length = 0;
    const plan = T.planTrade(t);
    expect(plan.ok).toBe(true);
    expect(a.inv.getItemAmount(1)).toBe(2);
    expect(b.inv.getItemAmount(3)).toBe(1);
    expect(executed.filter((e) => e.sql.includes('character_inventory'))).toHaveLength(0);
  });
});
