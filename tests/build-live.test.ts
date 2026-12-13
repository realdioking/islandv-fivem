import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Bau-Befehle ohne Neustart (admin/commands/build.ts, build-registry.ts): sofortiges Nachladen,
 * /buildlist, /buildremove (Abhängigkeiten, Bestätigung), /buildmove, Admin-Log.
 * Ablauftests mit nachgebildeten FiveM-Globals und Fake-DB – ersetzt keinen Test auf einem echten FXServer.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
let testServer = true;
let nextEntity = 500;
const deleted = new Set<number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: () => 45,
  GetHashKey: (s: string) => s.length,
  CreateObjectNoOffset: () => ++nextEntity,
  CreatePed: () => ++nextEntity,
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  DropPlayer: () => undefined,
  DoesEntityExist: (e: number) => e > 0 && !deleted.has(e),
  DeleteEntity: (e: number) => deleted.add(e),
  Entity: () => ({ state: { set: () => undefined } }),
  NetworkGetNetworkIdFromEntity: (e: number) => e + 10000,
  source: 0,
});

/* ---------- Fake-DB: Tabellen mit Zeilen, Zählabfragen per Textausschnitt ---------- */
const tables = new Map<string, Row[]>();
const counts = new Map<string, number>();
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const adminLogs: { sql: string; params: readonly SqlParam[] }[] = [];
let nextInsert = 100;

const idColOf = (sql: string) => /WHERE `(\w+)` = \?/.exec(sql)?.[1] ?? 'id';
const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.startsWith('SELECT COUNT(')) {
      for (const [part, n] of counts) if (sql.includes(part)) return [{ n }];
      return [{ n: 0 }];
    }
    if (sql.startsWith('SELECT 1 FROM `fraction`')) return [{}];
    const table = /FROM `(\w+)`/.exec(sql)?.[1] ?? '';
    const rows = tables.get(table) ?? [];
    if (/ WHERE `\w+` BETWEEN/.test(sql)) {
      // listNear: Rechteck – Spaltennamen aus dem SQL
      const [, xc, yc] = /SELECT `\w+` AS `id`, `(\w+)` AS `px`, `(\w+)` AS `py`/.exec(sql) ?? [];
      const zc = /, `(\w+)` AS `pz`/.exec(sql)?.[1];
      const nc = /, `(\w+)` AS `name`/.exec(sql)?.[1];
      const idc = /SELECT `(\w+)` AS `id`/.exec(sql)?.[1] ?? 'id';
      return rows
        .filter((r) => Number(r[xc!]) >= Number(p[0]) && Number(r[xc!]) <= Number(p[1]) && Number(r[yc!]) >= Number(p[2]) && Number(r[yc!]) <= Number(p[3]))
        .map((r) => ({ id: r[idc], px: r[xc!], py: r[yc!], pz: zc ? r[zc] : undefined, name: nc ? r[nc] : undefined }));
    }
    if (/WHERE `\w+` = \?/.test(sql)) {
      const col = idColOf(sql);
      return rows.filter((r) => Number(r[col]) === Number(p[0]));
    }
    return rows;
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.includes('`log_admin`')) {
      adminLogs.push({ sql, params });
      return { affectedRows: 1, insertId: 0 };
    }
    executed.push({ sql, params });
    const table = /(?:INTO|FROM|UPDATE) `(\w+)`/.exec(sql)?.[1] ?? '';
    const rows = tables.get(table) ?? [];
    if (sql.startsWith('DELETE')) {
      const col = idColOf(sql);
      const id = Number(params[0]);
      const before = rows.length;
      tables.set(table, rows.filter((r) => Number(r[col]) !== id));
      return { affectedRows: before - (tables.get(table)?.length ?? 0), insertId: 0 };
    }
    if (sql.startsWith('UPDATE')) {
      const col = idColOf(sql);
      const id = Number(params.at(-1));
      const row = rows.find((r) => Number(r[col]) === id);
      if (!row) return { affectedRows: 0, insertId: 0 };
      const cols = [...sql.split(' WHERE ')[0]!.matchAll(/`(\w+)` = \?/g)].map((m) => m[1]!);
      cols.forEach((c, i) => (row[c] = params[i]));
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT')) {
      const cols = [.../\(([^)]*)\) VALUES/.exec(sql)![1]!.matchAll(/`(\w+)`/g)].map((m) => m[1]!);
      const id = ++nextInsert;
      const row: Row = { id };
      cols.forEach((c, i) => (row[c] = params[i]));
      if (table === 'jobs') row.jobID = id;
      tables.set(table, [...rows, row]);
      return { affectedRows: 1, insertId: id };
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

async function say(src: number, msg: string): Promise<void> {
  g.source = src;
  for (const h of handlers.get('chat_send') ?? []) await h(msg);
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });
const lastNote = (src: number) => notes(src).at(-1)?.text ?? '';
const worldAdds = () => emitted.filter((e) => e.name === 'iv:world:add').map((e) => JSON.parse(String(e.args[0])) as { id: number; kind: string; name?: string });
const worldRemoves = () => emitted.filter((e) => e.name === 'iv:world:remove').map((e) => Number(e.args[0]));

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  (await import('../src/server/chat')).registerChatSystem();
  (await import('../src/server/admin/commands')).registerAdminCommands();
  const mk = (src: number, level: number) => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    p.data.set('adminlevel', level);
    coords.set(String(src), [100, 200, 30]);
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'F' + src;
    c.lastname = 'L' + src;
    c.loaded = true;
    chars.characters.set(p.accountId, c);
  };
  mk(1, 7);
  mk(3, 0);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  adminLogs.length = 0;
  tables.clear();
  counts.clear();
  testServer = true;
  coords.set('1', [100, 200, 30]);
});

describe('Anlegen wirkt sofort', () => {
  it('/creategarage: Garage samt Ped und Blip sofort geladen, Admin-Log mit ID', async () => {
    const { garageById } = await import('../src/server/vehicles/garage');
    await say(1, '/creategarage Hafen');
    const id = nextInsert;
    expect(garageById(id)).toMatchObject({ name: 'Hafen', x: 100, y: 200, z: 30 });
    expect(worldAdds().some((a) => a.kind === 'blip' && a.name === 'Öffentliche Garage')).toBe(true);
    expect(adminLogs.at(-1)!.params[2]).toContain(`Garage ${id} angelegt`);
    // Ausparkpunkt: Garage wird mit Stellplatz neu geladen
    await say(1, `/creategsp ${id}`);
    expect(garageById(id)!.spawns).toEqual([{ x: 100, y: 200, z: 30, r: 45 }]);
  });

  it('/createshop, /createfuel, /createjob, /createstorage: Module kennen das Neue ohne Neustart', async () => {
    const { shopById } = await import('../src/server/economy/shop');
    const { stationById } = await import('../src/server/vehicles/fuel');
    const { jobById } = await import('../src/server/economy/jobs');
    const { storageById } = await import('../src/server/housing/storage');
    await say(1, '/createshop Laden Mirror_Park');
    expect(shopById(nextInsert)).toMatchObject({ name: 'Laden', description: 'Mirror Park' });
    await say(1, '/createfuel Tanke');
    expect(stationById(nextInsert)).toMatchObject({ name: 'Tanke', pumps: [] });
    const stationId = nextInsert;
    await say(1, `/createpump ${stationId}`);
    expect(stationById(stationId)!.pumps).toHaveLength(1);
    await say(1, '/createjob Holzfäller');
    expect(jobById(nextInsert)).toMatchObject({ name: 'Holzfäller' });
    await say(1, '/createstorage');
    expect(storageById(nextInsert)).toMatchObject({ x: 100, y: 200, z: 30 });
    expect(worldAdds().some((a) => a.name === 'Lager NEU')).toBe(true);
  });

  it('/createped schickt die Ped-Liste an alle Clients', async () => {
    await say(1, '/createped a_m_m_bevhills_01');
    const sent = emitted.filter((e) => e.name === 'ped_set' && e.target === -1).at(-1)!;
    expect(JSON.parse(String(sent.args[0]))).toEqual([expect.objectContaining({ model: 'a_m_m_bevhills_01', x: 100 })]);
  });
});

describe('/buildlist', () => {
  it('zeigt nur Dinge im Umkreis, nach Entfernung sortiert, mit IDs (NativeUI)', async () => {
    tables.set('garages', [
      { id: 5, x: 110, y: 200, z: 30, garageName: 'Nah' },
      { id: 6, x: 400, y: 200, z: 30, garageName: 'Fern' },
    ]);
    tables.set('shop', [{ id: 9, x: 101, y: 200, z: 30, name: 'Laden' }]);
    await say(1, '/buildlist');
    const menu = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { title: string }[] };
    expect(menu.options.map((o) => o.title)).toEqual(['Schließen', 'shop 9 – Laden', 'garage 5 – Nah']);
    await say(1, '/buildlist garage 500');
    const all = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { title: string }[] };
    expect(all.options.map((o) => o.title)).toEqual(['Schließen', 'garage 5 – Nah', 'garage 6 – Fern']);
    expect(adminLogs).toHaveLength(2);
  });

  it('ohne Recht, mit falschem Typ oder außerhalb des Testservers kein Ergebnis', async () => {
    await say(3, '/buildlist');
    expect(to(3, 'window_show')).toHaveLength(0);
    await say(1, '/buildlist unbekannt');
    expect(lastNote(1)).toContain('Benutzung: /buildlist');
    testServer = false;
    await say(1, '/buildlist');
    expect(to(1, 'window_show')).toHaveLength(0);
  });
});

describe('/buildremove', () => {
  it('verweigert bei Abhängigkeiten (Garage mit Fahrzeugen) und löscht nichts', async () => {
    tables.set('garages', [{ id: 5, x: 110, y: 200, z: 30, garageName: 'Hafen' }]);
    counts.set('FROM `character_vehicles` WHERE `garageID`', 3);
    await say(1, '/buildremove garage 5');
    await say(1, '/buildremove garage 5');
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
    expect(lastNote(1)).toContain('3 Fahrzeug(e) sind dieser Garage zugeordnet');
    expect(adminLogs.at(-1)!.params[2]).toContain('verweigert');
  });

  it('löscht erst beim zweiten gleichen Aufruf, lädt nach und sichert die Zeile im Admin-Log', async () => {
    const { garageById } = await import('../src/server/vehicles/garage');
    await say(1, '/creategarage Weg');
    const id = nextInsert;
    expect(garageById(id)).toBeDefined();
    await say(1, `/buildremove garage ${id}`);
    expect(lastNote(1)).toContain('wirklich löschen');
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
    // ein anderer Aufruf dazwischen setzt die Bestätigung zurück
    await say(1, `/buildremove garage ${id + 1000}`);
    await say(1, `/buildremove garage ${id}`);
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
    await say(1, `/buildremove garage ${id}`);
    expect(executed.filter((e) => e.sql.startsWith('DELETE')).at(-1)).toEqual({ sql: 'DELETE FROM `garages` WHERE `id` = ? LIMIT 1', params: [id] });
    expect(garageById(id)).toBeUndefined();
    expect(worldRemoves().length).toBeGreaterThan(0); // Blip entfernt
    const log = adminLogs.at(-1)!;
    expect(log.params[2]).toContain(`Garage ${id} „Weg“ gelöscht`);
    expect(JSON.parse(String(log.params[9]))).toMatchObject({ id, garageName: 'Weg' });
  });

  it('Blitzer: Laufzeit-Marker und -Blip verschwinden mit', async () => {
    await say(1, '/createspeedcam 80');
    const id = nextInsert;
    const ids = worldAdds().map((a) => a.id);
    expect(ids).toHaveLength(2);
    await say(1, `/buildremove blitzer ${id}`);
    await say(1, `/buildremove blitzer ${id}`);
    expect(worldRemoves()).toEqual(expect.arrayContaining(ids));
  });

  it('Bestätigung verfällt nach 30 s', async () => {
    const { confirmRemoval } = await import('../src/server/admin/commands/build-registry');
    expect(confirmRemoval(1, 'shop', 1, 1000)).toBe(false);
    expect(confirmRemoval(1, 'shop', 1, 32_000)).toBe(false);
    expect(confirmRemoval(1, 'shop', 1, 40_000)).toBe(true);
  });
});

describe('/buildmove', () => {
  it('setzt Position und Blickrichtung (parametrisiert) und lädt nach', async () => {
    const { shopById } = await import('../src/server/economy/shop');
    await say(1, '/createshop Laden');
    const id = nextInsert;
    coords.set('1', [150.123456, 250.987654, 31]);
    await say(1, `/buildmove shop ${id}`);
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `shop` SET `x` = ?, `y` = ?, `z` = ?, `r` = ? WHERE `id` = ? LIMIT 1', params: [150.1235, 250.9877, 31, 45, id] });
    expect(shopById(id)).toMatchObject({ x: 150.1235, y: 250.9877 });
    expect(lastNote(1)).toContain('an deine Position gesetzt');
    expect(adminLogs.at(-1)!.params[2]).toContain('verschoben');
  });

  it('Zelle verschiebt den Innenpunkt, Map-Objekt 1,2 m tiefer, Navi nur x/y', async () => {
    tables.set('prison_cell', [{ cell_ID: 3, inX: 0, inY: 0, inZ: 0 }]);
    tables.set('map_objects', [{ id: 4, x: 0, y: 0, z: 0, r: 0, object: 299608302 }]);
    tables.set('navigation', [{ id: 8, name: 'Ziel', x: 0, y: 0, type: 1 }]);
    await say(1, '/buildmove zelle 3');
    expect(executed.at(-1)!.sql).toBe('UPDATE `prison_cell` SET `inX` = ?, `inY` = ?, `inZ` = ? WHERE `cell_ID` = ? LIMIT 1');
    await say(1, '/buildmove objekt 4');
    expect(executed.at(-1)!.params).toEqual([100, 200, 28.8, 45, 4]);
    await say(1, '/buildmove navi 8');
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `navigation` SET `x` = ?, `y` = ? WHERE `id` = ? LIMIT 1', params: [100, 200, 8] });
  });

  it('unbekannte ID: Hinweis, kein UPDATE', async () => {
    await say(1, '/buildmove garage 77');
    expect(executed).toHaveLength(0);
    expect(lastNote(1)).toBe('Garage 77 nicht gefunden.');
  });
});

describe('Register', () => {
  it('jeder Typ hat eindeutigen Schlüssel und ein vorhandenes Bau-Recht', async () => {
    const { BUILD_TYPES } = await import('../src/server/admin/commands/build-registry');
    const { allRights } = await import('../src/server/core/rights');
    const keys = new Set(allRights().map((r) => r.key));
    expect(new Set(BUILD_TYPES.map((t) => t.key)).size).toBe(BUILD_TYPES.length);
    for (const t of BUILD_TYPES) expect(keys.has(`bauen.${t.right}`)).toBe(true);
  });
});
