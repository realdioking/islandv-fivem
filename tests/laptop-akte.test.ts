import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop: zentrale Akte (LaptopAkteEvent) und Fahrzeugsuche (LaptopKennzeichenEvent). */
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
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
/** Antworten je SQL-Fragment (erster Treffer gewinnt) */
let routes: [string, (params: readonly SqlParam[]) => Row[]][] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    for (const [frag, fn] of routes) if (sql.includes(frag)) return fn(params) as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    // LAPSTAFF 14.12.2026: Dienstprotokoll (faction_service_log, fire-and-forget) wird in tests/lapstaff.test.ts geprüft
    if (sql.includes('`faction_service_log`')) return { affectedRows: 1, insertId: 1 };
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};
(fakeDb as unknown as { transaction: unknown }).transaction = async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb);

type Ch = import('../src/server/character/character').Character;
let A: typeof import('../src/server/laptop/akte');
let K: typeof import('../src/server/laptop/kennzeichen');
let lspd: Ch; // LSPD Rang 5 (src 1)
let lspdLow: Ch; // LSPD Rang 2 (src 2)
let fib: Ch; // FIB Rang 4 (src 3)
let civ: Ch; // Zivilist (src 4)
let army: Ch; // Army Rang 6 (src 5)

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { color: string; header: string; text: string });
const texts = (src: number) => notes(src).map((n) => n.text);
const lastJson = (src: number, name: string) => JSON.parse(String(to(src, name).at(-1)!.args[0]));

const PARAGRAPHS = [
  { paragraph_id: 100, paragraph_text: '§1 Zu schnell', category_id: 1, category: 'StVO §1', price: 263.5, jailtime: 0 },
  { paragraph_id: 101, paragraph_text: '§2 Viel zu schnell', category_id: 1, category: 'StVO §1', price: 1000, jailtime: 10 },
  { paragraph_id: 700, paragraph_text: '§1 Waffenbesitz', category_id: 7, category: 'StGB §2', price: 59000, jailtime: 0 },
  { paragraph_id: 999, paragraph_text: 'Zwangsvollstreckung', category_id: 10, category: 'StGB §5', price: 0, jailtime: 10 },
];
const CATEGORIES = [
  { id: 1, category: 'StVO §1' },
  { id: 7, category: 'StGB §2' },
  { id: 10, category: 'StGB §5' },
];

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  A = await import('../src/server/laptop/akte');
  K = await import('../src/server/laptop/kennzeichen');
  const F = await import('../src/server/fraction/core');
  routes = [['FROM `fraction`', () => [{ id: 2, name: 'San Andreas Police Department', storageX: 0, storageY: 0, storageZ: 0, storageSize: 1, money: 0, blipColor: 0, vehColor: 0, fractionGarage: null }]]];
  await F.loadFractions(fakeDb);
  routes = [
    ['FROM `crime_paragraph` INNER JOIN', () => PARAGRAPHS],
    ['FROM `crime_category`', () => CATEGORIES],
  ];
  await A.loadParagraphs(fakeDb);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    c.duty = fid > 0;
    chars.characters.set(p.accountId, c);
    return c;
  };
  lspd = mk(1, 2, 5, 'Anna');
  lspdLow = mk(2, 2, 2, 'Ben');
  fib = mk(3, 3, 4, 'Fiona');
  civ = mk(4, 0, 0, 'Carl');
  army = mk(5, 7, 6, 'Arne');
  const V = await import('../src/server/vehicles/vehicle');
  V.addVehicle(new V.IvVehicle({ id: 55, displayName: 'Sultan', numberPlate: 'ab123', ownerCharacterID: 400, typeId: 1 }));
  V.addVehicle(new V.IvVehicle({ id: 56, displayName: 'Polizei', numberPlate: 'LSPD1', fractionID: 2, typeId: 1 }));
  V.addVehicle(new V.IvVehicle({ id: 1550, displayName: 'Faggio', numberPlate: '', ownerCharacterID: 400, typeId: 1 }));
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  routes = [];
  lspd.duty = true;
  lspd.specialduty = false;
  lspd.fracRank = 5;
  civ.car = true;
  civ.licenseSperreCar = null;
  civ.pdInformation.house = '';
  civ.pdInformation.note = '';
  civ.pdInformation.belong = '';
});

describe('Katalog und Rechte', () => {
  it('loadParagraphs: exakte Preise, Kategorien in Reihenfolge', () => {
    expect(A.crimeParagraphs().map((p) => p.paragraph)).toEqual([100, 101, 700, 999]);
    expect(A.findParagraph(1, 100)).toMatchObject({ price: 263.5, time: 0, paragraphText: '§1 Zu schnell' });
    expect(A.crimeCategories()).toEqual([
      { category: 1, text: 'StVO §1' },
      { category: 7, text: 'StGB §2' },
      { category: 10, text: 'StGB §5' },
    ]);
  });
  it('Prefix → Fraktion (case-insensitive, GOVERMENT = 6)', () => {
    expect(A.isAllowedFractionForEvent(2, 'lspd')).toBe(true);
    expect(A.isAllowedFractionForEvent(3, 'lspd')).toBe(false);
    expect(A.isAllowedFractionForEvent(6, 'GOVERMENT')).toBe(true);
    expect(A.isAllowedFractionForEvent(7, 'army')).toBe(true);
    expect(A.isAllowedFractionForEvent(3, 'fib')).toBe(true);
    expect(A.isAllowedFractionForEvent(0, 'lspd')).toBe(false);
    expect(A.isAllowedFractionForEvent(2, 'xyz')).toBe(false);
  });
  it('verboten: falsche Fraktion, Zivilist, außer Dienst → keine Antwort, keine Abfrage', async () => {
    await A.searchPlayer(fib.player, 'Carl', 'lspd');
    await A.searchPlayer(civ.player, 'Carl', 'lspd');
    lspd.duty = false;
    await A.searchPlayer(lspd.player, 'Carl', 'lspd');
    A.createCaseActive(lspd.player, 400, 'lspd');
    await A.giveCrime(lspd.player, 400, '[{"category":1,"paragraph":100}]', 'lspd');
    expect(emitted.filter((e) => String(e.name).startsWith('laptop_'))).toEqual([]);
    expect(queried).toEqual([]);
    expect(executed).toEqual([]);
  });
});

describe('Personensuche', () => {
  it('leer → leere Liste', async () => {
    await A.searchPlayer(lspd.player, '   ', 'lspd');
    expect(lastJson(1, 'laptop_lspd_setSearchActive')).toEqual([]);
  });
  it('online + Fingerabdruck + offline, ohne Doppelte; parametrisiert', async () => {
    routes = [
      ['INNER JOIN `character_lspd_information`', () => [{ id: 777, firstname: 'Finger', lastname: 'Print' }, { id: 400, firstname: 'Carl', lastname: 'Test' }]],
      ['FROM `characters` WHERE', () => [{ id: 900, firstname: "O'Brien", lastname: 'Offline' }, { id: 400, firstname: 'Carl', lastname: 'Test' }]],
    ];
    await A.searchPlayer(lspd.player, "carl tes'", 'lspd');
    await A.searchPlayer(lspd.player, 'CARL', 'lspd');
    const res = lastJson(1, 'laptop_lspd_setSearchActive');
    expect(res).toEqual([
      { id: 400, name: 'Carl Test' },
      { id: 900, name: "O'Brien Offline" },
    ]);
    const q = queried.find((x) => x.sql.includes("LOWER(CONCAT(`firstname`, ' ', `lastname`)) LIKE LOWER(?)") && x.params.length === 5)!;
    expect(q.params).toEqual(['%carl%', "%tes'%", "%tes'%", '%carl%', "%carl tes'%"]);
    expect(q.sql).not.toContain("tes'");
  });
  it('8 Zeichen → Fingerabdrucksuche vor den Namenstreffern', async () => {
    routes = [
      ['INNER JOIN `character_lspd_information`', () => [{ id: 777, firstname: 'Finger', lastname: 'Print' }]],
      ['FROM `characters` WHERE', () => [{ id: 901, firstname: 'Abcdefgh', lastname: 'X' }]],
    ];
    await A.searchPlayer(fib.player, ' ABCDEFGH ', 'fib');
    expect(lastJson(3, 'laptop_fib_setSearchActive')).toEqual([
      { id: 777, name: 'Finger Print' },
      { id: 901, name: 'Abcdefgh X' },
    ]);
    expect(queried.find((x) => x.sql.includes('`fingerprint` = ?'))!.params).toEqual(['ABCDEFGH']);
  });
  it('LIKE-Platzhalter werden maskiert', () => {
    expect(A.likeContains('a%b_c\\')).toBe('%a\\%b\\_c\\\\%');
  });
  it('searchActive ist Alias, Prefix bestimmt das Antwort-Event', async () => {
    await A.searchActive(lspd.player, '', 'lspd');
    expect(to(1, 'laptop_lspd_setSearchActive')).toHaveLength(1);
  });
});

describe('Detailansicht', () => {
  it('online: Akten aus DB mit Katalog, Lizenzen, Sperre, Fingerabdruck; JSON-Form', async () => {
    const now = new Date();
    civ.licenseSperreCar = new Date(now.getTime() + 3600_000);
    civ.car = false;
    civ.pdInformation.house = 'Haus 5';
    civ.pdInformation.fingerprint = 'ABCDEFGH';
    civ.pdInformation.fingerprintExpiresAt = new Date(now.getTime() + 86_400_000);
    routes = [
      ['FROM `character_crime_archive`', () => []],
      [
        'FROM `character_crime`',
        () => [
          { category: 1, paragraph: 100, givenBy: 'Officer X', dateTime: '2026-12-01 13:05:09' },
          { category: 5, paragraph: 5, givenBy: 'unbekannt', dateTime: '2026-12-01 13:05:09' },
          { category: 1, paragraph: 101, givenBy: 'Staat', dateTime: '2026-12-02 08:00:00' },
        ],
      ],
    ];
    await A.detailActive(lspd.player, 400, 'lspd');
    const d = lastJson(1, 'laptop_lspd_setdetailActive');
    // AKTEFALL 15.12.2026: + reviewTime/reviewPay/cases (buildDetail) und caseManageMinRank (je Betrachter)
    expect(Object.keys(d)).toEqual(['id', 'crimeTime', 'crimePay', 'firstname', 'lastname', 'house', 'belong', 'note', 'fingerprint', 'crime', 'license', 'reviewTime', 'reviewPay', 'cases', 'canBanLicense', 'canLiftLicenseBan', 'archive', 'caseManageMinRank']);
    expect(d.archive).toEqual([]);
    expect(d).toMatchObject({ canBanLicense: true, canLiftLicenseBan: false }); // Rang 5
    expect(d).toMatchObject({ id: 400, crimeTime: 10, crimePay: 1263.5, firstname: 'Carl', house: 'Haus 5', fingerprint: 'ABCDEFGH' });
    expect(d.crime[0]).toEqual({ id: 0, paragraph_id: 100, reason_id: 1, name: '§1 Zu schnell', reason: 'StVO §1', price: 263.5, he: 0, date: '01.12.2026 13:05:09', givenBy: 'Officer X', crimeId: 0, caseId: null, caseTitle: '', review: false });
    expect(d.crime[1].id).toBe(2); // online: Index zählt jede Akte (Bestand)
    expect(d.license).toHaveLength(11); // 14.12.2026: + Anwaltszulassung (ID 10)
    expect(d.license[0]).toMatchObject({ id: 0, name: 'PKW Führerschein', hasLicense: false });
    expect(d.license[0].licenseSperre).toMatch(/^\d\d\.\d\d\.\d{4} \d\d:\d\d$/);
    expect(d.license[8]).toEqual({ id: 8, name: 'Erste-Hilfe-Kurs', hasLicense: false, licenseSperre: null });
    // 13.12.2026 Jagdschein (V052): ID 9 hinter dem Erste-Hilfe-Kurs
    expect(d.license[9]).toEqual({ id: 9, name: 'Jagdschein', hasLicense: false, licenseSperre: null });
    expect(d.license[10]).toEqual({ id: 10, name: 'Anwaltszulassung', hasLicense: false, licenseSperre: null });
    civ.pdInformation.fingerprint = null;
  });
  it('Aktenarchiv (12.12.2026): letzter Monat, mit Katalogtext, Grund und Ausführendem', async () => {
    routes = [
      [
        'FROM `character_crime_archive`',
        () => [{ category: 1, paragraph: 100, givenBy: 'Officer X', dateTime: '2026-12-01 13:05:09', archivedAt: '2026-12-10 18:00:00', archivedBy: 'Sergeant Y', reason: 'Inhaftierung (10 Min.)' }],
      ],
    ];
    await A.detailActive(lspd.player, 400, 'lspd');
    const d = lastJson(1, 'laptop_lspd_setdetailActive');
    expect(d.archive).toEqual([
      { category: 1, paragraph: 100, givenBy: 'Officer X', date: '01.12.2026 13:05:09', archivedAt: '10.12.2026 18:00:00', archivedBy: 'Sergeant Y', reason: 'Inhaftierung (10 Min.)', caseId: null, caseTitle: '', name: '§1 Zu schnell', reasonText: 'StVO §1', price: 263.5, he: 0 },
    ]);
    const q = queried.find((x) => x.sql.includes('FROM `character_crime_archive`'))!;
    expect(q.sql).toContain('NOW() - INTERVAL 1 MONTH');
    expect(q.params).toEqual([400]);
  });
  it('Aktenarchiv: Bereinigung löscht nur Einträge älter als einen Monat', async () => {
    const AR = await import('../src/server/laptop/akte-archive');
    await AR.purgeArchive();
    expect(executed.at(-1)!.sql).toBe('DELETE FROM `character_crime_archive` WHERE `archivedAt` < NOW() - INTERVAL 1 MONTH');
  });
  it('offline: ohne Akten → crime null; abgelaufene Sperre/Fingerabdruck ausgeblendet', async () => {
    routes = [
      [
        'LEFT JOIN `character_lspd_information`',
        () => [
          {
            firstname: 'Otto',
            lastname: 'Off',
            car: 1,
            truck: 0,
            bike: 0,
            boat: 0,
            planeA: 0,
            planeB: 0,
            weapon: 1,
            transport: 0,
            firstAid: 1,
            licenseSperreCar: '2000-01-01 00:00:00',
            licenseSperreWeapon: '2999-01-01 10:30:00',
            house: null,
            belong: 'LCN',
            note: null,
            fingerprint: 'ZZZZZZZZ',
            fingerprint_expires_at: '2000-01-01 00:00:00',
          },
        ],
      ],
    ];
    await A.detailActive(fib.player, 901, 'fib');
    const d = lastJson(3, 'laptop_fib_setdetailActive');
    expect(d).toMatchObject({ id: 901, crime: null, house: '', belong: 'LCN', note: '', fingerprint: null, crimePay: 0, crimeTime: 0 });
    expect(d.license[0]).toEqual({ id: 0, name: 'PKW Führerschein', hasLicense: true, licenseSperre: null });
    expect(d.license[6]).toEqual({ id: 6, name: 'Waffenschein', hasLicense: true, licenseSperre: '01.01.2999 10:30', issuable: true });
    expect(d.license[8].hasLicense).toBe(true);
    expect(queried.find((x) => x.sql.includes('LEFT JOIN'))!.params).toEqual([901]);
  });
  it('offline unbekannt → Fehlermeldung', async () => {
    await A.detailActive(lspd.player, 12345, 'lspd');
    expect(to(1, 'laptop_lspd_setdetailActive')).toHaveLength(0);
    expect(texts(1)).toEqual(['Spieler nicht gefunden!']);
  });
});

describe('Akte anlegen', () => {
  it('Kategorien (lspdCatalog) und Paragraphen (lspdParagraph)', () => {
    A.createCaseActive(lspd.player, 400, 'lspd');
    const cat = lastJson(1, 'laptop_lspd_setcreatecaseActive');
    expect(cat).toEqual({ accID: 400, category: [{ text: 'StVO §1', category: 1 }, { text: 'StGB §2', category: 7 }, { text: 'StGB §5', category: 10 }], paragraph: null });
    A.requestParagraph(army.player, 1, 'army');
    expect(lastJson(5, 'laptop_army_setParagraph')).toEqual([
      { category: 1, paragraph: 100, text: '§1 Zu schnell', he: 0, price: 263.5 },
      { category: 1, paragraph: 101, text: '§2 Viel zu schnell', he: 10, price: 1000 },
    ]);
  });
});

describe('Akte vergeben', () => {
  const para = (id: number) => (params: readonly SqlParam[]) => (params[0] === id || id < 0 ? PARAGRAPHS.filter((p) => p.paragraph_id === params[0]) : []);
  it('online: Kategorie aus dem Katalog, Log, Bußgeld-Mail nur ohne Haft, Benachrichtigung', async () => {
    routes = [
      ['FROM `crime_paragraph` WHERE `paragraph_id` = ?', para(-1)],
      ['SUM(cp.`price`)', () => [{ total: 263.5 }]],
    ];
    lspd.specialduty = true;
    lspd.swatcn = "SWAT'1";
    await A.giveCrime(lspd.player, 400, JSON.stringify([{ category: 7, paragraph: 100, text: 'x', he: 0, price: 1 }, { category: 1, paragraph: 101 }, { category: 1, paragraph: 4242 }]), 'lspd');
    const crimes = executed.filter((e) => e.sql.includes('INSERT INTO `character_crime`'));
    expect(crimes.map((e) => e.params)).toEqual([
      [400, 1, 100, "SWAT'1"],
      [400, 1, 101, "SWAT'1"],
    ]);
    const logs = executed.filter((e) => e.sql.includes('log_lspd_akten'));
    expect(logs.map((e) => e.params)).toEqual([
      [400, 1, 100, 100, 1],
      [400, 1, 101, 100, 1],
    ]);
    const mails = executed.filter((e) => e.sql.includes('INSERT INTO `character_emails`'));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.params[0]).toBe(400);
    expect(mails[0]!.params[1]).toBe('San Andreas Police Department');
    expect(mails[0]!.params[2]).toBe('Bußgeldbescheid – §1 Zu schnell');
    expect(mails[0]!.params.slice(4)).toEqual([263.5, 1, 100]);
    expect(notes(3).map((n) => [n.color, n.header, n.text])).toContainEqual(['black', 'Federal Investigation Bureau', "SWAT'1 hat Carl Test die Akte §1 Zu schnell vergeben!"]);
    expect(notes(5).map((n) => n.header)).toContain('United States Army');
    expect(texts(4)).toContain('Du hast eine neue Mail erhalten!');
  });
  it('offline: unbekannt → Meldung; bekannt → INSERT mit NOW() und Zwangsvollstreckung ab 60000', async () => {
    await A.giveCrime(lspd.player, 5555, '[{"category":7,"paragraph":700}]', 'lspd');
    expect(notes(1).at(-1)).toMatchObject({ header: 'LSPD', text: 'Spieler nicht gefunden!' });
    routes = [
      ['SELECT `id`, `firstname`, `lastname`, `gender` FROM `characters`', () => [{ id: 901, firstname: 'Otto', lastname: 'Off', gender: 1 }]],
      ['FROM `crime_paragraph` WHERE `paragraph_id` = ?', para(-1)],
      ['SUM(cp.`price`)', () => [{ total: '60263.50' }]],
    ];
    await A.giveCrime(lspd.player, 901, '[{"category":7,"paragraph":700}]', 'lspd');
    const ins = executed.filter((e) => e.sql.includes('INSERT INTO `character_crime`'));
    expect(ins[0]!.sql).toContain('NOW()');
    expect(ins[0]!.params).toEqual([901, 7, 700, 'Corporal Anna Test']);
    expect(ins[1]!.sql).toContain("VALUES (?, 10, 999, 'System', NOW())");
    expect(ins[1]!.params).toEqual([901]);
    const mail = executed.find((e) => e.sql.includes('INSERT INTO `character_emails`'))!;
    expect(String(mail.params[3])).toContain('Sehr Geehrter Otto Off');
  });
  it('kaputtes JSON → nichts', async () => {
    await A.giveCrime(lspd.player, 400, 'kein json', 'lspd');
    await A.giveCrime(lspd.player, 400, '{"a":1}', 'lspd');
    expect(executed).toEqual([]);
  });
  it('Zwangsvollstreckung nicht doppelt', async () => {
    routes = [['AND `paragraph` = 999', () => [{ 1: 1 }]]];
    await A.checkAndAddZwangsvollstreckung(400);
    expect(executed).toEqual([]);
    routes = [['SUM(cp.`price`)', () => [{ total: 59999.99 }]]];
    await A.checkAndAddZwangsvollstreckung(400);
    expect(executed).toEqual([]);
  });
});

describe('Akte bearbeiten / löschen', () => {
  it('saveDetails online: Speicher + Upsert, Meldungen wie Bestand', async () => {
    await A.saveDetails(lspd.player, 400, 'Haus 1', 'LCN', 'Notiz', 'lspd');
    expect(civ.pdInformation).toMatchObject({ house: 'Haus 1', belong: 'LCN', note: 'Notiz' });
    expect(executed[0]!.sql).toContain('INSERT INTO `character_lspd_information`');
    expect(executed[0]!.params.slice(0, 4)).toEqual([400, 'Haus 1', 'LCN', 'Notiz']);
    expect(texts(1)).toEqual(['Du hast die Akte bearbeitet!']);
    expect(notes(3)[0]).toMatchObject({ color: 'black', header: 'Federal Investigation Bureau', text: 'Die Akte von Carl Test wurde von Anna Test bearbeitet!' });
    expect(notes(5)).toEqual([]); // Army im Bestand nicht benachrichtigt
  });
  it('saveDetails offline: UPDATE bzw. INSERT, Längen begrenzt', async () => {
    routes = [
      ['SELECT `id`, `firstname`, `lastname` FROM `characters`', () => [{ id: 901, firstname: 'Otto', lastname: 'Off' }]],
      ['SELECT `character_id` FROM `character_lspd_information`', () => [{ character_id: 901 }]],
    ];
    await A.saveDetails(fib.player, 901, 'h'.repeat(100), 'b', 'n', 'fib');
    expect(executed[0]!.sql).toContain('UPDATE `character_lspd_information`');
    expect(executed[0]!.params).toEqual(['h'.repeat(64), 'b', 'n', 901]);
    expect(texts(3)).toEqual(['Die Akte von Otto Off wurde von Fiona Test bearbeitet!']);
    routes = routes.slice(0, 1);
    await A.saveDetails(fib.player, 901, 'h', 'b', 'n', 'fib');
    expect(executed[1]!.sql).toContain('INSERT INTO `character_lspd_information`');
    routes = [];
    await A.saveDetails(fib.player, 999999, 'h', 'b', 'n', 'fib');
    expect(texts(3).at(-1)).toBe('Spieler wurde nicht gefunden!');
  });
  it('removeCrime online: genau ein Eintrag, Log, Meldung, Erlass-Mail und bezahlt markiert', async () => {
    // 12.12.2026: ältester passender Eintrag wird archiviert (Grund + Ausführender) und dann per ID gelöscht
    routes = [['SELECT `id` FROM `character_crime`', () => [{ id: 77 }]]];
    await A.removeCrime(lspd.player, 400, 1, 100, 'lspd');
    expect(queried.find((q) => q.sql.includes('SELECT `id` FROM `character_crime`'))).toEqual({ sql: expect.stringContaining('LIMIT 1') as unknown as string, params: [400, 1, 100] });
    expect(executed[0]).toEqual({ sql: expect.stringContaining('INSERT INTO `character_crime_archive`') as unknown as string, params: ['Corporal Anna Test', 'Aus der Akte gelöscht', 77] });
    expect(executed[1]).toEqual({ sql: 'DELETE FROM `character_crime` WHERE `id` IN (?)', params: [77] });
    expect(executed.some((e) => e.sql.includes('log_lspd_akten') && e.params.join() === '400,1,100,100,0')).toBe(true);
    expect(notes(3)[0]).toMatchObject({ color: 'black', text: 'Corporal Anna Test hat die Akte §1 Zu schnell von Carl Test gelöscht!' });
    expect(notes(1)[0]).toMatchObject({ color: 'lightblue', header: 'San Andreas Police Department' });
    const mail = executed.find((e) => e.sql.includes('INSERT INTO `character_emails`'))!;
    // Audit 12.12.2026: „Akte erlassen“-Mail; nur so viele Bußgeldmails erledigt wie archiviert (LIMIT 1)
    expect(mail.params[2]).toBe('Akte erlassen – §1 Zu schnell');
    expect(mail.params[4]).toBe(0);
    expect(executed.at(-1)!.sql).toContain('SET `paid` = 1');
    expect(executed.at(-1)!.sql).toContain('ORDER BY `id` LIMIT 1');
    expect(executed.at(-1)!.params).toEqual([400, 1, 100]);
  });
  it('13.12.2026: removeCrime – Paragraph mit Hafteinheiten löscht ohne Erlass-Mail, Bußgeld-Paragraph mit Mail', async () => {
    routes = [['SELECT `id` FROM `character_crime`', () => [{ id: 78 }]]];
    await A.removeCrime(lspd.player, 400, 1, 101, 'lspd');
    expect(executed.some((e) => e.sql === 'DELETE FROM `character_crime` WHERE `id` IN (?)')).toBe(true);
    expect(executed.some((e) => e.sql.includes('INSERT INTO `character_emails`'))).toBe(false);
    expect(notes(3).at(-1)!.text).toContain('§2 Viel zu schnell');
    executed.length = 0;
    await A.removeCrime(lspd.player, 400, 1, 100, 'lspd');
    expect(executed.some((e) => e.sql.includes('INSERT INTO `character_emails`'))).toBe(true);
  });
  it('12.12.2026: removeCrime – Rekrut (Rang 0) darf nicht löschen, ab Rang 1 wie bisher', async () => {
    const rank = lspd.fracRank;
    lspd.fracRank = 0;
    routes = [['SELECT `id` FROM `character_crime`', () => [{ id: 77 }]]];
    await A.removeCrime(lspd.player, 400, 1, 100, 'lspd');
    expect(executed).toEqual([]);
    expect(texts(1).at(-1)).toBe('Dein Rang reicht nicht aus, um Akten zu löschen!');
    lspd.fracRank = 1;
    await A.removeCrime(lspd.player, 400, 1, 100, 'lspd');
    expect(executed.some((e) => e.sql === 'DELETE FROM `character_crime` WHERE `id` IN (?)')).toBe(true);
    lspd.fracRank = rank;
  });
  it('removeCrime: Eintrag schon weg → Abbruch ohne Mail', async () => {
    await A.removeCrime(lspd.player, 400, 1, 100, 'lspd');
    expect(executed).toEqual([]);
    expect(texts(1).at(-1)).toBe('Dieser Akteneintrag existiert nicht mehr!');
  });
  it('removeCrime offline: alle passenden, unbekannt → nichts', async () => {
    await A.removeCrime(lspd.player, 901, 1, 100, 'lspd');
    expect(executed).toEqual([]);
    routes = [
      ['SELECT `firstname`, `lastname` FROM `characters`', () => [{ firstname: 'Otto', lastname: 'Off' }]],
      ['SELECT `id` FROM `character_crime`', () => [{ id: 8 }, { id: 9 }]],
    ];
    await A.removeCrime(lspd.player, 901, 1, 100, 'lspd');
    const sel = queried.find((q) => q.sql.includes('SELECT `id` FROM `character_crime`'))!;
    expect(sel.sql).not.toContain('LIMIT');
    expect(sel.params).toEqual([901, 1, 100]);
    expect(executed[1]).toEqual({ sql: 'DELETE FROM `character_crime` WHERE `id` IN (?, ?)', params: [8, 9] });
    expect(executed.at(-1)!.sql).toContain('LIMIT 2');
  });
});

describe('Lizenzen', () => {
  const LOG_SQL = 'INSERT INTO `log_license_ban` (`action`, `license`, `character_id`, `executor_character_id`, `fraction_id`, `ban_until`) VALUES (?, ?, ?, ?, ?, ?)';
  const detail = (src: number, prefix: string) => lastJson(src, `laptop_${prefix}_setdetailActive`);

  it('removeLicense online: Rang < 3 verboten, sonst Entzug OHNE Sperre, Protokoll, danach „Nicht vorhanden“', async () => {
    await A.removeLicense(lspdLow.player, 400, 0, 'lspd');
    expect(texts(2)).toEqual(['Du bist dazu nicht berechtigt!']);
    expect(civ.car).toBe(true);
    await A.removeLicense(lspd.player, 400, 0, 'lspd');
    expect(civ.car).toBe(false);
    expect(civ.licenseSperreCar).toBeNull();
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `car` = 0 WHERE `id` = ?', params: [400] });
    expect(executed[1]).toEqual({ sql: LOG_SQL, params: ['remove', 'car', 400, lspd.characterId, 2, null] });
    expect(texts(1)[0]).toBe('Du hast Carl Test den PKW-Schein entzogen!');
    expect(notes(3)[0]).toMatchObject({ header: 'Federal Investigation Bureu', text: 'Der Beamte Corporal Anna Test hat Carl Test den PKW-Schein entzogen!' });
    // Detailansicht nach Serverbestätigung: nicht vorhanden, nicht gesperrt, Knopf „Sperre verhängen“ erlaubt
    const d = detail(1, 'lspd');
    expect(d.license[0]).toMatchObject({ id: 0, hasLicense: false, licenseSperre: null });
    expect(d).toMatchObject({ canBanLicense: true, canLiftLicenseBan: false });
    // erneut entziehen → Meldung, nichts geschrieben
    executed.length = 0;
    await A.removeLicense(lspd.player, 400, 0, 'lspd');
    expect(texts(1).at(-1)).toBe('Carl Test hat keinen PKW-Schein!');
    expect(executed).toEqual([]);
    await A.removeLicense(lspd.player, 400, 8, 'lspd');
    expect(texts(1).at(-1)).toBe('Ungültige Lizenz-ID!');
  });
  it('removeLicense: laufende Sperre bleibt unverändert', async () => {
    const ban = new Date(Date.now() + 7_200_000);
    civ.licenseSperreCar = ban;
    await A.removeLicense(lspd.player, 400, 0, 'lspd');
    expect(civ.car).toBe(false);
    expect(civ.licenseSperreCar).toBe(ban);
  });
  it('removeLicense offline: Rang < 3 → Meldung; sonst UPDATE nur der Lizenz', async () => {
    await A.removeLicense(lspdLow.player, 901, 6, 'lspd');
    expect(texts(2)).toEqual(['Dein Rang reicht nicht aus, um Lizenzen offline zu entziehen!']);
    routes = [['FROM `characters` WHERE `id` = ?', () => [{ firstname: 'Otto', lastname: 'Off', has_license: 1, ban: null }]]];
    await A.removeLicense(lspd.player, 901, 6, 'lspd');
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `weapon` = 0 WHERE `id` = ?', params: [901] });
    expect(notes(5)[0]).toMatchObject({ color: 'green', header: 'United States Army', text: 'Der Beamte Corporal Anna Test hat Otto Off den Waffenschein-Schein entzogen!' });
  });

  it('banLicense: Rechte, Lizenz-ID, vorhandene Lizenz, doppelte Sperre werden abgelehnt', async () => {
    expect(await A.banLicense(lspdLow.player, 400, 0, 'lspd')).toBe('Du bist dazu nicht berechtigt!');
    expect(await A.banLicense(civ.player, 400, 0, 'lspd')).toBe('Nur im Dienst');
    lspd.duty = false;
    expect(await A.banLicense(lspd.player, 400, 0, 'lspd')).toBe('Nur im Dienst');
    lspd.duty = true;
    expect(await A.banLicense(fib.player, 400, 0, 'lspd')).toBe('Nur im Dienst'); // falscher Prefix
    expect(await A.banLicense(lspd.player, 400, 8, 'lspd')).toBe('Ungültige Lizenz-ID!');
    expect(await A.banLicense(lspd.player, 400, -1, 'lspd')).toBe('Ungültige Lizenz-ID!');
    expect(await A.banLicense(lspd.player, 400, 0, 'lspd')).toMatch(/zuerst entziehen/); // civ.car = true
    civ.car = false;
    civ.licenseSperreCar = new Date(Date.now() + 3600_000);
    expect(await A.banLicense(lspd.player, 400, 0, 'lspd')).toMatch(/bereits eine PKW-Sperre/);
    expect(await A.banLicense(lspd.player, 999999, 0, 'lspd')).toBe('Spieler nicht gefunden!');
    expect(executed).toEqual([]);
  });
  it('banLicense online: 4 h Sperre im Speicher + DB, Protokoll, Meldungen; Detail zeigt „Gesperrt“', async () => {
    civ.car = false;
    const now = new Date(2026, 11, 12, 10, 0, 0);
    expect(await A.banLicense(lspd.player, 400, 0, 'lspd', now)).toBeNull();
    expect(civ.licenseSperreCar).toEqual(new Date(2026, 11, 12, 14, 0, 0));
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `licenseSperreCar` = ? WHERE `id` = ?', params: ['2026-12-12 14:00:00', 400] });
    expect(executed[1]).toEqual({ sql: LOG_SQL, params: ['ban', 'car', 400, lspd.characterId, 2, '2026-12-12 14:00:00'] });
    expect(texts(4).at(-1)).toBe('Corporal Anna Test hat gegen dich eine PKW-Sperre bis 12.12.2026 14:00 verhängt.');
    expect(texts(3).at(-1)).toBe('Der Beamte Corporal Anna Test hat gegen Carl Test eine PKW-Sperre verhängt!');
    // Refresh-Variante (Laptop-Ereignis) mit echter Zeit: Detail mit aktiver Sperre
    civ.licenseSperreCar = null;
    await A.banLicenseAndRefresh(lspd.player, 400, 0, 'lspd');
    expect(detail(1, 'lspd').license[0].licenseSperre).toMatch(/^\d\d\.\d\d\.\d{4} \d\d:\d\d$/);
  });
  it('banLicense offline: UPDATE in der DB', async () => {
    routes = [['FROM `characters` WHERE `id` = ?', () => [{ firstname: 'Otto', lastname: 'Off', has_license: 0, ban: '2000-01-01 00:00:00' }]]];
    const now = new Date(2026, 11, 12, 10, 0, 0);
    expect(await A.banLicense(fib.player, 901, 6, 'fib', now)).toBeNull();
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `licenseSperreWeapon` = ? WHERE `id` = ?', params: ['2026-12-12 14:00:00', 901] });
    expect(executed[1]!.params).toEqual(['ban', 'weapon', 901, fib.characterId, 3, '2026-12-12 14:00:00']);
  });
  it('Jagdschein (ID 9, V052): entziehen, sperren und in der Akte anzeigen wie die übrigen Lizenzen', async () => {
    civ.hunting = true;
    civ.licenseSperreHunting = null;
    await A.removeLicense(lspd.player, 400, 9, 'lspd');
    expect(civ.hunting).toBe(false);
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `hunting` = 0 WHERE `id` = ?', params: [400] });
    expect(executed[1]!.params.slice(0, 2)).toEqual(['remove', 'hunting']);
    expect(texts(1)).toContain('Du hast Carl Test den Jagd-Schein entzogen!');
    expect(detail(1, 'lspd').license[9]).toMatchObject({ id: 9, name: 'Jagdschein', hasLicense: false, licenseSperre: null });
    executed.length = 0;
    const now = new Date(2026, 11, 12, 10, 0, 0);
    expect(await A.banLicense(lspd.player, 400, 9, 'lspd', now)).toBeNull();
    expect(civ.licenseSperreHunting).toEqual(new Date(2026, 11, 12, 14, 0, 0));
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `licenseSperreHunting` = ? WHERE `id` = ?', params: ['2026-12-12 14:00:00', 400] });
    civ.licenseSperreHunting = null;
  });

  it('liftLicenseBan: nur Rang 10+, nur aktive Sperre, nicht die eigene', async () => {
    civ.car = false;
    civ.licenseSperreCar = new Date(Date.now() + 3600_000);
    expect(await A.liftLicenseBan(lspd.player, 400, 0, 'lspd')).toBe('Sperren aufheben erst ab Rang 10!'); // Rang 5
    expect(civ.licenseSperreCar).not.toBeNull();
    lspd.fracRank = 10;
    expect(await A.liftLicenseBan(lspd.player, 400, 8, 'lspd')).toBe('Ungültige Lizenz-ID!');
    expect(await A.liftLicenseBan(lspd.player, lspd.characterId, 0, 'lspd')).toMatch(/eigene Sperre/);
    expect(await A.liftLicenseBan(lspd.player, 400, 1, 'lspd')).toBe('Keine aktive Sperre vorhanden!'); // LKW ohne Sperre
    expect(executed).toEqual([]);
    expect(await A.liftLicenseBan(lspd.player, 400, 0, 'lspd')).toBeNull();
    expect(civ.licenseSperreCar).toBeNull();
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `licenseSperreCar` = ? WHERE `id` = ?', params: [null, 400] });
    expect(executed[1]).toEqual({ sql: LOG_SQL, params: ['lift', 'car', 400, lspd.characterId, 2, null] });
    expect(texts(4).at(-1)).toBe('Chief of Department Anna Test hat deine PKW-Sperre aufgehoben.');
    expect(texts(5).at(-1)).toBe('Der Beamte Chief of Department Anna Test hat die PKW-Sperre von Carl Test aufgehoben!');
  });
  it('liftLicenseBanAndRefresh: Ablehnung als Meldung, Detail neu; Rang 10 sieht den Aufheben-Knopf', async () => {
    civ.licenseSperreCar = new Date(Date.now() + 3600_000);
    await A.liftLicenseBanAndRefresh(lspd.player, 400, 0, 'lspd');
    expect(notes(1).at(-1)).toMatchObject({ color: 'red', header: 'Lizenz', text: 'Sperren aufheben erst ab Rang 10!' });
    expect(detail(1, 'lspd')).toMatchObject({ canBanLicense: true, canLiftLicenseBan: false });
    lspd.fracRank = 12;
    await A.liftLicenseBanAndRefresh(lspd.player, 400, 0, 'lspd');
    expect(civ.licenseSperreCar).toBeNull();
    expect(detail(1, 'lspd')).toMatchObject({ canBanLicense: true, canLiftLicenseBan: true });
    expect(detail(1, 'lspd').license[0].licenseSperre).toBeNull();
    await A.detailActive(lspdLow.player, 400, 'lspd');
    expect(detail(2, 'lspd')).toMatchObject({ canBanLicense: false, canLiftLicenseBan: false });
  });
  it('Sperre blockiert das Ausstellen in der Akte (Waffenschein) bis zum Aufheben', async () => {
    civ.weapon = false;
    civ.licenseSperreWeapon = null;
    lspd.fracRank = 10; // Leitung: Einzelrecht Waffenschein immer
    expect(await A.banLicense(lspd.player, 400, 6, 'lspd')).toBeNull();
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toMatch(/Lizenzsperre bis/);
    expect(civ.weapon).toBe(false);
    expect(await A.liftLicenseBan(lspd.player, 400, 6, 'lspd')).toBeNull();
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toBeNull();
    expect(civ.weapon).toBe(true);
    civ.weapon = false;
  });

  it('extendLicenseBan: Rang, keine Sperre, Verlängerung um 1 h + Protokoll + Detail neu', async () => {
    await A.extendLicenseBan(lspdLow.player, 400, 0, 'lspd');
    expect(texts(2)).toEqual(['Du bist dazu nicht berechtigt!']);
    await A.extendLicenseBan(lspd.player, 400, 0, 'lspd');
    expect(texts(1)).toEqual(['Keine aktive Sperre vorhanden!']);
    civ.licenseSperreCar = new Date(Date.now() + 3600_000);
    const before = civ.licenseSperreCar.getTime();
    await A.extendLicenseBan(lspd.player, 400, 0, 'lspd');
    expect(civ.licenseSperreCar!.getTime()).toBe(before + 3600_000);
    expect(executed[0]!.sql).toBe('UPDATE `characters` SET `licenseSperreCar` = ? WHERE `id` = ?');
    expect(executed[1]!.params.slice(0, 3)).toEqual(['extend', 'car', 400]);
    expect(texts(1).at(-1)).toBe('Du hast die PKW-Sperre um 1 Stunde verlängert!');
    expect(to(1, 'laptop_lspd_setdetailActive')).toHaveLength(1);
    await A.extendLicenseBan(lspd.player, 999999, 0, 'lspd');
    expect(texts(1).at(-1)).toBe('Spieler nicht gefunden!');
  });
  it('Anwaltszulassung (14.12.2026, ID 10): Anzeige mit Gültigkeit online/offline, abgelaufen = nicht vorhanden, keine Laptop-Aktionen', async () => {
    const R = await import('../src/server/justice/lawyer-registry');
    try {
      R.rememberLawyerLicense(400, 3, null);
      await A.detailActive(lspd.player, 400, 'lspd');
      expect(detail(1, 'lspd').license[10]).toEqual({ id: 10, name: 'Anwaltszulassung', hasLicense: true, licenseSperre: null, validUntil: 'unbefristet' });

      routes = [['LEFT JOIN `character_lspd_information`', () => [{ firstname: 'Otto', lastname: 'Off', car: 0, firstAid: 0, hunting: 0 }]]];
      R.rememberLawyerLicense(901, 7, new Date(2999, 0, 14, 18, 30));
      await A.detailActive(fib.player, 901, 'fib');
      expect(detail(3, 'fib').license[10]).toEqual({ id: 10, name: 'Anwaltszulassung', hasLicense: true, licenseSperre: null, validUntil: 'bis 14.01.2999 18:30' });
      R.rememberLawyerLicense(901, 7, new Date(2000, 0, 1));
      await A.detailActive(fib.player, 901, 'fib');
      expect(detail(3, 'fib').license[10]).toEqual({ id: 10, name: 'Anwaltszulassung', hasLicense: false, licenseSperre: null });

      // Entziehen/Sperren/Ausstellen kennen die ID nicht – nur das DOJ verwaltet Zulassungen
      await A.removeLicense(lspd.player, 400, 10, 'lspd');
      expect(await A.banLicense(lspd.player, 400, 10, 'lspd')).toBe('Ungültige Lizenz-ID!');
      expect(executed).toHaveLength(0);
      expect(R.cachedLawyerLicense(400)).not.toBeNull();
    } finally {
      R.resetLawyerLicenseCache();
    }
  });
});

describe('Waffenschein ausstellen (Phase 3)', () => {
  it('ohne Einzelrecht abgelehnt; Leitung (Rang 10+) darf; nicht an sich selbst; Sperre und Doppelt geprüft', async () => {
    civ.weapon = false;
    civ.licenseSperreWeapon = null;
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toMatch(/Recht/);
    expect(queried.some((q) => q.sql.includes('fraction_member_rights'))).toBe(true);
    expect(await A.issueLicense(lspd.player, 400, 0, 'lspd')).toMatch(/nicht ausgestellt/); // PKW nicht hier
    const rank = lspd.fracRank;
    lspd.fracRank = 10;
    expect(await A.issueLicense(lspd.player, lspd.characterId, 6, 'lspd')).toMatch(/selbst/);
    civ.licenseSperreWeapon = new Date(Date.now() + 3600_000);
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toMatch(/Lizenzsperre/);
    civ.licenseSperreWeapon = null;
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toBeNull();
    expect(civ.weapon).toBe(true);
    expect(executed.map((e) => e.sql)).toEqual([
      'UPDATE `characters` SET `weapon` = 1 WHERE `id` = ?',
      'INSERT INTO `log_license_issue` (`license`, `character_id`, `issuer_character_id`, `fraction_id`) VALUES (?, ?, ?, ?)',
    ]);
    expect(texts(4).at(-1)).toContain('hat dir den Waffenschein ausgestellt');
    expect(texts(3).at(-1)).toContain('den Waffenschein ausgestellt!'); // FIB wird informiert
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toMatch(/bereits/);
    lspd.fracRank = rank;
  });
  it('Mitglied mit vergebenem Recht darf; Zivilist bekommt nichts', async () => {
    civ.weapon = false;
    routes = [['fraction_member_rights', () => [{ 1: 1 }]]];
    expect(await A.issueLicense(lspd.player, 400, 6, 'lspd')).toBeNull();
    expect(await A.issueLicense(civ.player, 400, 6, 'lspd')).toBe('Nur im Dienst');
  });
});

describe('Kennzeichen', () => {
  it('verboten / leer', async () => {
    await K.searchVehicle(civ.player, 'ab', 'lspd');
    expect(emitted).toEqual([]);
    await K.searchVehicle(lspd.player, ' ', 'lspd');
    expect(to(1, 'laptop_lspd_setVehicleData')[0]!.args).toEqual(['[]']);
  });
  it('online nach Kennzeichen und ID, offline nach ID und Kennzeichen; Besitzernamen', async () => {
    routes = [
      ['SELECT `firstname`, `lastname` FROM `characters`', (pa) => (pa[0] === 400 ? [{ firstname: 'Carl', lastname: 'Test' }] : [])],
      ['SELECT `name` FROM `business`', () => [{ name: 'Burger Shot' }]],
      ['WHERE cv.`id` = ?', () => [{ id: 155, numberPlate: null, ownerCharacterID: 400, fractionID: null, businessID: null, displayName: 'Blista' }]],
      [
        'WHERE cv.`numberPlate` LIKE ?',
        () => [
          { id: 55, numberPlate: 'ab123', ownerCharacterID: 400, fractionID: 0, businessID: 0, displayName: 'Sultan' },
          { id: 300, numberPlate: 'x155', ownerCharacterID: 0, fractionID: 0, businessID: 3, displayName: null },
        ],
      ],
    ];
    await K.searchVehicle(fib.player, '155', 'fib');
    const res = lastJson(3, 'laptop_fib_setVehicleData');
    expect(res).toEqual([
      { id: 1550, name: 'Faggio', plate: 'UNANGEMELDET', owner: 'Unbekannt' },
      { id: 155, name: 'Blista', plate: 'UNANGEMELDET', owner: 'Unbekannt' },
      { id: 55, name: 'Sultan', plate: 'AB123', owner: 'Carl Test' },
      { id: 300, name: 'Unbekannt', plate: 'X155', owner: 'Burger Shot' },
    ]);
    expect(queried.find((q) => q.sql.includes('LIKE ?'))!.params).toEqual(['%155%']);
    expect(queried.find((q) => q.sql.includes('cv.`id` = ?'))!.params).toEqual([155]);
  });
  it('Fraktionsfahrzeug zeigt Fraktionsnamen; Prefix GOVERMENT', async () => {
    await K.searchVehicle(lspd.player, 'lspd', 'lspd');
    expect(lastJson(1, 'laptop_lspd_setVehicleData')).toEqual([{ id: 56, name: 'Polizei', plate: 'LSPD1', owner: 'San Andreas Police Department' }]);
    expect(queried.some((q) => q.sql.includes('cv.`id` = ?'))).toBe(false);
  });
});

describe('Registrierung', () => {
  it('Bestand ohne [RemoteEvent]; AKTEFALL 15.12.2026: nur die Fall-Ereignisse je Akten-Prefix', async () => {
    const ev = await import('../src/server/core/events');
    const before = new Set(ev.registeredEventNames());
    A.registerLaptopAkte();
    K.registerLaptopKennzeichen();
    const added = ev.registeredEventNames().filter((n) => !before.has(n));
    expect(added.sort()).toEqual(A.AKTE_PREFIXES.flatMap((pr) => A.AKTE_CASE_ACTIONS.map((a) => `laptop_${pr}_${a}`)).sort());
  });
});

/* ------------------------------------------------------------------ */
/*  AKTEFALL 15.12.2026: Fälle (docs/specs/AKTEFALL-akten-faelle.md)   */
/* ------------------------------------------------------------------ */
describe('AKTEFALL – Fälle', () => {
  const caseRow = (over: Record<string, unknown> = {}) => ({
    id: 7,
    character_id: 400,
    title: 'Raubüberfall Juwelier',
    legacy: 0,
    creator_character_id: 300, // Fiona (FIB) hat den Fall angelegt
    creator_name: 'Agent Fiona Test',
    creator_service_number: 'FIB-12',
    fraction_id: 3,
    created_at: '2026-12-15 10:00:00',
    updated_at: null,
    updated_by: '',
    review: 0,
    review_by_character_id: null,
    review_by_name: '',
    review_reason: '',
    review_at: null,
    review_cleared_by: '',
    review_cleared_at: null,
    ...over,
  });
  const caseInserts = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `character_crime_case`'));
  const crimeInserts = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `character_crime`'));
  const CRIMES = JSON.stringify([
    { category: 1, paragraph: 100, text: 'egal', he: 99, price: 99 },
    { category: 1, paragraph: 101 },
  ]);

  it('Fall anlegen ohne bzw. mit zu kurzer/zu langer Begründung wird abgelehnt – nichts geschrieben', async () => {
    expect(await A.createCase(lspd.player, 400, '', CRIMES, 'lspd')).toMatch(/Begründung\/Titel/);
    expect(await A.createCase(lspd.player, 400, '   \n\t ', CRIMES, 'lspd')).toMatch(/Begründung\/Titel/);
    expect(await A.createCase(lspd.player, 400, 'ab', CRIMES, 'lspd')).toMatch(/mind\. 3 Zeichen/);
    expect(await A.createCase(lspd.player, 400, 'x'.repeat(81), CRIMES, 'lspd')).toMatch(/höchstens 80 Zeichen/);
    expect(await A.createCase(lspd.player, 400, 'Raubüberfall Juwelier', '[]', 'lspd')).toBe('Bitte mindestens ein Delikt auswählen!');
    expect(await A.createCase(lspd.player, 400, 'Raubüberfall Juwelier', 'kaputt', 'lspd')).toBe('Ungültige Auswahl der Delikte!');
    expect(executed).toEqual([]);
  });

  it('Fall anlegen: Ersteller (ID, Name, Dienstnummer), Fraktion, Einträge mit case_id, Kategorie/Preis aus dem Katalog, Mail, Meldung', async () => {
    lspd.dienstnummer = 'PD-104';
    expect(await A.createCase(lspd.player, 400, '  Raubüberfall   Juwelier ', CRIMES, 'lspd')).toBeNull();
    expect(caseInserts()).toHaveLength(1);
    expect(caseInserts()[0]!.params).toEqual([400, 'Raubüberfall Juwelier', 100, 'Corporal Anna Test', 'PD-104', 2]);
    const ins = crimeInserts();
    expect(ins).toHaveLength(1); // ein mehrzeiliges INSERT in der Transaktion
    expect(ins[0]!.sql).toContain('`case_id`');
    expect(ins[0]!.params).toEqual([400, 1, 100, 'Corporal Anna Test', 1, 400, 1, 101, 'Corporal Anna Test', 1]);
    // reines Bußgeld (§100) → Bußgeldmail; §101 hat Haft → keine
    const mails = executed.filter((e) => e.sql.includes('INSERT INTO `character_emails`'));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.params.slice(4)).toEqual([263.5, 1, 100]);
    expect(executed.filter((e) => e.sql.includes('log_lspd_akten')).map((e) => e.params)).toEqual([
      [400, 1, 100, 100, 1],
      [400, 1, 101, 100, 1],
    ]);
    expect(notes(3).map((n) => n.text)).toContain('Corporal Anna Test hat für Carl Test den Fall „Raubüberfall Juwelier“ angelegt (2 Delikte, 10 HE, 1263.5 $)!');
    lspd.dienstnummer = '';
  });

  it('Fall anlegen im Spezialdienst: Codename als Ersteller, keine Dienstnummer (Codename bleibt anonym)', async () => {
    lspd.specialduty = true;
    lspd.swatcn = 'Falke';
    lspd.dienstnummer = 'PD-104';
    expect(await A.createCase(lspd.player, 400, 'Geiselnahme Bank', '[{"category":1,"paragraph":101}]', 'lspd')).toBeNull();
    expect(caseInserts()[0]!.params).toEqual([400, 'Geiselnahme Bank', 100, 'Falke', '', 2]);
    lspd.swatcn = '';
    lspd.dienstnummer = '';
  });

  it('Fall anlegen: nicht im Dienst / falsche Fraktion → nichts', async () => {
    lspd.duty = false;
    expect(await A.createCase(lspd.player, 400, 'Raubüberfall Juwelier', CRIMES, 'lspd')).toBe('Nur im Dienst');
    expect(await A.createCase(fib.player, 400, 'Raubüberfall Juwelier', CRIMES, 'lspd')).toBe('Nur im Dienst');
    expect(executed).toEqual([]);
  });

  it('Delikte zu bestehendem Fall: nur Fall derselben Person, case_id gesetzt, Änderung vermerkt', async () => {
    routes = [['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow({ character_id: 999 })]]];
    expect(await A.addCrimesToCase(lspd.player, 400, 7, CRIMES, 'lspd')).toBe('Dieser Fall existiert nicht mehr!');
    expect(executed).toEqual([]);
    routes = [['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow()]]];
    expect(await A.addCrimesToCase(lspd.player, 400, 7, '[{"category":1,"paragraph":101}]', 'lspd')).toBeNull();
    expect(crimeInserts()[0]!.params).toEqual([400, 1, 101, 'Corporal Anna Test', 7]);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `character_crime_case` SET `updated_at` = NOW()') && e.params.join() === 'Corporal Anna Test,7')).toBe(true);
  });

  it('Rechte: fremden Fall umbenennen/überprüfen erst ab Mindestrang (Standard 7), Ersteller immer; eigene Akte nie', async () => {
    routes = [['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow()]]];
    expect(A.S_CASE_MANAGE_MIN_RANK.get()).toBe(7);
    // Anna (Rang 5) ist nicht Ersteller → abgelehnt
    expect(await A.renameCase(lspd.player, 400, 7, 'Raub Juwelier Vinewood', 'lspd')).toMatch(/Nur der Ersteller oder ab Rang 7/);
    expect(await A.setCaseReview(lspd.player, 400, 7, true, 'Zeugen widersprüchlich', 'lspd')).toMatch(/Nur der Ersteller oder ab Rang 7/);
    expect(executed).toEqual([]);
    // Ersteller (Fiona, Rang 4) darf
    expect(await A.renameCase(fib.player, 400, 7, 'Raub Juwelier Vinewood', 'fib')).toBeNull();
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `character_crime_case` SET `title` = ?'))!;
    expect(upd.params).toEqual(['Raub Juwelier Vinewood', 'Special Agent Fiona Test', 7]);
    // Rang 7 darf fremde Fälle
    lspd.fracRank = 7;
    expect(await A.renameCase(lspd.player, 400, 7, 'Raub Juwelier Vinewood 2', 'lspd')).toBeNull();
    // eigene Akte: nie (auch nicht ab Rang 7)
    routes = [['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow({ character_id: 100 })]]];
    expect(await A.setCaseReview(lspd.player, 100, 7, true, 'Zeugen widersprüchlich', 'lspd')).toBe('Du kannst deine eigene Akte nicht bearbeiten!');
    expect(await A.deleteCase(lspd.player, 100, 7, 'lspd')).toBe('Du kannst deine eigene Akte nicht bearbeiten!');
  });

  it('Fallüberprüfung: Pflicht-Begründung; markieren speichert wer/warum/wann atomar; aufheben speichert wer/wann', async () => {
    routes = [['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow()]]];
    expect(await A.setCaseReview(fib.player, 400, 7, true, ' x ', 'fib')).toMatch(/Bitte begründen/);
    expect(executed).toEqual([]);
    expect(await A.setCaseReview(fib.player, 400, 7, true, 'Zeugen  widersprüchlich', 'fib')).toBeNull();
    const on = executed.find((e) => e.sql.startsWith('UPDATE `character_crime_case` SET `review` = 1'))!;
    expect(on.sql).toContain('`review_at` = NOW()');
    expect(on.sql).toContain('AND `review` = 0');
    expect(on.params).toEqual([300, 'Special Agent Fiona Test', 'Zeugen widersprüchlich', 7]);
    expect(notes(1).map((n) => n.text)).toContain('Special Agent Fiona Test hat den Fall „Raubüberfall Juwelier“ von Carl Test als Fallüberprüfung markiert – er zählt bei einer Inhaftierung nicht.');
    executed.length = 0;
    expect(await A.setCaseReview(fib.player, 400, 7, false, '', 'fib')).toBeNull();
    const off = executed.find((e) => e.sql.startsWith('UPDATE `character_crime_case` SET `review` = 0'))!;
    expect(off.sql).toContain('`review_cleared_at` = NOW()');
    expect(off.sql).toContain('AND `review` = 1');
    expect(off.params).toEqual(['Special Agent Fiona Test', 7]);
  });

  it('Fall löschen: Rekrut nie; sonst erst beanspruchen (weich gelöscht), dann Einträge ins Archiv mit Fall-Grund', async () => {
    routes = [
      ['FROM `character_crime_case` k WHERE k.`id` = ?', () => [caseRow({ creator_character_id: 100 })]],
      ['SELECT `id`, `category`, `paragraph`, `case_id` FROM `character_crime`', () => [{ id: 41, category: 1, paragraph: 100, case_id: 7 }, { id: 42, category: 1, paragraph: 101, case_id: 7 }]],
    ];
    lspd.fracRank = 0;
    expect(await A.deleteCase(lspd.player, 400, 7, 'lspd')).toBe('Dein Rang reicht nicht aus, um Akten zu löschen!');
    lspd.fracRank = 1; // Ersteller ab Rang 1
    expect(await A.deleteCase(lspd.player, 400, 7, 'lspd')).toBeNull();
    expect(executed[0]).toEqual({ sql: expect.stringContaining('SET `deleted_at` = NOW()') as unknown as string, params: ['Cadet Anna Test', 7] });
    const sel = queried.find((q) => q.sql.startsWith('SELECT `id`, `category`, `paragraph`, `case_id`'))!;
    expect(sel.sql).toContain('`case_id` = ?');
    expect(sel.params).toEqual([400, 7]);
    const arch = executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))!;
    expect(arch.sql).toContain('`case_id`');
    expect(arch.params).toEqual(['Cadet Anna Test', 'Fall gelöscht: Raubüberfall Juwelier', 41, 42]);
    expect(executed.some((e) => e.sql === 'DELETE FROM `character_crime` WHERE `id` IN (?, ?)')).toBe(true);
    // gesammelte Meldung statt einer je Eintrag
    expect(notes(3).filter((n) => n.text.includes('gelöscht')).map((n) => n.text)).toEqual(['Cadet Anna Test hat den Fall „Raubüberfall Juwelier“ von Carl Test gelöscht!']);
  });

  it('Eintrag gezielt per ID löschen (nur Zeile dieser Person), Regeln wie removeCrime', async () => {
    lspd.fracRank = 0;
    expect(await A.removeCrimeEntry(lspd.player, 400, 41, 'lspd')).toBe('Dein Rang reicht nicht aus, um Akten zu löschen!');
    lspd.fracRank = 5;
    expect(await A.removeCrimeEntry(lspd.player, 400, 41, 'lspd')).toBe('Dieser Akteneintrag existiert nicht mehr!');
    routes = [['SELECT `id`, `category`, `paragraph`, `case_id` FROM `character_crime`', () => [{ id: 41, category: 1, paragraph: 100, case_id: 7 }]]];
    expect(await A.removeCrimeEntry(lspd.player, 400, 41, 'lspd')).toBeNull();
    const sel = queried.find((q) => q.sql.startsWith('SELECT `id`, `category`, `paragraph`, `case_id`'))!;
    expect(sel.sql).toContain('AND `id` = ?');
    expect(sel.params).toEqual([400, 41]);
    expect(executed.some((e) => e.sql === 'DELETE FROM `character_crime` WHERE `id` IN (?)' && e.params[0] === 41)).toBe(true);
    expect(notes(3).at(-1)!.text).toBe('Corporal Anna Test hat die Akte §1 Zu schnell von Carl Test gelöscht!');
  });

  it('Detailansicht: Fälle mit Summen; Einträge in Fallüberprüfung zählen nicht zur Haft/zum Betrag; Knöpfe je Betrachter; keine Ersteller-ID', async () => {
    routes = [
      ['FROM `character_crime_archive`', () => []],
      [
        'FROM `character_crime_case` k LEFT JOIN',
        () => [caseRow({ id: 8, title: 'Schlägerei', review: 1, review_by_name: 'Captain X', review_reason: 'Notwehr prüfen', review_at: '2026-12-15 11:00:00' }), caseRow()],
      ],
      [
        'FROM `character_crime`',
        () => [
          { id: 1, category: 1, paragraph: 100, givenBy: 'A', dateTime: '2026-12-15 10:00:00', case_id: 7 },
          { id: 2, category: 1, paragraph: 101, givenBy: 'A', dateTime: '2026-12-15 10:00:00', case_id: 8 },
          { id: 3, category: 1, paragraph: 101, givenBy: 'Staat', dateTime: '2026-12-15 10:00:00', case_id: null },
        ],
      ],
    ];
    lspd.fracRank = 5;
    await A.detailActive(lspd.player, 400, 'lspd');
    const d = lastJson(1, 'laptop_lspd_setdetailActive');
    expect(d).toMatchObject({ crimeTime: 10, crimePay: 1263.5, reviewTime: 10, reviewPay: 1000, caseManageMinRank: 7 });
    expect(d.crime.map((c: { crimeId: number; caseId: number | null; review: boolean }) => [c.crimeId, c.caseId, c.review])).toEqual([
      [1, 7, false],
      [2, 8, true],
      [3, null, false],
    ]);
    expect(d.cases.map((k: { id: number; status: string; openCount: number; time: number; pay: number; canManage: boolean; canDelete: boolean }) => [k.id, k.status, k.openCount, k.time, k.pay, k.canManage, k.canDelete])).toEqual([
      [8, 'review', 1, 10, 1000, false, false],
      [7, 'open', 1, 0, 263.5, false, false],
    ]);
    expect(d.cases[0]).toMatchObject({ title: 'Schlägerei', reviewBy: 'Captain X', reviewReason: 'Notwehr prüfen', reviewAt: '15.12.2026 11:00:00', createdBy: 'Agent Fiona Test', createdByServiceNumber: 'FIB-12', fractionId: 3, createdAt: '15.12.2026 10:00:00' });
    expect(JSON.stringify(d.cases)).not.toContain('creatorCharacterId');
    // Ersteller sieht die Knöpfe
    await A.detailActive(fib.player, 400, 'fib');
    const f = lastJson(3, 'laptop_fib_setdetailActive');
    expect(f.cases.map((k: { canManage: boolean; canDelete: boolean; own: boolean }) => [k.canManage, k.canDelete, k.own])).toEqual([
      [true, true, true],
      [true, true, true],
    ]);
  });

  it('Zwangsvollstreckung zählt keine Fälle in Fallüberprüfung', async () => {
    routes = [['SUM(cp.`price`)', () => [{ total: 0 }]]];
    await A.checkAndAddZwangsvollstreckung(400);
    const q = queried.find((x) => x.sql.includes('SUM(cp.`price`)'))!;
    expect(q.sql).toContain('NOT EXISTS (SELECT 1 FROM `character_crime_case` rk WHERE rk.`id` = cc.`case_id` AND rk.`review` = 1');
  });

  it('Ereignisse: Begründung über laptop_lspd_akteCaseCreate, Fehler als Meldung ohne neue Detailansicht', async () => {
    const h = handlers.get('laptop_lspd_akteCaseCreate')!.at(-1)!;
    g.source = 1;
    await h(400, '', CRIMES);
    expect(texts(1).at(-1)).toMatch(/Begründung\/Titel/);
    expect(to(1, 'laptop_lspd_setdetailActive')).toHaveLength(0);
    await h(400, 'Raubüberfall Juwelier', CRIMES);
    expect(caseInserts()).toHaveLength(1);
    expect(to(1, 'laptop_lspd_setdetailActive')).toHaveLength(1);
    g.source = 0;
  });
});

describe('AKTEFALL – Bausteine und Migration V099', () => {
  it('Titel/Begründung: Steuerzeichen und Leerraum bereinigt, Grenzen 3–80 bzw. 3–120', async () => {
    const C = await import('../src/server/laptop/akte-cases');
    expect(C.validateCaseTitle('  Raub\u0000überfall \n Juwelier ')).toEqual({ title: 'Raub überfall Juwelier' });
    expect(C.validateCaseTitle('x'.repeat(80))).toEqual({ title: 'x'.repeat(80) });
    expect('error' in C.validateCaseTitle('xy')).toBe(true);
    expect('error' in C.validateReviewReason('y'.repeat(121))).toBe(true);
    expect(C.validateReviewReason(' Notwehr ')).toEqual({ reason: 'Notwehr' });
  });
  it('notInReviewSql: nur feste Bezeichner', async () => {
    const C = await import('../src/server/laptop/akte-cases');
    expect(C.notInReviewSql('cc')).toContain('rk.`id` = cc.`case_id`');
    expect(C.notInReviewSql()).toContain('rk.`id` = `character_crime`.`case_id`');
    expect(() => C.notInReviewSql('cc; DROP TABLE x')).toThrow();
  });
  it('Gesucht-Liste und Strafzettel-Schalter zählen keine Fälle in Fallüberprüfung', async () => {
    const W = await import('../src/server/laptop/wanted');
    expect(W.wantedSumsSql(2)).toContain('AND NOT EXISTS (SELECT 1 FROM `character_crime_case` rk WHERE rk.`id` = cc.`case_id` AND rk.`review` = 1');
    const S = await import('../src/server/world/service-points');
    routes = [['FROM `character_crime`', () => [{ id: 5, category: 1, paragraph: 100 }]]];
    expect(await S.openFines(400)).toEqual([{ id: 5, category: 1, paragraph: 100, price: 263.5, time: 0 }]);
    expect(queried.find((q) => q.sql.includes('FROM `character_crime`'))!.sql).toContain('rk.`review` = 1');
  });
  it('V099: Tabelle, Spalten, Index, Altbestand je Person (nur case_id IS NULL), nichts gelöscht, mit Sicherung', async () => {
    const { AKTE_CASE_MIGRATIONS, LEGACY_CASE_TITLE, LEGACY_CASE_CREATOR } = await import('../src/server/migrations/v099-akte-cases');
    const m = AKTE_CASE_MIGRATIONS[0]!;
    expect(m.version).toBe(99);
    expect(m.backupFirst).toBe(true);
    const sqls: { sql: string; params: readonly unknown[] }[] = [];
    const cols: string[] = [];
    const ctx = {
      db: {
        query: async () => [],
        execute: async (sql: string, params: readonly unknown[] = []) => (sqls.push({ sql, params }), { affectedRows: 3, insertId: 0 }),
      },
      allowStructural: false,
      columnExists: async () => true,
      tableExists: async () => true,
      rowCount: async () => 0,
      addColumnIfMissing: async (t: string, c: string) => (cols.push(`${t}.${c}`), true),
      log: () => undefined,
    };
    await m.up(ctx as never);
    expect(sqls[0]!.sql).toContain('CREATE TABLE IF NOT EXISTS `character_crime_case`');
    expect(cols).toEqual(['character_crime.case_id', 'character_crime_archive.case_id']);
    expect(sqls.some((s) => s.sql.includes('CREATE INDEX IF NOT EXISTS `idx_crime_case`'))).toBe(true);
    const legacy = sqls.find((s) => s.sql.startsWith('INSERT INTO `character_crime_case`'))!;
    expect(legacy.sql).toContain('WHERE cc.`case_id` IS NULL AND NOT EXISTS');
    expect(legacy.sql).toContain('GROUP BY cc.`character_id`');
    expect(legacy.params).toEqual([LEGACY_CASE_TITLE, LEGACY_CASE_CREATOR]);
    const upd = sqls.find((s) => s.sql.startsWith('UPDATE `character_crime`'))!;
    expect(upd.sql).toContain('SET cc.`case_id` = lk.`id` WHERE cc.`case_id` IS NULL');
    expect(sqls.some((s) => /^\s*(DELETE|DROP|TRUNCATE)/i.test(s.sql))).toBe(false);
    // ohne character_crime: nur Tabelle
    sqls.length = 0;
    cols.length = 0;
    await m.up({ ...ctx, tableExists: async () => false } as never);
    expect(sqls).toHaveLength(1);
    expect(cols).toEqual([]);
  });
});

describe('AKTEFALL – Oberfläche und Weiterleitung (statisch)', () => {
  it('AKTE.vue löst jede Fallaktion aus, der Client leitet sie je Prefix weiter; Pflicht-Titel und Fallüberprüfung sichtbar', async () => {
    const { readFileSync } = await import('node:fs');
    const vue = readFileSync('ui/src/components/window/laptopApps/AKTE.vue', 'utf8');
    const client = readFileSync('src/client/modules/laptop.ts', 'utf8');
    for (const a of A.AKTE_CASE_ACTIONS) {
      expect(vue).toMatch(new RegExp(`['_]${a}'`));
      expect(client).toContain(`'${a}'`);
    }
    expect(vue).toContain('Begründung / Fall-Titel (Pflicht)');
    expect(vue).toContain('maxlength="80"');
    expect(vue).toContain('Als Fallüberprüfung markieren');
    // altes und neues Design: jede neue Fall-Klasse mit Farbe hat eine theme-new-Regel
    for (const cls of ['akte_case_group', 'akte_case_badge_open', 'akte_case_badge_review', 'akte_case_review_info', 'akte_case_input', 'akte_case_btn_warn']) {
      expect(vue).toContain(`.${cls} {`);
      expect(vue).toMatch(new RegExp(`body\\.theme-new \\.${cls}[ ,{]`));
    }
  });
});
