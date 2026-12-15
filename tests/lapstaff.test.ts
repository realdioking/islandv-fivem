import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * LAPSTAFF (14.12.2026, docs/specs/LAPSTAFF-dienstzeiten-protokoll.md): Dienstzeiten aus der Verwaltung (Rechte eigen/
 * fremd über dutyTime.viewOthersMinRank), Dienstprotokoll (fraction/service-log.ts, laptop/service-log.ts, V094),
 * angeschlossene Handler je Bereich, Aufräumen, statische UI-Prüfungen (kein Reiter „Dienstzeiten“ mehr, Kachel
 * „Army-Streifendienst“). Muster wie tests/army-patrol.test.ts: FiveM-Globals gestubbt, Fake-Datenbank.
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
let failInsert = false;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (failInsert && sql.includes('faction_service_log')) throw new Error('DB weg');
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let SL: typeof import('../src/server/fraction/service-log');
let LSL: typeof import('../src/server/laptop/service-log');
let settings: typeof import('../src/server/core/server-settings');
let world: typeof import('../src/server/core/world').world;
let AP: typeof import('../src/server/fraction/army-patrol');
let SVC: typeof import('../src/server/phone/service');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number, name: string) => {
  const e = to(src, name).at(-1);
  return e ? { win: String(e.args[0]), data: JSON.parse(String(e.args[1])) as Record<string, unknown> } : undefined;
};
/** geschriebene Protokollzeilen: [faction_id, character_id, action, detail, target] */
const logged = async () => {
  await SL.flushServiceLog();
  return executed.filter((e) => e.sql.startsWith('INSERT INTO `faction_service_log`')).map((e) => e.params);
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
  Object.assign(c, { fractionId: 0, fracRank: 0, duty: false, specialduty: false, aduty: false, gtf: false, fmedic: false, isLeitstelle: false, suspend: null, civilduty: false, civildutyActive: false, ...o });

let cop: Ch; // 1: SAPD Rang 3 im Dienst
let chief: Ch; // 2: SAPD Rang 10 im Dienst (Leitung)
let sergeant: Ch; // 3: SAPD Rang 9
let medic: Ch; // 4: SAMD Rang 11 (Leitung einer anderen Fraktion)
let agent: Ch; // 5: FIB Rang 8 im Dienst

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  settings = await import('../src/server/core/server-settings');
  world = (await import('../src/server/core/world')).world;
  SL = await import('../src/server/fraction/service-log');
  LSL = await import('../src/server/laptop/service-log');
  AP = await import('../src/server/fraction/army-patrol');
  SVC = await import('../src/server/phone/service');
  (await import('../src/server/laptop/lspd')).registerLaptopLspd();
  (await import('../src/server/laptop/fib')).registerLaptopFib();
  (await import('../src/server/laptop/duty-time')).registerLaptopDutyTime();
  LSL.registerLaptopServiceLog();
  cop = await mk(1, 'Cop');
  chief = await mk(2, 'Chief');
  sergeant = await mk(3, 'Sergeant');
  medic = await mk(4, 'Medic');
  agent = await mk(5, 'Agent');
});

beforeEach(async () => {
  world.defconLevel = 4;
  await AP.resetArmyPatrolForTests({ active: false, source: 'defcon', sourceDefcon: 4, actor: null });
  SVC.clearServiceCalls();
  SL.resetServiceLog();
  settings.resetSettingValues();
  reset(cop, { fractionId: 2, fracRank: 3, duty: true });
  reset(chief, { fractionId: 2, fracRank: 10, duty: true });
  reset(sergeant, { fractionId: 2, fracRank: 9, duty: true });
  reset(medic, { fractionId: 1, fracRank: 11, duty: true });
  reset(agent, { fractionId: 3, fracRank: 8, duty: true });
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
  failInsert = false;
});

describe('Dienstzeiten aus der Verwaltung – Rechte eigen/fremd', () => {
  it('eigene Dienstzeiten immer, fremde erst ab dutyTime.viewOthersMinRank (Standard 10)', async () => {
    await call('laptop_dutytime_detail', 1, cop.characterId);
    expect(lastData(1, 'laptop_dutytime_setData')).toMatchObject({ win: 'detail', data: { id: cop.characterId, name: 'Cop Test' } });
    // Detail enthält jetzt auch die Summen (LAPSTAFF)
    expect(lastData(1, 'laptop_dutytime_setData')!.data.totals).toMatchObject({ week: 0, lastWeek: 0, month: 0 });

    await call('laptop_dutytime_detail', 3, cop.characterId);
    expect(lastData(3, 'laptop_dutytime_setData')).toMatchObject({ win: 'error', data: { message: 'Nur die Leitung (ab Rang 10) sieht die Dienstzeiten anderer Mitglieder.' } });
    await call('laptop_dutytime_detail', 2, cop.characterId);
    expect(lastData(2, 'laptop_dutytime_setData')!.win).toBe('detail');
  });

  it('Einstellung senkt die Grenze; fremde Fraktion bleibt gesperrt', async () => {
    await settings.setSetting(fakeDb, 'dutyTime.viewOthersMinRank', 9, 1);
    await call('laptop_dutytime_detail', 3, cop.characterId);
    expect(lastData(3, 'laptop_dutytime_setData')!.win).toBe('detail');
    await call('laptop_dutytime_detail', 4, cop.characterId);
    expect(lastData(4, 'laptop_dutytime_setData')).toMatchObject({ win: 'error', data: { message: 'Diese Person gehört nicht zu deiner Fraktion.' } });
  });

  it('staffTools: Knöpfe nur in der eigenen Fraktion, „alle“ und Protokoll ab Rang 10', () => {
    expect(SL.staffTools(cop, 2)).toEqual({ dutyTime: true, dutyTimeAll: false, serviceLog: false });
    expect(SL.staffTools(chief, 2)).toEqual({ dutyTime: true, dutyTimeAll: true, serviceLog: true });
    // FIB sieht für Suspendierungen die SAPD-Liste – dort keine Dienstzeiten/Protokolle
    expect(SL.staffTools(agent, 2)).toEqual({ dutyTime: false, dutyTimeAll: false, serviceLog: false });
    // Gang ohne Dienstzeiterfassung: kein Dienstzeiten-Knopf, Protokoll für die Leitung
    expect(SL.staffTools({ fractionId: 12, fracRank: 12, suspend: null }, 12)).toEqual({ dutyTime: false, dutyTimeAll: false, serviceLog: true });
    // suspendierte Leitung: kein Protokoll
    expect(SL.staffTools({ fractionId: 2, fracRank: 12, suspend: new Date(Date.now() + 3_600_000) }, 2).serviceLog).toBe(false);
  });

  it('Verwaltungsliste liefert staffTools mit (LSPD)', async () => {
    await call('laptop_lspd_manageActive', 2);
    const d = to(2, 'laptop_lspd_setManageActive').at(-1)!;
    expect(JSON.parse(String(d.args[0])).staffTools).toEqual({ dutyTime: true, dutyTimeAll: true, serviceLog: true });
  });
});

describe('Dienstprotokoll – Anzeige (Rang, Fraktion, Filter, Seiten)', () => {
  const row = (id: number, action: string) => ({ id, action, detail: 'd', target: 't', created_at: '2026-12-14 18:12:00' });

  it('erst ab serviceLog.minRank (Standard 10); fremde Fraktion gesperrt', async () => {
    await call('laptop_servicelog_open', 3, cop.characterId, '', 0);
    expect(lastData(3, 'laptop_servicelog_setData')).toMatchObject({ win: 'error', data: { message: 'Nur die Leitung (ab Rang 10) sieht das Dienstprotokoll.' } });
    await call('laptop_servicelog_open', 4, cop.characterId, '', 0);
    expect(lastData(4, 'laptop_servicelog_setData')).toMatchObject({ win: 'error', data: { message: 'Diese Person gehört nicht zu deiner Fraktion.' } });
    await settings.setSetting(fakeDb, 'serviceLog.minRank', 9, 1);
    respond = (sql) => (sql.includes('FROM `faction_service_log`') ? [row(7, 'duty_on')] : []);
    await call('laptop_servicelog_open', 3, cop.characterId, '', 0);
    expect(lastData(3, 'laptop_servicelog_setData')).toMatchObject({ win: 'page', data: { id: cop.characterId, name: 'Cop Test', append: false, more: false } });
  });

  it('Abfrage: nur eigene Fraktion, 30 Tage, Filter als IN-Liste, Schlüsselblättern mit more', async () => {
    let seen: { sql: string; params: readonly SqlParam[] } | undefined;
    respond = (sql, params) => {
      if (!sql.includes('FROM `faction_service_log`')) return [];
      seen = { sql, params };
      return Array.from({ length: SL.PAGE_SIZE + 1 }, (_, i) => row(500 - i, 'call_accept'));
    };
    await call('laptop_servicelog_open', 2, cop.characterId, 'notruf', 0);
    const d = lastData(2, 'laptop_servicelog_setData')!;
    expect(d.win).toBe('page');
    expect((d.data.entries as unknown[]).length).toBe(SL.PAGE_SIZE);
    expect(d.data.more).toBe(true);
    expect((d.data.entries as { label: string; time: string }[])[0]).toMatchObject({ label: 'Notruf angenommen', time: '14.12.2026 18:12' });
    expect(seen!.params.slice(0, 3)).toEqual([0, 2, cop.characterId]); // ORGACT 14.12.2026: owner_type 0 (Fraktion) zuerst
    expect(seen!.params).toEqual(expect.arrayContaining(['call_accept', 'call_close']));
    expect(seen!.sql).toContain(`LIMIT ${SL.PAGE_SIZE + 1}`);

    await call('laptop_servicelog_open', 2, cop.characterId, 'notruf', 451);
    expect(seen!.sql).toContain('`id` < ?');
    expect(seen!.params.at(-1)).toBe(451);
    expect(lastData(2, 'laptop_servicelog_setData')!.data.append).toBe(true);

    // unbekannte Kategorie → alle (kein IN)
    await call('laptop_servicelog_open', 2, cop.characterId, 'quatsch', 0);
    expect(seen!.sql).not.toContain('`action` IN');
  });

  it('Zeitraum: created_at ab jetzt − serviceLog.retentionDays', async () => {
    let params: readonly SqlParam[] = [];
    respond = (sql, p) => (sql.includes('FROM `faction_service_log`') ? ((params = p), []) : []);
    const now = new Date(2026, 11, 14, 12, 0, 0).getTime();
    await SL.serviceLogPage(2, 9, { now }, fakeDb);
    expect(params[3]).toBe('2026-11-14 12:00:00'); // ORGACT 14.12.2026: owner_type vorangestellt
  });
});

describe('logService – fire-and-forget', () => {
  it('schreibt gekürzt, ohne Steuerzeichen; nichts ohne Fraktion', async () => {
    SL.logService(cop, 'akte_edit', 'a\nb'.padEnd(400, 'x'), 'Ziel');
    SL.logService({ characterId: 9, fractionId: 0 }, 'duty_on');
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.slice(0, 3)).toEqual([2, cop.characterId, 'akte_edit']);
    expect(String(rows[0]![3]).length).toBe(SL.DETAIL_MAX);
    expect(String(rows[0]![3]).startsWith('a b')).toBe(true);
  });

  it('Datenbankfehler blockiert nie die Aktion', async () => {
    failInsert = true;
    expect(() => SL.logService(cop, 'duty_on')).not.toThrow();
    await expect(SL.flushServiceLog()).resolves.toBeUndefined();
  });

  it('jeder Aktionsschlüssel ist im Code angeschlossen (statisch)', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('service-log.ts')) files.push(readFileSync(p, 'utf8'));
      }
    };
    walk('src/server');
    const code = files.join('\n');
    const SERVICE_MAP_KEYS = ['license_remove', 'license_ban', 'license_extend', 'license_lift', 'akte_case_create', 'akte_case_edit', 'akte_case_delete', 'akte_case_review_on', 'akte_case_review_off', // über Zuordnung in akte.ts (Lizenzen, AKTEFALL CASE_LOG_ACTIONS)
      // SPECIAL-Verwaltung 15.12.2026: Zuordnung in fraction/special-unit.ts logSpecialProtocol
      'special_member_add', 'special_member_remove', 'special_chief_set', 'special_chief_remove', 'special_commander_set', 'special_commander_remove', 'special_codename'];
    for (const key of Object.keys(SL.SERVICE_ACTIONS)) {
      if (SERVICE_MAP_KEYS.includes(key)) expect(code, key).toContain(`'${key}'`);
      else expect(code, key).toMatch(new RegExp(`(logService|logBusinessAction|logPatrol|logEinsatz)\\([^;]*'${key}'`)); // ORGACT 14.12.2026: auch Unternehmen; SPECIAL-Verwaltung 15.12.2026: logPatrol/logEinsatz (Dienst- + Special-Protokoll)
    }
  });
});

describe('angeschlossene Handler (je Bereich mindestens einer)', () => {
  it('Dienst an/aus (fraction/core.ts changeDuty)', async () => {
    const core = await import('../src/server/fraction/core');
    cop.duty = false;
    await core.changeDuty(cop.player, cop);
    await core.changeDuty(cop.player, cop);
    expect((await logged()).map((r) => r[2])).toEqual(['duty_on', 'duty_off']);
  });

  it('Army-Streifendienst erteilen (LSPD-Laptop)', async () => {
    reset(cop, { fractionId: 2, fracRank: 8, duty: true });
    await call('laptop_lspd_patrolClearance', 1, true);
    expect((await logged())[0]!.slice(0, 4)).toEqual([2, cop.characterId, 'army_patrol_grant', 'DEFCON 4']);
  });

  it('Notruf annehmen und abschließen (LSPD)', async () => {
    const L = await import('../src/server/laptop/lspd');
    SVC.serviceCalls('lspd').set(5, { id: 5, name: 'Anrufer', text: 'Hilfe', phone: '1', x: 0, y: 0, z: 0, time: new Date(), acceptedByCharacterID: null } as never);
    expect(L.acceptLspdCall(cop.player, cop, 5)).toBe(true);
    expect(L.closeLspdCall(cop.player, cop, 5, false)).toBe(true);
    expect((await logged()).map((r) => [r[2], r[4]])).toEqual([
      ['call_accept', 'Anrufer'],
      ['call_close', 'Anrufer'],
    ]);
  });

  it('Rundmeldung (laptop/rundmeldung.ts)', async () => {
    const R = await import('../src/server/laptop/rundmeldung');
    R.resetZonesForTests();
    reset(cop, { fractionId: 2, fracRank: 7, duty: true });
    R.sendNotification(cop.player, 'Achtung Verkehrskontrolle', 'lspd');
    expect((await logged())[0]!.slice(2, 4)).toEqual(['broadcast_send', 'Achtung Verkehrskontrolle']);
  });

  it('Leitstelle übernehmen/abgeben (fraction/leitstelle.ts)', async () => {
    const LS = await import('../src/server/fraction/leitstelle');
    LS.toggleLeitstelle(cop);
    LS.toggleLeitstelle(cop);
    expect((await logged()).map((r) => r[2])).toEqual(['dispatch_take', 'dispatch_release']);
  });

  it('Einsatz erstellen (laptop/einsatz.ts)', async () => {
    const E = await import('../src/server/laptop/einsatz');
    E.resetEinsatzState();
    await E.createEinsatz(cop.player, 'Bankraub', 4, false, false);
    expect((await logged())[0]!.slice(2, 5)).toEqual(['mission_create', 'Cap 4', 'Bankraub']);
  });

  it('Fraktionsverwaltung: Rang ändern (laptop/staff.ts changeMemberRank)', async () => {
    const S = await import('../src/server/laptop/staff');
    respond = (sql) => (sql.includes('FROM `characters` WHERE `account_id` = ?') ? [{ id: 900, fracRank: 3, firstname: 'Off', lastname: 'Line', fractionID: 2, level: 10 }] : []);
    await S.changeMemberRank(chief.player, chief, 2, 9000, 1);
    expect((await logged())[0]!.slice(1, 5)).toEqual([chief.characterId, 'member_rank_up', 'Rang 3 → 4', 'Off Line']);
  });

  it('Akte bearbeiten ohne Notiztext (laptop/akte.ts saveDetails)', async () => {
    const A = await import('../src/server/laptop/akte');
    respond = (sql) => (sql.includes('SELECT `id`, `firstname`, `lastname` FROM `characters`') ? [{ id: 77, firstname: 'Max', lastname: 'Muster' }] : []);
    await A.saveDetails(cop.player, 77, 'Haus 1', 'Gang', 'geheime Notiz', 'lspd');
    const rows = await logged();
    expect(rows[0]!.slice(2, 5)).toEqual(['akte_edit', 'Akte #77', 'Max Muster']);
    expect(rows.flat().join(' ')).not.toContain('geheime Notiz');
  });

  it('Ortung (FIB) nur bei Erfolg', async () => {
    const F = await import('../src/server/laptop/fib');
    F.resetFibState();
    F.locatePlayer(agent.player, agent, 'Niemand Da');
    expect(await logged()).toHaveLength(0);
  });
});

describe('Aufräumen', () => {
  it('ohne Sicherung < 24 h wird nichts gelöscht', async () => {
    const r = await SL.runServiceLogRetention({ now: Date.now(), backupAt: async () => null, q: fakeDb });
    expect(r).toEqual({ skipped: 'keine Sicherung gefunden', deleted: 0 });
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
  });

  it('löscht älter als serviceLog.retentionDays (Standard 30) in Stapeln', async () => {
    const now = new Date(2026, 11, 14, 5, 0, 0).getTime();
    let n = 0;
    const q: Queryable = {
      query: fakeDb.query,
      async execute(sql, params = []) {
        executed.push({ sql, params });
        n++;
        return { affectedRows: n === 1 ? 5000 : 12, insertId: 0 };
      },
    };
    const r = await SL.runServiceLogRetention({ now, backupAt: async () => new Date(now - 3_600_000), q });
    expect(r).toEqual({ deleted: 5012 });
    const del = executed.filter((e) => e.sql.startsWith('DELETE FROM `faction_service_log`'));
    expect(del).toHaveLength(2);
    expect(del[0]!.params).toEqual(['2026-11-14 00:00:00']);
  });
});

describe('Migration V094', () => {
  it('legt faction_service_log mit Index (faction_id, character_id, created_at) an – additiv', async () => {
    const { SERVICE_LOG_MIGRATIONS } = await import('../src/server/migrations/v094-service-log');
    expect(SERVICE_LOG_MIGRATIONS.map((m) => m.version)).toEqual([94]);
    const sqls: string[] = [];
    await SERVICE_LOG_MIGRATIONS[0]!.up({ db: { execute: async (s: string) => (sqls.push(s), { affectedRows: 0, insertId: 0 }), query: async () => [] } } as never);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain('CREATE TABLE IF NOT EXISTS `faction_service_log`');
    expect(sqls[0]).toContain('KEY `idx_service_log_member` (`faction_id`, `character_id`, `created_at`)');
    expect(sqls[0]).not.toMatch(/DROP|DELETE|ALTER/);
  });
});

describe('UI (statisch)', () => {
  const app = (name: string) => readFileSync(`ui/src/components/window/laptopApps/${name}.vue`, 'utf8');
  const LAPTOPS: Record<string, string> = { LSPD: 'lspdMemberSettings', FIB: 'fibManage', ARMY: 'armyManage', LSMC: 'lsmcManage', GOVERMENT: 'GOVERMENTManage', DRIVING: 'drivingManage' };

  it('kein Reiter „Dienstzeiten“ mehr in den Navigationsleisten, dafür Knöpfe je Mitglied in der Verwaltung', () => {
    for (const [name, settingsVar] of Object.entries(LAPTOPS)) {
      const src = app(name);
      expect(src, name).not.toContain("makeActive('dutyTimeActive')");
      expect(src, name).not.toMatch(/<DUTYTIME[\s>]/);
      expect(src, name).toContain('<StaffRecords ref="staffRecords" />');
      expect(src, name).toContain(`<MemberStaffButtons :settings="${settingsVar}" :member="member" @open="$refs.staffRecords.open($event)" />`);
    }
    const records = app('StaffRecords');
    expect(records).toContain('ref="dutyTimeComponent"');
    expect(records).toContain('ref="serviceLogComponent"');
    expect(app('MemberStaffButtons')).toContain('emits: ["open"]');
  });

  it('Client-Routing zeigt auf staffRecords', () => {
    const src = readFileSync('src/client/modules/laptop.ts', 'utf8');
    expect(src).toContain("['staffRecords', 'dutyTimeComponent']");
    expect(src).toContain("['staffRecords', 'serviceLogComponent']");
    expect(src).toContain("forward('laptop_servicelog_open')");
  });

  it('Kachel „Army-Streifendienst“: feste Kachel, Status deutlich, Zusatzinfo kurz, voller Text als Tooltip', () => {
    for (const [name, pfx] of [['LSPD', 'lspd'], ['FIB', 'fib'], ['ARMY', 'army']] as const) {
      const src = app(name);
      expect(src, name).toContain(`class="${pfx}_comp_db_tile lspd_patrol_tile"`);
      expect(src, name).toContain(':title="patrolTitle(');
      expect(src, name).toContain('{{ patrolStatus(');
      expect(src, name).toContain('{{ patrolShort(');
      expect(src, name).not.toContain("'freigegeben' : 'nicht freigegeben'");
    }
    const css = readFileSync('ui/src/style/laptop_lspd.css', 'utf8');
    expect(css).toMatch(/\.lspd_patrol_tile \{[^}]*overflow: hidden/);
    const gen = readFileSync('ui/src/style/theme/gen/laptop_lspd.css', 'utf8');
    expect(gen).toContain('body.theme-new .lspd_patrol_on');
  });

  it('patrol-clearance-format.js: Status, Kurzform, Tooltip', async () => {
    // @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
    const F = await import('../ui/src/components/window/laptopApps/patrol-clearance-format.js');
    const defcon = { active: true, by: 'DEFCON 3', since: '14.12.2026 18:12', source: 'defcon', canManage: true, locked: true };
    expect(F.patrolStatus(defcon)).toBe('Freigegeben');
    expect(F.patrolShort(defcon)).toBe('DEFCON 3 · 14.12. 18:12');
    expect(F.patrolTitle(defcon)).toBe('Freigegeben durch DEFCON 3 seit 14.12.2026 18:12 – Entzug erst ab DEFCON 4');
    const manual = { active: false, by: 'Max Muster (SAPD, Rang 9 Captain)', since: '14.12.2026 19:00', source: 'manual', canManage: false, locked: false };
    expect(F.patrolStatus(manual)).toBe('Nicht freigegeben');
    expect(F.patrolShort(manual)).toBe('Max Muster · 14.12. 19:00');
    expect(F.patrolTitle(manual)).toBe('Entzogen durch Max Muster (SAPD, Rang 9 Captain) seit 14.12.2026 19:00');
  });
});
