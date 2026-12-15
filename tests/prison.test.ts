import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-04 Gefängnis. */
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

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** Gesamtprüfung 13.12.2026: Eingriff während eines DB-Schreibzugriffs (simuliert den 1-s-prisonCheck in der await-Lücke) */
let onExecute: ((sql: string) => void) | undefined;
let crimes: Row[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `prison_cell`'))
      return [
        { cell_ID: 1, inX: 486.9, inY: -1014.1, inZ: 25.2, outX: 486.3, outY: -1011.6, outZ: 25.2, x: 457.06, y: -971.43, z: 30.5 },
        { cell_ID: 2, inX: 0, inY: 0, inZ: 0, outX: 100, outY: 100, outZ: 0, x: null, y: null, z: null },
      ] as unknown as T[];
    // AKTEFALL 15.12.2026: Fake-DB wertet die Bedingung „nicht in Fallüberprüfung“ (akte-cases.ts notInReviewSql) aus
    if (sql.includes('COUNT(*) AS `n` FROM `character_crime_case`')) return [{ n: crimes.filter((c) => c.review).length }] as unknown as T[];
    const visible = sql.includes('rk.`review` = 1') ? crimes.filter((c) => !c.review) : crimes;
    if (sql.includes('SELECT `id` FROM `character_crime`')) return crimes.map((c, i) => ({ id: i + 1, c })).filter((x) => visible.includes(x.c)).map((x) => ({ id: x.id })) as unknown as T[];
    if (sql.includes('FROM `character_crime`')) return visible as T[];
    if (sql.includes('FROM `crime_paragraph`'))
      return [
        { paragraph_id: 1, paragraph_text: 'Raub', category_id: 2, category: 'StGB', price: 1000, jailtime: 10 },
        { paragraph_id: 2, paragraph_text: 'Beleidigung', category_id: 2, category: 'StGB', price: 200, jailtime: 0 },
      ] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    onExecute?.(sql);
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;


let crook: Ch;
let P: typeof import('../src/server/fraction/prison');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const DOOR = [486.3, -1011.6, 25.2];

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 234, name: 'Knast Handy', weight: 0 }]);
  await (await import('../src/server/laptop/akte')).loadParagraphs(fakeDb);
  P = await import('../src/server/fraction/prison');
  await P.loadCells(fakeDb);
  P.registerPrison();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.duty = true; // Einsperren nur im Dienst (Audit 12.12.2026)
    chars.characters.set(p.accountId, c);
    return c;
  };
  mk(1, 2, "Cop");
  mk(2, 1, "Medic");
  crook = mk(3, 0, 'Crook');
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  crimes = [{ category: 2, paragraph: 1 }, { category: 2, paragraph: 1 }, { category: 2, paragraph: 2 }];
  crook.policeCuffed = true;
  crook.inPrison = false;
  crook.prisonTime = 0;
  crook.dead = false;
  crook.moneyBank = 5000;
  coords.set(1, DOOR);
  coords.set(3, [487, -1012, 25.2]);
});

describe('Zellen', () => {
  it('lädt Zellen inkl. Entlassungspunkt (fehlender Punkt → 0/0/0 wie CellHandler)', () => {
    const list = [...P.allCells()];
    expect(list).toHaveLength(2);
    expect(list[0]!.leave).toEqual({ x: 457.06, y: -971.43, z: 30.5 });
    expect(list[1]!.leave).toEqual({ x: 0, y: 0, z: 0 });
  });
  it('Haftzeit und Kosten aus der Akte', async () => {
    expect(await P.sentenceOf(300)).toEqual({ minutes: 20, price: 2200 });
  });
});

describe('Einsperren (menu_ped_put_in_cell)', () => {
  it('nur Staat, nur an der Zellentür, nur gefesselt, nur in der Nähe (SEC-67)', async () => {
    await call('menu_ped_put_in_cell', 2, 30);
    expect(crook.inPrison).toBe(false);
    coords.set(1, [0, 50, 0]);
    await call('menu_ped_put_in_cell', 1, 30);
    expect(notes(1)).toContain('Bring die Person bitte zur Zelle!');
    coords.set(1, DOOR);
    crook.policeCuffed = false;
    await call('menu_ped_put_in_cell', 1, 30);
    expect(notes(1)).toContain('Die Person wurde nicht festgenommen!');
    crook.policeCuffed = true;
    coords.set(3, [2000, 2000, 0]);
    emitted.length = 0;
    await call('menu_ped_put_in_cell', 1, 30);
    expect(notes(1)).toContain('Bring die Person bitte zur Zelle!');
    expect(crook.inPrison).toBe(false);
  });
  it('sperrt ein: Zeit, Kosten, Anteile, Akte gelöscht, Handy, Fingerabdruck, Kleidung', async () => {
    await call('menu_ped_put_in_cell', 1, 30);
    expect(crook.inPrison).toBe(true);
    expect(crook.policeCuffed).toBe(false);
    expect(crook.prisonTime).toBe(20 * 60);
    expect(crook.inPrisonCell).toBe(1);
    expect(coords.get(3)).toEqual([486.9, -1014.1, 25.2]);
    expect(crook.moneyBank).toBe(2800);
    expect(notes(3)).toEqual(expect.arrayContaining(['Du wurdest eingesperrt!', 'Zeit in der Zelle: 20', 'Kosten für den Einsatz: 2200']));
    expect(notes(1)).toContain('Du hast den Gefangenen eingesperrt!');
    expect(notes(1).some((n) => /^Fingerabdrücke aufgenommen: [A-Z0-9]{8}$/.test(n))).toBe(true);
    expect(crook.inv.getItemAmount(234)).toBe(1);
    const sqls = executed.map((e) => e.sql);
    expect(sqls.some((s) => s.startsWith('UPDATE `characters` SET `inPrison` = 1'))).toBe(true);
    // 12.12.2026: Straftaten wandern ins Aktenarchiv (Grund: Inhaftierung), dann werden sie gelöscht
    expect(sqls.some((q) => q.startsWith('INSERT INTO `character_crime_archive`'))).toBe(true);
    expect(sqls.some((q) => q.startsWith('DELETE FROM `character_crime` WHERE `id` IN ('))).toBe(true);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))!.params[1]).toMatch(/^Inhaftierung \(\d+ Min\.\)$/);
    const shares = executed.filter((e) => e.sql.startsWith('UPDATE `fraction` SET `money`')).map((e) => e.params);
    expect(shares).toEqual([
      [110, 1],
      [550, 2],
      [440, 3],
    ]);
    expect(to(3, 'iv:skin:component')).toHaveLength(6);
    expect(to(3, 'player_setCuffed')[0]!.args).toEqual([false]);
  });
  it('Gesamtprüfung 13.12.2026: prisonCheck während des Einsperrens lässt den Häftling nicht sofort frei', async () => {
    let tickedInPrison = false;
    onExecute = (sql) => {
      if (!sql.startsWith('UPDATE `characters` SET `inPrison` = 1')) return;
      tickedInPrison = crook.inPrison;
      P.prisonTick(crook);
    };
    try {
      await call('menu_ped_put_in_cell', 1, 30);
    } finally {
      onExecute = undefined;
    }
    expect(tickedInPrison).toBe(true);
    expect(crook.inPrison).toBe(true);
    expect(crook.prisonTime).toBe(20 * 60 - 1);
    expect(notes(3)).not.toContain('Du bist aus dem Knast!');
  });
  it('ohne Haftzeit: Hinweis, keine Strafe (BUG-84)', async () => {
    crimes = [{ category: 2, paragraph: 2 }];
    await call('menu_ped_put_in_cell', 1, 30);
    expect(crook.inPrison).toBe(false);
    expect(notes(1)).toContain('Die Person hat keine Straftaten mit Haftzeit in der Akte!');
  });
});

describe('AKTEFALL 15.12.2026: Fallüberprüfung beim Inhaftieren', () => {
  it('Haftzeit/Kosten ohne Einträge von Fällen in Fallüberprüfung; diese bleiben offen (nicht archiviert)', async () => {
    crimes = [{ category: 2, paragraph: 1 }, { category: 2, paragraph: 1, review: true }, { category: 2, paragraph: 2 }];
    expect(await P.sentenceOf(300)).toEqual({ minutes: 10, price: 1200 });
    await call('menu_ped_put_in_cell', 1, 30);
    expect(crook.inPrison).toBe(true);
    expect(crook.prisonTime).toBe(10 * 60);
    expect(notes(3)).toEqual(expect.arrayContaining(['Zeit in der Zelle: 10', 'Kosten für den Einsatz: 1200']));
    // nur die IDs 1 und 3 wandern ins Archiv – Eintrag 2 (Fallüberprüfung) bleibt in der Akte
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))!.params.slice(2)).toEqual([1, 3]);
    expect(executed.find((e) => e.sql.startsWith('DELETE FROM `character_crime` WHERE `id` IN ('))!.params).toEqual([1, 3]);
  });
  it('nur Fälle in Fallüberprüfung: nicht einsperren, Hinweis auf die Überprüfung', async () => {
    crimes = [{ category: 2, paragraph: 1, review: true }];
    await call('menu_ped_put_in_cell', 1, 30);
    expect(crook.inPrison).toBe(false);
    expect(notes(1)).toContain('Die Person hat keine Straftaten mit Haftzeit in der Akte! (Fälle in Fallüberprüfung zählen nicht)');
  });
});

describe('Haftzeit (checkTime)', () => {
  it('zählt sekündlich, nicht wenn tot; Entlassung am Zellenausgang im Gefängnisbereich', () => {
    crook.inPrison = true;
    crook.inPrisonCell = 1;
    crook.prisonTime = 2;
    crook.inv.addItem(234, 1);
    crook.dead = true;
    P.prisonTick(crook);
    expect(crook.prisonTime).toBe(2);
    crook.dead = false;
    P.prisonTick(crook);
    expect(crook.prisonTime).toBe(1);
    P.prisonTick(crook);
    expect(crook.inPrison).toBe(false);
    expect(coords.get(3)).toEqual([457.06, -971.43, 30.5]);
    expect(notes(3)).toContain('Du bist aus dem Knast!');
    expect(crook.inv.getItemAmount(234)).toBe(0);
  });
  it('Gesamtprüfung 13.12.2026 (Takt-Drift): rechnet die gemessenen Sekunden an, Speicherformat bleibt ganzzahlig', () => {
    crook.inPrison = true;
    crook.prisonTime = 10;
    coords.set(3, [0, 0, 0]);
    P.prisonTick(crook, 4); // Takt kam unter Last erst nach 4 s
    expect(crook.prisonTime).toBe(6);
    expect(Number.isInteger(crook.prisonTime)).toBe(true);
    P.prisonTick(crook, 5);
    expect(crook.prisonTime).toBe(1);
    P.prisonTick(crook, 5); // Restzeit kleiner als der Schritt: Entlassung, kein negativer Wert
    expect(crook.inPrison).toBe(false);
    expect(crook.prisonTime).toBe(0);
  });
  it('außerhalb des Gefängnisses: nur „wieder frei“', () => {
    crook.inPrison = true;
    crook.prisonTime = 1;
    coords.set(3, [0, 0, 0]);
    P.prisonTick(crook);
    expect(crook.inPrison).toBe(false);
    expect(coords.get(3)).toEqual([0, 0, 0]);
    expect(notes(3)).toContain('Du bist wieder Frei!');
  });
  it('Gefängnisbereiche wie im Bestand', () => {
    expect(P.inPrisonArea({ x: 1700, y: 2500, z: 0 })).toBe(true);
    expect(P.inPrisonArea({ x: 450, y: -1000, z: 0 })).toBe(true);
    expect(P.inPrisonArea({ x: 450, y: 2500, z: 0 })).toBe(true); // Bestand prüft X und Y getrennt
    expect(P.inPrisonArea({ x: 0, y: 0, z: 0 })).toBe(false);
  });
});
