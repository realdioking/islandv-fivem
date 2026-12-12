import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * ADM-01 Admin-Knast, Checkpoint-Prison, /afreeze, Noclip – Ablauftests mit nachgebildeten FiveM-Globals.
 * Ersetzt keinen Test auf einem echten FXServer (siehe docs/STATUS.md).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const buckets = new Map<string, number>();
const shared = new Map<string, Map<string, unknown>>();
const dropped: string[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(String(src), b),
  GetPlayerRoutingBucket: (src: string) => buckets.get(String(src)) ?? 0,
  Player: (src: string) => {
    if (!shared.has(String(src))) shared.set(String(src), new Map());
    const m = shared.get(String(src))!;
    return { state: { set: (k: string, v: unknown) => m.set(k, v) } };
  },
  DropPlayer: (src: string) => dropped.push(String(src)),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('a.username = ?') && p[0] === 'Offline') return [{ id: 77, firstname: 'Otto', lastname: 'Off' }];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let jail: typeof import('../src/server/admin/jail');
let admin: Ch;
let user: Ch;

async function fire(src: number, name: string, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const say = (src: number, msg: string) => fire(src, 'chat_send', msg);
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });
const pos = (src: number) => coords.get(String(src))!;
/** Testspieler 2 an Checkpoint i stellen (Server prüft Position und Dimension – SEC-24). */
const at = (i: number) => {
  const c = jail.CheckpointPrison.checkpointPositions[i]!;
  coords.set('2', [c.x, c.y, c.z]);
  buckets.set('2', 9999);
};

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  (await import('../src/server/chat')).registerChatSystem();
  jail = await import('../src/server/admin/jail');
  jail.registerJail();
  (await import('../src/server/admin/commands')).registerAdminCommands();
  (await import('../src/server/admin/tools')).registerAdminTools();
  const mk = (src: number, acc: string, first: string, last: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = acc;
    p.data.set('adminlevel', level);
    coords.set(String(src), [0, 0, 0]);
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = last;
    c.loaded = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  admin = mk(1, 'Chef', 'Anna', 'Admin', 7);
  user = mk(2, 'Spieler', 'Max', 'Muster', 0);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
});

describe('Admin-Knast (ADM-01)', () => {
  it('nur ab Level 4 und mit positiver Zeit', async () => {
    await say(2, '/ajail Anna Admin 10 Test');
    expect(notes(2).at(-1)!.text).toContain('keine Berechtigung');
    await say(1, '/ajail Max Muster 0 Test');
    expect(notes(1).at(-1)!.text).toBe('Die Zeit muss eine positive Zahl sein!');
    expect(user.adminJail).toBe(false);
  });

  it('/ajail per Name schickt online in den Knast (Dimension 9999) und speichert die alte Position', async () => {
    coords.set('2', [100, 200, 30]);
    await say(1, '/ajail Max Muster 15 Zu Schnell Gefahren');
    expect(user.adminJail).toBe(true);
    expect(user.adminJailReason).toBe('Zu Schnell Gefahren');
    expect(pos(2)).toEqual([4840.571, -5174.425, 2.0]);
    expect(buckets.get('2')).toBe(9999);
    expect(user.adminJailOldX).toBe(100);
    expect(executed.some((e) => e.sql.includes('`adminJail` = 1') && e.params[2] === 20)).toBe(true);
    expect(emitted.some((e) => e.name === 'announce_send' || e.name === 'notification_send')).toBe(true);
  });

  it('Sekundentakt: Verlassen des Gebiets → zurück, Ablauf → Entlassung', async () => {
    coords.set('2', [0, 0, 0]);
    await jail.jailTick(user);
    expect(pos(2)).toEqual([4840.571, -5174.425, 2.0]);
    user.adminJailTime = new Date(Date.now() - 1000);
    await jail.jailTick(user);
    expect(user.adminJail).toBe(false);
    expect(pos(2)).toEqual([1846.0262, 2584.3738, 45.67213]);
    expect(buckets.get('2')).toBe(0);
  });

  it('/ajail per Accountname offline schreibt nur die DB', async () => {
    await say(1, '/ajail Offline 30 Regelbruch');
    expect(executed.some((e) => e.sql.includes('`adminJail` = 1') && e.params[2] === 77)).toBe(true);
    expect(notes(1).some((n) => n.text.includes('(Offline)'))).toBe(true);
  });

  it('/uajail entlässt online', async () => {
    await say(1, '/ajail Max Muster 5 x');
    await say(1, '/uajail Max Muster');
    expect(user.adminJail).toBe(false);
    expect(pos(2)).toEqual([1846.0262, 2584.3738, 45.67213]);
  });
});

describe('Checkpoint-Prison (ADM-01)', () => {
  it('/cpjail prüft die Anzahl und startet den Parcours beim Client', async () => {
    await say(1, '/cpjail Max Muster 9 x');
    expect(notes(1).at(-1)!.text).toBe('Ungültige Checkpoint-Anzahl (1-8)!');
    await say(1, '/cpjail Max Muster 3 Rennen');
    expect(user.cpjail).toBe(true);
    const start = to(2, 'cpjail_start').at(-1)!;
    expect(start.args[0]).toBe(3);
    expect(JSON.parse(String(start.args[1]))).toHaveLength(3);
    await say(1, '/cpjail Max Muster 2 nochmal');
    expect(notes(1).at(-1)!.text).toBe('Der Spieler ist bereits im Admin- oder Checkpoint-Jail!');
  });

  it('Fernauslösung und falscher Index werden ignoriert, richtiger Checkpoint zählt hoch', async () => {
    user.cpjailLastCheckpointTime = new Date(Date.now() - 60_000);
    await fire(2, 'cpjail_checkpointReached', 0); // steht nicht am Checkpoint
    expect(user.cpjailCheckpointsDone).toBe(0);
    at(1);
    await fire(2, 'cpjail_checkpointReached', 1); // falscher Index
    expect(user.cpjailCheckpointsDone).toBe(0);
    at(0);
    await fire(2, 'cpjail_checkpointReached', 0);
    expect(user.cpjailCheckpointsDone).toBe(1);
    expect(to(2, 'cpjail_nextCheckpoint').at(-1)!.args).toEqual([1, 3]);
  });

  it('zu schnell zwischen Checkpoints → Fortschritt zurück + Anti-Cheat statt Bann (Phase 1b)', async () => {
    const seen: string[] = [];
    jail.setCppViolationHandler(async (_c, details) => void seen.push(details));
    user.cpjailLastCheckpointTime = new Date(); // gerade eben
    at(1);
    await fire(2, 'cpjail_checkpointReached', 1);
    expect(executed.some((e) => e.sql.includes('`banned` = 1'))).toBe(false);
    expect(user.cpjail).toBe(true);
    expect(user.cpjailCheckpointsDone).toBe(0);
    expect(to(2, 'cpjail_nextCheckpoint').at(-1)!.args).toEqual([0, user.cpjailCheckpointsTotal]);
    expect(notes(2).at(-1)!.text).toBe('Zu schnell zwischen den Checkpoints – dein Fortschritt wurde zurückgesetzt!');
    expect(seen).toHaveLength(1);
    // für den nächsten Test: Prison beenden
    await say(1, '/ucpjail Max Muster');
    expect(user.cpjail).toBe(false);
  });

  it('mehr Checkpoints als Streckenpunkte laufen als Runden (Phase 1b)', async () => {
    await jail.sendToCheckpointPrison({ online: user, accountId: user.accountId, displayName: 'Max Muster' }, 10, 'Test');
    user.cpjailCheckpointsDone = 8;
    user.cpjailLastCheckpointTime = new Date(Date.now() - 600_000);
    at(0);
    await fire(2, 'cpjail_checkpointReached', 8);
    expect(user.cpjailCheckpointsDone).toBe(9);
    await say(1, '/ucpjail Max Muster');
  });

  it('alle Checkpoints geschafft → frei', async () => {
    await say(1, '/cpjail Max Muster 1 kurz');
    user.cpjailLastCheckpointTime = new Date(Date.now() - 60_000);
    at(0);
    await fire(2, 'cpjail_checkpointReached', 0);
    expect(user.cpjail).toBe(false);
    expect(pos(2)).toEqual([1846.0262, 2584.3738, 45.67213]);
    expect(notes(2).at(-1)!.text).toBe('Du hast alle Checkpoints abgearbeitet und bist frei!');
  });
});

describe('Freeze und Noclip (ADM-01)', () => {
  it('/afreeze wirkt nur im Admindienst', async () => {
    admin.aduty = false;
    await say(1, '/afreeze Max Muster');
    expect(to(2, 'player_afreeze')).toHaveLength(0);
    admin.aduty = true;
    await say(1, '/afreeze Max Muster');
    expect(to(2, 'player_afreeze')).toHaveLength(1);
  });

  it('Noclip live nur im Admindienst; macht unsichtbar (BUG-24)', async () => {
    admin.aduty = false;
    await fire(1, 'noclip_switch');
    expect(admin.noClip).toBe(false);
    admin.aduty = true;
    await fire(1, 'noclip_switch');
    expect(admin.noClip).toBe(true);
    expect(shared.get('1')!.get('invisible')).toBe(true);
    expect(to(1, 'switch_noclip_state').at(-1)!.args).toEqual([true]);
    await fire(2, 'noclip_switch'); // Level 0
    expect(user.noClip).toBe(false);
  });
});
