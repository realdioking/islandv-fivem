import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Mitgliederobergrenze je Fraktion (fraction/member-cap.ts): Einstellungen je Staatsfraktion und gemeinsam
 * für Bad-Fraktionen, Vorprüfung beim Einladen, atomare Prüfung beim Annehmen (auch bei gleichzeitigen Beitritten),
 * Meldungen an Eingeladenen und Einladenden, Anzeige im Darknet. Nachgebildete DB – ersetzt keinen Test auf dem FXServer.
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

/** Nachgebildete Tabelle characters: characterId → fractionID (nur Offline-/DB-Mitglieder) */
const table = new Map<number, number>();
const queried: string[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let transactions = 0;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    transactions++;
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push(sql);
    await tick(); // gleichzeitige Beitritte verschränken sich hier, falls nichts serialisiert
    if (sql.startsWith('SELECT `id` FROM `characters` WHERE `fractionID` = ?')) {
      return [...table].filter(([, f]) => f === params[0]).map(([id]) => ({ id }) as unknown as T);
    }
    if (sql.includes('COUNT(*)')) return [{ n: [...table.values()].filter((f) => f === params[0]).length } as unknown as T];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `characters` SET `fractionID` = ?, `fracRank` = ?')) table.set(Number(params[3]), Number(params[0]));
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let INV: typeof import('../src/server/laptop/invites');
let CAP: typeof import('../src/server/fraction/member-cap');
let S: typeof import('../src/server/core/server-settings');
let staff: typeof import('../src/server/laptop/staff');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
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

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  INV = await import('../src/server/laptop/invites');
  CAP = await import('../src/server/fraction/member-cap');
  S = await import('../src/server/core/server-settings');
  staff = await import('../src/server/laptop/staff');
  (await import('../src/server/laptop/darknet')).registerLaptopDarknet();
});

describe('Einstellungen', () => {
  afterEach(() => S.resetSettingValues());

  it('eigene Einstellung je Staatsfraktion 1–7, eine gemeinsame für Bad-Fraktionen; Standard 0 = unbegrenzt', () => {
    const keys = S.allSettings().filter((s) => s.key.startsWith('fraction.memberCap')).map((s) => s.key);
    expect(keys).toEqual([
      'fraction.memberCap.samd', 'fraction.memberCap.sapd', 'fraction.memberCap.fib', 'fraction.memberCap.dmv',
      'fraction.memberCap.news', 'fraction.memberCap.doj', 'fraction.memberCap.army', 'fraction.memberCapBad',
    ]);
    for (const k of keys) expect(S.currentValue(k)).toBe(0);
    expect([...CAP.STATE_MEMBER_CAPS.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const id of [0, -1, 1, 7, 8, 10, 11, 40, 99]) expect(CAP.memberCap(id)).toBe(0);
  });

  it('0 = unbegrenzt, sonst ab 1; Staat einzeln, Bad gemeinsam', async () => {
    expect(await S.setSetting(fakeDb, 'fraction.memberCap.sapd', -1, 1)).toEqual({ error: 'Erlaubt: 0–1000.' });
    expect(await S.setSetting(fakeDb, 'fraction.memberCapBad', 2.5, 1)).toEqual({ error: 'Nur ganze Zahlen.' });
    await S.setSetting(fakeDb, 'fraction.memberCap.sapd', 40, 1);
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 25, 1);
    expect(CAP.memberCap(2)).toBe(40);
    expect(CAP.memberCap(3)).toBe(0); // FIB eigener Wert, nicht SAPD
    expect(CAP.memberCap(8)).toBe(0); // Staatsbereich ohne Fraktion → unbegrenzt
    expect(CAP.memberCap(11)).toBe(25);
    expect(CAP.memberCap(32)).toBe(25);
  });
});

describe('Beitritt mit Mitglieder-Cap', () => {
  let boss: Ch; // 1: Fraktion 12, Rang 11 (Leitung)
  let a: Ch; // 2: ohne Fraktion
  let b: Ch; // 3: ohne Fraktion
  let lead: Ch; // 4: SAMD-Leitung
  beforeAll(async () => {
    boss = await mk(1, 'Boss');
    a = await mk(2, 'Alpha');
    b = await mk(3, 'Beta');
    lead = await mk(4, 'Medic');
    lead.duty = true; // Gesamtprüfung 13.12.2026: Einladen nur im Dienst
  });
  beforeEach(() => {
    emitted.length = 0;
    executed.length = 0;
    queried.length = 0;
    transactions = 0;
    table.clear();
    INV.clearInvites();
    CAP.clearMemberCapQueues();
    Object.assign(boss, { fractionId: 12, fracRank: 11, aduty: false, level: 10 });
    Object.assign(lead, { fractionId: 1, fracRank: 12, aduty: false, level: 10 });
    for (const c of [a, b]) Object.assign(c, { fractionId: 0, fracRank: 0, level: 10, frakSperre: null, aduty: false });
  });
  afterEach(() => S.resetSettingValues());

  it('ohne Cap (0): keine Sperre, keine Zählung – Beitritt wie bisher', async () => {
    INV.sendFractionInvite(a, 12, boss);
    await call('yesNo_fractionInvite', 2, 12, 1);
    expect(a.fractionId).toBe(12);
    expect(transactions).toBe(0);
    expect(queried.some((q) => q.includes('FOR UPDATE'))).toBe(false);
  });

  it('Einladen bei vollem Cap wird abgelehnt (Darknet, Bad-Cap gilt je Fraktion)', async () => {
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 2, 1);
    table.set(901, 12); // Offline-Mitglied; online: boss → 2/2
    table.set(902, 13); // andere Gang zählt nicht mit
    await call('laptop_darknet_addMember', 1, 'Alpha Test');
    expect(texts(1)).toContain('Die Fraktion hat ihre Mitgliederobergrenze erreicht (2/2). Es kann niemand mehr eingeladen werden.');
    expect(to(2, 'hud_show')).toHaveLength(0);
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 3, 1);
    await call('laptop_darknet_addMember', 1, 'Alpha Test');
    expect(texts(1)).toContain('Du hast Alpha Test eingeladen!');
    expect(to(2, 'hud_show')).toHaveLength(1);
  });

  it('Staatsfraktion: Vorprüfung beim Einladen mit dem eigenen Cap der Fraktion', async () => {
    await S.setSetting(fakeDb, 'fraction.memberCap.samd', 1, 1); // lead allein → voll
    await S.setSetting(fakeDb, 'fraction.memberCap.sapd', 50, 1);
    await staff.inviteMember(lead.player, lead, 1, 'Alpha Test');
    expect(texts(4)).toContain('Die Fraktion hat ihre Mitgliederobergrenze erreicht (1/1). Es kann niemand mehr eingeladen werden.');
    expect(to(2, 'hud_show')).toHaveLength(0);
    await S.setSetting(fakeDb, 'fraction.memberCap.samd', 0, 1); // unbegrenzt
    await staff.inviteMember(lead.player, lead, 1, 'Alpha Test');
    expect(to(2, 'hud_show')).toHaveLength(1);
  });

  it('Annehmen prüft erneut (gesperrt, in der Transaktion); voll → Meldung an Eingeladenen und Einladenden', async () => {
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 2, 1);
    INV.sendFractionInvite(a, 12, boss); // Einladung noch bei 1/2
    table.set(901, 12); // inzwischen ist jemand anderes beigetreten → 2/2
    await call('yesNo_fractionInvite', 2, 12, 1);
    expect(a.fractionId).toBe(0);
    expect(texts(2)).toContain('Du kannst der Organisation nicht beitreten: Mitgliederobergrenze erreicht (2/2).');
    expect(texts(1)).toContain('Alpha Test konnte nicht beitreten: Mitgliederobergrenze erreicht (2/2).');
    expect(executed.some((e) => e.sql.includes('`frakInvite`'))).toBe(false);
    expect(queried.some((q) => q === 'SELECT `id` FROM `characters` WHERE `fractionID` = ? FOR UPDATE')).toBe(true);
    // Einladung ist verbraucht
    table.delete(901);
    await call('yesNo_fractionInvite', 2, 12, 1);
    expect(a.fractionId).toBe(0);
  });

  it('zwei gleichzeitige Beitritte überschreiten den Cap nicht', async () => {
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 2, 1); // boss online → noch 1 Platz
    INV.sendFractionInvite(a, 12, boss);
    INV.sendFractionInvite(b, 12, boss);
    await Promise.all([call('yesNo_fractionInvite', 2, 12, 1), call('yesNo_fractionInvite', 3, 12, 1)]);
    expect([a.fractionId, b.fractionId].filter((f) => f === 12)).toHaveLength(1);
    expect(executed.filter((e) => e.sql.includes('`frakInvite`'))).toHaveLength(1);
    expect(transactions).toBe(2);
    const loser = a.fractionId === 12 ? 3 : 2;
    expect(texts(loser)).toContain('Du kannst der Organisation nicht beitreten: Mitgliederobergrenze erreicht (2/2).');
  });

  it('Staatsfraktion mit freiem Platz: Beitritt in der Transaktion', async () => {
    await S.setSetting(fakeDb, 'fraction.memberCap.samd', 3, 1);
    INV.sendFractionInvite(a, 1, lead);
    await call('yesNo_fractionInvite', 2, 1, 1);
    expect(a.fractionId).toBe(1);
    expect(transactions).toBe(1);
    expect(texts(2)).toContain('Du bist der Organisation beigetreten!');
    expect(await CAP.memberCapState(1)).toEqual({ count: 2, cap: 3, full: false });
  });

  it('Darknet-Übersicht zeigt den Cap (0 = unbegrenzt)', async () => {
    const { darknetOverview } = await import('../src/server/laptop/darknet');
    expect((await darknetOverview(boss)).memberCap).toBe(0);
    await S.setSetting(fakeDb, 'fraction.memberCapBad', 30, 1);
    expect((await darknetOverview(boss)).memberCap).toBe(30);
  });
});
