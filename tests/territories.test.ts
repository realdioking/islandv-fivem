import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Gang-Gebiete mit Schutzgeld (fraction/territories.ts, 12.12.2026). */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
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
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: () => false,
  DeleteEntity: () => undefined,
  CreateObjectNoOffset: () => 1,
  SetEntityRotation: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  GetHashKey: (s: string) => s.length,
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  SetPedAmmo: () => undefined,
  GetPlayerEndpoint: () => '127.0.0.1',
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let territoryRows: Row[] | Error = [];
let logSum = 0;
/** SQL-Ausschnitt, bei dem execute fehlschlägt (Buchungsfehler simulieren) */
let failOn: string | null = null;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `gang_territory`')) {
      if (territoryRows instanceof Error) throw territoryRows;
      return territoryRows as T[];
    }
    if (sql.includes('FROM `log_fraction_money`')) return [{ total: logSum }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (failOn && sql.includes(failOn)) throw new Error('DB weg');
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Frac = import('../src/server/fraction/core').Fraction;
let T: typeof import('../src/server/fraction/territories');
let G: typeof import('../src/server/fraction/gangwar');
let Shop: typeof import('../src/server/economy/shop');
let H: typeof import('../src/server/fraction/heat');
const fr: Record<number, Frac> = {};
let o1: Ch; // Gang 12
let o2: Ch;
let a1: Ch; // Gang 13
let cop: Ch; // SAPD im Dienst
let civ: Ch;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const at = (src: number, x: number, y: number, z: number) => coords.set(src, [x, y, z]);
const LOC = {
  id: 3, name: 'Schrottplatz', pos: { x: 500, y: 500, z: 10 }, distance: 75,
  attacker: { x: 600, y: 500, z: 10, r: 90 }, defender: { x: 400, y: 500, z: 10, r: 270 }, attackerVeh: [], defenderVeh: [],
};
const LOC2 = { ...LOC, id: 4, name: 'Mirror Park', pos: { x: 5000, y: 5000, z: 10 } };
const mkShop = (id: number, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: 'LTD', description: '', x, y, z: 10, r: 0, fill: { x: 0, y: 0, z: 0 }, owningFrac: 0, ownerBusinessId: 0,
  isGunstore: false, shoprobAllowed: true, sellable: false, price: 0, items: new Map(), lastFight: null, blipId: -1, blipSprite: 52, blipColor: 69, ...extra,
});
const minutes = async (n: number) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...(await T.incomeTick()));
  return out;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  G = await import('../src/server/fraction/gangwar');
  T = await import('../src/server/fraction/territories');
  Shop = await import('../src/server/economy/shop');
  H = await import('../src/server/fraction/heat');
  const core = await import('../src/server/fraction/core');
  for (const [id, color] of [[12, 5], [13, 7]] as const)
    fr[id] = { id, name: id === 12 ? 'LCN' : 'Vagos', storage: { x: 0, y: 0, z: 0 }, storageSize: 0, money: 0, blipColor: color, vehColor: id, garageId: 6, inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false, weapons: [] };
  core.setFractions(Object.values(fr), { interactions: [{ x: 1, y: 2, z: 3, fractionID: 12 }, { x: 4, y: 5, z: 6, fractionID: 13 }] });
  G.registerGangwar();
  T.registerTerritories();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'P' + src;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  o1 = mk(1, 12, 0);
  o2 = mk(2, 12, 0);
  a1 = mk(4, 13, 10);
  cop = mk(7, 2, 5);
  cop.duty = true;
  civ = mk(8, 0, 0);
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  territoryRows = [];
  logSum = 0;
  failOn = null;
  G.resetGangwar();
  G.setGangwarLocations([LOC, LOC2]);
  Shop.setShops([mkShop(1, 520, 520), mkShop(2, 700, 500), mkShop(3, 540, 500, { isGunstore: true }), mkShop(4, 560, 500, { shoprobAllowed: false }), mkShop(5, 2000, 2000)]);
  T.resetTerritories();
  H.resetHeatForTests();
  for (const f of Object.values(fr)) Object.assign(f, { money: 0, inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false });
  for (const c of [o1, o2, a1, cop, civ]) {
    c.dead = false;
    c.aduty = false;
    c.cuffed = false;
    c.moneyHand = 0;
    c.player.dimension = 0;
  }
  o2.fractionId = 12;
});

describe('Gebiete und Besitz', () => {
  it('Gebiete = nutzbare Gangwar-Orte, Radius aus der Einstellung (400 m), Läden ohne Waffenladen/Sonderläden', () => {
    expect(T.allTerritories().map((t) => [t.id, t.radius])).toEqual([[3, 400], [4, 400]]);
    const t = T.territoryById(3)!;
    expect(T.shopsIn(t).map((s) => s.id)).toEqual([1, 2]);
    expect(T.territoryValue(t)).toBe(1250 + 2 * 250);
    expect(T.territoryValue(T.territoryById(4)!)).toBe(1250);
    expect(T.territoryAt({ x: 800, y: 500, z: 0 })?.id).toBe(3);
    expect(T.territoryAt({ x: 1000, y: 500, z: 0 })).toBeUndefined();
  });
  it('Gewinner eines Schutzgeld-Kampfs übernimmt das Gebiet am Kampfort; Karte an alle, gespeichert', async () => {
    Shop.setShops([mkShop(9, 200, 0, { owningFrac: 12 })]);
    at(4, 200, 1, 10);
    const started = G.pressF10Shop(a1.player, a1, new Date(2026, 11, 12, 15, 0), () => 0, 0);
    await vi.advanceTimersByTimeAsync(1);
    await started;
    const fight = [...G.shopFights.values()][0]!;
    expect(fight.loc.id).toBe(3);
    fight.attackerPoints = 10;
    fight.restTime = 0;
    emitted.length = 0;
    await G.tickShopFight(fight);
    expect(T.territoryOwner(3)).toBe(13);
    expect(notes(4)).toContain('Ihr kontrolliert jetzt das Gebiet Schrottplatz!');
    const blips = emitted.filter((e) => e.name === 'territory_blips' && e.target === -1);
    expect(blips).toHaveLength(1);
    const payload = JSON.parse(String(blips[0]!.args[0])) as { id: number; color: number; owner: string }[];
    expect(payload).toEqual([
      expect.objectContaining({ id: 3, color: 7, owner: 'Vagos' }),
      expect.objectContaining({ id: 4, color: T.NEUTRAL_BLIP_COLOR, owner: '' }),
    ]);
    expect(executed.some((e) => e.sql.includes('INSERT INTO `gang_territory`') && e.params[0] === 3 && e.params[1] === 13)).toBe(true);
  });
  it('Laden aus der DB; fehlende Tabelle → nur im Speicher, kein Schreibversuch', async () => {
    territoryRows = [{ location_id: 4, fraction_id: 12, since: '2026-12-12 10:00:00' }, { location_id: 3, fraction_id: 1, since: '2026-12-12 10:00:00' }];
    expect(await T.loadTerritories(fakeDb)).toBe(1);
    expect(T.territoryOwner(4)).toBe(12);
    expect(T.territoryOwner(3)).toBe(0); // SAMD ist keine Gang
    territoryRows = new Error("Table 'gang_territory' doesn't exist");
    expect(await T.loadTerritories(fakeDb)).toBe(0);
    executed.length = 0;
    expect(await T.setTerritoryOwner(3, 12)).toBe(true);
    expect(T.territoryOwner(3)).toBe(12);
    expect(executed.filter((e) => e.sql.includes('gang_territory'))).toHaveLength(0);
  });
  it('setTerritoryOwner lehnt Nicht-Gangs ab und meldet keine Änderung', async () => {
    expect(await T.setTerritoryOwner(3, 1)).toBe(false);
    expect(await T.setTerritoryOwner(3, 12)).toBe(true);
    expect(await T.setTerritoryOwner(3, 12)).toBe(false);
    expect(await T.setTerritoryOwner(3, 0)).toBe(true);
    expect(T.territoryOwner(3)).toBe(0);
  });
});

describe('Passives Einkommen', () => {
  it('nach 60 min mit mind. 2 Mitgliedern online: Wert in die Fraktionsbank, Log-Text eindeutig', async () => {
    await T.setTerritoryOwner(3, 12);
    executed.length = 0;
    expect(await minutes(59)).toEqual([]);
    const paid = await minutes(1);
    expect(paid).toEqual([{ territoryId: 3, fractionId: 12, amount: 1750 }]);
    expect(fr[12]!.money).toBe(1750);
    const logRow = executed.find((e) => e.sql.includes('INSERT INTO `log_fraction_money`'))!;
    expect(logRow.params).toEqual([-99, 1750, 1750, 'Gebietsschutzgeld: Schrottplatz', 12]);
    expect(executed.some((e) => e.sql.includes('UPDATE `fraction` SET `money` = ROUND(`money` + ?)'))).toBe(true);
    expect(notes(1).some((t) => t.includes('Schutzgeld aus 1 Gebiet: $ 1750'))).toBe(true);
    expect(T.accruedMs(3)).toBe(0);
  });
  it('zu wenige Mitglieder online oder Admindienst → keine Zeit gesammelt', async () => {
    await T.setTerritoryOwner(3, 12);
    o2.aduty = true;
    expect(await minutes(90)).toEqual([]);
    expect(T.accruedMs(3)).toBe(0);
  });
  it('pausiert, solange um das Gebiet gekämpft wird', async () => {
    await T.setTerritoryOwner(3, 12);
    await minutes(30);
    G.shopFights.set(1, { id: 1, ownerId: 12, attackerId: 13, ownerPoints: 0, attackerPoints: 0, shopId: 1, loc: LOC, restTime: 100, vehicles: [], attackers: new Set(), defenders: new Set() });
    expect(await minutes(60)).toEqual([]);
    expect(T.accruedMs(3)).toBe(30 * 60_000);
    G.shopFights.clear();
    expect((await minutes(30)).map((p) => p.amount)).toEqual([1750]);
  });
  it('Heat-Abschlag: 50 Heat → −25 % (Standard 50 % bei 100 Heat), roundMoney', async () => {
    await T.setTerritoryOwner(3, 12);
    H.addHeat('f:12', 30, { x: 0, y: 0, z: 0 }, Date.now(), () => 0.5);
    expect(T.heatFactor(12)).toBeCloseTo(0.85);
    expect(T.payoutFor(T.territoryById(3)!, 12)).toBe(1488); // 1750 × 0,85 = 1487,5 → 1488
    H.addHeat('f:12', 20, { x: 0, y: 0, z: 0 }, Date.now(), () => 0.5);
    expect((await minutes(60)).map((p) => p.amount)).toEqual([1313]); // 1750 × 0,75 = 1312,5
  });
  it('Besitzwechsel setzt die gesammelte Zeit zurück', async () => {
    await T.setTerritoryOwner(3, 12);
    await minutes(40);
    await T.setTerritoryOwner(3, 13);
    expect(T.accruedMs(3)).toBe(0);
  });
  it('Einnahmen 24 h aus log_fraction_money', async () => {
    logSum = 5250;
    expect(await T.incomeLast24h(12, fakeDb)).toBe(5250);
  });
});

describe('/schutzgeld am Laden', () => {
  it('nur im eigenen Gebiet, Cooldown 2 h je Laden, Heat und Bargeld', async () => {
    at(1, 520, 521, 10);
    expect(T.collectProtection(civ)).toBe('Nur Gangs kassieren Schutzgeld.');
    expect(T.collectProtection(o1, 1_000_000, () => 0.99)).toBe('Dieser Laden liegt nicht in eurem Gebiet.');
    await T.setTerritoryOwner(3, 12);
    at(1, 5000, 5000, 10);
    expect(T.collectProtection(o1, 1_000_000, () => 0.99)).toBe('Du stehst an keinem Laden, der Schutzgeld zahlt.');
    at(1, 540, 501, 10); // Waffenladen zählt nicht
    expect(T.collectProtection(o1, 1_000_000, () => 0.99)).toBe('Du stehst an keinem Laden, der Schutzgeld zahlt.');
    at(1, 520, 521, 10);
    expect(T.collectProtection(o1, 1_000_000, () => 0.99)).toBeNull();
    expect(o1.moneyHand).toBe(750);
    expect(H.heatOf('f:12')).toBe(4);
    expect(to(7, 'heat_hint')).toHaveLength(0); // keine Meldung (Zufall 0,99 ≥ 35 %)
    expect(T.collectProtection(o1, 1_000_000 + 60 * 60_000, () => 0.99)).toBe('Der Laden hat erst gezahlt. Komm in 60 min wieder.');
    expect(T.collectProtection(o1, 1_000_000 + 120 * 60_000, () => 0.99)).toBeNull();
    expect(o1.moneyHand).toBe(1500);
  });
  it('Meldung an SAPD/FIB im Dienst mit Gebiet, Kampf sperrt', async () => {
    await T.setTerritoryOwner(3, 12);
    at(1, 520, 521, 10);
    expect(T.collectProtection(o1, 5_000_000, () => 0)).toBeNull();
    const hint = to(7, 'heat_hint');
    expect(hint).toHaveLength(1);
    expect(Number(hint[0]!.args[0])).toBeGreaterThan(500_000);
    expect(notes(7).some((t) => t.includes('Schutzgelderpressung'))).toBe(true);
    G.shopFights.set(1, { id: 1, ownerId: 12, attackerId: 13, ownerPoints: 0, attackerPoints: 0, shopId: 1, loc: LOC, restTime: 100, vehicles: [], attackers: new Set(), defenders: new Set() });
    at(1, 700, 501, 10);
    expect(T.collectProtection(o1, 5_000_000, () => 0.99)).toBe('Um dieses Gebiet wird gerade gekämpft!');
  });
});

describe('Prüfung 12.12.2026: Gebietswechsel nur durch Beteiligte, Buchung', () => {
  const result = (ownerId: number, attackerId: number, ownerPoints: number, attackerPoints: number) => ({ ownerId, attackerId, ownerPoints, attackerPoints });
  it('(a) Sieger ohne Punkte übernimmt nichts', async () => {
    await T.handleShopFightEnd(3, 12, result(12, 13, 0, 0));
    expect(T.territoryOwner(3)).toBe(0);
    await T.handleShopFightEnd(3, 12, result(12, 13, 3, 0));
    expect(T.territoryOwner(3)).toBe(12);
  });
  it('(b) Gebiet einer unbeteiligten Gang bleibt; neutral oder Kampfpartei → Wechsel', async () => {
    await T.setTerritoryOwner(3, 14);
    await T.handleShopFightEnd(3, 13, result(12, 13, 1, 5));
    expect(T.territoryOwner(3)).toBe(14);
    await T.setTerritoryOwner(3, 12);
    await T.handleShopFightEnd(3, 13, result(12, 13, 1, 5));
    expect(T.territoryOwner(3)).toBe(13);
  });
  it('(c) Ortswahl bevorzugt neutrale Orte oder Orte der Kampfparteien, sonst beliebig', async () => {
    await T.setTerritoryOwner(3, 14);
    expect(G.pickFightLocation([LOC, LOC2], [12, 13], () => 0).id).toBe(4);
    await T.setTerritoryOwner(4, 15);
    expect(G.pickFightLocation([LOC, LOC2], [12, 13], () => 0).id).toBe(3); // Fallback: alle
    await T.setTerritoryOwner(4, 12);
    expect(G.pickFightLocation([LOC, LOC2], [12, 13], () => 0.99).id).toBe(4);
    expect(G.pickFightLocation([LOC, LOC2], [12, 13], () => 0).id).toBe(4);
  });
  it('(d) Kampf Unbeteiligter am Ort pausiert weder Einkommen noch /schutzgeld des Besitzers', async () => {
    await T.setTerritoryOwner(3, 12);
    G.shopFights.set(1, { id: 1, ownerId: 14, attackerId: 13, ownerPoints: 0, attackerPoints: 0, shopId: 1, loc: LOC, restTime: 100, vehicles: [], attackers: new Set(), defenders: new Set() });
    expect(T.fightRunning(T.territoryById(3)!)).toBe(false);
    expect((await minutes(60)).map((p) => p.amount)).toEqual([1750]);
    at(1, 520, 521, 10);
    expect(T.collectProtection(o1, 9_000_000, () => 0.99)).toBeNull();
  });
  it('Kampfende: Gebiet nach Freigabe der Teilnehmer, Kampf am Ort einer dritten Gang ändert nichts', async () => {
    await T.setTerritoryOwner(3, 14);
    await T.setTerritoryOwner(4, 15);
    Shop.setShops([mkShop(9, 200, 0, { owningFrac: 12 })]);
    at(4, 200, 1, 10);
    const started = G.pressF10Shop(a1.player, a1, new Date(2026, 11, 12, 15, 0), () => 0, 0);
    await vi.advanceTimersByTimeAsync(1);
    await started;
    const fight = [...G.shopFights.values()][0]!;
    expect(fight.loc.id).toBe(3); // beide Orte fremd → Fallback
    fight.attackerPoints = 10;
    fight.restTime = 0;
    emitted.length = 0;
    await G.tickShopFight(fight);
    await vi.advanceTimersByTimeAsync(0);
    expect(T.territoryOwner(3)).toBe(14);
    expect(to(4, 'gangwar_zoneRemove')).toHaveLength(1);
  });
  it('Buchung fehlgeschlagen: gesammelte Zeit bleibt, nächster Takt bucht; Log-Fehler nach Buchung → keine Doppelzahlung', async () => {
    await T.setTerritoryOwner(3, 12);
    failOn = 'UPDATE `fraction`';
    expect(await minutes(60)).toEqual([]);
    expect(T.accruedMs(3)).toBe(60 * 60_000);
    expect(fr[12]!.money).toBe(0);
    failOn = null;
    expect((await minutes(1)).map((p) => p.amount)).toEqual([1750]);
    expect(T.accruedMs(3)).toBe(0);
    expect(fr[12]!.money).toBe(1750);
    // Buchung klappt, Log-Eintrag nicht: als gebucht werten
    failOn = 'INSERT INTO `log_fraction_money`';
    expect((await minutes(60)).map((p) => p.amount)).toEqual([1750]);
    expect(T.accruedMs(3)).toBe(0);
    expect(fr[12]!.money).toBe(3500);
    expect(await minutes(1)).toEqual([]);
    expect(fr[12]!.money).toBe(3500);
  });
});
