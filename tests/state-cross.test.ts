import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
import { hasTabPermission, LAPTOP_TYPES } from '../src/shared/laptop-permissions.js';

// FRAKRECHTE 16.12.2026: state-cross hängt jetzt an member-rights (lädt Einstellungen mit Convars) – FiveM-Globals vorab
Object.assign(globalThis as Record<string, unknown>, { on: () => undefined, onNet: () => undefined, emitNet: () => undefined, GetConvar: (_n: string, fb: string) => fb });
let SC: typeof import('../src/server/laptop/state-cross');
beforeAll(async () => {
  SC = await import('../src/server/laptop/state-cross');
});
const stateCrossView: typeof SC.stateCrossView = (...a) => SC.stateCrossView(...a);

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

describe('STAATSUEBERSICHT 15.12.2026: FIB ab fib.stateOverviewMinRank, andere nur als Leitung ab Rang 10', () => {
  it('Server: FIB ab Rang 1 (Standard), andere Staatsfraktionen ab 10', () => {
    expect(stateCrossView(ch(3, 1), 2)).toBe(true);
    expect(stateCrossView(ch(3, 1), 4)).toBe(true);
    expect(stateCrossView(ch(3, 0), 2)).toBe(false);
    expect(stateCrossView(ch(3, 5, false), 2)).toBe(false); // außer Dienst
    expect(stateCrossView(ch(2, 9), 7)).toBe(false);
    expect(stateCrossView(ch(6, 9), 4)).toBe(false);
  });
  it('UI: Übersicht der Fremd-Apps für FIB ab dem mitgelieferten Rang, sonst nur ab 10', () => {
    for (const app of [LAPTOP_TYPES.LSMC, LAPTOP_TYPES.LSPD, LAPTOP_TYPES.DRIVING, LAPTOP_TYPES.GOVERMENT, LAPTOP_TYPES.ARMY]) {
      expect(hasTabPermission(app, 3, 'homeActive', 1, false, 10, 1)).toBe(true);
      expect(hasTabPermission(app, 3, 'homeActive', 2, false, 10, 3)).toBe(false);
      expect(hasTabPermission(app, 3, 'manageActive', 1, false, 10, 1)).toBe(false); // nur die Übersicht
    }
    // FRAKRECHTE 16.12.2026: 5. Wert kommt je Spieler vom Server (Recht stateOverview: eigener Rang, sonst 13)
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 7, 'homeActive', 9, false, 10, 13)).toBe(false);
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 7, 'homeActive', 10, false, 10, 10)).toBe(true);
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 7, 'homeActive', 4, false, 10, 4)).toBe(true); // Rang 4 mit Einzelrecht
    expect(hasTabPermission(LAPTOP_TYPES.LSPD, 7, 'homeActive', 10)).toBe(true); // ohne Server-Wert wie bisher ab 10
  });
});
