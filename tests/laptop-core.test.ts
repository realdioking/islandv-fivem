import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop-Kern. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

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
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `business`')) return [{ name: 'Bennys' }] as unknown as T[];
    return [];
  },
  async execute(_sql: string, _params: readonly SqlParam[] = []) {
    return { affectedRows: 1, insertId: 1 };
  },
};
type Ch = import('../src/server/character/character').Character;
let c: Ch;
let L: typeof import('../src/server/laptop/core');
const to = (name: string) => emitted.filter((e) => e.target === 1 && e.name === name);
const call = async (name: string, ...args: unknown[]) => {
  (g as { source: number }).source = 1;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const pages = (admin = 0) => L.laptopApps(c, admin).map((a) => a.appName);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const F = await import('../src/server/fraction/core');
  F.setFractions([{ id: 12, name: 'LCN' } as never]);
  L = await import('../src/server/laptop/core');
  L.registerLaptopCore();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  c = new chars.Character(p, 10, 100);
  c.loaded = true;
  chars.characters.set(10, c);
});
beforeEach(() => {
  emitted.length = 0;
  c.fractionId = 0;
  c.fracRank = 0;
  c.duty = false;
  c.fmedic = false;
  c.specialduty = false;
  c.inBusiness = false;
});

describe('App-Liste (Laptop.getData)', () => {
  it('ohne Laptop-Item nur Support ab Admin 4', () => {
    expect(pages(0)).toEqual([]);
    expect(pages(4)).toEqual(['Support Computer']);
  });
  it('Zivilist mit Laptop: E-Mail, Fahrzeuge, Marktplatz (12.12.2026); Gifts ab Admin 7', () => {
    c.inv.addItem(3, 1);
    expect(pages(0)).toEqual(['E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'Auftragsbrett', 'IslaPic']); // Auftragsbrett: Zivilisten per Einstellung (Standard an, CRIME1)
    expect(pages(7)).toEqual(['Support Computer', 'E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'Auftragsbrett', 'IslaPic', 'GIFTS']);
  });
  it('FIB im Dienst bekommt SAMD, SAPD, FIB, DMV, GOV, Army, Special erst ab Rang 10', () => {
    c.fractionId = 3;
    c.duty = true;
    // TABLETAPPS 15.12.2026: Streifen, Einsatz und Akten sind eigene Apps (laptop/service-apps.ts)
    expect(pages()).toEqual(['SAMD', 'SAPD', 'FIB', 'DMV', 'GOV', 'U.S.ARMY', 'Streifen', 'Einsatz', 'Akten', 'E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'IslaPic']);
    c.fracRank = 10;
    expect(pages()).toContain('Special Units');
    c.duty = false;
    expect(pages()).toEqual(['E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'IslaPic']);
  });
  it('BUG-79: GOV- und Army-Leitung sehen beide Seiten, U.S.ARMY öffnet ARMY', () => {
    c.duty = true;
    for (const f of [6, 7]) {
      c.fractionId = f;
      c.fracRank = 1; // 13.12.2026: eigene App in jedem Rang, fremde erst ab Rang 12
      expect(pages()).toContain(f === 6 ? 'GOV' : 'U.S.ARMY');
      expect(pages()).not.toContain(f === 6 ? 'U.S.ARMY' : 'GOV');
      c.fracRank = 9;
      expect(pages()).not.toContain(f === 6 ? 'U.S.ARMY' : 'GOV');
      c.fracRank = 12;
      const apps = L.laptopApps(c, 0);
      expect(apps.find((a) => a.appName === 'GOV')).toMatchObject({ page: 'GOVERMENT' });
      expect(apps.find((a) => a.appName === 'U.S.ARMY')).toMatchObject({ page: 'ARMY' });
    }
  });
  it('Staatsleitung ab Rang 10 im Dienst sieht die Apps aller anderen Staatsfraktionen (12.12.2026)', () => {
    c.duty = true;
    c.fractionId = 2;
    c.fracRank = 9;
    expect(pages()).not.toContain('FIB');
    c.fracRank = 10;
    expect(pages()).toEqual(expect.arrayContaining(['SAMD', 'SAPD', 'FIB', 'DMV', 'GOV', 'U.S.ARMY']));
    c.fractionId = 1; // SAMD-Leitung
    expect(pages()).toEqual(expect.arrayContaining(['SAMD', 'SAPD', 'FIB', 'DMV', 'GOV', 'U.S.ARMY']));
    c.duty = false;
    expect(pages()).not.toContain('FIB');
    c.fractionId = 12; // Gang
    c.duty = true;
    expect(pages()).not.toContain('SAPD');
    c.fractionId = 0;
    c.fracRank = 0;
  });
  it('BUG-75: SAMD für fmedic nur in Staatsfraktionen 2–10', () => {
    c.duty = true;
    c.fmedic = true;
    c.fractionId = 2;
    expect(pages()).toContain('SAMD');
    c.fractionId = 12;
    expect(pages()).toEqual(['LCN', 'E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'Auftragsbrett', 'IslaPic']);
    expect(L.laptopApps(c, 0)[0]).toMatchObject({ page: 'DARKNET', icon: 'LCN.svg' });
  });
});

describe('F3 und Fraktions-Info', () => {
  it('öffnet mit Business-App, meldet Fraktion', async () => {
    c.inBusiness = true;
    c.businessId = 5;
    await call('press_f3');
    expect(JSON.parse(String(to('window_show')[0]!.args[1])).map((a: { appName: string }) => a.appName)).toEqual(['Bennys', 'E-Mail', 'Fahrzeuge', 'Marktplatz', 'Justiz', 'Auftragsbrett', 'IslaPic']);
    await call('laptop_getUserFractionID');
    // 4./5. Wert: Rangschwelle Suspendieren bzw. Staatsübersicht – FRAKRECHTE 16.12.2026 je Betrachter (core.ts uiRankGate):
    // ohne Fraktion kein Recht ⇒ unerreichbar (13)
    expect(to('laptop_setUserFractionID')[0]!.args).toEqual([-1, 0, false, 13, 13]);
  });
});
