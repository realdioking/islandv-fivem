import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** CRIME2: Schwarzgeld (Item 710), giveDirtyMoney, Bestandsquellen-Schalter, Geldwäsche Firma/NPC (economy/laundering.ts). */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  GetEntityHeading: () => 0,
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  DropPlayer: () => undefined,
  DoesEntityExist: () => true,
  source: 0,
});

type Ch = import('../src/server/character/character').Character;
let L: typeof import('../src/server/economy/laundering');
let settings: typeof import('../src/server/core/server-settings');
let crook: Ch;


/** SQL-Router: Tests legen fest, was Abfragen liefern; alle Ausführungen werden mitgeschrieben */
const executed: { sql: string; params: readonly unknown[] }[] = [];
let answer: (sql: string, params: readonly unknown[]) => Row[] = () => [];
let failInsert = false;
let insertId = 0;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    return answer(sql, params) as T[];
  },
  async execute(sql: string, params: readonly unknown[] = []) {
    executed.push({ sql, params });
    if (failInsert && sql.includes('INSERT INTO `laundering_order`')) throw new Error('DB weg');
    return { affectedRows: 1, insertId: ++insertId };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])).text as string);
const ran = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  L = await import('../src/server/economy/laundering');
  settings = await import('../src/server/core/server-settings');
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 710, name: 'Schwarzgeld', weight: 0.01 },
    { itemID: 711, name: 'Schmuggelkiste', weight: 5 },
    { itemID: 99, name: 'Stein', weight: 10 },
  ]);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty: true, firstname: 'Max', lastname: `Nummer${src}` });
    chars.characters.set(p.accountId, c);
    return c;
  };
  crook = mk(1, 0);
  mk(2, 3); // FIB im Dienst
});

const POINT = { id: 5, name: 'Hinterhof', pos: { x: 100, y: 100, z: 30 }, pedId: 77 };
/** Businesskonto-Punkt 1 (business/index.ts BANK_POINTS[0]) */
const BANK = [-849.7623, -587.1163, 90.40273] as const;

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  answer = () => [];
  failInsert = false;
  L.resetLaundering();
  L.setLaunderPoints([POINT]);
  settings.resetSettingValues();
  crook.inv.removeItems();
  crook.inv.removeBackpackItems();
  crook.moneyHand = 0;
  crook.businessId = 0;
  coords.set(1, [100, 101, 30]);
});

describe('Schwarzgeld', () => {
  it('Bündel kaufmännisch gerundet', () => {
    expect(L.bundlesFor(149)).toBe(1);
    expect(L.bundlesFor(150)).toBe(2);
    expect(L.bundlesFor(49)).toBe(0);
    expect(L.bundlesFor(-500)).toBe(0);
    expect(L.bundlesFor(Number.NaN)).toBe(0);
  });
  it('giveDirtyMoney legt Bündel ins Inventar, protokolliert und liefert den Betrag', () => {
    expect(L.giveDirtyMoney(crook, 12_040, 'Test')).toBe(12_000);
    expect(crook.inv.getItemAmount(710)).toBe(120);
    expect(L.dirtyMoneyOf(crook)).toBe(12_000);
    expect(ran('log_dirty_money')[0]!.params).toEqual([100, 12_000, 'Test']);
  });
  it('voll beladen: trotzdem in die Tasche (Belohnung geht nicht verloren), mit Hinweis', () => {
    crook.inv.addItem(99, 1); // 10 kg = voll
    expect(L.giveDirtyMoney(crook, 500)).toBe(500);
    expect(crook.inv.getItemAmount(710)).toBe(5);
    expect(notes(1).some((t) => t.includes('überladen'))).toBe(true);
  });
  it('nichts bei < 50 $ oder nicht geladenem Charakter', () => {
    expect(L.giveDirtyMoney(crook, 40)).toBe(0);
    crook.loaded = false;
    expect(L.giveDirtyMoney(crook, 1000)).toBe(0);
    crook.loaded = true;
    expect(crook.inv.getItemAmount(710)).toBe(0);
  });
  it('takeDirtyMoney: erst Tasche, dann Rucksack, nur bei genug Bestand', () => {
    crook.inv.addItem(710, 3);
    crook.inv.addBackpackItem(710, 4);
    expect(L.takeDirtyMoney(crook, 8)).toBe(false);
    expect(L.takeDirtyMoney(crook, 5)).toBe(true);
    expect(crook.inv.getItemAmount(710)).toBe(0);
    expect(crook.inv.getBackpackItemAmount(710)).toBe(2);
  });
  it('Bestandsquellen zahlen standardmäßig Bargeld wie bisher', () => {
    expect(L.payCrimeMoney(crook, 'shopRob', 350, 'Laden ausgeraubt')).toBe('cash');
    expect(crook.moneyHand).toBe(350);
    expect(crook.inv.getItemAmount(710)).toBe(0);
  });
  it('umgeschaltet: volle Bündel als Schwarzgeld, Rest bar', async () => {
    await settings.setSetting(fakeDb, 'laundering.dirtyDealer', true, 1);
    expect(L.payCrimeMoney(crook, 'dealer', 1_234, 'Dealer')).toBe('dirty');
    expect(crook.inv.getItemAmount(710)).toBe(12);
    expect(crook.moneyHand).toBe(34);
    // andere Quellen bleiben Bargeld
    expect(L.payCrimeMoney(crook, 'protection', 500, 'Schutzgeld')).toBe('cash');
    expect(crook.moneyHand).toBe(534);
  });
  it('Gesamtprüfung 13.12.2026: payDirtyExact zahlt betragsgenau (10.050 $ → 100 Bündel + 50 $ bar, keine Rundung)', () => {
    expect(L.payDirtyExact(crook, 10_050, 'Test')).toEqual({ dirty: 10_000, cash: 50 });
    expect(crook.inv.getItemAmount(710)).toBe(100);
    expect(crook.moneyHand).toBe(50);
    expect(L.payDirtyExact(crook, 49, 'Test')).toEqual({ dirty: 0, cash: 49 }); // unter einem Bündel: bar
    expect(crook.moneyHand).toBe(99);
    expect(L.payDirtyExact(crook, 0, 'Test')).toEqual({ dirty: 0, cash: 0 });
    crook.loaded = false; // Schwarzgeld-Ausgabe scheitert → alles bar, nichts geht verloren
    expect(L.payDirtyExact(crook, 1_000, 'Test')).toEqual({ dirty: 0, cash: 1_000 });
    crook.loaded = true;
    expect(crook.inv.getItemAmount(710)).toBe(100);
  });
});

describe('Geldwäsche', () => {
  it('Gebühr kaufmännisch', () => {
    expect(L.launderSplit(1000, 25)).toEqual({ fee: 250, clean: 750 });
    expect(L.launderSplit(1100, 30)).toEqual({ fee: 330, clean: 770 });
  });
  it('NPC-Wäscher: Bündel weg, Auftrag mit Gebühr 30 %, Abholung nach 20 min', async () => {
    crook.inv.addItem(710, 30);
    const now = new Date(2026, 11, 13, 18, 0, 0).getTime();
    const r = await L.startLaundering(crook, 2000, now, () => 0.99, fakeDb);
    expect(r.ok).toBe(true);
    expect(crook.inv.getItemAmount(710)).toBe(10);
    const ins = ran('INSERT INTO `laundering_order`')[0]!;
    expect(ins.params.slice(0, 6)).toEqual([100, null, 5, 2000, 600, 1400]);
    expect((ins.params[6] as Date).getTime()).toBe(now + 20 * 60_000);
    expect(ins.params[7]).toBe(0);
    expect(ran('log_dirty_money').at(-1)!.params[1]).toBe(-2000);
    expect(notes(2)).toHaveLength(0);
  });
  it('Risiko: Verdachtsmeldung an das FIB im Dienst', async () => {
    crook.inv.addItem(710, 20);
    const r = await L.startLaundering(crook, 1000, Date.now(), () => 0, fakeDb);
    expect(r.ok).toBe(true);
    expect(ran('INSERT INTO `laundering_order`')[0]!.params[7]).toBe(1);
    expect(notes(2).some((t) => t.includes('Geldwäsche') && t.includes('1.000 $'))).toBe(true);
  });
  it('Fehlerfälle: Schritte, Mindestbetrag, Bestand, Ort', async () => {
    crook.inv.addItem(710, 5);
    expect((await L.startLaundering(crook, 1050, Date.now(), () => 1, fakeDb)).text).toContain('100-$');
    expect((await L.startLaundering(crook, 500, Date.now(), () => 1, fakeDb)).text).toContain('Mindestens');
    expect((await L.startLaundering(crook, 1000, Date.now(), () => 1, fakeDb)).text).toContain('nur 500 $');
    crook.inv.addItem(710, 20);
    coords.set(1, [5000, 5000, 0]);
    expect((await L.startLaundering(crook, 1000, Date.now(), () => 1, fakeDb)).text).toContain('kein Geld waschen');
    expect(crook.inv.getItemAmount(710)).toBe(25);
    expect(ran('INSERT INTO `laundering_order`')).toHaveLength(0);
  });
  it('Tageslimit je Charakter (Summe ab Mitternacht)', async () => {
    crook.inv.addItem(710, 100);
    const now = new Date(2026, 11, 13, 18, 0, 0).getTime();
    let since: unknown;
    answer = (sql, params) => {
      if (sql.includes('SUM(`dirty_amount`)')) {
        since = params[1];
        return [{ s: 49_500 }];
      }
      return [];
    };
    const r = await L.startLaundering(crook, 1000, now, () => 1, fakeDb);
    expect(r.ok).toBe(false);
    expect(r.text).toContain('500 $');
    expect((since as Date).getTime()).toBe(new Date(2026, 11, 13, 0, 0, 0).getTime());
    expect(crook.inv.getItemAmount(710)).toBe(100);
  });
  it('Firma: nur mit Kennzeichen „wäscht“ und Kontorecht; Gutschrift-Auftrag mit 25 %', async () => {
    crook.inv.addItem(710, 50);
    crook.businessId = 9;
    coords.set(1, [...BANK]);
    let launders = 0;
    let bank = 0;
    answer = (sql) => {
      if (sql.includes('`launders` FROM `business`')) return [{ name: 'Wäscherei Sauber', launders }];
      if (sql.includes('FROM `business_member`')) return [{ owner: 0, coOwner: 0, bankPermission: bank }];
      return [];
    };
    expect((await L.startLaundering(crook, 4000, Date.now(), () => 1, fakeDb)).text).toContain('nicht für Geldwäsche');
    launders = 1;
    expect((await L.startLaundering(crook, 4000, Date.now(), () => 1, fakeDb)).text).toContain('Firmenkonto');
    bank = 1;
    const r = await L.startLaundering(crook, 4000, Date.now(), () => 1, fakeDb);
    expect(r.ok).toBe(true);
    expect(ran('INSERT INTO `laundering_order`')[0]!.params.slice(0, 6)).toEqual([100, 9, null, 4000, 1000, 3000]);
    expect(crook.inv.getItemAmount(710)).toBe(10);
  });
  it('HEAT2 (14.12.2026): Heat anteilig je 10.000 $ gewaschen am Wäscher; gescheiterte Wäsche ohne Heat', async () => {
    const H = await import('../src/server/fraction/heat');
    H.resetHeatForTests();
    crook.inv.addItem(710, 50);
    expect((await L.startLaundering(crook, 2500, Date.now(), () => 1, fakeDb)).ok).toBe(true);
    expect(H.heatOf('c:100')).toBeCloseTo(0.25 * H.HEAT.launderingPer10k);
    expect(H.heatEntry('c:100')!.activity).toBe('laundering');
    expect(H.heatEntry('c:100')!.pos).toEqual(POINT.pos);
    H.resetHeatForTests();
    failInsert = true;
    expect((await L.startLaundering(crook, 1000, Date.now(), () => 1, fakeDb)).ok).toBe(false);
    expect(H.heatOf('c:100')).toBe(0);
  });
  it('Speichern scheitert → Schwarzgeld zurück', async () => {
    crook.inv.addItem(710, 10);
    failInsert = true;
    const r = await L.startLaundering(crook, 1000, Date.now(), () => 1, fakeDb);
    expect(r.ok).toBe(false);
    expect(crook.inv.getItemAmount(710)).toBe(10);
  });
  it('fällige Aufträge: NPC → abholbereit, Firma → Gutschrift aufs Firmenkonto', async () => {
    answer = (sql) => {
      if (sql.includes("WHERE `status` = 'pending' AND `ready_at`")) return [
        { id: 1, character_id: 100, business_id: null, clean_amount: 700 },
        { id: 2, character_id: 100, business_id: 9, clean_amount: 3000 },
      ];
      if (sql.includes('SELECT `money` FROM `business`')) return [{ money: 3000 }];
      return [];
    };
    expect(await L.processLaunderingOrders(Date.now(), fakeDb)).toBe(2);
    expect(ran("SET `status` = 'ready' WHERE `id` = ? AND `status` = 'pending'")[0]!.params).toEqual([1]);
    expect(ran("SET `status` = 'credited'")[0]!.params[1]).toBe(2);
    expect(ran('UPDATE `business` SET `money`')[0]!.params).toEqual([3000, 9]);
    expect(notes(1).some((t) => t.includes('Firmenkonto'))).toBe(true);
    expect(notes(1).some((t) => t.includes('/waschen abholen'))).toBe(true);
  });
  it('Abholung: fertige Aufträge in einer Transaktion als Bargeld, nur am Wäscher/Businesskonto', async () => {
    answer = (sql) => (sql.includes('FOR UPDATE') ? [{ id: 3, clean_amount: 700 }, { id: 4, clean_amount: 1400 }] : []);
    coords.set(1, [5000, 5000, 0]);
    expect((await L.collectLaundering(crook, Date.now(), fakeDb)).ok).toBe(false);
    coords.set(1, [100, 101, 30]);
    const r = await L.collectLaundering(crook, Date.now(), fakeDb);
    expect(r.ok).toBe(true);
    expect(crook.moneyHand).toBe(2100);
    expect(ran("SET `status` = 'collected'")[0]!.params.slice(1)).toEqual([3, 4]);
    answer = () => [];
    expect((await L.collectLaundering(crook, Date.now(), fakeDb)).text).toContain('noch nichts');
  });
});
