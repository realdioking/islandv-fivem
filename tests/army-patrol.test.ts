import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ARMYPAT (14.12.2026): Streifendienst-Freigabe der Army (fraction/army-patrol.ts), zentrales Staats-Routing
 * (fraction/state-alerts.ts), Laptop-Anbindung (LSPD/FIB erteilen, Army-App zeigt an, PD-Notrufe in der Army-App),
 * Persistenz (V093). Muster wie tests/laptop-services.test.ts: FiveM-Globals gestubbt, Fake-Datenbank.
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
  GetEntityCoords: () => [1, 2, 3],
  SetEntityCoords: () => undefined,
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  GetHashKey: () => 1,
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let AP: typeof import('../src/server/fraction/army-patrol');
let SA: typeof import('../src/server/fraction/state-alerts');
let SVC: typeof import('../src/server/phone/service');
let world: typeof import('../src/server/core/world').world;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = <T = Record<string, unknown>>(src: number, name: string): T | undefined => {
  const e = to(src, name).at(-1);
  return e ? (JSON.parse(String(e.args.at(-1))) as T) : undefined;
};
const mk = async (src: number, first: string): Promise<Ch> => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  p.accountName = `${first}Acc`;
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = first;
  c.lastname = 'Test';
  c.loaded = true;
  c.online = true;
  c.phoneNumber = 5550 + src;
  chars.characters.set(p.accountId, c);
  return c;
};
const reset = (c: Ch, o: Partial<Ch>) =>
  Object.assign(c, { fractionId: 0, fracRank: 0, duty: false, specialduty: false, aduty: false, gtf: false, fmedic: false, isLeitstelle: false, suspend: null, dienstnummer: '', ...o });

let cop: Ch; // 1: SAPD Rang 8 im Dienst
let rookie: Ch; // 2: SAPD Rang 7 im Dienst
let agent: Ch; // 3: FIB Rang 8 im Dienst
let soldier: Ch; // 4: Army Rang 5 im Dienst
let offSoldier: Ch; // 5: Army außer Dienst
let civ: Ch; // 6: Zivilist
let agent2: Ch; // 7: FIB Rang 2

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  world = (await import('../src/server/core/world')).world;
  AP = await import('../src/server/fraction/army-patrol');
  SA = await import('../src/server/fraction/state-alerts');
  SVC = await import('../src/server/phone/service');
  (await import('../src/server/laptop/lspd')).registerLaptopLspd();
  (await import('../src/server/laptop/fib')).registerLaptopFib();
  (await import('../src/server/laptop/army')).registerLaptopArmy();
  (await import('../src/server/laptop/streifen-overview')).registerStreifenOverview(); // STREIFENDEFCON 16.12.2026
  (await import('../src/server/chat/commands-player')).registerPlayerCommands();
  cop = await mk(1, 'Cop');
  rookie = await mk(2, 'Rookie');
  agent = await mk(3, 'Agent');
  soldier = await mk(4, 'Soldat');
  offSoldier = await mk(5, 'Reserve');
  civ = await mk(6, 'Civ');
  agent2 = await mk(7, 'Agentin');
});

beforeEach(async () => {
  world.defconLevel = 4;
  await AP.resetArmyPatrolForTests({ active: false, source: 'defcon', sourceDefcon: 4, actor: null });
  SVC.clearServiceCalls();
  reset(cop, { fractionId: 2, fracRank: 8, duty: true });
  reset(rookie, { fractionId: 2, fracRank: 7, duty: true });
  reset(agent, { fractionId: 3, fracRank: 8, duty: true });
  reset(soldier, { fractionId: 7, fracRank: 5, duty: true });
  reset(offSoldier, { fractionId: 7, fracRank: 5, duty: false });
  reset(civ, {});
  reset(agent2, { fractionId: 3, fracRank: 2, duty: false });
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
});

describe('DEFCON-Automatik', () => {
  it('DEFCON 1–3 erteilen, 4–5 entziehen – auch eine manuelle Freigabe', async () => {
    expect(AP.setDefconLevel(2)).toBe('granted');
    expect(world.defconLevel).toBe(2);
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'defcon', sourceDefcon: 2 });
    expect(texts(4).some((t) => t.includes('freigegeben – durch DEFCON 2'))).toBe(true);
    expect(texts(5)).toHaveLength(0); // Army außer Dienst bekommt keine Meldung
    expect(AP.setDefconLevel(2)).toBe('unchanged');
    expect(AP.setDefconLevel(1)).toBe('source');
    expect(AP.sourceLabel()).toBe('DEFCON 1');
    expect(AP.setDefconLevel(4)).toBe('revoked');
    expect(AP.isArmyPatrolActive()).toBe(false);
    expect(AP.setDefconLevel(5)).toBe('unchanged'); // schon entzogen

    // manuell erteilt (DEFCON 5) → erneute DEFCON-5-Ausrufung entzieht auch die manuelle Freigabe
    expect(AP.setManualClearance(cop, true)).toBeNull();
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'manual' });
    expect(AP.setDefconLevel(5)).toBe('revoked');
    expect(AP.patrolClearance()).toMatchObject({ active: false, source: 'defcon', sourceDefcon: 5 });
  });

  it('DEFCON 1–3 übernimmt eine manuelle Freigabe als DEFCON-Freigabe, „seit“ bleibt', () => {
    const t0 = new Date(2026, 11, 14, 10, 0, 0);
    AP.setManualClearance(agent, true, t0);
    AP.setDefconLevel(3, new Date(2026, 11, 14, 12, 0, 0));
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'defcon', sourceDefcon: 3 });
    expect(AP.patrolClearance().since).toEqual(t0);
  });

  it('/defcon und die Uhrzeit-Automatik laufen über die Freigabe-Regel', async () => {
    reset(cop, { fractionId: 2, fracRank: 11, duty: true });
    const { handleChat } = await import('../src/server/chat/chat');
    await handleChat({ p: cop.player, c: cop, message: '/defcon 2' });
    expect(world.defconLevel).toBe(2);
    expect(AP.isArmyPatrolActive()).toBe(true);
    const clock = await import('../src/server/world/clock');
    clock.checkDefcon(new Date(2026, 11, 14, 17, 0, 5));
    expect(world.defconLevel).toBe(4);
    expect(AP.isArmyPatrolActive()).toBe(false);
  });
});

describe('Manuelle Freigabe (SAPD/FIB ab Rang 8, im Dienst)', () => {
  it('nur SAPD/FIB ab Rang 8 im Dienst, nicht suspendiert; Army/Zivilisten nicht', () => {
    expect(AP.manualClearanceError(rookie, true)).toMatch(/mindestens Rang 8/);
    expect(AP.manualClearanceError(soldier, true)).toMatch(/Nur SAPD und FIB/);
    expect(AP.manualClearanceError(civ, true)).toMatch(/Nur SAPD und FIB/);
    expect(AP.manualClearanceError({ ...cop, duty: false } as Ch, true)).toMatch(/im Dienst/);
    expect(AP.manualClearanceError({ ...cop, suspend: new Date(Date.now() + 3600_000) } as Ch, true)).toMatch(/suspendiert/);
    expect(AP.manualClearanceError(cop, true)).toBeNull();
    expect(AP.manualClearanceError(agent, true)).toBeNull();
    expect(AP.manualClearanceError(cop, false)).toMatch(/nicht freigegeben/);
  });

  it('bei DEFCON 1–3 kein manueller Entzug (DEFCON hat Vorrang), Erteilen meldet „bereits“', () => {
    AP.setDefconLevel(2);
    expect(AP.manualClearanceError(cop, false)).toMatch(/DEFCON 2.*automatisch/);
    expect(AP.manualClearanceError(cop, true)).toMatch(/bereits freigegeben/);
  });

  type OvClearance = { clearance: { active: boolean; by: string; since: string; canManage: boolean; locked: boolean; minRank: number } };
  it('Streifen-App (STREIFENDEFCON 16.12.2026): Erteilen und Entziehen per Event, Übersicht zeigt Zustand und Knopf', async () => {
    await call('laptop_streifenapp_clearance', 1, true);
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'manual', actor: { name: 'Cop Test', fractionId: 2, rank: 8 } });
    const view = lastData<OvClearance>(1, 'laptop_streifenapp_setOverview')!;
    expect(view.clearance).toMatchObject({ active: true, canManage: true, locked: false, minRank: 8 });
    expect(view.clearance.by).toContain('Cop Test (SAPD, Rang 8');
    expect(texts(4).some((t) => t.includes('freigegeben – durch Cop Test'))).toBe(true);

    // Rang 7: abgelehnt, Zustand unverändert; Übersicht ohne Knopf
    await call('laptop_streifenapp_clearance', 2, false);
    expect(AP.isArmyPatrolActive()).toBe(true);
    expect(texts(2).some((t) => t.includes('mindestens Rang 8'))).toBe(true);
    expect(lastData<OvClearance>(2, 'laptop_streifenapp_setOverview')!.clearance.canManage).toBe(false);

    // FIB entzieht
    await call('laptop_streifenapp_clearance', 3, false);
    expect(AP.patrolClearance()).toMatchObject({ active: false, source: 'manual', actor: { fractionId: 3 } });
    expect(lastData<OvClearance>(3, 'laptop_streifenapp_setOverview')!.clearance.active).toBe(false);
    expect(texts(4).some((t) => t.includes('entzogen – durch Agent Test (FIB'))).toBe(true);

    // Army im Dienst: Übersicht ja, aber kein Knopf und keine Änderung
    await call('laptop_streifenapp_clearance', 4, true);
    expect(AP.isArmyPatrolActive()).toBe(false);
    expect(lastData<OvClearance>(4, 'laptop_streifenapp_setOverview')!.clearance.canManage).toBe(false);
    // außer Dienst (nicht im Streifendienst): Event ignoriert, keine Übersicht
    await call('laptop_streifenapp_clearance', 7, true);
    expect(AP.isArmyPatrolActive()).toBe(false);
    expect(to(7, 'laptop_streifenapp_setOverview')).toHaveLength(0);
  });

  it('alte Events der Fraktions-Apps entfallen; Übersicht zeigt „durch … seit …“ und Sperre bei DEFCON 1–3', async () => {
    for (const ev of ['laptop_lspd_patrolClearance', 'laptop_fib_patrolClearance']) expect(handlers.has(ev), ev).toBe(false);
    AP.setDefconLevel(3, new Date(2026, 11, 14, 9, 30, 0));
    await call('laptop_streifenapp_overview', 1);
    expect(lastData<OvClearance>(1, 'laptop_streifenapp_setOverview')!.clearance).toMatchObject({ active: true, by: 'DEFCON 3', since: '14.12.2026 09:30', canManage: true, locked: true });
    await call('laptop_army_homeActive', 4);
    expect(lastData(4, 'laptop_army_setHomeActiveData')).not.toHaveProperty('patrolClearance');
  });
});

describe('Staats-Routing (state-alerts.ts)', () => {
  it("'pd': Army im Dienst nur mit Freigabe", () => {
    const ids = () => SA.stateAlertRecipients('pd').map((c) => c.player.id).sort();
    expect(ids()).toEqual([1, 2, 3]);
    AP.setManualClearance(cop, true);
    expect(ids()).toEqual([1, 2, 3, 4]); // offSoldier (5) außer Dienst: nein
  });

  it('Handy-Notruf an das PD: Army mit Freigabe erhält den Alarm und den Notruf in der Army-App', async () => {
    SVC.sendHelpRequest(civ.player, civ, 1, true, 'Hilfe');
    expect(texts(4)).toHaveLength(0);
    await call('laptop_army_servicesActive', 4);
    expect(lastData<unknown[]>(4, 'laptop_army_setServiceActive')).toEqual([]);

    AP.setDefconLevel(2);
    emitted.length = 0;
    SVC.sendHelpRequest(civ.player, civ, 1, true, 'Nochmal Hilfe');
    expect(texts(4)).toContain('Es kam ein neuer Notruf!');
    expect(texts(1)).toContain('Es kam ein neuer Notruf!');
    await call('laptop_army_servicesActive', 4);
    const list = lastData<{ id: number; fractionTag: string; acceptedBy: string | null }[]>(4, 'laptop_army_setServiceActive')!;
    expect(list).toHaveLength(2);
    expect(list.every((e) => e.fractionTag === '(SAPD)')).toBe(true);

    // annehmen und beenden mit Tag
    await call('laptop_army_acceptRequest', 4, list[0]!.id, '(SAPD)');
    expect(SVC.serviceCalls('lspd').get(list[0]!.id)!.acceptedByCharacterID).toBe(soldier.characterId);
    expect(texts(1).some((t) => t.includes('angenommen'))).toBe(true); // SAPD sieht die Annahme
    await call('laptop_army_removeRequest', 4, list[0]!.id, '', '(SAPD)');
    expect(SVC.serviceCalls('lspd').has(list[0]!.id)).toBe(false);

    // ohne Freigabe: Annahme abgelehnt
    AP.setDefconLevel(4);
    emitted.length = 0;
    await call('laptop_army_acceptRequest', 4, list[1]!.id, '(SAPD)');
    expect(SVC.serviceCalls('lspd').get(list[1]!.id)!.acceptedByCharacterID).toBeNull();
    expect(texts(4).some((t) => t.includes('nicht freigegeben'))).toBe(true);
  });

  it('Handy-Notruf: nur Army mit Freigabe im Dienst gilt als erreichbar', () => {
    for (const c of [cop, rookie, agent]) c.duty = false;
    SVC.sendHelpRequest(civ.player, civ, 1, false, 'x');
    expect(texts(6)).toContain('Der Service ist aktuell nicht erreichbar!');
    AP.setDefconLevel(1);
    emitted.length = 0;
    SVC.sendHelpRequest(civ.player, civ, 1, false, 'y');
    expect(texts(6)).toContain('Deine Anfrage wurde versendet!');
    expect(texts(4)).toContain('Es kam ein neuer Notruf!');
  });

  it("'fib': FIB zuerst; zu wenig FIB → zusätzlich SAPD und Army (nur mit Freigabe)", () => {
    const ids = () => SA.stateAlertRecipients('fib').map((c) => c.player.id).sort();
    // 1 FIB im Dienst < 2 → Eskalation an SAPD (ohne Freigabe keine Army)
    expect(SA.fibOnDutyCount()).toBe(1);
    expect(ids()).toEqual([1, 2, 3]);
    AP.setDefconLevel(3);
    expect(ids()).toEqual([1, 2, 3, 4]);
    // 2 FIB im Dienst → nur FIB
    agent2.duty = true;
    expect(ids()).toEqual([3, 7]);
    // FIB im Admindienst zählt nicht mit
    agent2.aduty = true;
    expect(SA.fibOnDutyCount()).toBe(1);
    expect(ids()).toEqual([1, 2, 3, 4, 7]);
  });

  it('alertState sendet Meldung, Ton und Zusatzaktion je Empfänger', () => {
    AP.setDefconLevel(2);
    emitted.length = 0;
    const got = SA.alertState('pd', { header: 'Hinweis', text: 'Test', sound: true, each: (c) => c.player.triggerEvent('heat_hint', 1) });
    expect(got.map((c) => c.player.id).sort()).toEqual([1, 2, 3, 4]);
    expect(texts(4)).toContain('Test');
    expect(to(4, 'sound_play')).toHaveLength(1);
    expect(to(4, 'heat_hint')).toHaveLength(1);
    expect(texts(6)).toHaveLength(0);
  });

  it('/findhint: wer den FIB-Tipp erhält, darf ihn abrufen', async () => {
    const DD = await import('../src/server/fraction/drug-dealer');
    expect(DD.mayUseFindHint(agent)).toBe(true);
    expect(DD.mayUseFindHint(cop)).toBe(true); // nur 1 FIB im Dienst
    expect(DD.mayUseFindHint(soldier)).toBe(false); // keine Freigabe
    AP.setDefconLevel(2);
    expect(DD.mayUseFindHint(soldier)).toBe(true);
    agent2.duty = true; // 2 FIB → FIB allein
    expect(DD.mayUseFindHint(cop)).toBe(false);
    expect(DD.mayUseFindHint(soldier)).toBe(false);
    const { COMMAND_CATALOG } = await import('../src/server/chat/command-catalog');
    const allow = COMMAND_CATALOG['/findhint']!.allow!;
    expect(allow(cop.player, cop)).toBe(false);
    expect(allow(agent.player, agent)).toBe(true);
    agent2.duty = false;
    expect(allow(soldier.player, soldier)).toBe(true);
  });
});

describe('Persistenz (V093)', () => {
  it('jede Änderung schreibt Zustand und Verlauf in einer Transaktion', async () => {
    AP.setManualClearance(cop, true);
    await AP.flushArmyPatrolWrites();
    const state = executed.find((e) => e.sql.startsWith('INSERT INTO `army_patrol_clearance` '));
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `army_patrol_clearance_log`'));
    expect(state!.params.slice(0, 3)).toEqual([1, 'manual', null]);
    expect(state!.params[4]).toBe('Cop Test');
    expect(state!.params.at(-1)).toBe(4); // DEFCON-Stufe
    expect(logRow!.params).toEqual([1, 'manual', null, cop.characterId, 'Cop Test', 2, 8]);
    executed.length = 0;
    AP.setDefconLevel(5); // DEFCON ohne Freigabeänderung… hier: Entzug → Verlauf
    await AP.flushArmyPatrolWrites();
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `army_patrol_clearance_log`'))).toBe(true);
    executed.length = 0;
    AP.setDefconLevel(4); // schon entzogen → nur DEFCON-Stufe speichern, kein Verlauf
    await AP.flushArmyPatrolWrites();
    expect(executed.map((e) => e.sql.slice(0, 45))).toEqual(['INSERT INTO `army_patrol_clearance` (`id`, `a']);
  });

  it('Laden stellt Freigabe und DEFCON-Stufe wieder her und setzt die Regel durch', async () => {
    respond = (sql) =>
      sql.includes('army_patrol_clearance')
        ? [{ id: 1, active: 1, source: 'manual', source_defcon: null, actor_char_id: 300, actor_name: 'Agent Test', actor_fraction: 3, actor_rank: 9, changed_at: '2026-12-14 08:15:00', current_defcon: 5 }]
        : [];
    const msg = await AP.loadArmyPatrol(fakeDb);
    expect(world.defconLevel).toBe(5);
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'manual', actor: { name: 'Agent Test', fractionId: 3, rank: 9 } });
    expect(AP.clearanceView().since).toBe('14.12.2026 08:15');
    expect(msg).toContain('Agent Test (FIB, Rang 9');

    // DEFCON 2 gespeichert, Freigabe aber aus → Regel: wieder aktiv (und protokolliert)
    respond = () => [{ id: 1, active: 0, source: 'defcon', source_defcon: 4, current_defcon: 2, changed_at: '2026-12-14 08:15:00' }];
    executed.length = 0;
    await AP.loadArmyPatrol(fakeDb);
    await AP.flushArmyPatrolWrites();
    expect(AP.patrolClearance()).toMatchObject({ active: true, source: 'defcon', sourceDefcon: 2 });
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `army_patrol_clearance_log`'))).toBe(true);
  });

  it('Migration V093 ist rein additiv', async () => {
    const { ARMY_PATROL_MIGRATIONS } = await import('../src/server/migrations/v093-army-patrol');
    expect(ARMY_PATROL_MIGRATIONS[0]!.version).toBe(93);
    const sql: string[] = [];
    await ARMY_PATROL_MIGRATIONS[0]!.up({ db: { query: async () => [], execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }) } } as never);
    expect(sql).toHaveLength(3);
    expect(sql.every((s) => /^(CREATE TABLE IF NOT EXISTS|INSERT IGNORE)/.test(s.trim()))).toBe(true);
    expect(sql.join('\n')).not.toMatch(/DROP|DELETE|UPDATE `/);
    expect(sql.join('\n')).toMatch(/utf8mb4_general_ci/);
  });
});
