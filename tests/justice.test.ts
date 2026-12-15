import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** DOJ-Paket (V068, 13.12.2026): Kaution, Anwaltszulassung/Mandate, Durchsuchungsbeschlüsse (src/server/justice/*) */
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
  GetEntityCoords: () => [0, 0, 0],
  SetEntityCoords: () => undefined,
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  FreezeEntityPosition: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
let affected: (sql: string, params: readonly SqlParam[]) => number = () => 1;
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: affected(sql, params), insertId: 42 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let settings: typeof import('../src/server/core/server-settings');
let rights: typeof import('../src/server/fraction/member-rights');
let B: typeof import('../src/server/justice/bail');
let L: typeof import('../src/server/justice/lawyers');
let S: typeof import('../src/server/justice/search-warrants');
let R: typeof import('../src/server/justice/lawyer-registry');
let D: typeof import('../src/server/interaction/documents');
let houses: typeof import('../src/server/housing/houses');
let payment: typeof import('../src/server/economy/payment');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const sqlOf = (part: string) => executed.filter((e) => e.sql.includes(part));
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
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

let judge: Ch; // 1: DOJ Rang 8 (alle Standard-Mindestränge außer Zulassung)
let clerk: Ch; // 2: DOJ Rang 1
let cop: Ch; // 3: SAPD im Dienst
let agent: Ch; // 4: FIB im Dienst
let civ: Ch; // 5: Zivilist
let prisoner: Ch; // 6: Häftling
let chief: Ch; // 7: DOJ-Leitung Rang 10

const bailRow = (over: Row = {}): Row => ({
  id: 9,
  prisoner_character_id: 600,
  prisoner_name: 'Häftling Test',
  amount: 5000,
  reason: 'Ersttäter',
  status: 'open',
  set_by_name: 'Richter',
  created_at: '2026-12-13 10:00:00',
  paid_by_name: null,
  closed_at: null,
  closed_by_name: null,
  ...over,
});

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  settings = await import('../src/server/core/server-settings');
  rights = await import('../src/server/fraction/member-rights');
  houses = await import('../src/server/housing/houses');
  payment = await import('../src/server/economy/payment');
  B = await import('../src/server/justice/bail');
  L = await import('../src/server/justice/lawyers');
  S = await import('../src/server/justice/search-warrants');
  R = await import('../src/server/justice/lawyer-registry');
  D = await import('../src/server/interaction/documents');
  const app = await import('../src/server/justice/app');
  app.registerJustice();
  payment.registerPayment();
  judge = await mk(1, 'Judge');
  clerk = await mk(2, 'Clerk');
  cop = await mk(3, 'Cop');
  agent = await mk(4, 'Agent');
  civ = await mk(5, 'Civ');
  prisoner = await mk(6, 'Häftling');
  chief = await mk(7, 'Chief');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
  affected = () => 1;
  settings.resetSettingValues();
  rights.resetMemberRightsCache();
  B.resetBailState();
  L.resetLawyerState();
  R.resetLawyerLicenseCache();
  S.resetSearchWarrants();
  payment.clearPayments();
  const base = { aduty: false, specialduty: false, duty: true, moneyBank: 0, moneyHand: 0, inPrison: false, prisonTime: 0, dead: false, inHouseId: -1, inStorageId: -1 };
  Object.assign(judge, base, { fractionId: 6, fracRank: 8 });
  Object.assign(clerk, base, { fractionId: 6, fracRank: 1 });
  Object.assign(cop, base, { fractionId: 2, fracRank: 3 });
  Object.assign(agent, base, { fractionId: 3, fracRank: 3 });
  Object.assign(civ, base, { fractionId: 0, fracRank: 0, duty: false, moneyBank: 20_000 });
  Object.assign(prisoner, base, { fractionId: 0, fracRank: 0, duty: false, inPrison: true, prisonTime: 30 * 60 });
  Object.assign(chief, base, { fractionId: 6, fracRank: 10 });
});

describe('Rechte (Einzelrechte mit Mindestrang als Einstellung)', () => {
  it('DOJ-Standard: Kaution ab 4, Beschluss ab 6, Zulassung ab 10 – andere Fraktionen nie', async () => {
    expect(rights.implicitRight(judge, 'setBail')).toBe(true);
    expect(rights.implicitRight(judge, 'approveSearch')).toBe(true);
    expect(rights.implicitRight(judge, 'lawyerLicense')).toBe(false);
    expect(rights.implicitRight(chief, 'lawyerLicense')).toBe(true);
    expect(rights.implicitRight(clerk, 'setBail')).toBe(false);
    expect(rights.implicitRight(cop, 'setBail')).toBe(false);
    expect(rights.rightsForFraction(6).map((r) => r.key)).toEqual(expect.arrayContaining(['setBail', 'lawyerLicense', 'approveSearch']));
    expect(rights.rightsForFraction(2).map((r) => r.key)).not.toContain('approveSearch');
    await settings.setSetting(fakeDb as unknown as Queryable, 'doj.bailMinRank', 1, 1);
    expect(rights.implicitRight(clerk, 'setBail')).toBe(true);
  });
});

describe('Kaution festsetzen', () => {
  it('ohne Recht/außer Dienst abgelehnt, nichts geschrieben', async () => {
    expect(await B.setBail(clerk.player, 600, 1000, 'Grund')).toBe('Du bist dazu nicht berechtigt!');
    expect(await B.setBail(cop.player, 600, 1000, 'Grund')).toBe('Du bist dazu nicht berechtigt!');
    judge.duty = false;
    expect(await B.setBail(judge.player, 600, 1000, 'Grund')).toBe('Du bist dazu nicht berechtigt!');
    expect(executed).toHaveLength(0);
  });
  it('prüft Betrag, Grund, Haft und Mindest-Resthaft', async () => {
    expect(await B.setBail(judge.player, 600, 0, 'Grund')).toMatch(/zwischen 1 \$ und 100\.000 \$/);
    expect(await B.setBail(judge.player, 600, 100_001, 'Grund')).toMatch(/zwischen/);
    expect(await B.setBail(judge.player, 600, 1000, ' x ')).toBe('Bitte einen Grund angeben!');
    prisoner.inPrison = false;
    expect(await B.setBail(judge.player, 600, 1000, 'Grund')).toBe('Häftling Test ist nicht in Haft!');
    prisoner.inPrison = true;
    prisoner.prisonTime = 4 * 60;
    expect(await B.setBail(judge.player, 600, 1000, 'Grund')).toMatch(/kürzer als 5 Minuten/);
    expect(executed).toHaveLength(0);
  });
  it('legt die Kaution an, schreibt Aktenvermerk und informiert den Häftling', async () => {
    expect(await B.setBail(judge.player, 600, 5000.4, 'Ersttäter')).toBeNull();
    const ins = sqlOf('INSERT INTO `justice_bails`')[0]!;
    expect(ins.params).toEqual([600, 'Häftling Test', 5000, 'Ersttäter', judge.characterId, expect.stringContaining('Judge Test'), 0]); // Gesamtprüfung 13.12.2026: Einweisung 0
    expect(sqlOf('`character_lspd_information`')[0]!.params[1]).toMatch(/Kaution #42 über 5\.000 \$ festgesetzt/);
    expect(prisoner.pdInformation.note).toMatch(/Kaution #42/);
    expect(texts(6).join(' ')).toMatch(/\/kaution/);
  });
  it('nur eine offene Kaution je Häftling', async () => {
    respond = (sql) => (sql.includes("FROM `justice_bails` WHERE `prisoner_character_id`") ? [bailRow()] : []);
    expect(await B.setBail(judge.player, 600, 1000, 'Grund')).toMatch(/bereits eine offene Kaution/);
  });
});

describe('Kaution bezahlen', () => {
  const openBail = (sql: string): Row[] => (sql.includes('FROM `justice_bails` WHERE `id` = ?') ? [bailRow()] : []);
  const payWindow = (src: number) => JSON.parse(String(to(src, 'window_show').find((e) => e.args[0] === 'PaymentSelection')!.args[1])) as { transactionId: number; price: number };

  it('Dritter zahlt per Karte: Kaution geschlossen, Häftling entlassen, Anteil an die DOJ-Kasse', async () => {
    respond = openBail;
    expect(await B.payBail(civ, 9)).toBeNull();
    const win = payWindow(5);
    expect(win.price).toBe(5000);
    await call('paymentSelection_trigger', 5, 'card', win.transactionId);
    expect(civ.moneyBank).toBe(15_000);
    const upd = sqlOf("SET `status` = 'paid'")[0]!;
    expect(upd.params).toEqual([civ.characterId, 'Civ Test', 'card', 5000, 'Civ Test', 9]);
    expect(prisoner.inPrison).toBe(false);
    expect(prisoner.prisonTime).toBe(0);
    expect(sqlOf('UPDATE `fraction` SET `money` = ROUND(`money` + ?)')[0]!.params).toEqual([5000, 6]);
    expect(texts(6).join(' ')).toMatch(/hat deine Kaution bezahlt/);
  });
  it('Anteil an die DOJ-Kasse einstellbar (Rest verfällt)', async () => {
    await settings.setSetting(fakeDb as unknown as Queryable, 'doj.bailSharePercent', 40, 1);
    executed.length = 0;
    respond = openBail;
    await B.payBail(civ, 9);
    await call('paymentSelection_trigger', 5, 'card', payWindow(5).transactionId);
    expect(sqlOf('UPDATE `fraction` SET `money` = ROUND(`money` + ?)')[0]!.params).toEqual([2000, 6]);
  });
  it('schon bezahlt (Wettlauf): Geld wird erstattet, niemand entlassen', async () => {
    respond = openBail;
    affected = (sql) => (sql.includes("SET `status` = 'paid'") ? 0 : 1);
    await B.payBail(civ, 9);
    await call('paymentSelection_trigger', 5, 'card', payWindow(5).transactionId);
    expect(civ.moneyBank).toBe(20_000);
    expect(prisoner.inPrison).toBe(true);
    expect(sqlOf('UPDATE `fraction`')).toHaveLength(0);
  });
  it('Häftling inzwischen entlassen: Kaution verfällt, kein Zahlungsfenster', async () => {
    respond = openBail;
    prisoner.inPrison = false;
    expect(await B.payBail(civ, 9)).toMatch(/nicht mehr in Haft/);
    expect(sqlOf("SET `status` = 'void'")).toHaveLength(1);
    expect(to(5, 'window_show')).toHaveLength(0);
  });
  it('/kaution: Häftling zahlt seine eigene Kaution bar', async () => {
    prisoner.moneyHand = 6000;
    respond = (sql) => (sql.includes('FROM `justice_bails`') ? [bailRow()] : []);
    expect(await B.payOwnBail(prisoner)).toBeNull();
    await call('paymentSelection_trigger', 6, 'cash', payWindow(6).transactionId);
    expect(prisoner.moneyHand).toBe(1000);
    expect(prisoner.inPrison).toBe(false);
  });
  it('offline-Häftling: Resthaft in der DB auf 0 (Entlassung beim Einloggen)', async () => {
    respond = (sql) => {
      if (sql.includes('FROM `justice_bails` WHERE `id` = ?')) return [bailRow({ prisoner_character_id: 999, prisoner_name: 'Weg Weg' })];
      if (sql.includes('`inPrison`, `prisonTime` FROM `characters`')) return [{ firstname: 'Weg', lastname: 'Weg', inPrison: 1, prisonTime: 1200 }];
      return [];
    };
    await B.payBail(civ, 9);
    await call('paymentSelection_trigger', 5, 'card', payWindow(5).transactionId);
    expect(sqlOf('UPDATE `characters` SET `prisonTime` = 0')[0]!.params).toEqual([999]);
  });
});

describe('Gesamtprüfung 13.12.2026: Kaution je Haft, Zahlungssperre, Entlassung beim Login', () => {
  const payWindow = (src: number) => JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number };
  /** Häftling 600 aktuell in Einweisung `stint`; Kaution #9 gehört zu `bailStint` */
  const world = (stint: number, bailStint: number | null) => (sql: string): Row[] => {
    if (sql.includes('SELECT `prisonStint` FROM `characters`')) return [{ prisonStint: stint }];
    if (sql.includes('FROM `justice_bails` WHERE `id` = ?')) return [bailRow({ prison_stint: bailStint })];
    if (sql.includes('FROM `justice_bails` WHERE `prisoner_character_id` = ? AND `status`')) return [bailRow({ prison_stint: bailStint })];
    return [];
  };

  it('alte Kaution einer früheren Haft: nicht bezahlbar, verfällt, /kaution findet sie nicht', async () => {
    respond = world(2, 1);
    expect(await B.payBail(civ, 9)).toMatch(/früheren Haft/);
    expect(to(5, 'window_show')).toHaveLength(0);
    expect(sqlOf("SET `status` = 'void'")[0]!.params).toEqual(['System (andere Haft)', 9]);
    executed.length = 0;
    expect(await B.payOwnBail(prisoner)).toBe('Für dich ist keine Kaution festgesetzt.');
    expect(sqlOf("SET `status` = 'void'")).toHaveLength(1);
    expect(prisoner.inPrison).toBe(true);
  });
  it('Bestandskaution (prison_stint NULL) gilt für Einweisung 0 weiter', async () => {
    respond = world(0, null);
    expect(await B.payBail(civ, 9)).toBeNull();
    expect(to(5, 'window_show')).toHaveLength(1);
  });
  it('Einweisung zwischen Fenster und Zahlung: Zahlung wird erstattet, niemand entlassen', async () => {
    respond = world(1, 1);
    await B.payBail(civ, 9);
    respond = world(2, 1);
    await call('paymentSelection_trigger', 5, 'card', payWindow(5).transactionId);
    expect(civ.moneyBank).toBe(20_000);
    expect(prisoner.inPrison).toBe(true);
    expect(sqlOf("SET `status` = 'paid'")).toHaveLength(0);
  });
  it('alte offene Zeile blockiert keine neue Kaution; neue Kaution speichert die aktuelle Einweisung', async () => {
    respond = world(3, 1);
    expect(await B.setBail(judge.player, 600, 2000, 'Neue Tat')).toBeNull();
    expect(sqlOf("SET `status` = 'void'")[0]!.params).toEqual(['System (andere Haft)', 9]);
    expect(sqlOf('INSERT INTO `justice_bails`')[0]!.params.at(-1)).toBe(3);
  });
  it('Entlassung (Haft abgesessen) und neue Einweisung setzen offene Kautionen sofort auf „void“', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    const prison = await import('../src/server/fraction/prison');
    respond = (sql) => (sql.includes("SELECT `id` FROM `justice_bails` WHERE `prisoner_character_id` = ? AND `status` = 'open'") ? [{ id: 9 }] : []);
    prisoner.prisonTime = 1;
    prison.prisonTick(prisoner, 1);
    expect(prisoner.inPrison).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(sqlOf("SET `status` = 'void'")[0]!.params).toEqual(['System (bereits entlassen)', 9]);
    executed.length = 0;
    await hooks.prisonerJailed.run(cop.player, prisoner.player);
    expect(sqlOf("SET `status` = 'void'")[0]!.params).toEqual(['System (neue Haft)', 9]);
  });
  it('Zahlungssperre: an die Zahlung gekoppelt (verdrängt → frei), Häftling nie ausgesperrt, höchstens 2 min', async () => {
    respond = world(0, 0);
    expect(await B.payBail(civ, 9)).toBeNull();
    expect(await B.payBail(agent, 9)).toMatch(/gerade von jemandem bezahlt/);
    // der Häftling selbst kann trotzdem zahlen
    expect(await B.payOwnBail(prisoner)).toBeNull();
    expect(to(6, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(1);
    expect(await B.payBail(agent, 9)).toMatch(/gerade von jemandem bezahlt/); // Dritte weiter gesperrt
    // Häftling zahlt: Kaution geschlossen, das ältere Fenster des Dritten wird bei Bestätigung erstattet (atomar)
    prisoner.moneyHand = 6000;
    await call('paymentSelection_trigger', 6, 'cash', payWindow(6).transactionId);
    expect(prisoner.inPrison).toBe(false);
  });
  it('Zahlungssperre: Verdrängen durch neuere Zahlung und Ablauf nach 2 min geben frei', async () => {
    respond = world(0, 0);
    expect(await B.payBail(civ, 9)).toBeNull();
    expect(await B.payBail(agent, 9)).toMatch(/gerade von jemandem bezahlt/);
    payment.requestPayment(civ, 'Laden', 'Wasser', 5, () => undefined); // ESC ohne „cancel“ + neue Zahlung verdrängt die alte
    expect(await B.payBail(agent, 9)).toBeNull();
    // Ablauf: Fenster des Agenten bleibt offen (ESC), nach 2 min darf ein Dritter
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + B.PAY_LOCK_MS + 1000;
      expect(await B.payBail(cop, 9)).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });
  it('Charakter geladen, aber noch nicht online (Login): Resthaft auch im Speicher 0', async () => {
    prisoner.online = false;
    try {
      respond = (sql) => {
        if (sql.includes('FROM `justice_bails` WHERE `id` = ?')) return [bailRow()];
        if (sql.includes('`inPrison`, `prisonTime` FROM `characters`')) return [{ firstname: 'Häftling', lastname: 'Test', prisonStint: 0, inPrison: 1, prisonTime: 1800 }];
        return [];
      };
      await B.payBail(civ, 9);
      await call('paymentSelection_trigger', 5, 'card', payWindow(5).transactionId);
      await new Promise((r) => setTimeout(r, 0));
      expect(sqlOf('UPDATE `characters` SET `prisonTime` = 0')[0]!.params).toEqual([600]);
      expect(prisoner.prisonTime).toBe(0);
    } finally {
      prisoner.online = true;
    }
  });
});

describe('Anwaltszulassung und Mandate', () => {
  it('nur DOJ-Leitung (Standard) erteilt; Befristung geprüft', async () => {
    expect(await L.grantLicense(judge.player, 500, 0)).toBe('Du bist dazu nicht berechtigt!');
    expect(await L.grantLicense(chief.player, 500, 91)).toMatch(/zwischen 0 \(unbefristet\) und 90/);
    expect(executed).toHaveLength(0);
  });
  it('erteilt (auch an Zivilisten) mit Mail; doppelte Zulassung abgelehnt', async () => {
    expect(await L.grantLicense(chief.player, civ.characterId, 30)).toBeNull();
    const ins = sqlOf('INSERT INTO `justice_lawyer_licenses`')[0]!;
    expect(ins.params[0]).toBe(civ.characterId);
    expect(ins.params[1]).toBe('Civ Test');
    expect(ins.params[5]).not.toBeNull();
    expect(sqlOf('INSERT INTO `character_emails`')).toHaveLength(1);
    respond = (sql) => (sql.includes('FROM `justice_lawyer_licenses` WHERE `character_id`') ? [{ id: 1, character_id: civ.characterId, character_name: 'Civ Test' }] : []);
    expect(await L.grantLicense(chief.player, civ.characterId, 0)).toMatch(/bereits als Anwalt zugelassen/);
  });
  const licensed = (sql: string): Row[] =>
    sql.includes('FROM `justice_lawyer_licenses` WHERE `character_id`') ? [{ id: 3, character_id: civ.characterId, character_name: 'Civ Test', issued_by_name: 'Chief', issued_at: '2026-12-13 10:00:00', expires_at: null, revoked_at: null }] : [];

  // Betreiberentscheidung 15.12.2026: „Anwaltsausweis zeigen“ entfernt – die Zulassung steht mit Gültigkeit unter „Lizenzen“
  // (X-Menü, documents.ts licensesJson – geprüft im Block „Zulassung unter Lizenzen“ weiter unten)
  it('kein Anwaltsausweis mehr: Ereignis nicht registriert, keine Funktion, kein Knopf, keine Client-Weiterleitung', async () => {
    const { readFileSync } = await import('node:fs');
    expect(handlers.has('laptop_justice_showLicense')).toBe(false);
    expect('showLawyerId' in L).toBe(false);
    expect('lawyerIdJson' in L).toBe(false);
    const vue = readFileSync('ui/src/components/window/laptopApps/JUSTICE.vue', 'utf8');
    expect(vue).not.toContain('laptop_justice_showLicense');
    expect(vue).not.toMatch(/>[^<]*Anwaltsausweis zeigen[^<]*</); // nur noch im Kommentar erwähnt
    expect(vue).toContain('X-Menü „Lizenzen zeigen“');
    // statisch gelesen: Client-Module nur unter tests/client/ importieren
    const client = readFileSync('src/client/modules/laptop.ts', 'utf8');
    const actions = /JUSTICE_ACTIONS[^=]*=\s*\[([^\]]*)\]/.exec(client)![1]!;
    const live = actions.replace(/\/\/.*$/gm, ''); // Kommentarzeilen (Begründung der Entfernung) ausnehmen
    expect(live).toContain("'open'");
    expect(live).not.toContain("'showLicense'");
    const licVue = readFileSync('ui/src/components/hud/Licenses.vue', 'utf8');
    expect(licVue).toContain('Gültig bis {{ licenses.lawyerUntil }}');
    expect(licVue).toContain('Gültig (unbefristet)');
  });
  it('Mandat: Anfrage per Ja/Nein, Zustimmung legt Mandat an, Akteneinsicht nur mit Mandat', async () => {
    respond = licensed;
    expect(await L.clientFile(civ.player, prisoner.characterId)).toBeNull();
    expect(texts(5).join(' ')).toMatch(/Ohne laufendes Mandat/);
    expect(await L.requestMandate(civ.player, prisoner.characterId)).toBeNull();
    const yes = JSON.parse(String(to(6, 'hud_show').find((e) => e.args[0] === 'YesNo')!.args[1]));
    expect(yes).toMatchObject({ function: 'yesNo_lawyerMandate', id: civ.characterId });
    await call('yesNo_lawyerMandate', 6, civ.characterId, 1);
    const ins = sqlOf('INSERT INTO `justice_mandates`')[0]!;
    expect(ins.params.slice(0, 4)).toEqual([civ.characterId, 'Civ Test', prisoner.characterId, 'Häftling Test']);
    // ohne Anfrage keine zweite Annahme (Erwartung verbraucht)
    executed.length = 0;
    await call('yesNo_lawyerMandate', 6, civ.characterId, 1);
    expect(sqlOf('INSERT INTO `justice_mandates`')).toHaveLength(0);
  });
  it('ohne Zulassung keine Mandatsanfrage', async () => {
    expect(await L.requestMandate(civ.player, prisoner.characterId)).toMatch(/keine gültige Anwaltszulassung/);
    expect(to(6, 'hud_show')).toHaveLength(0);
  });
  it('Akteneinsicht blendet interne Polizeidaten aus', async () => {
    respond = (sql) => {
      const l = licensed(sql);
      if (l.length) return l;
      if (sql.includes('FROM `justice_mandates` WHERE `lawyer_character_id` = ? AND `client_character_id`')) return [{ id: 1 }];
      return [];
    };
    prisoner.pdInformation.note = 'GEHEIM';
    const file = await L.clientFile(civ.player, prisoner.characterId);
    expect(file).toMatchObject({ name: 'Häftling Test' });
    expect(JSON.stringify(file)).not.toContain('GEHEIM');
  });
  it('Entziehen beendet Mandate und schreibt Mail', async () => {
    respond = (sql) => (sql.includes('FROM `justice_lawyer_licenses` WHERE `id`') ? [{ id: 3, character_id: civ.characterId, character_name: 'Civ Test' }] : []);
    expect(await L.revokeLicense(chief.player, 3, 'Missbrauch')).toBeNull();
    expect(sqlOf('UPDATE `justice_mandates` SET `ended_at`')).toHaveLength(1);
    expect(sqlOf('INSERT INTO `character_emails`')).toHaveLength(1);
  });
});

/** 14.12.2026 Betreiberwunsch: Anwaltszulassung unter „Lizenzen“ (Speicher lawyer-registry.ts, Dokument, Mandantenakte) */
describe('Anwaltszulassung unter Lizenzen', () => {
  const lic = (json: string) => JSON.parse(json) as Record<string, unknown>;
  it('Speicher: Erteilen merkt, Entziehen vergisst (nur dieselbe Zulassung)', async () => {
    const now = new Date(2026, 11, 14, 12, 0, 0);
    expect(await L.grantLicense(chief.player, civ.characterId, 30, now)).toBeNull();
    // insertId 42 (fakeDb), Ablauf now + 30 Tage
    expect(R.cachedLawyerLicense(civ.characterId, now)).toEqual({ id: 42, number: 'SA-00042', expiresAt: new Date(2027, 0, 13, 12, 0, 0) });
    expect(R.cachedLawyerLicense(civ.characterId, new Date(2027, 0, 13, 12, 0, 0))).toBeNull(); // abgelaufen → entfernt
    expect(R.cachedLawyerLicense(civ.characterId, now)).toBeNull();

    R.rememberLawyerLicense(civ.characterId, 42, null);
    respond = (sql) => (sql.includes('FROM `justice_lawyer_licenses` WHERE `id`') ? [{ id: 3, character_id: civ.characterId, character_name: 'Civ Test' }] : []);
    expect(await L.revokeLicense(chief.player, 3, '')).toBeNull();
    expect(R.cachedLawyerLicense(civ.characterId)).not.toBeNull(); // andere (neuere) Zulassung bleibt
    respond = (sql) => (sql.includes('FROM `justice_lawyer_licenses` WHERE `id`') ? [{ id: 42, character_id: civ.characterId, character_name: 'Civ Test' }] : []);
    expect(await L.revokeLicense(chief.player, 42, '')).toBeNull();
    expect(R.cachedLawyerLicense(civ.characterId)).toBeNull();
  });
  it('Entziehen ohne Wirkung (bereits entzogen) lässt den Speicher unverändert', async () => {
    R.rememberLawyerLicense(civ.characterId, 42, null);
    respond = (sql) => (sql.includes('FROM `justice_lawyer_licenses` WHERE `id`') ? [{ id: 42, character_id: civ.characterId, character_name: 'Civ Test' }] : []);
    affected = () => 0;
    expect(await L.revokeLicense(chief.player, 42, '')).toMatch(/bereits entzogen/);
    expect(R.cachedLawyerLicense(civ.characterId)).not.toBeNull();
  });
  it('activeLicenseOf gleicht den Speicher mit der DB ab', async () => {
    respond = (sql) =>
      sql.includes('FROM `justice_lawyer_licenses` WHERE `character_id`')
        ? [{ id: 5, character_id: civ.characterId, character_name: 'Civ Test', issued_at: '2026-12-13 10:00:00', expires_at: '2999-01-14 18:30:00', revoked_at: null }]
        : [];
    await L.activeLicenseOf(civ.characterId);
    expect(R.cachedLawyerLicense(civ.characterId)).toEqual({ id: 5, number: 'SA-00005', expiresAt: new Date(2999, 0, 14, 18, 30, 0) });
    respond = () => [];
    await L.activeLicenseOf(civ.characterId);
    expect(R.cachedLawyerLicense(civ.characterId)).toBeNull();
  });
  it('Start: lädt nur gültige Zulassungen (SQL-Filter), neueste je Person gewinnt', async () => {
    let sql = '';
    const q = {
      query: async (s: string) => {
        sql = s;
        return [
          { id: 1, character_id: 500, expires_at: null },
          { id: 4, character_id: 500, expires_at: '2999-01-01 00:00:00' },
          { id: 2, character_id: 700, expires_at: null },
        ];
      },
      execute: async () => ({ affectedRows: 0, insertId: 0 }),
    };
    expect(await R.loadLawyerLicenses(q as unknown as Queryable)).toBe(2);
    expect(sql).toContain('`revoked_at` IS NULL AND (`expires_at` IS NULL OR `expires_at` > NOW())');
    expect(R.cachedLawyerLicense(500)!.id).toBe(4);
    expect(R.cachedLawyerLicense(700)).toMatchObject({ id: 2, expiresAt: null });
  });
  it('Lizenzen-Dokument: mit/ohne Zulassung, befristet/unbefristet', () => {
    expect(lic(D.licensesJson(civ))).toMatchObject({ name: 'Civ Test', lawyer: false, lawyerUntil: null });
    R.rememberLawyerLicense(civ.characterId, 3, null);
    expect(lic(D.licensesJson(civ))).toMatchObject({ lawyer: true, lawyerUntil: null });
    R.rememberLawyerLicense(civ.characterId, 3, new Date(2999, 0, 14, 18, 30));
    expect(lic(D.licensesJson(civ))).toMatchObject({ lawyer: true, lawyerUntil: '14.01.2999' });
    R.rememberLawyerLicense(civ.characterId, 3, new Date(2000, 0, 1));
    expect(lic(D.licensesJson(civ))).toMatchObject({ lawyer: false, lawyerUntil: null });
  });
  it('Lizenzen-Dokument: Zivildienst zeigt Tarndaten ohne Zulassung, Staatsdienst die echte (Name „Unbekannt“)', () => {
    R.rememberLawyerLicense(judge.characterId, 8, null);
    try {
      judge.civildutyActive = true;
      expect(lic(D.licensesJson(judge))).toMatchObject({ name: 'Unbekannt', lawyer: false, lawyerUntil: null });
      judge.civildutyActive = false;
      expect(lic(D.licensesJson(judge))).toMatchObject({ name: 'Unbekannt', lawyer: true, lawyerUntil: null }); // DOJ im Dienst
    } finally {
      judge.civildutyActive = false;
    }
  });
  it('Mandantenakte listet die Anwaltszulassung mit Gültigkeit', async () => {
    R.rememberLawyerLicense(prisoner.characterId, 9, new Date(2999, 0, 14, 18, 30));
    respond = (sql) => {
      if (sql.includes('FROM `justice_lawyer_licenses` WHERE `character_id`'))
        return [{ id: 3, character_id: civ.characterId, character_name: 'Civ Test', issued_by_name: 'Chief', issued_at: '2026-12-13 10:00:00', expires_at: null, revoked_at: null }];
      if (sql.includes('FROM `justice_mandates` WHERE `lawyer_character_id` = ? AND `client_character_id`')) return [{ id: 1 }];
      return [];
    };
    const file = (await L.clientFile(civ.player, prisoner.characterId)) as { licenses: { name: string; has: boolean; until: string | null }[] };
    expect(file.licenses.at(-1)).toEqual({ name: 'Anwaltszulassung', has: true, ban: null, until: 'bis 14.01.2999 18:30' });
    expect(file.licenses[0]!.until).toBeNull();
  });
});

describe('Durchsuchungsbeschlüsse', () => {
  const house = () =>
    houses.newHouse({ id: 77, x: 0, y: 0, z: 0, price: 1000, rent: 0, renterLimit: 0, buildingLevel: 0, interior: 1, ownerCharacterID: prisoner.characterId, sold: 1, open: 0 });
  beforeEach(() => {
    houses.setHouses([house()], [{ id: 1, name: 'Haus', x: 10, y: 10, z: 10, r: 0, ipl: '' }]);
  });
  it('Antrag nur SAPD/FIB im Dienst; Ziel und Begründung geprüft', async () => {
    expect(await S.requestWarrant(civ.player, 'house', '77', 'Drogenlager vermutet')).toBe('Du bist dazu nicht berechtigt!');
    expect(await S.requestWarrant(judge.player, 'house', '77', 'Drogenlager vermutet')).toBe('Du bist dazu nicht berechtigt!');
    expect(await S.requestWarrant(cop.player, 'boot', '77', 'Drogenlager vermutet')).toMatch(/Art des Ziels/);
    expect(await S.requestWarrant(cop.player, 'house', '77', 'kurz')).toMatch(/mindestens 10 Zeichen/);
    expect(await S.requestWarrant(cop.player, 'house', '78', 'Drogenlager vermutet')).toBe('Haus 78 gibt es nicht!');
    expect(await S.requestWarrant(cop.player, 'vehicle', 'AB 123', 'Drogenlager vermutet')).toMatch(/Kein Fahrzeug/);
    expect(sqlOf('INSERT INTO `justice_search_warrants`')).toHaveLength(0);
  });
  it('Antrag anlegen, DOJ informiert; doppelter Antrag abgelehnt', async () => {
    expect(await S.requestWarrant(agent.player, 'house', '77', 'Drogenlager vermutet')).toBeNull();
    const ins = sqlOf('INSERT INTO `justice_search_warrants`')[0]!;
    expect(ins.params).toEqual(['house', 77, 'Haus 77', prisoner.characterId, 'Drogenlager vermutet', agent.characterId, expect.stringContaining('Agent Test'), 3]);
    expect(texts(1).join(' ')).toMatch(/Neuer Antrag auf Durchsuchungsbeschluss #42/);
    respond = (sql) => (sql.includes("`status` = 'pending' AND `requested_at`") ? [{ id: 42, status: 'pending' }] : []);
    expect(await S.requestWarrant(cop.player, 'house', '77', 'Drogenlager vermutet')).toMatch(/bereits einen offenen Antrag/);
  });
  it('Fahrzeug per Kennzeichen', async () => {
    respond = (sql) => (sql.includes('FROM `character_vehicles`') ? [{ id: 555, ownerCharacterID: 600, numberPlate: 'AB 123' }] : []);
    expect(await S.requestWarrant(cop.player, 'vehicle', ' ab 123 ', 'Waffen im Kofferraum gesehen')).toBeNull();
    expect(sqlOf('INSERT INTO `justice_search_warrants`')[0]!.params.slice(0, 4)).toEqual(['vehicle', 555, 'Fahrzeug AB 123', 600]);
  });
  const pendingRow = (over: Row = {}): Row => ({
    id: 42,
    target_kind: 'house',
    target_id: 77,
    target_label: 'Haus 77',
    owner_character_id: prisoner.characterId,
    reason: 'Drogen',
    status: 'pending',
    requested_by_character_id: cop.characterId,
    requested_by_name: 'Cop',
    requested_at: new Date(),
    ...over,
  });
  it('Entscheidung nur DOJ mit Recht; Ablehnung braucht Begründung', async () => {
    respond = (sql) => (sql.includes('FROM `justice_search_warrants` WHERE `id`') ? [pendingRow()] : []);
    expect(await S.decideWarrant(clerk.player, 42, true, '')).toBe('Du bist dazu nicht berechtigt!');
    expect(await S.decideWarrant(cop.player, 42, true, '')).toBe('Du bist dazu nicht berechtigt!');
    expect(await S.decideWarrant(judge.player, 42, false, '')).toMatch(/begründen/);
    expect(await S.decideWarrant(judge.player, 42, false, 'zu dünn')).toBeNull();
    expect(S.activeWarrant('house', 77)).toBeUndefined();
    expect(texts(3).join(' ')).toMatch(/abgelehnt: zu dünn/);
  });
  it('verfallener Antrag kann nicht mehr genehmigt werden', async () => {
    respond = (sql) => (sql.includes('FROM `justice_search_warrants` WHERE `id`') ? [pendingRow({ requested_at: new Date(Date.now() - 25 * 3_600_000) })] : []);
    expect(await S.decideWarrant(judge.player, 42, true, '')).toMatch(/nicht mehr offen/);
  });
  it('genehmigt: Polizei im Dienst betritt das abgeschlossene Haus und öffnet das Hauslager; Zivilist/außer Dienst nicht', async () => {
    respond = (sql) => (sql.includes('FROM `justice_search_warrants` WHERE `id`') ? [pendingRow()] : []);
    const now = new Date();
    expect(await S.decideWarrant(judge.player, 42, true, '', now)).toBeNull();
    const until = sqlOf("UPDATE `justice_search_warrants` SET `status` = ?")[0]!.params[5] as string;
    expect(new Date(until.replace(' ', 'T')).getTime() - now.getTime()).toBeGreaterThanOrEqual(120 * 60_000 - 1000);
    expect(S.warrantAccess(cop, 'house', 77)).toBeDefined();
    expect(S.warrantAccess(civ, 'house', 77)).toBeUndefined();
    expect(S.warrantAccess(judge, 'house', 77)).toBeUndefined();
    cop.duty = false;
    expect(S.warrantAccess(cop, 'house', 77)).toBeUndefined();
    cop.duty = true;

    executed.length = 0;
    houses.enterHouse(civ.player, civ, 77);
    expect(civ.inHouseId).toBe(-1);
    expect(texts(5).join(' ')).toMatch(/Abgeschlossen/);
    houses.enterHouse(cop.player, cop, 77);
    expect(cop.inHouseId).toBe(77);
    await new Promise((r) => setTimeout(r, 0));
    expect(sqlOf('INSERT INTO `justice_search_log`')[0]!.params.slice(3)).toEqual(['enter', null, null, null, 'Haus']);
    // Eigentümer-Mail beim ersten Zugriff
    expect(sqlOf('`owner_notified` = 1')).toHaveLength(1);
    expect(sqlOf('INSERT INTO `character_emails`')[0]!.params[0]).toBe(prisoner.characterId);
  });
  it('Entnahme aus durchsuchtem Lager wird protokolliert, fremde Lager nicht', async () => {
    respond = (sql) => (sql.includes('FROM `justice_search_warrants` WHERE `id`') ? [pendingRow({ target_kind: 'vehicle', target_id: 555, target_label: 'Fahrzeug AB 123' })] : []);
    await S.decideWarrant(judge.player, 42, true, '');
    executed.length = 0;
    S.onItemMoved(cop.player, 2, 0, 5, 3, 555);
    S.onItemMoved(cop.player, 2, 0, 5, 3, 556);
    S.onItemMoved(civ.player, 2, 0, 5, 3, 555);
    await new Promise((r) => setTimeout(r, 0));
    const logs = sqlOf('INSERT INTO `justice_search_log`');
    expect(logs).toHaveLength(1);
    expect(logs[0]!.params[3]).toBe('seize');
    expect(logs[0]!.params[6]).toBe(3);
    expect(logs[0]!.params[7]).toBe('Kofferraum');
  });
  it('nach Ablauf: Abschlussmail mit Aufstellung nur bei tatsächlicher Durchsuchung', async () => {
    respond = (sql) => {
      if (sql.includes('`summary_sent` = 0 AND `valid_until` <= NOW()'))
        return [
          { id: 1, target_label: 'Haus 77', owner_character_id: 600, owner_notified: 1 },
          { id: 2, target_label: 'Haus 78', owner_character_id: 600, owner_notified: 0 },
        ];
      if (sql.includes('FROM `justice_search_log`')) return [{ item_name: 'Kokain', total: 4 }];
      return [];
    };
    expect(await S.sendDueSummaries()).toBe(1);
    const mails = sqlOf('INSERT INTO `character_emails`');
    expect(mails).toHaveLength(1);
    expect(String(mails[0]!.params[3])).toContain('4x Kokain');
  });
});
