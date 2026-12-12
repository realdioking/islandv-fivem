import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 1b – Anti-Cheat-Stufenmodell: Bestätigung, Strafe, Rückbuchung, Bewegungs- und Kampfprüfungen, Befehle. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const velocity = new Map<number, number[]>();
const health = new Map<number, number>();
const vehicleOf = new Map<number, number>();
const invincible = new Set<string>();
const attached = new Set<number>();
let cancelled = 0;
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
  GetEntityVelocity: (e: number) => velocity.get(e) ?? [0, 0, 0],
  GetEntityHealth: (e: number) => health.get(e) ?? 200,
  GetPedArmour: () => 0,
  GetPlayerInvincible: (src: string) => invincible.has(src),
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetEntityAttachedTo: (e: number) => (attached.has(e) ? 99 : 0),
  GetVehiclePedIsIn: (ped: number) => vehicleOf.get(ped) ?? 0,
  GetVehicleType: () => 'automobile',
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetPlayerEndpoint: () => '1.2.3.4',
  CancelEvent: () => void cancelled++,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let caseRow: Row | null = null;
let detectionRows: Row[] = [];
const fakeDb = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `ac_case`')) return (caseRow ? [caseRow] : []) as T[];
    if (sql.includes('FROM `ac_detection`')) return detectionRows as T[];
    if (sql.includes('FROM `log_login`')) return [{ n: 10 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
} as Queryable;
type Ch = import('../src/server/character/character').Character;
let S: typeof import('../src/server/anticheat/strikes');
let M: typeof import('../src/server/anticheat/movement');
let C: typeof import('../src/server/anticheat/combat');
let reg: typeof import('../src/server/chat/registry');
let perm: typeof import('../src/server/core/permissions');
let a: Ch;
let adm: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const acDetections = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_detection`')).map((e) => e.params[2]);
const run = async (cmd: string, c: Ch) => {
  const words = cmd.split(' ');
  await reg.commandHandler(words[0]!)!({ p: c.player, c, message: cmd, words, check: cmd.toLowerCase().split(' ') });
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/anticheat/strikes');
  M = await import('../src/server/anticheat/movement');
  C = await import('../src/server/anticheat/combat');
  reg = await import('../src/server/chat/registry');
  perm = await import('../src/server/core/permissions');
  (await import('../src/server/anticheat')).registerAnticheatSystem();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, newLogin: false, firstname: first, lastname: 'Test' });
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Max');
  adm = mk(2, 'Admin');
  perm.setAdminLevel(adm.player, 6);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  S.resetStrikes();
  M.resetMovement();
  C.resetCombat();
  caseRow = null;
  detectionRows = [];
  cancelled = 0;
  Object.assign(a, { cpjail: false, cpjailCheckpointsTotal: 0, aduty: false, noClip: false, dead: false, moneyHand: 100, moneyBank: 1000 });
  a.player.lastServerMove = -1e9;
  coords.set(1, [0, 0, 0]);
  velocity.set(1, [0, 0, 0]);
  health.delete(1);
  vehicleOf.delete(1);
  invincible.clear();
  attached.clear();
});

describe('Stufenmodell', () => {
  it('Punkte und Bestätigung: leicht 1, stark 2, eindeutig 3; Bewährung senkt die Schwelle', () => {
    const d = (severity: 'soft' | 'strong' | 'hard') => ({ detector: 'x', severity, details: '', at: 0 });
    expect(S.evaluate([d('soft'), d('soft')], false)).toEqual({ score: 2, confirmed: false });
    expect(S.evaluate([d('soft'), d('strong')], false)).toEqual({ score: 3, confirmed: true });
    expect(S.evaluate([d('strong')], false).confirmed).toBe(false);
    expect(S.evaluate([d('hard')], false).confirmed).toBe(true);
    expect(S.evaluate([d('soft'), d('soft')], true).confirmed).toBe(true);
    expect([1, 2, 3, 4, 5].map(S.checkpointsFor)).toEqual([30, 60, 120, 240, 240]);
  });

  it('Verdacht: Team-Meldung höchstens alle 30 s je Prüfung, nichts für den Spieler', async () => {
    await S.detect(a, 'speedhack', 'soft', 'x', 1_000);
    await S.detect(a, 'teleport', 'soft', 'y', 2_000);
    expect(notes(2).filter((t) => t.startsWith('Verdacht:'))).toHaveLength(2);
    S.resetStrikes();
    emitted.length = 0;
    await S.detect(a, 'speedhack', 'soft', 'x', 1_000);
    await S.detect(a, 'speedhack', 'soft', 'x', 5_000);
    expect(notes(2)).toHaveLength(1);
    expect(notes(1)).toHaveLength(0);
  });

  it('Bestätigung: Prison, Bewährung, Rückbuchung des Gewinns seit dem ersten Verdacht', async () => {
    await S.detect(a, 'teleport', 'strong', 'weit', 10_000);
    a.moneyBank += 5000; // „ercheatet“
    a.moneyHand += 50;
    expect(await S.detect(a, 'noclip', 'soft', 'fliegt', 20_000)).toBe(true);
    expect(a.moneyBank + a.moneyHand).toBe(1100);
    expect(a.cpjail).toBe(true);
    expect(a.cpjailCheckpointsTotal).toBe(30);
    const up = executed.find((e) => e.sql.startsWith('INSERT INTO `ac_case`'))!;
    expect(up.params.slice(0, 2)).toEqual([10, 1]);
    expect(notes(1).at(-1)).toContain('$5050 wurden zurückgebucht');
    expect(notes(2).some((t) => t.startsWith('Bestätigt:'))).toBe(true);
    expect(S.windowOf(10)).toBeUndefined();
  });

  it('Wiederholung: Akte zählt hoch, doppelt so viele Checkpoints; auf Bewährung reichen 2 Punkte', async () => {
    caseRow = { offences: 1, probation_until: new Date(Date.now() + 86_400_000) };
    await S.detect(a, 'speedhack', 'soft', 'a');
    expect(await S.detect(a, 'speedhack', 'soft', 'b')).toBe(true);
    expect(a.cpjailCheckpointsTotal).toBe(60);
  });

  it('Erkennungen außerhalb des 15-Minuten-Fensters verfallen', async () => {
    await S.detect(a, 'teleport', 'strong', 'x', 0);
    expect(await S.detect(a, 'speedhack', 'soft', 'y', 16 * 60_000)).toBe(false);
    expect(a.cpjail).toBe(false);
  });
});

describe('Bewegung', () => {
  const step = async (x: number, y: number, z: number, at: number) => {
    coords.set(1, [x, y, z]);
    await M.sampleMovement(a, at);
  };

  it('Teleport zu Fuß wird erkannt, Server-Teleport und Ausnahmen nicht', async () => {
    await step(0, 0, 0, 1_000);
    await step(500, 0, 0, 2_000);
    expect(acDetections()).toEqual(['teleport']);
    executed.length = 0;
    a.player.markServerMove();
    await step(2000, 0, 0, Date.now());
    await step(2001, 0, 0, Date.now() + 1000);
    a.aduty = true;
    await step(5000, 0, 0, Date.now() + 2000);
    expect(acDetections()).toEqual([]);
  });

  it('Fahrzeug: hohe Geschwindigkeit erlaubt, Ein-/Aussteigen ohne Messung', async () => {
    vehicleOf.set(1, 55);
    await step(0, 0, 0, 1_000);
    await step(100, 0, 0, 2_000);
    vehicleOf.delete(1);
    await step(400, 0, 0, 3_000); // Fahrzeugwechsel zwischen den Messungen
    expect(acDetections()).toEqual([]);
  });

  it('Speedhack erst nach 3 schnellen Messungen in Folge, Sturz zählt nicht', async () => {
    velocity.set(1, [20, 0, 0]);
    await step(0, 0, 100, 0);
    await step(20, 0, 100, 1_000);
    await step(40, 0, 100, 2_000);
    await step(60, 0, 80, 3_000); // fällt → Serie bricht ab
    await step(80, 0, 80, 4_000);
    expect(acDetections()).toEqual([]);
    await step(100, 0, 80, 5_000);
    await step(120, 0, 80, 6_000);
    expect(acDetections()).toEqual(['speedhack']);
  });

  it('Noclip: anhaltendes Steigen zu Fuß; angehängt (getragen) nicht', async () => {
    attached.add(1);
    for (let i = 0; i <= 4; i++) await step(i * 5, 0, i * 6, i * 1000);
    expect(acDetections()).toEqual([]);
    attached.clear();
    M.resetMovement();
    for (let i = 0; i <= 3; i++) await step(i * 5, 0, i * 6, 10_000 + i * 1000);
    expect(acDetections()).toEqual(['noclip']);
  });

  it('Ingame-Fehlalarm: Sprint (7 m/s) mit Server-Geschwindigkeit 0 ist kein Noclip; Leiter und Sprung auch nicht', async () => {
    velocity.set(1, [0, 0, 0]);
    for (let i = 0; i <= 10; i++) await step(i * 7.1, 0, 0, i * 1000);
    for (let i = 0; i <= 6; i++) await step(71, 0, i * 1.5, 20_000 + i * 1000); // Leiter
    await step(71, 0, 12, 28_000); // Sprung hoch …
    await step(71, 0, 9, 29_000); // … und wieder runter
    expect(acDetections()).toEqual([]);
  });

  it('Leben über Maximum und Godmode-Flag', async () => {
    health.set(1, 400);
    for (let i = 0; i < 3; i++) await step(0, 0, 0, i * 1000);
    expect(acDetections()).toEqual(['health']);
    health.delete(1);
    invincible.add('1');
    for (let i = 0; i < 30; i++) await step(0, 0, 0, 10_000 + i * 1000);
    expect(acDetections()).toEqual(['health', 'godmode']);
  });
});

describe('Kampf', () => {
  it('Aimbot-Muster: 3 verschiedene Fernziele in 2 s; Nahkampf/nah nicht', () => {
    expect(C.trackHit(a, 1, 50, false, 0)).toBe(false);
    expect(C.trackHit(a, 2, 10, false, 100)).toBe(false);
    expect(C.trackHit(a, 2, 60, true, 200)).toBe(false);
    expect(C.trackHit(a, 2, 60, false, 500)).toBe(false);
    expect(C.trackHit(a, 3, 45, false, 1500)).toBe(true);
    expect(acDetections()).toEqual(['aimbot']);
    expect(C.trackHit(a, 4, 45, false, 9000)).toBe(false);
  });

  it('Explosion ohne passende Waffe wird verworfen; mit Waffe, im Fahrzeug oder freigegeben nicht', async () => {
    const fire = async (type: number) => {
      g.source = 1;
      for (const h of handlers.get('explosionEvent') ?? []) await h(1, { explosionType: type });
    };
    await fire(4);
    expect(cancelled).toBe(1);
    expect(acDetections()).toEqual(['explosion']);
    await fire(7); // kein Waffen-Explosionstyp (z. B. Fahrzeug)
    vehicleOf.set(1, 5);
    await fire(4);
    vehicleOf.delete(1);
    C.allowExplosions(60_000);
    await fire(4);
    expect(cancelled).toBe(1);
  });
});

describe('Befehle', () => {
  it('/acinfo zeigt Akte und Erkennungen (Level 3+)', async () => {
    perm.setAdminLevel(a.player, 0);
    await run('/acinfo Max Test', a);
    expect(notes(1).at(-1)).toBe('Du hast keine Berechtigung für diesen Befehl!');
    caseRow = { offences: 2, probation_until: null };
    detectionRows = [{ detector: 'teleport', severity: 'strong', details: '500 m', created_at: new Date(0), confirmed: 1 }];
    await run('/acinfo Max Test', adm);
    expect(notes(2)[0]).toBe('Max Test: 2 bestätigte Verstöße, keine Bewährung.');
    expect(notes(2)[1]).toContain('Teleport (strong): 500 m');
  });

  it('/acpardon setzt die Akte zurück und loggt (Level 6+)', async () => {
    await run('/acpardon Max Test', adm);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `ac_case` SET `offences` = 0') && e.params[0] === 10)).toBe(true);
    expect(notes(2).at(-1)).toContain('wurde zurückgesetzt');
  });
});

describe('Teil 2 – Godmode, Kopfschuss-Quote, Wirtschaft, Werkzeuge', () => {
  it('Godmode: mehrere Treffer ohne Lebensverlust ergeben einen starken Verdacht, echter Verlust nicht', async () => {
    let t = 1_000_000;
    for (let i = 0; i < 3; i++) {
      C.expectDamage(a, 80, t);
      expect(await C.checkDamageTaken(a, t + 2000)).toBe(false);
      t += 5000;
    }
    expect(acDetections()).not.toContain('godmode_damage');
    C.expectDamage(a, 80, t);
    expect(await C.checkDamageTaken(a, t + 2000)).toBe(true);
    expect(acDetections()).toContain('godmode_damage');

    C.resetCombat();
    for (let i = 0; i < 5; i++) {
      health.set(1, 200);
      C.expectDamage(a, 80, t);
      health.set(1, 130);
      expect(await C.checkDamageTaken(a, t + 2000)).toBe(false);
      t += 5000;
    }
  });

  it('Godmode: Heilung durch den Server, Admindienst und Paintball zählen nicht', async () => {
    const t = 2_000_000;
    C.expectDamage(a, 80, t);
    a.player.lastServerHeal = t + 500;
    expect(await C.checkDamageTaken(a, t + 2000)).toBe(false);
    a.player.lastServerHeal = 0;
    a.aduty = true;
    C.expectDamage(a, 80, t);
    expect(await C.checkDamageTaken(a, t + 2000)).toBe(false);
  });

  it('Kopfschuss-Quote: fast nur Kopftreffer → stark, gemischt → nichts', () => {
    const t = 3_000_000;
    let r: string | null = null;
    for (let i = 0; i < 25; i++) r = C.trackHeadshot(a, i < 22 ? 20 : 11, t + i);
    expect(r).toBe('strong');
    expect(acDetections()).toContain('headshot_ratio');
    for (let i = 0; i < 25; i++) r = C.trackHeadshot(a, i % 3 === 0 ? 20 : 11, t + 100 + i);
    expect(r).toBeNull();
    expect(C.trackHeadshot(a, undefined, t)).toBeNull();
  });

  it('Wirtschaft: großer Geldzugang ist nur ein Hinweis (keine Strafe), Ein-/Auszahlen hebt sich auf', () => {
    a.handTransaction('ATM', -200_000);
    a.bankTransaction('ATM', 200_000, false);
    expect(acDetections()).not.toContain('economy_money');
    a.bankTransaction('Hausverkauf', 300_000, false);
    expect(acDetections()).toContain('economy_money');
    expect(S.windowOf(a.accountId)).toBeUndefined();
    expect(notes(2).some((n) => n.startsWith('Hinweis:'))).toBe(true);
    a.bankTransaction('Hausverkauf', 300_000, false);
    expect(acDetections().filter((d) => d === 'economy_money')).toHaveLength(1);
  });

  it('Schwellen: /acset nur innerhalb der Grenzen, wirkt sofort und wird gespeichert', async () => {
    const st = await import('../src/server/anticheat/settings');
    expect(st.applySetting('confirm_score', 1)).toMatch(/Erlaubt/);
    expect(st.applySetting('headshot_soft', 0.5)).toBeNull();
    expect(st.applySetting('base_checkpoints', 2.5)).toMatch(/Ganze Zahl/);
    perm.setAdminLevel(adm.player, 8);
    await run('/acset base_checkpoints 40', adm);
    expect(S.checkpointsFor(1)).toBe(40);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `ac_settings`') && e.params[0] === 'base_checkpoints')).toBe(true);
    expect(st.applySetting('base_checkpoints', 30)).toBeNull();
    expect(st.applySetting('headshot_soft', 0.6)).toBeNull();
    perm.setAdminLevel(adm.player, 6);
    await run('/acset base_checkpoints 50', adm);
    expect(S.checkpointsFor(1)).toBe(30);
  });

  it('/acrelease hebt die letzte Strafe auf, erstattet die Rückbuchung und entlässt aus dem Prison', async () => {
    caseRow = { offences: 1, last_refund: 500, last_character_id: 100, last_offence: new Date() };
    a.cpjail = true;
    await run('/acrelease Max Test', adm);
    expect(a.moneyBank).toBe(1500);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `ac_case` SET `offences` = ?') && e.params[0] === 0)).toBe(true);
    expect(a.cpjail).toBe(false);
    expect(notes(1).at(-1)).toContain('aufgehoben');
    caseRow = { offences: 0, last_refund: 0 };
    await run('/acrelease Max Test', adm);
    expect(notes(2).at(-1)).toContain('keine Anti-Cheat-Strafe');
  });

  it('/acnote speichert einen Vermerk, „-“ löscht ihn', async () => {
    await run('/acnote Max Test Einspruch per Ticket 123', adm);
    const ins = executed.find((e) => e.sql.includes('`note`'))!;
    expect(String(ins.params[1])).toContain('Einspruch per Ticket 123');
    executed.length = 0;
    await run('/acnote Max Test -', adm);
    expect(executed.find((e) => e.sql.includes('`note`'))!.params[1]).toBeNull();
  });

describe('/acstats (12.12.2026)', () => {
  it('nur mit Recht acstats (Rang 6); Auswertung im Chat, Zeitraum 1–90 Tage', async () => {
    perm.setAdminLevel(adm.player, 5);
    await run('/acstats', adm);
    expect(notes(2).at(-1)).toBe('Du hast keine Berechtigung für diesen Befehl!');
    perm.setAdminLevel(adm.player, 6);
    await run('/acstats 0', adm);
    expect(notes(2).at(-1)).toBe('Zeitraum: 1–90 Tage.');
    detectionRows = [1, 2, 3, 4].map((acc) => ({ account_id: acc, detector: 'speedhack', severity: 'soft', details: '13.0 m/s zu Fuß über 3 s', confirmed: 0 }));
    await run('/acstats 7', adm);
    const out = notes(2);
    expect(out.some((n) => n.startsWith('Anti-Cheat letzte 7 Tage: 4 Erkennungen, 10 aktive Accounts'))).toBe(true);
    expect(out.some((n) => n.startsWith('Speedhack: 4 Treffer, 4 Spieler (40 %)'))).toBe(true);
    expect(out.some((n) => n.includes('40 % aller aktiven Spieler') && n.includes('vermutlich zu scharf'))).toBe(true);
  });

  it('Bewegungsschwellen sind per /acset einstellbar, Standardwerte unverändert', async () => {
    const st = await import('../src/server/anticheat/settings');
    const v = (k: string) => st.settingDef(k)!.get();
    expect([v('move_foot_speed'), v('move_foot_slack'), v('move_vehicle_speed'), v('move_air_speed'), v('move_vehicle_slack'), v('move_strong_teleport')]).toEqual([40, 15, 110, 200, 25, 300]);
    expect([v('move_speedhack'), v('move_speedhack_streak'), v('move_noclip_climb'), v('move_noclip_streak'), v('move_health_streak'), v('move_godmode_streak')]).toEqual([12, 3, 4, 3, 3, 30]);
    expect(st.applySetting('move_speedhack', 15)).toBeNull();
    expect(M.MOVE_RULES.speedhack).toBe(15);
    expect(st.applySetting('move_speedhack', 5)).toMatch(/Erlaubt/);
    expect(st.applySetting('move_speedhack', 12)).toBeNull();
  });
});
});
