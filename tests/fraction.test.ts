import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-01 Fraktionskern, Streifen und Einsätze. */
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
  RemoveAllPedWeapons: () => undefined,
  GetHashKey: (s: string) => s.length,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const tables: Record<string, Row[]> = {};
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    const m = sql.match(/FROM `(\w+)`/);
    return (tables[m?.[1] ?? ''] ?? []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};
(fakeDb as unknown as { transaction: unknown }).transaction = async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb);

type Ch = import('../src/server/character/character').Character;
let a: Ch; // LSPD-Beamter (Fraktion 2)
let g2: Ch; // Gang (Fraktion 12)
let F: typeof import('../src/server/fraction/core');
let ST: typeof import('../src/server/fraction/streifen');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const LOCKER = { x: 100, y: 100, z: 30 };
const GANG_LOCKER = { x: 500, y: 500, z: 30 };
const BANK = { x: 120, y: 100, z: 30 };

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  tables.fraction = [
    { id: 2, name: 'SAPD', storageX: 0, storageY: 0, storageZ: 0, storageSize: 700, money: 1000, blipColor: 3, vehColor: 0, fractionGarage: null },
    { id: 12, name: 'LCN', storageX: 0, storageY: 0, storageZ: 0, storageSize: 700, money: 50, blipColor: 3, vehColor: 0, fractionGarage: 9 },
  ];
  tables.fraction_weapon = [
    { id: 1, fractionID: 2, title: 'Weste', description: 'Schutz', function: null, fractionRank: 0, isgtf: 0, isfmedic: 0, type: 0, itemID: 13, price: 0, wf_check: 0 },
    { id: 2, fractionID: 2, title: 'Pistole', description: 'Dienstwaffe', function: 'nativeUI_gun_pistol', fractionRank: 3, isgtf: 0, isfmedic: 0, type: 0, itemID: null, price: null, wf_check: 0 },
    { id: 3, fractionID: 2, title: 'SWAT-Gewehr', description: 'GTF', function: null, fractionRank: 0, isgtf: 1, isfmedic: 0, type: 1, itemID: 14, price: 0, wf_check: 0 },
    { id: 4, fractionID: 12, title: 'Dietrich', description: 'Werkzeug', function: null, fractionRank: 0, isgtf: 0, isfmedic: 0, type: 0, itemID: 13, price: 250, wf_check: 0 },
    { id: 5, fractionID: 12, title: 'Gewehr', description: '', function: '', fractionRank: 0, isgtf: 0, isfmedic: 0, type: 0, itemID: 14, price: 100, wf_check: 1 },
    { id: 6, fractionID: 12, title: 'Messer', description: '', function: '', fractionRank: 0, isgtf: 0, isfmedic: 0, type: 0, itemID: 15, price: 10, wf_check: 0 },
  ];
  tables.fraction_enter = [];
  tables.fraction_interaction = [
    { id: 1, ...LOCKER, fractionID: 2 },
    { id: 2, ...GANG_LOCKER, fractionID: 12 },
  ];
  tables.fraction_bank = [{ ...BANK, fractionID: 2 }];
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 13, name: 'Schutzweste', weight: 1 },
    { itemID: 14, name: 'Gewehr', weight: 1, type_id: 3 },
    { itemID: 15, name: 'Messer', weight: 0, type_id: 3 },
    { itemID: 32, name: 'Aufsatz', weight: 0, type_id: 7 },
    { itemID: 29, name: 'Eisen', weight: 0 },
    { itemID: 222, name: 'Planken', weight: 0 },
    { itemID: 224, name: 'Zement', weight: 0 },
    { itemID: 31, name: 'Pistolenmunition', weight: 0, type_id: 4 },
  ]);
  F = await import('../src/server/fraction/core');
  ST = await import('../src/server/fraction/streifen');
  await F.loadFractions(fakeDb);
  F.registerFractionCore();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 2, 5, 'Anna');
  g2 = mk(2, 12, 11, 'Gino');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  a.duty = false;
  a.specialduty = false;
  a.gtf = false;
  a.isLeitstelle = false;
  a.suspend = null;
  coords.set(1, [LOCKER.x, LOCKER.y, LOCKER.z]);
  coords.set(2, [GANG_LOCKER.x, GANG_LOCKER.y, GANG_LOCKER.z]);
  ST.resetStreifen();
});

const pressE = async (src: number) => {
  const { pressE } = await import('../src/server/keypress/press-e');
  const c = src === 1 ? a : g2;
  await pressE(c.player, c);
};

describe('Laden', () => {
  it('Fraktionen, Ausrüstung, Garage-Standard 6', () => {
    expect(F.fractionById(2)).toMatchObject({ name: 'SAPD', garageId: 6, money: 1000 });
    expect(F.fractionById(12)!.garageId).toBe(9);
    expect(F.fractionById(2)!.weapons.map((w) => w.itemID)).toEqual([13, -1, 14]);
  });
});

describe('Fraktionsmenü und Dienst', () => {
  it('SEC-59: Dienst nur nach geöffnetem Menü am Spind', async () => {
    await call('nativeUI_changeDuty', 1);
    expect(a.duty).toBe(false);
    await pressE(1);
    const menu = JSON.parse(String(to(1, 'window_show')[0]!.args[1]));
    expect(menu.windowTitle).toBe('SAPD');
    expect(menu.options.map((o: { function: string }) => o.function)).toEqual(['nativeUI_close', 'nativeUI_changeDuty', 'nativeUI_equipment', 'nativeUI_weapons', 'nativeUI_ammo']);
    coords.set(1, [0, 0, 0]); // weggegangen
    await call('nativeUI_changeDuty', 1);
    expect(a.duty).toBe(false);
    coords.set(1, [LOCKER.x, LOCKER.y, LOCKER.z]);
    await call('nativeUI_changeDuty', 1);
    expect(a.duty).toBe(true);
    expect(executed.find((e) => e.sql.includes('SET `duty`'))!.params).toEqual([1, 100]);
    expect(to(1, 'switch_weapon_duty').at(-1)!.args).toEqual([true]);
    expect(notes(1)).toContain('Du meldest dich zum Dienst!');
  });
  it('Suspendierung und Leitstelle beim Dienstende', async () => {
    await pressE(1);
    a.suspend = new Date(Date.now() + 60_000);
    await call('nativeUI_changeDuty', 1);
    expect(notes(1).at(-1)).toMatch(/^Du bist bis \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} Uhr suspendiert und kannst dich nicht in den Dienst melden!$/); // 13.12.2026: mit Dauer
    a.suspend = null;
    a.duty = true;
    a.isLeitstelle = true;
    const released: number[] = [];
    F.onLeitstelleReleased((c) => released.push(c.characterId));
    await call('nativeUI_changeDuty', 1);
    expect(a.duty).toBe(false);
    expect(a.isLeitstelle).toBe(false);
    expect(released).toEqual([100]);
    expect(notes(1)).toContain('Die Leitstelle (911) wurde freigegeben.');
  });
  it('Spezialdienst trägt aus allen Streifen aus', async () => {
    a.duty = true;
    a.gtf = true;
    const s = ST.createStreife('Adam-1', 5, 2);
    ST.addStreifenMember(s.id, 'anna test');
    await pressE(1);
    await call('nativeUI_changespecialDuty', 1);
    expect(a.specialduty).toBe(true);
    expect(s.members).toEqual([]);
    expect(notes(1)).toContain('Du wurdest aus allen Streifen als Mitglied entfernt.');
  });
});

describe('Ausrüstung', () => {
  it('Liste nach Rang/Spezialisierung; Preis kommt aus der Datenbank', async () => {
    await pressE(1);
    const m = F.equipmentMenu(a.player, a, 0)!;
    // WAFFEN2: Name aus dem Item, alter Funktions-Eintrag (Pistole ohne Item) nicht mehr sichtbar
    expect(m.options.map((o) => o.title)).toEqual(['Exit', 'R0 Schutzweste']);
    expect(m.options[1]!.function).toBe('fraction_buy_item|1');
    expect(F.equipmentMenu(a.player, a, 1)!.options.map((o) => o.title)).toEqual(['Exit', 'Keine Waffen verfügbar']); // GTF-Gewehr ohne Spezialdienst nicht
    await call('fraction_buy_item', 1, '1');
    expect(notes(1).at(-1)).toBe('Du bist nicht im Dienst!');
    a.duty = true;
    await call('fraction_buy_item', 1, '1');
    expect(a.inv.getItemAmount(13)).toBe(1);
    await call('fraction_buy_item', 1, '2'); // alter Eintrag ohne Item
    expect(notes(1).at(-1)).toBe('Item nicht gefunden oder nicht berechtigt!');
    await call('fraction_buy_item', 1, '13|0|Weste|Schutz'); // altes Format
    expect(notes(1).at(-1)).toBe('Ungültige Daten.');
  });
  it('12.12.2026: Rekrut (Rang 0) erhält die Ausrüstung von Rang 1', async () => {
    expect([F.equipmentRank(0), F.equipmentRank(1), F.equipmentRank(7)]).toEqual([1, 1, 7]);
    const rank = a.fracRank;
    a.fracRank = 0;
    await pressE(1);
    const ws = F.fractionById(2)!.weapons;
    ws.push({ id: 90, title: 'Funk', function: '', description: 'Funkgerät', rank: 1, isgtf: false, isfmedic: false, type: 0, itemID: 29, price: 0, wfCheck: false });
    try {
      expect(F.equipmentMenu(a.player, a, 0)!.options.map((o) => o.title)).toEqual(['Exit', 'R0 Schutzweste', 'R1 Eisen']);
    } finally {
      ws.pop();
      a.fracRank = rank;
    }
  });
  it('BUG-74: Gangs nehmen ohne Dienst, kaufen von der Bank', async () => {
    g2.moneyBank = 1000;
    await pressE(2);
    await call('fraction_buy_item', 2, '4'); // Ausrüstungsliste nie geöffnet
    expect(g2.inv.getItemAmount(13)).toBe(0);
    await call('nativeUI_equipment', 2);
    expect(JSON.parse(String(to(2, 'nativeUI_sendData').at(-1)!.args[0])).options[1].function).toBe('fraction_buy_item|4');
    await call('fraction_buy_item', 2, '4');
    expect(g2.inv.getItemAmount(13)).toBe(1);
    expect(g2.moneyBank).toBe(750);
  });
  it('EQUIPNOTE: Meldung mit Menge, Name und Preis; Munition mit Mengeneingabe', async () => {
    g2.moneyBank = 1000;
    g2.inv.removeItems();
    await pressE(2);
    await call('nativeUI_equipment', 2);
    await call('fraction_buy_item', 2, '4');
    expect(notes(2).at(-1)).toMatch(/^Du hast 1x .+ für 250 \$ gekauft\.$/);
    const ws = F.fractionById(12)!.weapons;
    ws.push({ id: 91, title: 'Munition', function: '', description: 'Magazin', rank: 0, isgtf: false, isfmedic: false, type: 2, itemID: 31, price: 5, wfCheck: false });
    try {
      await call('nativeUI_ammo', 2);
      await call('fraction_buy_item', 2, '91');
      const shown = to(2, 'window_show').at(-1)!;
      expect(shown.args[0]).toBe('Amount');
      expect(JSON.parse(String(shown.args[1])).accept).toBe('fraction_buy_ammo');
      await call('fraction_buy_ammo', 2, 'abc');
      expect(notes(2).at(-1)).toMatch(/Menge von 1 bis 250/);
      await call('fraction_buy_item', 2, '91');
      await call('fraction_buy_ammo', 2, '10');
      expect(g2.inv.getItemAmount(31)).toBe(10);
      expect(g2.moneyBank).toBe(700);
      expect(notes(2).at(-1)).toMatch(/^Du hast 10x .+ für 50 \$ gekauft\.$/);
      await call('fraction_buy_ammo', 2, '5'); // ohne neue Auswahl
      expect(g2.inv.getItemAmount(31)).toBe(10);
    } finally {
      ws.pop();
    }
  });
  it('EQUIPNOTE: kostenlose Entnahme meldet das Item', async () => {
    a.duty = true;
    await pressE(1);
    await call('nativeUI_equipment', 1);
    await call('fraction_buy_item', 1, '1');
    expect(notes(1).at(-1)).toMatch(/^Du hast 1x .+ aus dem Ausrüstungslager genommen\.$/);
  });
  // WAFFEN2 19.12.2026: Bad-Fraktion sieht Einträge mit Haken nur, solange niemand in einer Waffenfraktion ist
  it('WAFFEN2: Waffenfraktions-Prüfung nur für Einträge mit Haken', async () => {
    const R = await import('../src/server/fraction/locker-rules');
    await pressE(2);
    R.setWeaponFractionMembers(0);
    expect(F.equipmentMenu(g2.player, g2, 1)!.options.map((o) => o.title)).toEqual(['Exit', 'R0 Gewehr (100 $)', 'R0 Messer (10 $)']);
    R.setWeaponFractionMembers(1);
    expect(F.equipmentMenu(g2.player, g2, 1)!.options.map((o) => o.title)).toEqual(['Exit', 'R0 Messer (10 $)']);
    g2.moneyBank = 1000;
    await call('nativeUI_weapons', 2);
    await call('fraction_buy_item', 2, '5');
    expect(notes(2).at(-1)).toBe('Item nicht gefunden oder nicht berechtigt!');
    R.setWeaponFractionMembers(0);
  });
  it('19.12.2026: Staats-Haken – Eintrag nur im Spezialdienst (z. B. Carbine R0 für SWAT)', async () => {
    const ws = F.fractionById(2)!.weapons;
    ws.push({ id: 92, title: 'Carbine', function: '', description: '', rank: 0, isgtf: false, isfmedic: false, type: 1, itemID: 14, price: 0, wfCheck: true });
    try {
      Object.assign(a, { duty: true, specialduty: false });
      await pressE(1);
      expect(F.equipmentMenu(a.player, a, 1)!.options.map((o) => o.title)).toEqual(['Exit', 'Keine Waffen verfügbar']);
      await call('fraction_buy_item', 1, '92');
      expect(notes(1).at(-1)).toBe('Item nicht gefunden oder nicht berechtigt!');
      a.specialduty = true;
      expect(F.equipmentMenu(a.player, a, 1)!.options.map((o) => o.title)).toEqual(['Exit', 'R0 Gewehr']);
    } finally {
      ws.pop();
      a.specialduty = false;
    }
  });
  it('WAFFEN2: Kategorie kommt aus dem ItemType', async () => {
    const R = await import('../src/server/fraction/locker-rules');
    expect([R.lockerCategory(13), R.lockerCategory(14), R.lockerCategory(31), R.lockerCategory(32), R.lockerCategory(999)]).toEqual([0, 1, 2, 3, null]);
  });
  it('Lagerausbau: Kosten steigen je Ausbaustufe', async () => {
    const { fractionStorage } = await import('../src/server/fraction/storage');
    const bag = await fractionStorage(12);
    bag.load(29, 300);
    bag.load(222, 300);
    bag.load(224, 300);
    await pressE(2);
    await call('nativeUI_upgradeStorage', 2);
    // 700 → 2 Stufen über 500: Faktor 1,5·1,32² = 2,6136 → 314/131/78
    expect(notes(2).at(-1)).toBe('Du hast nicht genug Ressourcen! Benötigt: 314x Eisen 131x Planken 78x Zement');
    bag.load(29, 400);
    await call('nativeUI_upgradeStorage', 2);
    expect(F.fractionById(12)!.storageSize).toBe(800);
    expect(bag.amount(29)).toBe(86);
  });
});

describe('Gesamtprüfung 13.12.2026', () => {
  it('Leitstellen-Freigabe nennt die tatsächlich gehaltene Leitstelle (Fraktion bzw. 999)', async () => {
    a.duty = true;
    a.gtf = true;
    a.isLeitstelle = true;
    await pressE(1);
    await call('nativeUI_changespecialDuty', 1);
    expect(a.specialduty).toBe(true);
    expect(notes(1)).toContain('Die Leitstelle (911) wurde freigegeben.');
    expect(notes(1)).toContain('Du hast die Fraktions-Leitstelle automatisch abgelegt.');
    emitted.length = 0;
    a.isLeitstelle = true; // Spezial-Leitstelle übernommen
    await pressE(1);
    await call('nativeUI_changespecialDuty', 1);
    expect(a.specialduty).toBe(false);
    expect(notes(1)).toContain('Die Leitstelle (999) wurde freigegeben.');
    expect(notes(1)).toContain('Du hast die Spezialdienst-Leitstelle automatisch abgelegt.');
    emitted.length = 0;
    a.specialduty = true;
    a.isLeitstelle = true;
    await F.endDutyStatus(a, { specialduty: true });
    expect(notes(1)).toContain('Die Leitstelle (999) wurde freigegeben.');
  });

  it('applyDutyStatus (/dienst, /specialdienst, /sf): Waffensätze werden gesichert und gewechselt, nicht verdoppelt', async () => {
    a.weapons.sets.normal.clear();
    a.weapons.sets.duty.clear();
    a.weapons.sets.specialDuty.clear();
    a.weapons.active = new Map([['weapon_pistol', { ammo: 12 } as never]]);
    await F.applyDutyStatus(a, { duty: true, specialduty: false });
    expect(a.duty).toBe(true);
    expect([...a.weapons.sets.normal.keys()]).toEqual(['weapon_pistol']);
    expect(a.weapons.active.size).toBe(0);
    expect(to(1, 'switch_weapon_duty').at(-1)!.args).toEqual([true]);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `characters` SET `duty` = ?, `specialduty` = ?') && e.params[0] === 1)).toBe(true);
    a.isLeitstelle = true;
    await F.applyDutyStatus(a, { duty: true, specialduty: true });
    expect(a.specialduty).toBe(true);
    expect(a.isLeitstelle).toBe(false); // Fraktions-Leitstelle abgegeben
    expect(notes(1)).toContain('Die Leitstelle (911) wurde freigegeben.');
    expect(to(1, 'switch_weapon_specialduty').at(-1)!.args).toEqual([true]);
    executed.length = 0;
    await F.applyDutyStatus(a, { duty: false, specialduty: false }, { persist: false });
    expect([a.duty, a.specialduty]).toEqual([false, false]);
    expect([...a.weapons.active.keys()]).toEqual(['weapon_pistol']);
    // persist: false betrifft den Charakter; die Dienstzeiterfassung (DUTY, duty_session) schreibt ihren Abschnitt trotzdem
    expect(executed.filter((e) => e.sql.includes('`characters`'))).toHaveLength(0);
    a.weapons.sets.normal.clear();
    a.weapons.active = new Map();
  });

  it('Lagerausbau kann nicht doppelt gleichzeitig ausgelöst werden', async () => {
    const { fractionStorage } = await import('../src/server/fraction/storage');
    const bag = await fractionStorage(12);
    bag.load(29, 5000);
    bag.load(222, 5000);
    bag.load(224, 5000);
    const before = F.fractionById(12)!.storageSize;
    await Promise.all([F.upgradeStorage(g2.player, g2), F.upgradeStorage(g2.player, g2)]);
    expect(F.fractionById(12)!.storageSize).toBe(before + 100);
    expect(notes(2)).toContain('Der Lagerausbau wird bereits durchgeführt.');
  });

  it('FRAKRECHTE 16.12.2026: Lagerausbau ab Rang 11 (storageUpgrade); tiefer nur mit Recht, Menüpunkt folgt dem Recht', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    const { fractionStorage } = await import('../src/server/fraction/storage');
    const bag = await fractionStorage(12);
    bag.load(29, 5000);
    bag.load(222, 5000);
    bag.load(224, 5000);
    const hasMenu = () => JSON.parse(String(to(2, 'window_show').at(-1)!.args[1])).options.some((o: { function: string }) => o.function === 'nativeUI_upgradeStorage');
    F.fractionById(12)!.storageSize = 700; // Höchstgröße 1000 – Platz für zwei Ausbauten
    const before = 700;
    g2.fracRank = 10;
    try {
      await pressE(2);
      expect(hasMenu()).toBe(false);
      await F.upgradeStorage(g2.player, g2);
      expect(F.fractionById(12)!.storageSize).toBe(before);
      await MR.setRankRight(12, 'storageUpgrade', 10, 1);
      await pressE(2);
      expect(hasMenu()).toBe(true);
      await F.upgradeStorage(g2.player, g2);
      expect(F.fractionById(12)!.storageSize).toBe(before + 100);
      MR.resetRankRights();
      await MR.loadMemberRights(fakeDb);
      await MR.setMemberRight(12, g2.characterId, 'storageUpgrade', true, 1);
      await F.upgradeStorage(g2.player, g2);
      expect(F.fractionById(12)!.storageSize).toBe(before + 200);
    } finally {
      g2.fracRank = 11;
      MR.resetRankRights();
      MR.resetMemberRightsCache();
    }
  });
});

describe('Fraktionsbank', () => {
  it('SEC-59: nur am Bankpunkt, keine negativen Beträge, Rang 10 zum Abheben', async () => {
    a.moneyHand = 500;
    await call('fractionbank_deposit', 1, 100); // am Spind, nicht an der Bank
    expect(F.fractionById(2)!.money).toBe(1000);
    coords.set(1, [BANK.x, BANK.y, BANK.z]);
    await call('fractionbank_deposit', 1, -100);
    expect(F.fractionById(2)!.money).toBe(1000);
    await call('fractionbank_deposit', 1, 100);
    expect(F.fractionById(2)!.money).toBe(1100);
    expect(a.moneyHand).toBe(400);
    expect(executed.find((e) => e.sql.includes('log_fraction_money'))!.params).toEqual([100, 1100, 100, 'Anna Test hat Geld eingezahlt', 2]);
    await call('fractionbank_withdraw', 1, 50);
    expect(F.fractionById(2)!.money).toBe(1100);
    a.fracRank = 10;
    await call('fractionbank_withdraw', 1, 50);
    expect(F.fractionById(2)!.money).toBe(1050);
    // 12.12.2026: Rekruten (Rang 0) dürfen einzahlen
    a.fracRank = 0;
    await call('fractionbank_deposit', 1, 50);
    expect(F.fractionById(2)!.money).toBe(1100);
    a.fracRank = 5;
  });
});

describe('Fraktionsbank – Tageslimit und Meldung an die Leitung (12.12.2026)', () => {
  const S = () => import('../src/server/core/server-settings');
  let leader: Ch;
  const queries: { sql: string; params: readonly SqlParam[] }[] = [];
  const origQuery = fakeDb.query;
  let todayTotal: number | Error = 0;
  beforeAll(async () => {
    const chars = await import('../src/server/character/character');
    const { players } = await import('../src/server/core/player');
    const p = players.get(3);
    p.accountId = 30;
    leader = new chars.Character(p, 30, 300);
    leader.firstname = 'Lea';
    leader.lastname = 'Chef';
    leader.loaded = true;
    leader.online = true;
    leader.fractionId = 2;
    leader.fracRank = 12;
    chars.characters.set(30, leader);
  });
  beforeEach(() => {
    queries.length = 0;
    todayTotal = 0;
    fakeDb.query = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql.includes('log_fraction_money')) {
        queries.push({ sql, params });
        if (todayTotal instanceof Error) throw todayTotal;
        return [{ total: todayTotal }];
      }
      return origQuery.call(fakeDb, sql, params);
    }) as Queryable['query'];
    coords.set(1, [BANK.x, BANK.y, BANK.z]);
    coords.set(3, [BANK.x, BANK.y, BANK.z]);
    F.fractionById(2)!.money = 1_000_000;
    a.fracRank = 10;
    a.moneyHand = 0;
  });
  afterEach(async () => {
    fakeDb.query = origQuery;
    (await S()).resetSettingValues();
    a.fracRank = 5;
  });

  it('Rang 10: Standardlimit 50.000 $ je Tag, Summe aus log_fraction_money', async () => {
    todayTotal = 40_000;
    await call('fractionbank_withdraw', 1, 20_000);
    expect(F.fractionById(2)!.money).toBe(1_000_000);
    expect(notes(1).at(-1)).toBe('Tageslimit: Du kannst heute nur noch 10.000$ abheben (Limit für deinen Rang: 50.000$).');
    expect(queries[0]!.params).toEqual([100, 2, '% hat Geld abgehoben']);
    expect(queries[0]!.sql).toContain('`date` >= CURDATE()');
    await call('fractionbank_withdraw', 1, 10_000);
    expect(F.fractionById(2)!.money).toBe(990_000);
    expect(a.moneyHand).toBe(10_000);
    expect(notes(1).at(-1)).toBe('Du hast Geld von der Fraktionsbank abgehoben! Heute noch möglich: 0$.');
    // Log-Text endet so, dass die Tagessumme ihn findet
    expect(executed.find((e) => e.sql.includes('log_fraction_money'))!.params[3]).toBe('Anna Test hat Geld abgehoben');
    todayTotal = 50_000;
    await call('fractionbank_withdraw', 1, 1);
    expect(notes(1).at(-1)).toBe('Du hast dein Tageslimit von 50.000$ für heute bereits ausgeschöpft.');
  });

  it('FRAKRECHTE 16.12.2026: Rang 9 nur mit Recht bankWithdraw – dann mit dem Tageslimit von Rang 10', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    a.fracRank = 9;
    await call('fractionbank_withdraw', 1, 1_000);
    expect(F.fractionById(2)!.money).toBe(1_000_000);
    try {
      await MR.loadMemberRights(fakeDb);
      await MR.setMemberRight(2, a.characterId, 'bankWithdraw', true, 1);
      todayTotal = 49_500;
      await call('fractionbank_withdraw', 1, 1_000);
      expect(notes(1).at(-1)).toBe('Tageslimit: Du kannst heute nur noch 500$ abheben (Limit für deinen Rang: 50.000$).');
      await call('fractionbank_withdraw', 1, 500);
      expect(F.fractionById(2)!.money).toBe(999_500);
      MR.resetMemberRightsCache();
      await MR.setRankRight(2, 'bankWithdraw', 9, 1);
      todayTotal = 0;
      await call('fractionbank_withdraw', 1, 500);
      expect(F.fractionById(2)!.money).toBe(999_000);
      a.fracRank = 8;
      await call('fractionbank_withdraw', 1, 500);
      expect(F.fractionById(2)!.money).toBe(999_000);
    } finally {
      MR.resetRankRights();
      MR.resetMemberRightsCache();
    }
  });

  it('Limit je Rang einstellbar; höchster Rang standardmäßig ohne Limit', async () => {
    const { setSetting } = await S();
    await setSetting(fakeDb, 'fractionBank.dailyLimitRank10', 5_000, 1);
    await call('fractionbank_withdraw', 1, 6_000);
    expect(F.fractionById(2)!.money).toBe(1_000_000);
    await setSetting(fakeDb, 'fractionBank.dailyLimitRank10', 0, 1);
    await call('fractionbank_withdraw', 1, 6_000);
    expect(F.fractionById(2)!.money).toBe(994_000);
    expect(queries).toHaveLength(1); // ohne Limit keine Abfrage
    a.fracRank = 12;
    await call('fractionbank_withdraw', 1, 500_000);
    expect(F.fractionById(2)!.money).toBe(494_000);
  });

  it('gleichzeitige Abhebungen zählen gegenseitig mit', async () => {
    // 13.12.2026: Events eines Spielers laufen jetzt nacheinander (core/events). Die zweite Abhebung startet erst nach
    // der ersten und sieht sie – wie in der echten DB – über log_fraction_money. Die Tagessumme zählt deshalb hier die
    // in diesem Test geschriebenen Abhebungs-Logs (vorher statisch, was nur bei echter Parallelität funktionierte).
    const from = executed.length;
    const base = fakeDb.query;
    fakeDb.query = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (!sql.includes('SUM(-`amount`)')) return base(sql, params);
      const logs = executed.slice(from).filter((e) => e.sql.includes('INSERT INTO `log_fraction_money`') && Number(e.params[2]) < 0);
      return [{ total: logs.reduce((s, e) => s - Number(e.params[2]), 0) }];
    }) as typeof fakeDb.query;
    await Promise.all([call('fractionbank_withdraw', 1, 30_000), call('fractionbank_withdraw', 1, 30_000)]);
    expect(F.fractionById(2)!.money).toBe(970_000);
    expect(notes(1)).toContain('Tageslimit: Du kannst heute nur noch 20.000$ abheben (Limit für deinen Rang: 50.000$).');
  });

  it('ohne prüfbare Tagessumme wird nicht ausgezahlt', async () => {
    todayTotal = new Error('DB weg');
    await call('fractionbank_withdraw', 1, 100);
    expect(F.fractionById(2)!.money).toBe(1_000_000);
    expect(notes(1).at(-1)).toContain('kann gerade nicht geprüft werden');
  });

  it('Abhebungen ab der Schwelle werden der Leitung gemeldet (nicht dem Abhebenden selbst)', async () => {
    await call('fractionbank_withdraw', 1, 24_999);
    expect(notes(3)).toEqual([]);
    await call('fractionbank_withdraw', 1, 25_000);
    expect(notes(3)).toEqual(['Anna Test (Rang 10) hat 25.000$ von der Fraktionskasse abgehoben. Kontostand: 950.001$.']);
    expect(notes(1).filter((t) => t.includes('von der Fraktionskasse abgehoben'))).toEqual([]);
    // Leitung hebt selbst ab: keine Meldung an sich selbst; Melde-Rang einstellbar
    emitted.length = 0;
    await call('fractionbank_withdraw', 3, 30_000);
    expect(notes(3)).toEqual(['Du hast Geld von der Fraktionsbank abgehoben!']);
    const { setSetting } = await S();
    await setSetting(fakeDb, 'fractionBank.reportToRank', 10, 1);
    await call('fractionbank_withdraw', 3, 30_000);
    expect(notes(1).at(-1)).toContain('Lea Chef (Rang 12) hat 30.000$');
  });

  it('12.12.2026: fractionTransaction wirft nicht, wenn nur der Log-Eintrag nach der Buchung scheitert', async () => {
    const origExec = fakeDb.execute;
    fakeDb.execute = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql.startsWith('INSERT INTO `log_fraction_money`')) throw new Error('Log weg');
      return origExec.call(fakeDb, sql, params);
    }) as Queryable['execute'];
    try {
      await expect(F.fractionTransaction(F.fractionById(2)!, 'Test', 500)).resolves.toBeUndefined();
      expect(F.fractionById(2)!.money).toBe(1_000_500);
    } finally {
      fakeDb.execute = origExec;
    }
  });

  it('12.12.2026: Abhebung ohne Log-Eintrag zählt trotzdem zum Tageslimit', async () => {
    F.unloggedDaily.clear();
    const origExec = fakeDb.execute;
    fakeDb.execute = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql.startsWith('INSERT INTO `log_fraction_money`')) throw new Error('Log weg');
      return origExec.call(fakeDb, sql, params);
    }) as Queryable['execute'];
    try {
      await call('fractionbank_withdraw', 1, 40_000);
      expect(F.fractionById(2)!.money).toBe(960_000);
    } finally {
      fakeDb.execute = origExec;
    }
    // Tagessumme aus dem Log ist weiterhin 0 – der vorgemerkte Betrag begrenzt
    await call('fractionbank_withdraw', 1, 20_000);
    expect(F.fractionById(2)!.money).toBe(960_000);
    expect(notes(1).at(-1)).toBe('Tageslimit: Du kannst heute nur noch 10.000$ abheben (Limit für deinen Rang: 50.000$).');
    F.unloggedDaily.clear();
  });
});

describe('Streifen und Einsätze', () => {
  it('App-Zuordnung und Einsatz-Kapazität nach Mitgliedern', () => {
    const s1 = ST.createStreife('Adam-1', 1, 2, '', 'lspd');
    const s2 = ST.createStreife('SWAT', 2, 2, 'Anna Test', 'special');
    const s3 = ST.createStreife('Alt', 3, 1);
    expect(ST.wasCreatedInApp(s1.id, 'LSPD')).toBe(true);
    expect(ST.wasCreatedInApp(s2.id, 'lspd')).toBe(false);
    expect(ST.wasCreatedInApp(s3.id, 'lsmc')).toBe(true);
    expect(ST.wasCreatedBy(s2.id, 'anna test')).toBe(true);
    const e = ST.createEinsatz('Bank', 3, 2, true, 'Anna');
    expect(ST.registerStreife(e.id, s1.id, 'Adam-1', ['a', 'b'])).toBe(true);
    expect(ST.registerStreife(e.id, s3.id, 'Alt', ['c', 'd'])).toBe(false);
    expect(ST.registerStreife(e.id, s1.id, 'Adam-1', ['a'])).toBe(false);
    expect(ST.einsaetzeForFaction(1)).toHaveLength(0);
    ST.deleteStreifenByVehicle(1);
    expect(ST.streifenById(s1.id)).toBeUndefined();
  });
});

describe('Cap-Ausnahme (OPEN-L1)', () => {
  it('Leitungsränge ab 10 sind ausgenommen', async () => {
    const { capExemptRank } = await import('../src/server/fraction/core');
    expect(capExemptRank({ fracRank: 9 })).toBe(false);
    expect(capExemptRank({ fracRank: 10 })).toBe(true);
    expect(capExemptRank({ fracRank: 12 })).toBe(true);
  });
});

/** WAFFEN2 19.12.2026: Ausrüstungsschrank-Editor (/settings → /schrank) – live, mit Rechteprüfung, Haken nur Bad-Fraktionen */
describe('WAFFEN2 Ausrüstungsschrank-Editor', () => {
  const actor = (rank: number) => ({ accountId: 1, name: 'acc', adminLevel: rank, subject: { rankId: rank, roles: [] }, player: null });
  it('hinzufügen, bearbeiten, Haken, entfernen – sofort im Menü', async () => {
    const E = await import('../src/server/fraction/locker-editor');
    const cmd = (rank: number, line: string) => E.lockerCommand(actor(rank) as never, line.split(' '));
    expect((await cmd(1, '/schrank add 12 14 0 50 alle ja')).ok).toBe(false); // ohne Recht
    const ws = F.fractionById(12)!.weapons;
    const before = ws.length;
    const r = await cmd(8, '/schrank add 12 31 0 5 alle ja');
    expect(r).toEqual({ ok: true, text: 'LCN: Pistolenmunition hinzugefügt (Munition).' });
    const added = ws.at(-1)!;
    expect([ws.length, added.itemID, added.price, added.wfCheck]).toEqual([before + 1, 31, 5, true]);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `fraction_weapon`'))).toBe(true);
    added.id = 77;
    expect((await cmd(8, '/schrank bearbeiten 77 2 9')).ok).toBe(true);
    expect([added.rank, added.price]).toEqual([2, 9]);
    expect((await cmd(8, '/schrank haken 77 nein')).ok).toBe(true);
    expect(added.wfCheck).toBe(false);
    // 19.12.2026: Haken bei Staatsfraktionen = nur im Spezialdienst (SWAT/HRT …)
    expect((await cmd(8, '/schrank haken 1 ja')).text).toBe('SAPD: „Nur im SWAT-Dienst“ für #1 an.');
    expect((await cmd(8, '/schrank haken 1 nein')).ok).toBe(true);
    expect((await cmd(8, '/schrank add 2 13 0 0 alle ja')).ok).toBe(true);
    expect(F.fractionById(2)!.weapons.at(-1)!).toMatchObject({ isgtf: false, wfCheck: true });
    F.fractionById(2)!.weapons.pop();
    expect((await cmd(8, '/schrank remove 77')).ok).toBe(true);
    expect(ws.length).toBe(before);
    expect((await cmd(8, '/schrank add 12 99999 0 0 alle nein')).text).toBe('Dieses Item gibt es nicht.');
    expect((await cmd(8, '/schrank remove 4242')).text).toBe('Diesen Eintrag gibt es nicht.');
  });
  it('/settings: je Fraktion ein Werkzeug, alte Einträge sichtbar, Haken-Feld nur bei Bad-Fraktionen', async () => {
    const T = await import('../src/server/admin/settings-tools');
    const E = await import('../src/server/fraction/locker-editor');
    E.registerLockerEditor();
    const tools = (T.toolsByCategory().get('Ausrüstungsschrank') ?? []) as { key: string; label: string; actions: { fields: { name: string }[] }[]; rows: { label: string }[] }[];
    expect(tools.map((t) => t.key)).toEqual(['locker.2', 'locker.12']);
    expect(tools[0]!.rows.map((r) => r.label)).toContain('#2 alt, ohne Item: Pistole (wird nicht angezeigt)');
    expect(tools[0]!.actions[0]!.fields.map((f) => [f.name, (f as unknown as { label: string }).label]).at(-1)).toEqual(['haken', 'Nur im SWAT-Dienst']);
    expect(tools[1]!.actions[0]!.fields.map((f) => f.name)).toEqual(['item', 'rang', 'preis', 'spezial', 'haken']);
    expect(T.buildToolCommand('locker.12', 'add', { item: '14', rang: '1', preis: '100', spezial: 'alle', haken: 'ja' })).toEqual({ command: '/schrank add 12 14 1 100 alle ja' });
    expect(T.buildToolCommand('locker.12', 'add', { item: '1; drop', rang: '1', preis: '100', spezial: 'alle', haken: 'ja' })).toHaveProperty('error');
  });
});
