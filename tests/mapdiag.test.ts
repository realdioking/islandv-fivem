import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import {
  assessMapDiag,
  IPL_NAME,
  MAPDIAG_MAX_IPLS,
  MAPDIAG_WATCH_IPLS,
  MAPDIAG_WESTON_IPLS,
  sanitizeMapDiag,
  summarizeMapDiag,
  type MapDiagReport,
} from '../src/shared/map-diag';

/**
 * /mapdiag (13.12.2026, Betreibermeldung „unsichtbarer Berg, man fällt durch“): Prüfung/Auswertung des Client-Berichts
 * (shared/map-diag.ts) und Ablauf Befehl → Client → Ergebnis (admin/commands/mapdiag.ts) mit nachgebildeten Globals.
 * Die Messung selbst (Natives) ist nur im Spiel prüfbar.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [-2580, 1890, 160],
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined, stop: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

function report(over: Partial<MapDiagReport> = {}): MapDiagReport {
  return {
    x: -2580.5, y: 1890.25, z: 160, heading: 90, zone: 'TONGVAH', build: 3751, interior: 0, interiorAtCoords: 0,
    collisionBefore: true, collisionAfter: true, groundBelow: { found: true, z: 159 }, groundTop: { found: true, z: 159 },
    ray: { hit: true, z: 159 }, heightAboveGround: 1, falling: false, inWater: false, island: false,
    ipls: [
      { name: 'hei_cs1_05', active: true, action: '', source: '' },
      { name: 'rc12b_default', active: false, action: 'remove', source: 'login' },
    ],
    probes: [{ dx: 15, dy: 0, found: true, groundZ: 160 }],
    ...over,
  };
}

describe('shared/map-diag', () => {
  it('übernimmt einen gültigen Bericht unverändert (gerundet)', () => {
    expect(sanitizeMapDiag(JSON.parse(JSON.stringify(report())))).toEqual(report());
  });

  it('verwirft manipulierte oder unvollständige Berichte', () => {
    expect(sanitizeMapDiag(null)).toBeNull();
    expect(sanitizeMapDiag([])).toBeNull();
    expect(sanitizeMapDiag({ ...report(), x: 'a' })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), x: 1e9 })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), zone: '<b>x</b>' })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), ipls: [{ name: 'a; DROP', active: true, action: '', source: '' }] })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), ipls: [{ name: 'a', active: true, action: 'delete', source: '' }] })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), ipls: Array.from({ length: 65 }, () => report().ipls[0]) })).toBeNull();
    expect(sanitizeMapDiag({ ...report(), probes: Array.from({ length: 17 }, () => report().probes[0]) })).toBeNull();
    const { ray: _ray, ...noRay } = report();
    expect(sanitizeMapDiag(noRay)).toBeNull();
  });

  it('meldet keine Auffälligkeit bei geladenem Boden', () => {
    const r = report({ ipls: [] });
    expect(assessMapDiag(r)).toEqual(['Keine Auffälligkeit an dieser Stelle (Kollision geladen, Boden unter dem Spieler).']);
  });

  it('erkennt ein Kollisionsloch unter dem Spieler und den Hang in der Umgebung', () => {
    const r = report({
      collisionAfter: false,
      groundBelow: { found: false, z: 0 },
      groundTop: { found: true, z: 20 },
      ray: { hit: false, z: 0 },
      ipls: [],
      probes: [
        { dx: 15, dy: 0, found: true, groundZ: 160 },
        { dx: -15, dy: 0, found: false, groundZ: 0 },
      ],
    });
    const hints = assessMapDiag(r);
    expect(hints.some((h) => h.includes('NICHT geladen'))).toBe(true);
    expect(hints.some((h) => h.includes('Loch in der Kollision'))).toBe(true);
    expect(hints.some((h) => h.includes('1 von 2 Umgebungspunkten'))).toBe(true);
    expect(hints.some((h) => h.includes('Hang/Berg hier ohne Kollision'))).toBe(true);
  });

  it('nennt entfernte, nicht geladene und inaktive beobachtete IPLs', () => {
    const r = report({
      ipls: [
        { name: 'rc12b_default', active: false, action: 'remove', source: 'login' },
        { name: 'ch_DLC_Arcade', active: false, action: 'request', source: 'places' },
        { name: 'hei_cs1_05', active: false, action: '', source: '' },
      ],
    });
    const hints = assessMapDiag(r);
    expect(hints).toContain('Vom Port entfernte IPLs: rc12b_default.');
    expect(hints).toContain('Angefordert, aber nicht aktiv: ch_DLC_Arcade.');
    expect(hints).toContain('Beobachtete Bestands-IPLs nicht aktiv: hei_cs1_05.');
    expect(summarizeMapDiag(r)).toContain('Build 3751');
  });

  it('wertet die Weston-Kandidaten getrennt von den Bestands-IPLs aus', () => {
    const r = report({
      ipls: [
        { name: 'hei_ch1_09_mansion_shared', active: false, action: '', source: '' },
        { name: 'hei_ch1_09_mansion_generic', active: true, action: '', source: '' },
        { name: 'hei_cs1_05', active: false, action: '', source: '' },
      ],
    });
    const hints = assessMapDiag(r);
    expect(hints).toContain('Beobachtete Bestands-IPLs nicht aktiv: hei_cs1_05.');
    expect(hints).toContain('Weston-Kandidaten aktiv 1/2: hei_ch1_09_mansion_generic · nicht aktiv: hei_ch1_09_mansion_shared.');
  });

  it('beobachtet Bestands- und Weston-IPLs innerhalb der Berichtsgrenze', () => {
    expect(MAPDIAG_WESTON_IPLS).toContain('hei_ch1_09_mansion_generic');
    expect(MAPDIAG_WATCH_IPLS.length + MAPDIAG_WESTON_IPLS.length).toBeLessThanOrEqual(MAPDIAG_MAX_IPLS - 16);
    for (const n of MAPDIAG_WESTON_IPLS) expect(IPL_NAME.test(n)).toBe(true);
  });
});

describe('/mapdiag Ablauf', () => {
  type Ch = import('../src/server/character/character').Character;
  let reg: typeof import('../src/server/chat/registry');
  let admin: Ch;
  let player: Ch;
  const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
  const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
  const say = (c: Ch, message: string) => {
    const words = message.split(' ');
    return reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
  };
  const result = async (src: number, payload: unknown) => {
    (g as { source: number }).source = src;
    for (const f of handlers.get('mapdiag_result') ?? []) await f(payload);
  };
  const adminLogs = () => executed.filter((e) => e.sql.includes('`log_admin`'));

  beforeAll(async () => {
    const dbm = await import('../src/server/core/db');
    dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
    reg = await import('../src/server/chat/registry');
    const M = await import('../src/server/admin/commands/mapdiag');
    M.registerMapDiagCommands();
    const chars = await import('../src/server/character/character');
    const { players } = await import('../src/server/core/player');
    const { setAdminLevel } = await import('../src/server/core/permissions');
    const mk = (src: number, level: number): Ch => {
      const p = players.get(src);
      p.accountId = src * 10;
      setAdminLevel(p, level);
      const c = new chars.Character(p, p.accountId, src * 100);
      c.firstname = 'Vor' + src;
      c.lastname = 'Nach' + src;
      c.loaded = true;
      chars.characters.set(p.accountId, c);
      return c;
    };
    admin = mk(1, 4);
    player = mk(2, 0);
  });

  beforeEach(() => {
    emitted.length = 0;
    executed.length = 0;
  });

  it('fordert den Bericht beim Client an und wertet die Antwort aus', async () => {
    await say(admin, '/mapdiag');
    expect(to(1, 'iv:mapdiag').map((e) => e.args)).toEqual([['run']]);
    await result(1, JSON.stringify(report()));
    expect(notes(1)[0]).toContain('Pos -2580.5, 1890.3, 160.0 (TONGVAH)');
    expect(notes(1).some((t) => t.includes('Vom Port entfernte IPLs: rc12b_default.'))).toBe(true);
    expect(adminLogs()).toHaveLength(1);
    expect(adminLogs()[0]!.params[1]).toBe('Mapdiag');
  });

  it('nimmt keinen Bericht ohne vorherige Anforderung an und nur einmal je Anforderung', async () => {
    await result(1, JSON.stringify(report()));
    expect(notes(1)).toHaveLength(0);
    await say(admin, '/mapdiag');
    await result(1, JSON.stringify(report()));
    const n = notes(1).length;
    await result(1, JSON.stringify(report()));
    expect(notes(1)).toHaveLength(n);
  });

  it('verwirft ungültige Berichte ohne Ausgabe', async () => {
    await say(admin, '/mapdiag');
    await result(1, '{kein json');
    await say(admin, '/mapdiag');
    await result(1, JSON.stringify({ ...report(), x: 'x' }));
    expect(notes(1)).toHaveLength(0);
    expect(adminLogs()).toHaveLength(0);
  });

  it('ist ohne Recht wirkungslos', async () => {
    await say(player, '/mapdiag');
    expect(to(2, 'iv:mapdiag')).toHaveLength(0);
    await result(2, JSON.stringify(report()));
    expect(notes(2)).toHaveLength(0);
  });

  it('/mapdiag ipl schaltet nur beim eigenen Client und prüft Name und Modus', async () => {
    await say(admin, '/mapdiag ipl hei_cs1_05 an');
    expect(to(1, 'iv:mapdiag').map((e) => e.args)).toEqual([['ipl', 'hei_cs1_05', true]]);
    expect(emitted.filter((e) => e.name === 'iv:mapdiag' && e.target !== 1)).toHaveLength(0);
    await say(admin, '/mapdiag ipl hei_cs1_05 aus');
    expect(to(1, 'iv:mapdiag').at(-1)!.args).toEqual(['ipl', 'hei_cs1_05', false]);
    emitted.length = 0;
    await say(admin, '/mapdiag ipl bad-name an');
    await say(admin, '/mapdiag ipl hei_cs1_05 vielleicht');
    expect(to(1, 'iv:mapdiag')).toHaveLength(0);
    expect(notes(1).every((t) => t.startsWith('Benutzung'))).toBe(true);
  });

  it('/mapdiag weston an|aus schaltet die Kandidaten nur beim eigenen Client und protokolliert', async () => {
    await say(admin, '/mapdiag weston an');
    expect(to(1, 'iv:mapdiag').map((e) => e.args)).toEqual([['weston', '', true]]);
    expect(adminLogs()).toHaveLength(1);
    expect(String(adminLogs()[0]!.params[2])).toContain('Weston-Kandidaten');
    await say(admin, '/mapdiag weston aus');
    expect(to(1, 'iv:mapdiag').at(-1)!.args).toEqual(['weston', '', false]);
    expect(emitted.filter((e) => e.name === 'iv:mapdiag' && e.target !== 1)).toHaveLength(0);
    await result(1, JSON.stringify(report()));
    expect(notes(1).some((t) => t.includes('Pos '))).toBe(true);
  });

  it('/mapdiag weston prüft den Modus und das Recht', async () => {
    await say(admin, '/mapdiag weston vielleicht');
    await say(player, '/mapdiag weston an');
    expect(emitted.filter((e) => e.name === 'iv:mapdiag')).toHaveLength(0);
    expect(notes(1)).toEqual(['Benutzung: /mapdiag weston an|aus']);
  });
});
