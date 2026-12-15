import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * CRIMEX (13.12.2026, docs/specs/CRIMEX-wertsachen-hehler.md): Wertsachen als Einbruchsbeute (crime/burglary.ts) und
 * Hehler „für alle“ (crime/fence.ts): Zugang (Staat abgelehnt), Serverpreise, Tageslimit, Auszahlung über payDirtyExact,
 * Rückgabe bei Buchungsfehler, Doppelklick, Menü, Blip-Einstellung, Migration V080.
 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, [number, number, number]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetHashKey: () => 1,
  GetPlayerRoutingBucket: () => 0,
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  FreezeEntityPosition: () => undefined,
  ClearPedTasks: () => undefined,
  DoesEntityExist: () => false,
  DropPlayer: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let usedToday = 0;
let failSaleInsert = false;
let insertGate: Promise<void> | null = null;
const fakeDb = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `fence_sale`')) return [{ s: usedToday }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (insertGate && sql.includes('INSERT INTO `fence_sale`')) await insertGate; // Gesamtprüfung 13.12.2026: Disconnect während des INSERT
    if (failSaleInsert && sql.includes('INSERT INTO `fence_sale`')) throw new Error('DB weg');
    return { affectedRows: 1, insertId: 42 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};
const q = fakeDb as unknown as Queryable;

type Ch = import('../src/server/character/character').Character;
let F: typeof import('../src/server/crime/fence');
let B: typeof import('../src/server/crime/burglary');
let settings: typeof import('../src/server/core/server-settings');
let civ: Ch;
let gang: Ch;
let cop: Ch;
let charsMod: typeof import('../src/server/character/character');
let mk: (src: number, fractionId: number, duty: boolean) => Ch;

const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])).text as string);
const ran = (part: string) => executed.filter((e) => e.sql.includes(part));
const POINT = { id: 3, name: 'Hinterhof', pos: { x: 100, y: 100, z: 30 }, heading: 0, pedId: 9 };

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  F = await import('../src/server/crime/fence');
  B = await import('../src/server/crime/burglary');
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 71, name: 'Goldbarren', weight: 2.5 },
    { itemID: 72, name: 'Wertpapiere', weight: 0.05 },
    { itemID: 710, name: 'Schwarzgeld', weight: 0.01 },
    { itemID: 720, name: 'Halskette', weight: 0.05 },
    { itemID: 721, name: 'Ring', weight: 0.02 },
    { itemID: 722, name: 'Armbanduhr', weight: 0.1 },
    { itemID: 723, name: 'Luxusuhr', weight: 0.15 },
  ]);
  const chars = await import('../src/server/character/character');
  charsMod = chars;
  const { players } = await import('../src/server/core/player');
  mk = (src: number, fractionId: number, duty: boolean): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty, firstname: 'Max', lastname: `Nummer${src}` });
    chars.characters.set(p.accountId, c);
    return c;
  };
  civ = mk(1, 0, false);
  gang = mk(2, 12, false);
  cop = mk(3, 1, true); // Fraktion 1 = SAPD (Staat)
});

beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  executed.length = 0;
  usedToday = 0;
  failSaleInsert = false;
  insertGate = null;
  settings.resetSettingValues();
  F.resetFence();
  F.setFencePoints([{ ...POINT }]);
  for (const [src, c] of [[1, civ], [2, gang], [3, cop]] as const) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.moneyHand = 0;
    c.itemUse = false;
    c.dead = false;
    coords.set(src, [100, 101, 30]);
  }
  cop.duty = true;
});
afterEach(() => vi.useRealTimers());

describe('Wertsachen als Einbruchsbeute', () => {
  it('Schmuck/Uhr nur ohne Goldbarren/Wertpapiere; Gewichtung 0 nimmt ein Item heraus', async () => {
    const seq = [0.5, 0.5, 0.1, 0.0, 0.0]; // kein „nichts“, keine Wertsache (≥ 3 %), Schmuck (< 15 %), erstes Item, Menge 1
    expect(B.rollLoot(() => seq.shift() ?? 0, false)).toEqual({ kind: 'item', itemId: 720, amount: 1 });
    const luxury = [0.5, 0.5, 0.1, 0.99, 0.0];
    expect(B.rollLoot(() => luxury.shift() ?? 0, false)).toEqual({ kind: 'item', itemId: 723, amount: 1 });
    await settings.setSetting(q, 'burglary.lootWeightLuxuryWatch', 0, 1);
    const again = [0.5, 0.5, 0.1, 0.99, 0.0];
    expect((B.rollLoot(() => again.shift() ?? 0, false) as { itemId: number }).itemId).toBe(722);
    // Goldbarren/Wertpapiere unverändert vorrangig, ohne Schmuck-Wurf
    const rare = [0.5, 0.01, 0.0, 0.0];
    expect(B.rollLoot(() => rare.shift() ?? 0, false)).toEqual({ kind: 'item', itemId: 71, amount: 1 });
    // Chance 0 → nie Schmuck
    await settings.setSetting(q, 'burglary.valuablesPercent', 0, 1);
    const none = [0.5, 0.5, 0.0, 0.0, 0.0];
    expect(B.COMMON_LOOT.map((e) => e.itemId)).toContain((B.rollLoot(() => none.shift() ?? 0, false) as { itemId: number }).itemId);
  });
});

describe('Zugang', () => {
  it('Zivilisten und Bad-Fraktionen ja, Staat im Dienst nie, außer Dienst nur per Einstellung', async () => {
    expect(F.fenceAccessError(civ)).toBeNull();
    expect(F.fenceAccessError(gang)).toBeNull();
    expect(F.fenceAccessError(cop)).toContain('kenne dich nicht');
    cop.duty = false;
    expect(F.fenceAccessError(cop)).toContain('keine Geschäfte');
    await settings.setSetting(q, 'fence.allowServiceOffDuty', true, 1);
    expect(F.fenceAccessError(cop)).toBeNull();
    cop.duty = true;
    expect(F.fenceAccessError(cop)).toContain('kenne dich nicht');
    civ.dead = true;
    expect(F.fenceAccessError(civ)).toBe('Das geht gerade nicht.');
  });
  it('Staat im Dienst: Verkauf serverseitig abgelehnt, nichts genommen', async () => {
    cop.inv.addItem(721, 2);
    const r = await F.startFenceSale(cop, 721, Date.now(), q);
    expect(r?.ok).toBe(false);
    expect(cop.inv.getItemAmount(721)).toBe(2);
    expect(ran('fence_sale')).toHaveLength(0);
  });
  it('E am Hehler: Menü mit Serverpreisen (Staat im Dienst bekommt nur eine Absage)', async () => {
    civ.inv.addItem(723, 1);
    expect(await F.pressEFence(civ.player, civ)).toBe(true);
    const show = emitted.find((e) => e.target === 1 && e.name === 'window_show')!;
    expect(show.args[0]).toBe('NativeUI');
    const menu = JSON.parse(String(show.args[1])) as { options: { title: string; description: string; function: string }[] };
    expect(menu.options.map((o) => o.function)).toEqual(['nativeUI_close', 'fence_sell_720', 'fence_sell_721', 'fence_sell_722', 'fence_sell_723', 'fence_sell_71', 'fence_sell_72', 'nativeUI_close']);
    expect(menu.options.find((o) => o.function === 'fence_sell_723')!.description).toContain('du hast 1');
    expect(await F.pressEFence(cop.player, cop)).toBe(true);
    expect(emitted.some((e) => e.target === 3 && e.name === 'window_show')).toBe(false);
    coords.set(1, [500, 500, 30]);
    expect(await F.pressEFence(civ.player, civ)).toBe(false); // kein Hehler in Reichweite
  });
});

describe('Verkauf', () => {
  it('Erfolg: nach dem Fortschrittsbalken Items weg, Buchung, nur Schwarzgeld in Bündeln (DIRTYONLY: kaufmännisch gerundet)', async () => {
    civ.inv.addItem(721, 3); // 3 × 550 $ = 1.650 $
    const r = await F.startFenceSale(civ, 721, Date.now(), q);
    expect(r?.ok).toBe(true);
    expect(civ.inv.getItemAmount(721)).toBe(3); // erst beim Abschluss
    await vi.advanceTimersByTimeAsync(10_000);
    expect(civ.inv.getItemAmount(721)).toBe(0);
    expect(civ.inv.getItemAmount(710)).toBe(17); // 1.650 $ → 17 Bündel
    expect(civ.moneyHand).toBe(0);
    const sale = ran('INSERT INTO `fence_sale`')[0]!;
    expect(sale.params.slice(0, 5)).toEqual([100, 3, 721, 3, 1650]);
    expect(ran('UPDATE `fence_sale` SET `dirty`')[0]!.params).toEqual([1700, 0, 42]);
    expect(notes(1).at(-1)).toContain('1.700 $ Schwarzgeld');
    expect(F.fenceBusy(civ.characterId)).toBe(false);
  });
  it('Doppelklick: zweiter Verkauf während des laufenden wird abgelehnt, nur eine Buchung', async () => {
    gang.inv.addItem(71, 1);
    const first = F.startFenceSale(gang, 71, Date.now(), q);
    const second = await F.startFenceSale(gang, 71, Date.now(), q);
    expect(second?.ok).toBe(false);
    expect((await first)?.ok).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ran('INSERT INTO `fence_sale`')).toHaveLength(1);
    expect(gang.inv.getItemAmount(710)).toBe(60); // 6.000 $
  });
  it('Tageslimit: nur so viele Stück, wie ins Limit passen; Limit erreicht → nichts', async () => {
    civ.inv.addItem(723, 5); // 2.500 $ je Stück
    usedToday = 20_000; // Limit 25.000 $ → noch 5.000 $ = 2 Stück
    await F.startFenceSale(civ, 723, Date.now(), q);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(civ.inv.getItemAmount(723)).toBe(3);
    expect(ran('INSERT INTO `fence_sale`')[0]!.params.slice(2, 5)).toEqual([723, 2, 5000]);
    expect(notes(1).at(-1)).toContain('behältst du');
    executed.length = 0;
    usedToday = 24_000;
    const r = await F.startFenceSale(civ, 723, Date.now(), q);
    expect(r?.ok).toBe(false);
    expect(r?.text).toContain('1.000 $');
    expect(civ.inv.getItemAmount(723)).toBe(3);
    expect(ran('fence_sale')).toHaveLength(0);
  });
  it('Limit wird beim Abschluss erneut geprüft (inzwischen anderswo verkauft)', async () => {
    civ.inv.addItem(720, 2);
    await F.startFenceSale(civ, 720, Date.now(), q);
    usedToday = 25_000;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(civ.inv.getItemAmount(720)).toBe(2);
    expect(ran('INSERT INTO `fence_sale`')).toHaveLength(0);
    expect(civ.moneyHand).toBe(0);
  });
  it('Buchung scheitert: Ware zurück (Tasche und Rucksack), kein Geld', async () => {
    civ.inv.addItem(722, 1);
    civ.inv.addBackpackItem(722, 1);
    failSaleInsert = true;
    const r = await F.settleFenceSale(civ, 722, 5, Date.now(), q);
    expect(r.ok).toBe(false);
    expect(r.text).toContain('zurück');
    expect(civ.inv.getItemAmount(722)).toBe(1);
    expect(civ.inv.getBackpackItemAmount(722)).toBe(1);
    expect(civ.inv.getItemAmount(710)).toBe(0);
    expect(civ.moneyHand).toBe(0);
  });
  it('Abschluss prüft Entfernung, Besitz und Preis erneut; Preis 0 = kauft er nicht', async () => {
    civ.inv.addItem(72, 1);
    await F.startFenceSale(civ, 72, Date.now(), q);
    coords.set(1, [300, 300, 30]); // weggegangen
    await vi.advanceTimersByTimeAsync(10_000);
    expect(civ.inv.getItemAmount(72)).toBe(1);
    expect(ran('INSERT INTO `fence_sale`')).toHaveLength(0);
    coords.set(1, [100, 101, 30]);
    await settings.setSetting(q, 'fence.pricePapers', 0, 1);
    expect((await F.startFenceSale(civ, 72, Date.now(), q))?.text).toContain('kaufe ich nicht');
    expect((await F.startFenceSale(civ, 710, Date.now(), q))?.text).toContain('kaufe ich nicht');
  });
  it('piecesWithinLimit', () => {
    expect(F.piecesWithinLimit(5, 2500, 5000)).toBe(2);
    expect(F.piecesWithinLimit(5, 2500, 100_000)).toBe(5);
    expect(F.piecesWithinLimit(5, 2500, -10)).toBe(0);
    expect(F.piecesWithinLimit(5, 0, 1000)).toBe(0);
  });
});

describe('Gesamtprüfung 13.12.2026: Disconnect während des Abschlusses', () => {
  const fresh = (src: number): Ch => {
    coords.set(src, [100, 101, 30]);
    return mk(src, 0, false);
  };
  const gate = () => {
    let open!: () => void;
    insertGate = new Promise<void>((r) => (open = r));
    return () => open();
  };

  it('playerLeaving wartet auf den laufenden Abschluss: Ware weg und Geld da im selben Stand', async () => {
    const c = fresh(11);
    c.inv.addItem(721, 2); // 1.100 $
    const release = gate();
    const sale = F.settleFenceSale(c, 721, 2, Date.now(), q);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.inv.getItemAmount(721)).toBe(0); // entnommen, INSERT hängt
    let left = false;
    let paidAtLeave = -1;
    const leaving = F.fenceLeaving(c).then(() => {
      left = true;
      paidAtLeave = c.inv.getItemAmount(710) * 100 + c.moneyHand;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(left).toBe(false); // Speichern (nach den Hooks) muss warten
    release();
    expect((await sale).ok).toBe(true);
    await leaving;
    expect(paidAtLeave).toBe(1100);
  });

  it('nach Beginn des Verlassens kein neuer Abschluss: nichts entnommen, nichts gebucht', async () => {
    const c = fresh(12);
    c.inv.addItem(720, 1);
    await F.fenceLeaving(c);
    const r = await F.settleFenceSale(c, 720, 1, Date.now(), q);
    expect(r.ok).toBe(false);
    expect(c.inv.getItemAmount(720)).toBe(1);
    expect(ran('INSERT INTO `fence_sale`')).toHaveLength(0);
  });

  it('Rückfall: Charakter nach dem INSERT entladen → Schwarzgeld-Bündel per DB ins Inventar, Rest aufs Bankkonto (ECO2 14.12.2026)', async () => {
    const c = fresh(13);
    c.inv.addItem(722, 1); // 650 $
    const release = gate();
    const sale = F.settleFenceSale(c, 722, 1, Date.now(), q);
    await vi.advanceTimersByTimeAsync(0);
    // Speicherschleife ohne Hook (z. B. Restart): Charakter ausgetragen
    c.online = false;
    charsMod.characters.delete(c.accountId);
    release();
    const r = await sale;
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Schwarzgeld');
    expect(r.text).toContain('Bankkonto');
    // ECO2 14.12.2026: 600 $ als 6 Bündel Item 710 (Zuschlag auf vorhandene Menge), 50 $ Rest aufs Bankkonto
    const dirty = ran('`amount` = `amount` + VALUES(`amount`)')[0]!;
    expect(dirty.sql).toContain('ON DUPLICATE KEY UPDATE `amount` = `amount` + VALUES(`amount`)');
    expect(dirty.params).toEqual([c.characterId, 710, 6]);
    expect(ran('INSERT INTO `log_dirty_money`')[0]!.params.slice(0, 2)).toEqual([c.characterId, 600]);
    const credit = ran('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?')[0]!;
    expect(credit.params).toEqual([50, c.characterId]);
    expect(ran('UPDATE `fence_sale` SET `dirty` = ?').at(-1)!.params).toEqual([600, 50, 42]);
    expect(c.inv.getItemAmount(710)).toBe(0); // nichts an den entladenen Charakter im Speicher
    expect(c.moneyHand).toBe(0);
  });
});

describe('Standorte', () => {
  it('lädt aktive Punkte; Kartenblip nur per Einstellung (Standard: Geheimtipp)', async () => {
    const db = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [{ id: 7, name: 'Pier', x: 1, y: 2, z: 3, heading: 90, ped_id: null }] as unknown as T[];
      },
      async execute() {
        return { affectedRows: 0, insertId: 0 };
      },
    } as Queryable;
    F.resetFence();
    emitted.length = 0;
    expect(await F.loadFencePoints(db)).toBe(1);
    expect(F.fencePoints()[0]).toMatchObject({ id: 7, name: 'Pier', heading: 90, pedId: null });
    expect(emitted.some((e) => e.name === 'iv:world:add')).toBe(false);
    await settings.setSetting(q, 'fence.showBlip', true, 1);
    await F.loadFencePoints(db);
    expect(emitted.filter((e) => e.name === 'iv:world:add')).toHaveLength(1);
  });
});

describe('Migration V080', () => {
  it('Items 720–723 und Goldhandel-Ankauf per INSERT IGNORE, Tabellen IF NOT EXISTS – wiederholbar', async () => {
    const { MIGRATIONS } = await import('../src/server/migrations');
    const { CRIMEX_ITEMS, CRIMEX_DEALER_ITEMS } = await import('../src/server/migrations/v080-crimex-fence');
    const v080 = MIGRATIONS.find((m) => m.version === 80)!;
    expect(v080.name).toBe('crimex-valuables-fence');
    expect(MIGRATIONS.at(-1)!.version).toBeGreaterThanOrEqual(80);
    const sql: { s: string; p: readonly SqlParam[] }[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [];
      },
      async execute(s: string, p: readonly SqlParam[] = []) {
        sql.push({ s, p });
        return { affectedRows: 1, insertId: 0 };
      },
    };
    const ctx = { db, allowStructural: false, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false };
    await v080.up(ctx);
    expect(sql.every((x) => /^(INSERT IGNORE|CREATE TABLE IF NOT EXISTS)/.test(x.s.trim()))).toBe(true);
    expect(sql.filter((x) => x.s.includes('`item_list`')).map((x) => x.p[0])).toEqual([720, 721, 722, 723]);
    expect(CRIMEX_ITEMS.every(([, name, , image]) => name.length <= 64 && image.length <= 128 && image.startsWith('valuables/'))).toBe(true);
    expect(sql.filter((x) => x.s.includes('`dealer_items`')).map((x) => x.p.slice(0, 2))).toEqual(CRIMEX_DEALER_ITEMS.map(([d, i]) => [d, i]));
    expect(sql.some((x) => x.s.includes('CREATE TABLE IF NOT EXISTS `fence_point`'))).toBe(true);
    expect(sql.some((x) => x.s.includes('CREATE TABLE IF NOT EXISTS `fence_sale`') && x.s.includes('`idx_fence_sale_character` (`character_id`, `created_at`)'))).toBe(true);
    // Gang-Hehler zahlt im Mittel mehr als der Hehler „für alle“
    for (const [, item, min, max] of CRIMEX_DEALER_ITEMS) expect((min + max) / 2).toBeGreaterThan(F.fencePrice(item));
    // ohne Tabellen: nur die neuen Tabellen
    sql.length = 0;
    await v080.up({ ...ctx, tableExists: async () => false });
    expect(sql.map((x) => x.s.trim().slice(0, 40))).toEqual(['CREATE TABLE IF NOT EXISTS `fence_point`', 'CREATE TABLE IF NOT EXISTS `fence_sale` ']);
  });
});
