import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** PLY-01 Payday (CharacterHandler.checkTime, Payday-Teil). */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const sql: { q: string; p: readonly unknown[] }[] = [];
let vehicleRows: Row[] = [];
let payRows: Row[] = [];
/** hält die KFZ-Steuer-Abfrage an (Verbindungsabbruch während der Abrechnung) */
let gate: Promise<void> | null = null;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHealth: () => 200,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    if (q.includes('vehiclePayment')) {
      if (gate) await gate;
      return vehicleRows as T[];
    }
    if (q.includes('fraction_payday')) return payRows as T[];
    return [];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let P: typeof import('../src/server/economy/payday');
let a: Ch;
const fracMoney = new Map<number, number>();
const titles = () => a.atmHistory.map((x) => `${x.title}:${x.amount}`);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  P = await import('../src/server/economy/payday');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  a = new chars.Character(p, 10, 100);
  a.loaded = true;
  a.online = true;
  chars.characters.set(10, a);
  const core = await import('../src/server/fraction/core');
  core.setFractions([2, 3, 4].map((id) => ({ id, money: 0 }) as unknown as import('../src/server/fraction/core').Fraction));
  for (const id of [2, 3, 4]) fracMoney.set(id, 0);
  const H = await import('../src/server/housing/houses');
  const h = H.newHouse({ id: 5, housePay: 400, ownerCharacterID: 100 });
  const rented = H.newHouse({ id: 6, housePay: 0, ownerCharacterID: 999 });
  rented.renters.set(100, 300);
  H.setHouses([h, rented]);
});
beforeEach(() => {
  a.atmHistory.length = 0;
  emitted.length = 0;
  sql.length = 0;
  a.moneyBank = 0;
  a.level = 2;
  a.exp = 0;
  a.dead = false;
  a.duty = false;
  a.fractionId = 0;
  a.workedMoney = 0;
  a.ownHouse = -1;
  a.storageAmount = 0;
  a.healthInsurance = false;
  a.marriedCharacterId = 0;
  a.partnerPayday = 0;
  a.doublePaydayUntil = null;
  vehicleRows = [];
  payRows = [];
  P.setPaydayClock(() => new Date(2026, 5, 10, 18, 0));
});

describe('Payday', () => {
  it('zählt nur lebend herunter und rechnet bei 0 ab; Nebenjob-Lohn wird ausgezahlt und zurückgesetzt', async () => {
    a.paydayTime = 2;
    a.workedMoney = 1234;
    await P.paydayTick(a);
    expect(a.paydayTime).toBe(1);
    a.dead = true;
    await P.paydayTick(a);
    expect(a.paydayTime).toBe(1);
    a.dead = false;
    await P.paydayTick(a);
    expect(a.paydayTime).toBe(3600);
    expect(titles()).toContain('Lohnauszahlung Nebenjob:1234');
    expect(a.workedMoney).toBe(0);
    expect(a.exp).toBe(1);
  });

  it('Haus, Ehe, Lager, Versicherung, KFZ-Steuer mit Fraktionsanteilen, Miete', async () => {
    a.ownHouse = 5;
    a.marriedCharacterId = 7;
    a.storageAmount = 2;
    a.healthInsurance = true;
    vehicleRows = [{ g: 0, s: 1000 }, { g: 1, s: 400 }];
    const H = await import('../src/server/housing/houses');
    const incomeBefore = H.houseById(6)!.income;
    await P.payday(a);
    expect(titles()).toEqual([
      'Sozialer Zuschuss:370',
      'Lohnauszahlung Nebenjob:0',
      'Krankenversicherung:-250',
      'Steuern fürs Haus:-300',
      'Miete für die Lagerhalle:-300',
      'KFZ Steuer:-960',
      'Miete:-240',
    ]);
    const core = await import('../src/server/fraction/core');
    expect(core.fractionById(4)!.money).toBe(240);
    expect(core.fractionById(2)!.money).toBe(144);
    expect(H.houseById(6)!.income - incomeBefore).toBe(240); // OPEN-W2 korrigiert: Haus erhält, was der verheiratete Mieter zahlt (80 %)
  });

  it('Dienstlohn mit Nachtzuschlag, Doppel-Payday, Level-Aufstieg', async () => {
    a.duty = true;
    a.fractionId = 1;
    a.fracRank = 3;
    payRows = [{ amount: 10000 }];
    a.doublePaydayUntil = new Date(2027, 0, 1);
    P.setPaydayClock(() => new Date(2026, 5, 10, 23, 30));
    a.exp = 5;
    await P.payday(a);
    expect(titles()).toEqual(expect.arrayContaining(['Lohnauszahlung Job:20000', 'Nachtzuschlag:2000']));
    expect(a.level).toBe(3);
    expect(a.exp).toBe(0);
  });

  it('13.12.2026 Kalender „Doppel-Payday“: Faktor auf die Einnahmen, mit Gutschein kein Aufaddieren (größerer gilt)', async () => {
    const FX = await import('../src/server/events/calendar-effects');
    a.workedMoney = 1000;
    FX.applyCalendarEffects({ payday: 1.5, job: 1 });
    try {
      await P.payday(a);
      expect(titles()).toContain('Lohnauszahlung Nebenjob:1500');
      sql.length = 0;
      a.atmHistory.length = 0;
      a.workedMoney = 1000;
      a.doublePaydayUntil = new Date(2027, 0, 1); // Gutschein ×2 > Kalender ×1,5 → ×2, nicht ×3
      await P.payday(a);
      expect(titles()).toContain('Lohnauszahlung Nebenjob:2000');
      a.atmHistory.length = 0;
      a.workedMoney = 1000;
      FX.applyCalendarEffects({ payday: 3, job: 1 }); // Kalender ×3 > Gutschein ×2
      await P.payday(a);
      expect(titles()).toContain('Lohnauszahlung Nebenjob:3000');
    } finally {
      FX.resetCalendarEffects();
    }
  });

  it('13.12.2026: Rekrut (Rang 0) erhält den Lohn von Rang 1 × 0,9, kaufmännisch gerundet', async () => {
    a.duty = true;
    a.fractionId = 1;
    a.fracRank = 0;
    payRows = [{ amount: 555 }];
    sql.length = 0;
    await P.payday(a);
    expect(sql.find((s) => s.q.includes('fraction_payday'))!.p).toEqual([1, 1]);
    expect(titles()).toContain('Lohnauszahlung Job:500'); // 555 × 0,9 = 499,5 → 500
    a.fracRank = 3;
    a.atmHistory.length = 0;
    sql.length = 0;
    await P.payday(a);
    expect(sql.find((s) => s.q.includes('fraction_payday'))!.p).toEqual([1, 3]);
    expect(titles()).toContain('Lohnauszahlung Job:555');
    // Gang (außer Dienst, Gehalt): ebenfalls Faktor
    Object.assign(a, { duty: false, fractionId: 12, fracRank: 0 });
    payRows = [{ amount: 1000 }];
    a.atmHistory.length = 0;
    await P.payday(a);
    expect(titles()).toContain('Gehalt:900');
  });
});

describe('Payday und Verlassen (Audit 12.12.2026)', () => {
  it('Verlassen-Hook wartet auf eine laufende Abrechnung – keine Buchung geht nach dem Speichern verloren', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    P.registerPayday();
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    vehicleRows = [{ g: 0, s: 1000 }];
    a.paydayTime = 1;
    const tick = P.paydayTick(a);
    let left = false;
    const leaving = hooks.playerLeaving.run(a.player).then(() => (left = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(left).toBe(false);
    expect(titles().some((t) => t.startsWith('KFZ Steuer'))).toBe(false);
    release();
    await tick;
    await leaving;
    expect(left).toBe(true);
    expect(titles().some((t) => t.startsWith('KFZ Steuer'))).toBe(true);
    gate = null;
  });

  it('Gesamtprüfung 13.12.2026 (Takt-Drift): gemessene Sekunden werden angerechnet, hängende Abrechnung blockiert nicht und läuft nie doppelt', async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    vehicleRows = [{ g: 0, s: 1000 }];
    a.paydayTime = 1;
    const first = P.paydayTick(a, 1); // Abrechnung startet und hängt an der DB
    expect(a.paydayTime).toBe(3600);
    // weitere Takte: 3 gemessene Sekunden, kehren sofort zurück (warten nicht auf die DB)
    let done = false;
    await P.paydayTick(a, 3).then(() => (done = true));
    expect(done).toBe(true);
    expect(a.paydayTime).toBe(3597);
    // auch wenn der Zähler erneut abläuft: keine zweite Abrechnung, solange die erste läuft
    a.paydayTime = 1;
    await P.paydayTick(a, 5);
    expect(sql.filter((x) => x.q.includes('vehiclePayment'))).toHaveLength(1);
    release();
    await first;
    gate = null;
  });
});

describe('Tagesbonus (checkDailyBonus, BUG-132)', () => {
  it('zählt je Minute 60 s herunter, meldet einmal und speichert je Charakter', async () => {
    const D = await import('../src/server/character/daily-bonus');
    a.dailyBonusTime = 90;
    a.usedDailyBonus = false;
    await D.dailyBonusTick(a);
    expect(a.dailyBonusTime).toBe(30);
    await D.dailyBonusTick(a);
    expect(a.dailyBonusTime).toBe(0);
    expect(a.usedDailyBonus).toBe(true);
    const msgs = emitted.filter((e) => e.name === 'notification_send').map((e) => String(e.args[0]));
    expect(msgs.filter((m) => m.includes('Daily Bonus'))).toHaveLength(1);
    // Gesamtprüfung 13.12.2026: Sammel-UPDATE (CASE je id), weiterhin je Charakter (id), nicht je Account
    expect(sql.at(-1)!.q).toContain('WHERE `id` IN (?)');
    expect(sql.at(-1)!.p).toEqual([100, 0, 100, 1, 100]);
    sql.length = 0;
    await D.dailyBonusTick(a);
    expect(sql).toHaveLength(0);
  });
});

describe('Tagesbonus gebündelt (Gesamtprüfung 13.12.2026)', () => {
  it('ein UPDATE für alle betroffenen Charaktere, Werte je id, Fertige/Offline übersprungen', async () => {
    const D = await import('../src/server/character/daily-bonus');
    const chars = await import('../src/server/character/character');
    const { players } = await import('../src/server/core/player');
    const mk = (src: number, id: number, time: number) => {
      const pl = players.get(src);
      pl.accountId = 500 + src;
      const ch = new chars.Character(pl, 500 + src, id);
      Object.assign(ch, { loaded: true, online: true, dailyBonusTime: time, usedDailyBonus: false });
      return ch;
    };
    const b = mk(2, 201, 120);
    const done = mk(3, 202, 0);
    const c = mk(4, 203, 60);
    sql.length = 0;
    emitted.length = 0;
    await D.dailyBonusTickAll([b, done, c]);
    expect(sql).toHaveLength(1);
    expect(sql[0]!.q).toBe(
      'UPDATE `characters` SET `dailyBonus` = CASE `id` WHEN ? THEN ? WHEN ? THEN ? ELSE `dailyBonus` END, `usedDailyBonus` = CASE `id` WHEN ? THEN ? WHEN ? THEN ? ELSE `usedDailyBonus` END WHERE `id` IN (?, ?)',
    );
    expect(sql[0]!.p).toEqual([201, 60, 203, 0, 201, 0, 203, 1, 201, 203]);
    expect([b.dailyBonusTime, c.dailyBonusTime, c.usedDailyBonus]).toEqual([60, 0, true]);
    expect(emitted.filter((e) => e.name === 'notification_send' && e.target === 4)).toHaveLength(1);
    sql.length = 0;
    await D.dailyBonusTickAll([done]);
    expect(sql).toHaveLength(0);
  });
});
