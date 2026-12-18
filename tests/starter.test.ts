import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * STARTER 17.12.2026: Startpaket einmal je Account, Login-Bonus der ersten Tage (je Kalendertag einmal), Closed-Alpha-
 * Teilnahme. Die SQL-Schritte werden auf kleinen Tabellen nachgespielt (Sperre über Primärschlüssel/bedingtes UPDATE).
 */
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetPlayerPing: () => 30,
  GetEntityCoords: () => [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

let today = '2026-12-17';
const starterRows = new Map<number, { login_days: number; last_bonus_date: string | null; character: number }>();
const alphaRows = new Map<number, { days: number; last_day: string; reward_amount?: number | null }>();
const ownedVehicles: SqlParam[][] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `vehicles`')) return (p[0] === 'asea' ? [{ id: 42 }] : []) as unknown as T[];
    if (sql.includes('FROM `account_starter`')) return [{ login_days: starterRows.get(Number(p[0]))?.login_days ?? 0 }] as unknown as T[];
    if (sql.includes('FROM `account_alpha`')) {
      const r = alphaRows.get(Number(p[0]));
      return (r ? [{ reward_amount: r.reward_amount ?? null, days: r.days }] : []) as unknown as T[];
    }
    return [];
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT IGNORE INTO `account_starter`')) {
      if (starterRows.has(Number(p[0]))) return { affectedRows: 0, insertId: 0 };
      starterRows.set(Number(p[0]), { login_days: 0, last_bonus_date: null, character: Number(p[1]) });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `account_starter`')) {
      const r = starterRows.get(Number(p[0]));
      if (!r || r.login_days >= Number(p[1]) || (r.last_bonus_date !== null && r.last_bonus_date >= today)) return { affectedRows: 0, insertId: 0 };
      r.login_days++;
      r.last_bonus_date = today;
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `account_alpha`')) {
      const r = alphaRows.get(Number(p[0]));
      if (!r) alphaRows.set(Number(p[0]), { days: 1, last_day: today });
      else {
        r.days += r.last_day < today ? 1 : 0;
        r.last_day = today;
      }
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `account_alpha` SET `reward_at`')) {
      // reward_amount = base + LEAST(days, maxDays) * perDay, nur wenn noch nicht ausgezahlt
      const r = alphaRows.get(Number(p[3]));
      if (!r || r.reward_amount != null) return { affectedRows: 0, insertId: 0 };
      r.reward_amount = Number(p[0]) + Math.min(r.days, Number(p[1])) * Number(p[2]);
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `character_vehicles`')) {
      ownedVehicles.push([...p]);
      return { affectedRows: 1, insertId: ownedVehicles.length };
    }
    return { affectedRows: 0, insertId: 0 };
  },
};

let S: typeof import('../src/server/economy/starter');
let settings: typeof import('../src/server/core/server-settings');
let garages: typeof import('../src/server/vehicles/garage');

function char(accountId: number, characterId: number) {
  const items = new Map<number, number>();
  const money = { bank: 0, hand: 0, log: [] as string[] };
  const c = {
    accountId,
    characterId,
    created: true,
    money,
    items,
    bankTransaction: (title: string, n: number) => {
      money.bank += n;
      money.log.push(title);
    },
    handTransaction: (title: string, n: number) => {
      money.hand += n;
      money.log.push(title);
    },
    inv: {
      canAddItem: (_id: number, amount: number) => amount <= 5,
      addItem: (id: number, amount: number) => items.set(id, (items.get(id) ?? 0) + amount),
    },
  };
  return c as unknown as import('../src/server/character/character').Character & { money: typeof money; items: typeof items };
}

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 1, name: 'Verbandskasten', weight: 0.5 },
    { itemID: 80, name: 'Wasserflasche', weight: 0.3 },
    { itemID: 85, name: 'Burger', weight: 0.3 },
  ]);
  settings = await import('../src/server/core/server-settings');
  garages = await import('../src/server/vehicles/garage');
  S = await import('../src/server/economy/starter');
});

beforeEach(() => {
  settings.resetSettingValues();
  starterRows.clear();
  alphaRows.clear();
  ownedVehicles.length = 0;
  today = '2026-12-17';
  const base = { r: 0, fractionId: 0, fractionGarage: false, invisible: false, ped: '', spawns: [] };
  garages.setGarages([
    { ...base, id: 1, name: 'Weit weg', type: 0, x: 2000, y: 2000, z: 0 },
    { ...base, id: 2, name: 'Flughafen', type: 0, x: -1000, y: -2700, z: 0 },
    { ...base, id: 3, name: 'Fraktion nah', type: 0, x: -1083, y: -2720, z: 0, fractionGarage: true, fractionId: 1 },
    { ...base, id: 4, name: 'Bootsgarage nah', type: 2, x: -1080, y: -2720, z: 0 },
  ]);
});

describe('Startpaket', () => {
  it('einmal je Account: Bankgeld, Items, Fahrzeug in der nächsten öffentlichen Auto-Garage', async () => {
    const c = char(7, 70);
    const got = await S.grantStarterPackage(c, fakeDb);
    expect(got).toEqual(['10.000 $ aufs Konto', '1 × Verbandskasten', '5 × Wasserflasche', '5 × Burger', 'Starterfahrzeug in der Garage „Flughafen“']);
    expect(c.money.bank).toBe(10_000);
    expect([...c.items]).toEqual([[1, 1], [80, 5], [85, 5]]);
    expect(ownedVehicles).toEqual([[42, 70, 2]]);
    // zweiter Charakter desselben Accounts: nichts
    const second = char(7, 71);
    expect(await S.grantStarterPackage(second, fakeDb)).toBeNull();
    expect(second.money.bank).toBe(0);
    expect(ownedVehicles).toHaveLength(1);
  });

  it('Einstellungen: aus, anderes Fahrzeug, unbekanntes Fahrzeug, Item zu viel; nicht fertig erstellte Charaktere nichts', async () => {
    await settings.setSetting(fakeDb, 'starter.enabled', false, 1);
    expect(await S.grantStarterPackage(char(1, 10), fakeDb)).toBeNull();
    await settings.setSetting(fakeDb, 'starter.enabled', true, 1);
    await settings.setSetting(fakeDb, 'starter.vehicle', 'panto', 1); // nicht im (nachgebildeten) Katalog
    await settings.setSetting(fakeDb, 'starter.item2Amount', 9, 1); // passt nicht
    await settings.setSetting(fakeDb, 'starter.hand', 500, 1);
    const c = char(2, 20);
    const got = await S.grantStarterPackage(c, fakeDb);
    expect(got).toEqual(['10.000 $ aufs Konto', '500 $ Bargeld', '1 × Verbandskasten', '5 × Burger']);
    expect(ownedVehicles).toHaveLength(0);
    const draft = char(3, 30);
    (draft as { created: boolean }).created = false;
    expect(await S.grantStarterPackage(draft, fakeDb)).toBeNull();
    expect(starterRows.has(3)).toBe(false);
  });

  it('nächste Garage: nur sichtbare öffentliche Auto-Garagen', () => {
    expect(S.starterGarage()!.id).toBe(2);
    expect(S.starterGarage([])).toBeNull();
  });
});

describe('Login-Bonus', () => {
  it('je Kalendertag einmal, höchstens N Tage, nur mit Startpaket', async () => {
    const c = char(9, 90);
    expect(await S.grantLoginBonus(c, fakeDb)).toBeNull(); // ohne Startpaket
    await S.grantStarterPackage(c, fakeDb);
    expect(await S.grantLoginBonus(c, fakeDb)).toEqual({ day: 1, of: 7, amount: 1_500 });
    expect(await S.grantLoginBonus(c, fakeDb)).toBeNull(); // derselbe Tag
    for (let d = 18; d <= 30; d++) {
      today = `2026-12-${d}`;
      await S.grantLoginBonus(c, fakeDb);
    }
    expect(starterRows.get(9)!.login_days).toBe(7);
    expect(c.money.log.filter((t) => t.startsWith('Login-Bonus'))).toHaveLength(7);
    expect(c.money.bank).toBe(10_000 + 7 * 1_500);
  });
});

describe('Closed Alpha', () => {
  it('Teilnahme und Spieltage je Account; aus → nichts', async () => {
    await S.recordAlpha(5, fakeDb);
    await S.recordAlpha(5, fakeDb);
    today = '2026-12-18';
    await S.recordAlpha(5, fakeDb);
    expect(alphaRows.get(5)).toEqual({ days: 2, last_day: '2026-12-18' });
    await settings.setSetting(fakeDb, 'alpha.active', false, 1);
    await S.recordAlpha(6, fakeDb);
    expect(alphaRows.has(6)).toBe(false);
  });
});

describe('Alpha-Belohnung (ALPHAREWARD 18.12.2026)', () => {
  it('Formel: Grundbetrag + Betrag je Spieltag, höchstens N Tage', () => {
    expect(S.alphaRewardAmount(0, 10_000, 1_000, 14)).toBe(10_000);
    expect(S.alphaRewardAmount(5, 10_000, 1_000, 14)).toBe(15_000);
    expect(S.alphaRewardAmount(30, 10_000, 1_000, 14)).toBe(24_000);
    expect(S.alphaRewardAmount(-3, 10_000, 1_000, 14)).toBe(10_000);
  });

  it('erst nach der Alpha, einmal je Account, nur für erfasste Accounts', async () => {
    alphaRows.set(5, { days: 6, last_day: '2026-12-20' });
    alphaRows.set(6, { days: 40, last_day: '2026-12-31' });
    const c = char(5, 50);
    // Alpha läuft noch → nichts
    expect(await S.grantAlphaReward(c, fakeDb)).toBeNull();
    await settings.setSetting(fakeDb, 'alpha.active', false, 1);
    expect(await S.grantAlphaReward(c, fakeDb)).toEqual({ amount: 16_000, days: 6 });
    expect(c.money.bank).toBe(16_000);
    expect(c.money.log).toEqual(['Alpha-Belohnung']);
    // zweiter Spawn / anderer Charakter desselben Accounts → nichts mehr
    expect(await S.grantAlphaReward(char(5, 51), fakeDb)).toBeNull();
    // Deckel bei 14 Tagen
    expect(await S.grantAlphaReward(char(6, 60), fakeDb)).toEqual({ amount: 24_000, days: 40 });
    // nicht in der Alpha → nichts
    expect(await S.grantAlphaReward(char(7, 70), fakeDb)).toBeNull();
  });

  it('abschaltbar; Werte aus den Einstellungen; nicht fertig erstellte Charaktere nichts', async () => {
    alphaRows.set(8, { days: 3, last_day: '2026-12-20' });
    await settings.setSetting(fakeDb, 'alpha.active', false, 1);
    await settings.setSetting(fakeDb, 'alpha.reward', false, 1);
    expect(await S.grantAlphaReward(char(8, 80), fakeDb)).toBeNull();
    await settings.setSetting(fakeDb, 'alpha.reward', true, 1);
    const draft = char(8, 81);
    (draft as { created: boolean }).created = false;
    expect(await S.grantAlphaReward(draft, fakeDb)).toBeNull();
    await settings.setSetting(fakeDb, 'alpha.rewardBase', 5_000, 1);
    await settings.setSetting(fakeDb, 'alpha.rewardPerDay', 2_000, 1);
    await settings.setSetting(fakeDb, 'alpha.rewardMaxDays', 2, 1);
    expect(await S.grantAlphaReward(char(8, 82), fakeDb)).toEqual({ amount: 9_000, days: 3 });
  });
});
