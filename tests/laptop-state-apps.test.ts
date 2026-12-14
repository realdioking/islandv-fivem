import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * PLY-11 Laptop – Nachträge BUG-04 (GOV/Army: prisonActive, fmedic).
 * Muster wie tests/laptop-gov.test.ts: FiveM-Globals gestubbt, Fake-Datenbank, Handler direkt aufgerufen.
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
  RemoveAllPedWeapons: () => undefined,
  RemoveWeaponFromPed: () => undefined,
  GetHashKey: (s: string) => s.length,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    return respond(sql, params) as T[];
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
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number, name: string) => {
  const e = to(src, name).at(-1);
  return e ? (JSON.parse(String(e.args.at(-1))) as unknown) : undefined;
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
let govBoss: Ch; // 1: GOV Rang 12
let govLead: Ch; // 2: GOV Rang 10
let govMem: Ch; // 3: GOV Rang 3
let cop: Ch; // 4: LSPD Rang 12
let soldierBoss: Ch; // 5: Army Rang 11
let soldier: Ch; // 6: Army Rang 2
let free: Ch; // 9: ohne Fraktion
let prisoner: Ch; // 11: Häftling

const DENIED = 'Du bist dazu nicht berechtigt!';

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  SVC = await import('../src/server/phone/service');
  (await import('../src/server/laptop/gov')).registerLaptopGov();
  (await import('../src/server/laptop/army')).registerLaptopArmy();
  govBoss = await mk(1, 'GovBoss');
  govLead = await mk(2, 'GovLead');
  govMem = await mk(3, 'GovMem');
  cop = await mk(4, 'Cop');
  soldierBoss = await mk(5, 'SoldierBoss');
  soldier = await mk(6, 'Soldier');
  free = await mk(9, 'Free');
  prisoner = await mk(11, 'Knacki');
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  respond = () => [];
  SVC.clearServiceCalls();
  (await import('../src/server/laptop/invites')).clearInvites();
  const base = { aduty: false, specialduty: false, duty: true, gtf: false, fmedic: false, isLeitstelle: false, inPrison: false, prisonTime: 0, frakSperre: null, frakInvite: null, suspend: null, level: 10 };
  Object.assign(govBoss, base, { fractionId: 6, fracRank: 12, dienstnummer: 'G-1' });
  Object.assign(govLead, base, { fractionId: 6, fracRank: 10, dienstnummer: 'G-2' });
  Object.assign(govMem, base, { fractionId: 6, fracRank: 3, dienstnummer: 'G-3' });
  Object.assign(cop, base, { fractionId: 2, fracRank: 12 });
  Object.assign(soldierBoss, base, { fractionId: 7, fracRank: 11, dienstnummer: 'A-1' });
  Object.assign(soldier, base, { fractionId: 7, fracRank: 2, dienstnummer: 'A-2' });
  Object.assign(free, base, { fractionId: 0, fracRank: 0 });
  Object.assign(prisoner, base, { fractionId: 0, fracRank: 0 });
});

/* ------------------------------------------------------------------ */
/*  BUG-04: Häftlingsliste GOV/Army                                     */
/* ------------------------------------------------------------------ */
describe('prisonActive (GOV/Army)', () => {
  it('GOV: Online-Häftlinge mit Restzeit in HE an laptop_GOVERMENT_setPrisonActive', async () => {
    Object.assign(prisoner, { inPrison: true, prisonTime: 185 });
    await call('laptop_GOVERMENT_prisonActive', 3);
    expect(lastData(3, 'laptop_GOVERMENT_setPrisonActive')).toEqual([{ id: 0, name: 'Knacki Test', time: 3 }]);
  });

  it('Army: eigenes Antwort-Event; leere Liste ohne Häftlinge', async () => {
    await call('laptop_army_prisonActive', 6);
    expect(lastData(6, 'laptop_army_setPrisonActive')).toEqual([]);
  });

  it('Fremdfraktionen (auch LSPD-Leitung, Army im GOV-Laptop) bekommen keine Daten', async () => {
    Object.assign(prisoner, { inPrison: true, prisonTime: 60 });
    await call('laptop_GOVERMENT_prisonActive', 4);
    await call('laptop_GOVERMENT_prisonActive', 5);
    await call('laptop_army_prisonActive', 1);
    await call('laptop_army_prisonActive', 9);
    expect(emitted.filter((e) => String(e.name).endsWith('_setPrisonActive'))).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/*  BUG-04: Feldmedic GOV/Army                                          */
/* ------------------------------------------------------------------ */
describe('fmedic (GOV/Army)', () => {
  it('GOV Rang 12: online geben und entziehen, Texte wie LSPD, DB-Update', async () => {
    await call('laptop_GOVERMENT_fmedic', 1, govMem.accountId);
    expect(govMem.fmedic).toBe(true);
    expect(texts(1)).toContain('Du hast GovMem Test zu Feldmedic hinzugefügt!');
    expect(texts(3)).toContain('Du bist nun Feldmedic!');
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', params: [1, 300] });
    await call('laptop_GOVERMENT_fmedic', 1, govMem.accountId);
    expect(govMem.fmedic).toBe(false);
    expect(texts(1)).toContain('Du hast GovMem Test als Feldmedic entfernt!');
    expect(texts(3)).toContain('Du bist als Feldmedic entfernt worden!');
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', params: [0, 300] });
  });

  it('Rang 10 (unter 11) wird abgelehnt', async () => {
    await call('laptop_GOVERMENT_fmedic', 2, govMem.accountId);
    expect(govMem.fmedic).toBe(false);
    expect(texts(2)).toEqual([DENIED]);
    expect(executed).toHaveLength(0);
  });

  it('SICHERHEIT: Ziel in anderer Fraktion / Ausführender aus Fremdfraktion ohne Wirkung', async () => {
    await call('laptop_GOVERMENT_fmedic', 1, cop.accountId); // GOV-Leitung → LSPD-Ziel
    expect(cop.fmedic).toBe(false);
    expect(texts(1)).toEqual([DENIED]);
    await call('laptop_GOVERMENT_fmedic', 4, govMem.accountId); // LSPD-Leitung im GOV-Laptop
    await call('laptop_army_fmedic', 1, soldier.accountId); // GOV-Leitung im Army-Laptop
    expect(govMem.fmedic).toBe(false);
    expect(soldier.fmedic).toBe(false);
    expect(texts(4)).toEqual([]);
    expect(executed).toHaveLength(0);
  });

  it('Army Rang 11: Feldmedic für Soldaten (eigenes Präfix)', async () => {
    await call('laptop_army_fmedic', 5, soldier.accountId);
    expect(soldier.fmedic).toBe(true);
    expect(texts(6)).toContain('Du bist nun Feldmedic!');
  });

  it('Cap: Leitung ab Rang 10 ausgenommen – keine Cap-Abfrage, auch bei Cap 0', async () => {
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: 0 }] : []);
    await call('laptop_GOVERMENT_fmedic', 1, govMem.accountId);
    expect(govMem.fmedic).toBe(true);
    expect(queried.some((q) => q.sql.includes('fraction_special_cap'))).toBe(false);
  });

  it('offline: Update mit Fraktionsbedingung; fremde Fraktion abgelehnt; unbekannt gemeldet', async () => {
    respond = (sql, params) =>
      sql.includes('`account_id` = ?') && params[0] === 4242
        ? [{ id: 4243, fmedic: 0, firstname: 'Off', lastname: 'Line', fractionID: 6 }]
        : sql.includes('`account_id` = ?') && params[0] === 5151
          ? [{ id: 5152, fmedic: 0, firstname: 'Fremd', lastname: 'Er', fractionID: 2 }]
          : [];
    await call('laptop_GOVERMENT_fmedic', 1, 4242);
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', params: [1, 4243, 6] });
    expect(texts(1)).toContain('Du hast Off Line zu Feldmedic hinzugefügt!');
    executed.length = 0;
    await call('laptop_GOVERMENT_fmedic', 1, 5151);
    expect(executed).toHaveLength(0);
    expect(texts(1)).toContain(DENIED);
    await call('laptop_GOVERMENT_fmedic', 1, 7777);
    expect(texts(1)).toContain('Spieler nicht gefunden!');
  });

  it('manageActive liefert den echten fmedic-Wert (online und offline)', async () => {
    govMem.fmedic = true;
    respond = (sql, params) =>
      sql.includes('WHERE `fractionID` = ?') && params[0] === 6
        ? [{ id: 999, account_id: 99, firstname: 'Off', lastname: 'Line', fracRank: 4, phoneNumber: 1, gtf: 0, fmedic: 1, suspend: null }]
        : [];
    await call('laptop_GOVERMENT_manageActive', 1);
    const d = lastData(1, 'laptop_GOVERMENT_setManageActive') as { members: { id: number; fmedic: boolean }[] };
    expect(d.members.find((m) => m.id === 300)!.fmedic).toBe(true);
    expect(d.members.find((m) => m.id === 999)!.fmedic).toBe(true);
    expect(d.members.find((m) => m.id === 100)!.fmedic).toBe(false);
    expect(queried.some((q) => q.sql.includes('`fmedic`'))).toBe(true);
  });
});
