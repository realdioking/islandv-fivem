import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ORGACT (14.12.2026, docs/specs/ORGACT-aktivitaet-protokoll.md): „Aktivität“ (Online-Zeit als Mitglied) und „Protokoll“
 * für Gangs (Darknet-App) und Unternehmen (Unternehmens-App). Abschnitte (fraction/org-activity.ts), Auswertung über
 * Zeitraum-Überlappung, Rechte (eigen/Leitung, Einstellungen), Protokoll mit owner_type (V098), angeschlossene Aktionen,
 * Aufräumen, Migration und statische UI-/Routing-Prüfungen. Muster wie tests/lapstaff.test.ts (FiveM-Globals gestubbt,
 * Fake-Datenbank).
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
let nextInsertId = 1;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: nextInsertId++ };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let SL: typeof import('../src/server/fraction/service-log');
let OA: typeof import('../src/server/fraction/org-activity');
let LOA: typeof import('../src/server/laptop/org-activity');
let DN: typeof import('../src/server/laptop/darknet');
let CO: typeof import('../src/server/laptop/company');
let settings: typeof import('../src/server/core/server-settings');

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
/** geschriebene Protokollzeilen: [owner_id, character_id, action, detail, target, owner_type] */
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

let boss: Ch; // 1: Gang 12 Rang 11 (Leitung)
let thug: Ch; // 2: Gang 12 Rang 3
let owner: Ch; // 3: Firma 5 Besitzer
let manager: Ch; // 4: Firma 5 Manager
let worker: Ch; // 5: Firma 5 Mitarbeiter
let cop: Ch; // 6: SAPD Rang 12 (keine Gang)

/** business_member je Charakter (Firma 5) */
const FLAGS: Record<number, { owner: number; coOwner: number; bankPermission: number }> = {
  300: { owner: 1, coOwner: 0, bankPermission: 0 },
  400: { owner: 0, coOwner: 1, bankPermission: 0 },
  500: { owner: 0, coOwner: 0, bankPermission: 0 },
};
const businessRespond = (sql: string, params: readonly SqlParam[]): Row[] | undefined => {
  if (sql.includes('FROM `business` WHERE `id` = ?')) return Number(params[0]) === 5 ? [{ id: 5, name: 'Testfirma', money: 1000, ownHouse: 0 }] : [];
  if (sql.includes('FROM `business_member` bm')) {
    if (sql.includes('bm.`memberCharacterID` = ?')) return Number(params[0]) === 5 && FLAGS[Number(params[1])] ? [{ firstname: 'Worker', lastname: 'Test' }] : [];
    return Number(params[0]) === 5 ? Object.entries(FLAGS).map(([id, f]) => ({ memberCharacterID: Number(id), ...f, firstname: `M${id}`, lastname: 'Test' })) : [];
  }
  if (sql.includes('FROM `business_member` WHERE `businessID` = ? AND')) {
    const f = FLAGS[Number(params[1])];
    return Number(params[0]) === 5 && f ? [f] : [];
  }
  if (sql.includes('FROM `business_member` WHERE `businessID` = ?')) return Number(params[0]) === 5 ? Object.entries(FLAGS).map(([id, f]) => ({ memberCharacterID: Number(id), ...f })) : [];
  return undefined;
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  settings = await import('../src/server/core/server-settings');
  SL = await import('../src/server/fraction/service-log');
  OA = await import('../src/server/fraction/org-activity');
  LOA = await import('../src/server/laptop/org-activity');
  DN = await import('../src/server/laptop/darknet');
  CO = await import('../src/server/laptop/company');
  DN.registerLaptopDarknet();
  CO.registerLaptopCompany();
  LOA.registerLaptopOrgActivity();
  (await import('../src/server/laptop/service-log')).registerLaptopServiceLog();
  boss = await mk(1, 'Boss');
  thug = await mk(2, 'Thug');
  owner = await mk(3, 'Owner');
  manager = await mk(4, 'Manager');
  worker = await mk(5, 'Worker');
  cop = await mk(6, 'Cop');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  respond = (sql, params) => businessRespond(sql, params) ?? [];
  settings.resetSettingValues();
  SL.resetServiceLog();
  OA.resetOrgActivity();
  for (const c of [boss, thug, owner, manager, worker, cop]) Object.assign(c, { fractionId: 0, fracRank: 0, inBusiness: false, businessId: 0, aduty: false, suspend: null, loaded: true, online: true });
  Object.assign(boss, { fractionId: 12, fracRank: 11 });
  Object.assign(thug, { fractionId: 12, fracRank: 3 });
  for (const c of [owner, manager, worker]) Object.assign(c, { inBusiness: true, businessId: 5 });
  Object.assign(cop, { fractionId: 2, fracRank: 12 });
});

/* ---------- Erfassung ---------- */

describe('Aktivität – Abschnitte ohne Tick je Spieler', () => {
  it('Laden startet je Organisation einen Abschnitt (Gang und Firma getrennt), Staatsfraktion nicht', async () => {
    thug.inBusiness = true;
    thug.businessId = 5;
    await OA.onActivityCharacterLoaded(thug, Date.now());
    await OA.onActivityCharacterLoaded(cop, Date.now());
    const inserts = executed.filter((e) => e.sql.startsWith('INSERT INTO `org_activity_session`'));
    expect(inserts.map((e) => e.params.slice(0, 3))).toEqual([
      ['fraction', 12, thug.characterId],
      ['business', 5, thug.characterId],
    ]);
    expect(OA.openActivitySession('fraction', cop.characterId)).toBeUndefined();
  });

  it('Austritt (über beliebigen Weg) schließt beim Abgleich mit left_org; Verlassen mit leave', async () => {
    await OA.onActivityCharacterLoaded(thug);
    await OA.onActivityCharacterLoaded(worker);
    executed.length = 0;
    thug.fractionId = 0; // z. B. Kick per /sf – Flags direkt gesetzt
    await OA.activitySync();
    const closeThug = executed.find((e) => e.sql.startsWith('UPDATE `org_activity_session` SET `ended_at`'))!;
    expect(closeThug.params[2]).toBe('left_org');
    expect(OA.openActivitySession('fraction', thug.characterId)).toBeUndefined();
    // unveränderte Mitgliedschaft → keine Datenbank
    executed.length = 0;
    await OA.activitySync();
    expect(executed).toHaveLength(0);
    await OA.endActivityOnLeave(worker);
    expect(executed.at(-1)!.params[2]).toBe('leave');
  });

  it('Charakterwechsel: Laden eines anderen Charakters desselben Accounts beendet die alten Abschnitte (switch)', async () => {
    await OA.onActivityCharacterLoaded(thug);
    executed.length = 0;
    const p = thug.player;
    const alt = new chars.Character(p, thug.accountId, 2999);
    Object.assign(alt, { firstname: 'Alt', lastname: 'Test', loaded: true, online: true, fractionId: 0 });
    chars.characters.set(thug.accountId, alt);
    await OA.onActivityCharacterLoaded(alt);
    expect(executed.find((e) => e.sql.startsWith('UPDATE `org_activity_session` SET `ended_at`'))!.params[2]).toBe('switch');
    chars.characters.set(thug.accountId, thug);
  });

  it('Herzschlag: eine Abfrage für alle offenen Abschnitte; Start schließt offene Zeilen mit last_seen', async () => {
    await OA.onActivityCharacterLoaded(thug);
    await OA.onActivityCharacterLoaded(boss);
    executed.length = 0;
    await OA.activityHeartbeat();
    expect(executed).toHaveLength(1);
    expect(executed[0]!.sql).toBe('UPDATE `org_activity_session` SET `last_seen` = ? WHERE `ended_at` IS NULL');
    await OA.closeStaleActivitySessions(fakeDb);
    expect(executed.at(-1)!.sql).toContain("`ended_at` = `last_seen`, `end_reason` = 'restart'");
    expect(OA.openActivitySessions()).toHaveLength(0);
  });
});

describe('Aktivität – Auswertung über Zeitraum-Überlappung', () => {
  it('Abschnitt über Mitternacht wird auf heute/gestern verteilt', () => {
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime(); // Mittwoch
    const t = OA.emptyActivityTotals();
    OA.addSpan(t, new Date(2026, 11, 15, 23, 0).getTime(), new Date(2026, 11, 16, 1, 0).getTime(), now);
    expect(t.today).toBe(3600);
    expect(t.week).toBe(7200);
    expect(t.month).toBe(7200);
    expect(t.lastWeek).toBe(0);
    // Montag 00:00 als Wochengrenze
    const t2 = OA.emptyActivityTotals();
    OA.addSpan(t2, new Date(2026, 11, 13, 23, 0).getTime(), new Date(2026, 11, 14, 0, 30).getTime(), now);
    expect(t2.lastWeek).toBe(3600);
    expect(t2.week).toBe(1800);
  });

  it('activityTotals: nur die Organisation, beendete und laufende Abschnitte', async () => {
    let seen: readonly SqlParam[] = [];
    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    respond = (sql, p) => {
      if (!sql.includes('FROM `org_activity_session`')) return [];
      seen = p;
      return [
        { id: 1, character_id: 200, started_at: '2026-12-16 08:00:00', ended_at: '2026-12-16 09:30:00', last_seen: '2026-12-16 09:30:00' },
        { id: 2, character_id: 200, started_at: '2026-12-16 11:00:00', ended_at: null, last_seen: '2026-12-16 11:05:00' },
      ];
    };
    const m = await OA.activityTotals('fraction', 12, null, now, fakeDb);
    expect(seen.slice(0, 2)).toEqual(['fraction', 12]);
    // offen ohne Speicher (Absturz-Zeile) zählt bis last_seen
    expect(m.get(200)!.today).toBe(90 * 60 + 5 * 60);
  });
});

/* ---------- Rechte ---------- */

describe('Aktivität – Rechte eigen/Leitung', () => {
  it('Gang: Mitglied sieht nur sich, Leitung (Rang ≥ 10) alle; fremde Detailabfrage gesperrt', async () => {
    respond = (sql) => (sql.includes('FROM `characters` WHERE `fractionID` = ?') ? [{ id: 777, firstname: 'Off', lastname: 'Line', fracRank: 1 }] : []);
    await call('laptop_activity_open', 2, 'gang');
    const own = lastData(2, 'laptop_activity_setData')!;
    expect(own.win).toBe('overview');
    expect(own.data).toMatchObject({ label: OA.ACTIVITY_LABEL, isLeader: false, members: [] });
    await call('laptop_activity_detail', 2, 'gang', boss.characterId);
    expect(lastData(2, 'laptop_activity_setData')).toMatchObject({ win: 'error', data: { message: `Nur die Leitung (ab Rang 10) sieht die ${OA.ACTIVITY_LABEL} anderer Mitglieder.` } });
    await call('laptop_activity_open', 1, 'gang');
    const lead = lastData(1, 'laptop_activity_setData')!;
    expect(lead.data.isLeader).toBe(true);
    expect((lead.data.members as { id: number }[]).map((m) => m.id).sort()).toEqual([100, 200, 777]);
    await call('laptop_activity_detail', 1, 'gang', cop.characterId);
    expect(lastData(1, 'laptop_activity_setData')).toMatchObject({ win: 'error', data: { message: 'Diese Person gehört nicht zu deiner Gang.' } });
    await call('laptop_activity_open', 6, 'gang');
    expect(lastData(6, 'laptop_activity_setData')).toMatchObject({ win: 'error', data: { message: 'Du gehörst keiner Gang an.' } });
  });

  it('Gang-Leitungsrang ist Einstellung (orgActivity.gangLeadMinRank)', async () => {
    await settings.setSetting(fakeDb, 'orgActivity.gangLeadMinRank', 3, 1);
    await call('laptop_activity_detail', 2, 'gang', boss.characterId);
    expect(lastData(2, 'laptop_activity_setData')!.win).toBe('detail');
  });

  it('Unternehmen: Besitzer sieht alle, Manager per Einstellung (Standard an), Mitarbeiter nur sich', async () => {
    expect(OA.ORG_ACTIVITY_SETTINGS.businessManagersLead.get()).toBe(true); // 15.12.2026 Betreiber: Manager sehen mit
    await settings.setSetting(fakeDb, 'orgActivity.businessManagersLead', false, 1);
    await call('laptop_activity_open', 3, 'business');
    const o = lastData(3, 'laptop_activity_setData')!;
    expect(o.data).toMatchObject({ isLeader: true, orgLabel: 'Testfirma' });
    expect((o.data.members as { rankName: string }[]).map((m) => m.rankName).sort()).toEqual(['Besitzer', 'Manager', 'Mitarbeiter']);
    await call('laptop_activity_detail', 4, 'business', 500);
    expect(lastData(4, 'laptop_activity_setData')).toMatchObject({ win: 'error', data: { message: `Nur der Besitzer sieht die ${OA.ACTIVITY_LABEL} anderer Mitglieder.` } });
    await settings.setSetting(fakeDb, 'orgActivity.businessManagersLead', true, 1);
    await call('laptop_activity_detail', 4, 'business', 500);
    expect(lastData(4, 'laptop_activity_setData')!.win).toBe('detail');
    await call('laptop_activity_detail', 5, 'business', 500);
    expect(lastData(5, 'laptop_activity_setData')!.win).toBe('detail');
    await call('laptop_activity_open', 6, 'business');
    expect(lastData(6, 'laptop_activity_setData')).toMatchObject({ win: 'error', data: { message: 'Du gehörst keinem Unternehmen an.' } });
  });

  it('unbekannter Bereich wird ignoriert; Ratenlimit-Kosten wie Dienstzeiten', async () => {
    await call('laptop_activity_open', 1, 'quatsch');
    expect(to(1, 'laptop_activity_setData')).toHaveLength(0);
    const src = readFileSync('src/server/laptop/org-activity.ts', 'utf8');
    expect(src.match(/\{ cost: 2 \}/g)).toHaveLength(2);
  });

  it('Verwaltungslisten liefern Knöpfe (staffTools) mit Beschriftung „Aktivität“ und eigene Charakter-ID', async () => {
    await call('laptop_darknet_manageActive', 2);
    const d = JSON.parse(String(to(2, 'laptop_darknet_setManageActive').at(-1)!.args[0])) as Record<string, unknown>;
    expect(d.currentCharacterId).toBe(thug.characterId);
    expect(d.staffTools).toEqual({ dutyTime: true, dutyTimeAll: false, serviceLog: false, dutyLabel: OA.ACTIVITY_LABEL, logLabel: OA.ORG_LOG_LABEL, scope: 'gang' });
    await call('laptop_company_manageActive', 3);
    const c = JSON.parse(String(to(3, 'laptop_company_setManageActive').at(-1)!.args[0])) as { staffTools: Record<string, unknown>; members: { characterId: number }[] };
    expect(c.staffTools).toMatchObject({ dutyTime: true, dutyTimeAll: true, serviceLog: true, scope: 'business' });
    expect(c.members.map((m) => m.characterId).sort()).toEqual([300, 400, 500]);
  });
});

/* ---------- Protokoll ---------- */

describe('Protokoll – Gangs und Unternehmen', () => {
  const row = (id: number, action: string) => ({ id, action, detail: 'd', target: 't', created_at: '2026-12-14 18:12:00' });

  it('Unternehmen: nur Besitzer, Abfrage mit owner_type 1 und business.id, Filter nur Unternehmensgruppen', async () => {
    let seen: { sql: string; params: readonly SqlParam[] } | undefined;
    respond = (sql, params) => {
      if (sql.includes('FROM `faction_service_log`')) {
        seen = { sql, params };
        return [row(9, 'bank_withdraw')];
      }
      return businessRespond(sql, params) ?? [];
    };
    await settings.setSetting(fakeDb, 'orgActivity.businessManagersLead', false, 1);
    await call('laptop_servicelog_open', 5, 300, '', 0, 'business');
    expect(lastData(5, 'laptop_servicelog_setData')).toMatchObject({ win: 'error', data: { message: 'Nur der Besitzer sieht das Protokoll.' } });
    await call('laptop_servicelog_open', 3, 500, 'firma', 0, 'business');
    const d = lastData(3, 'laptop_servicelog_setData')!;
    expect(d.win).toBe('page');
    expect(d.data).toMatchObject({ scope: 'business', title: OA.ORG_LOG_LABEL, category: 'firma' });
    expect((d.data.categories as { key: string }[]).map((x) => x.key)).toEqual(['verwaltung', 'kasse', 'firma', 'geldwaesche']);
    expect(seen!.params.slice(0, 3)).toEqual([1, 5, 500]);
    // Gruppe einer Gang wird im Unternehmen verworfen (alle)
    await call('laptop_servicelog_open', 3, 500, 'gangwar', 0, 'business');
    expect(seen!.sql).not.toContain('`action` IN');
    // Nicht-Mitglied
    await call('laptop_servicelog_open', 3, 600, '', 0, 'business');
    expect(lastData(3, 'laptop_servicelog_setData')).toMatchObject({ win: 'error', data: { message: 'Diese Person gehört nicht zu deinem Unternehmen.' } });
  });

  it('Gang: Leitung nach orgActivity.gangLeadMinRank, Gang-Filtergruppen, owner_type 0', async () => {
    let seen: readonly SqlParam[] = [];
    respond = (sql, params) => (sql.includes('FROM `faction_service_log`') ? ((seen = params), [row(3, 'gangwar_start')]) : []);
    await call('laptop_servicelog_open', 2, boss.characterId, '', 0, 'gang');
    expect(lastData(2, 'laptop_servicelog_setData')).toMatchObject({ win: 'error', data: { message: 'Nur die Leitung (ab Rang 10) sieht das Protokoll.' } });
    await call('laptop_servicelog_open', 1, thug.characterId, '', 0, 'gang');
    const d = lastData(1, 'laptop_servicelog_setData')!;
    expect(d.data).toMatchObject({ scope: 'gang', title: 'Protokoll' });
    expect((d.data.categories as { key: string }[]).map((x) => x.key)).toEqual(['verwaltung', 'kasse', 'lager', 'gangwar', 'gebiet']);
    expect((d.data.entries as { label: string }[])[0]!.label).toBe('Kampf gestartet');
    expect(seen.slice(0, 3)).toEqual([0, 12, thug.characterId]);
  });

  it('Staatsfraktionen unverändert (serviceLog.minRank), ohne Gang-/Firmengruppen', async () => {
    respond = () => [];
    await call('laptop_servicelog_open', 6, cop.characterId, '', 0);
    const d = lastData(6, 'laptop_servicelog_setData')!;
    expect(d.data).toMatchObject({ scope: 'state', title: 'Dienstprotokoll' });
    const keys = (d.data.categories as { key: string }[]).map((x) => x.key);
    expect(keys).toContain('kasse');
    expect(keys).not.toContain('gangwar');
    expect(keys).not.toContain('firma');
  });

  it('logBusinessAction schreibt owner_type 1 mit business.id; logService owner_type 0', async () => {
    SL.logBusinessAction(worker, 'bank_deposit', '100$');
    SL.logBusinessAction({ characterId: 9, businessId: 0 }, 'bank_deposit');
    SL.logService(thug, 'storage_take', '2x Eisen');
    const rows = await logged();
    expect(rows).toEqual([
      [5, worker.characterId, 'bank_deposit', '100$', '', 1],
      [12, thug.characterId, 'storage_take', '2x Eisen', '', 0],
    ]);
  });
});

describe('angeschlossene Aktionen', () => {
  it('Darknet: Kick (online) und Feldmedic ins Gang-Protokoll', async () => {
    await call('laptop_darknet_kick', 1, thug.accountId);
    await call('laptop_darknet_fmedic', 1, thug.accountId); // thug inzwischen ohne Fraktion → offline-Pfad, keine Zeile
    const rows = await logged();
    expect(rows[0]!.slice(0, 5)).toEqual([12, boss.characterId, 'member_kick', 'Rang 3', 'Thug Test']);
  });

  it('Unternehmen: Rangänderung mit Richtung und Kündigung ins Unternehmensprotokoll', async () => {
    await call('laptop_company_uprank', 3, worker.accountId);
    await call('laptop_company_kick', 3, worker.accountId);
    const rows = await logged();
    expect(rows[0]!.slice(0, 6)).toEqual([5, owner.characterId, 'member_rank_up', 'Mitarbeiter → Finanzmanager', 'Worker Test', 1]);
    expect(rows[1]!.slice(0, 3)).toEqual([5, owner.characterId, 'member_kick']);
  });

  it('jede neue Aktion ist im Code angeschlossen (statisch)', () => {
    const where: Record<string, string> = {
      bank_deposit: 'src/server/fraction/core.ts',
      bank_withdraw: 'src/server/business/index.ts',
      storage_take: 'src/server/fraction/storage-slot.ts',
      gangwar_start: 'src/server/fraction/gangwar.ts',
      territory_dealer: 'src/server/fraction/gangwar.ts',
      protection_collect: 'src/server/fraction/territories.ts',
      business_price: 'src/server/vehicles/rental.ts',
      business_setting: 'src/server/vehicles/rental.ts',
      business_purchase: 'src/server/vehicles/dealer.ts',
      laundering: 'src/server/economy/laundering.ts',
      member_fmedic: 'src/server/laptop/darknet.ts',
    };
    for (const [key, file] of Object.entries(where)) expect(readFileSync(file, 'utf8'), key).toMatch(new RegExp(`(logService|logBusinessAction)\\([^;]*'${key}'`));
  });
});

describe('Aufräumen und Migration', () => {
  it('Aktivität: ohne Sicherung < 24 h nichts löschen, sonst nach orgActivity.retentionDays', async () => {
    const now = new Date(2026, 11, 14, 12).getTime();
    expect(await OA.runActivityRetention({ now, backupAt: async () => null, q: fakeDb })).toEqual({ skipped: 'keine Sicherung gefunden', deleted: 0 });
    executed.length = 0;
    await OA.runActivityRetention({ now, backupAt: async () => new Date(now - 3_600_000), q: fakeDb });
    expect(executed[0]!.sql).toContain('DELETE FROM `org_activity_session` WHERE `started_at` < ? AND `ended_at` IS NOT NULL');
    expect(executed[0]!.params[0]).toBe('2026-09-15 00:00:00');
  });

  it('Protokoll-Aufräumen deckt Unternehmenszeilen mit ab (gleiche Tabelle, ohne owner_type-Bedingung)', () => {
    const src = readFileSync('src/server/fraction/service-log.ts', 'utf8');
    expect(src).toContain('DELETE FROM \\`faction_service_log\\` WHERE \\`created_at\\` < ?');
  });

  it('V098: owner_type additiv, Index, Tabelle org_activity_session', async () => {
    const { ORGACT_MIGRATIONS } = await import('../src/server/migrations/v098-org-activity');
    const sqls: string[] = [];
    const added: string[] = [];
    await ORGACT_MIGRATIONS[0]!.up({
      db: { query: async () => [], execute: async (s: string) => (sqls.push(s), { affectedRows: 0, insertId: 0 }) },
      allowStructural: true,
      log: () => undefined,
      tableExists: async () => true,
      columnExists: async () => false,
      rowCount: async () => 0,
      addColumnIfMissing: async (t: string, c: string, d: string) => (added.push(`${t}.${c} ${d}`), true),
    } as unknown as import('../src/server/core/migrations').MigrationContext);
    expect(ORGACT_MIGRATIONS[0]!.version).toBe(98);
    expect(added[0]).toMatch(/^faction_service_log\.owner_type TINYINT UNSIGNED NOT NULL DEFAULT 0/);
    expect(sqls.join('\n')).toContain('`idx_service_log_owner` ON `faction_service_log` (`owner_type`, `faction_id`, `character_id`, `created_at`)');
    expect(sqls.join('\n')).toContain('CREATE TABLE IF NOT EXISTS `org_activity_session`');
    expect(sqls.join('\n')).not.toMatch(/DROP|DELETE|TRUNCATE/);
  });
});

describe('UI und Routing (statisch)', () => {
  const app = (name: string) => readFileSync(`ui/src/components/window/laptopApps/${name}.vue`, 'utf8');

  it('DARKNET/COMPANY: Knöpfe je Mitglied und Fenster im Aktivitätsmodus; Komponenten registriert', () => {
    const dn = app('DARKNET');
    expect(dn).toContain('<MemberStaffButtons :settings="darknetManage" :member="member" @open="$refs.staffRecords.open($event)" />');
    expect(dn).toContain('<StaffRecords ref="staffRecords" mode="activity" scope="gang" />');
    expect(dn).toMatch(/name: 'DARKNET',\s*\n(\s*\/\/.*\n)*\s*components: \{ MemberRights, RankRights, IslapicAccessButton, MemberStaffButtons, StaffRecords \}/); // FRAKRECHTE 16.12.2026: RankRights (Reiter „Rangrechte“)
    const co = app('COMPANY');
    expect(co).toContain('<MemberStaffButtons :settings="companyManage" :member="staffMember(member)" @open="$refs.staffRecords.open($event)" />');
    expect(co).toContain('<StaffRecords ref="staffRecords" mode="activity" scope="business" />');
    expect(co).toContain('components: { IslapicAccessButton, MemberStaffButtons, StaffRecords }');
  });

  it('Beschriftung nur vom Server; Dienstzeiten-Texte der Staats-Laptops bleiben Standard', () => {
    expect(app('MemberStaffButtons')).toContain('this.tools.dutyLabel || "Dienstzeiten"');
    expect(app('DUTYTIME')).toContain('mp.trigger("laptop_activity_open", this.scope)');
    expect(app('DUTYTIME')).toContain('mp.trigger("laptop_dutytime_open")');
    expect(app('SERVICELOG')).toContain('mp.trigger("laptop_servicelog_open", this.id, this.category, beforeId, this.scope)');
    for (const f of ['MemberStaffButtons', 'StaffRecords', 'DUTYTIME', 'SERVICELOG']) expect(app(f)).not.toContain("'Aktivität'");
  });

  it('Client-Routing: Aktivität und Protokoll an DARKNET/COMPANY', () => {
    const src = readFileSync('src/client/modules/laptop.ts', 'utf8');
    expect(src).toContain("for (const ev of ['laptop_activity_open', 'laptop_activity_detail']) forward(ev);");
    expect(src).toContain("for (const app of ['DARKNET', 'COMPANY']) callSubComponent(app, ['staffRecords', 'dutyTimeComponent']");
    // SPECIAL-Verwaltung 15.12.2026: Liste um SPECIAL ergänzt (Special-Duty-Protokoll)
    expect(src).toContain("'ARMY', 'DARKNET', 'COMPANY', 'SPECIAL']) callSubComponent(app, ['staffRecords', 'serviceLogComponent']");
  });
});
