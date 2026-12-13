import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * ADM-01 Bau-/Testserver-Befehle (src/Command/Admin/*.cs) – Ablauftests mit nachgebildeten FiveM-Globals.
 * Ersetzt keinen Test auf einem echten FXServer.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const objects: unknown[][] = [];
let testServer = true;
/** 13.12.2026: affectedRows der Fake-DB (0 = ID nicht gefunden) */
let affected = 1;
let nextPed = 900;
const deletedPeds = new Set<number>();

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
  GetEntityHeading: () => 90.123456,
  GetHashKey: (s: string) => s.length,
  CreateObjectNoOffset: (...a: unknown[]) => (objects.push(a), 5),
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  DropPlayer: () => undefined,
  CreatePed: () => ++nextPed,
  DoesEntityExist: (e: number) => e > 0 && !deletedPeds.has(e),
  DeleteEntity: (e: number) => deletedPeds.add(e),
  Entity: () => ({ state: { set: () => undefined } }),
  NetworkGetNetworkIdFromEntity: (e: number) => e + 10000,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** 13.12.2026: Admin-Log-Einträge getrennt (jede Bau-Aktion wird protokolliert) */
const adminLogs: { sql: string; params: readonly SqlParam[] }[] = [];
/** Zeilen, die die Fake-DB auf SELECT … WHERE id = ? liefert (Tabelle → Zeile) – fürs Nachladen nach dem Anlegen */
const rowsByTable = new Map<string, Row>();
const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.startsWith('SELECT 1 FROM `fraction`')) return p[0] === 3 ? [{}] : [];
    const m = /^SELECT \* FROM `(\w+)` WHERE `\w+` = \?/.exec(sql);
    const row = m ? rowsByTable.get(m[1]!) : undefined;
    return row ? [row] : [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.includes('`log_admin`')) {
      adminLogs.push({ sql, params });
      return { affectedRows: 1, insertId: 0 };
    }
    executed.push({ sql, params });
    return { affectedRows: affected, insertId: 42 };
  },
};

async function say(src: number, msg: string): Promise<void> {
  g.source = src;
  for (const h of handlers.get('chat_send') ?? []) await h(msg);
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });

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
    coords.set(String(src), [1.234567, 2.345678, 3.456789]);
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'F' + src;
    c.lastname = 'L' + src;
    c.loaded = true;
    chars.characters.set(p.accountId, c);
  };
  mk(1, 7);
  mk(2, 8);
  mk(3, 0);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  adminLogs.length = 0;
  rowsByTable.clear();
  testServer = true;
  affected = 1;
});

describe('Bau-Befehle (ADM-01)', () => {
  it('schreibt Position (4 Nachkommastellen) parametrisiert, Namen landen nie im SQL', async () => {
    await say(1, "/createGarage Hafen'); DROP TABLE x;-- 2");
    expect(executed).toHaveLength(0); // Typ ist keine Zahl → Syntax-Hinweis
    expect(notes(1).at(-1)!.text).toContain('Benutzung: /creategarage');
    await say(1, "/createGarage Hafen'--");
    expect(executed[0]!.sql).toBe('INSERT INTO `garages` (`x`, `y`, `z`, `r`, `garageName`, `garageType`) VALUES (?, ?, ?, ?, ?, ?)');
    expect(executed[0]!.params).toEqual([1.2346, 2.3457, 3.4568, 90.1235, "Hafen'--", 0]);
    expect(notes(1).at(-1)!.text).toBe('Das hast eine Garage angelegt!');
  });

  it('nur auf dem Testserver und ab dem Level des Bestands', async () => {
    testServer = false;
    await say(1, '/ci');
    testServer = true;
    await say(3, '/ci');
    await say(1, '/spawnhos true'); // Level 8
    expect(executed).toHaveLength(0);
    await say(2, '/spawnhos true');
    expect(executed[0]!.params.at(-1)).toBe(1);
    expect(notes(2).at(-1)!.text).toBe('Gespeichert (ID 42).');
  });

  it('Unterstriche werden wie im Bestand zu Leerzeichen, Navi speichert nur x/y (5 Stellen)', async () => {
    await say(1, '/createNavi Los_Santos_PD 2');
    expect(executed[0]!.params).toEqual(['Los Santos PD', 1.23457, 2.34568, 2]);
  });

  it('Fraktionsbefehle nur für existierende Fraktionen', async () => {
    await say(2, '/sfm 9');
    expect(executed).toHaveLength(0);
    await say(2, '/sfm 3');
    expect(executed[0]!.sql).toContain('`fraction_bank`');
  });

  it('/createSpeedCam legt Blitzer, Marker und Blip für alle an', async () => {
    await say(1, '/createSpeedCam 80');
    expect(executed[0]!.params.at(-1)).toBe(80);
    const adds = emitted.filter((e) => e.name === 'iv:world:add').map((e) => JSON.parse(String(e.args[0])));
    expect(adds.map((a) => a.kind)).toEqual(['marker', 'blip']);
    expect(adds[1].name).toBe('Blitzer 80KM/h');
    expect(adds[0].scale).toBe(40);
  });

  it('/createCam setzt das Objekt 1,2 m tiefer und speichert es', async () => {
    rowsByTable.set('map_objects', { id: 42, x: 1.2346, y: 2.3457, z: 2.2568, r: 90.1235, object: 299608302 });
    await say(1, '/createCam');
    expect(executed[0]!.params[2]).toBe(2.2568);
    expect(objects.at(-1)![0]).toBe(299608302);
  });

  it('/getteam nur für exakt Level 7 (Bestand ==), holt alle Teammitglieder', async () => {
    coords.set('1', [10, 20, 30]);
    await say(2, '/getteam');
    expect(coords.get('2')).not.toEqual([10, 20, 30]);
    await say(1, '/getteam');
    expect(coords.get('2')).toEqual([10, 20, 30]);
    expect(coords.get('3')).not.toEqual([10, 20, 30]);
  });

  it('/co aktualisiert die Zelle per ID', async () => {
    await say(1, '/co 5');
    expect(executed[0]!.sql).toBe('UPDATE `prison_cell` SET `outX` = ?, `outY` = ?, `outZ` = ? WHERE `cell_ID` = ?');
    expect(executed[0]!.params.at(-1)).toBe(5);
  });
});

describe('UPDATE per ID ohne Treffer (13.12.2026, F8)', () => {
  it.each([
    ['/co 999', 'Zelle'],
    ['/cvsc 999', 'Vehicle Shop'],
    ['/cvsv 999', 'Vehicle Shop'],
    ['/cvsvs 999', 'Vehicle Shop'],
    ['/sfs 3', 'Fraktion'],
  ])('%s meldet „ID nicht gefunden“ statt Erfolg', async (cmd, header) => {
    affected = 0;
    await say(2, cmd);
    expect(executed[0]!.sql.startsWith('UPDATE')).toBe(true);
    expect(notes(2)).toEqual([{ header, text: 'ID nicht gefunden.' }].map((n) => expect.objectContaining(n)));
  });

  it('mit Treffer weiterhin Erfolgsmeldung', async () => {
    await say(2, '/cvsc 4');
    expect(notes(2).at(-1)!.text).toBe('Du hast die Kamera gesetzt!');
  });
});

describe('/spawnped je Admin (13.12.2026, F9)', () => {
  it('neuer Ped löscht den vorherigen desselben Admins, nicht den eines anderen; Verlassen räumt auf', async () => {
    await say(1, '/spawnped a_m_m_bevhills_01');
    const first = nextPed;
    await say(2, '/spawnped a_m_m_bevhills_01');
    const other = nextPed;
    await say(1, '/spawnped a_f_y_beach_01');
    expect(deletedPeds.has(first)).toBe(true);
    expect(deletedPeds.has(other)).toBe(false);
    await say(1, '/animped dict anim');
    const anim = emitted.filter((e) => e.name === 'iv:world:pedAnim').at(-1)!;
    expect(anim.args[0]).toBe(nextPed + 10000); // eigener (neuester) Ped
    const { hooks } = await import('../src/server/core/hooks');
    const { players } = await import('../src/server/core/player');
    await hooks.playerLeaving.run(players.get(2));
    expect(deletedPeds.has(other)).toBe(true);
  });
});

describe('Fehlerbehandlung', () => {
  it('DB-Fehler (z. B. Name zu lang) wird dem Admin angezeigt statt verschluckt', async () => {
    const orig = fakeDb.execute;
    fakeDb.execute = async () => {
      throw new Error("Data too long for column 'name'");
    };
    try {
      await say(1, '/createShop SehrLangerName');
    } finally {
      fakeDb.execute = orig;
    }
    expect(notes(1).at(-1)!.text).toBe("Nicht gespeichert: Data too long for column 'name'");
  });
});

describe('/createShop (BUG-33)', () => {
  it('schreibt die Pflichtspalte description (Ort, Unterstriche → Leerzeichen; sonst Name)', async () => {
    await say(1, '/createShop 24/7_Shop Mirror_Park');
    expect(executed[0]!.params.slice(-2)).toEqual(['24/7_Shop', 'Mirror Park']);
    await say(1, '/createShop Laden');
    expect(executed[1]!.params.slice(-2)).toEqual(['Laden', 'Laden']);
  });
});
