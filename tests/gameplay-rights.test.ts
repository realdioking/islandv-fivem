import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/**
 * FRAKRECHTE 16.12.2026 – Fraktionsrechte der Spielsysteme (src/server/fraction/gameplay-rights.ts):
 * Vorgaben entsprechen exakt den bisherigen Rangschwellen; Einzelrecht und Fraktions-Schwelle („Rangrechte“)
 * erlauben niedrigere Ränge. Stichproben: Weed-Anbaufeld (SAMD) und Alkoholtest (SAMD-Einsatz-Item);
 * Razzia in tests/gangwar.test.ts, Labor in tests/laboratory.test.ts.
 */
const emitted: { name: string; target: unknown; args: unknown[] }[] = [];
const pos = new Map<number, [number, number, number]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ name, target, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => pos.get(e) ?? [0, 0, 0],
  GetEntityHeading: () => 90,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetSelectedPedWeapon: () => 0,
  GetVehiclePedIsIn: () => 0,
  SetPedArmour: () => undefined,
  SetEntityHealth: () => undefined,
  Entity: () => ({ state: { set: () => undefined } }),
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let MR: typeof import('../src/server/fraction/member-rights');
let GR: typeof import('../src/server/fraction/gameplay-rights');
let W: typeof import('../src/server/fraction/weed');
let Fi: typeof import('../src/server/death/field-items');
let medic: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  MR = await import('../src/server/fraction/member-rights');
  GR = await import('../src/server/fraction/gameplay-rights');
  W = await import('../src/server/fraction/weed');
  Fi = await import('../src/server/death/field-items');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  medic = new chars.Character(p, p.accountId, 100);
  Object.assign(medic, { loaded: true, firstname: 'Medic', lastname: 'Test', fractionId: 1, fracRank: 1 });
  chars.characters.set(p.accountId, medic);
});
beforeEach(async () => {
  emitted.length = 0;
  await MR.loadMemberRights(fakeDb); // leerer Cache – Einzelrechte gelten dann auch synchron
});
afterEach(() => {
  MR.resetRankRights();
  MR.resetMemberRightsCache();
});

describe('Vorgaben = bisherige Rangschwellen', () => {
  // [Recht, Fraktion, bisherige Schwelle]
  const cases: [keyof typeof import('../src/server/fraction/gameplay-rights'), number, number][] = [
    ['R_GANG_DEALER', 12, 10],
    ['R_GANG_DEALER', 35, 10],
    ['R_GANG_SHOP', 20, 10],
    ['R_LAB_ATTACK', 11, 7],
    ['R_LAB_ATTACK', 41, 7],
    ['R_WEAPON_CRAFT', 31, 2],
    ['R_RAID', 2, 5],
    ['R_RAID', 3, 5],
    ['R_LAB_RAID', 2, 7],
    ['R_LAB_RAID', 3, 7],
    ['R_WEED_SHEARS', 2, 5],
    ['R_WEED_SHEARS', 3, 0],
    ['R_DEFIBRILLATOR', 1, 11],
    ['R_ALCOHOL_TEST', 1, 2],
    ['R_ALCOHOL_TEST', 7, 2],
    ['R_PLACE_OBJECTS', 1, 2],
    ['R_PLACE_OBJECTS', 6, 2],
    ['R_CAMPER_TAKE', 2, 3],
    ['R_SHOP_SCENARIO', 3, 10],
    ['R_SEIZE_WEAPONS', 2, 3],
    ['R_SEIZE_WEAPONS', 7, 3],
    ['R_WEED_FIELD', 1, 4],
    ['R_TATTOO_REMOVAL', 1, 3],
    ['R_ARMY_TRAINING', 7, 10],
  ];
  it.each(cases)('%s in Fraktion %i ab Rang %i', (name, fid, rank) => {
    const r = GR[name] as import('../src/server/fraction/member-rights').MemberRight;
    expect(MR.effectiveMinRank(fid, r)).toBe(rank);
    expect(MR.memberRight({ characterId: 1, fractionId: fid, fracRank: rank }, r)).toBe(true);
    if (rank > 0) expect(MR.memberRight({ characterId: 1, fractionId: fid, fracRank: rank - 1 }, r)).toBe(false);
  });
  it('Rechte gelten nur in ihren Fraktionen (wie die bisherigen Fraktionsprüfungen)', () => {
    const top = (fid: number) => ({ characterId: 1, fractionId: fid, fracRank: 12 });
    expect(MR.memberRight(top(2), GR.R_GANG_DEALER)).toBe(false);
    expect(MR.memberRight(top(51), GR.R_GANG_DEALER)).toBe(false); // 19.12.2026: Gangs 11–50
    expect(MR.memberRight(top(45), GR.R_GANG_DEALER)).toBe(true);
    expect(MR.memberRight(top(30), GR.R_WEAPON_CRAFT)).toBe(false);
    expect(MR.memberRight(top(6), GR.R_RAID)).toBe(false);
    expect(MR.memberRight(top(4), GR.R_ALCOHOL_TEST)).toBe(false);
    expect(MR.memberRight(top(1), GR.R_SEIZE_WEAPONS)).toBe(false);
    expect(MR.memberRight(top(3), GR.R_CAMPER_TAKE)).toBe(false);
    expect(MR.memberRight(top(10), GR.R_LAB_ATTACK)).toBe(false);
  });
  it('alle Schlüssel angemeldet, Gruppen gesetzt', () => {
    for (const key of ['gangDealerExtort', 'gangShopProtection', 'labAttack', 'weaponCraft', 'raidOrder', 'labRaid', 'weedShears', 'defibrillator', 'alcoholTest', 'placeObjects', 'camperTake', 'shopScenario', 'seizeWeapons', 'weedFieldPlant', 'tattooRemoval', 'armyTraining'])
      expect(MR.isMemberRightKey(key)).toBe(true);
    expect(MR.rightsForFraction(12).map((r) => r.key)).toEqual(expect.arrayContaining(['gangDealerExtort', 'gangShopProtection', 'labAttack']));
  });
});

describe('Weed-Anbaufeld (SAMD, Vorgabe Rang 4)', () => {
  const FIELD = { x: 830, y: 5360, z: 0 };
  it('Rang 3 ohne Recht nicht, mit Einzelrecht ja', async () => {
    medic.fracRank = 3;
    expect(W.plantLimit(medic, FIELD)).toBeNull();
    await MR.setMemberRight(1, medic.characterId, 'weedFieldPlant', true, 0);
    expect(W.plantLimit(medic, FIELD)).toBe(10);
    expect(W.plantLimit(medic, { x: 0, y: 0, z: 0 })).toBeNull(); // Ort bleibt Pflicht
    await MR.setMemberRight(1, medic.characterId, 'weedFieldPlant', false, 0);
    expect(W.plantLimit(medic, FIELD)).toBeNull();
  });
  it('Fraktions-Schwelle 3 erlaubt Rang 3; nach Zurücksetzen wieder Rang 4', async () => {
    medic.fracRank = 3;
    await MR.setRankRight(1, 'weedFieldPlant', 3, 0);
    expect(W.plantLimit(medic, FIELD)).toBe(10);
    MR.resetRankRights();
    expect(W.plantLimit(medic, FIELD)).toBeNull();
  });
});

describe('Alkoholtest (SAMD-Einsatz-Item, Vorgabe Rang 2)', () => {
  it('Rang 1 ohne Recht: nichts; mit Einzelrecht bzw. Fraktions-Schwelle: Test startet (hier niemand in der Nähe)', async () => {
    medic.fracRank = 1;
    expect(Fi.useAlcoholTest(medic.player, medic)).toBe(false);
    expect(notes(1)).toEqual([]);
    await MR.setMemberRight(1, medic.characterId, 'alcoholTest', true, 0);
    Fi.useAlcoholTest(medic.player, medic);
    expect(notes(1).at(-1)).toContain('niemand in der Nähe');
    await MR.setMemberRight(1, medic.characterId, 'alcoholTest', false, 0);
    emitted.length = 0;
    expect(Fi.useAlcoholTest(medic.player, medic)).toBe(false);
    expect(notes(1)).toEqual([]);
    await MR.setRankRight(1, 'alcoholTest', 1, 0);
    Fi.useAlcoholTest(medic.player, medic);
    expect(notes(1).at(-1)).toContain('niemand in der Nähe');
  });
  it('Defibrillator: Vorgabe Rang 11, Einzelrecht wirkt, Dienst bleibt Pflicht', async () => {
    medic.fracRank = 5;
    medic.duty = true;
    expect(MR.memberRight(medic, GR.R_DEFIBRILLATOR)).toBe(false);
    await MR.setMemberRight(1, medic.characterId, 'defibrillator', true, 0);
    expect(MR.memberRight(medic, GR.R_DEFIBRILLATOR)).toBe(true);
    medic.duty = false;
    expect(Fi.useDefibrillator(medic.player, medic)).toBe(false);
  });
});
