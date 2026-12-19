import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recording } from './support/sql-record';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WEAPON Teil 1 – Waffen je Charakter, Wechsel, Einpacken, Beschlagnahmen, Items. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
/** Ped → (Hash → Munition) */
const pedWeapons = new Map<number, Map<number, number>>();
const selected = new Map<number, number>();
let clock = Date.now();

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};
const pw = (ped: number) => pedWeapons.get(ped) ?? pedWeapons.set(ped, new Map()).get(ped)!;

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPedArmour: () => 0,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetPlayerPing: () => 30,
  GetEntityHealth: () => 200,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  GiveWeaponToPed: (ped: number, h: number, ammo: number) => pw(ped).set(h, (pw(ped).get(h) ?? 0) + ammo),
  SetPedAmmo: (ped: number, h: number, ammo: number) => pw(ped).set(h, ammo),
  SetEntityCoords: () => undefined,
  SetPlayerRoutingBucket: () => undefined,
  RemoveWeaponFromPed: (ped: number, h: number) => pw(ped).delete(h),
  RemoveAllPedWeapons: (ped: number) => pw(ped).clear(),
  SetCurrentPedWeapon: (ped: number, h: number) => selected.set(ped, h),
  GetSelectedPedWeapon: (ped: number) => selected.get(ped) ?? hashOf('WEAPON_UNARMED'),
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  NetworkGetEntityOwner: (e: number) => e,
  CancelEvent: () => { cancelled += 1; },
  CreateObjectNoOffset: () => 500,
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DeleteEntity: (e: number) => deleted.push(e),
});
let cancelled = 0;
const deleted: number[] = [];

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let weaponRows: Row[] = [];
/** WAFFEN2 Etappe 4: ID für das nächste INSERT (Waffen-Item mit Aufsätzen) */
let nextInsertId: number | null = null;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('character_weapons') ? weaponRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: nextInsertId ?? 1 };
  },
  async transaction(fn) {
    executed.push({ sql: 'BEGIN', params: [] });
    const r = await fn(fakeDb);
    executed.push({ sql: 'COMMIT', params: [] });
    return r;
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch;
let b: Ch;
let W: typeof import('../src/server/weapons');
const H = (name: string) => hashOf(`WEAPON_${name}`);
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
async function fire(src: number, name: string, ...args: unknown[]) {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const hold = (c: Ch, name: string) => selected.set(c.player.ped, H(name));
const lastWeaponReset = () => W.forgetLastWeapons();

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 11, name: 'Assault Rifle', type_id: 3, value_one: 'Assaultrifle', value_two: '0' },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 15, name: 'Heavy Pistol', type_id: 3, value_one: 'Heavypistol', value_two: '0' },
    { itemID: 19, name: 'Heavy Pistol Munition', type_id: 4, value_one: 'Heavypistol', value_two: '18', weight: 0.1 },
    { itemID: 17, name: 'Assault Rifle Munition', type_id: 4, value_one: 'Assaultrifle', value_two: '30', weight: 0.1 },
    { itemID: 21, name: 'Pistol Munition', type_id: 4, value_one: 'Pistol', value_two: '12', weight: 0.1 },
    { itemID: 36, name: 'Pumpshotgun Munition', type_id: 4, weight: 0.1 },
    { itemID: 68, name: 'Molotov', type_id: 3, value_one: 'Molotov', value_two: '1', value_three: '1' },
    { itemID: 90, name: 'Beamten Pistole', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 373, name: 'Fingerabdruck-Kit', type_id: 6 },
    { itemID: 374, name: 'Plastiktüte', type_id: 6 },
    { itemID: 375, name: 'Munition (Beweis)', type_id: 6 },
  ]);
  W = await import('../src/server/weapons');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  (await import('../src/server/inventory')).registerInventory();
  W.registerWeapons();
  (await import('../src/server/keypress')).registerKeypress();
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});
beforeEach(() => {
  clock += 60_000;
  vi.useFakeTimers({ now: clock });
  emitted.length = 0;
  executed.length = 0;
  cancelled = 0;
  for (const ch of [a, b]) if (ch) Object.assign(ch, { cpjail: false, adminJail: false });
  weaponRows = [];
  for (const c of [a, b]) {
    Object.assign(c, { duty: false, specialduty: false, fractionId: 0, fracRank: 0, level: 5, itemUse: false, dead: false, cuffed: false, policeCuffed: false, deathTime: 0, animation: false, fracFight: false, inPaintball: false, dropGun: false });
    c.inv.removeItems();
    c.weapons.active = new Map();
    for (const s of Object.values(c.weapons.sets)) s.clear();
    pw(c.player.ped).clear();
    selected.delete(c.player.ped);
    c.player.data.set('adminlevel', 0);
  }
  coords.set('1', [0, 0, 0]);
  coords.set('2', [1, 0, 0]);
});
afterEach(() => vi.useRealTimers());

const acDetections = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_detection`')).map((e) => e.params[2]);

describe('Laden, Ausrüsten, Speichern', () => {
  it('lädt drei Sätze und rüstet den zum Dienststatus passenden aus', async () => {
    weaponRows = [
      { weaponHash: 'Pistol', amount: 24, isDuty: 0, isSpecialDuty: 0 },
      { weaponHash: 'Pistol', amount: 60, isDuty: 1, isSpecialDuty: 0 },
      { weaponHash: 'Carbinerifle', amount: 90, isDuty: 1, isSpecialDuty: 0 },
    ];
    a.duty = true;
    await a.weapons.load(recording(fakeDb));
    a.weapons.giveAll();
    expect([...a.weapons.active.keys()]).toEqual(['Pistol', 'Carbinerifle']);
    expect(pw(1).get(H('PISTOL'))).toBe(60);
    expect(selected.get(1)).toBe(H('UNARMED'));
    expect(a.weapons.sets.normal.get('Pistol')!.ammo).toBe(24);
  });

  it('13.12.2026: erneutes Ausgeben (iv:weapon:resync) addiert keine Munition zum Ped-Vorrat', async () => {
    weaponRows = [{ weaponHash: 'Pistol', amount: 24, isDuty: 0, isSpecialDuty: 0 }];
    a.duty = false;
    await a.weapons.load(recording(fakeDb));
    a.weapons.giveAll();
    expect(pw(1).get(H('PISTOL'))).toBe(24);
    await fire(1, 'iv:weapon:resync');
    await fire(1, 'iv:weapon:resync');
    expect(pw(1).get(H('PISTOL'))).toBe(24);
  });

  it('speichert nur nach Änderungen, alle Sätze in einer Transaktion (DB-10: gleiche Waffe in zwei Sätzen)', async () => {
    weaponRows = [{ weaponHash: 'Pistol', amount: 24, isDuty: 0, isSpecialDuty: 0 }];
    await a.weapons.load(recording(fakeDb));
    await a.saveStats(recording(fakeDb));
    expect(executed.some((e) => e.sql.includes('character_weapons'))).toBe(false);
    a.weapons.sets.duty.set('Pistol', { ammo: 60 });
    a.weapons.giveGun('Pistol', 12, true);
    await a.saveStats(recording(fakeDb));
    const w = executed.filter((e) => e.sql.includes('character_weapons') || e.sql === 'BEGIN' || e.sql === 'COMMIT');
    // Gesamtprüfung 13.12.2026 (Perf.): ein Mehrzeilen-Upsert statt DELETE + INSERT je Waffe
    expect(w.map((e) => e.sql.split(' ')[0])).toEqual(['INSERT']);
    expect(w[0]!.sql).toContain('ON DUPLICATE KEY UPDATE `amount` = VALUES(`amount`)');
    expect(w[0]!.params).toEqual([100, 'Pistol', 36, 0, 0, '', 100, 'Pistol', 60, 1, 0, '']);
  });

  it('Gesamtprüfung 13.12.2026 (Perf.): nur geänderte Einträge, entfernte gezielt gelöscht, Fehler → erneut', async () => {
    weaponRows = [
      { weaponHash: 'Pistol', amount: 24, isDuty: 0, isSpecialDuty: 0 },
      { weaponHash: 'SMG', amount: 100, isDuty: 0, isSpecialDuty: 0 },
      { weaponHash: 'Pistol', amount: 60, isDuty: 1, isSpecialDuty: 0 },
    ];
    a.duty = false;
    await a.weapons.load(recording(fakeDb));
    const w = () => executed.filter((e) => e.sql.includes('character_weapons') || e.sql === 'BEGIN' || e.sql === 'COMMIT');
    // reine Munitionsänderung → genau eine Anweisung mit genau dieser Zeile
    executed.length = 0;
    expect(a.weapons.reportAmmo('Pistol', 20)).toBe(4);
    await a.saveStats(recording(fakeDb));
    expect(w().map((e) => e.sql.split(' ')[0])).toEqual(['INSERT']);
    expect(w()[0]!.params).toEqual([100, 'Pistol', 20, 0, 0, '']);
    // unverändert → nichts
    executed.length = 0;
    a.weapons.markDirty();
    await a.saveStats(recording(fakeDb));
    expect(w()).toEqual([]);
    // Waffe fällt im Satz weg (z. B. Einpacken über den Satz) + andere ändert sich → Löschen + Upsert in einer Transaktion
    executed.length = 0;
    a.weapons.active.delete('SMG');
    a.weapons.giveGun('Pistol', 5, true);
    await a.saveStats(recording(fakeDb));
    expect(w().map((e) => e.sql.split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'INSERT', 'COMMIT']);
    expect(w()[1]!.params).toEqual([100, 'SMG', 0, 0]);
    expect(w()[2]!.params).toEqual([100, 'Pistol', 25, 0, 0, '']);
    // Dienstsatz unberührt
    expect(w().some((e) => e.params.includes(60))).toBe(false);
    // Fehler beim Schreiben: nächster Lauf schreibt dieselbe Änderung erneut
    const orig = fakeDb.execute;
    fakeDb.execute = async () => {
      throw new Error('DB weg');
    };
    a.weapons.giveGun('Pistol', 1, true);
    a.weapons.commitActive();
    await a.weapons.save(recording(fakeDb)); // fängt den Fehler selbst und merkt sich die Änderung
    fakeDb.execute = orig;
    executed.length = 0;
    await a.saveStats(recording(fakeDb));
    expect(w().map((e) => e.sql.split(' ')[0])).toEqual(['INSERT']);
    expect(w()[0]!.params).toEqual([100, 'Pistol', 26, 0, 0, '']);
  });

  it('Gesamtprüfung 13.12.2026: Altzeilen mit unüblichen Flags → einmal vollständig neu geschrieben (wie bisher)', async () => {
    weaponRows = [{ weaponHash: 'Pistol', amount: 24, isDuty: 0, isSpecialDuty: 1 }];
    await a.weapons.load(recording(fakeDb));
    executed.length = 0;
    a.weapons.markDirty();
    await a.saveStats(recording(fakeDb));
    const w = executed.filter((e) => e.sql.includes('character_weapons') || e.sql === 'BEGIN' || e.sql === 'COMMIT');
    expect(w.map((e) => e.sql.split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'INSERT', 'COMMIT']);
    expect(w[1]!.params).toEqual([100]);
    expect(w[2]!.params).toEqual([100, 'Pistol', 24, 1, 1, '']);
  });

  it('Munition vom Client sinkt nur; über Server-Stand + 50 ist Manipulation; Schüsse werden gezählt', async () => {
    a.weapons.giveGun('Pistol', 30, false);
    const { bulletCounter } = await import('../src/server/weapons/character-weapons');
    const before = bulletCounter.value;
    expect(a.weapons.reportAmmo('Pistol', 25)).toBe(5);
    expect(a.weapons.reportAmmo('Pistol', 70)).toBe(0);
    expect(a.weapons.ammo('Pistol')).toBe(25);
    expect(a.weapons.reportAmmo('Pistol', 80)).toBe('cheat');
    expect(bulletCounter.value - before).toBe(5);
  });
});

describe('Waffenwechsel (PlayerSwitchWeapon)', () => {
  it('nicht besessene Waffe wird entfernt', async () => {
    pw(1).set(H('PISTOL'), 50);
    hold(a, 'PISTOL');
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('PISTOL'), -1, 50);
    expect(pw(1).has(H('PISTOL'))).toBe(false);
    expect(selected.get(1)).toBe(H('UNARMED'));
  });

  it('eigene Schusswaffe: Munition auf Server-Stand, switch_weapon true; Nahkampf → false', async () => {
    a.weapons.giveGun('Pistol', 30, false);
    a.weapons.giveGun('Bat', 0, false);
    hold(a, 'PISTOL');
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('PISTOL'), -1, 30);
    expect(to(1, 'switch_weapon').at(-1)!.args).toEqual([true]);
    hold(a, 'BAT');
    await fire(1, 'iv:weapon:switch', H('PISTOL'), H('BAT'), 22, 0);
    expect(to(1, 'switch_weapon').at(-1)!.args).toEqual([false]);
    expect(a.weapons.ammo('Pistol')).toBe(22);
  });

  it('verbotene Waffe → Anti-Cheat (eindeutig, Checkpoint-Prison statt Bann); Adminlevel 7 nicht', async () => {
    hold(a, 'RPG');
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('RPG'), -1, 1);
    expect(acDetections()).toEqual(['weapon']);
    expect(executed.some((e) => e.sql.includes('`banned`'))).toBe(false);
    expect(executed.some((e) => e.sql.includes('INSERT INTO `ac_case`'))).toBe(true);
    expect(executed.some((e) => e.sql.includes('SET `cpjail` = 1'))).toBe(true);
    executed.length = 0;
    clock += 60_000;
    vi.setSystemTime(clock);
    b.player.data.set('adminlevel', 7);
    hold(b, 'RPG');
    await fire(2, 'iv:weapon:switch', H('UNARMED'), H('RPG'), -1, 1);
    expect(acDetections()).toEqual([]);
  });

  it('Combat MG: Beamte im Dienst ja, sonst Anti-Cheat (OPEN-W1)', async () => {
    Object.assign(a, { fractionId: 2, duty: true });
    a.weapons.giveGun('Combatmg', 100, false);
    hold(a, 'COMBATMG');
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('COMBATMG'), -1, 100);
    expect(acDetections()).toEqual([]);
    expect(to(1, 'switch_weapon').at(-1)!.args).toEqual([true]);
    a.duty = false;
    lastWeaponReset();
    await W.checkWeapons();
    expect(acDetections()).toEqual(['weapon']);
  });

  it('Phase 1b: im Prison/Knast nur unbewaffnet, Waffe bleibt im Besitz', async () => {
    a.weapons.giveGun('Snspistol', 20, false);
    a.cpjail = true;
    hold(a, 'SNSPISTOL');
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('SNSPISTOL'), -1, 20);
    expect(to(1, 'switch_weapon').at(-1)!.args).toEqual([false]);
    expect(a.weapons.has('Snspistol')).toBe(true);
    expect(acDetections()).toEqual([]);
  });

  it('gemeldeter Wechsel, den der Server nicht sieht, wird ignoriert', async () => {
    await fire(1, 'iv:weapon:switch', H('UNARMED'), H('RPG'), -1, 1);
    expect(executed.some((e) => e.sql.includes('banned'))).toBe(false);
  });

  it('Server-Kontrolle erkennt Waffen auch ohne Client-Meldung', async () => {
    pw(1).set(H('PISTOL'), 50);
    hold(a, 'PISTOL');
    await W.checkWeapons();
    expect(pw(1).has(H('PISTOL'))).toBe(false);
  });
});

describe('Einpacken, Fallenlassen', () => {
  it('Assault Rifle mit 95 Schuss → Waffe + 3 Magazine', async () => {
    a.weapons.giveGun('Assaultrifle', 95, false);
    hold(a, 'ASSAULTRIFLE');
    await fire(1, 'inventory_packgun');
    expect([a.inv.getItemAmount(11), a.inv.getItemAmount(17), a.weapons.has('Assaultrifle')]).toEqual([1, 3, false]);
    expect(executed.find((e) => e.sql.includes('log_packgun'))!.params).toEqual([100, 'Assaultrifle']);
  });

  it('SEC-29: im Dienst nur die Staatsversion, nie beide', async () => {
    a.duty = true;
    a.weapons.giveGun('Carbinerifle', 60, false);
    hold(a, 'CARBINERIFLE');
    await W.packGun(a);
    expect([a.inv.getItemAmount(322), a.inv.getItemAmount(338), a.inv.getItemAmount(260), a.inv.getItemAmount(268)]).toEqual([1, 2, 0, 0]);
  });

  it('BUG-36: Pumpshotgun-Magazine zu je 8; Molotov als Stückzahl; Combat Pistol nur ohne Fraktion', async () => {
    a.weapons.giveGun('Pumpshotgun', 16, false);
    hold(a, 'PUMPSHOTGUN');
    await W.packGun(a);
    expect(a.inv.getItemAmount(36)).toBe(2);
    a.weapons.giveGun('Molotov', 3, false);
    hold(a, 'MOLOTOV');
    await W.packGun(a);
    expect(a.inv.getItemAmount(68)).toBe(3);
    a.fractionId = 5;
    a.weapons.giveGun('Combatpistol', 12, false);
    hold(a, 'COMBATPISTOL');
    expect(await W.packGun(a)).toBe(false);
    expect(a.weapons.has('Combatpistol')).toBe(true);
  });

  it('Audit 12.12.2026: Munition je Munitionstyp – kein Dupe mit zwei Waffen desselben Typs', async () => {
    // Pistol und Heavypistol teilen AMMO_PISTOL: Ped-Vorrat = 24 + 36 = 60
    a.weapons.giveGun('Pistol', 24, false);
    a.weapons.giveGun('Heavypistol', 36, false);
    expect(a.weapons.typeAmmo('Pistol')).toBe(60);
    // 40 Schuss mit der Pistole verschossen → Client meldet Typ-Vorrat 20
    expect(a.weapons.reportAmmo('Pistol', 20)).toBe(40);
    expect([a.weapons.ammo('Pistol'), a.weapons.ammo('Heavypistol')]).toEqual([0, 20]);
    // Wechsel setzt den Typ-Vorrat (20), nicht den Stand einer einzelnen Waffe (vorher: Auffüllen)
    hold(a, 'HEAVYPISTOL');
    await fire(1, 'iv:weapon:switch', H('PISTOL'), H('HEAVYPISTOL'), 20, 20);
    expect(pw(1).get(H('HEAVYPISTOL'))).toBe(20);
    // Beide einpacken: zusammen nur 20 Schuss → 1 Magazin à 18 (vorher 2 + 2)
    await W.packGun(a);
    hold(a, 'PISTOL');
    await W.packGun(a);
    expect([a.inv.getItemAmount(19), a.inv.getItemAmount(21)]).toEqual([1, 0]);
  });

  it('Audit 12.12.2026: Einpacken setzt den Typ-Vorrat der übrigen Waffe auf deren Stand', async () => {
    a.weapons.giveGun('Pistol', 24, false);
    a.weapons.giveGun('Heavypistol', 36, false);
    hold(a, 'PISTOL');
    await W.packGun(a);
    expect(pw(1).get(H('HEAVYPISTOL'))).toBe(36);
    expect(a.inv.getItemAmount(21)).toBe(2);
  });

  it('Audit 12.12.2026: unterschiedliche Munitionstypen bleiben getrennt', () => {
    a.weapons.giveGun('Pistol', 24, false);
    a.weapons.giveGun('Assaultrifle', 90, false);
    expect(a.weapons.reportAmmo('Pistol', 10)).toBe(14);
    expect([a.weapons.ammo('Pistol'), a.weapons.ammo('Assaultrifle')]).toEqual([10, 90]);
  });

  it('Fallenlassen entfernt die Waffe in der Hand, 2 s Sperre', async () => {
    a.weapons.giveGun('Pistol', 12, false);
    a.weapons.giveGun('Bat', 0, false);
    hold(a, 'PISTOL');
    await fire(1, 'inventory_dropgun');
    expect(a.weapons.has('Pistol')).toBe(false);
    hold(a, 'BAT');
    await fire(1, 'inventory_dropgun');
    expect(a.weapons.has('Bat')).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    await fire(1, 'inventory_dropgun');
    expect(a.weapons.has('Bat')).toBe(false);
  });
});

describe('Beschlagnahmen (inventory_removeGuns)', () => {
  it('Beamter ab Rang 3: Waffen weg, Glückswurf ins LSPD-Lager', async () => {
    Object.assign(a, { fractionId: 2, fracRank: 3 });
    b.cuffed = true;
    b.weapons.giveGun('Assaultrifle', 30, false);
    b.weapons.giveGun('Pistol', 12, false);
    await W.removeGuns(a, b, () => 0.99);
    expect(b.weapons.active.size).toBe(0);
    expect(executed.find((e) => e.sql.includes('fraction_inventory'))!.params).toEqual([2, 11, 1]);
    expect(notes(2).at(-1)!.text).toBe('Deine Waffen wurden beschlagnahmt!');
  });

  it('nicht gefesselt, zu weit weg (SEC-30) oder schon verstorben: nichts', async () => {
    Object.assign(a, { fractionId: 2, fracRank: 3 });
    b.weapons.giveGun('Pistol', 12, false);
    await W.removeGuns(a, b);
    b.cuffed = true;
    coords.set('2', [20, 0, 0]);
    await W.removeGuns(a, b);
    expect(notes(1).at(-1)!.text).toBe('Du bist zu weit entfernt!');
    coords.set('2', [1, 0, 0]);
    Object.assign(b, { cuffed: false, dead: true, deathTime: 0 });
    await W.removeGuns(a, b);
    expect(notes(1).at(-1)!.text).toBe('Die Person ist bereits verstorben!');
    expect(b.weapons.has('Pistol')).toBe(true);
  });

  it('Gangmitglied (ab Fraktion 11) darf nur Beamten entwaffnen', async () => {
    a.fractionId = 12;
    b.cuffed = true;
    b.weapons.giveGun('Pistol', 12, false);
    await W.removeGuns(a, b);
    expect(b.weapons.has('Pistol')).toBe(true);
    b.fractionId = 3;
    await W.removeGuns(a, b);
    expect(b.weapons.has('Pistol')).toBe(false);
  });
});

describe('Waffen- und Munitions-Items', () => {
  it('Waffen-Item rüstet aus (ab Level 3), zweites Mal: bereits ausgerüstet', async () => {
    a.inv.addItem(13, 2);
    a.level = 2;
    await fire(1, 'inventory_useItem', 13);
    expect(a.weapons.has('Pistol')).toBe(false);
    a.level = 3;
    await fire(1, 'inventory_useItem', 13);
    expect([a.weapons.has('Pistol'), a.inv.getItemAmount(13)]).toEqual([true, 1]);
    await fire(1, 'inventory_useItem', 13);
    expect(notes(1).at(-1)!.text).toBe('Du hast die Waffe bereits ausgerüstet!');
  });

  it('Beamten-Waffe nur im Dienst', async () => {
    a.inv.addItem(90, 1);
    await fire(1, 'inventory_useItem', 90);
    expect(notes(1).at(-1)!.text).toBe('Diese Waffe dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!');
  });

  // WAFFEN2 19.12.2026: Dienst allein reicht nicht – nur Staatsfraktionen (2, 3, 6, 7)
  it('Beamten-Waffe: Dienst ohne Staatsfraktion gesperrt, SAPD im Dienst erlaubt', async () => {
    a.level = 3;
    a.inv.addItem(90, 1);
    a.fractionId = 1;
    a.duty = true;
    await fire(1, 'inventory_useItem', 90);
    expect([a.weapons.has('Pistol'), notes(1).at(-1)!.text]).toEqual([false, 'Diese Waffe dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!']);
    a.fractionId = 2;
    await fire(1, 'inventory_useItem', 90);
    expect(a.weapons.has('Pistol')).toBe(true);
  });

  it('Molotov: nach 5 s value_three Stück, bei vorhandener Waffe dazu', async () => {
    a.inv.addItem(68, 2);
    await fire(1, 'inventory_useItem', 68);
    await vi.advanceTimersByTimeAsync(5000);
    expect(a.weapons.ammo('Molotov')).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    await fire(1, 'inventory_useItem', 68);
    await vi.advanceTimersByTimeAsync(5000);
    expect([a.weapons.ammo('Molotov'), a.inv.hasItem(68)]).toEqual([2, false]);
  });

  it('Munition: ganzer Stapel, 1 s je Packung; ohne Waffe Meldung', async () => {
    a.inv.addItem(21, 2);
    await fire(1, 'inventory_useItem', 21);
    expect(notes(1).at(-1)!.text).toBe('Du hast die Waffe nicht!');
    a.weapons.giveGun('Pistol', 5, false);
    await fire(1, 'inventory_useItem', 21);
    await vi.advanceTimersByTimeAsync(2000);
    expect([a.weapons.ammo('Pistol'), a.inv.hasItem(21), pw(1).get(H('PISTOL'))]).toEqual([29, false, 29]);
    expect(notes(1).at(-1)!.text).toBe('Munition benutzt!');
  });

  it('Gesamtprüfung 13.12.2026: Einpacken/Fallenlassen während des Ladens gesperrt; Waffe weg → Packungen bleiben', async () => {
    a.inv.addItem(21, 2);
    a.weapons.giveGun('Pistol', 5, false);
    hold(a, 'PISTOL');
    await fire(1, 'inventory_useItem', 21);
    expect(a.itemUse).toBe(true);
    await fire(1, 'inventory_packgun');
    await fire(1, 'inventory_dropgun');
    expect(a.weapons.has('Pistol')).toBe(true);
    expect(notes(1).at(-1)!.text).toBe('Du benutzt gerade einen Gegenstand!');
    // Waffe auf anderem Weg weg (z. B. beschlagnahmt) → Abschluss nimmt keine Packungen
    await a.weapons.remove((await import('../src/server/core/db')).db(), 'Pistol');
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.inv.getItemAmount(21)).toBe(2);
    expect(a.itemUse).toBe(false);
    expect(notes(1).at(-1)!.text).toBe('Du hast die Waffe nicht mehr!');
  });
});

describe('Schaden (weaponDamageEvent)', () => {
  const hit = (src: number, weapon: number, damage: number, target = 2) => fire(src, 'weaponDamageEvent', src, { hitGlobalId: target, weaponType: weapon, weaponDamage: damage });
  const applied = (src: number) => to(src, 'iv:dmg:apply').map((e) => e.args[0]);

  // NATIVEDMG 15.12.2026: plausible Treffer gehen nativ durch (Faktor beim Schützen), nur Ausreißer laufen über den Server
  it('lässt plausible Treffer nativ durch; über dem Höchstwert Abbruch und 35 % über den Server', async () => {
    a.weapons.giveGun('Pistol', 50, false);
    await hit(1, H('PISTOL'), 100);
    expect(cancelled).toBe(0);
    expect(applied(2)).toEqual([]);
    await hit(1, H('PISTOL'), 1000);
    expect(cancelled).toBe(1);
    expect(applied(2)).toEqual([350]);
    const { lastHitOf } = await import('../src/server/weapons/damage');
    expect(lastHitOf(b)).toMatchObject({ attackerCharacterId: a.characterId, weaponHash: H('PISTOL') >>> 0 });
  });
  it('Faust zählt ohne Besitz; NPC-Treffer bleiben nativ', async () => {
    await hit(1, H('UNARMED'), 20);
    expect(cancelled).toBe(0); // NATIVEDMG: nativ, kein Waffenbesitz nötig
    expect(applied(2)).toEqual([]);
    await hit(1, H('UNARMED'), 20, 150);
    expect(cancelled).toBe(0);
  });
  it('Treffer mit nicht besessener Waffe wird verworfen und protokolliert (SEC-32)', async () => {
    await hit(1, H('CARBINERIFLE'), 100);
    expect(cancelled).toBe(1);
    expect(applied(2)).toEqual([]);
    expect(executed.some((e) => e.sql.includes('log_anticheat') || String(e.params).includes('nicht besessener'))).toBe(true);
  });
  it('Stun Gun bleibt nativ, Feuerwerk macht keinen Schaden', async () => {
    await hit(1, 911657153, 30);
    expect(cancelled).toBe(0);
    await hit(1, 2138347493, 300);
    expect(cancelled).toBe(1);
    expect(applied(2)).toEqual([]);
  });
});

describe('Beweismittel Munition (373/374/375)', () => {
  it('Plastiktüte sichert Munition in 2,5 m, Auswertung liefert den Fingerabdruck des Täters', async () => {
    const E = await import('../src/server/weapons/evidence');
    a.fractionId = 2;
    a.inv.addItem(374, 1);
    E.dropAmmunition(b.characterId, H('PISTOL'), { x: 2, y: 0, z: 1 });
    await fire(1, 'inventory_useItem', 374);
    expect(a.inv.getItemAmount(374)).toBe(0);
    expect(a.inv.getItemAmount(375)).toBe(1);
    expect(deleted).toContain(500);
    expect(E.ammunitionDrops()).toHaveLength(0);
    expect(notes(1).at(-1)!.text).toContain('sichergestellt');

    // ohne Auswertungsstelle nur Hinweis, Ergebnis ohne Minigame wird verworfen
    await fire(1, 'inventory_useItem', 375);
    expect(notes(1).at(-1)!.text).toContain('Auswertungsstelle');
    await fire(1, 'ammo_minigame_result', true);
    expect(notes(1).at(-1)!.text).toContain('Auswertungsstelle');

    await b.pdInformation.generateFingerprint(recording(fakeDb), b.characterId, () => 0);
    coords.set('1', [487.2, -984.4, 30.7]);
    // 12.12.2026: erst 10 s Vorbereitung mit Balken; Abbruch (E erhöht den Task-Zähler) startet kein Minigame
    await fire(1, 'inventory_useItem', 375);
    expect(to(1, 'progress_value').at(-1)!.args).toEqual([10]);
    expect(to(1, 'ammo_evaluation_start')).toHaveLength(0);
    await fire(1, 'inventory_useItem', 375); // läuft schon → kein zweiter Balken
    expect(to(1, 'progress_value')).toHaveLength(1);
    a.itemUse = false;
    a.task += 1;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(notes(1).at(-1)!.text).toBe('Auswertung abgebrochen. Die Munition bleibt in der Plastiktüte.');
    expect(to(1, 'ammo_evaluation_start')).toHaveLength(0);
    // Phase 4: Abbrechen ohne Ergebnis – Beweis bleibt, ein nachgeschobenes Ergebnis zählt nicht
    await fire(1, 'inventory_useItem', 375);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(to(1, 'ammo_evaluation_start')).toHaveLength(1);
    await fire(1, 'ammo_minigame_cancel');
    expect(notes(1).at(-1)!.text).toBe('Auswertung abgebrochen. Die Munition bleibt in der Plastiktüte.');
    expect(a.inv.getItemAmount(375)).toBe(1);
    const before = notes(1).length;
    await fire(1, 'ammo_minigame_result', true);
    await fire(1, 'ammo_minigame_cancel');
    expect(notes(1)).toHaveLength(before);
    await fire(1, 'inventory_useItem', 375);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(to(1, 'ammo_evaluation_start')).toHaveLength(2);
    await fire(1, 'ammo_minigame_result', true);
    expect(notes(1).at(-1)!.text).toBe('Positives Ergebnis: Fingerabdrücke konnten zugeordnet werden (AAAAAAAA).');
  });
  it('jeder darf mit der Tüte sichern; E ohne Tüte vernichtet die Patrone', async () => {
    const E = await import('../src/server/weapons/evidence');
    a.inv.addItem(374, 1);
    E.dropAmmunition(b.characterId, H('PISTOL'), { x: 1, y: 0, z: 1 });
    await fire(1, 'inventory_useItem', 374);
    expect(a.inv.getItemAmount(375)).toBe(1);
    E.dropAmmunition(b.characterId, H('PISTOL'), { x: 1, y: 0, z: 1 });
    await fire(2, 'press_e');
    expect(E.ammunitionDrops()).toHaveLength(0);
    expect(notes(2).at(-1)!.text).toBe('Du hast die Munition aufgehoben – sie ist weg.');
    // Auswerten bleibt Staatssache
    coords.set('1', [487.2, -984.4, 30.7]);
    await fire(1, 'inventory_useItem', 375);
    expect(to(1, 'ammo_evaluation_start')).toHaveLength(0);
  });

  it('Audit 12.12.2026: Patronen verfallen nach 60 min (Prop gelöscht)', async () => {
    const E = await import('../src/server/weapons/evidence');
    const start = E.ammunitionDrops().length;
    const d = E.dropAmmunition(b.characterId, H('PISTOL'), { x: 50, y: 0, z: 1 });
    E.cleanupAmmunitionDrops(Date.now() + E.AMMUNITION_DROP_TTL_MS - 1);
    expect(E.ammunitionDrops()).toHaveLength(start + 1);
    E.cleanupAmmunitionDrops(Date.now() + E.AMMUNITION_DROP_TTL_MS);
    expect(E.ammunitionDrops()).toHaveLength(start);
    expect(deleted).toContain(d.object);
  });

  it('Fingerabdruck-Kit nur für Staatsfraktionen, auf Person in 3 m', async () => {
    a.inv.addItem(373, 1);
    await fire(1, 'inventory_useItemOnTarget', 373, b.player.accountId);
    expect(notes(1).at(-1)!.text).toBe('Nur Staatsfraktionen können Fingerabdrücke nehmen.');
    a.fractionId = 3;
    await fire(1, 'inventory_useItemOnTarget', 373, b.player.accountId);
    expect(a.inv.getItemAmount(373)).toBe(0);
    expect(b.pdInformation.validFingerprint()).toMatch(/^[A-Z2-9]{8}$/);
    expect(notes(2).at(-1)!.text).toBe('Es wurden deine Fingerabdrücke genommen.');
  });
});

/** WAFFEN2 19.12.2026: Admin-Waffen – nie in der DB, alter Stand beim Abnehmen, nicht zerlegbar, Anti-Cheat ausgenommen */
describe('WAFFEN2 Admin-Waffen', () => {
  const cmd = async (c: Ch, message: string) => {
    const reg = await import('../src/server/chat/registry');
    const words = message.split(' ');
    await reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
  };
  const savedRows = async (c: Ch) => {
    executed.length = 0;
    c.weapons.commitActive();
    c.weapons.markDirty();
    await c.weapons.save(fakeDb);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `character_weapons`'));
    const rows: [string, number][] = [];
    if (ins) for (let i = 0; i < ins.params.length; i += 6) rows.push([String(ins.params[i + 1]), Number(ins.params[i + 2])]);
    return rows;
  };
  beforeEach(() => {
    for (const c of [a, b]) c.weapons.admin.clear();
    a.player.data.set('adminlevel', 8);
  });

  it('vorhandene Advanced 100 → Admin 1000 → abnehmen → wieder 100; gespeichert wird immer 100', async () => {
    a.weapons.giveGun('Advancedrifle', 100, false);
    await cmd(a, '/adminwaffe Advancedrifle 1000');
    expect(a.weapons.ammo('Advancedrifle')).toBe(1000);
    expect(await savedRows(a)).toEqual([['Advancedrifle', 100]]);
    a.weapons.reportAmmo('Advancedrifle', 900);
    await cmd(a, '/adminwaffeweg Advancedrifle');
    expect([a.weapons.has('Advancedrifle'), a.weapons.ammo('Advancedrifle'), a.weapons.isAdminWeapon('Advancedrifle')]).toEqual([true, 100, false]);
  });

  it('neue Admin-Waffe: nie gespeichert, Abnehmen entfernt sie ganz', async () => {
    await cmd(a, '/adminwaffe rpg 5');
    expect(a.weapons.has('Rpg')).toBe(true);
    const rows = await savedRows(a);
    expect(rows.some(([n]) => n === 'Rpg')).toBe(false);
    expect(W.isTemporaryWeapon(a, 'Rpg')).toBe(true);
    await cmd(a, '/adminwaffeweg alle');
    expect([a.weapons.has('Rpg'), W.isTemporaryWeapon(a, 'Rpg')]).toEqual([false, false]);
  });

  it('an anderen Spieler und an alle; Abnehmen nur Admin-Waffen', async () => {
    b.weapons.giveGun('Pistol', 24, false);
    await cmd(a, '/adminwaffe Pistol 250 Ben Test');
    expect([b.weapons.ammo('Pistol'), a.weapons.has('Pistol')]).toEqual([250, false]);
    await cmd(a, '/adminwaffe Carbinerifle 300 alle');
    expect([a.weapons.has('Carbinerifle'), b.weapons.has('Carbinerifle')]).toEqual([true, true]);
    await cmd(a, '/adminwaffeweg alle alle');
    expect([b.weapons.ammo('Pistol'), b.weapons.has('Carbinerifle'), a.weapons.has('Carbinerifle')]).toEqual([24, false, false]);
    expect(notes(1).at(-1)!.text).toContain('wiederhergestellt');
  });

  it('nicht zerlegbar, keine Munition laden, Fallenlassen stellt alten Stand her', async () => {
    await cmd(a, '/adminwaffe Pistol 50');
    hold(a, 'PISTOL');
    expect(await W.packGun(a)).toBe(false);
    expect(notes(1).at(-1)!.text).toBe('Admin-Waffen können nicht zerlegt werden!');
    a.inv.addItem(21, 1);
    await fire(1, 'inventory_useItem', 21);
    expect(notes(1).at(-1)!.text).toBe('Auf Admin-Waffen kann keine Munition geladen werden!');
    await W.dropGun(a);
    expect([a.weapons.has('Pistol'), a.weapons.isAdminWeapon('Pistol')]).toEqual([false, false]);
  });

  it('ohne Recht passiert nichts', async () => {
    b.player.data.set('adminlevel', 0);
    await cmd(b, '/adminwaffe Pistol 50');
    expect(b.weapons.has('Pistol')).toBe(false);
  });
});

/** WAFFEN2 Etappe 4 (19.12.2026): Aufsätze anbringen, an der Waffe speichern, beim Zerlegen behalten, im Inventar entfernen */
describe('WAFFEN2 Aufsätze', () => {
  const comps: [number, number, number][] = [];
  const SUPP = 1400;
  const FLSH = 1401;
  const OFFICER_SUPP = 1450;
  beforeAll(async () => {
    g.GiveWeaponComponentToPed = (ped: number, w: number, comp: number) => comps.push([ped, w, comp]);
    const cat = await import('../src/server/inventory/catalog');
    cat.addItemDef({ ...cat.itemDef(13)!, itemID: SUPP, name: 'Schalldämpfer', type_id: 7, value_one: 'supp', usable: true });
    cat.addItemDef({ ...cat.itemDef(13)!, itemID: FLSH, name: 'Waffen-Taschenlampe', type_id: 7, value_one: 'flsh', usable: true });
    cat.addItemDef({ ...cat.itemDef(13)!, itemID: OFFICER_SUPP, name: 'Beamten Schalldämpfer', type_id: 7, value_one: 'supp', usable: true });
    (await import('../src/server/weapons/variants')).setWeaponVariants([]);
  });
  beforeEach(() => {
    comps.length = 0;
    nextInsertId = null;
  });

  it('anbringen an die Waffe in der Hand, je Art nur einmal, nur passende Waffen', async () => {
    a.inv.addItem(SUPP, 2);
    await fire(1, 'inventory_useItem', SUPP);
    expect(notes(1).at(-1)!.text).toBe('Nimm zuerst die Waffe in die Hand, an die der Aufsatz soll!');
    a.weapons.giveGun('Pistol', 12, false);
    hold(a, 'PISTOL');
    await fire(1, 'inventory_useItem', SUPP);
    expect([a.weapons.attachments('Pistol'), a.inv.getItemAmount(SUPP)]).toEqual([[SUPP], 1]);
    expect(comps.at(-1)).toEqual([a.player.ped, H('PISTOL'), hashOf('COMPONENT_AT_PI_SUPP_02')]);
    await fire(1, 'inventory_useItem', SUPP);
    expect(notes(1).at(-1)!.text).toBe('An dieser Waffe ist bereits ein Aufsatz „Schalldämpfer“!');
    a.weapons.giveGun('Molotov', 1, false);
    hold(a, 'MOLOTOV');
    await fire(1, 'inventory_useItem', SUPP);
    expect(notes(1).at(-1)!.text).toBe('Diese Waffe nimmt keinen Aufsatz „Schalldämpfer“ an!');
  });

  it('Beamten-Aufsatz nur Staatsfraktion im Dienst; Admin-Waffen nehmen keine Aufsätze', async () => {
    a.inv.addItem(OFFICER_SUPP, 1);
    a.weapons.giveGun('Pistol', 12, false);
    hold(a, 'PISTOL');
    await fire(1, 'inventory_useItem', OFFICER_SUPP);
    expect(notes(1).at(-1)!.text).toBe('Diesen Aufsatz dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!');
    Object.assign(a, { fractionId: 2, duty: true });
    await fire(1, 'inventory_useItem', OFFICER_SUPP);
    expect(a.weapons.attachments('Pistol')).toEqual([OFFICER_SUPP]);
    a.player.data.set('adminlevel', 8);
    a.inv.addItem(SUPP, 1);
    a.weapons.giveAdmin('Assaultrifle', 100);
    hold(a, 'ASSAULTRIFLE');
    await fire(1, 'inventory_useItem', SUPP);
    expect(notes(1).at(-1)!.text).toBe('An Admin-Waffen können keine Aufsätze angebracht werden!');
    a.weapons.admin.clear();
  });

  it('gespeichert an der Waffe, geladen und beim Ausgeben wieder angebracht', async () => {
    a.weapons.giveGun('Pistol', 12, false);
    a.weapons.setAttachments('Pistol', [FLSH, SUPP]);
    a.weapons.commitActive();
    a.weapons.markDirty();
    executed.length = 0;
    await a.weapons.save(fakeDb);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `character_weapons`'))!;
    expect(ins.sql).toContain('`attachments` = VALUES(`attachments`)');
    expect(ins.params).toEqual([100, 'Pistol', 12, 0, 0, '1400,1401']);
    weaponRows = [{ weaponHash: 'Pistol', amount: 12, isDuty: 0, isSpecialDuty: 0, attachments: '1400,1401,999' }];
    await a.weapons.load(fakeDb);
    expect(a.weapons.attachments('Pistol')).toEqual([SUPP, FLSH]); // unbekannte IDs fallen weg
    comps.length = 0;
    a.weapons.giveAll();
    expect(comps.map(([, , c]) => c)).toEqual([hashOf('COMPONENT_AT_PI_SUPP_02'), hashOf('COMPONENT_AT_PI_FLSH')]);
  });

  it('zerlegen → Waffen-Item mit Aufsätzen (einmal angelegt), ausrüsten bringt sie wieder an, „Aufsätze entfernen“', async () => {
    a.weapons.giveGun('Pistol', 12, false);
    a.weapons.setAttachments('Pistol', [SUPP]);
    hold(a, 'PISTOL');
    nextInsertId = 5000;
    await W.packGun(a);
    expect([a.inv.getItemAmount(5000), a.inv.getItemAmount(13), a.inv.getItemAmount(21), a.weapons.has('Pistol')]).toEqual([1, 0, 1, false]);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `item_list`'))!.params[0]).toBe('Pistol mit Schalldämpfer');
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `weapon_variant`'))!.params).toEqual([5000, 13, '1400']);
    // gleiche Kombination: kein neues Item
    a.weapons.giveGun('Pistol', 0, false);
    a.weapons.setAttachments('Pistol', [SUPP]);
    executed.length = 0;
    await W.packGun(a);
    expect([a.inv.getItemAmount(5000), executed.some((e) => e.sql.startsWith('INSERT INTO `item_list`'))]).toEqual([2, false]);
    // ausrüsten
    await fire(1, 'inventory_useItem', 5000);
    expect([a.weapons.has('Pistol'), a.weapons.attachments('Pistol'), a.inv.getItemAmount(5000)]).toEqual([true, [SUPP], 1]);
    // Aufsätze entfernen (Slot des Items in der Tasche)
    const slot = a.inv.items.layout!.stacks().find(([, st]) => st.itemId === 5000)![0];
    await fire(1, 'inventory_removeAttachments', slot);
    expect([a.inv.getItemAmount(5000), a.inv.getItemAmount(13), a.inv.getItemAmount(SUPP)]).toEqual([0, 1, 1]);
    expect(notes(1).at(-1)!.text).toBe('Aufsätze entfernt: Schalldämpfer');
    await fire(1, 'inventory_removeAttachments', slot); // kein Waffen-Item mit Aufsätzen mehr dort
    expect(a.inv.getItemAmount(13)).toBe(1);
  });

  it('Item-Liste zeigt die Aufsätze eines Waffen-Items', async () => {
    const V = await import('../src/server/weapons/variants');
    V.setWeaponVariants([{ itemId: 5000, base: 13, att: [SUPP, FLSH] }]);
    expect(V.variantName('Beamten Carbine Rifle MK2', [SUPP, FLSH])).toBe('Beamten Carbine Rifle MK2 mit 2 Aufsätzen');
    expect(V.attachmentLabels([SUPP, FLSH])).toEqual(['Schalldämpfer', 'Waffen-Taschenlampe']);
  });
});
