import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Zugangsprotokoll Fraktionstüren/Jumppoints (world/door-access-log.ts, doors.ts, places.ts) und /tuerlog.
 * Ablauftests mit Fake-DB und nachgebildeten FiveM-Globals – ersetzt keinen Ingame-Test.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: () => 0,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let logRows: Row[] = [];
const fakeDb = {
  async query(sql: string, params: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `log_door_access`')) {
      executed.push({ sql, params });
      return logRows;
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};
const inserts = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_door_access`'));
const adminLog = () => executed.filter((e) => e.sql.includes('`log_admin`'));

type Chars = typeof import('../src/server/character/character');
let chars: Chars;
const mk = async (src: number, opts: { level?: number; fraction?: number; rank?: number; aduty?: boolean }) => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  p.accountName = 'Acc' + src;
  p.data.set('adminlevel', opts.level ?? 0);
  coords.set(String(src), [0, 0, 0]);
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = 'Vor' + src;
  c.lastname = 'Nach' + src;
  c.loaded = true;
  c.fractionId = opts.fraction ?? 0;
  c.fracRank = opts.rank ?? 0;
  c.aduty = opts.aduty ?? false;
  chars.characters.set(p.accountId, c);
  return c;
};
async function say(src: number, msg: string): Promise<void> {
  g.source = src;
  for (const h of handlers.get('chat_send') ?? []) await h(msg);
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const lastNote = (src: number) => JSON.parse(String(to(src, 'notification_send').at(-1)?.args[0] ?? '{}')).text as string | undefined;

const door = (id: number, fractionId: number, x = 0, extra: Partial<import('../src/server/world/doors').Door> = {}): import('../src/server/world/doors').Door => ({
  id,
  name: `Tür${id}`,
  hashId: 1,
  objectName: 'o',
  locked: true,
  x,
  y: 0,
  z: 0,
  fractionId,
  distance: 2,
  breakable: false,
  breaktime: 0,
  itemId: 0,
  isHouseDoor: false,
  houseId: 0,
  ...extra,
});

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  (await import('../src/server/chat')).registerChatSystem();
  (await import('../src/server/world/door-access-log')).registerDoorAccessLog();
});
beforeEach(() => {
  executed.length = 0;
  emitted.length = 0;
  logRows = [];
});

describe('Protokollieren', () => {
  it('Fraktionstür: ein Eintrag je Tür der Gruppe, parametrisiert, mit Fraktion der Tür', async () => {
    const { setDoors, pressLDoors } = await import('../src/server/world/doors');
    const c = await mk(1, { fraction: 5 });
    setDoors([door(1, 5), door(2, 5, 1), door(3, 7, 1)]);
    expect(await pressLDoors(c.player, c)).toBe(true);
    const ins = inserts();
    expect(ins).toHaveLength(1);
    expect(ins[0]!.sql).toContain('VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    expect(ins[0]!.params).toEqual([5, 'door', 1, 'Tür1', 'unlock', 100, 'Vor1 Nach1', 10, 0, 5, 'door', 2, 'Tür2', 'unlock', 100, 'Vor1 Nach1', 10, 0]);
    await pressLDoors(c.player, c);
    expect(inserts()[1]!.params[4]).toBe('lock');
  });

  it('Haustüren werden nicht protokolliert; Fraktion 99 zählt zu Fraktion 12', async () => {
    const { doorLogFraction } = await import('../src/server/world/doors');
    expect(doorLogFraction(door(1, -2, 0, { isHouseDoor: true }))).toBe(0);
    expect(doorLogFraction(door(1, 99))).toBe(12);
    expect(doorLogFraction(door(1, 4))).toBe(4);
  });

  it('Jumppoint der eigenen Fraktion: Eintrag mit Jumppoint-ID', async () => {
    const { setPlaces, pressLJump } = await import('../src/server/world/places');
    const c = await mk(2, { fraction: 6, rank: 1 });
    setPlaces([{ id: 9, a: { x: 0, y: 0, z: 0 }, b: { x: 50, y: 0, z: 0 }, fractionId: 6, locked: false, resetLockedOnStart: true, elevator: null, floorA: '', floorB: '', vehicle: false, headingA: null, headingB: null, breakItem: 65, breakSeconds: 60, description: '' }]);
    expect(await pressLJump(c.player, c)).toBe(true);
    expect(inserts()[0]!.params).toEqual([6, 'jumppoint', 9, 'Jumppoint 9', 'lock', 200, 'Vor2 Nach2', 20, 0]);
  });

  it('Schreibfehler stören das Schließen nicht', async () => {
    const { logDoorAccess } = await import('../src/server/world/door-access-log');
    const c = await mk(3, { fraction: 5 });
    const orig = fakeDb.execute;
    fakeDb.execute = async () => {
      throw new Error('weg');
    };
    try {
      expect(() => logDoorAccess(c, [{ kind: 'door', targetId: 1, name: 'x', fractionId: 5 }], 'lock')).not.toThrow();
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      fakeDb.execute = orig;
    }
  });
});

describe('/tuerlog', () => {
  it('Leitung sieht die eigene Fraktion (Standard 20 Einträge) im NativeUI-Fenster', async () => {
    await mk(4, { fraction: 5, rank: 10 });
    logRows = [{ created_at: '2026-12-13 14:05:09', kind: 'door', target_id: 1, target_name: 'Haupttür', action: 'unlock', character_name: 'Max Muster', admin_duty: 0 }];
    await say(4, '/tuerlog');
    const q = executed.find((e) => e.sql.includes('FROM `log_door_access`'))!;
    expect(q.sql).toContain('WHERE `fraction_id` = ? ORDER BY `created_at` DESC, `id` DESC LIMIT ?');
    expect(q.params).toEqual([5, 20]);
    const menu = JSON.parse(String(to(4, 'window_show').at(-1)!.args[1])) as { windowTitle: string; options: { title: string; description: string }[] };
    expect(menu.windowTitle).toBe('Türprotokoll Fraktion 5');
    expect(menu.options[1]).toMatchObject({ title: '13.12.2026 14:05:09 – Max Muster', description: 'Tür Haupttür (ID 1) aufgeschlossen' });
    expect(adminLog()).toHaveLength(0); // Leitung ist kein Admin-Vorgang
  });

  it('Anzahl begrenzt auf 50; fremde Fraktion für Leitung gesperrt; Mitglieder ohne Leitung abgewiesen', async () => {
    await mk(5, { fraction: 5, rank: 12 });
    await say(5, '/tuerlog 500');
    expect(executed.at(-1)!.params).toEqual([5, 50]);
    await say(5, '/tuerlog 10 7');
    expect(lastNote(5)).toBe('Du kannst nur das Protokoll deiner Fraktion einsehen.');
    await mk(6, { fraction: 5, rank: 9 });
    await say(6, '/tuerlog');
    expect(lastNote(6)).toBe('Nur die Fraktionsleitung kann das Türprotokoll einsehen.');
    expect(to(6, 'window_show')).toHaveLength(0);
    await say(5, '/tuerlog abc');
    expect(lastNote(5)).toContain('Benutzung: /tuerlog');
  });

  it('Admin mit Recht sieht jede Fraktion, Einsicht im Admin-Log', async () => {
    await mk(7, { level: 5 });
    await say(7, '/tuerlog');
    expect(lastNote(7)).toBe('Benutzung: /tuerlog [Anzahl] [Fraktions-ID]');
    await say(7, '/tuerlog 5 3');
    expect(executed.find((e) => e.sql.includes('FROM `log_door_access`'))!.params).toEqual([3, 5]);
    expect(adminLog()).toHaveLength(1);
    expect(adminLog()[0]!.params[2]).toContain('Türprotokoll der Fraktion 3');
    await mk(8, { level: 4 });
    await say(8, '/tuerlog 5 3');
    expect(to(8, 'window_show')).toHaveLength(0);
  });
});

describe('Migration V054 und Aufbewahrung', () => {
  it('Tabelle mit Index (fraction_id, created_at), Kategorie support (30 Tage)', async () => {
    const { DOOR_ACCESS_MIGRATIONS } = await import('../src/server/migrations/v054-door-access-log');
    const sqls: string[] = [];
    await DOOR_ACCESS_MIGRATIONS[0]!.up({ db: { execute: async (s: string) => (sqls.push(s), { affectedRows: 0, insertId: 0 }) } } as never);
    expect(DOOR_ACCESS_MIGRATIONS[0]!.version).toBe(54);
    expect(sqls[0]).toContain('CREATE TABLE IF NOT EXISTS `log_door_access`');
    expect(sqls[0]).toContain('KEY `idx_door_access_fraction_created` (`fraction_id`, `created_at`)');
    expect(sqls[0]).toContain('utf8mb4_general_ci');
    const { LOG_TABLES, RETENTION } = await import('../src/server/core/log-retention');
    expect(LOG_TABLES.log_door_access!.category).toBe('support');
    expect(RETENTION.support.get()).toBe(30);
  });
});
