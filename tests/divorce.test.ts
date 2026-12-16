import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Scheidung beim DOJ (world/wedding.ts, 13.12.2026). */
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

/** characters.marriedCharacterID und fraction.money als Mini-Tabellen */
const married = new Map<number, number | null>();
const fractionMoney = new Map<number, number>();
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let failUpdate = false;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('SELECT `firstname`, `lastname` FROM `characters`') && Number(params[0]) === 900) return [{ firstname: 'Paul', lastname: 'Partner' }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `characters` SET `marriedCharacterID` = NULL')) {
      if (failUpdate) throw new Error('DB weg');
      const id = Number(params[0]);
      if (params.length === 2 && married.get(id) !== Number(params[1])) return { affectedRows: 0, insertId: 0 };
      married.set(id, null);
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `fraction` SET `money`')) {
      const id = Number(params[1]);
      if (!fractionMoney.has(id)) return { affectedRows: 0, insertId: 0 };
      fractionMoney.set(id, fractionMoney.get(id)! + Number(params[0]));
      return { affectedRows: 1, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const snap = new Map(married);
    try {
      return await fn(fakeDb);
    } catch (e) {
      married.clear();
      for (const [k, v] of snap) married.set(k, v);
      throw e;
    }
  },
};

type Ch = import('../src/server/character/character').Character;
let H: typeof import('../src/server/world/wedding');
let PAY: typeof import('../src/server/economy/payment');
let reg: typeof import('../src/server/chat/registry');
let doj: Ch; // DOJ-Beamter
let anna: Ch;
let ben: Ch;
let cleo: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const yesNo = (src: number) => JSON.parse(String(to(src, 'hud_show').filter((e) => e.args[0] === 'YesNo').at(-1)!.args[1])) as { function: string; id: number; text: string };
const payment = (src: number) => {
  const w = to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1);
  return w ? (JSON.parse(String(w.args[1])) as { transactionId: number; price: number; description: string }) : undefined;
};
const say = (c: Ch, message: string) => {
  const words = message.split(' ');
  return reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const F = await import('../src/server/fraction/core');
  F.setFractions([{ id: 6, name: 'DOJ', money: 0 } as unknown as import('../src/server/fraction/core').Fraction]);
  H = await import('../src/server/world/wedding');
  PAY = await import('../src/server/economy/payment');
  reg = await import('../src/server/chat/registry');
  H.registerWedding();
  PAY.registerPayment();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, last: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = last;
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  doj = mk(1, 'Richter', 'Recht');
  anna = mk(2, 'Anna', 'Muster');
  ben = mk(3, 'Ben', 'Muster');
  cleo = mk(4, 'Cleo', 'Weit');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  failUpdate = false;
  H.clearDivorceState();
  PAY.clearPayments();
  fractionMoney.set(6, 0);
  married.clear();
  married.set(200, 300);
  married.set(300, 200);
  Object.assign(doj, { fractionId: 6, duty: true, fracRank: 8, marriedCharacterId: 0 });
  Object.assign(anna, { marriedCharacterId: 300, moneyBank: 20_000, moneyHand: 0, fractionId: 0 });
  Object.assign(ben, { marriedCharacterId: 200, moneyBank: 20_000, moneyHand: 0, fractionId: 0 });
  Object.assign(cleo, { marriedCharacterId: 0, moneyBank: 0, moneyHand: 0 });
  for (const src of [1, 2, 3]) coords.set(src, [100, 100, 30]);
  coords.set(4, [900, 900, 30]);
});

describe('Scheidung beim DOJ', () => {
  it('nur DOJ im Dienst ab Mindestrang', async () => {
    doj.duty = false;
    await say(doj, '/scheidung Anna Muster');
    expect(notes(1).at(-1)).toBe('Nur GOV-Mitglieder im Dienst mit ausreichendem Rang können Ehen scheiden.');
    doj.duty = true;
    doj.fracRank = 5;
    await say(doj, '/scheidung Anna Muster');
    expect(notes(1).at(-1)).toBe('Nur GOV-Mitglieder im Dienst mit ausreichendem Rang können Ehen scheiden.');
    doj.fracRank = 8;
    doj.fractionId = 2;
    await say(doj, '/scheidung Anna Muster');
    expect(to(2, 'hud_show')).toHaveLength(0);
  });

  it('einvernehmlich: beide bestätigen, Antragsteller zahlt 5.000 $, DOJ-Kasse +5.000, Ehe in DB und Speicher aufgelöst', async () => {
    await say(doj, '/scheidung anna muster');
    const q1 = yesNo(2);
    expect(q1).toMatchObject({ function: 'yesNo_divorceRequestFirst', id: 300 });
    expect(q1.text).toContain('5000 $');
    await call('yesNo_divorceRequestFirst', 2, 300, 1);
    const q2 = yesNo(3);
    expect(q2).toMatchObject({ function: 'yesNo_divorceRequestSecond', id: 200 });
    await call('yesNo_divorceRequestSecond', 3, 200, 1);
    const pay = payment(2)!;
    expect(pay.price).toBe(5000);
    expect(payment(3)).toBeUndefined();
    await PAY.settlePayment(anna, 'card', pay.transactionId);
    expect(anna.moneyBank).toBe(15_000);
    expect([anna.marriedCharacterId, ben.marriedCharacterId]).toEqual([0, 0]);
    expect([married.get(200), married.get(300)]).toEqual([null, null]);
    expect(fractionMoney.get(6)).toBe(5000);
    expect(executed.some((e) => e.sql.includes('log_fraction_money') && e.params[2] === 5000 && e.params[0] === 100)).toBe(true);
    expect(notes(2)).toContain('Du bist nun von Ben Muster geschieden.');
    expect(notes(3)).toContain('Anna Muster hat sich von dir scheiden lassen.');
    expect(notes(1)).toContain('Die Ehe von Anna Muster und Ben Muster wurde geschieden.');
  });

  it('einvernehmlich nur mit beiden Partnern vor Ort; Nein des Partners bricht ab', async () => {
    coords.set(3, [500, 500, 30]);
    await say(doj, '/scheidung Anna Muster');
    expect(notes(1).at(-1)).toContain('beide Partner anwesend');
    expect(to(2, 'hud_show')).toHaveLength(0);
    coords.set(3, [100, 100, 30]);
    await say(doj, '/scheidung Anna Muster');
    await call('yesNo_divorceRequestFirst', 2, 300, 1);
    await call('yesNo_divorceRequestSecond', 3, 200, 0);
    expect(payment(2)).toBeUndefined();
    expect(anna.marriedCharacterId).toBe(300);
    expect(notes(2)).toContain('Ben Muster hat der Scheidung nicht zugestimmt.');
  });

  it('Antworten ohne Anfrage oder mit falscher ID wirken nicht (requireExpectation, gespeicherte Person)', async () => {
    await call('yesNo_divorceRequestFirst', 2, 300, 1);
    expect(to(3, 'hud_show')).toHaveLength(0);
    await say(doj, '/scheidung Anna Muster');
    await call('yesNo_divorceRequestFirst', 2, 400, 1);
    expect(to(3, 'hud_show')).toHaveLength(0);
  });

  it('einseitig: Partner abwesend/offline, 15.000 $, nur bestehende Ehe des Partners wird gelöst', async () => {
    // Partner offline (Charakter 900), Antragsteller Cleo
    cleo.marriedCharacterId = 900;
    married.set(400, 900);
    married.set(900, 400);
    cleo.moneyHand = 20_000;
    coords.set(4, [100, 100, 30]);
    await say(doj, '/scheidung Cleo Weit');
    expect(notes(1).at(-1)).toContain('Für eine einvernehmliche Scheidung');
    await say(doj, '/scheidung Cleo Weit einseitig');
    const pay = payment(4)!;
    expect(pay.price).toBe(15_000);
    expect(pay.description).toBe('Einseitige Scheidung von Paul Partner');
    await PAY.settlePayment(cleo, 'cash', pay.transactionId);
    expect(cleo.moneyHand).toBe(5000);
    expect(cleo.marriedCharacterId).toBe(0);
    expect([married.get(400), married.get(900)]).toEqual([null, null]);
    expect(fractionMoney.get(6)).toBe(15_000);
    expect(notes(4)).toContain('Du bist nun von Paul Partner geschieden.');
  });

  it('Speichern schlägt fehl: Gebühr erstattet, Ehe bleibt', async () => {
    await say(doj, '/scheidung Anna Muster einseitig');
    failUpdate = true;
    await PAY.settlePayment(anna, 'card', payment(2)!.transactionId);
    expect(anna.moneyBank).toBe(20_000);
    expect(anna.marriedCharacterId).toBe(300);
    expect(married.get(200)).toBe(300);
    expect(fractionMoney.get(6)).toBe(0);
  });

  it('nicht verheiratet / nicht in der Nähe / falsche Verwendung', async () => {
    coords.set(4, [100, 100, 30]);
    await say(doj, '/scheidung Cleo Weit');
    expect(notes(1).at(-1)).toBe('Cleo Weit ist nicht verheiratet.');
    coords.set(2, [700, 700, 30]);
    await say(doj, '/scheidung Anna Muster');
    expect(notes(1).at(-1)).toBe('Die Person ist nicht in deiner Nähe!');
    await say(doj, '/scheidung Anna Muster sofort');
    expect(notes(1).at(-1)).toBe('Verwendung: /scheidung [Vorname Nachname|Accountname] [einseitig]');
  });

  it('Ehe vor der Zahlung anderweitig beendet: Zahlung wird erstattet', async () => {
    await say(doj, '/scheidung Anna Muster einseitig');
    anna.marriedCharacterId = 0;
    await PAY.settlePayment(anna, 'card', payment(2)!.transactionId);
    expect(anna.moneyBank).toBe(20_000);
    expect(fractionMoney.get(6)).toBe(0);
  });
});
