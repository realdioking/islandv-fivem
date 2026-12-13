import { describe, expect, it } from 'vitest';
import { stateCrossView } from '../src/server/laptop/state-cross';
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
import { hasTabPermission, LAPTOP_TYPES } from '../src/shared/laptop-permissions.js';

/** Gegenseitige Einsicht der Staats-Apps ab Rang 10 – nur Übersicht und Streifen (Betreiberwunsch 12.12.2026) */
type Ch = Parameters<typeof stateCrossView>[0];
const ch = (fractionId: number, fracRank: number, duty = true) => ({ fractionId, fracRank, duty }) as unknown as Ch;

describe('stateCrossView (Server)', () => {
  it('Rang 10+ im Dienst einer Staatsfraktion sieht andere Staatsfraktionen', () => {
    expect(stateCrossView(ch(2, 12), 3)).toBe(true);
    expect(stateCrossView(ch(1, 10), 7)).toBe(true);
    expect(stateCrossView(ch(4, 10), 2)).toBe(true);
  });
  it('nicht unter Rang 10, nicht außer Dienst, nicht eigene Fraktion, keine Gangs/News', () => {
    expect(stateCrossView(ch(2, 9), 3)).toBe(false);
    expect(stateCrossView(ch(2, 12, false), 3)).toBe(false);
    expect(stateCrossView(ch(2, 12), 2)).toBe(false);
    expect(stateCrossView(ch(12, 12), 2)).toBe(false);
    expect(stateCrossView(ch(2, 12), 5)).toBe(false);
  });
});

describe('Tabs in fremden Staats-Apps (UI)', () => {
  it('Übersicht und Streifen ja, alles andere nein', () => {
    expect(hasTabPermission(LAPTOP_TYPES.FIB, 2, 'fibhomeActive', 12)).toBe(true);
    expect(hasTabPermission(LAPTOP_TYPES.FIB, 2, 'streifenActive', 12)).toBe(true);
    expect(hasTabPermission(LAPTOP_TYPES.FIB, 2, 'fibmanageActive', 12)).toBe(false);
    expect(hasTabPermission(LAPTOP_TYPES.FIB, 2, 'searchActive', 12)).toBe(false);
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 1, 'streifenActive', 10)).toBe(true);
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 1, 'streifenActive', 9)).toBe(false);
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 1, 'prisonActive', 12)).toBe(false);
    // Gesamtprüfung 13.12.2026: FIB-Übersicht fremder Apps ab Rang 10 wie der Server (vorher UI ab 9 → leere Übersicht)
    for (const app of [LAPTOP_TYPES.LSMC, LAPTOP_TYPES.LSPD, LAPTOP_TYPES.DRIVING, LAPTOP_TYPES.GOVERMENT, LAPTOP_TYPES.ARMY]) {
      expect(hasTabPermission(app, 3, 'homeActive', 9)).toBe(false);
      expect(hasTabPermission(app, 3, 'homeActive', 10)).toBe(true);
    }
  });
});
