import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';
import { legacySha1 } from '../src/server/core/password';
import { md5 } from '../src/shared/md5';

/**
 * Charakteranlage im Spiel (13.12.2026, Folge ADR-036): Validierung, Obergrenze account.maxCharacters, Doppelanlage,
 * Transaktion, Startwerte und Übergang in den Creator – mit nachgebildeten FiveM-Globals und zustandsbehafteter DB.
 * Ersetzt keinen Test auf einem echten FXServer.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const buckets = new Map<string, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: () => [10, 20, 30],
  SetEntityCoords: () => undefined,
  SetEntityHeading: () => undefined,
  GetEntityHeading: () => 0,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetEntityHealth: () => 200,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(src, b),
  GetPlayerRoutingBucket: (src: string) => buckets.get(src) ?? 0,
  Player: () => ({ state: { set: () => undefined } }),
  getPlayerIdentifiers: (src: string) => [`license2:lic${src}`, `discord:2000000000000000${String(src).padStart(3, '0')}`],
  getPlayerTokens: () => ['4:tok'],
  DropPlayer: () => undefined,
  SetPlayerModel: () => undefined,
  source: 0,
});

const PW = md5('geheim');
interface Acc {
  id: number;
  username: string;
  password: string;
  password_v2: null;
  adminLevel: number;
  banned: number;
  timeban: null;
  fivem_license: string | null;
  maxCharacters: number;
}
const accounts: Acc[] = [
  { id: 20, username: 'Leer', password: legacySha1(PW), password_v2: null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null, maxCharacters: 1 },
  { id: 21, username: 'Zwei', password: legacySha1(PW), password_v2: null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null, maxCharacters: 2 },
  { id: 22, username: 'Voll', password: legacySha1(PW), password_v2: null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null, maxCharacters: 1 },
];
const chars: Row[] = [];
let nextId = 100;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const lockLog: string[] = [];
let inTx = false;
let failInsert = false;
/** Gesamtprüfung 13.12.2026: Laden des Charakters scheitern lassen (Zeile fehlt) */
let hideCharacterRow = false;

function seed(): void {
  chars.length = 0;
  chars.push({ id: 50, account_id: 22, amount: 0, firstname: 'Max', lastname: 'Mustermann', created: 1, gender: 1, moneyHand: 2500, moneyBank: 6500, level: 1, exp: 0 });
}
seed();

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FOR UPDATE')) lockLog.push(`${inTx ? 'tx' : 'notx'}:${sql.slice(0, 40)}`);
    if (sql.includes('SELECT `maxCharacters` FROM `account`')) {
      const a = accounts.find((x) => x.id === p[0]);
      return a ? [{ maxCharacters: a.maxCharacters }] : [];
    }
    if (sql.includes('FROM `account` WHERE `username`')) return accounts.filter((a) => a.username === p[0]).map((a) => ({ ...a }));
    if (sql.includes('FROM `account` WHERE `fivem_license`')) return accounts.filter((a) => a.fivem_license === p[0]).map((a) => ({ ...a }));
    if (sql.includes('FROM `account` WHERE `id`')) return [{ adminJail: 0 }];
    if (sql.includes('COUNT(*) AS `n` FROM `characters`')) return [{ n: chars.filter((c) => c.account_id === p[0]).length }];
    if (sql.includes('MAX(`amount`)')) {
      const own = chars.filter((c) => c.account_id === p[0]);
      return [{ next: own.length ? Math.max(...own.map((c) => Number(c.amount))) + 1 : 0 }];
    }
    if (sql.includes('WHERE `firstname` = ? AND `lastname` = ?')) {
      const lc = (v: unknown) => String(v).toLowerCase();
      return chars.filter((c) => lc(c.firstname) === lc(p[0]) && lc(c.lastname) === lc(p[1])).map((c) => ({ id: c.id }));
    }
    if (sql.includes('FROM `characters` WHERE `account_id`')) return chars.filter((c) => c.account_id === p[0]).map((c) => ({ ...c }));
    if (sql.startsWith('SELECT * FROM `characters`')) return hideCharacterRow ? [] : chars.filter((c) => c.id === p[0]).map((c) => ({ ...c }));
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `characters`')) {
      if (failInsert) throw new Error('DB weg');
      // Spaltenstandard wie SHOW CREATE TABLE characters (moneyHand 2500, moneyBank 6500, created 0 …)
      const id = nextId++;
      chars.push({ id, account_id: params[0], amount: params[1], birthDate: params[2], firstname: params[3], lastname: params[4], gender: params[5], created: 0, moneyHand: 2500, moneyBank: 6500, level: 1, exp: 0 });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('UPDATE `account` SET `fivem_license`')) {
      const a = accounts.find((x) => x.id === params[1]);
      if (a) a.fivem_license = String(params[0]);
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    // Nachbildung: bei Fehler wird alles innerhalb der Transaktion verworfen
    const snapshot = chars.length;
    const execBefore = executed.length;
    inTx = true;
    try {
      return await fn(fakeDb);
    } catch (e) {
      chars.length = snapshot;
      executed.length = execBefore;
      throw e;
    } finally {
      inTx = false;
    }
  },
};

const tdb = fakeDb as unknown as import('../src/server/auth/registration').Transactional;

const joined = new Set<number>();
async function fire(name: string, src: number, ...args: unknown[]): Promise<void> {
  if (!joined.has(src)) {
    joined.add(src);
    players.get(src);
  }
  // Gesamtprüfung 13.12.2026: login_sendInformation gilt nur nach dem Login-Fenster (loginMode link/choose) – nachstellen
  if (name === 'login_sendInformation' && !players.get(src).data.has('loginMode')) players.get(src).data.set('loginMode', 'choose');
  g.source = src;
  await Promise.all((handlers.get(name) ?? []).map((h) => h(...args)));
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

let create: typeof import('../src/server/character/create');
let players: typeof import('../src/server/core/player').players;
let characters: typeof import('../src/server/character/character').characters;
let settings: typeof import('../src/server/core/server-settings');

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  create = await import('../src/server/character/create');
  settings = await import('../src/server/core/server-settings');
  ({ players } = await import('../src/server/core/player'));
  ({ characters } = await import('../src/server/character/character'));
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', weight: 0.5 },
    { itemID: 5, name: 'Handy', weight: 0.5 },
    { itemID: 9, name: 'Stein', weight: 20 },
  ]);
  (await import('../src/server/auth/login')).registerLogin();
  (await import('../src/server/character/lifecycle')).registerCharacterLifecycle();
  (await import('../src/server/character/creator')).registerCharacterCreator();
});

const NOW = new Date(2026, 11, 13);

describe('Charakteranlage – Validierung', () => {
  it('Namen: Großschreibung, Bindestrich/Apostroph, Länge, keine Leerzeichen/Ziffern', () => {
    expect(create.normalizeNamePart('max', 'Vorname')).toEqual({ ok: true, value: 'Max' });
    expect(create.normalizeNamePart('  hans-peter ', 'Vorname')).toEqual({ ok: true, value: 'Hans-Peter' });
    expect(create.normalizeNamePart('o’neill', 'Nachname')).toEqual({ ok: true, value: "O'Neill" });
    expect(create.normalizeNamePart('McDonald', 'Nachname')).toEqual({ ok: true, value: 'McDonald' });
    expect(create.normalizeNamePart('jürgen', 'Vorname')).toEqual({ ok: true, value: 'Jürgen' });
    for (const bad of ['M', 'Max Muster', 'Max1', 'Max--Peter', '-Max', "Max'", 'MAX', 'A'.repeat(25), 'Макс', '']) {
      expect(create.normalizeNamePart(bad, 'Vorname').ok, bad).toBe(false);
    }
  });

  it('Geburtsdatum: Kalenderdatum, beide Formate, Speicherformat TT.MM.JJJJ, Alter in Grenzen', () => {
    expect(create.parseBirthDate('2000-12-12', NOW, 18, 100)).toEqual({ ok: true, value: '12.12.2000', age: 26 });
    expect(create.parseBirthDate('01.02.1990', NOW, 18, 100)).toMatchObject({ ok: true, value: '01.02.1990' });
    expect(create.parseBirthDate('2008-12-13', NOW, 18, 100)).toMatchObject({ ok: true, age: 18 }); // Geburtstag heute
    expect(create.parseBirthDate('2008-12-14', NOW, 18, 100).ok).toBe(false); // einen Tag zu jung
    expect(create.parseBirthDate('1926-12-13', NOW, 18, 100)).toMatchObject({ ok: true, age: 100 });
    expect(create.parseBirthDate('1925-12-12', NOW, 18, 100).ok).toBe(false);
    expect(create.parseBirthDate('2001-02-29', NOW, 18, 100).ok).toBe(false);
    expect(create.parseBirthDate('2030-01-01', NOW, 0, 100).ok).toBe(false); // Zukunft
    expect(create.parseBirthDate('12/12/2000', NOW, 18, 100).ok).toBe(false);
  });

  it('Gesamtprüfung inkl. Geschlecht', () => {
    expect(create.validateNewCharacter({ firstname: 'anna', lastname: 'berg', birthDate: '1995-05-05', gender: 0 }, NOW, 18, 100)).toEqual({
      ok: true,
      data: { firstname: 'Anna', lastname: 'Berg', birthDate: '05.05.1995', gender: 0 },
    });
    expect(create.validateNewCharacter({ firstname: 'Anna', lastname: 'Berg', birthDate: '1995-05-05', gender: 2 }, NOW, 18, 100).ok).toBe(false);
  });

  it('Formular (15.12.2026): Geburtsdatum als TT.MM.JJJJ-Textfeld statt type="date" (zeigte im Spiel mm/dd/yyyy)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('ui/src/components/window/CharSelect.vue', 'utf8');
    expect(src).not.toMatch(/type="date"/);
    expect(src).toMatch(/placeholder="TT\.MM\.JJJJ"/);
    expect(src).toMatch(/v-on:input="birthInput"/);
    // Formatierung wie im Feld: nur Ziffern, Punkte automatisch – Ergebnis versteht der Server
    const m = /birthInput: function \(e\) \{([\s\S]*?)\n {12}\},/.exec(src);
    expect(m).not.toBeNull();
    const fmt = (raw: string) => {
      const ctx = { form: { birthDate: '' } };
      const target = { value: raw };
      new Function('e', m![1]).call(ctx, { target });
      return ctx.form.birthDate;
    };
    expect(fmt('12')).toBe('12');
    expect(fmt('123')).toBe('12.3');
    expect(fmt('01021990')).toBe('01.02.1990');
    expect(fmt('01.02.1990x55')).toBe('01.02.1990');
    expect(create.parseBirthDate(fmt('01021990'), NOW, 18, 100)).toMatchObject({ ok: true, value: '01.02.1990' });
  });
});

describe('Charakteranlage – Transaktion (create.ts)', () => {
  beforeEach(() => {
    seed();
    executed.length = 0;
    lockLog.length = 0;
  });

  it('legt mit Spaltenstandards an (kein Geld/Level im INSERT), sperrt den Account und protokolliert', async () => {
    const res = await create.createCharacter(tdb, 20, 'Leer', { firstname: 'Anna', lastname: 'Berg', birthDate: '05.05.1995', gender: 0 }, []);
    expect(res).toMatchObject({ ok: true });
    expect(lockLog).toHaveLength(1);
    expect(lockLog[0]).toMatch(/^tx:SELECT `maxCharacters` FROM `account`/);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `characters`'))!;
    expect(ins.sql).not.toMatch(/moneyHand|moneyBank|level|bankID|phoneNumber/);
    expect(ins.sql).toContain("`created`, `dienstnummer`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`) VALUES (?, ?, ?, ?, ?, ?, 0, '', '', '', '', '')");
    expect(ins.params).toEqual([20, 0, '05.05.1995', 'Anna', 'Berg', 0]);
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'))!;
    expect(logRow.params[1]).toBe('Charakteranlage');
    expect(String(logRow.params[2])).toContain('Anna Berg');
  });

  it('Obergrenze maxCharacters: voll → abgelehnt, nichts geschrieben', async () => {
    const res = await create.createCharacter(tdb, 22, 'Voll', { firstname: 'Erika', lastname: 'Muster', birthDate: '05.05.1995', gender: 0 }, []);
    expect(res).toEqual({ ok: false, reason: 'limit' });
    expect(executed).toEqual([]);
  });

  it('Name (Vor- + Nachname) eindeutig, ohne Rücksicht auf Groß-/Kleinschreibung', async () => {
    const res = await create.createCharacter(tdb, 20, 'Leer', { firstname: 'max', lastname: 'mustermann', birthDate: '05.05.1995', gender: 1 }, []);
    expect(res).toEqual({ ok: false, reason: 'name' });
  });

  it('zwei gleichzeitige Anlagen bei 1 erlaubtem Charakter → genau eine', async () => {
    const input = { firstname: 'Anna', lastname: 'Berg', birthDate: '05.05.1995', gender: 0 as const };
    const [a, b] = await Promise.all([
      create.createCharacter(tdb, 20, 'Leer', input, []),
      create.createCharacter(tdb, 20, 'Leer', { ...input, firstname: 'Berta' }, []),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(chars.filter((c) => c.account_id === 20)).toHaveLength(1);
  });

  it('gleicher Name von zwei Accounts gleichzeitig → genau einer', async () => {
    const input = { firstname: 'Clara', lastname: 'Stein', birthDate: '05.05.1995', gender: 0 as const };
    const res = await Promise.all([create.createCharacter(tdb, 20, 'Leer', input, []), create.createCharacter(tdb, 21, 'Zwei', input, [])]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res.find((r) => !r.ok)).toEqual({ ok: false, reason: 'name' });
  });

  it('zweiter Platz: nächste freie Platznummer (amount)', async () => {
    chars.push({ id: 60, account_id: 21, amount: 0, firstname: 'Erst', lastname: 'Charakter', created: 1 });
    await create.createCharacter(tdb, 21, 'Zwei', { firstname: 'Zweit', lastname: 'Charakter', birthDate: '05.05.1995', gender: 1 }, []);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `characters`'))!.params[1]).toBe(1);
  });

  it('Fehler in der Transaktion → nichts angelegt, Fehler wird weitergereicht', async () => {
    failInsert = true;
    await expect(create.createCharacter(tdb, 20, 'Leer', { firstname: 'Dora', lastname: 'Fehl', birthDate: '05.05.1995', gender: 0 }, [])).rejects.toThrow('DB weg');
    failInsert = false;
    expect(chars.filter((c) => c.account_id === 20)).toHaveLength(0);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`'))).toBe(false);
  });

  it('Startitems: Standard ein Smartphone (13.12.2026); eingestellte gültige Items in derselben Transaktion, ungültige/zu schwere übersprungen', async () => {
    expect(create.configuredStartItems()).toEqual([{ itemId: 4, amount: 1 }]);
    const q = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) };
    await settings.setSetting(q, 'charCreate.startItem1', 5, 1);
    await settings.setSetting(q, 'charCreate.startItem1Amount', 2, 1);
    await settings.setSetting(q, 'charCreate.startItem2', 9, 1); // 20 kg > Inventar
    await settings.setSetting(q, 'charCreate.startItem3', 777, 1); // unbekannt
    const items = create.configuredStartItems();
    expect(items).toEqual([{ itemId: 5, amount: 2 }]);
    const res = await create.createCharacter(tdb, 20, 'Leer', { firstname: 'Emil', lastname: 'Start', birthDate: '05.05.1995', gender: 1 }, items);
    expect(res.ok).toBe(true);
    const inv = executed.find((e) => e.sql.startsWith('INSERT INTO `character_inventory`'))!;
    expect(inv.params).toEqual([(res as { characterId: number }).characterId, 5, 2]);
    settings.resetSettingValues();
  });
});

describe('Charakteranlage – Ablauf in der Charakterauswahl', () => {
  beforeAll(() => {
    seed();
    executed.length = 0;
  });

  it('leerer Account: Auswahl bekommt canCreate, voller Account nicht', async () => {
    await fire('login_sendInformation', 1, PW, 'Leer');
    await fire('login_sendInformation', 3, PW, 'Voll');
    await sleep(600);
    const data1 = JSON.parse(String(to(1, 'window_show').find((e) => e.args[0] === 'CharSelect')!.args[1]));
    expect(data1).toEqual({ characters: [], maxCharacters: 1, canCreate: true });
    const data3 = JSON.parse(String(to(3, 'window_show').find((e) => e.args[0] === 'CharSelect')!.args[1]));
    expect(data3).toMatchObject({ maxCharacters: 1, canCreate: false });
    expect(data3.characters).toHaveLength(1);
  });

  it('ungültige Eingabe → Fehlermeldung, keine Anlage', async () => {
    await fire('charselect_create', 1, 'Max Peter', 'Muster', '1995-05-05', 1);
    expect(to(1, 'charselect_createResult').at(-1)!.args[0]).toBe(false);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `characters`'))).toBe(false);
  });

  it('voller Account wird serverseitig abgelehnt (auch ohne Knopf)', async () => {
    await fire('charselect_create', 3, 'Neu', 'Ling', '1995-05-05', 1);
    expect(to(3, 'charselect_createResult').at(-1)!.args).toEqual([false, 'Du hast bereits die maximale Anzahl an Charakteren.']);
    expect(players.find(3)!.data.get('characterSelected')).toBeUndefined();
  });

  it('Doppelklick legt genau einen Charakter an und führt direkt in den Creator', async () => {
    await Promise.all([fire('charselect_create', 1, 'anna', 'berg', '1995-05-05', 0), fire('charselect_create', 1, 'anna', 'berg', '1995-05-05', 0)]);
    await sleep(20);
    const inserts = executed.filter((e) => e.sql.startsWith('INSERT INTO `characters`'));
    expect(inserts).toHaveLength(1);
    expect(to(1, 'charselect_createResult').at(-1)!.args).toEqual([true, '']);
    const c = characters.get(20)!;
    expect(c).toBeDefined();
    expect(c.fullName).toBe('Anna Berg');
    expect(c.created).toBe(false);
    expect(c.moneyHand).toBe(2500);
    expect(c.moneyBank).toBe(6500);
    expect(players.find(1)!.data.get('appearanceEdit')).toBe('create');
    expect(to(1, 'window_show').some((e) => e.args[0] === 'CreateChar')).toBe(true);
    expect(buckets.get('1')).toBe(120);
    // 15.12.2026: Login-Bildschirm blendet den Ped aus; ohne Vorschau (leerer Account) muss das Laden ihn wieder einblenden
    expect(to(1, 'charselect_preview')).toHaveLength(0);
    expect(to(1, 'iv:login:pedVisible').map((e) => e.args[0])).toEqual([true]);
  });

  it('nach der Auswahl keine weitere Anlage', async () => {
    await fire('charselect_create', 1, 'Zweiter', 'Versuch', '1995-05-05', 1);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `characters`'))).toHaveLength(1);
  });

  it('Gesamtprüfung 13.12.2026: Laden nach erfolgreicher Anlage scheitert → Auswahl wird neu angezeigt, erneut wählbar', async () => {
    await fire('login_sendInformation', 2, PW, 'Zwei');
    await sleep(600);
    hideCharacterRow = true;
    try {
      await fire('charselect_create', 2, 'Lena', 'Lade', '1995-05-05', 0);
      await sleep(20);
    } finally {
      hideCharacterRow = false;
    }
    expect(to(2, 'charselect_createResult').at(-1)!.args).toEqual([true, '']);
    expect(players.find(2)!.data.get('characterSelected')).toBeUndefined();
    const shows = to(2, 'window_show').filter((e) => e.args[0] === 'CharSelect');
    expect(shows).toHaveLength(2);
    const data = JSON.parse(String(shows[1]!.args[1]));
    expect(data.characters.map((c: { name?: string; firstname?: string }) => c.name ?? c.firstname)).toEqual([expect.stringContaining('Lena')]);
    expect(to(2, 'window_force').some((e) => e.args[0] === 'CharSelect')).toBe(true);
  });
});
