import { describe, expect, it } from 'vitest';
import { formatGermanDate } from '../src/shared/datetime';

describe('formatGermanDate (Geburtstag ohne Uhrzeit, 12.12.2026)', () => {
  it('schneidet die Uhrzeit ab, egal in welchem Format das Datum kommt', () => {
    expect(formatGermanDate('2000-12-12 00:00:00')).toBe('12.12.2000');
    expect(formatGermanDate('1995-03-07')).toBe('07.03.1995');
    expect(formatGermanDate('12.12.2000 00:00:00')).toBe('12.12.2000');
    expect(formatGermanDate('7.3.1995')).toBe('07.03.1995');
    expect(formatGermanDate(new Date(1990, 0, 5, 13, 30))).toBe('05.01.1990');
    expect(formatGermanDate('unbekannt')).toBe('unbekannt');
  });
});
