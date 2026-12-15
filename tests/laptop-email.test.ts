import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop: E-Mail (LaptopEmailEvent) und Rundmeldung/Sperrzonen (LaptopRundmeldungEvent). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();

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
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
let emails: Row[] = [];
let jailCount = 0;
let claimAffected = 1;
/**
 * AKTEKLAERUNG 15.12.2026: Akteneintrag einer Mail – über Kategorie/Paragraph (alte/unverknüpfte Mails) bzw. per
 * crime_id; archiveRow = Stand beim Archivieren (undefined = wie der gefundene Eintrag, null = inzwischen weg)
 */
let matchRow: Row | null = { id: 55, payable: 1 };
let byIdRow: Row | null = { id: 77, payable: 1 };
let archiveRow: Row | null | undefined = undefined;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    if (sql.includes('AS `payable` FROM `character_crime` cc')) {
      if (sql.includes('cc.`category` = ?')) return (matchRow ? [matchRow] : []) as T[];
      // per ID: archivePayableEntry (2. Abfrage zur selben ID) sieht archiveRow, sonst den Eintrag selbst
      const base = params[0] === 77 ? byIdRow : matchRow && params[0] === matchRow.id ? matchRow : null;
      const seen = queried.filter((q) => q.sql.includes('AS `payable` FROM `character_crime` cc WHERE cc.`id` = ?') && q.params[0] === params[0]).length;
      const archiving = params[0] === 77 ? seen >= 2 : seen >= 1;
      const row = archiving && archiveRow !== undefined ? archiveRow : base;
      return (row ? [row] : []) as T[];
    }
    if (sql.includes('FROM `character_crime`')) return [{ count: jailCount }] as unknown as T[];
    if (sql.includes('SUM(`fine`)')) return [{ total: '175.50' }] as unknown as T[];
    if (sql.includes('FROM `character_emails`')) {
      const [first, second] = params;
      if (sql.startsWith('SELECT *')) return emails.filter((e) => e.character_id === first) as T[];
      return emails.filter((e) => e.id === first && e.character_id === second) as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.includes('SET `paid` = 1')) return { affectedRows: claimAffected, insertId: 0 };
    return { affectedRows: 1, insertId: 1 };
  },
};
(fakeDb as unknown as { transaction: unknown }).transaction = async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb);

type Ch = import('../src/server/character/character').Character;
let lspd8: Ch; // LSPD Rang 8
let lspd7: Ch; // LSPD Rang 7
let fib9: Ch; // FIB Rang 9
let civ: Ch; // Zivilist
let E: typeof import('../src/server/laptop/email');
let R: typeof import('../src/server/laptop/rundmeldung');
let H: typeof import('../src/server/core/hooks');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const announces = (src: number) => to(src, 'announce_send').map((e) => JSON.parse(String(e.args[0])) as { sender: string; text: string; color: string; time: number });
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  E = await import('../src/server/laptop/email');
  R = await import('../src/server/laptop/rundmeldung');
  H = await import('../src/server/core/hooks');
  E.registerLaptopEmail();
  R.registerLaptopRundmeldung();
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
    c.duty = true; // Rundmeldung/Sperrzone nur im Dienst (Audit 12.12.2026)
    chars.characters.set(p.accountId, c);
    return c;
  };
  lspd8 = mk(1, 2, 8, 'Anna');
  lspd7 = mk(2, 2, 7, 'Bert');
  fib9 = mk(3, 3, 9, 'Carl');
  civ = mk(4, 0, 0, 'Dora');
  coords.set(1, [100, 200, 30]);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  jailCount = 0;
  claimAffected = 1;
  matchRow = { id: 55, payable: 1 };
  byIdRow = { id: 77, payable: 1 };
  archiveRow = undefined;
  civ.moneyBank = 1000;
  emails = [
    { id: 1, character_id: 400, sender: 'San Andreas Government', subject: 'Blitzer', body: '<p>Sehr Geehrte &amp; Co,</p>\n<p>Text</p>', date: '2026-12-01 10:20:30', read: 0, fine: '150.00', paid: 0, crime_category: 3, crime_paragraph: 7 },
    { id: 2, character_id: 400, sender: 'San Andreas Police Department', subject: 'Akte erlassen', body: '<p>' + 'x'.repeat(150) + '</p>', date: '2026-12-02 08:00:00', read: 1, fine: '0', paid: 0, crime_category: null, crime_paragraph: null },
    { id: 3, character_id: 400, sender: 'X', subject: 'Bezahlt', body: 'b', date: '2026-12-03 08:00:00', read: 1, fine: '50', paid: 1, crime_category: 1, crime_paragraph: 1 },
    // AKTEKLAERUNG 15.12.2026: Bußgeldmail eines Falls, mit ihrem Akteneintrag verknüpft (crime_id, V100)
    { id: 5, character_id: 400, sender: 'San Andreas Police Department', subject: 'Fall', body: 'f', date: '2026-12-04 08:00:00', read: 0, fine: '250', paid: 0, crime_category: 3, crime_paragraph: 7, crime_id: 77 },
    { id: 9, character_id: 100, sender: 'fremd', subject: 'fremd', body: 'f', date: '2026-12-03 08:00:00', read: 0, fine: '10', paid: 0, crime_category: null, crime_paragraph: null },
  ];
});

describe('E-Mail', () => {
  it('inboxActive liefert die eigenen Mails mit Feldern wie emailData', async () => {
    await call('laptop_email_inboxActive', 4);
    const [ev] = to(4, 'laptop_email_setData');
    expect(ev.args[0]).toBe('emails');
    const list = JSON.parse(String(ev.args[1])) as Record<string, unknown>[];
    expect(list.map((m) => m.id)).toEqual([1, 2, 3, 5]);
    expect(Object.keys(list[0])).toEqual(['id', 'sender', 'subject', 'body', 'date', 'read', 'fine', 'paid', 'preview']);
    expect(list[0]).toMatchObject({ date: '2026-12-01 10:20:30', read: false, fine: 150, paid: false, preview: 'Sehr Geehrte & Co,\nText' });
    expect(String(list[1].preview)).toBe('x'.repeat(100) + '...');
    expect(queried[0].params).toEqual([400]);
    expect(queried[0].sql).toContain('ORDER BY `date` DESC');
  });

  it('markRead ist parametrisiert und auf den eigenen Charakter beschränkt', async () => {
    await call('laptop_email_markRead', 4, 9);
    expect(executed[0]).toEqual({ sql: 'UPDATE `character_emails` SET `read` = 1 WHERE `id` = ? AND `character_id` = ?', params: [9, 400] });
    expect(to(4, 'laptop_email_setData')).toHaveLength(1);
  });

  it('markRead verwirft ungültige IDs (SQL-Injection im Bestand)', async () => {
    await call('laptop_email_markRead', 4, '1 OR 1=1');
    expect(executed).toHaveLength(0);
  });

  it('deleteEmail: unbezahltes Bußgeld gesperrt, Mail ohne Bußgeld löschbar, fremde nicht gefunden', async () => {
    await call('laptop_email_deleteEmail', 4, 1);
    expect(notes(4)).toContain('Diese E-Mail enthält ein unbezahltes Bußgeld und kann nicht gelöscht werden!');
    expect(executed).toHaveLength(0);
    expect(to(4, 'laptop_email_setData')).toHaveLength(1);

    emitted.length = 0;
    await call('laptop_email_deleteEmail', 4, 2);
    expect(notes(4)).toContain('E-Mail wurde erfolgreich gelöscht!');
    expect(executed[0].sql).toContain('DELETE FROM `character_emails` WHERE `id` = ? AND `character_id` = ?');
    expect(executed[0].params).toEqual([2, 400]);

    emitted.length = 0;
    executed.length = 0;
    await call('laptop_email_deleteEmail', 4, 9);
    expect(notes(4)).toContain('E-Mail nicht gefunden!');
    expect(executed).toHaveLength(0);
  });

  it('payFine zieht ab, markiert atomar, archiviert genau einen Akteneintrag (unverknüpfte Mail: zahlbarer gleichen Paragraphs)', async () => {
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(850);
    expect(executed.find((e) => e.sql.includes('SET `paid` = 1'))).toEqual({
      sql: 'UPDATE `character_emails` SET `paid` = 1 WHERE `id` = ? AND `character_id` = ? AND `paid` = 0',
      params: [1, 400],
    });
    expect(executed.find((e) => e.sql.startsWith('UPDATE `characters`'))?.params).toEqual([850, 400]);
    // AKTEKLAERUNG 15.12.2026: alte Mail ohne crime_id → zahlbarer Eintrag zuerst, dann ohne eigene Mail, ohne Fall, ältester
    const sel = queried.find((q) => q.sql.includes('cc.`category` = ?'))!;
    expect(sel.params).toEqual([400, 3, 7]);
    expect(sel.sql).toContain('ORDER BY (NOT EXISTS');
    expect(sel.sql).toContain('EXISTS (SELECT 1 FROM `character_emails` m WHERE m.`crime_id` = cc.`id` AND m.`paid` = 0) ASC, (cc.`case_id` IS NOT NULL) ASC, cc.`id` ASC LIMIT 1');
    // 12.12.2026: Aktenarchiv („Bußgeld bezahlt“), dann Löschen per ID – genau dieser Eintrag
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))?.params).toEqual(['Dora Test', 'Bußgeld bezahlt', 55]);
    expect(executed.filter((e) => e.sql.startsWith('DELETE FROM `character_crime`')).map((e) => e.params)).toEqual([[55]]);
    expect(notes(4)).toContain('Bußgeld in Höhe von $150,00 wurde erfolgreich bezahlt! Das Crime wurde aus Ihrer Akte entfernt.');
  });

  it('payFine: Akteneintrag schon archiviert → Mail erledigt, keine Buchung (Audit 12.12.2026)', async () => {
    matchRow = null;
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(1000);
    expect(executed).toEqual([{ sql: 'UPDATE `character_emails` SET `paid` = 1 WHERE `id` = ? AND `character_id` = ?', params: [1, 400] }]);
    expect(notes(4)).toContain('Der zugehörige Akteneintrag existiert nicht mehr (z.B. nach Inhaftierung) – das Bußgeld entfällt.');
  });

  it('AKTEKLAERUNG 15.12.2026: Bußgeld einer Akte in Klärung – Mail bleibt offen, keine Buchung; Haft-Sperre ohne Akten in Klärung', async () => {
    matchRow = { id: 55, payable: 0 };
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(1000);
    expect(executed).toEqual([]);
    expect(notes(4)).toContain('Dieses Bußgeld gehört zu einer Akte in Klärung und kann derzeit nicht bezahlt werden.');
    const jail = queried.find((q) => q.sql.includes('cp.`jailtime` > 0'))!;
    expect(jail.sql).toContain('rk.`id` = cc.`case_id` AND rk.`review` = 1 AND rk.`review_until` > NOW()');
  });

  it('AKTEKLAERUNG 15.12.2026: verknüpfte Mail (crime_id) bezahlt genau ihren Eintrag – nie einen gleichen Paragraphen eines anderen Falls', async () => {
    await call('laptop_email_payFine', 4, 5);
    expect(civ.moneyBank).toBe(750);
    expect(queried.some((q) => q.sql.includes('cc.`category` = ?'))).toBe(false); // keine Suche nach „irgendeinem“ Eintrag
    const byId = queried.filter((q) => q.sql.includes('AS `payable` FROM `character_crime` cc WHERE cc.`id` = ?'));
    expect(byId.map((q) => q.params)).toEqual([
      [77, 400],
      [77, 400],
    ]);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))?.params).toEqual(['Dora Test', 'Bußgeld bezahlt', 77]);
  });

  it('AKTEKLAERUNG 15.12.2026: verknüpfter Eintrag in Klärung → nicht zahlbar, auch wenn ein anderer gleicher Paragraph zahlbar wäre', async () => {
    byIdRow = { id: 77, payable: 0 };
    matchRow = { id: 55, payable: 1 }; // z. B. Blitzer gleichen Paragraphs – darf NICHT stattdessen getilgt werden
    await call('laptop_email_payFine', 4, 5);
    expect(civ.moneyBank).toBe(1000);
    expect(executed).toEqual([]);
    expect(notes(4)).toContain('Dieses Bußgeld gehört zu einer Akte in Klärung und kann derzeit nicht bezahlt werden.');
  });

  it('payFine: Eintrag verschwindet beim Archivieren → Betrag erstattet, Mail erledigt', async () => {
    archiveRow = null;
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(1000);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))).toBe(false);
    expect(notes(4)).toContain('Der zugehörige Akteneintrag existiert nicht mehr (z.B. nach Inhaftierung) – das Bußgeld entfällt.');
  });

  it('AKTEKLAERUNG 15.12.2026: Akte wird während der Zahlung in Klärung gesetzt → Betrag erstattet, Mail wieder offen', async () => {
    archiveRow = { id: 55, payable: 0 };
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(1000);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))).toBe(false);
    expect(executed.find((e) => e.sql.includes('SET `paid` = 0'))?.params).toEqual([1, 400]);
    expect(notes(4)).toContain('Dieses Bußgeld gehört zu einer Akte in Klärung und kann derzeit nicht bezahlt werden.');
  });

  it('payFine: doppelte Zahlung wird verhindert', async () => {
    claimAffected = 0;
    await call('laptop_email_payFine', 4, 1);
    expect(civ.moneyBank).toBe(1000);
    expect(notes(4)).toContain('Dieses Bußgeld wurde bereits bezahlt!');
  });

  it('payFine: bereits bezahlt, kein Bußgeld, zu wenig Geld, Haftzeit-Akte', async () => {
    await call('laptop_email_payFine', 4, 3);
    expect(notes(4)).toContain('Dieses Bußgeld wurde bereits bezahlt!');
    await call('laptop_email_payFine', 4, 2);
    expect(notes(4)).toContain('Diese E-Mail enthält kein Bußgeld!');
    civ.moneyBank = 10;
    await call('laptop_email_payFine', 4, 1);
    expect(notes(4)).toContain('Du hast nicht genug Geld auf deinem Bankkonto! Benötigt: $150,00');
    civ.moneyBank = 1000;
    jailCount = 1;
    emitted.length = 0;
    await call('laptop_email_payFine', 4, 1);
    expect(notes(4)).toEqual([]);
    expect(civ.moneyBank).toBe(1000);
    expect(executed).toHaveLength(0);
  });

  it('createFineEmail, createCrimeRemovedEmail, getOpenFineSum', async () => {
    await E.createFineEmail({ characterId: 400, firstname: 'Dora', lastname: 'Test', gender: true }, 1250, '§1 Test', 2, 5, 3);
    const ins = executed[0];
    expect(ins.sql).toContain('INSERT INTO `character_emails`');
    expect(ins.params.slice(0, 3)).toEqual([400, 'Federal Investigation Bureau', 'Bußgeldbescheid – §1 Test']);
    expect(String(ins.params[3])).toContain('<p>Sehr Geehrter Dora Test,</p>');
    expect(String(ins.params[3])).toContain('<p>Bußgeld: $1.250,00</p>');
    expect(ins.params.slice(4)).toEqual([1250, 2, 5]);
    expect(to(4, 'laptop_email_newEmail')).toHaveLength(1);
    // ohne Akteneintrag-ID keine Verknüpfung (Blitzer, alte Aufrufe)
    expect(executed.some((e) => e.sql.includes('SET `crime_id`'))).toBe(false);
    await E.createCrimeRemovedEmail({ characterId: 400, firstname: 'Dora', lastname: 'Test', gender: false }, '§2', 1, 2);
    expect(executed[1].params.slice(1, 3)).toEqual(['San Andreas Police Department', 'Akte erlassen – §2']);
    expect(String(executed[1].params[3])).toContain('Sehr Geehrte Dora Test');
    expect(executed[1].params.slice(4)).toEqual([0, 1, 2]);
    expect(await E.getOpenFineSum(400)).toBe(175.5);
  });

  it('AKTEKLAERUNG 15.12.2026: createFineEmail mit Akteneintrag-ID verknüpft die neue Mail (crime_id), nur für den eigenen Charakter', async () => {
    await E.createFineEmail({ characterId: 400, firstname: 'Dora', lastname: 'Test', gender: true }, 263.5, '§1 Zu schnell', 1, 100, 2, 77);
    const link = executed.find((e) => e.sql.includes('SET `crime_id`'))!;
    expect(link).toEqual({ sql: 'UPDATE `character_emails` SET `crime_id` = ? WHERE `id` = ? AND `character_id` = ?', params: [77, 1, 400] });
  });
});

describe('Rundmeldung', () => {
  afterEach(() => {
    R.resetZonesForTests();
    vi.useRealTimers();
  });

  it('sendNotification: nur eigene Fraktion des Präfixes ab Rang 7', () => {
    R.sendNotification(lspd7.player, 'Hallo', 'lspd');
    const [a] = announces(4);
    expect(a).toEqual({ sender: 'LSPD', text: 'Hallo', time: 20000, color: '#2f6fcc' }); // Staats-Rundmeldung blau (12.12.2026)
    emitted.length = 0;
    R.sendNotification(lspd7.player, 'Hallo', 'fib');
    R.sendNotification(civ.player, 'Hallo', 'lspd');
    lspd7.fracRank = 6;
    R.sendNotification(lspd7.player, 'Hallo', 'lspd');
    lspd7.fracRank = 7;
    lspd8.duty = false;
    R.sendNotification(lspd8.player, 'Hallo2', 'lspd'); // außer Dienst
    lspd8.duty = true;
    R.sendNotification(lspd7.player, 'Hallo3', 'lspd'); // Abstand 30 s
    expect(announces(4)).toEqual([]);
  });

  it('GOVERMENT-Präfix gilt für Fraktion 6 (ToLower)', () => {
    expect(R.isAllowedFractionForEvent(6, 'GOVERMENT')).toBe(true);
    expect(R.isAllowedFractionForEvent(7, 'GOVERMENT')).toBe(false);
    expect(R.isAllowedFractionForEvent(0, 'lspd')).toBe(false);
  });

  it('announceZone: Rang 8, Radius 10–500, Blips, Ansage, Liste, Wiederholung, Aufheben', async () => {
    vi.useFakeTimers();
    R.announceZone(lspd7.player, 'Pier', 100, 'lspd');
    R.announceZone(lspd8.player, 'Pier', 501, 'lspd');
    R.announceZone(lspd8.player, '   ', 100, 'lspd');
    expect(R.activeZoneList()).toEqual([]);

    R.announceZone(lspd8.player, ' Pier ', 100, 'lspd');
    expect(R.activeZoneList()).toEqual([{ id: 1, name: 'Pier', position: { x: 100, y: 200, z: 30 }, radius: 100, creatorName: 'Anna Test', creatorFractionID: 2 }]);
    expect(announces(4)[0]).toEqual({
      sender: 'LSPD',
      text: ' Pier  (+100m) ist ab sofort eine Sperrzone. Unbefugtes betreten oder befahren wird mit einer Festnahme geahndet!',
      time: 20000,
      color: '#2f6fcc',
    });
    expect(to(4, 'client:createZoneBlip')[0].args).toEqual([1, 100, 200, 30, 100]);
    // Liste an Staatsfraktionen ab Rang 8 (FIB auch unter eigenem Präfix), nicht an Rang 7 / Zivilisten
    expect(JSON.parse(String(to(1, 'laptop_lspd_setZones')[0].args[0]))).toEqual([{ id: 1, name: 'Pier', radius: 100, creatorName: 'Anna Test' }]);
    expect(to(3, 'laptop_fib_setZones')).toHaveLength(1);
    expect(to(2, 'laptop_lspd_setZones')).toHaveLength(0);
    expect(to(4, 'laptop_lspd_setZones')).toHaveLength(0);

    emitted.length = 0;
    vi.advanceTimersByTime(R.ZONE_ANNOUNCE_INTERVAL_MS);
    expect(announces(4)).toHaveLength(1);

    emitted.length = 0;
    R.getZones(fib9.player, 'fib');
    expect(to(3, 'laptop_fib_setZones')).toHaveLength(1);
    R.getZones(lspd7.player, 'lspd');
    expect(to(2, 'laptop_lspd_setZones')).toHaveLength(0);

    // Neuer Spieler bekommt die Blips beim Spawn
    emitted.length = 0;
    await H.hooks.characterSpawned.run(civ.player);
    expect(to(4, 'client:createZoneBlip')).toHaveLength(1);

    emitted.length = 0;
    R.cancelZone(lspd8.player, 0, 'lspd');
    expect(R.activeZoneList()).toEqual([]);
    expect(announces(4)[0].text).toBe("Die Sperrzone 'Pier' wurde aufgehoben. Vielen dank für ihre Kooperation und Geduld!");
    expect(notes(3)).toContain("Anna Test hat die Sperrzone 'Pier' aufgehoben.");
    expect(notes(4)).toEqual([]);
    expect(to(4, 'client:removeZoneBlip')[0].args).toEqual([1]);

    emitted.length = 0;
    vi.advanceTimersByTime(R.ZONE_ANNOUNCE_INTERVAL_MS * 2);
    expect(announces(4)).toEqual([]);

    R.cancelZone(lspd8.player, 5, 'lspd');
    expect(notes(1)).toContain('Es existiert aktuell keine Sperrzone.');
  });

  it('cancelZone (Audit 12.12.2026): nur im Dienst; ID 0 nur für Zonen der eigenen Fraktion', () => {
    vi.useFakeTimers();
    R.announceZone(lspd8.player, 'Pier', 100, 'lspd');
    const [zone] = R.activeZoneList();
    R.cancelZone(fib9.player, 0, 'fib');
    expect(R.activeZoneList()).toHaveLength(1);
    expect(notes(3)).toContain('Es existiert aktuell keine Sperrzone.');
    fib9.duty = false;
    R.cancelZone(fib9.player, zone!.id, 'fib');
    expect(R.activeZoneList()).toHaveLength(1);
    expect(notes(3)).toContain('Du bist nicht im Dienst!');
    fib9.duty = true;
    R.cancelZone(fib9.player, zone!.id, 'fib');
    expect(R.activeZoneList()).toEqual([]);
  });

  it('parseZoneMarker (13.12.2026): kein Marker, gültig, nicht endlich/kein Zahlwert, außerhalb der Karte', () => {
    expect(R.parseZoneMarker(undefined, undefined)).toEqual({ kind: 'none' });
    expect(R.parseZoneMarker(null, null)).toEqual({ kind: 'none' });
    expect(R.parseZoneMarker(-1200.5, 3400.25)).toEqual({ kind: 'ok', x: -1200.5, y: 3400.25 });
    expect(R.parseZoneMarker(4900, -5200)).toEqual({ kind: 'ok', x: 4900, y: -5200 }); // Cayo Perico
    const b = R.ZONE_MAP_BOUNDS;
    expect(R.parseZoneMarker(b.minX, b.maxY).kind).toBe('ok');
    for (const [x, y] of [
      [100, undefined], [undefined, 100], [Number.NaN, 0], [0, Number.POSITIVE_INFINITY], ['100', '200'], [{}, 1],
      [b.minX - 1, 0], [b.maxX + 1, 0], [0, b.minY - 1], [0, b.maxY + 1], [1e9, 1e9],
    ] as [unknown, unknown][]) {
      expect(R.parseZoneMarker(x, y)).toEqual({ kind: 'invalid' });
    }
  });

  it('announceZone (13.12.2026): Mittelpunkt am Kartenmarker, sonst Spielerposition; ungültiger Marker abgelehnt', () => {
    vi.useFakeTimers();
    R.announceZone(lspd8.player, 'Markt', 50, 'lspd', -500.5, 1200);
    expect(R.activeZoneList()[0]!.position).toEqual({ x: -500.5, y: 1200, z: 0 });
    expect(to(4, 'client:createZoneBlip')[0].args).toEqual([1, -500.5, 1200, 0, 50]);
    expect(notes(1)).toContain('Sperrzone am Kartenmarker erstellt.');

    emitted.length = 0;
    R.announceZone(lspd8.player, 'Pier', 60, 'lspd');
    expect(R.activeZoneList()[1]!.position).toEqual({ x: 100, y: 200, z: 30 });
    expect(to(4, 'client:createZoneBlip')[0].args).toEqual([2, 100, 200, 30, 60]);
    expect(notes(1)).toContain('Kein Kartenmarker gesetzt – Sperrzone an deiner Position erstellt.');

    emitted.length = 0;
    R.announceZone(lspd8.player, 'Meer', 60, 'lspd', 99_999, 0);
    R.announceZone(lspd8.player, 'Kaputt', 60, 'lspd', Number.NaN, 5);
    R.announceZone(lspd8.player, 'Halb', 60, 'lspd', 10, undefined);
    expect(R.activeZoneList()).toHaveLength(2);
    expect(notes(1)).toContain('Der Kartenmarker liegt außerhalb der Karte.');
    expect(to(4, 'client:createZoneBlip')).toHaveLength(0);
    expect(announces(4)).toEqual([]);
  });

  it('ZONE_ANNOUNCE_ARGS: Marker-Argumente optional, Name/Radius weiter geprüft', () => {
    const parse = (...a: unknown[]) => R.ZONE_ANNOUNCE_ARGS.map((s, i) => s.parse(a[i]));
    expect(parse('Pier', 100)).toEqual(['Pier', 100, null, null]);
    expect(parse('Pier', 100, 1.5, -2.5)).toEqual(['Pier', 100, 1.5, -2.5]);
    expect(() => parse('Pier', 'x')).toThrow();
  });

  it('sendMessage: Szenarien mit Texten des Bestands', () => {
    R.sendMessage(lspd8.player, 'juwelier', 'lspd');
    // Audit 12.12.2026: Abstand wie bei Rundmeldungen
    R.sendMessage(lspd8.player, 'warentransportend', 'lspd');
    expect(notes(1)).toContain('Bitte warte kurz vor der nächsten Rundmeldung.');
    R.resetZonesForTests();
    R.sendMessage(lspd8.player, 'warentransportend', 'lspd');
    R.sendMessage(lspd8.player, 'unbekannt', 'lspd');
    R.sendMessage(lspd7.player, 'casino', 'lspd');
    expect(announces(4).map((a) => [a.sender, a.text, a.color])).toEqual([
      ['LSPD', 'Der Juwelier und die Umgebung sind ab sofort eine Sperrzone. Unbefugtes betreten oder befahren wird mit einer Festnahme geahndet!', '#2f6fcc'],
      ['LSPD', 'Der staatliche Warentransport ist abgeschlossen. Die Sperrungen werden aufgehoben.', '#2f6fcc'],
    ]);
  });
});
