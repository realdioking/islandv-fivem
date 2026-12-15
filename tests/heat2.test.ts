import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * HEAT2 (14.12.2026, docs/specs/HEAT2-alle-illegalen.md): Aktivitätsart im Tipp-Text, neue Heat-Einstellungen (live),
 * Speicherung der Aktivitätsart, Hehler-Heat (Verkäufer + Standort), „Hehler hochnehmen“ (Rechte, Schließen, Umzug).
 * Die Einbindung in die einzelnen Quellen prüfen tests/shoprob, hunting, crime-burglary, crime2-smuggling,
 * crime2-laundering (je ein HEAT2-Test). Abhängigkeiten von fence-heat nachgebildet (gangwar, fence, places, F10).
 */
(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;
type Note = { target: unknown; color: string; header: string; text: string };
const notes: Note[] = [];
const events: { target: unknown; name: string; args: unknown[] }[] = [];
vi.mock('../src/server/core/notify', () => ({ notify: (target: unknown, color: string, header: string, text: string) => notes.push({ target, color, header, text }) }));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));
const chars = new Map<number, unknown>();
vi.mock('../src/server/character/character', () => ({ characters: chars }));
vi.mock('../src/server/character/lookup', () => ({ rpLabel: () => 'Beamter' }));
vi.mock('../src/server/chat/registry', () => ({ command: () => undefined }));
let officersOnDuty = 4;
vi.mock('../src/server/fraction/gangwar', () => ({
  RAID_MIN_RANK: 5,
  minRaidOfficers: () => 4,
  raidForces: () => Array.from({ length: officersOnDuty }),
  // wie gangwar.isRaidForce: SAPD/FIB im Dienst, Army/GOV nur im Special Duty
  isRaidForce: (c: { fractionId: number; duty: boolean; aduty: boolean; specialduty?: boolean }) =>
    c.duty && !c.aduty && ([2, 3].includes(c.fractionId) || ([6, 7].includes(c.fractionId) && !!c.specialduty)),
}));
type Pt = { id: number; name: string; pos: { x: number; y: number; z: number }; heading: number; pedId: number | null };
let points: Pt[] = [];
let near: Pt | undefined;
vi.mock('../src/server/crime/fence', () => ({ fencePoints: () => points, fenceAt: () => near }));
let pedReloads = 0;
vi.mock('../src/server/world/places', () => ({ reloadPeds: async () => void pedReloads++ }));
const f10: { name: string; fn: (p: unknown, c: unknown) => unknown }[] = [];
vi.mock('../src/server/keypress/press-f10', () => ({ onPressF10: (name: string, fn: (p: unknown, c: unknown) => unknown) => f10.push({ name, fn }) }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const H = await import('../src/server/fraction/heat');
const FH = await import('../src/server/crime/fence-heat');
const settings = await import('../src/server/core/server-settings');

const sqlLog: { sql: string; params: unknown[] }[] = [];
const q = {
  query: async () => [],
  execute: async (sql: string, params: unknown[] = []) => (sqlLog.push({ sql, params }), { affectedRows: 1, insertId: 0 }),
} as unknown as import('../src/server/core/db').Queryable;

const mkPlayer = (id: number) => ({ id, triggerEvent: (name: string, ...args: unknown[]) => events.push({ target: id, name, args }) });
const mkChar = (id: number, fractionId: number, extra: Record<string, unknown> = {}) => {
  const c = { characterId: id, accountId: id, fractionId, fracRank: 0, duty: false, aduty: false, loaded: true, dead: false, cuffed: false, policeCuffed: false, player: mkPlayer(id), ...extra };
  chars.set(id, c);
  return c as unknown as import('../src/server/character/character').Character;
};
const cop = mkChar(1, 2, { duty: true, fracRank: 6 }); // SAPD Rang 6 im Dienst
const fib = mkChar(2, 3, { duty: true, fracRank: 2 }); // FIB Rang 2 im Dienst
const civ = mkChar(3, 0);
const gang = mkChar(4, 12);
const offDuty = mkChar(5, 2, { duty: false, fracRank: 10 });
const admin = mkChar(6, 2, { duty: true, aduty: true, fracRank: 10 });
const army = mkChar(7, 7, { duty: true, specialduty: true, fracRank: 10 }); // Army im Special Duty
const A: Pt = { id: 1, name: 'Hafen', pos: { x: 100, y: 100, z: 10 }, heading: 0, pedId: 11 };
const B: Pt = { id: 2, name: 'Wüste', pos: { x: 3000, y: 3000, z: 30 }, heading: 0, pedId: 12 };
const T0 = 1_000_000_000_000;
const HOUR = 3_600_000;
const tipsTo = (id: number) => notes.filter((n) => n.target === mkPlayerTarget(id) && (n.header === 'Hinweis' || n.header === 'Razzia'));
const mkPlayerTarget = (id: number) => (chars.get(id) as { player: unknown }).player;

beforeEach(async () => {
  notes.length = 0;
  events.length = 0;
  sqlLog.length = 0;
  pedReloads = 0;
  officersOnDuty = 4;
  H.resetHeatForTests();
  FH.resetFenceHeat();
  settings.resetSettingValues();
  points = [A, B];
  near = A;
});

describe('HEAT2 – Aktivitätsart und Tipp-Text', () => {
  it('Tipp/Razzia nennen die Aktivitätsart, nie den Spieler; ohne Art der bisherige Text', () => {
    H.addHeat('c:3', 40, A.pos, T0, () => 0.5, 'fence');
    const tip = tipsTo(1).at(-1)!.text;
    expect(tip).toBe('Anonymer Tipp: Hinweis auf Hehlerei im markierten Gebiet.');
    expect(tipsTo(2)).toHaveLength(1); // FIB im Dienst bekommt ihn auch
    expect(tipsTo(5)).toHaveLength(0); // außer Dienst nicht
    H.addHeat('c:3', 40, A.pos, T0, () => 0.5, 'burglary');
    expect(tipsTo(1).at(-1)!.text).toBe('Razzia-Hinweis: Mehrere Quellen bestätigen eine Einbruchsserie im markierten Gebiet!');
    expect(H.heatAlertText('tip', null)).toBe('Anonymer Tipp: Verdächtige Aktivitäten (Drogen/Waffen) im markierten Gebiet.');
    for (const a of Object.keys(H.HEAT_ACTIVITY_TEXT) as import('../src/server/fraction/heat').HeatActivity[]) expect(H.heatAlertText('tip', a)).toContain(H.HEAT_ACTIVITY_TEXT[a]);
  });
  it('letzte Aktivität gilt; Aufruf ohne Art behält die gespeicherte', () => {
    H.addHeat('f:12', 5, A.pos, T0, Math.random, 'smuggling');
    H.addHeat('f:12', 5, A.pos, T0);
    expect(H.heatEntry('f:12')!.activity).toBe('smuggling');
    H.addHeatFor(gang, 30, A.pos, 'laundering');
    expect(tipsTo(1).at(-1)!.text).toContain('Geldwäsche');
  });
  it('Standardwerte und live änderbare Einstellungen', async () => {
    expect([H.HEAT.burglaryBreakIn, H.HEAT.burglaryLootPer1000, H.HEAT.shopRob, H.HEAT.smugglingDelivery, H.HEAT.launderingPer10k, H.HEAT.poaching, H.HEAT.fenceSalePer1000, H.HEAT.fencePointPer1000]).toEqual([12, 6, 20, 30, 8, 2, 2, 2]);
    await settings.setSetting(q, 'heat.shopRob', 35, 1);
    await settings.setSetting(q, 'heat.poaching', 0.5, 1);
    expect(H.HEAT.shopRob).toBe(35);
    expect(H.HEAT.poaching).toBe(0.5);
    expect('error' in (await settings.setSetting(q, 'heat.shopRob', 101, 1))).toBe(true);
  });
  it('heatPer: anteilig, ungültig/≤ 0 → 0; addHeat ignoriert NaN', () => {
    expect(H.heatPer(25_000, 10_000, 8)).toBe(20);
    expect(H.heatPer(500, 1000, 6)).toBe(3);
    expect(H.heatPer(-1, 1000, 6)).toBe(0);
    expect(H.heatPer(Number.NaN, 1000, 6)).toBe(0);
    H.addHeat('c:3', Number.NaN, A.pos, T0);
    expect(H.heatEntry('c:3')).toBeUndefined();
  });
  it('Aktivitätsart wird gespeichert und geladen (V092)', async () => {
    H.addHeat('c:3', 12, A.pos, T0, Math.random, 'poaching');
    await H.saveHeat(q);
    const row = sqlLog.find((x) => x.sql.includes('crime_heat'))!;
    expect(row.sql).toContain('`activity`');
    expect(row.params.at(-1)).toBe('poaching');
    const load = { query: async () => [{ subject: 'c:3', heat: 12, x: 1, y: 2, z: 3, level: 0, activity: 'poaching' }, { subject: 'c:9', heat: 5, x: 0, y: 0, z: 0, level: 0, activity: 'quatsch' }, { subject: 'c:8', heat: 5, x: 0, y: 0, z: 0, level: 0 }] };
    expect(await H.loadHeat(load as never)).toBe(3);
    expect(H.heatEntry('c:3')!.activity).toBe('poaching');
    expect(H.heatEntry('c:9')!.activity).toBeNull(); // unbekannte Werte nicht übernehmen
    expect(H.heatEntry('c:8')!.activity).toBeNull(); // Stand ohne Spalte
  });
});

describe('HEAT2 – Hehler-Heat', () => {
  it('onFenceSale: Verkäufer und Standort je 1.000 $ anteilig, Ort = Hehler', () => {
    FH.onFenceSale(civ, 5_000, A, T0);
    expect(H.heatOf('c:3')).toBe(10);
    expect(H.heatOf('h:1')).toBe(10);
    expect(H.heatEntry('c:3')!.pos).toEqual(A.pos);
    FH.onFenceSale(gang, 2_500, A, T0);
    expect(H.heatOf('f:12')).toBe(5);
    expect(H.heatOf('h:1')).toBe(15); // Standort sammelt aus allen Verkäufen
  });
  it('Standort erreicht die Tipp-Schwelle → Hinweis auf Hehlerei mit Hehler-Ort als Gebiet', () => {
    FH.onFenceSale(civ, 20_000, A, T0);
    expect(tipsTo(1).map((n) => n.text)).toContain('Anonymer Tipp: Hinweis auf Hehlerei im markierten Gebiet.');
    const hint = events.find((e) => e.target === 1 && e.name === 'heat_hint')!;
    const [, x, y] = hint.args as number[];
    expect(Math.hypot(x! - A.pos.x, y! - A.pos.y)).toBeLessThanOrEqual(300);
  });
});

describe('HEAT2 – Hehler hochnehmen', () => {
  const tip = () => FH.onFenceSale(civ, 20_000, A, T0); // Standort-Heat 40 → Tipp
  it('Nicht-Staat und Beamte außer Dienst/im Admindienst: F10 wird nicht verarbeitet', async () => {
    tip();
    for (const c of [civ, gang, offDuty, admin, army]) expect(await FH.pressF10FenceBust(c.player as never, c, T0, q)).toBe(false);
    expect(FH.isFenceClosed(1, T0)).toBe(false);
  });
  it('Rang, Tipp und Mindestzahl Beamte werden geprüft', async () => {
    expect(await FH.pressF10FenceBust(cop.player as never, cop, T0, q)).toBe(true);
    expect(notes.at(-1)!.text).toContain('Hinweis auf Hehlerei'); // ohne Tipp kein Zugriff
    tip();
    await FH.pressF10FenceBust(fib.player as never, fib, T0, q);
    expect(notes.at(-1)!.text).toContain('ab Rang 5');
    officersOnDuty = 3;
    await FH.pressF10FenceBust(cop.player as never, cop, T0, q);
    expect(notes.at(-1)!.text).toContain('mindestens 4 Beamte');
    near = undefined;
    expect(await FH.pressF10FenceBust(cop.player as never, cop, T0, q)).toBe(false); // nicht am Hehler
    expect(FH.isFenceClosed(1, T0)).toBe(false);
  });
  it('Zugriff: Standort geschlossen (Einstellung), Standort-Heat 0, Verkäufer-Heat bleibt, gespeichert, Ped weg', async () => {
    tip();
    const sellerHeat = H.heatOf('c:3');
    expect(await FH.pressF10FenceBust(cop.player as never, cop, T0, q)).toBe(true);
    expect(FH.fenceClosedReason(1, T0 + 1)).toBe('raid');
    expect(FH.fenceClosedText(1, T0 + 1)).toContain('6 Stunden');
    expect(H.heatOf('h:1')).toBe(0);
    expect(H.heatOf('c:3')).toBe(sellerHeat);
    expect(notes.some((n) => n.target === cop.player && n.text.startsWith('Hehler hochgenommen'))).toBe(true);
    expect(notes.some((n) => n.target === army.player && n.text.startsWith('Hehler hochgenommen'))).toBe(true); // RAZZIAARMY
    const save = sqlLog.find((x) => x.sql.includes('fence_closure'))!;
    expect(save.params[0]).toBe(1);
    expect(save.params[2]).toBe(1); // verbrannt
    expect(save.params[4]).toBe(1); // Beamter
    expect(sqlLog.some((x) => x.sql.startsWith('UPDATE `ped`') && x.params[0] === 1 && x.params[1] === 11)).toBe(true);
    expect(pedReloads).toBe(1);
    expect(FH.fenceClosedText(2, T0 + 1)).toBeNull(); // anderer Standort offen
    await FH.pressF10FenceBust(cop.player as never, cop, T0 + 2, q);
    expect(notes.at(-1)!.text).toContain('schon weg'); // kein zweiter Zugriff
  });
  it('Schließzeit live einstellbar', async () => {
    await settings.setSetting(q, 'fence.bustClosed', 2, 1);
    tip();
    await FH.pressF10FenceBust(cop.player as never, cop, T0, q);
    expect(FH.fenceClosure(1)!.closedUntil).toBe(T0 + 2 * HOUR);
  });
  it('Umzug: nach der Schließzeit bleibt A verbrannt, solange B offen ist; wird B hochgenommen, zieht der Hehler nach A', async () => {
    tip();
    await FH.pressF10FenceBust(cop.player as never, cop, T0, q);
    const later = T0 + 7 * HOUR;
    expect(FH.fenceClosedReason(1, later)).toBe('moved');
    expect(FH.fenceClosedText(1, later)).toContain('umgezogen');
    near = B;
    FH.onFenceSale(civ, 20_000, B, later);
    await FH.pressF10FenceBust(cop.player as never, cop, later, q);
    expect(FH.fenceClosedReason(2, later + 1)).toBe('raid');
    expect(FH.fenceClosedReason(1, later + 1)).toBeNull(); // Hehler arbeitet wieder an A
    expect(FH.fenceClosure(1)!.burned).toBe(false);
  });
  it('nur ein Standort: nach der Schließzeit wieder offen', async () => {
    points = [A];
    tip();
    await FH.pressF10FenceBust(cop.player as never, cop, T0, q);
    expect(FH.isFenceClosed(1, T0 + 5 * HOUR)).toBe(true);
    expect(FH.isFenceClosed(1, T0 + 6 * HOUR)).toBe(false);
    sqlLog.length = 0;
    await FH.syncFencePeds(T0 + 6 * HOUR, q);
    expect(sqlLog.some((x) => x.sql.startsWith('UPDATE `ped`') && x.params[0] === 0 && x.params[1] === 11)).toBe(true);
  });
  it('Zustand übersteht den Neustart (fence_closure laden)', async () => {
    const load = { query: async () => [{ point_id: 2, closed_until: new Date(T0 + HOUR), burned: 1, busted_at: new Date(T0), busted_by: 1 }] };
    expect(await FH.loadFenceClosures(load as never)).toBe(1);
    expect(FH.fenceClosedReason(2, T0)).toBe('raid');
  });
  it('Hinweis für Beamte am Hehler nur bei aktivem Tipp; F10-Handler registriert', () => {
    expect(FH.fencePoliceHint(cop, 1)).toBeNull();
    tip();
    expect(FH.fencePoliceHint(cop, 1)).toContain('F10');
    expect(FH.fencePoliceHint(civ, 1)).toBeNull();
    FH.registerFenceHeat();
    expect(f10.some((h) => h.name === 'fenceBust')).toBe(true);
  });
});

describe('HEAT2 – Migration V092', () => {
  it('additiv: Spalte nur wenn fehlend, Tabelle fence_closure', async () => {
    const { HEAT2_MIGRATIONS } = await import('../src/server/migrations/v092-heat2');
    const sql: string[] = [];
    const ctx = { db: { execute: async (s: string) => void sql.push(s) }, tableExists: async () => true, columnExists: async () => false, log: () => undefined };
    expect(HEAT2_MIGRATIONS[0]!.version).toBe(92);
    await HEAT2_MIGRATIONS[0]!.up(ctx as never);
    expect(sql[0]).toContain('ADD COLUMN `activity`');
    expect(sql[1]).toContain('CREATE TABLE IF NOT EXISTS `fence_closure`');
    sql.length = 0;
    await HEAT2_MIGRATIONS[0]!.up({ ...ctx, columnExists: async () => true } as never);
    expect(sql.some((s) => s.includes('ADD COLUMN'))).toBe(false);
  });
});
