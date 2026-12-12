import { describe, expect, it } from 'vitest';
import { arg, parseAmount, parseArgs, tryParseAmount, ValidationError } from '../src/shared/validation';
import { RateLimiter } from '../src/shared/ratelimit';
import { parseIdentifiers, primaryLicense } from '../src/shared/identity';

describe('parseAmount – schließt die Geld-Exploits SEC-01..SEC-07', () => {
  it.each([-1, -0.01, 0, NaN, Infinity, -Infinity, '', 'abc', null, undefined, {}, 2_000_000_000])('lehnt %s ab', (v) => {
    expect(() => parseAmount(v)).toThrow(ValidationError);
  });
  it('akzeptiert positive Beträge und rundet kaufmännisch auf ganze Dollar (Phase 3)', () => {
    expect(parseAmount(10)).toBe(10);
    expect(parseAmount('25.5')).toBe(26);
    expect(parseAmount('25.49')).toBe(25);
    expect(parseAmount('25.555', { decimals: 2 })).toBe(25.56);
    expect(tryParseAmount('0.3')).toBeNull();
  });
  it('unterstützt ganzzahlige Mengen', () => {
    expect(parseAmount(3, { integer: true })).toBe(3);
    expect(tryParseAmount(2.5, { integer: true })).toBeNull();
  });
});

describe('parseArgs', () => {
  it('validiert Argumentlisten', () => {
    const [id, amount, text] = parseArgs([arg.int(1), arg.amount(), arg.str(10)] as const, [5, '12.5', 'hallo']);
    expect([id, amount, text]).toEqual([5, 13, 'hallo']);
  });
  it('meldet das fehlerhafte Argument', () => {
    expect(() => parseArgs([arg.int(), arg.amount()] as const, [1, -5])).toThrow(/Argument 2/);
  });
  it('setzt Standardwerte bei optionalen Argumenten', () => {
    const [s] = parseArgs([arg.optional(arg.str(), '')] as const, []);
    expect(s).toBe('');
  });
  it('parst JSON vom UI', () => {
    const [o] = parseArgs([arg.json<{ a: number }>()] as const, ['{"a":1}']);
    expect(o.a).toBe(1);
  });
});

describe('RateLimiter', () => {
  it('begrenzt Aufrufe und füllt wieder auf', () => {
    let t = 0;
    const rl = new RateLimiter(2, 1, () => t);
    expect(rl.take('p1')).toBe(true);
    expect(rl.take('p1')).toBe(true);
    expect(rl.take('p1')).toBe(false);
    t = 1000;
    expect(rl.take('p1')).toBe(true);
  });
});

describe('Identifier', () => {
  it('zerlegt FiveM-Identifier und bevorzugt license2', () => {
    const ids = parseIdentifiers(['license:aaa', 'license2:bbb', 'discord:123', 'ip:1.2.3.4']);
    expect(ids.discord).toBe('123');
    expect(primaryLicense(ids)).toBe('license2:bbb');
    expect(primaryLicense(parseIdentifiers(['license:aaa']))).toBe('license:aaa');
    expect(primaryLicense(parseIdentifiers(['discord:1']))).toBeNull();
  });
});
