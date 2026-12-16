import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyTimezone, DEFAULT_TIMEZONE, isValidTimezone, sqlOffset } from '../src/server/core/timezone';

/** TZ 17.12.2026: Server rechnet in islandv_timezone (Standard Europe/Berlin), unabhängig von der VPS-Systemzeit (UTC). */
const before = process.env.TZ;
afterAll(() => {
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
});

describe('Zeitzone des Servers', () => {
  it('Standard Europe/Berlin: 22:54 UTC ist 23:54 (Winter), Sommer +02:00', () => {
    expect(applyTimezone((_n, fb) => fb)).toEqual({ zone: DEFAULT_TIMEZONE, ok: true });
    expect(process.env.TZ).toBe('Europe/Berlin');
    const winter = new Date(Date.UTC(2026, 11, 16, 22, 54));
    expect(winter.getHours()).toBe(23);
    expect(sqlOffset(winter)).toBe('+01:00');
    expect(sqlOffset(new Date(Date.UTC(2026, 6, 1, 12, 0)))).toBe('+02:00');
    // Primetime-Ende 23:00 deutscher Zeit = 22:00 UTC
    const end = new Date(winter);
    end.setHours(23, 0, 0, 0);
    expect(end.toISOString()).toBe('2026-12-16T22:00:00.000Z');
  });
  it('Convar überschreibt; ungültiger Name → Systemzeitzone bleibt', () => {
    expect(applyTimezone(() => 'UTC')).toEqual({ zone: 'UTC', ok: true });
    expect(sqlOffset(new Date(Date.UTC(2026, 11, 16, 22, 54)))).toBe('+00:00');
    expect(isValidTimezone('Mond/Basis')).toBe(false);
    expect(applyTimezone(() => 'Mond/Basis')).toEqual({ zone: 'Mond/Basis', ok: false });
    expect(process.env.TZ).toBe('UTC');
    expect(applyTimezone(() => '')).toEqual({ zone: DEFAULT_TIMEZONE, ok: true });
  });
  it('wird als erstes in main.ts gesetzt; DB-Sitzung bekommt denselben Versatz', () => {
    const main = readFileSync(new URL('../src/server/main.ts', import.meta.url), 'utf8');
    expect(main.match(/^import .*$/m)![0]).toBe("import './core/timezone-init';");
    const db = readFileSync(new URL('../src/server/core/db.ts', import.meta.url), 'utf8');
    expect(db).toContain("conn.query('SET time_zone = ?', [sqlOffset()]");
  });
});
