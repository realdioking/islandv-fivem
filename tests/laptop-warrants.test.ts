import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Haftbefehle mit Kopfgeld (13.12.2026, src/server/laptop/warrants.ts) */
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
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
let affected: (sql: string, params: readonly SqlParam[]) => number = () => 1;
let transactions = 0;
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: affected(sql, params), insertId: 77 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    transactions++;
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let W: typeof import('../src/server/laptop/warrants');
let settings: typeof import('../src/server/core/server-settings');
let rights: typeof import('../src/server/fraction/member-rights');
let hooks: typeof import('../src/server/core/hooks').hooks;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const lastData = (src: number, win: string) => {
  const e = to(src, 'laptop_warrants_setData').filter((x) => x.args[0] === win).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Record<string, unknown>) : undefined;
};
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
const sqlOf = (part: string) => executed.filter((e) => e.sql.includes(part));
const crimes = JSON.stringify([{ category: 1, paragraph: 10 }, { category: 2, paragraph: 20 }]);
const activeRow = (over: Row = {}): Row => ({
  id: 5,
  target_character_id: 600,
  target_name: 'Ziel Person',
  crimes: JSON.stringify([{ category: 1, paragraph: 10, text: 'Diebstahl' }]),
  reason: 'Flucht',
  bounty: 1000,
  status: 'active',
  issued_by_character_id: 100,
  issued_by_name: 'Richter',
  issued_at: '2026-12-13 10:00:00',
  expires_at: '2026-12-20 10:00:00',
  closed_at: null,
  closed_by_name: null,
  ...over,
});

let judge: Ch; // 1: DOJ Rang 8 (über Standard-Mindestrang 7)
let clerk: Ch; // 2: DOJ Rang 3 (ohne Recht)
let cop: Ch; // 3: SAPD im Dienst
let agent: Ch; // 4: FIB im Dienst
let gang: Ch; // 5: Gang
let target: Ch; // 6: Zielperson
let offCop: Ch; // 7: SAPD außer Dienst

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  settings = await import('../src/server/core/server-settings');
  rights = await import('../src/server/fraction/member-rights');
  hooks = (await import('../src/server/core/hooks')).hooks;
  const akte = await import('../src/server/laptop/akte');
  respond = (sql) => {
    if (sql.includes('FROM `crime_paragraph`'))
      return [
        { paragraph_id: 10, paragraph_text: 'Diebstahl', category_id: 1, category: 'StGB', price: 500, jailtime: 10 },
        { paragraph_id: 20, paragraph_text: 'Raub', category_id: 2, category: 'Schwer', price: 900, jailtime: 20 },
      ];
    if (sql.includes('FROM `crime_category`'))
      return [
        { id: 1, category: 'StGB' },
        { id: 2, category: 'Schwer' },
      ];
    return [];
  };
  await akte.loadParagraphs(fakeDb as unknown as Queryable);
  W = await import('../src/server/laptop/warrants');
  W.registerLaptopWarrants();
  judge = await mk(1, 'Judge');
  clerk = await mk(2, 'Clerk');
  cop = await mk(3, 'Cop');
  agent = await mk(4, 'Agent');
  gang = await mk(5, 'Gang');
  target = await mk(6, 'Ziel');
  offCop = await mk(7, 'Off');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  transactions = 0;
  respond = () => [];
  affected = () => 1;
  settings.resetSettingValues();
  rights.resetMemberRightsCache();
  const base = { aduty: false, specialduty: false, duty: true, moneyBank: 0 };
  Object.assign(judge, base, { fractionId: 6, fracRank: 8 });
  Object.assign(clerk, base, { fractionId: 6, fracRank: 3 });
  Object.assign(cop, base, { fractionId: 2, fracRank: 5 });
  Object.assign(agent, base, { fractionId: 3, fracRank: 5 });
  Object.assign(gang, base, { fractionId: 12, fracRank: 11 });
  Object.assign(target, base, { fractionId: 0, fracRank: 0 });
  Object.assign(offCop, base, { fractionId: 2, fracRank: 5, duty: false });
});

/** Standard-Antworten: Zielperson existiert, kein aktiver Haftbefehl */
const targetExists = (sql: string): Row[] => (sql.includes('FROM `characters` WHERE `id` = ?') ? [{ id: 600, firstname: 'Ziel', lastname: 'Person' }] : []);

describe('Recht issueWarrant (Einzelrechte, Mindestrang als Einstellung)', () => {
  it('DOJ ab Einstellung warrants.minRank automatisch, darunter nicht; andere Fraktionen nie', async () => {
    expect(rights.implicitRight(judge, 'issueWarrant')).toBe(true);
    expect(rights.implicitRight(clerk, 'issueWarrant')).toBe(false);
    expect(rights.implicitRight(cop, 'issueWarrant')).toBe(false);
    expect(rights.rightsForFraction(6).map((r) => r.key)).toContain('issueWarrant');
    expect(rights.rightsForFraction(2).map((r) => r.key)).not.toContain('issueWarrant');
    await settings.setSetting(fakeDb as unknown as Queryable, 'warrants.minRank', 3, 1);
    expect(rights.implicitRight(clerk, 'issueWarrant')).toBe(true);
    await settings.setSetting(fakeDb as unknown as Queryable, 'warrants.minRank', 9, 1);
    expect(rights.implicitRight(judge, 'issueWarrant')).toBe(false);
  });
  it('vergebenes Einzelrecht wirkt auch unter dem Mindestrang', async () => {
    respond = (sql) => (sql.includes('FROM `fraction_member_rights`') ? [{ 1: 1 }] : []);
    expect(await W.canIssue(clerk)).toBe(true);
  });
});

describe('Ausstellen', () => {
  it('ohne Recht, außer Dienst oder fremde Fraktion: abgelehnt, nichts gebucht', async () => {
    expect(await W.issueWarrant(clerk.player, 600, crimes, 'Grund', 0, 7)).toBe('Du bist dazu nicht berechtigt!');
    expect(await W.issueWarrant(cop.player, 600, crimes, 'Grund', 0, 7)).toBe('Du bist dazu nicht berechtigt!');
    judge.duty = false;
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 7)).toBe('Du bist dazu nicht berechtigt!');
    expect(executed).toHaveLength(0);
  });
  it('prüft Begründung, Paragraphen (nur Katalog), Kopfgeld-Höchstbetrag, Gültigkeit und Selbstausstellung', async () => {
    respond = targetExists;
    expect(await W.issueWarrant(judge.player, 600, crimes, '  ', 0, 7)).toBe('Bitte eine Begründung angeben!');
    expect(await W.issueWarrant(judge.player, 600, '[]', 'Grund', 0, 7)).toMatch(/Paragraphen/);
    expect(await W.issueWarrant(judge.player, 600, JSON.stringify([{ category: 1, paragraph: 99 }]), 'Grund', 0, 7)).toMatch(/Paragraphen/);
    expect(await W.issueWarrant(judge.player, 600, JSON.stringify([{ category: 2, paragraph: 10 }]), 'Grund', 0, 7)).toMatch(/Paragraphen/);
    expect(await W.issueWarrant(judge.player, 600, 'kein json', 'Grund', 0, 7)).toMatch(/Paragraphen/);
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 50_001, 7)).toBe('Das Kopfgeld muss zwischen 0 und 50.000 $ liegen!');
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', -1, 7)).toMatch(/Kopfgeld/);
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 31)).toBe('Die Gültigkeit muss zwischen 1 und 30 Tagen liegen!');
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 0)).toMatch(/Gültigkeit/);
    expect(await W.issueWarrant(judge.player, judge.characterId, crimes, 'Grund', 0, 7)).toMatch(/gegen dich selbst/);
    expect(executed).toHaveLength(0);
  });
  it('unbekannte Person und bereits aktiver Haftbefehl werden abgelehnt', async () => {
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 7)).toBe('Person nicht gefunden!');
    respond = (sql) => (sql.includes('FROM `warrants` WHERE `target_character_id`') ? [activeRow()] : targetExists(sql));
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 7)).toBe('Gegen Ziel Person besteht bereits ein aktiver Haftbefehl!');
    expect(executed).toHaveLength(0);
  });
  it('Kopfgeld ohne Deckung der DOJ-Kasse: kein Haftbefehl', async () => {
    respond = targetExists;
    affected = (sql) => (sql.startsWith('UPDATE `fraction`') ? 0 : 1);
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 1000, 7)).toBe('Die DOJ-Kasse deckt das Kopfgeld nicht!');
    expect(sqlOf('INSERT INTO `warrants`')).toHaveLength(0);
  });
  it('mit Kopfgeld: Abbuchung bei Deckung, Haftbefehl und Kassenlog in einer Transaktion; Meldung an Beamte im Dienst', async () => {
    respond = targetExists;
    const now = new Date(2026, 11, 13, 12, 0, 0);
    expect(await W.issueWarrant(judge.player, 600, crimes, '  Flucht vor der Polizei ', 1234.4, 7, now)).toBeNull();
    expect(transactions).toBe(1);
    const debit = sqlOf('UPDATE `fraction`')[0];
    expect(debit.sql).toContain('`money` >= ?');
    expect(debit.params).toEqual([1234, 6, 1234]);
    const ins = sqlOf('INSERT INTO `warrants`')[0];
    expect(ins.params[0]).toBe(600);
    expect(ins.params[1]).toBe('Ziel Person');
    expect(JSON.parse(String(ins.params[2]))).toEqual([
      { category: 1, paragraph: 10, text: 'Diebstahl' },
      { category: 2, paragraph: 20, text: 'Raub' },
    ]);
    expect(ins.params[3]).toBe('Flucht vor der Polizei');
    expect(ins.params[4]).toBe(1234);
    expect(ins.params[6]).toBe(judge.characterId);
    expect(ins.params[8]).toBe('2026-12-13 12:00:00');
    expect(ins.params[9]).toBe('2026-12-20 12:00:00');
    const logRow = sqlOf('INSERT INTO `log_fraction_money`')[0];
    expect(logRow.params).toEqual([judge.characterId, 6, -1234, expect.stringContaining('Haftbefehl #77'), 6]);
    expect(texts(1)).toHaveLength(1);
    expect(texts(1)[0]).toContain('Haftbefehl #77 gegen Ziel Person ausgestellt');
    for (const src of [3, 4]) expect(texts(src).join()).toContain('Neuer Haftbefehl #77 gegen Ziel Person – Kopfgeld 1.234 $');
    expect(texts(5)).toHaveLength(0);
    expect(texts(6)).toHaveLength(0);
    expect(texts(7)).toHaveLength(0);
    // Liste wird nach dem Ausstellen neu gesendet
    expect(lastData(1, 'list')).toBeDefined();
  });
  it('ohne Kopfgeld keine Kassenbuchung', async () => {
    respond = targetExists;
    expect(await W.issueWarrant(judge.player, 600, crimes, 'Grund', 0, 3)).toBeNull();
    expect(sqlOf('UPDATE `fraction`')).toHaveLength(0);
    expect(sqlOf('log_fraction_money')).toHaveLength(0);
    expect(sqlOf('INSERT INTO `warrants`')).toHaveLength(1);
  });
  it('Event laptop_warrants_issue validiert die Argumente', async () => {
    respond = targetExists;
    await call('laptop_warrants_issue', 1, 'x', crimes, 'Grund', 0, 7);
    await call('laptop_warrants_issue', 1, 600, crimes, 'Grund', 0, 400);
    expect(sqlOf('INSERT INTO `warrants`')).toHaveLength(0);
    await call('laptop_warrants_issue', 1, 600, crimes, 'Grund', 0, 7);
    expect(sqlOf('INSERT INTO `warrants`')).toHaveLength(1);
  });
});

describe('Aufheben und Ablauf', () => {
  it('DOJ hebt auf: Status nur aus active, Kopfgeld zurück an die Kasse mit Log', async () => {
    respond = (sql) => (sql.includes('FOR UPDATE') ? [{ bounty: 1000, target_name: 'Ziel Person' }] : []);
    expect(await W.revokeWarrant(judge.player, 5)).toBeNull();
    const upd = sqlOf('UPDATE `warrants`')[0];
    expect(upd.sql).toContain("`status` = 'active'");
    expect(upd.params[0]).toBe('revoked');
    expect(sqlOf('UPDATE `fraction`')[0].params).toEqual([1000, 6]);
    expect(sqlOf('INSERT INTO `log_fraction_money`')[0].params).toEqual([judge.characterId, 6, 1000, expect.stringContaining('aufgehoben'), 6]);
    expect(texts(3).join()).toContain('wurde vom DOJ aufgehoben');
  });
  it('nicht mehr aktiv: keine Rückbuchung; ohne Recht abgelehnt', async () => {
    expect(await W.revokeWarrant(judge.player, 5)).toBe('Dieser Haftbefehl ist nicht mehr aktiv!');
    expect(await W.revokeWarrant(cop.player, 5)).toBe('Du bist dazu nicht berechtigt!');
    expect(sqlOf('UPDATE `fraction`')).toHaveLength(0);
  });
  it('Ablauf schließt fällige Haftbefehle und bucht zurück (System, -99)', async () => {
    respond = (sql) => {
      if (sql.includes('`expires_at` <= NOW()')) return [{ id: 5 }, { id: 6 }];
      if (sql.includes('FOR UPDATE')) return [{ bounty: 500, target_name: 'A' }];
      return [];
    };
    // Haftbefehl 6 wurde zwischenzeitlich vollstreckt → Update trifft nichts
    affected = (sql, p) => (sql.startsWith('UPDATE `warrants`') && p[3] === 6 ? 0 : 1);
    expect(await W.expireDueWarrants()).toBe(1);
    expect(sqlOf('UPDATE `warrants`').map((e) => e.params[0])).toEqual(['expired', 'expired']);
    expect(sqlOf('UPDATE `fraction`')).toHaveLength(1);
    expect(sqlOf('INSERT INTO `log_fraction_money`')[0].params[0]).toBe(-99);
  });
});

describe('Vollstreckung über den Zellen-Ablauf (hooks.prisonerJailed)', () => {
  it('Kopfgeld an den inhaftierenden Beamten (Bank + Log), Status executed', async () => {
    respond = (sql) => (sql.includes('FROM `warrants` WHERE `target_character_id`') ? [activeRow()] : []);
    await hooks.prisonerJailed.run(cop.player, target.player);
    const upd = sqlOf("SET `status` = 'executed'")[0];
    expect(upd.params).toEqual([cop.characterId, expect.any(String), cop.characterId, 5]);
    expect(cop.moneyBank).toBe(1000);
    expect(sqlOf('INSERT INTO `log_money`').some((e) => String(e.params[3]).includes('Kopfgeld Haftbefehl #5'))).toBe(true);
    expect(sqlOf('UPDATE `fraction`')).toHaveLength(0);
    expect(texts(3).join()).toContain('1.000 $ Kopfgeld');
  });
  it('Aussteller selbst vollstreckt: kein Kopfgeld, Rückbuchung an die DOJ-Kasse', async () => {
    respond = (sql) => (sql.includes('FROM `warrants` WHERE `target_character_id`') ? [activeRow({ issued_by_character_id: cop.characterId })] : []);
    await hooks.prisonerJailed.run(cop.player, target.player);
    expect(cop.moneyBank).toBe(0);
    expect(sqlOf("SET `status` = 'executed'")[0].params[2]).toBeNull();
    expect(sqlOf('UPDATE `fraction`')[0].params).toEqual([1000, 6]);
  });
  it('Beamter = Zielperson bekommt nichts', () => {
    expect(W.bountyEligible({ characterId: 600, fractionId: 2 }, 600, 100)).toBe(false);
    expect(W.bountyEligible({ characterId: 300, fractionId: 2 }, 600, 300)).toBe(false);
    expect(W.bountyEligible({ characterId: 300, fractionId: 12 }, 600, 100)).toBe(false);
    expect(W.bountyEligible({ characterId: 300, fractionId: 3 }, 600, 100)).toBe(true);
  });
  it('bereits geschlossen (gleichzeitig aufgehoben): keine Auszahlung', async () => {
    respond = (sql) => (sql.includes('FROM `warrants` WHERE `target_character_id`') ? [activeRow()] : []);
    affected = (sql) => (sql.startsWith('UPDATE `warrants`') ? 0 : 1);
    expect(await W.executeWarrants(cop.player, target.player)).toBe(0);
    expect(cop.moneyBank).toBe(0);
  });
});

describe('Einsicht', () => {
  it('SAPD/FIB im Dienst sehen die Liste ohne Ausstellrecht; DOJ mit Recht und Verlauf; andere nichts', async () => {
    respond = (sql) => (sql.includes("WHERE `status` = 'active'") ? [activeRow()] : sql.includes("`status` <> 'active'") ? [activeRow({ id: 4, status: 'executed', closed_by_name: 'Officer', closed_at: '2026-12-12 09:00:00' })] : []);
    await call('laptop_warrants_open', 3);
    const copView = lastData(3, 'list')!;
    expect(copView.canIssue).toBe(false);
    expect(copView.history).toEqual([]);
    expect((copView.warrants as { targetName: string; bounty: number; expiresAt: string }[])[0]).toMatchObject({ targetName: 'Ziel Person', bounty: 1000, expiresAt: '20.12.2026 10:00' });
    await call('laptop_warrants_open', 1);
    const dojView = lastData(1, 'list')!;
    expect(dojView.canIssue).toBe(true);
    expect((dojView.history as { status: string }[])[0].status).toBe('executed');
    for (const src of [5, 6, 7]) {
      await call('laptop_warrants_open', src);
      expect(lastData(src, 'list')).toBeUndefined();
    }
  });
  it('Personenabfrage: Hinweis „Haftbefehl aktiv“ nur für Beamte im Dienst', async () => {
    respond = (sql, p) => (sql.includes('`target_character_id` = ?') && p[0] === 600 ? [activeRow()] : []);
    await call('laptop_warrants_status', 4, 600);
    expect(lastData(4, 'status')).toMatchObject({ characterId: 600, warrants: [{ id: 5 }] });
    await call('laptop_warrants_status', 5, 600);
    expect(lastData(5, 'status')).toBeUndefined();
  });
  it('Katalog und Suche nur mit Ausstellrecht', async () => {
    await call('laptop_warrants_catalog', 1);
    expect(lastData(1, 'catalog')).toMatchObject({ maxBounty: 50_000, defaultDays: 7, maxDays: 30 });
    expect((lastData(1, 'catalog')!.paragraphs as unknown[]).length).toBe(2);
    await call('laptop_warrants_catalog', 3);
    expect(lastData(3, 'catalog')).toBeUndefined();
    respond = (sql) => (sql.includes('LIKE ?') ? [{ id: 600, firstname: 'Ziel', lastname: 'Person' }] : []);
    await call('laptop_warrants_search', 1, 'Zie');
    expect(lastData(1, 'search')).toEqual([{ id: 600, name: 'Ziel Person' }]);
    await call('laptop_warrants_search', 3, 'Zie');
    expect(lastData(3, 'search')).toBeUndefined();
  });
});
