import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** Waffen-/Munitionsherstellung der Gangs (NativeUIGunsEvent.cs, NativeUICreateGunEvent.cs) – SEC-91, BUG-133. */
const emitted: { name: string; args: unknown[] }[] = [];
const sql: { q: string; p: readonly unknown[] }[] = [];
let deleteAffected = 1;
let insertId = 100;
const coords = new Map<number, [number, number, number]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, _t: unknown, ...args: unknown[]) => emitted.push({ name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetEntityHealth: () => 200,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
let rows: Record<string, Row[]> = {};
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    for (const [k, v] of Object.entries(rows)) if (q.includes(k)) return v as T[];
    return [];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    if (q.startsWith('DELETE')) return { affectedRows: deleteAffected, insertId: 0 };
    return { affectedRows: 1, insertId: insertId++ };
  },
};
type Ch = import('../src/server/character/character').Character;
let W: typeof import('../src/server/fraction/weapon-crafting');
let a: Ch;
let p: import('../src/server/core/player').IvPlayer;
const lastNote = () => JSON.stringify(emitted.filter((e) => e.name.includes('otif')).at(-1)?.args ?? []);
const now = new Date(2026, 11, 12, 12, 0, 0);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog(
    [11, 17, 28, 29, 32, 33, 34, 35, 36, 37, 38, 39, 40, 192, 193, 194, 196, 197, 198, 199, 200, 255, 258, 263, 266, 1400, 1401, 1402, 1403, 1404].map((itemID) => ({ itemID, weight: 1, name: `i${itemID}` })),
  );
  W = await import('../src/server/fraction/weapon-crafting');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  p = players.get(7);
  p.accountId = 70;
  a = new chars.Character(p, 70, 700);
  a.loaded = true;
  chars.characters.set(70, a);
});
beforeEach(() => {
  emitted.length = 0;
  sql.length = 0;
  deleteAffected = 1;
  rows = {};
  coords.set(7, [W.BENCH.x, W.BENCH.y, W.BENCH.z]);
  a.fractionId = 33;
  a.fracRank = 3;
  a.moneyHand = 100000;
  a.activity = 4000;
  const s = W.craftStateForTests(a);
  s.guns = [];
  s.mags = [];
  s.createdWeapon = 0;
  s.createdAmmo = 0;
  for (const id of [192, 28, 29, 40, 11, 17]) a.inv.takeItem(id, a.inv.getItemAmount(id));
});

describe('Tageslimits', () => {
  it('Schwellen wie isWeaponBuildAllowed / isWeaponAmmunationBuildAllowed', () => {
    expect(W.weaponBuildAllowed(3599, 0)).toBe(false);
    expect(W.weaponBuildAllowed(3600, 4)).toBe(true);
    expect(W.weaponBuildAllowed(14399, 5)).toBe(false);
    expect(W.weaponBuildAllowed(14400, 9)).toBe(true);
    expect(W.weaponBuildAllowed(25200, 14)).toBe(true);
    expect(W.weaponBuildAllowed(99999, 15)).toBe(false);
    expect(W.ammoBuildAllowed(10799, 5)).toBe(false);
    expect(W.ammoBuildAllowed(10800, 5)).toBe(true);
    expect(W.ammoBuildAllowed(18000, 14)).toBe(true);
    expect(W.ammoBuildAllowed(99999, 15)).toBe(false);
  });
});

describe('Herstellung', () => {
  const ar = () => W.GUNS.find((g) => g.gunname === 'Assaultrifle')!;
  it('Assault Rifle: 68.500 $, 1 Waffenteil, 5 h, Auftrag + Logs', async () => {
    a.inv.addItem(192, 1);
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(true);
    expect(a.moneyHand).toBe(31500);
    expect(a.inv.getItemAmount(192)).toBe(0);
    const ins = sql.find((s) => s.q.includes('INSERT INTO `creategun`'))!;
    expect(ins.p[0]).toBe('Assaultrifle');
    expect(String(ins.p[2])).toContain('17:00:00');
    expect(sql.some((s) => s.q.includes('log_guncreate') && s.p[0] === 'Assaultrifle')).toBe(true);
    expect(sql.some((s) => s.q.includes('log_weaponcreated'))).toBe(true);
    expect(W.craftStateForTests(a).guns).toHaveLength(1);
    expect(W.craftStateForTests(a).createdWeapon).toBe(1);
  });
  it('SEC-91: Rang, Fraktion, Ort, Aktivität und volle Maschine werden je Auftrag geprüft', async () => {
    a.inv.addItem(192, 5);
    a.fracRank = 2;
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false); // Rang 3 nötig
    a.fracRank = 3;
    a.fractionId = 2;
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    a.fractionId = 33;
    coords.set(7, [0, 0, 0]);
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    coords.set(7, [W.BENCH.x, W.BENCH.y, W.BENCH.z]);
    a.activity = 100;
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    expect(lastNote()).toContain('Du kannst derzeit nichts herstellen!');
    a.activity = 4000;
    W.craftStateForTests(a).guns = Array.from({ length: 5 }, (_, i) => ({ id: i, gunname: 'Minismg', date: now }));
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    expect(lastNote()).toContain('Die Maschine ist voll!');
    expect(a.moneyHand).toBe(100000);
    expect(a.inv.getItemAmount(192)).toBe(5);
  });
  it('FRAKRECHTE: Recht je Waffe – Vorgabe = Rezept-Rang, Einzelrecht und Fraktions-Schwelle wirken, Magazin teilt das Recht', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    MR.resetMemberRightsCache();
    await MR.loadMemberRights({ query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as never);
    expect(W.RECIPE_RIGHTS.size).toBe(15); // 10 Waffen + 5 Aufsätze (ein gemeinsames Recht)
    expect(MR.effectiveMinRank(33, W.RECIPE_RIGHTS.get('Assaultrifle')!)).toBe(3);
    expect(MR.effectiveMinRank(33, W.RECIPE_RIGHTS.get('Revolver')!)).toBe(11);
    const mk2 = W.GUNS.find((g) => g.gunname === 'Assaultrifle_mk2')!;
    const mk2Mag = W.MAGS.find((g) => g.gunname === 'Assaultrifle_mk2')!;
    a.fracRank = 3;
    expect(W.mayCraftRecipe(a, mk2)).toBe(false);
    // Einzelrecht nur für die MK2 → Waffe und Magazin, andere 11er-Rezepte nicht
    await MR.setMemberRight(33, a.characterId, 'craftAssaultrifle_mk2', true, 1);
    expect(W.mayCraftRecipe(a, mk2)).toBe(true);
    expect(W.mayCraftRecipe(a, mk2Mag)).toBe(true);
    expect(W.mayCraftRecipe(a, W.GUNS.find((g) => g.gunname === 'Revolver')!)).toBe(false);
    await MR.setMemberRight(33, a.characterId, 'craftAssaultrifle_mk2', false, 1);
    // Fraktions-Schwelle: Assault Rifle ab Rang 2
    a.fracRank = 2;
    expect(W.mayCraftRecipe(a, ar())).toBe(false);
    await MR.setRankRight(33, 'craftAssaultrifle', 2, 1);
    expect(W.mayCraftRecipe(a, ar())).toBe(true);
    expect(MR.memberRight({ ...a, fractionId: 34 }, W.RECIPE_RIGHTS.get('Assaultrifle')!)).toBe(false); // andere Gang: Vorgabe 3
    MR.resetRankRights();
    MR.resetMemberRightsCache();
  });
  it('Geld und Material fehlen: Meldungen wie im Bestand, nichts abgezogen', async () => {
    a.moneyHand = 1000;
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    expect(lastNote()).toContain('Du hast nicht genug Geld dabei!');
    a.moneyHand = 100000;
    expect(await W.startOrder(p, a, ar(), 'gun', now)).toBe(false);
    expect(lastNote()).toContain('Benötigt: 1x Waffenteile!');
    const mk2 = W.GUNS.find((g) => g.gunname === 'Assaultrifle_mk2')!;
    a.fracRank = 11;
    a.moneyHand = 200000;
    a.inv.addItem(192, 1);
    a.inv.addItem(28, 2);
    expect(await W.startOrder(p, a, mk2, 'gun', now)).toBe(false);
    expect(lastNote()).toContain('Benötigt: 1x Waffenteile und 3x Stahl!');
  });
  it('Magazin: Eisen + Schwarzpulver, Maschine erst ab 6 Aufträgen voll (Bestand)', async () => {
    const mag = W.MAGS.find((m) => m.gunname === 'Assaultrifle')!;
    a.inv.addItem(29, 1);
    a.inv.addItem(40, 3);
    W.craftStateForTests(a).mags = Array.from({ length: 5 }, (_, i) => ({ id: i, gunname: 'Minismg', date: now }));
    expect(await W.startOrder(p, a, mag, 'mag', now)).toBe(true);
    expect(a.moneyHand).toBe(100000 - 4700);
    expect(lastNote()).toContain('Du hast die Muntionsherstellung gestartet!');
    expect(sql.some((s) => s.q.includes('log_guncreate') && s.p[0] === 'Assaultrifle Magazin')).toBe(true);
  });
});

describe('Abholung', () => {
  it('fertige Waffe genau einmal (BUG-133: kein Doppeln), Auftrag atomar gelöscht', async () => {
    W.craftStateForTests(a).guns = [{ id: 9, gunname: 'Assaultrifle', date: new Date(now.getTime() - 1000) }];
    expect(await W.pickup(p, a, 'Assaultrifle', 'gun', now)).toBe(true);
    expect(a.inv.getItemAmount(11) + a.inv.getBackpackItemAmount(11)).toBe(1);
    const del = sql.find((s) => s.q.startsWith('DELETE FROM `creategun`'))!;
    expect(del.p).toEqual([9, 700]);
    expect(lastNote()).toContain('Du hast eine Assault Rifle verkauft!');
    expect(await W.pickup(p, a, 'Assaultrifle', 'gun', now)).toBe(false);
  });
  it('nicht vor Fertigstellung; fremde/doppelte Löschung gibt nichts', async () => {
    W.craftStateForTests(a).guns = [{ id: 9, gunname: 'Assaultrifle', date: new Date(now.getTime() + 60_000) }];
    expect(await W.pickup(p, a, 'Assaultrifle', 'gun', now)).toBe(false);
    expect(a.inv.getItemAmount(11)).toBe(0);
    W.craftStateForTests(a).guns[0]!.date = now;
    deleteAffected = 0;
    expect(await W.pickup(p, a, 'Assaultrifle', 'gun', now)).toBe(false);
    expect(a.inv.getItemAmount(11)).toBe(0);
  });
  it('Magazin: 3 Stück', async () => {
    W.craftStateForTests(a).mags = [{ id: 4, gunname: 'Assaultrifle', date: now }];
    expect(await W.pickup(p, a, 'Assaultrifle', 'mag', now)).toBe(true);
    expect(a.inv.getItemAmount(17)).toBe(3);
  });
  it('Abholmenü: abholbereit / in der Fabrikation', () => {
    W.craftStateForTests(a).guns = [
      { id: 1, gunname: 'Minismg', date: now },
      { id: 2, gunname: 'Gusenberg', date: new Date(now.getTime() + 1) },
    ];
    W.craftStateForTests(a).mags = [{ id: 3, gunname: 'Revolver', date: now }];
    const m = JSON.parse(W.pickupMenu(a, now)) as { options: { title: string; description: string; function: string }[] };
    expect(m.options.map((o) => o.function)).toEqual(['nativeUI_close', 'nativeUI_getGun_Minismg', 'nativeUI_close', 'nativeUI_getAmmo_Revolver']);
    expect(m.options[2]!.description).toBe('Gusenberg in der Fabrikation!');
    expect(m.options[3]!.title).toBe('Revolver Magazin');
  });
});

describe('Laden', () => {
  it('Aktivität und Tageszähler (Summe statt letzter Zeile)', async () => {
    rows = { log_activity: [{ v: 5000 }], log_weaponcreated: [{ v: 7 }], log_weaponammunationcreated: [{ v: 2 }], creategun: [{ id: 1, gunname: 'Minismg', dateTime: '2026-12-12 15:00:00' }] };
    await W.loadCrafting(a, now);
    expect(a.activity).toBe(5000);
    const s = W.craftStateForTests(a);
    expect(s.createdWeapon).toBe(7);
    expect(s.createdAmmo).toBe(2);
    expect(sql.some((x) => x.q.includes('SUM(`amount`)') && x.p.join() === '700,12,12,2026')).toBe(true);
  });
});

/** WAFFEN2 19.12.2026: Waffenfraktionen (31–50) stellen Aufsätze her – über die Munitionsmaschine */
describe('WAFFEN2 Aufsätze an der Werkbank', () => {
  const supp = () => W.ATTACHMENT_RECIPES.find((r) => r.gunname === 'Aufsatz_supp')!;
  it('Auftrag: 2x Eisen + 1x Stahl, Preis aus der Einstellung, zählt als Maschinenauftrag', async () => {
    a.fractionId = 47; // Waffenfraktion jenseits der alten Grenze 40
    expect(await W.startOrder(p, a, supp(), 'mag', now)).toBe(false);
    expect(lastNote()).toContain('Benötigt: 2x Eisen und 1x Stahl!');
    a.inv.addItem(29, 2);
    a.inv.addItem(28, 1);
    expect(await W.startOrder(p, a, supp(), 'mag', now)).toBe(true);
    expect([a.moneyHand, a.inv.getItemAmount(29), a.inv.getItemAmount(28)]).toEqual([100000 - 18000, 0, 0]);
    expect(lastNote()).toContain('Du hast die Aufsatzherstellung gestartet!');
    expect(sql.find((s) => s.q.startsWith('INSERT INTO `createammu`'))!.p[0]).toBe('Aufsatz_supp');
    expect(sql.some((s) => s.q.includes('log_guncreate') && s.p[0] === 'Schalldämpfer')).toBe(true);
    expect(W.craftStateForTests(a).mags.map((m) => m.gunname)).toEqual(['Aufsatz_supp']);
  });
  it('Rang unter 3 (Vorgabe des Rechts) oder keine Waffenfraktion → nichts', async () => {
    a.inv.addItem(29, 2);
    a.inv.addItem(28, 1);
    a.fracRank = 2;
    expect(await W.startOrder(p, a, supp(), 'mag', now)).toBe(false);
    a.fracRank = 3;
    a.fractionId = 25; // Bad-Fraktion
    expect(await W.startOrder(p, a, supp(), 'mag', now)).toBe(false);
    a.fractionId = 51;
    expect(await W.startOrder(p, a, supp(), 'mag', now)).toBe(false);
  });
  it('Abholung: Aufsatz-Item (1 Stück), Abholmenü mit Aufsatznamen', async () => {
    W.craftStateForTests(a).mags = [{ id: 5, gunname: 'Aufsatz_supp', date: now }];
    const m = JSON.parse(W.pickupMenu(a, now)) as { options: { title: string; function: string }[] };
    expect(m.options[1]).toMatchObject({ title: 'Schalldämpfer', function: 'nativeUI_getAmmo_Aufsatz_supp' });
    expect(await W.pickup(p, a, 'Aufsatz_supp', 'mag', now)).toBe(true);
    expect(a.inv.getItemAmount(1400)).toBe(1);
    expect(lastNote()).toContain('Du hast einen Aufsatz „Schalldämpfer“ abgeholt!');
  });
});
