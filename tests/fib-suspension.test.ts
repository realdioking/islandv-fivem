import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Suspendierung von Beamten durch das FIB (fraction/suspension.ts, laptop/fib-suspension.ts):
 * Rechte (Mindestrang als Einstellung, selbst suspendiert), Ziele, Grund/Dauer, Wirkung (Dienst, Zivildienst, DB online/
 * offline), Protokoll, Benachrichtigungen, Liste, Refresh der App-Listen (Wünsche Runde 7), Login-Hinweis, Testserver-Selbstziel, Dienstsperre-Texte.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const convars = new Map<string, string>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => convars.get(n) ?? fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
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
  RemoveAllPedWeapons: () => undefined,
  GetHashKey: (s: string) => s.length,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
const fakeDb: Queryable = {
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
let S: typeof import('../src/server/fraction/suspension');
let SH: typeof import('../src/shared/suspension');
let SS: typeof import('../src/server/core/server-settings');
let hooks: typeof import('../src/server/core/hooks').hooks;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = <T = Record<string, unknown>>(src: number, win: string): T | undefined => {
  const e = to(src, 'laptop_fib_suspension_setData').filter((x) => x.args[0] === win).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as T) : undefined;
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
  chars.characters.set(p.accountId, c);
  return c;
};
const logInserts = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_suspension`'));
const flush = () => new Promise((r) => setTimeout(r, 0));

let dir: Ch; // 1: FIB Rang 12
let lead: Ch; // 2: FIB Rang 10
let agent: Ch; // 3: FIB Rang 9
let cop: Ch; // 4: SAPD Rang 5
let copLead: Ch; // 5: SAPD Rang 10 (Leitung des Ziels)
let gang: Ch; // 6: Gang
let medic: Ch; // 7: SAMD Rang 3

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  SS = await import('../src/server/core/server-settings');
  hooks = (await import('../src/server/core/hooks')).hooks;
  (await import('../src/server/laptop/lspd')).registerLaptopLspd();
  (await import('../src/server/laptop/fib')).registerLaptopFib();
  S = await import('../src/server/fraction/suspension');
  SH = await import('../src/shared/suspension');
  dir = await mk(1, 'Dir');
  lead = await mk(2, 'Lead');
  agent = await mk(3, 'Agent');
  cop = await mk(4, 'Cop');
  copLead = await mk(5, 'Chief');
  gang = await mk(6, 'Gang');
  medic = await mk(7, 'Medic');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
  convars.clear();
  SS.resetSettingValues();
  const base = { duty: true, specialduty: false, aduty: false, gtf: false, fmedic: false, civilduty: false, civildutyActive: false, isLeitstelle: false, suspend: null, level: 10 };
  Object.assign(dir, base, { fractionId: 3, fracRank: 12 });
  Object.assign(lead, base, { fractionId: 3, fracRank: 10 });
  Object.assign(agent, base, { fractionId: 3, fracRank: 9 });
  Object.assign(cop, base, { fractionId: 2, fracRank: 5 });
  Object.assign(copLead, base, { fractionId: 2, fracRank: 10 });
  Object.assign(gang, base, { fractionId: 12, fracRank: 3, duty: false });
  Object.assign(medic, base, { fractionId: 1, fracRank: 3 });
});

describe('Hilfsfunktionen', () => {
  it('unbefristet, Texte, Dauer, Grund', () => {
    const u = SH.unlimitedSuspensionDate();
    expect(SH.isUnlimitedSuspension(u)).toBe(true);
    expect(SH.suspensionPhrase(u)).toBe('unbefristet');
    expect(SH.suspensionPhrase(new Date(2030, 0, 2, 3, 4))).toBe('bis 02.01.2030 03:04 Uhr');
    expect(SH.suspendedDutyText(u, 'Dienst')).toBe('Du bist unbefristet suspendiert und kannst dich nicht in den Dienst melden!');
    expect(SH.suspendedDutyText(u, 'Zivildienst')).toBe('Du bist unbefristet suspendiert und kannst nicht in den Zivildienst gehen!');
    expect(SH.isSuspended({ suspend: new Date(Date.now() - 1000) })).toBe(false);
    expect(S.untilFromHours(0)!.getFullYear()).toBe(9999);
    expect(S.untilFromHours(2, 1_000)!.getTime()).toBe(1_000 + 7_200_000);
    expect(S.untilFromHours(-1)).toBeNull();
    expect(S.untilFromHours(S.MAX_SUSPEND_HOURS + 1)).toBeNull();
    expect(S.untilFromHours(1.5)).toBeNull();
    expect(S.cleanReason('  Dienst\nvergehen  ', true)).toBe('Dienst vergehen');
    expect(S.cleanReason('', true)).toBeNull();
    expect(S.cleanReason('', false)).toBe('');
    expect(S.cleanReason('ab', true)).toBeNull();
    expect(S.cleanReason('x'.repeat(256), true)).toBeNull();
  });
});

describe('Rechte und Fenster', () => {
  it('FIB Rang 9 sieht nichts, Rang 10 sieht Liste; selbst suspendiert = gesperrt; Mindestrang als Einstellung', async () => {
    await call('laptop_fib_suspension_open', 3);
    expect(lastData(3, 'list')).toMatchObject({ visible: false, canSuspend: false, suspended: [] });
    await call('laptop_fib_suspension_open', 2);
    expect(lastData(2, 'list')).toMatchObject({ visible: true, canSuspend: true, minRank: 10 });
    lead.suspend = new Date(Date.now() + 60_000);
    await call('laptop_fib_suspension_open', 2);
    expect(lastData(2, 'list')).toMatchObject({ visible: true, canSuspend: false, blocked: S.MSG.selfSuspended });
    await call('laptop_fib_suspension_set', 2, 400, 'Dienstvergehen', 24);
    expect(texts(2)).toContain(S.MSG.selfSuspended);
    expect(executed).toHaveLength(0);
    await SS.setSetting(fakeDb, 'fib.suspendMinRank', 9, 1);
    await call('laptop_fib_suspension_open', 3);
    expect(lastData(3, 'list')).toMatchObject({ visible: true, canSuspend: true, minRank: 9 });
  });

  it('nur FIB: SAPD-Leitung darf nicht', async () => {
    await call('laptop_fib_suspension_set', 5, 400, 'Dienstvergehen', 24);
    expect(texts(5)).toContain(S.MSG.denied);
    expect(cop.suspend).toBeNull();
    await call('laptop_fib_suspension_lift', 5, 400, '');
    expect(to(5, 'laptop_fib_suspension_setData')).toHaveLength(0);
  });
});

describe('Suspendieren', () => {
  it('online, unbefristet: außer Dienst, Zivildienst endet, DB, Protokoll, Betroffener + Leitung informiert, Liste neu', async () => {
    cop.isLeitstelle = true;
    cop.civildutyActive = true;
    await call('laptop_fib_suspension_set', 2, 400, '  Amtsmissbrauch  ', 0);
    expect(cop.suspend!.getFullYear()).toBe(9999);
    expect(cop.duty).toBe(false);
    expect(cop.isLeitstelle).toBe(false);
    expect(cop.civildutyActive).toBe(false);
    expect(to(4, 'switch_weapon_duty').at(-1)!.args).toEqual([false]);
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `suspend` = ?, `suspend_reason` = ?'))!;
    expect(upd.params[0]).toBe('9999-12-31 23:59:59');
    expect(upd.params.slice(1, 4)).toEqual(['Amtsmissbrauch', 200, 'Lead Test']);
    expect(upd.params.at(-1)).toBe(400);
    expect(executed.map((e) => e.sql)).toContain('UPDATE `characters` SET `civilduty_active` = 0 WHERE `id` = ?');
    await flush();
    const log = logInserts();
    expect(log).toHaveLength(1);
    expect(log[0]!.params).toEqual(['suspend', 400, 'Cop Test', 2, 5, '9999-12-31 23:59:59', 1, 'Amtsmissbrauch', 200, 20, 'Lead Test', 'fib']);
    expect(texts(4)).toContain('Du bist unbefristet suspendiert und darfst keinen Dienst/Spezialdienst gehen.');
    expect(texts(4)).toContain('Grund: Amtsmissbrauch');
    expect(texts(5).some((t) => t.startsWith('Lead Test (FIB) hat ') && t.includes('Cop Test (SAPD) unbefristet suspendiert. Grund: Amtsmissbrauch'))).toBe(true);
    expect(texts(1)).toHaveLength(0); // andere Fraktion bekommt nichts
    expect(texts(2)).toContain('Suspendierung wurde unbefristet gesetzt.');
    expect(lastData(2, 'list')).toBeDefined();
  });

  it('befristet in Stunden; Dienstantritt danach gesperrt (alle Wege über shared/suspension)', async () => {
    const before = Date.now();
    await call('laptop_fib_suspension_set', 2, 700, 'Fehlverhalten', 48);
    expect(medic.suspend!.getTime()).toBeGreaterThanOrEqual(before + 48 * 3_600_000);
    expect(texts(2).at(-1)).toMatch(/^Suspendierung wurde bis \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} gesetzt\.$/);
    expect(SH.isSuspended(medic)).toBe(true);
  });

  it('offline: DB inkl. Dienst-Flags, Ziel aus der DB', async () => {
    respond = (sql) => (sql.startsWith('SELECT `firstname`, `lastname`, `fractionID`') ? [{ firstname: 'Off', lastname: 'Line', fractionID: 6, fracRank: 4, suspend: null }] : []);
    await call('laptop_fib_suspension_set', 2, 9999, 'Fehlverhalten', 24);
    expect(executed.map((e) => e.sql)).toContain('UPDATE `characters` SET `duty` = 0, `specialduty` = 0, `civilduty_active` = 0 WHERE `id` = ?');
    await flush();
    expect(logInserts()[0]!.params.slice(0, 4)).toEqual(['suspend', 9999, 'Off Line', 6]);
  });

  it('Prüfungen: Grund, Dauer, selbst, Rang im FIB, Gang, nicht gefunden – nichts geschrieben', async () => {
    await call('laptop_fib_suspension_set', 2, 400, '', 24);
    expect(texts(2)).toContain(S.MSG.reason);
    await call('laptop_fib_suspension_set', 2, 400, 'Grund', -1);
    await call('laptop_fib_suspension_set', 2, 400, 'Grund', S.MAX_SUSPEND_HOURS + 1);
    expect(texts(2)).toContain(S.MSG.duration);
    await call('laptop_fib_suspension_set', 2, 200, 'Grund', 24);
    expect(texts(2)).toContain(S.MSG.self);
    await call('laptop_fib_suspension_set', 2, 100, 'Grund', 24);
    expect(texts(2)).toContain(S.MSG.rank);
    await call('laptop_fib_suspension_set', 2, 600, 'Grund', 24);
    expect(texts(2)).toContain(S.MSG.notOfficer);
    await call('laptop_fib_suspension_set', 2, 12345, 'Grund', 24);
    expect(texts(2)).toContain(S.MSG.notFound);
    expect(executed).toHaveLength(0);
    expect(cop.suspend).toBeNull();
    // Direktor (12) darf Agent (9) im FIB suspendieren
    await call('laptop_fib_suspension_set', 1, 300, 'Dienstvergehen', 24);
    expect(agent.suspend).not.toBeNull();
  });

  it('Testserver-Selbstziel (core/self-target): sich selbst suspendieren und wieder aufheben', async () => {
    convars.set('islandv_testserver', 'true');
    await call('laptop_fib_suspension_set', 2, 200, 'Test', 1);
    expect(lead.suspend).not.toBeNull();
    await call('laptop_fib_suspension_lift', 2, 200, '');
    expect(lead.suspend).toBeNull();
  });
});

describe('Aufheben, Liste, Refresh, Login', () => {
  it('aufheben: Grund optional, DB leert Zusatzspalten, Protokoll, Leitung; nicht suspendiert → Hinweis', async () => {
    await call('laptop_fib_suspension_lift', 2, 400, '');
    expect(texts(2)).toContain(S.MSG.notSuspended);
    cop.suspend = new Date(Date.now() + 3_600_000);
    await call('laptop_fib_suspension_lift', 2, 400, 'Ermittlung eingestellt');
    expect(cop.suspend).toBeNull();
    expect(executed.map((e) => e.sql)).toContain(
      'UPDATE `characters` SET `suspend` = NULL, `suspend_reason` = NULL, `suspend_by_id` = NULL, `suspend_by_name` = NULL, `suspend_at` = NULL WHERE `id` = ?',
    );
    await flush();
    expect(logInserts()[0]!.params.slice(0, 2)).toEqual(['lift', 400]);
    expect(texts(4)).toContain('Deine Suspendierung wurde aufgehoben.');
    expect(texts(5).some((t) => t.includes('hat die Suspendierung von') && t.endsWith('Grund: Ermittlung eingestellt'))).toBe(true);
    expect(texts(2)).toContain('Suspendierung von Cop Test wurde aufgehoben.');
  });

  it('Liste: Online-Stand maßgeblich, unbefristet, Rangschutz beim Aufheben', async () => {
    respond = (sql) =>
      sql.includes('WHERE `suspend` > ?')
        ? [
            { id: 400, firstname: 'Cop', lastname: 'Test', fractionID: 2, fracRank: 5, suspend: '9999-12-31 23:59:59', suspend_reason: 'Amtsmissbrauch', suspend_by_name: 'Lead Test', suspend_at: '2026-12-13 18:00:00' },
            { id: 100, firstname: 'Dir', lastname: 'Test', fractionID: 3, fracRank: 12, suspend: '2099-01-01 00:00:00', suspend_reason: null, suspend_by_name: null, suspend_at: null },
            { id: 555, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 2, suspend: '2099-01-01 10:00:00', suspend_reason: 'x y z', suspend_by_name: 'A B', suspend_at: null },
          ]
        : [];
    cop.suspend = SH.unlimitedSuspensionDate();
    dir.suspend = new Date(2099, 0, 1);
    const list = await S.suspendedList(lead);
    expect(list.map((s) => [s.id, s.until, s.canLift, s.online])).toEqual([
      [400, 'unbefristet', true, true],
      [100, '01.01.2099 00:00', false, true],
      [555, '01.01.2099 10:00', true, false],
    ]);
    expect(list[0]).toMatchObject({ fraction: 'SAPD', reason: 'Amtsmissbrauch', by: 'Lead Test', since: '13.12.2026 18:00' });
  });

  it('Wünsche Runde 7: Namenssuche entfernt (kein Handler, keine Suchfunktion im Kern)', async () => {
    expect(handlers.has('laptop_fib_suspension_search')).toBe(false);
    expect((S as Record<string, unknown>).searchOfficers).toBeUndefined();
    expect((S as Record<string, unknown>).SEARCH_MIN).toBeUndefined();
  });

  it('Wünsche Runde 7: Refresh-Argument – Verwaltungsliste der offenen App kommt nach Erfolg neu', async () => {
    const cases: [number, string][] = [
      [1, 'laptop_lsmc_setManageActive'],
      [2, 'laptop_lspd_setManageActive'],
      [3, 'laptop_fib_setManageActive'],
      [4, 'laptop_driving_setManageActive'],
      [6, 'laptop_GOVERMENT_setManageActive'],
      [7, 'laptop_army_setManageActive'],
    ];
    for (const [app, ev] of cases) {
      emitted.length = 0;
      cop.suspend = null;
      await call('laptop_fib_suspension_set', 2, 400, 'Dienstvergehen', 24, app);
      expect(cop.suspend).not.toBeNull();
      expect(to(2, ev)).toHaveLength(1);
      expect(lastData(2, 'list')).toBeDefined(); // Übersicht immer
      emitted.length = 0;
      await call('laptop_fib_suspension_lift', 2, 400, '', app);
      expect(cop.suspend).toBeNull();
      expect(to(2, ev)).toHaveLength(1);
    }
    // ohne Argument (Übersicht im FIB-Reiter): nur die Liste, keine App-Liste
    emitted.length = 0;
    await call('laptop_fib_suspension_set', 2, 400, 'Dienstvergehen', 24);
    expect(lastData(2, 'list')).toBeDefined();
    expect(emitted.some((e) => e.name.endsWith('_setManageActive'))).toBe(false);
  });

  it('Wünsche Runde 7: Refresh-Argument – nur erlaubte Werte; bei Fehlern keine Liste', async () => {
    for (const bad of [5, 8, -1, 100, 'x', 2.5]) {
      await call('laptop_fib_suspension_set', 2, 400, 'Dienstvergehen', 24, bad);
      await call('laptop_fib_suspension_lift', 2, 400, '', bad);
    }
    expect(cop.suspend).toBeNull();
    expect(executed).toHaveLength(0);
    // Rechte bleiben im Kern: FIB Rang 9 bekommt mit gültiger App weder Wirkung noch Liste
    emitted.length = 0;
    await call('laptop_fib_suspension_set', 3, 400, 'Dienstvergehen', 24, 2);
    expect(texts(3)).toContain(S.MSG.denied);
    expect(to(3, 'laptop_lspd_setManageActive')).toHaveLength(0);
    expect(cop.suspend).toBeNull();
    // Ziel ohne Suspendierung: Hinweis und frische Liste (Anzeige war veraltet)
    await call('laptop_fib_suspension_lift', 2, 400, '', 2);
    expect(texts(2)).toContain(S.MSG.notSuspended);
    expect(to(2, 'laptop_lspd_setManageActive')).toHaveLength(1);
  });

  it('Login-Hinweis mit Grund für offline Suspendierte', async () => {
    cop.suspend = new Date(2099, 0, 2, 3, 4);
    respond = (sql) => (sql.startsWith('SELECT `suspend_reason`') ? [{ suspend_reason: 'Amtsmissbrauch' }] : []);
    await hooks.characterLoaded.run(cop.player);
    expect(texts(4)).toContain('Du bist bis 02.01.2099 03:04 Uhr suspendiert und darfst keinen Dienst/Spezialdienst gehen. Grund: Amtsmissbrauch');
    emitted.length = 0;
    cop.suspend = null;
    await hooks.characterLoaded.run(cop.player);
    expect(texts(4)).toHaveLength(0);
  });

  it('alter Verwalten-Tab (laptop_fib_setSuspend): Grund optional, Protokoll Quelle app, Leitung informiert', async () => {
    const d = new Date(Date.now() + 2 * 86_400_000);
    const p = (n: number) => String(n).padStart(2, '0');
    await call('laptop_fib_setSuspend', 2, 400, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 12:30`, 2, 'Fehlverhalten');
    expect(cop.suspend).not.toBeNull();
    await flush();
    expect(logInserts()[0]!.params.at(-1)).toBe('app');
    expect(logInserts()[0]!.params[7]).toBe('Fehlverhalten');
    expect(texts(5).some((t) => t.includes('Cop Test (SAPD) bis '))).toBe(true);
    await call('laptop_fib_setSuspend', 2, 400, '', 2, 'ab');
    expect(texts(2)).toContain(S.MSG.reason);
  });
});

describe('E-Mails und Mitgliederlisten (Betreiberwunsch 13.12.2026)', () => {
  const mails = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `character_emails`'));

  it('Suspendieren: Mail an Betroffenen und an die Leitung (online + offline), ohne Handelnden; HTML maskiert', async () => {
    respond = (sql) =>
      sql.startsWith('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `fractionID` = ? AND `fracRank` >= ?')
        ? [
            { id: 500, firstname: 'Chief', lastname: 'Test' }, // online (copLead)
            { id: 901, firstname: 'Off', lastname: 'Chief' }, // offline Leitung
            { id: 400, firstname: 'Cop', lastname: 'Test' }, // Ziel selbst – keine Leitungs-Mail
          ]
        : [];
    await call('laptop_fib_suspension_set', 2, 400, 'Amtsmissbrauch <b>x</b>', 0);
    const m = mails();
    expect(m.map((e) => e.params[0]).sort()).toEqual([400, 500, 901]);
    const own = m.find((e) => e.params[0] === 400)!;
    expect(own.params[1]).toBe('Federal Investigation Bureau');
    expect(own.params[2]).toBe('Suspendierung vom Dienst');
    const body = String(own.params[3]);
    expect(body).toContain('unbefristet (bis zur Aufhebung)');
    expect(body).toContain('Amtsmissbrauch &lt;b&gt;x&lt;/b&gt;');
    expect(body).toContain('<strong>Suspendiert durch:</strong> Lead Test');
    expect(body).toMatch(/<strong>Zeitpunkt:<\/strong> \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} Uhr/);
    const lead500 = m.find((e) => e.params[0] === 500)!;
    expect(lead500.params[2]).toBe('Suspendierung: Cop Test');
    expect(String(lead500.params[3])).toContain('Cop Test (SAPD)');
    expect(texts(4)).toContain('Du hast eine neue Mail erhalten!');
  });

  it('Aufheben: Mail mit bisherigem Ende und Aussteller; /unsuspend-Weg als Team', async () => {
    cop.suspend = new Date(2099, 0, 2, 3, 4);
    await call('laptop_fib_suspension_lift', 2, 400, 'Ermittlung eingestellt');
    const own = mails().find((e) => e.params[0] === 400)!;
    expect(own.params[2]).toBe('Aufhebung Ihrer Suspendierung');
    expect(String(own.params[3])).toContain('bis 02.01.2099 03:04 Uhr');
    expect(String(own.params[3])).toContain('<strong>Aufgehoben durch:</strong> Lead Test');
    executed.length = 0;
    const t = (await S.loadSuspensionTarget(400))!;
    await S.liftSuspension(t, '', { characterId: 1, accountId: 1, name: 'AdminAcc' }, 'admin');
    expect(mails()[0]!.params[1]).toBe('IslandV-Verwaltung');
    expect(String(mails()[0]!.params[3])).toContain('Team (AdminAcc)');
  });

  it('Mitgliederliste: „suspendiert von“ und Grund nur für Leitung bzw. FIB ab Mindestrang', async () => {
    const rows = [{ id: 400, suspend_by_name: 'Lead Test', suspend_reason: 'Amtsmissbrauch' }];
    const list = () => [{ id: 400, suspend: '9999-12-31 23:59' }, { id: 401, suspend: null }] as Record<string, unknown>[] as { id: unknown; suspend: unknown }[];
    const a = list();
    S.addSuspensionDetails(cop, 2, a, rows); // SAPD Rang 5: nichts
    expect(a[0]).toEqual({ id: 400, suspend: '9999-12-31 23:59' });
    const b = list();
    S.addSuspensionDetails(copLead, 2, b, rows); // SAPD-Leitung
    expect(b[0]).toMatchObject({ suspendBy: 'Lead Test', suspendReason: 'Amtsmissbrauch' });
    expect(b[1]).toEqual({ id: 401, suspend: null });
    const c = list();
    S.addSuspensionDetails(lead, 2, c, rows); // FIB Rang 10
    expect(c[0]).toMatchObject({ suspendBy: 'Lead Test' });
    expect(S.canSeeSuspensionDetails(agent, 2)).toBe(false);
    expect(S.canSeeSuspensionDetails(copLead, 1)).toBe(false); // andere Fraktion
  });

  it('LSPD-Verwaltung liefert die Felder an die Leitung (Ende-zu-Ende)', async () => {
    cop.suspend = SH.unlimitedSuspensionDate();
    respond = (sql) =>
      sql.includes('`suspend_reason`, `suspend_by_name`, `suspend`') && sql.includes('WHERE `fractionID` = ?')
        ? [{ id: 400, account_id: 40, firstname: 'Cop', lastname: 'Test', fracRank: 5, phoneNumber: 1, gtf: 0, fmedic: 0, suspend: '9999-12-31 23:59:59', suspend_reason: 'Amtsmissbrauch', suspend_by_name: 'Lead Test' }]
        : [];
    await call('laptop_lspd_manageActive', 5);
    const e = to(5, 'laptop_lspd_setManageActive').at(-1)!;
    const d = JSON.parse(String(e.args[0])) as { members: Record<string, unknown>[] };
    expect(d.members.find((m) => m.id === 400)).toMatchObject({ suspend: '9999-12-31 23:59', suspendBy: 'Lead Test', suspendReason: 'Amtsmissbrauch' });
  });
});

describe('UI-Hilfen (13.12.2026)', () => {
  it('suspension-format.js: unbefristet, Abzeichen mit Aussteller, Tooltip', async () => {
    // @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
    const F = await import('../ui/src/components/window/laptopApps/suspension-format.js');
    expect(F.formatSuspendDate('9999-12-31 23:59')).toBe('unbefristet');
    expect(F.suspendLabel('2099-01-02 03:04')).toBe('bis 02.01.2099 03:04');
    expect(F.suspendBadge({ suspend: '9999-12-31 23:59', suspendBy: 'Lead Test' })).toBe('Suspendiert unbefristet · von Lead Test');
    expect(F.suspendBadge({ suspend: '2099-01-02 03:04' })).toBe('Suspendiert bis 02.01.2099 03:04');
    expect(F.suspendTitle({ suspend: '2099-01-02 03:04', suspendBy: 'A B', suspendReason: 'Grund' })).toBe('Suspendiert bis 02.01.2099 03:04\nvon: A B\nGrund: Grund');
  });

  it('laptop-permissions.js: fremder Verwalten-Tab für das FIB nach fib.suspendMinRank', async () => {
    // @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
    const P = await import('../src/shared/laptop-permissions.js');
    expect(P.hasTabPermission('lspd', 3, 'manageActive', 10)).toBe(true);
    expect(P.hasTabPermission('lspd', 3, 'manageActive', 9)).toBe(false);
    expect(P.hasTabPermission('lspd', 3, 'manageActive', 9, false, 9)).toBe(true);
    expect(P.hasTabPermission('lspd', 3, 'manageActive', 10, false, 11)).toBe(false);
  });
});
