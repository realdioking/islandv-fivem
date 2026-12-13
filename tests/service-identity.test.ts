import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026: Dienstidentität (Dienstnummer + Sondereinheits-Codename) – zentrale Freigabe beim Verlassen der Fraktion
 * (fraction/service-identity.ts) und einheitliche Codename-Anzeige (Funk-HUD/Notrufe über specialDutyName).
 */
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

/** Zeilen je Charakter-ID (Spalten wie in der DB) */
let rows: Map<number, Row>;
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let transactions = 0;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    if (sql.includes('FOR UPDATE')) {
      const r = rows.get(Number(params[0]));
      if (!r) return [];
      if (sql.includes('AND `fractionID` = ?') && r.fractionID !== params[1]) return [];
      return [r as T];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    transactions++;
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let SI: typeof import('../src/server/fraction/service-identity');
let MC: typeof import('../src/server/death/medic-calls');
let STR: typeof import('../src/server/laptop/streifen');
let agent: Ch;
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const actor = { characterId: 1, name: 'Chef Test' };

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  SI = await import('../src/server/fraction/service-identity');
  MC = await import('../src/server/death/medic-calls');
  STR = await import('../src/server/laptop/streifen');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(5);
  p.accountId = 50;
  agent = new chars.Character(p, 50, 500);
  Object.assign(agent, { loaded: true, online: true, firstname: 'Max', lastname: 'Agent' });
  chars.characters.set(50, agent);
});
beforeEach(() => {
  queried.length = 0;
  executed.length = 0;
  transactions = 0;
  rows = new Map();
  Object.assign(agent, { fractionId: 3, fracRank: 5, duty: true, specialduty: true, dienstnummer: '', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' });
});

describe('Codename-Anzeige', () => {
  it('Funk-HUD/Notrufe: Codename der eigenen Fraktion, sonst Einheitsbezeichnung', () => {
    agent.hrtcn = 'HRT_FALKE';
    expect(MC.specialDutyName(agent)).toBe('HRT_FALKE');
    expect(MC.displayName(agent)).toBe('HRT_FALKE');
    agent.hrtcn = '';
    expect(MC.specialDutyName(agent)).toBe('HRT Agent');
    // Codename einer früheren Fraktion gilt nicht (vor der Freigabe beim Verlassen entstandene Altlast)
    agent.swatcn = 'SWAT_AYRI';
    expect(MC.specialDutyName(agent)).toBe('HRT Agent');
    expect(SI.fractionCodename(agent)).toBe('');
    agent.fractionId = 1;
    expect(MC.specialDutyName(agent)).toBeUndefined();
  });

  it('Streifen nutzen dieselbe Quelle (online wie offline)', () => {
    agent.swatcn = 'SWAT_AYRI';
    expect(STR.codenameOf(agent)).toBe('');
    agent.hrtcn = 'HRT_FALKE';
    expect(STR.codenameOf(agent)).toBe('HRT_FALKE');
    expect(SI.fractionCodenameFromRow({ fractionID: 2, swatcn: 'SWAT_X', hrtcn: 'HRT_Y' })).toBe('SWAT_X');
    expect(SI.fractionCodenameFromRow({ fractionID: 3, swatcn: 'SWAT_X', hrtcn: null })).toBe('');
    expect(SI.fractionCodenameFromRow({ fractionID: null, swatcn: 'SWAT_X' })).toBe('');
  });
});

describe('releaseServiceIdentity', () => {
  it('leert DB und Speicher, protokolliert die Dienstnummer mit Weg, eigene Transaktion', async () => {
    Object.assign(agent, { dienstnummer: '42', hrtcn: 'HRT_FALKE', swatcn: 'SWAT_ALT' });
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '42', swatcn: 'SWAT_ALT', hrtcn: 'HRT_FALKE', sfcn: '', secrservcn: null });
    const res = await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave');
    expect(res).toEqual({ dienstnummer: '42', codenames: ['SWAT_ALT', 'HRT_FALKE'], roles: [] });
    expect(transactions).toBe(1);
    expect(sqls("SET `dienstnummer` = '', `swatcn` = '', `hrtcn` = '', `sfcn` = '', `secrservcn` = ''")[0]!.params).toEqual([500]);
    expect(sqls('INSERT INTO `log_service_number`')[0]!.params).toEqual([3, 500, 'Max Agent', '42', '', 1, 'Chef Test', 'leave']);
    expect(agent).toMatchObject({ dienstnummer: '', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' });
  });

  it('nur Codename: kein Protokolleintrag (Spalten VARCHAR(4)), aber DB geleert', async () => {
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '', swatcn: '', hrtcn: 'HRT_FALKE', sfcn: '', secrservcn: '' });
    await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave');
    expect(sqls("SET `dienstnummer` = ''")).toHaveLength(1);
    expect(sqls('log_service_number')).toHaveLength(0);
  });

  it('nichts vergeben: kein Schreibzugriff', async () => {
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '', swatcn: null, hrtcn: '', sfcn: '', secrservcn: '' });
    expect(await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave')).toEqual({ dienstnummer: '', codenames: [], roles: [] });
    expect(executed).toHaveLength(0);
  });

  it('V062: gibt auch Chief- und Commander-Status frei (DB + Speicher), auch ohne Dienstnummer/Codename', async () => {
    Object.assign(agent, { hrtchief: true, unitCommander: false });
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '', hrtchief: 1, unit_commander: 0 });
    expect(await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave')).toEqual({ dienstnummer: '', codenames: [], roles: ['hrtchief'] });
    expect(sqls('`hrtchief` = 0, `sfchief` = 0, `secrservchief` = 0, `unit_commander` = 0')[0]!.params).toEqual([500]);
    expect(agent).toMatchObject({ hrtchief: false, unitCommander: false });
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '', unit_commander: 1 });
    agent.unitCommander = true;
    expect((await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave')).roles).toEqual(['commander']);
    expect(agent.unitCommander).toBe(false);
    expect(SI.holdsServiceIdentity({ ...agent, unitCommander: true })).toBe(true);
  });

  it('läuft in der Transaktion des Aufrufers, wenn übergeben', async () => {
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '7', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' });
    await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'leave', fakeDb);
    expect(transactions).toBe(0);
    expect(sqls('log_service_number')).toHaveLength(1);
  });

  it('expectFraction: inzwischen in anderer Fraktion → nichts freigeben, Speicher unverändert', async () => {
    Object.assign(agent, { dienstnummer: '9', hrtcn: 'HRT_NEU' });
    rows.set(500, { firstname: 'Max', lastname: 'Agent', fractionID: 3, dienstnummer: '9', swatcn: '', hrtcn: 'HRT_NEU', sfcn: '', secrservcn: '' });
    const res = await SI.releaseServiceIdentity({ characterId: 500, fractionId: 2, expectFraction: 2 }, actor, 'leave');
    expect(res).toEqual({ dienstnummer: '', codenames: [], roles: [] });
    expect(executed).toHaveLength(0);
    expect(queried[0]!.sql).toContain('AND `fractionID` = ?');
    expect(queried[0]!.params).toEqual([500, 2]);
    expect(agent).toMatchObject({ dienstnummer: '9', hrtcn: 'HRT_NEU' });
  });

  it('ohne expectFraction und ohne DB-Zeile: Speicher wird trotzdem geleert', async () => {
    Object.assign(agent, { dienstnummer: '9', hrtcn: 'HRT_NEU' });
    await SI.releaseServiceIdentity({ characterId: 500, fractionId: 3 }, actor, 'sf');
    expect(agent).toMatchObject({ dienstnummer: '', hrtcn: '' });
    expect(executed).toHaveLength(0);
  });

  it('holdsServiceIdentity erkennt Reste im Speicher', () => {
    expect(SI.holdsServiceIdentity(agent)).toBe(false);
    agent.sfcn = 'SF_X';
    expect(SI.holdsServiceIdentity(agent)).toBe(true);
    agent.sfcn = '';
    agent.dienstnummer = '3';
    expect(SI.holdsServiceIdentity(agent)).toBe(true);
  });
});
