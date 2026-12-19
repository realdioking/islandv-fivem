import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-02d Gangwar – Dealer-Erpressung und Schutzgeld. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const created: { model: number; z: number; obj: number }[] = [];
const rotated = new Map<number, number>();
let nextObj = 1000;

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
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  CreateObjectNoOffset: (model: number, _x: number, _y: number, z: number) => {
    const obj = nextObj++;
    created.push({ model, z, obj });
    return obj;
  },
  SetEntityRotation: (e: number, pitch: number) => rotated.set(e, pitch),
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
Object.assign(g, {
  GetHashKey: (s: string) => s.length,
  CreateVehicleServerSetter: (_h: number, _t: string, x: number, y: number, z: number) => {
    const v = nextObj++;
    coords.set(v, [x, y, z]);
    return v;
  },
  SetEntityRoutingBucket: (e: number, b: number) => buckets.set(-e, b),
  SetVehicleColours: () => undefined,
  SetVehicleNumberPlateText: () => undefined,
  RemoveAllPedWeapons: (ped: number) => weaponsOf.set(ped, []),
  GiveWeaponToPed: (ped: number, hash: number, ammo: number) => weaponsOf.set(ped, [...(weaponsOf.get(ped) ?? []), [hash, ammo]]),
  SetCurrentPedWeapon: () => undefined,
  SetPedAmmo: () => undefined,
  GetPlayerEndpoint: () => '127.0.0.1',
});
const weaponsOf = new Map<number, [number, number][]>();
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `dealer` '))
      return [
        { id: 2, x: 0, y: 0, z: 0, r: 0, ped: '', owningFractionID: 12, lastFight: null, nextRotation: null, ignoreRotation: 1 },
        { id: 4, x: 1000, y: 0, z: 0, r: 0, ped: '', owningFractionID: 12, lastFight: new Date(), nextRotation: null, ignoreRotation: 1 },
      ] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Frac = import('../src/server/fraction/core').Fraction;
let G: typeof import('../src/server/fraction/gangwar');
let Shop: typeof import('../src/server/economy/shop');
let D: typeof import('../src/server/fraction/drug-dealer');
let W: typeof import('../src/server/weapons/index');
const fr: Record<number, Frac> = {};
let o1: Ch; // Verteidiger 12
let o2: Ch;
let o3: Ch;
let a1: Ch; // Angreifer 13
let a2: Ch;
let a3: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const at = (src: number, x: number, y: number, z: number) => coords.set(src, [x, y, z]);
const AFTERNOON = new Date(2026, 11, 12, 15, 0, 0);
const LOC = {
  id: 3, name: 'Schrottplatz', pos: { x: 500, y: 500, z: 10 }, distance: 75,
  attacker: { x: 600, y: 500, z: 10, r: 90 }, defender: { x: 400, y: 500, z: 10, r: 270 },
  attackerVeh: [{ x: 610, y: 500, z: 10, r: 0 }], defenderVeh: [{ x: 410, y: 500, z: 10, r: 0 }, { x: 415, y: 500, z: 10, r: 0 }],
};
const mkShop = () => ({
  id: 9, name: 'LTD', description: 'Grove', x: 200, y: 0, z: 0, r: 0, fill: { x: 0, y: 0, z: 0 }, owningFrac: 12, ownerBusinessId: 0,
  isGunstore: false, shoprobAllowed: true, sellable: false, price: 0, items: new Map(), lastFight: null, blipId: -1, blipSprite: 52, blipColor: 69,
});

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  G = await import('../src/server/fraction/gangwar');
  Shop = await import('../src/server/economy/shop');
  D = await import('../src/server/fraction/drug-dealer');
  W = await import('../src/server/weapons/index');
  const core = await import('../src/server/fraction/core');
  for (const [id, color] of [[12, 5], [13, 7]] as const)
    fr[id] = { id, name: id === 12 ? 'LCN' : 'Vagos', storage: { x: 0, y: 0, z: 0 }, storageSize: 0, money: 0, blipColor: color, vehColor: id, garageId: 6, inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false, weapons: [] };
  core.setFractions(Object.values(fr), { interactions: [{ x: 1, y: 2, z: 3, fractionID: 12 }, { x: 4, y: 5, z: 6, fractionID: 13 }] });
  await D.loadDrugDealers(fakeDb, AFTERNOON, () => 0.5);
  G.registerGangwar();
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
  o1 = mk(1, 12, 10);
  o2 = mk(2, 12, 0);
  o3 = mk(3, 12, 0);
  a1 = mk(4, 13, 10);
  a2 = mk(5, 13, 0);
  a3 = mk(6, 13, 0);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  G.resetGangwar();
  G.setGangwarLocations([LOC]);
  Shop.setShops([mkShop()]);
  for (const f of Object.values(fr)) Object.assign(f, { inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false });
  for (const c of [o1, o2, o3, a1, a2, a3]) {
    c.fracFight = false;
    c.dead = false;
    c.aduty = false;
    c.cuffed = false;
    c.player.dimension = 0;
  }
  const d2 = D.dealerById(2)!;
  d2.owningFractionId = 12;
  d2.allowFight = true;
});

describe('Dealer-Erpressung', () => {
  // 19.12.2026 (Betreiber): Gangwar 11–50; Bad-Fraktionen um Drogen-Dealer, Waffenfraktionen nur um den Waffendealer
  it('Waffenfraktion (auch ID 41–50) greift keinen Drogen-Dealer an', () => {
    at(4, 0, 1, 0);
    a1.fractionId = 45;
    try {
      expect(G.pressF10Dealer(a1.player, a1, AFTERNOON)).toBe(true);
      expect(notes(4).at(-1)).toBe('Um diesen Dealer kämpft ihr nicht – Bad-Fraktionen um Drogen-Dealer, Waffenfraktionen um den Waffendealer.');
      expect(G.dealerFights.size).toBe(0);
      a1.fractionId = 51;
      expect(G.pressF10Dealer(a1.player, a1, AFTERNOON)).toBe(false);
    } finally {
      a1.fractionId = 13;
    }
  });
  it('Prüfungen in Bestandsreihenfolge', () => {
    at(4, 0, 1, 0);
    a1.fracRank = 9;
    expect(G.pressF10Dealer(a1.player, a1, AFTERNOON)).toBe(false);
    a1.fracRank = 10;
    G.pressF10Dealer(a1.player, a1, new Date(2026, 11, 12, 12, 45));
    expect(notes(4)).toContain('Der Dealer kann derzeit nicht erpresst werden!');
    at(4, 1000, 1, 0); // Dealer 4: letzter Kampf heute
    G.pressF10Dealer(a1.player, a1, AFTERNOON);
    expect(notes(4)).toContain('Der Dealer kann noch nicht erpresst werden!');
    at(4, 0, 1, 0);
    fr[12]!.gangwarDefendCooldown = true;
    G.pressF10Dealer(a1.player, a1, AFTERNOON);
    expect(notes(4)).toContain('Die Gegenpartei kann derzeit nicht angegriffen werden!');
    fr[12]!.gangwarDefendCooldown = false;
    fr[13]!.inGangwar = true;
    G.pressF10Dealer(a1.player, a1, AFTERNOON);
    expect(notes(4)).toContain('Es wird bereits um den Dealer gekämpft!');
    expect(G.dealerFights.size).toBe(0);
  });
  it('Kampf: Vorbereitung, ab 2 Anwesenden Punkte, Ende setzt beide Fraktionen frei (BUG-103), Besitz wechselt', async () => {
    at(4, 0, 1, 0);
    expect(G.pressF10Dealer(a1.player, a1, AFTERNOON)).toBe(true);
    expect(notes(4)).toContain('Du hast den Dealer gestartet!');
    expect(to(2, 'player_blips')[0]!.args).toEqual([0, 0, 'Dealer Erpressung', 0]);
    expect(fr[12]).toMatchObject({ inGangwar: true, gangwarDefendCooldown: true });
    expect(fr[13]).toMatchObject({ inGangwar: true, gangwarAttackCooldown: true });
    const [key, fight] = [...G.dealerFights.entries()][0]!;
    for (const s of [4, 5]) at(s, 10, 0, 0);
    at(1, 10, 0, 0); // nur ein Verteidiger
    at(2, 5000, 0, 0);
    at(3, 5000, 0, 0);
    for (let i = 0; i < 361; i++) await G.tickDealerFight(key, fight);
    expect(fight.attackerPoints).toBe(0);
    await G.tickDealerFight(key, fight);
    expect(fight.attackerPoints).toBe(1);
    expect(fight.ownerPoints).toBe(0);
    fight.restTime = 0;
    await G.tickDealerFight(key, fight);
    expect(G.dealerFights.size).toBe(0);
    expect(fr[12]!.inGangwar).toBe(false);
    expect(fr[13]!.inGangwar).toBe(false);
    expect(D.dealerById(2)!.owningFractionId).toBe(13);
    expect(notes(5)).toContain('Ihr bekommt nun das Schutzgeld für den Dealer!');
    expect(notes(2)).toContain('Ihr habt den Dealer nicht verteidigen können!');
    expect(executed.some((e) => e.sql.includes('UPDATE `dealer` SET `owningFractionID`') && e.params[0] === 13)).toBe(true);
    expect(G.dealerAllowFight(D.dealerById(2)!)).toBe(false);
    vi.advanceTimersByTime(180 * 60_000);
    expect(fr[13]!.gangwarAttackCooldown).toBe(false);
  });
  it('Gleichstand: Verteidiger behält, Texte passend (BUG-104)', async () => {
    at(4, 0, 1, 0);
    G.pressF10Dealer(a1.player, a1, AFTERNOON);
    const [key, fight] = [...G.dealerFights.entries()][0]!;
    fight.restTime = 0;
    await G.tickDealerFight(key, fight);
    expect(D.dealerById(2)!.owningFractionId).toBe(12);
    expect(notes(1)).toContain('Ihr habt den Dealer verteidigt!');
    expect(notes(4)).toContain('Ihr habt den Dealer nicht übernehmen können!!');
  });
});

describe('Phase 3: Razzia des Staats und neutrale Händler', () => {
  let H: typeof import('../src/server/fraction/heat');
  let DC: typeof import('../src/server/fraction/dealer-closure');
  const cops: Ch[] = [];
  beforeAll(async () => {
    H = await import('../src/server/fraction/heat');
    DC = await import('../src/server/fraction/dealer-closure');
    const chars = await import('../src/server/character/character');
    const { players } = await import('../src/server/core/player');
    for (const src of [7, 8, 9, 10]) {
      const p = players.get(src);
      p.accountId = src * 10;
      const c = new chars.Character(p, p.accountId, src * 100);
      Object.assign(c, { firstname: 'Cop' + src, lastname: 'Test', loaded: true, online: true, fractionId: src === 10 ? 3 : 2, fracRank: 5, duty: true });
      chars.characters.set(p.accountId, c);
      cops.push(c);
    }
  });
  beforeEach(() => {
    H.resetHeatForTests();
    DC.resetDealerClosures();
    for (const c of cops) {
      c.duty = true;
      c.fracRank = 5;
      c.dead = false;
      c.aduty = false;
      c.specialduty = false;
    }
    cops[3]!.fractionId = 3;
  });
  const startRaid = () => {
    at(7, 0, 1, 0);
    return G.pressF10Raid(cops[0]!.player, cops[0]!, AFTERNOON);
  };
  it('Prüfungen: Rang, genug Beamte im Dienst, nur Händler mit Besitzer; Gangs lösen keine Razzia aus', async () => {
    at(4, 0, 1, 0);
    expect(G.pressF10Raid(a1.player, a1, AFTERNOON)).toBe(false);
    cops[0]!.fracRank = 4;
    startRaid();
    expect(notes(7)).toContain('Eine Razzia darf erst ab Rang 5 angeordnet werden!');
    // FRAKRECHTE 16.12.2026: Rang 4 mit Einzelrecht bzw. Fraktions-Schwelle (raidOrder) kommt an der Rangprüfung vorbei
    const MR = await import('../src/server/fraction/member-rights');
    await MR.loadMemberRights(fakeDb);
    cops[3]!.duty = false; // zu wenige Beamte → nächste Prüfung meldet sich, Razzia startet nicht
    const rankDenied = () => {
      emitted.length = 0;
      startRaid();
      return notes(7).some((t) => t.includes('darf erst ab Rang'));
    };
    expect(rankDenied()).toBe(true);
    await MR.setMemberRight(2, cops[0]!.characterId, 'raidOrder', true, 0);
    expect(rankDenied()).toBe(false);
    expect(notes(7).at(-1)).toContain('Für eine Razzia müssen mindestens');
    await MR.setMemberRight(2, cops[0]!.characterId, 'raidOrder', false, 0);
    expect(rankDenied()).toBe(true);
    await MR.setRankRight(2, 'raidOrder', 4, 0);
    expect(rankDenied()).toBe(false);
    MR.resetRankRights();
    expect(rankDenied()).toBe(true);
    MR.resetMemberRightsCache();
    cops[3]!.duty = true;
    expect(G.dealerFights.size).toBe(0);
    cops[0]!.fracRank = 5;
    cops[3]!.duty = false;
    startRaid();
    expect(notes(7)).toContain('Für eine Razzia müssen mindestens 4 Beamte im Dienst sein (SAPD/FIB/Army, GOV im Special Duty)!');
    cops[3]!.duty = true;
    D.dealerById(2)!.owningFractionId = 0;
    startRaid();
    expect(notes(7).at(-1)).toContain('arbeitet für niemanden');
    expect(G.dealerFights.size).toBe(0);
  });
  it('Razzia gewonnen: Beamte (SAPD + FIB) zählen zusammen, Händler neutral, Gang-Heat 0, geschlossen', async () => {
    H.addHeat('f:12', 60, { x: 0, y: 0, z: 0 });
    expect(startRaid()).toBe(true);
    expect(notes(1)).toContain('Der Staat führt eine Razzia an eurem Dealer durch – verteidigt ihn!');
    expect(fr[12]!.inGangwar).toBe(true);
    expect(fr[13]!.inGangwar).toBe(false);
    const [key, fight] = [...G.dealerFights.entries()][0]!;
    expect(fight.raid).toBe(true);
    at(9, 10, 0, 0);
    at(10, 10, 0, 0); // FIB zählt mit
    for (const s of [1, 2, 3]) at(s, 5000, 0, 0);
    fight.restTime = 100;
    await G.tickDealerFight(key, fight);
    expect(fight.attackerPoints).toBe(1);
    fight.restTime = 0;
    await G.tickDealerFight(key, fight);
    const d = D.dealerById(2)!;
    expect(d.owningFractionId).toBe(0);
    expect(H.heatOf('f:12')).toBe(0); // Heat der Besitzer-Gang zurückgesetzt
    expect(DC.isClosed(2)).toBe(true);
    expect(fr[12]!.inGangwar).toBe(false);
    expect(notes(2)).toContain('Die Razzia war erfolgreich – euer Dealer ist weg!');
    expect(notes(8)).toContain('Razzia erfolgreich: Der Dealer ist zerschlagen und vorerst geschlossen!');
    expect(executed.some((e) => e.sql.includes('UPDATE `dealer` SET `owningFractionID`') && e.params[0] === 0)).toBe(true);
    // geschlossen: niemand kann ihn erpressen
    at(4, 0, 1, 0);
    G.pressF10Dealer(a1.player, a1, AFTERNOON);
    expect(notes(4)).toContain('Der Dealer hat nach einer Razzia dicht gemacht!');
    expect(d.owningFractionId).toBe(0);
  });
  it('RAZZIAARMY: Army zählt im Dienst, GOV nur im Special Duty (Mindestzahl, Punkte, Meldungen); starten dürfen sie nicht', async () => {
    const C = cops[3]!;
    C.fractionId = 6; // GOV im normalen Dienst → zählt nicht
    startRaid();
    expect(notes(7).at(-1)).toContain('mindestens 4 Beamte');
    expect(G.dealerFights.size).toBe(0);
    C.fractionId = 7; // Army im normalen Dienst → zählt
    expect(G.isRaidForce(C)).toBe(true);
    expect(G.isRaidForce({ fractionId: 6, duty: true, specialduty: true, aduty: false })).toBe(true); // GOV
    expect(G.isRaidForce({ fractionId: 6, duty: true, specialduty: false, aduty: false })).toBe(false);
    expect(G.isRaidForce({ fractionId: 12, duty: true, specialduty: true, aduty: false })).toBe(false); // Gang
    expect(startRaid()).toBe(true);
    expect(notes(10)).toContain('Eine Razzia am Dealer wurde angeordnet!');
    const [key, fight] = [...G.dealerFights.entries()][0]!;
    at(9, 10, 0, 0);
    at(10, 10, 0, 0); // Army im Special Duty zählt bei den Anwesenden
    for (const s of [1, 2, 3]) at(s, 5000, 0, 0);
    fight.restTime = 100;
    await G.tickDealerFight(key, fight);
    expect(fight.attackerPoints).toBe(1);
    // Army startet keine Razzia
    at(10, 0, 1, 0);
    expect(G.pressF10Raid(C.player, C, AFTERNOON)).toBe(false);
    fight.restTime = 0;
    await G.tickDealerFight(key, fight);
    expect(notes(10)).toContain('Razzia erfolgreich: Der Dealer ist zerschlagen und vorerst geschlossen!');
  });
  it('Schließzeit nach Razzia aus /settings (drugDealer.raidClosedHours)', async () => {
    const { setSetting, resetSettingValues } = await import('../src/server/core/server-settings');
    const fake = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as unknown as Queryable;
    await setSetting(fake, 'drugDealer.raidClosedHours', 1, 1);
    DC.closeDealer(5, 1_000_000, fake);
    expect(DC.closedUntil(5)).toBe(1_000_000 + 3_600_000);
    resetSettingValues();
    DC.closeDealer(5, 1_000_000, fake);
    expect(DC.closedUntil(5)).toBe(1_000_000 + 3 * 3_600_000);
  });
  it('Razzia abgewehrt: Besitz bleibt, nicht geschlossen', async () => {
    startRaid();
    const [key, fight] = [...G.dealerFights.entries()][0]!;
    fight.restTime = 0;
    await G.tickDealerFight(key, fight);
    expect(D.dealerById(2)!.owningFractionId).toBe(12);
    expect(DC.isClosed(2)).toBe(false);
    expect(notes(1)).toContain('Ihr habt die Razzia abgewehrt!');
  });
  it('neutraler, offener Händler: Gang übernimmt ihn per F10 direkt (ohne Kampf)', () => {
    D.dealerById(2)!.owningFractionId = 0;
    at(4, 0, 1, 0);
    expect(G.pressF10Dealer(a1.player, a1, AFTERNOON)).toBe(true);
    expect(D.dealerById(2)!.owningFractionId).toBe(13);
    expect(G.dealerFights.size).toBe(0);
    expect(notes(5)).toContain('Der Dealer zahlt ab jetzt Schutzgeld an euch!');
    // danach gilt die normale Sperre bis zum nächsten Angriff (feste Testzeit – mit der echten Uhr lief der Test ab 17.12.2026 ab)
    expect(G.dealerAllowFight(D.dealerById(2)!, AFTERNOON.getTime())).toBe(false);
  });
});

describe('Schutzgeld', () => {
  const start = async () => {
    at(4, 200, 1, 0);
    const p = G.pressF10Shop(a1.player, a1, AFTERNOON, () => 0, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    return p;
  };
  it('Start: Prüfungen, Ort, Blip 85, Teilnehmerliste', async () => {
    at(1, 200, 1, 0);
    o1.fracRank = 10;
    await G.pressF10Shop(o1.player, o1, AFTERNOON, () => 0, 0);
    expect(notes(1)).toContain('Du kannst bei deinem eigenen Laden kein Schutzgeld einfordern!');
    expect(await start()).toBe(true);
    expect(notes(4)).toContain('Du hast den Kampf um das Schutzgeld gestartet!');
    const fight = G.shopFights.get(1)!;
    expect(fight.loc.id).toBe(3);
    expect([...fight.defenders]).toEqual([100, 200, 300]);
    expect(to(5, 'player_blips')[0]!.args).toEqual([500, 500, 'Schutzgeld', 1]);
    expect(Shop.fracFightAllowed(Shop.shopById(9)!, AFTERNOON)).toBe(false);
    expect(W.gangwar.isParticipant(a2)).toBe(true);
  });
  it('ohne gültigen Ort kein Start, keine hängenden Flags (BUG-105)', async () => {
    G.setGangwarLocations([{ ...LOC, pos: { x: 0, y: 0, z: 0 } }]);
    await start();
    expect(G.shopFights.size).toBe(0);
    expect(fr[12]!.inGangwar).toBe(false);
    expect(fr[13]!.inGangwar).toBe(false);
  });
  it('Beitritt: Teleport, Dimension, Kampfwaffen, Fahrzeuge; tote/fremde Spieler nicht', async () => {
    await start();
    const fight = G.shopFights.get(1)!;
    G.enterGangwar(a2.player, a2);
    expect(coords.get(5)).toEqual([600, 500, 10]);
    expect(a2.player.dimension).toBe(G.fightBucket(1));
    expect(a2.fracFight).toBe(true);
    expect(weaponsOf.get(5)!.map(([, ammo]) => ammo)).toEqual([9000, 9000, 9000]);
    expect(fight.vehicles).toHaveLength(1);
    G.enterGangwar(a3.player, a3);
    expect(fight.vehicles).toHaveLength(1); // Spawnpunkt belegt → kein zweites Fahrzeug
    o2.dead = true;
    G.enterGangwar(o2.player, o2);
    expect(notes(2)).toContain('Du kannst nicht beitreten!');
  });
  it('Punkte nur ab 3 Teilnehmern im Kampf und in der Dimension; Ende: Rückkehr, Besitz, Blip, lastFight', async () => {
    await start();
    const fight = G.shopFights.get(1)!;
    for (const c of [a1, a2, a3]) {
      G.enterGangwar(c.player, c);
      at(c.player.id as unknown as number, 500, 510, 10);
    }
    for (const s of [4, 5, 6]) at(s, 500, 510, 10);
    for (let i = 0; i < 301; i++) await G.tickShopFight(fight);
    expect(fight.attackerPoints).toBe(0);
    await G.tickShopFight(fight);
    expect(fight.attackerPoints).toBe(1);
    a3.player.dimension = 0; // außerhalb der Kampfdimension zählt nicht
    await G.tickShopFight(fight);
    expect(fight.attackerPoints).toBe(1);
    expect(to(4, 'gangwar_setpoints').at(-1)!.args[0]).toBe(JSON.stringify({ attackerpoint: 1, defenderpoint: 0, restTime: fight.restTime }));
    fight.restTime = 0;
    await G.tickShopFight(fight);
    expect(G.shopFights.size).toBe(0);
    expect(coords.get(4)).toEqual([4, 5, 6]);
    expect(a1.player.dimension).toBe(0);
    expect(a1.fracFight).toBe(false);
    expect(notes(6)).toContain('Ihr bekommt nun das Schutzgeld für den Laden!');
    expect(notes(1)).toContain('Ihr habt den Laden nicht verteidigen können!');
    expect(to(1, 'gangwar_invisible')).toHaveLength(1);
    expect(Shop.shopById(9)!.owningFrac).toBe(13);
    expect(executed.some((e) => e.sql.includes('`owningFrac` = ?') && e.params[0] === 13)).toBe(true);
    expect(executed.some((e) => e.sql.includes('`lastFight` = ?'))).toBe(true);
    expect(fr[12]!.inGangwar || fr[13]!.inGangwar).toBe(false);
  });
  it('überlappende Kämpfe bekommen freie IDs (BUG-105)', async () => {
    await start();
    Shop.setShops([mkShop(), { ...mkShop(), id: 10, x: 300, owningFrac: 13 }]);
    for (const f of Object.values(fr)) Object.assign(f, { inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false });
    at(1, 300, 1, 0);
    o1.fracRank = 10;
    const p = G.pressF10Shop(o1.player, o1, AFTERNOON, () => 0, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await p;
    expect([...G.shopFights.keys()]).toEqual([1, 2]);
    G.shopFights.delete(1);
    expect(G.shopFights.has(2)).toBe(true);
  });
});

describe('Prüfung 12.12.2026: Folgeaktionen am Kampfende', () => {
  it('Listener (Gebiet/DB) laufen nach der Freigabe und blockieren sie nicht; Fehler werden abgefangen', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    G.onShopFightEnd(() => {
      order.push(`listener:${a1.fracFight}`);
      return new Promise<void>((r) => (release = r)); // hängende Datenbank
    });
    G.onShopFightEnd(() => {
      throw new Error('kaputt');
    });
    at(4, 200, 1, 0);
    const p = G.pressF10Shop(a1.player, a1, AFTERNOON, () => 0, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await p;
    const fight = G.shopFights.get(1)!;
    G.enterGangwar(a1.player, a1);
    expect(a1.fracFight).toBe(true);
    fight.restTime = 0;
    await G.tickShopFight(fight); // kehrt zurück, obwohl der erste Listener nie fertig wird
    expect(a1.fracFight).toBe(false);
    expect(a1.player.dimension).toBe(0);
    expect(order).toEqual(['listener:false']);
    release();
  });
});
