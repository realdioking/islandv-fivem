import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** REFERRAL 18.12.2026: Spieler werben Spieler – Code, Prüfungen, Auszahlung je Stufe genau einmal. */
const g = globalThis as Record<string, unknown>;
Object.assign(g, { on: () => undefined, onNet: () => undefined, emitNet: () => undefined, GetConvar: (_n: string, fb: string) => fb, GetPlayerName: () => 'x', source: 0 });

type Acc = { username: string; banned: number; regDate: Date };
const accounts = new Map<number, Acc>();
const codes = new Map<number, string>();
const links = new Map<number, number>();
const tokens: [number, string][] = [];
const chars: { id: number; account_id: number; level: number; created: number; lastLogin: Date; moneyBank: number }[] = [];
const rewards: { id: number; referred: number; referrer: number; step: number; level: number; newAmount: number; refAmount: number; refPaid: number; refChar: number | null }[] = [];
const dup = () => Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });

const fake: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    const out = (x: unknown[]) => x as T[];
    if (sql.startsWith('SELECT `code` FROM `referral_code`')) return out(codes.has(Number(p[0])) ? [{ code: codes.get(Number(p[0])) }] : []);
    if (sql.includes('FROM `referral_code` r JOIN `account` a')) {
      const e = [...codes].find(([, c]) => c === p[0]);
      return out(e ? [{ account_id: e[0], username: accounts.get(e[0])!.username, banned: accounts.get(e[0])!.banned }] : []);
    }
    if (sql.startsWith('SELECT 1 FROM `referral` WHERE')) return out(links.has(Number(p[0])) ? [{ 1: 1 }] : []);
    if (sql.includes('FROM `account_tokens` a JOIN')) {
      const mine = tokens.filter(([a]) => a === Number(p[0])).map(([, t]) => t);
      return out(tokens.some(([a, t]) => a === Number(p[1]) && mine.includes(t)) ? [{ 1: 1 }] : []);
    }
    if (sql.startsWith('SELECT `regDate` FROM `account`')) return out([{ regDate: accounts.get(Number(p[0]))?.regDate ?? null }]);
    if (sql.startsWith('SELECT MAX(`level`)')) return out([{ m: Math.max(0, ...chars.filter((c) => c.account_id === Number(p[0])).map((c) => c.level)) }]);
    if (sql.startsWith('SELECT `referrer_account_id` FROM `referral`')) return out(links.has(Number(p[0])) ? [{ referrer_account_id: links.get(Number(p[0])) }] : []);
    if (sql.startsWith('SELECT `step` FROM `referral_reward`')) return out(rewards.filter((r) => r.referred === Number(p[0])).map((r) => ({ step: r.step })));
    if (sql.startsWith('SELECT `id`, `referrer_amount`')) return out(rewards.filter((r) => r.referrer === Number(p[0]) && !r.refPaid).map((r) => ({ id: r.id, referrer_amount: r.refAmount, step: r.step, level: r.level })));
    if (sql.startsWith('SELECT `id` FROM `characters` WHERE `account_id`')) {
      const c = chars.filter((x) => x.account_id === Number(p[0]) && x.created).sort((a, b) => b.lastLogin.getTime() - a.lastLogin.getTime())[0];
      return out(c ? [{ id: c.id }] : []);
    }
    if (sql.startsWith('SELECT `moneyBank` FROM `characters`')) return out([{ moneyBank: chars.find((c) => c.id === Number(p[0]))?.moneyBank ?? 0 }]);
    return out([]);
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT INTO `referral_code`')) {
      if (codes.has(Number(p[0])) || [...codes.values()].includes(String(p[1]))) throw dup();
      codes.set(Number(p[0]), String(p[1]));
    } else if (sql.startsWith('INSERT INTO `referral` ')) {
      if (links.has(Number(p[0]))) throw dup();
      links.set(Number(p[0]), Number(p[1]));
    } else if (sql.startsWith('INSERT INTO `referral_reward`')) {
      if (rewards.some((r) => r.referred === Number(p[0]) && r.step === Number(p[2]))) throw dup();
      rewards.push({ id: rewards.length + 1, referred: Number(p[0]), referrer: Number(p[1]), step: Number(p[2]), level: Number(p[3]), newAmount: Number(p[5]), refAmount: Number(p[6]), refPaid: 0, refChar: null });
    } else if (sql.startsWith('UPDATE `referral_reward` SET `referrer_paid` = 1')) {
      const r = rewards.find((x) => x.id === Number(p[1]) && !x.refPaid);
      if (!r) return { affectedRows: 0, insertId: 0 };
      r.refPaid = 1;
      r.refChar = Number(p[0]);
    } else if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` +')) {
      const c = chars.find((x) => x.id === Number(p[1]));
      if (!c) return { affectedRows: 0, insertId: 0 };
      c.moneyBank += Number(p[0]);
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction(fn) {
    return fn(fake);
  },
};

let R: typeof import('../src/server/economy/referral');
beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fake as unknown as import('../src/server/core/db').Database);
  R = await import('../src/server/economy/referral');
});
beforeEach(() => {
  accounts.clear();
  codes.clear();
  links.clear();
  tokens.length = 0;
  chars.length = 0;
  rewards.length = 0;
  R.resetReferralState();
  accounts.set(1, { username: 'Werber', banned: 0, regDate: new Date(Date.now() - 100 * 86_400_000) });
  accounts.set(2, { username: 'Neu', banned: 0, regDate: new Date() });
  accounts.set(3, { username: 'Gesperrt', banned: 1, regDate: new Date() });
});

const fakeChar = (id: number, accountId: number, level: number) =>
  ({ characterId: id, accountId, level, created: true, loaded: true, player: { triggerEvent: () => undefined }, bankTransaction: () => undefined }) as unknown as import('../src/server/character/character').Character;

describe('Werbe-Code', () => {
  it('8 Zeichen ohne verwechselbare Zeichen, Eingabe wird vereinheitlicht, je Account fest', async () => {
    const c = R.newCode();
    expect(R.isCodeFormat(c)).toBe(true);
    expect(c).not.toMatch(/[01OI]/);
    expect(R.normalizeCode(' ab-cd ef_gh ')).toBe('ABCDEFGH');
    const a = await R.codeOf(1, fake);
    expect(await R.codeOf(1, fake)).toBe(a);
  });

  it('prüft: Format, unbekannt, gesperrt, eigener Code, schon geworben, gleiche Geräte-Kennung', async () => {
    const code = await R.codeOf(1, fake);
    codes.set(3, 'ZZZZZZZZ');
    expect(await R.checkCode(2, 'abc', fake)).toMatchObject({ ok: false, error: expect.stringContaining('8 Zeichen') });
    expect(await R.checkCode(2, 'QQQQQQQQ', fake)).toMatchObject({ ok: false, error: 'Diesen Werbe-Code gibt es nicht.' });
    expect(await R.checkCode(2, 'ZZZZZZZZ', fake)).toMatchObject({ ok: false, error: 'Diesen Werbe-Code gibt es nicht.' });
    expect(await R.checkCode(1, code, fake)).toMatchObject({ ok: false, error: expect.stringContaining('eigenen') });
    tokens.push([1, 'gerät'], [2, 'gerät']);
    expect(await R.checkCode(2, code, fake)).toMatchObject({ ok: false, error: expect.stringContaining('nicht verwendet') });
    tokens.length = 0;
    expect(await R.checkCode(2, code.toLowerCase(), fake)).toMatchObject({ ok: true, referrerId: 1 });
    expect(await R.enterCode(2, code, { late: false }, fake)).toMatchObject({ ok: true });
    expect(await R.enterCode(2, code, { late: false }, fake)).toMatchObject({ ok: false, error: expect.stringContaining('bereits') });
  });

  it('nachträglich nur bei jungem Account und vor der ersten Belohnungsstufe', async () => {
    const code = await R.codeOf(2, fake);
    expect(await R.enterCode(1, code, { late: true }, fake)).toMatchObject({ ok: false, error: expect.stringContaining('ersten 7 Tagen') });
    chars.push({ id: 20, account_id: 2, level: 3, created: 1, lastLogin: new Date(), moneyBank: 0 });
    const c1 = await R.codeOf(1, fake);
    expect(await R.enterCode(2, c1, { late: true }, fake)).toMatchObject({ ok: false, error: expect.stringContaining('zu weit') });
    chars[0]!.level = 2;
    expect(await R.enterCode(2, c1, { late: true }, fake)).toMatchObject({ ok: true });
  });
});

describe('Auszahlung', () => {
  it('Charakter erstellt, dann Visumstufen; jede Stufe genau einmal; Werber auf zuletzt gespielten Charakter', async () => {
    links.set(2, 1);
    chars.push({ id: 10, account_id: 1, level: 9, created: 1, lastLogin: new Date(), moneyBank: 0 });
    chars.push({ id: 20, account_id: 2, level: 1, created: 1, lastLogin: new Date(), moneyBank: 0 });
    await R.settleReferred(fakeChar(20, 2, 1));
    expect(rewards.map((r) => r.step)).toEqual([0]);
    expect([chars[0]!.moneyBank, chars[1]!.moneyBank]).toEqual([2500, 2500]);
    // Visum 5 auf einmal: Stufen 1 und 2
    await R.settleReferred(fakeChar(20, 2, 5));
    expect(rewards.map((r) => r.step)).toEqual([0, 1, 2]);
    expect([chars[0]!.moneyBank, chars[1]!.moneyBank]).toEqual([2500 + 5000 + 7500, 2500 + 2500 + 5000]);
    // nochmal: nichts doppelt
    await R.settleReferred(fakeChar(20, 2, 5));
    await Promise.all([R.settleReferred(fakeChar(20, 2, 8)), R.settleReferred(fakeChar(20, 2, 8))]);
    expect(rewards.map((r) => r.step)).toEqual([0, 1, 2, 3]);
    expect(chars[0]!.moneyBank).toBe(2500 + 5000 + 7500 + 15000);
    expect(rewards.every((r) => r.refPaid === 1 && r.refChar === 10)).toBe(true);
  });

  it('Werber ohne Charakter: Anteil bleibt offen und wird nachgezahlt', async () => {
    links.set(2, 1);
    chars.push({ id: 20, account_id: 2, level: 1, created: 1, lastLogin: new Date(), moneyBank: 0 });
    await R.settleReferred(fakeChar(20, 2, 1));
    expect(rewards[0]).toMatchObject({ refPaid: 0 });
    chars.push({ id: 10, account_id: 1, level: 1, created: 1, lastLogin: new Date(), moneyBank: 0 });
    await R.payReferrer(1);
    expect(rewards[0]).toMatchObject({ refPaid: 1, refChar: 10 });
    expect(chars.find((c) => c.id === 10)!.moneyBank).toBe(2500);
  });

  it('ohne Werber passiert nichts', async () => {
    chars.push({ id: 20, account_id: 2, level: 9, created: 1, lastLogin: new Date(), moneyBank: 0 });
    await R.settleReferred(fakeChar(20, 2, 9));
    expect(rewards).toHaveLength(0);
  });
});
