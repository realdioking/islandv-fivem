import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { specialUnitRows } from './support/special-unit-rows';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – FIB (LaptopFIBEvent.cs): Übersicht, Dispatch, Ortung, Most Wanted, Verwaltung, Suspendierung. */
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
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
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: () => undefined,
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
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
/** Offline-Charaktere für die Sperrabfrage des Special-Unit-Kerns */
let unitOffline: Row[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  // 13.12.2026: Kündigung gibt Dienstnummer/Codenamen in einer Transaktion frei (fraction/service-identity.ts)
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    // 13.12.2026: Sperrabfragen des Special-Unit-Kerns aus den Testcharakteren (tests/support/special-unit-rows.ts)
    return (specialUnitRows(sql, params, chars.characters.values(), unitOffline) ?? respond(sql, params)) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    // LAPSTAFF 14.12.2026: Dienstprotokoll (faction_service_log, fire-and-forget) wird in tests/lapstaff.test.ts geprüft
    if (sql.includes('`faction_service_log`')) return { affectedRows: 1, insertId: 1 };
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let SVC: typeof import('../src/server/phone/service');
let MED: typeof import('../src/server/death/medic-calls');
let F: typeof import('../src/server/laptop/fib');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = <T = Record<string, unknown>>(src: number, name: string) => {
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
const newCall = (id: number, name: string) => ({ id, name, text: 't', phone: '1', x: 1, y: 2, z: 3, time: new Date(2026, 4, 6, 7, 8, 9), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });

let dir: Ch; // 1: FIB Rang 12
let lead: Ch; // 2: FIB Rang 10
let agent: Ch; // 3: FIB Rang 9
let cop: Ch; // 4: LSPD Rang 10
let civ: Ch; // 5: Zivilist
let gang: Ch; // 6: Gang
let newbie: Ch; // 7: FIB Rang 2

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  SVC = await import('../src/server/phone/service');
  MED = await import('../src/server/death/medic-calls');
  F = await import('../src/server/laptop/fib');
  (await import('../src/server/laptop/lspd')).registerLaptopLspd();
  F.registerLaptopFib();
  const akte = await import('../src/server/laptop/akte');
  respond = (sql) =>
    sql.includes('paragraph_text')
      ? [
          { paragraph_id: 1, paragraph_text: 'Raub', category_id: 2, category: 'StGB', price: 30000, jailtime: 8 },
          { paragraph_id: 2, paragraph_text: 'Mord', category_id: 2, category: 'StGB', price: 1000, jailtime: 30 },
        ]
      : sql.includes('FROM `crime_category`')
        ? [{ id: 2, category: 'StGB' }]
        : [];
  await akte.loadParagraphs(fakeDb);
  dir = await mk(1, 'Dir');
  lead = await mk(2, 'Lead');
  agent = await mk(3, 'Agent');
  cop = await mk(4, 'Cop');
  civ = await mk(5, 'Civ');
  gang = await mk(6, 'Gang');
  newbie = await mk(7, 'New');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
  SVC.clearServiceCalls();
  MED.clearMedicCalls();
  F.resetFibState();
  coords.clear();
  buckets.clear();
  const base = { duty: true, specialduty: false, aduty: false, gtf: false, fmedic: false, hrtchief: false, civilduty: false, civildutyActive: false, isLeitstelle: false, inPrison: false, suspend: null, flightMode: false, level: 10 };
  Object.assign(dir, base, { fractionId: 3, fracRank: 12 });
  Object.assign(lead, base, { fractionId: 3, fracRank: 10 });
  Object.assign(agent, base, { fractionId: 3, fracRank: 9 });
  Object.assign(cop, base, { fractionId: 2, fracRank: 10 });
  Object.assign(civ, base, { fractionId: 0, fracRank: 0, duty: false });
  Object.assign(gang, base, { fractionId: 12, fracRank: 3, duty: false });
  Object.assign(newbie, base, { fractionId: 3, fracRank: 2, duty: false });
});

describe('Übersicht / Most Wanted', () => {
  it('fibhomeActive: FIB sieht Beamte; LSPD-Leitung im Dienst sieht Beamte (12.12.2026), außer Dienst nur Zähler; Rang 9 nichts', async () => {
    dir.isLeitstelle = true;
    await call('laptop_fib_fibhomeActive', 2);
    const d = lastData<{ officers: { name: string }[]; duty: number; offduty: number; leitstelle: string }>(2, 'laptop_fib_setHomeActiveData')!;
    expect(d.officers).toHaveLength(4);
    expect(d).toMatchObject({ duty: 3, offduty: 1, leitstelle: 'Dir Test' });
    cop.duty = true;
    await call('laptop_fib_fibhomeActive', 4);
    expect(lastData<{ officers: unknown[]; duty: number }>(4, 'laptop_fib_setHomeActiveData')!.officers).toHaveLength(4);
    cop.duty = false;
    await call('laptop_fib_fibhomeActive', 4);
    expect(lastData<{ officers: unknown[]; duty: number }>(4, 'laptop_fib_setHomeActiveData')).toMatchObject({ officers: [], duty: 3 });
    cop.fracRank = 9;
    emitted.length = 0;
    await call('laptop_fib_fibhomeActive', 4);
    expect(to(4, 'laptop_fib_setHomeActiveData')).toHaveLength(0);
  });

  it('fibMostWanted (13.12.2026): nur Online-Spieler ab 1 HE oder ≥ $30.000 offen, plus aktive Haftbefehle; Sortierung HE, Bußgeld; nur FIB', async () => {
    const seen: { sql: string; params: readonly SqlParam[] }[] = [];
    respond = (sql, params) => {
      seen.push({ sql, params });
      if (sql.includes('FROM `character_crime`'))
        return [
          // SUM() kommt von MariaDB als Zeichenkette
          { character_id: 600, he: '30', money: '1000' },
          { character_id: 500, he: '0', money: '30000.004' },
          { character_id: 700, he: '0', money: '29999' }, // unter beiden Grenzen
          { character_id: 900, he: '50', money: '90000' }, // nicht online → darf nicht erscheinen
        ];
      if (sql.includes('FROM `warrants`')) return [{ target_character_id: 200 }, { target_character_id: 500 }];
      return [];
    };
    await call('laptop_fib_fibMostWanted', 3);
    expect(lastData(3, 'laptop_fib_setfibMostWanted')).toEqual([
      // Betreiberwunsch 13.12.2026: höchste HE zuerst, dann höheres Bußgeld (Haftbefehl erst danach)
      // AKTEKLAERUNG 15.12.2026: clarify* = Anteil aus Akten in Klärung (Person bleibt gelistet, wird gekennzeichnet)
      { id: 600, name: 'Gang Test', time: 30, money: 1000, he: true, fine: false, warrant: false, online: true, clarify: false, clarifyTime: 0, clarifyMoney: 0 },
      { id: 500, name: 'Civ Test', time: 0, money: 30000, he: false, fine: true, warrant: true, online: true, clarify: false, clarifyTime: 0, clarifyMoney: 0 },
      { id: 200, name: 'Lead Test', time: 0, money: 0, he: false, fine: false, warrant: true, online: true, clarify: false, clarifyTime: 0, clarifyMoney: 0 },
    ]);
    const online = [100, 200, 300, 400, 500, 600, 700];
    const crime = seen.find((s) => s.sql.includes('FROM `character_crime`'))!;
    expect(crime.params).toEqual(online); // nur Charakter-IDs der Online-Spieler, parametrisiert
    expect(crime.sql).toContain(`IN (${online.map(() => '?').join(', ')})`);
    const warrant = seen.find((s) => s.sql.includes('FROM `warrants`'))!;
    expect(warrant.params).toEqual(online);
    expect(warrant.sql).toContain("`status` = 'active'");
    seen.length = 0;
    await call('laptop_fib_fibMostWanted', 4);
    expect(lastData(4, 'laptop_fib_setfibMostWanted')).toEqual([]);
    expect(seen).toHaveLength(0); // keine Abfrage ohne Recht
  });

  it('wantedList: ohne Online-Spieler keine Abfrage', async () => {
    const W = await import('../src/server/laptop/wanted');
    const saved = [...chars.characters.entries()];
    chars.characters.clear();
    let queries = 0;
    try {
      expect(
        await W.wantedList({
          query: async () => {
            queries++;
            return [];
          },
          execute: async () => ({ affectedRows: 0, insertId: 0 }),
        } as unknown as Queryable),
      ).toEqual([]);
      expect(queries).toBe(0);
    } finally {
      for (const [k, v] of saved) chars.characters.set(k, v);
    }
  });

  it('fibMostWanted: Sortierung höchste HE zuerst, bei gleicher HE höheres Bußgeld, dann Haftbefehl, dann Name', async () => {
    respond = (sql) => {
      if (sql.includes('FROM `character_crime`'))
        return [
          { character_id: 100, he: '5', money: '100' },
          { character_id: 200, he: '20', money: '0' },
          { character_id: 300, he: '5', money: '90000' },
          { character_id: 500, he: '0', money: '50000' },
          { character_id: 600, he: '5', money: '100' },
          { character_id: 700, he: '5', money: '100' },
        ];
      if (sql.includes('FROM `warrants`')) return [{ target_character_id: 700 }];
      return [];
    };
    await call('laptop_fib_fibMostWanted', 3);
    // 200 (20 HE) · 300 (5 HE, 90.000 $) · 700 (5 HE, 100 $, Haftbefehl) · 100 „Dir“ vor 600 „Gang“ (Name) · 500 (0 HE)
    expect(lastData<{ id: number }[]>(3, 'laptop_fib_setfibMostWanted')!.map((w) => w.id)).toEqual([200, 300, 700, 100, 600, 500]);
  });

  it('fibMostWanted: Grenzen aus den Einstellungen wanted.minOpenJailUnits / wanted.minOpenFine', async () => {
    const settings = await import('../src/server/core/server-settings');
    respond = (sql) =>
      sql.includes('FROM `character_crime`')
        ? [
            { character_id: 500, he: '4', money: '44999' }, // unter 5 HE und 45.000 $
            { character_id: 600, he: '5', money: '0' },
            { character_id: 700, he: '0', money: '45000' },
          ]
        : [];
    await settings.loadSettings({
      query: async () => [
        { key: 'wanted.minOpenJailUnits', value: '5' },
        { key: 'wanted.minOpenFine', value: '45000' },
      ],
      execute: async () => ({ affectedRows: 0, insertId: 0 }),
    } as unknown as Queryable);
    try {
      await call('laptop_fib_fibMostWanted', 1);
      expect(lastData<{ id: number }[]>(1, 'laptop_fib_setfibMostWanted')!.map((w) => w.id)).toEqual([600, 700]);
    } finally {
      await settings.loadSettings({ query: async () => [], execute: async () => ({ affectedRows: 0, insertId: 0 }) } as unknown as Queryable);
    }
  });
});

describe('Dispatch', () => {
  it('servicesActive: Rang < 9 nur SAPD, ab Rang 9 zusätzlich LSMC/GOV/ARMY/DRIVING', async () => {
    SVC.serviceCalls('lspd').set(0, newCall(0, 'L'));
    SVC.serviceCalls('gov').set(0, newCall(0, 'G'));
    SVC.serviceCalls('army').set(0, newCall(0, 'A'));
    SVC.serviceCalls('driving').set(0, newCall(0, 'D'));
    MED.addCustomMedicCall({ name: 'M', reason: 'Bewusstlos', phone: '9', x: 0, y: 0, z: 0 });
    await call('laptop_fib_servicesActive', 7);
    expect(lastData<{ fractionTag: string }[]>(7, 'laptop_fib_setServiceActive')!.map((c) => c.fractionTag)).toEqual(['(SAPD)']);
    await call('laptop_fib_servicesActive', 3);
    const list = lastData<{ fractionTag: string; text: string }[]>(3, 'laptop_fib_setServiceActive')!;
    expect(list.map((c) => c.fractionTag)).toEqual(['(SAPD)', '(LSMC)', '(GOV)', '(ARMY)', '(DRIVING)']);
    expect(list[0].text).toBe('06-05-2026 07:08:09 - t');
    expect(list[1].text).toMatch(/ - Bewusstlos$/);
    await call('laptop_fib_servicesActive', 4);
    expect(lastData(4, 'laptop_fib_setServiceActive')).toEqual([]);
  });

  it('UpdateAllFIBMembers: neuer Notruf → alle FIB im Dienst bekommen die Liste', async () => {
    SVC.serviceCalls('gov').set(0, newCall(0, 'G'));
    SVC.serviceCallsChanged('gov');
    expect(to(1, 'laptop_fib_setServiceActive')).toHaveLength(1);
    expect(to(3, 'laptop_fib_setServiceActive')).toHaveLength(1);
    expect(to(7, 'laptop_fib_setServiceActive')).toHaveLength(0); // nicht im Dienst
    expect(to(4, 'laptop_fib_setServiceActive')).toHaveLength(0);
  });

  it('acceptRequest/removeRequest: nur FIB, nur (SAPD)/leer, Abschluss mit Name aus dem Notruf', async () => {
    SVC.serviceCalls('lspd').set(3, newCall(3, 'Echt'));
    await call('laptop_fib_acceptRequest', 4, 3, '(SAPD)');
    await call('laptop_fib_acceptRequest', 7, 3, '(GOV)');
    expect(SVC.serviceCalls('lspd').get(3)!.acceptedByCharacterID).toBeNull();
    await call('laptop_fib_acceptRequest', 7, 3, '');
    expect(SVC.serviceCalls('lspd').get(3)!.acceptedByCharacterID).toBeNull(); // Audit 12.12.2026: nicht im Dienst
    newbie.duty = true;
    await call('laptop_fib_acceptRequest', 7, 3, '');
    expect(SVC.serviceCalls('lspd').get(3)!.acceptedByFirstName).toBe('Junior Agent New Test');
    expect(texts(4)).toContain('Junior Agent New Test hat den dispatch von Echt angenommen!');
    expect(to(1, 'laptop_fib_setServiceActive').length).toBeGreaterThan(0);
    await call('laptop_fib_removeRequest', 7, 3, 'Fake', '(SAPD)');
    expect(SVC.serviceCalls('lspd').has(3)).toBe(false);
    expect(texts(4)).toContain('Junior Agent New Test hat den dispatch von Echt abgeschlossen.');
  });
});

describe('Ortung', () => {
  it('locatePlayer: Gründe 2/5/4, Erfolg mit Wegpunkt, Rechte (FIB oder LSPD ab 12)', async () => {
    const inv = civ.inv as unknown as { hasItem: (i: number) => boolean };
    let phone = false;
    inv.hasItem = (i) => i === 4 && phone;
    await call('laptop_fib_locatePlayer', 4, 'Civ Test');
    expect(to(4, 'laptop_fib_setLocateReason')).toHaveLength(0);
    await call('laptop_fib_locatePlayer', 3, 'Niemand');
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([2]);
    await call('laptop_fib_locatePlayer', 3, 'civ test');
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([2]);
    phone = true;
    buckets.set(5, 3);
    await call('laptop_fib_locatePlayer', 3, 'Civ Test');
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([5]);
    buckets.clear();
    coords.set(5, [11, 22, 33]);
    await call('laptop_fib_locatePlayer', 3, 'Civ Test');
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([1]);
    expect(to(3, 'laptop_fib_navigate').at(-1)!.args).toEqual([11, 22]);
    await call('laptop_fib_locatePlayer', 3, 'Civ Test');
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([4]);
    cop.fracRank = 12;
    F.resetFibState();
    await call('laptop_fib_locatePlayer', 4, 'Civ Test');
    expect(to(4, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([1]);
  });

  it('locateCharacter (13.12.2026, Knopf „Orten“ im Reiter Gesucht): gleiche Prüfungen und Sperre wie locatePlayer, Ziel online per ID', async () => {
    const inv = civ.inv as unknown as { hasItem: (i: number) => boolean };
    inv.hasItem = (i) => i === 4;
    coords.set(5, [7, 8, 9]);
    await call('laptop_fib_locateCharacter', 4, 500); // LSPD Rang 10: kein Recht
    expect(to(4, 'laptop_fib_setLocateReason')).toHaveLength(0);
    newbie.duty = false;
    await call('laptop_fib_locateCharacter', 7, 500); // FIB außer Dienst: kein Recht
    expect(to(7, 'laptop_fib_setLocateReason')).toHaveLength(0);
    await call('laptop_fib_locateCharacter', 3, 900); // nicht online
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([2]);
    await call('laptop_fib_locateCharacter', 3, 500);
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([1]);
    expect(to(3, 'laptop_fib_navigate').at(-1)!.args).toEqual([7, 8]);
    await call('laptop_fib_locatePlayer', 3, 'Civ Test'); // gemeinsame Sperre je Ziel
    expect(to(3, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([4]);
    await call('laptop_fib_locateCharacter', 1, 500);
    expect(to(1, 'laptop_fib_setLocateReason').at(-1)!.args).toEqual([4]);
  });
});

describe('Verwaltung', () => {
  it('fibmanageActive: civilduty online/offline, rankname des Mitglieds (BUG), hrtchief', async () => {
    dir.hrtchief = true;
    agent.civilduty = true;
    respond = (sql) =>
      sql.includes('WHERE `fractionID` = ?') ? [{ id: 888, account_id: 88, firstname: 'Off', lastname: 'Line', fracRank: 4, phoneNumber: 1, gtf: 0, fmedic: 1, suspend: null, civilduty: 1 }] : [];
    await call('laptop_fib_fibmanageActive', 1);
    const d = lastData<{ hrtchief: boolean; swatchief: boolean; members: Record<string, unknown>[] }>(1, 'laptop_fib_setManageActive')!;
    expect(d).toMatchObject({ hrtchief: true, swatchief: false });
    expect(executed).toHaveLength(0);
    expect(d.members.find((m) => m.name === 'Agent Test')).toMatchObject({ rankname: 'Executive Agent', civilduty: true, online: true });
    expect(d.members.find((m) => m.name === 'Off Line')).toMatchObject({ civilduty: true, fmedic: true, online: false, rankname: 'Special Agent' }); // RANKNAMES 15.12.2026: auch offline
    await call('laptop_fib_fibmanageActive', 4);
    expect(to(4, 'laptop_fib_setManageActive')).toHaveLength(0);
  });

  it('gtf/fmedic (SICHERHEIT): Fremdfraktion ohne Wirkung; HRT-Chief Rang 9: Cap greift, Rang 10: nicht', async () => {
    cop.fracRank = 12;
    await call('laptop_fib_gtf', 4, 70);
    await call('laptop_fib_fmedic', 4, 70);
    expect(newbie).toMatchObject({ gtf: false, fmedic: false });
    await call('laptop_fib_fmedic', 1, 40); // LSPD-Ziel
    expect(cop.fmedic).toBe(false);
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: 1 }] : sql.includes('COUNT(*)') ? [{ n: 3 }] : []);
    agent.hrtchief = true;
    await call('laptop_fib_gtf', 3, 70);
    expect(texts(3)).toContain('Das GTF-Cap für diese Fraction ist bereits erreicht!');
    expect(newbie.gtf).toBe(false);
    Object.assign(lead, { hrtchief: true });
    await call('laptop_fib_gtf', 2, 70);
    expect(newbie.gtf).toBe(true);
    expect(texts(7)).toContain('Du bist nun im HRT!');
    await call('laptop_fib_fmedic', 1, 70);
    expect(newbie.fmedic).toBe(true);
  });

  it('Gesamtprüfung 13.12.2026: Gesucht-Liste nur im Dienst; Zivildienst/Suspendierung durch Leitung außer Dienst gesperrt', async () => {
    agent.duty = false;
    respond = (sql) => (sql.includes('FROM `character_crime`') ? [{ character_id: 600, he: '30', money: '0' }] : []);
    await call('laptop_fib_fibMostWanted', 3);
    expect(lastData(3, 'laptop_fib_setfibMostWanted')).toEqual([]);
    respond = () => [];
    dir.duty = false;
    await call('laptop_fib_civilduty', 1, 30);
    expect(agent.civilduty).toBe(false);
    await call('laptop_fib_setSuspend', 1, 300, '01.01.2099 10:00', 3);
    expect(agent.suspend).toBeNull();
    await call('laptop_fib_suspension_set', 1, 300, 'Amtsmissbrauch', 24, 0);
    expect(agent.suspend).toBeNull();
    expect(executed).toHaveLength(0);
    expect(texts(1).filter((t) => t === 'Du musst im Dienst sein, um die Fraktion zu verwalten!')).toHaveLength(3);
  });

  it('civilduty: Leitung, online toggelt und beendet Undercover, offline nur FIB', async () => {
    newbie.civilduty = true;
    newbie.civildutyActive = true;
    newbie.civildutyFirstName = 'Fake';
    await call('laptop_fib_civilduty', 3, 70);
    expect(newbie.civilduty).toBe(true);
    await call('laptop_fib_civilduty', 2, 70);
    expect(newbie).toMatchObject({ civilduty: false, civildutyActive: false, civildutyFirstName: null });
    expect(executed[0].params).toEqual([0, 700]);
    expect(texts(7)).toContain('Du wurdest aus dem Zivildienst entfernt.');
    await call('laptop_fib_civilduty', 2, 60);
    expect(texts(2)).toContain('Nur FIB-Mitglieder können zum Zivildienst hinzugefügt werden!');
    respond = (sql) => (sql.includes('`account_id` = ? AND `fractionID` = ?') ? [{ id: 990, firstname: 'Off', lastname: 'Line', civilduty: 0 }] : []);
    await call('laptop_fib_civilduty', 2, 999);
    expect(executed.at(-1)!.params).toEqual([1, 990, 3]);
    expect(texts(2)).toContain('Du hast Off Line zum Zivildienst hinzugefügt!');
  });

  it('kick: FIB setzt zusätzlich Zivildienst zurück', async () => {
    newbie.civilduty = true;
    await call('laptop_fib_kick', 1, 70);
    expect(newbie).toMatchObject({ fractionId: 0, civilduty: false });
    expect(executed.find((e) => e.sql.includes('SET `fractionID` = NULL'))!.sql).toContain('`civilduty_firstname` = NULL');
  });

  it('downrank: niedrigster Rang meldet, offline Rang 1 wird nicht 0 (BUG)', async () => {
    newbie.fracRank = 1;
    await call('laptop_fib_downrank', 1, 70);
    expect(texts(1)).toContain('Der Spieler ist bereits im niedrigsten Rang!');
    respond = (sql) => (sql.includes('`account_id` = ? AND `fractionID` = ?') ? [{ id: 990, fracRank: 1, firstname: 'Off', lastname: 'Line' }] : []);
    await call('laptop_fib_downrank', 1, 999);
    expect(executed).toHaveLength(0);
  });

  it('removeCrime (BUG): FIB.vue (characterId, paragraph_id, reason_id) → Akte mit Kategorie/Paragraph', async () => {
    // 12.12.2026: Auswahl per (Person, Kategorie, Paragraf), dann Archiv + Löschen per ID
    let sel: readonly unknown[] = [];
    respond = (sql, params) => (sql.includes('SELECT `id` FROM `character_crime`') ? ((sel = params), [{ id: 5 }]) : sql.includes('FROM `characters`') ? [{ firstname: 'Off', lastname: 'Line' }] : []);
    await call('laptop_fib_removeCrime', 1, 900, 12, 4);
    expect(sel).toEqual([900, 4, 12]);
    expect(executed.find((e) => e.sql.startsWith('DELETE FROM `character_crime`'))!.params).toEqual([5]);
  });

  it('prisonActive: Antwort laptop_fib_setPrisonActive, nur FIB', async () => {
    Object.assign(gang, { inPrison: true, prisonTime: 600 });
    await call('laptop_fib_prisonActive', 7);
    expect(lastData(7, 'laptop_fib_setPrisonActive')).toEqual([{ id: 0, name: 'Gang Test', time: 10 }]);
    await call('laptop_fib_prisonActive', 4);
    expect(to(4, 'laptop_fib_setPrisonActive')).toHaveLength(0);
  });
});

describe('Suspendierung', () => {
  const future = () => {
    const d = new Date(Date.now() + 2 * 86_400_000);
    const p = (n: number) => String(n).padStart(2, '0');
    return { iso: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 12:30`, de: `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} 12:30` };
  };

  it('getSuspend: nur FIB-Leitung, Antwort (characterId, "yyyy-MM-dd HH:mm")', async () => {
    await call('laptop_fib_getSuspend', 3, 400);
    expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
    cop.suspend = new Date(2099, 0, 2, 3, 4);
    await call('laptop_fib_getSuspend', 2, 400);
    expect(to(2, 'laptop_fib_setSuspendData').at(-1)!.args).toEqual([400, '2099-01-02 03:04']);
  });

  it('setSuspend: setzt online, beendet Dienst, DB parametrisiert, Refresh nur bei 3', async () => {
    const f = future();
    await call('laptop_fib_setSuspend', 2, 400, f.iso, 2);
    expect(cop.suspend).not.toBeNull();
    expect(cop.duty).toBe(false);
    expect(executed.map((e) => e.sql)).toContain('UPDATE `characters` SET `duty` = 0 WHERE `id` = ?');
    // 13.12.2026: zentraler Kern (fraction/suspension.ts) schreibt Grund/Aussteller mit
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `suspend` = ?, `suspend_reason` = ?'))!;
    expect([upd.params[0], upd.params[1], upd.params[2], upd.params.at(-1)]).toEqual([`${f.iso}:00`, null, 200, 400]);
    expect(texts(4)).toContain(`Du bist bis ${f.de} Uhr suspendiert und darfst keinen Dienst/Spezialdienst gehen.`);
    expect(texts(2)).toContain(`Suspendierung wurde bis ${f.de} gesetzt.`);
    expect(to(2, 'laptop_fib_setManageActive')).toHaveLength(0);
    await call('laptop_fib_setSuspend', 2, 400, '', 3);
    expect(cop.suspend).toBeNull();
    expect(texts(2)).toContain('Suspendierung wurde aufgehoben.');
    expect(to(2, 'laptop_fib_setManageActive')).toHaveLength(1);
  });

  it('Gesamtprüfung 13.12.2026: setSuspend-Aufheben ohne aktive Suspendierung → kein Protokoll, keine Mails', async () => {
    cop.suspend = null;
    await call('laptop_fib_setSuspend', 2, 400, '', 3);
    expect(texts(2)).toContain('Diese Person ist nicht suspendiert.');
    expect(texts(2)).not.toContain('Suspendierung wurde aufgehoben.');
    expect(executed.filter((e) => e.sql.includes('log_suspension') || e.sql.includes('character_emails'))).toHaveLength(0);
    expect(executed.filter((e) => e.sql.startsWith('UPDATE `characters` SET `suspend`'))).toHaveLength(0);
    expect(to(2, 'laptop_fib_setManageActive')).toHaveLength(1); // veraltete Anzeige auffrischen
  });

  it('setSuspend: Dienstwaffen bleiben im Dienstsatz, Zivilsatz wird ausgerüstet, Leitstelle/Client-Events (12.12.2026, Dupe)', async () => {
    const W = cop.weapons;
    for (const s of Object.values(W.sets)) s.clear();
    W.sets.normal.set('WEAPON_BAT', { ammo: 1 });
    W.active = new Map([['WEAPON_PISTOL', { ammo: 50 }]]); // Dienstsatz aktiv (cop.duty = true)
    cop.isLeitstelle = true;
    await call('laptop_fib_setSuspend', 2, 400, future().iso, 2);
    expect(cop.duty).toBe(false);
    expect([...W.sets.duty.keys()]).toEqual(['WEAPON_PISTOL']);
    expect([...W.sets.normal.keys()]).toEqual(['WEAPON_BAT']);
    expect([...W.active.keys()]).toEqual(['WEAPON_BAT']);
    expect(cop.isLeitstelle).toBe(false);
    expect(to(4, 'switch_weapon_duty').at(-1)!.args).toEqual([false]);
    for (const s of Object.values(W.sets)) s.clear();
    W.active = new Map();
  });

  it('setSuspend: Rechte, selbst, Rang, Gang/Zivilist (SICHERHEIT), Format, Vergangenheit', async () => {
    const f = future();
    await call('laptop_fib_setSuspend', 3, 400, f.iso, 2);
    expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_fib_setSuspend', 2, 200, f.iso, 3);
    expect(texts(2)).toContain('Du kannst dich nicht selbst suspendieren!');
    await call('laptop_fib_setSuspend', 2, 100, f.iso, 3);
    expect(texts(2)).toContain('Du kannst keine Person mit gleichem oder höherem Rang suspendieren!');
    await call('laptop_fib_setSuspend', 2, 600, f.iso, 3);
    await call('laptop_fib_setSuspend', 2, 500, f.iso, 3);
    expect(gang.suspend).toBeNull();
    expect(civ.suspend).toBeNull();
    await call('laptop_fib_setSuspend', 2, 12345, f.iso, 3);
    expect(texts(2)).toContain('Spieler nicht gefunden!');
    await call('laptop_fib_setSuspend', 2, 400, '31.02.2099 10:00', 2);
    expect(texts(2)).toContain('Ungültiges Datum/Zeit-Format!');
    await call('laptop_fib_setSuspend', 2, 400, '01.01.2000 10:00', 2);
    expect(texts(2)).toContain('Das Datum muss in der Zukunft liegen!');
    expect(executed).toHaveLength(0);
    await call('laptop_fib_setSuspend', 2, 400, f.de, 2);
    expect(cop.suspend).not.toBeNull();
  });

  it('parseSuspendDate: ISO, deutsch, ungültig', () => {
    expect(F.parseSuspendDate('2030-02-03 04:05')!.getTime()).toBe(new Date(2030, 1, 3, 4, 5).getTime());
    expect(F.parseSuspendDate('03.02.2030 04:05:06')!.getTime()).toBe(new Date(2030, 1, 3, 4, 5, 6).getTime());
    expect(F.parseSuspendDate('2030-13-01 00:00')).toBeNull();
    expect(F.parseSuspendDate('morgen')).toBeNull();
  });
});
