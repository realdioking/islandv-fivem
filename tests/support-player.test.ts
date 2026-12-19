import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 3: Spielerfenster im Support-Laptop – Daten, Rechte je Rang, Geld geben/nehmen, Teleport an Position, Knast. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetEntityHealth: () => undefined,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `log_admin`')) return [{ time: '2026-12-12 10:00:00', type: 'Kick', text: 'Test' }] as unknown as T[];
    if (sql.includes('FROM `account_warn`') && sql.includes('LEFT JOIN')) return [{ id: 4, reason: 'RDM', created_at: '2026-12-12 09:00:00', revoked_at: null, admin: 'Boss' }] as unknown as T[];
    if (sql.includes('COUNT(*)')) return [{ n: 1 }] as unknown as T[];
    if (sql.includes('SELECT `offences`, `probation_until` FROM `ac_case`')) return [{ offences: 2, probation_until: null }] as unknown as T[];
    if (sql.includes('SELECT `note`, `last_refund` FROM `ac_case`')) return [{ note: 'Einspruch offen', last_refund: 5000 }] as unknown as T[];
    if (sql.includes('FROM `ac_detection`')) return [{ detector: 'speed', severity: 'hard', details: '180 km/h zu Fuß', created_at: '2026-12-12 08:00:00', confirmed: 1 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let S: typeof import('../src/server/laptop/support-player');
let perm: typeof import('../src/server/core/permissions');
let admin: Ch;
let target: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/laptop/support-player');
  perm = await import('../src/server/core/permissions');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, name: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = name;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: 'T' + src, lastname: 'Test', moneyHand: 500, moneyBank: 1000 });
    chars.characters.set(p.accountId, c);
    return c;
  };
  admin = mk(1, 'Admin');
  target = mk(2, 'Ziel');
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  target.moneyHand = 500;
  target.moneyBank = 1000;
});

describe('Rechte je Rang', () => {
  it('Rang 3 sieht Kick und Verwarnen, aber kein Geld/Bann/Knast; Rang 7 auch Geld geben', () => {
    perm.setAdminLevel(admin.player, 3);
    const a3 = S.allowedActions(admin.player);
    expect([a3.kick, a3.warn, a3.tppos]).toEqual([true, true, true]);
    expect([a3.ban, a3.ajail, a3.moneyGive, a3.moneyTake, a3.recreate]).toEqual([false, false, false, false, false]);
    perm.setAdminLevel(admin.player, 7);
    const a7 = S.allowedActions(admin.player);
    expect([a7.ban, a7.ajail, a7.cpjail, a7.moneyGive, a7.moneyTake, a7.recreate]).toEqual([true, true, true, true, true, true]);
  });
  it('nicht erlaubte Aktion wird serverseitig abgelehnt, auch wenn der Client sie schickt', async () => {
    perm.setAdminLevel(admin.player, 3);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyGive', { kind: 'hand', amount: 100, reason: 'Test' })).toBe('Keine Berechtigung');
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'rm -rf', {})).toBe('Unbekannte Aktion');
    expect(target.moneyHand).toBe(500);
  });
});

describe('Spielerdaten', () => {
  it('enthält Geld, Status, Verwarnungen und Admin-Log des Accounts', async () => {
    perm.setAdminLevel(admin.player, 7);
    const d = await S.playerDetail(admin.player, target);
    expect(d).toMatchObject({ account: 'Ziel', accountId: 20, moneyHand: 500, moneyBank: 1000, dead: false });
    expect(d.warns[0]).toMatchObject({ id: 4, reason: 'RDM', revoked: false, admin: 'Boss' });
    expect(d.adminLog[0]).toMatchObject({ type: 'Kick', text: 'Test' });
    expect(executed.length).toBe(0);
  });
});

describe('Geld', () => {
  it('geben und nehmen nur mit Grund, ganzzahlig, nicht unter 0; Log mit Vorher/Nachher', async () => {
    perm.setAdminLevel(admin.player, 7);
    // Audit 12.12.2026: nur im Admindienst
    admin.aduty = false;
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyGive', { kind: 'bank', amount: 250, reason: 'Erstattung' })).toBe('Nur im Admindienst');
    admin.aduty = true;
    expect(S.moneyAction(admin.player, admin, admin, 'bank', 250, true, 'Selbst')).toBe('Nicht am eigenen Charakter');
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyGive', { kind: 'bank', amount: 250, reason: '' })).toBe('Bitte einen Grund angeben');
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyGive', { kind: 'bank', amount: 2.5, reason: 'Erstattung' })).toMatch(/Betrag/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyGive', { kind: 'bank', amount: 250, reason: 'Erstattung Bug' })).toBeNull();
    expect(target.moneyBank).toBe(1250);
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'))!;
    expect(logRow.params.slice(-2)).toEqual(['1000', '1250']);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyTake', { kind: 'hand', amount: 600, reason: 'Dupe' })).toMatch(/Nicht genug/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'moneyTake', { kind: 'hand', amount: 200, reason: 'Dupe' })).toBeNull();
    expect(target.moneyHand).toBe(300);
    expect(notes(2).some((t) => t.includes('200 $ (Bargeld) abgezogen'))).toBe(true);
  });
});

describe('Teleport und Knast', () => {
  it('Teleport an Position nur im Admindienst und mit gültigen Koordinaten', async () => {
    perm.setAdminLevel(admin.player, 7);
    admin.aduty = false;
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tppos', { x: 1, y: 2, z: 3 })).toBe('Nur im Admindienst');
    admin.aduty = true;
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tppos', { x: 1, y: 2, z: 99999 })).toBe('Ungültige Koordinaten');
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tppos', { x: '100,5', y: -200, z: 30 })).toBeNull();
    expect(coords.get(2)).toEqual([100.5, -200, 30]);
  });
  it('Admin-Knast verlangt Minuten und Grund', async () => {
    perm.setAdminLevel(admin.player, 7);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'ajail', { minutes: 0, reason: 'x' })).toMatch(/Minuten/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'ajail', { minutes: 10, reason: '' })).toMatch(/Grund/);
    expect(await S.runPlayerAction(admin.player, admin, 'Nieman', 'ajail', { minutes: 10, reason: 'x' })).toMatch(/nicht/);
  });
});

describe('Zeitbann im Panel (12.12.2026)', () => {
  it('nur ab Rang 4, Stunden 1–8760 und Grund; setzt account.timeban wie /tban', async () => {
    perm.setAdminLevel(admin.player, 3);
    expect(S.allowedActions(admin.player).tban).toBe(false);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tban', { hours: 24, reason: 'x' })).toBe('Keine Berechtigung');
    perm.setAdminLevel(admin.player, 4);
    expect(S.allowedActions(admin.player).tban).toBe(true);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tban', { hours: 0, reason: 'x' })).toMatch(/Stunden/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tban', { hours: 9000, reason: 'x' })).toMatch(/Stunden/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tban', { hours: 24, reason: '' })).toMatch(/Grund/);
    executed.length = 0;
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'tban', { hours: 24, reason: 'Regelbruch' })).toBeNull();
    const row = executed.find((e) => e.sql.startsWith('UPDATE `account` SET `timeban`'));
    expect(row?.params[1]).toBe(target.accountId);
  });
});

describe('Erlaubte Charakteranzahl (12.12.2026)', () => {
  it('Recht support.maxCharacters (Standard Rang 6), Anzahl 1–10, nicht unter vorhandene; schreibt account.maxCharacters', async () => {
    perm.setAdminLevel(admin.player, 5);
    expect(S.allowedActions(admin.player).maxchars).toBe(false);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'maxchars', { count: 3 })).toBe('Keine Berechtigung');
    perm.setAdminLevel(admin.player, 6);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'maxchars', { count: 0 })).toMatch(/Anzahl 1–10/);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'maxchars', { count: 11 })).toMatch(/Anzahl 1–10/);
    executed.length = 0;
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'maxchars', { count: 3 })).toBeNull();
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `account` SET `maxCharacters`'));
    expect(upd?.params).toEqual([3, target.accountId]);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`'))).toBe(true);
    const d = await S.playerDetail(admin.player, target);
    expect([d.maxCharacters, d.characterCount]).toEqual([1, 1]);
  });
});

describe('ADMPANEL 19.12.2026: ergänzte Aktionen', () => {
  const run = (a: string, params: Record<string, unknown> = {}) => S.runPlayerAction(admin.player, admin, 'Ziel', a, params);
  it('heilen/Weste/Nachricht/Dimension je nach Recht; Admindienst wo der Befehl ihn verlangt', async () => {
    perm.setAdminLevel(admin.player, 3);
    expect(await run('heal')).toBe('Keine Berechtigung');
    expect(await run('message', { text: 'Bitte melden' })).toBeNull();
    expect(notes(2)).toContain('Bitte melden');
    expect(await run('message', { text: ' ' })).toMatch(/Nachricht/);
    perm.setAdminLevel(admin.player, 4);
    target.foodLevel = 10;
    expect(await run('heal')).toBeNull();
    expect(target.foodLevel).toBe(100);
    target.dead = true;
    expect(await run('heal')).toMatch(/Revive/);
    target.dead = false;
    expect(await run('armor')).toBeNull();
    admin.aduty = false;
    for (const a of ['uncuff', 'freeze', 'setdim']) expect(await run(a, { dimension: 0 }), a).toBe('Nur im Admindienst');
    admin.aduty = true;
    target.cuffed = true;
    expect(await run('uncuff')).toBeNull();
    expect(target.cuffed).toBe(false);
    expect(await run('freeze')).toBeNull();
    expect(emitted.some((e) => e.target === 2 && e.name === 'player_afreeze')).toBe(true);
    expect(await run('setdim', { dimension: 0 })).toBeNull();
  });
  it('Entlassen nur, wer sitzt; Item nur gültig; Fraktionssperre ist eine gültige Aktion', async () => {
    perm.setAdminLevel(admin.player, 8);
    expect(await run('uajail')).toMatch(/nicht im Admin-Knast/);
    expect(await run('ucpjail')).toMatch(/nicht im CP-Prison/);
    expect(await run('giveitem', { itemId: 999999, amount: 1 })).toMatch(/kein Item/);
    expect(await run('giveitem', { itemId: 1, amount: 0 })).toMatch(/Anzahl/);
    expect(await run('unwarn', { id: 4 })).toMatch(/Keine aktive Verwarnung/);
    expect(await run('remfs')).toBe('Keine aktive Fraktionssperre');
    target.frakSperre = new Date(Date.now() + 60_000);
    expect(await run('remfs')).toBeNull();
    expect(target.frakSperre).toBeNull();
  });
});

describe('Anti-Cheat-Panel', () => {
  it('Akte im Spielerfenster nur mit Recht acinfo (Rang 3); Aktionen je Rang', async () => {
    perm.setAdminLevel(admin.player, 2);
    expect((await S.playerDetail(admin.player, target)).ac).toBeNull();
    perm.setAdminLevel(admin.player, 3);
    const d = await S.playerDetail(admin.player, target);
    expect(d.ac).toMatchObject({ offences: 2, probation: null, note: 'Einspruch offen', lastRefund: 5000 });
    expect(d.ac!.detections[0]).toMatchObject({ severity: 'hard', details: '180 km/h zu Fuß', confirmed: true });
    expect([d.actions.acnote, d.actions.acpardon, d.actions.acrelease]).toEqual([true, false, false]);
    perm.setAdminLevel(admin.player, 6);
    const a6 = S.allowedActions(admin.player);
    expect([a6.acpardon, a6.acrelease]).toEqual([true, true]);
  });
  it('Vermerk über das Fenster: gleiche Funktion wie /acnote, Log ohne Notruf', async () => {
    perm.setAdminLevel(admin.player, 3);
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'acnote', { note: 'Fehlalarm geprüft' })).toBeNull();
    const row = executed.find((e) => e.sql.startsWith('INSERT INTO `ac_case`'))!;
    expect(row.params[0]).toBe(20);
    expect(String(row.params[1])).toContain('Admin: Fehlalarm geprüft');
    expect(notes(1)).toContain('Vermerk gespeichert.');
    expect(await S.runPlayerAction(admin.player, admin, 'Ziel', 'acpardon', {})).toBe('Keine Berechtigung');
  });
  it('Schwellen: ändern nur mit acset (Rang 8), Grenzen wie /acset', async () => {
    const AC = await import('../src/server/anticheat');
    perm.setAdminLevel(admin.player, 7);
    expect(await AC.acSet(admin.player, 'confirm_score', 5)).toBe('Du hast keine Berechtigung für diesen Befehl!');
    perm.setAdminLevel(admin.player, 8);
    expect(await AC.acSet(admin.player, 'confirm_score', 999)).not.toBeNull();
    expect(await AC.acSet(admin.player, 'gibtsnicht', 1)).toContain('Unbekannte Einstellung');
    const before = AC.acSettingsView().find((x) => x.key === 'confirm_score')!.value;
    expect(await AC.acSet(admin.player, 'CONFIRM_SCORE', before + 1)).toBeNull();
    expect(AC.acSettingsView().find((x) => x.key === 'confirm_score')!.value).toBe(before + 1);
    await AC.acSet(admin.player, 'confirm_score', before);
    expect(AC.acSettingsView()).toHaveLength(26); // 14 + 12 Bewegungsschwellen (12.12.2026)
  });
});
