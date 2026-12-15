import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** CRIME2: Schmuggel See/Luft, Fahrzeugtypprüfung, Army-Radar, Abgabe, faire Fehlschläge (economy/smuggling.ts). */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
const seat = new Map<number, number>();
const nativeType = new Map<number, string>();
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
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: (ped: number) => seat.get(ped) ?? 0,
  GetVehicleType: (ent: number) => nativeType.get(ent) ?? 'automobile',
  source: 0,
});

type Ch = import('../src/server/character/character').Character;
let SM: typeof import('../src/server/economy/smuggling');
let settings: typeof import('../src/server/core/server-settings');
let crook: Ch;
let army: Ch;
let cop: Ch;
let gangster: Ch;

const executed: { sql: string; params: readonly unknown[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly unknown[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};
const events = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => events(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])).text as string);
const smuggleLog = () => executed.filter((e) => e.sql.includes('log_smuggling')).map((e) => e.params[3]);

const SEA = { id: 1, name: 'Hafen → Bucht', kind: 'sea' as const, start: { x: 0, y: 0, z: 1 }, drop: { x: 1000, y: 0, z: 1 }, enabled: true };
const AIR = { id: 2, name: 'Feld → Insel', kind: 'air' as const, start: { x: 5000, y: 5000, z: 40 }, drop: { x: 5000, y: 6000, z: 5 }, enabled: true };
const ZONES = [
  { id: 1, name: 'Küste', x: 500, y: 0, radius: 200, kind: 'sea' as const },
  { id: 2, name: 'Luftraum', x: 5000, y: 5500, radius: 300, kind: 'air' as const },
];

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  SM = await import('../src/server/economy/smuggling');
  settings = await import('../src/server/core/server-settings');
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 710, name: 'Schwarzgeld', weight: 0.01 },
    { itemID: 711, name: 'Schmuggelkiste', weight: 5 },
  ]);
  const V = await import('../src/server/vehicles/vehicle');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty: true, firstname: 'Test', lastname: String(src) });
    chars.characters.set(p.accountId, c);
    return c;
  };
  crook = mk(1, 0);
  army = mk(2, 7);
  cop = mk(3, 2);
  gangster = mk(4, 12);
  const veh = (id: number, entity: number, vehicleType: number, name: string) => {
    const v = new V.IvVehicle({ id, vehicleType, fractionID: 0, vehicleName: name, displayName: name } as unknown as Row);
    v.entity = entity;
    V.addVehicle(v);
  };
  veh(31, 601, 2, 'Dinghy');
  veh(32, 602, 3, 'Frogger');
  veh(33, 603, 0, 'Sultan');
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  SM.resetSmuggling();
  SM.setSmuggleData([{ ...SEA }, { ...AIR }], ZONES);
  settings.resetSettingValues();
  await settings.setSetting(fakeDb, 'smuggling.minArmyOnDuty', 0, 1);
  await settings.setSetting(fakeDb, 'smuggling.minStateOnDuty', 0, 1);
  executed.length = 0;
  for (const c of [crook, gangster]) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.moneyHand = 0;
    c.dead = false;
    c.player.lastServerMove = -1e12; // Gesamtprüfung 13.12.2026: kein Ortswechsel durch den Server
  }
  army.duty = true;
  seat.clear();
  coords.set(1, [0, 2, 1]);
  coords.set(4, [0, 3, 1]);
});

/** Spieler 1 im Fahrzeug `ent` in Schritten von 200 m von x0 nach x1 (y = 0) fahren lassen */
function drive(ent: number, x0: number, x1: number, now: number): number {
  seat.set(1, ent);
  let t = now;
  for (let x = x0; x <= x1; x += 200) {
    coords.set(1, [x, 0, 1]);
    t += 2000;
    SM.tickSmuggling(t);
  }
  return t;
}

describe('Fahrzeug und Radar', () => {
  it('Fahrzeugtyp serverseitig: Register, sonst GetVehicleType; Auto zählt nicht', () => {
    seat.set(1, 601);
    expect(SM.craftOf(crook)).toMatchObject({ kind: 'sea', vehicleId: 31, type: 2 });
    seat.set(1, 602);
    expect(SM.craftOf(crook)).toMatchObject({ kind: 'air', vehicleId: 32, type: 3 });
    seat.set(1, 603);
    expect(SM.craftOf(crook)).toBeNull();
    seat.set(1, 699);
    nativeType.set(699, 'plane');
    expect(SM.craftOf(crook)).toMatchObject({ kind: 'air', vehicleId: 0, type: 4 });
    seat.clear();
    expect(SM.craftOf(crook)).toBeNull();
  });
  it('Zonen: Luft erst über der Mindesthöhe (tief = unsichtbar), Art muss passen', () => {
    const air = { kind: 'air' as const, vehicleId: 1, label: 'x', type: 3 };
    const sea = { kind: 'sea' as const, vehicleId: 1, label: 'x', type: 2 };
    expect(SM.detectingZone(air, { x: 5000, y: 5500, z: 40 })).toBeUndefined();
    expect(SM.detectingZone(air, { x: 5000, y: 5500, z: 200 })?.id).toBe(2);
    expect(SM.detectingZone(sea, { x: 5000, y: 5500, z: 0 })).toBeUndefined();
    expect(SM.detectingZone(sea, { x: 450, y: 0, z: 0 })?.id).toBe(1);
  });
});

describe('Start', () => {
  it('Kiste, Wegpunkt zum Ziel, Abklingzeit je Spieler und Fraktion', () => {
    const r = SM.startSmuggle(crook, 1000);
    expect(r.ok).toBe(true);
    expect(crook.inv.getItemAmount(711)).toBe(1);
    expect(events(1, 'player_setwaypoint')[0]!.args).toEqual([1000, 0]);
    expect(SM.startSmuggle(crook, 2000).text).toContain('schon eine Lieferung');
    SM.endSmuggle(crook, 'cancelled');
    expect(SM.startSmuggle(crook, 3000).text).toContain('wieder schmuggeln');
    expect(SM.startSmuggle(gangster, 3000).ok).toBe(true);
    SM.endSmuggle(gangster, 'cancelled');
    const other = gangster;
    other.fractionId = 12;
    expect(SM.smuggleBlocker(other, SEA, 4000)).toMatch(/wieder schmuggeln|Fraktion/);
  });
  it('Staatsfraktionen schmuggeln nicht; Mindestzahl Army/Staat im Dienst', async () => {
    expect(SM.smuggleBlocker(cop, SEA)).toContain('Staats');
    await settings.setSetting(fakeDb, 'smuggling.minArmyOnDuty', 2, 1);
    expect(SM.smuggleBlocker(crook, SEA)).toContain('Army');
    await settings.setSetting(fakeDb, 'smuggling.minArmyOnDuty', 1, 1);
    await settings.setSetting(fakeDb, 'smuggling.minStateOnDuty', 3, 1);
    expect(SM.smuggleBlocker(crook, SEA)).toContain('Beamte');
    await settings.setSetting(fakeDb, 'smuggling.minStateOnDuty', 2, 1);
    expect(SM.smuggleBlocker(crook, SEA)).toBeNull();
  });
  it('nur am Startpunkt', () => {
    coords.set(1, [300, 300, 1]);
    expect(SM.startSmuggle(crook).text).toContain('keine Ware');
    expect(crook.inv.getItemAmount(711)).toBe(0);
  });
});

describe('Lieferung', () => {
  it('Boot bis ins Ziel: Kiste weg, Belohnung als Schwarzgeld, Army-Ortung in der Zone', () => {
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(crook.inv.getItemAmount(711)).toBe(0);
    expect(crook.inv.getItemAmount(710)).toBe(100); // 10.000 $ in 100-$-Bündeln
    expect(smuggleLog()).toEqual(['started', 'delivered']);
    const marks = events(2, 'radar_mark');
    expect(marks.length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(String(marks[0]!.args[0]))).toMatchObject({ 1: 31, 2: 'Radar: unbekanntes Boot' });
    expect(notes(2).some((t) => t.includes('Küste'))).toBe(true);
    expect(events(2, 'radar_unmark').length).toBeGreaterThanOrEqual(1);
  });
  it('HEAT2 (14.12.2026): Heat je erfolgreicher Lieferung am Abgabepunkt, gescheiterte Fahrt ohne Heat', async () => {
    const H = await import('../src/server/fraction/heat');
    H.resetHeatForTests();
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(H.heatOf('c:100')).toBe(H.HEAT.smugglingDelivery);
    expect(H.heatEntry('c:100')!.activity).toBe('smuggling');
    expect(H.heatEntry('c:100')!.pos).toEqual(SEA.drop);
    H.resetHeatForTests();
    SM.startSmuggle(gangster, 10 * 3_600_000);
    SM.endSmuggle(gangster, 'cancelled');
    expect(H.heatOf('f:12')).toBe(0);
  });
  it('Army außer Dienst bekommt keine Ortung', () => {
    army.duty = false;
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(events(2, 'radar_mark')).toHaveLength(0);
  });
  it('DIRTYONLY 15.12.2026: Belohnung nur als Schwarzgeld (100 Bündel = 10.000 $), kein Bargeld', () => {
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(crook.moneyHand).toBe(0);
    expect(crook.inv.getItemAmount(710)).toBe(100);
    expect(notes(1).at(-1)).toContain('100× Schwarzgeld (Wert 10.000 $)');
  });
  it('mit dem Auto ans Ziel zählt nicht (zu wenig Strecke im Boot), Hinweis nur einmal', () => {
    SM.startSmuggle(crook, 0);
    let t = drive(603, 0, 800, 0); // Auto
    t = drive(601, 1000, 1000, t); // im Boot im Ziel
    SM.tickSmuggling(t + 2000);
    expect(SM.activeSmuggle(100)).toBeDefined();
    expect(notes(1).filter((n) => n.includes('zu wenig')).length).toBe(1);
  });
  it('Kiste beschlagnahmt/weg → gescheitert, ohne Strafe außer Abklingzeit', () => {
    SM.startSmuggle(crook, 0);
    crook.inv.takeItem(711, 1);
    SM.tickSmuggling(2000);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(smuggleLog()).toEqual(['started', 'lost']);
    expect(crook.moneyHand).toBe(0);
  });
  it('Zeitlimit und Tod: Kiste verschwindet', () => {
    SM.startSmuggle(crook, 0);
    SM.tickSmuggling(41 * 60_000);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(crook.inv.getItemAmount(711)).toBe(0);
    SM.resetSmuggling();
    SM.setSmuggleData([{ ...SEA }], ZONES);
    SM.startSmuggle(crook, 0);
    expect(SM.endSmuggle(crook, 'dead')).toBe(true);
    expect(crook.inv.getItemAmount(711)).toBe(0);
    expect(smuggleLog().at(-1)).toBe('dead');
  });
  it('Luftroute: tief fliegen bleibt unentdeckt, Abgabe im Heli', () => {
    coords.set(1, [5000, 5002, 40]);
    expect(SM.startSmuggle(crook, 0).ok).toBe(true);
    seat.set(1, 602);
    let t = 0;
    for (let y = 5000; y <= 6000; y += 200) {
      coords.set(1, [5000, y, 30]);
      SM.tickSmuggling((t += 2000));
    }
    expect(events(2, 'radar_mark')).toHaveLength(0);
    expect(crook.inv.getItemAmount(710)).toBe(150);
  });
});

describe('Gesamtprüfung 13.12.2026', () => {
  const acLog = () => executed.filter((e) => e.sql.includes('log_anticheat')).map((e) => String(e.params[2]));

  it('Sprung ohne Ortswechsel durch den Server: Lieferung ungültig, log_anticheat, keine Belohnung (kein Strike/Bann)', () => {
    SM.startSmuggle(crook, 0);
    let t = drive(601, 0, 400, 0);
    coords.set(1, [990, 0, 1]); // 590 m in 2 s (erlaubt 200 m/s · 2 s + 25 m = 425 m)
    SM.tickSmuggling((t += 2000));
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(smuggleLog()).toEqual(['started', 'invalid']);
    expect(acLog()).toHaveLength(1);
    expect(acLog()[0]).toContain('Schmuggel Route 1');
    expect(crook.inv.getItemAmount(711)).toBe(0);
    expect(crook.inv.getItemAmount(710)).toBe(0);
    expect(crook.moneyHand).toBe(0);
    expect(notes(1).at(-1)).toContain('unplausible Bewegung');
    SM.tickSmuggling(t + 2000); // nichts mehr auszuzahlen
    expect(crook.inv.getItemAmount(710)).toBe(0);
  });

  it('Ortswechsel durch den Server (Teleport/Einsetzen): kein Cheat, aber keine Anrechnung', () => {
    SM.startSmuggle(crook, 0);
    let t = drive(601, 0, 200, 0);
    crook.player.lastServerMove = t + 1000; // Server versetzt den Spieler
    coords.set(1, [1000, 0, 1]);
    SM.tickSmuggling((t += 2000));
    expect(SM.activeSmuggle(100)).toBeDefined(); // nicht ungültig …
    expect(acLog()).toHaveLength(0);
    expect(notes(1).some((n) => n.includes('zu wenig'))).toBe(true); // … aber der Sprung zählt nicht als Strecke
  });

  it('Fortschritt = Annäherung ans Ziel: Hin- und Herfahren im Boot zählt nicht mehrfach', () => {
    SM.startSmuggle(crook, 0);
    let t = 0;
    for (const x of [0, 200, 400, 200, 0, 200, 400, 200, 0, 200, 400]) {
      seat.set(1, 601);
      coords.set(1, [x, 0, 1]);
      SM.tickSmuggling((t += 2000));
    }
    // Rest im Auto, dann im Boot im Ziel: angerechnet nur 400 m (Bestnähe), nötig 50 % von (1000 − 30) m
    t = drive(603, 600, 1000, t);
    t = drive(601, 1000, 1000, t);
    expect(SM.activeSmuggle(100)).toBeDefined();
    expect(notes(1).some((n) => n.includes('zu wenig'))).toBe(true);
    expect(crook.inv.getItemAmount(710)).toBe(0);
  });

  it('Mindestanteil 100 % ist erreichbar (bezogen auf den Weg bis zum Abgaberadius)', async () => {
    await settings.setSetting(fakeDb, 'smuggling.minCraftSharePercent', 100, 1);
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(smuggleLog().at(-1)).toBe('delivered');
  });

  it('weitergegebene Kiste: Empfänger mit eigenem Auftrag scheitert (alle Kisten weg), Geber verliert seine Kiste', () => {
    SM.startSmuggle(crook, 0);
    expect(SM.startSmuggle(gangster, 0).ok).toBe(true);
    gangster.inv.takeItem(711, 1);
    crook.inv.addBackpackItem(711, 1); // Übergabe
    SM.tickSmuggling(2000);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(SM.activeSmuggle(400)).toBeUndefined();
    expect(crook.inv.getItemAmount(711) + crook.inv.getBackpackItemAmount(711)).toBe(0);
    expect(notes(1).at(-1)).toContain('fremde Schmuggelkiste');
    // nach Beschlagnahme einer der beiden Kisten läuft nichts mehr weiter, keine Belohnung
    seat.set(1, 601);
    drive(601, 0, 1000, 2000);
    expect(crook.inv.getItemAmount(710)).toBe(0);
  });

  it('DIRTYONLY 15.12.2026: krummer Betrag kaufmännisch auf volle Bündel (10.050 $ → 101 Bündel), kein Bargeld', async () => {
    await settings.setSetting(fakeDb, 'smuggling.rewardSea', 10_050, 1);
    SM.startSmuggle(crook, 0);
    drive(601, 0, 1000, 0);
    expect(crook.inv.getItemAmount(710)).toBe(101);
    expect(crook.moneyHand).toBe(0);
    expect(executed.find((e) => e.sql.includes('log_smuggling') && e.params[3] === 'delivered')!.params[4]).toBe(10_100);
    expect(notes(1).at(-1)).toContain('101× Schwarzgeld (Wert 10.100 $)');
  });

  it('Login-Aufräumen: alter Auftrag desselben Charakters (Neu-Einloggen vor dem Takt) endet, Kisten verfallen', async () => {
    SM.startSmuggle(crook, 0);
    const chars = await import('../src/server/character/character');
    const again = new chars.Character(crook.player, crook.accountId, crook.characterId);
    Object.assign(again, { loaded: true, online: true, fractionId: 0 });
    again.inv.addItem(711, 1); // aus der DB geladene Kiste
    SM.cleanupSmuggleOnLogin(again);
    expect(SM.activeSmuggle(100)).toBeUndefined();
    expect(smuggleLog().at(-1)).toBe('left');
    expect(again.inv.getItemAmount(711)).toBe(0);
    // ohne Auftrag: Kiste verfällt wie bisher; mit laufendem eigenem Auftrag bleibt sie
    again.inv.addBackpackItem(711, 1);
    SM.cleanupSmuggleOnLogin(again);
    expect(again.inv.getBackpackItemAmount(711)).toBe(0);
    chars.characters.set(crook.accountId, crook);
  });

  it('Start mit herumliegender fremder Kiste: sie verfällt, der neue Auftrag läuft mit genau einer Kiste', () => {
    crook.inv.addBackpackItem(711, 1);
    expect(SM.startSmuggle(crook, 0).ok).toBe(true);
    expect(crook.inv.getItemAmount(711) + crook.inv.getBackpackItemAmount(711)).toBe(1);
    SM.tickSmuggling(2000);
    expect(SM.activeSmuggle(100)).toBeDefined();
  });
});
