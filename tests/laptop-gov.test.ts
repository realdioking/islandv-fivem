import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { specialUnitRows } from './support/special-unit-rows';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – GOV/DOJ (Präfix GOVERMENT, Fraktion 6) und U.S. Army (Präfix army, Fraktion 7). */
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
/** Offline-Charaktere für die Sperrabfrage des Special-Unit-Kerns */
let unitOffline: Row[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  // 13.12.2026: Kündigung gibt Dienstnummer/Codenamen in einer Transaktion frei (fraction/service-identity.ts)
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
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
const addCall = (kind: 'gov' | 'army', id: number, name: string, accepted: number | null = null) =>
  SVC.serviceCalls(kind).set(id, {
    id,
    name,
    text: 'Hilfe',
    phone: '555',
    x: 1,
    y: 2,
    z: 3,
    time: new Date(2026, 0, 5, 7, 8, 9),
    acceptedByCharacterID: accepted,
    acceptedByFirstName: accepted ? 'Jemand' : null,
    acceptedByLastName: accepted ? '' : null,
  });

let boss: Ch; // 1: GOV Rang 12
let lead: Ch; // 2: GOV Rang 10
let mem: Ch; // 3: GOV Rang 3
let cop: Ch; // 4: LSPD Rang 12
let gang: Ch; // 5: Gang Rang 11
let free: Ch; // 6: ohne Fraktion
let soldier: Ch; // 7: Army Rang 12
let chief: Ch; // 8: GOV Rang 5, Secret-Service-Chief

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  SVC = await import('../src/server/phone/service');
  (await import('../src/server/laptop/gov')).registerLaptopGov();
  (await import('../src/server/laptop/army')).registerLaptopArmy();
  boss = await mk(1, 'Boss');
  lead = await mk(2, 'Lead');
  mem = await mk(3, 'Mem');
  cop = await mk(4, 'Cop');
  gang = await mk(5, 'Gang');
  free = await mk(6, 'Free');
  soldier = await mk(7, 'Soldier');
  chief = await mk(8, 'Chief');
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  respond = () => [];
  SVC.clearServiceCalls();
  (await import('../src/server/laptop/invites')).clearInvites();
  const base = { aduty: false, specialduty: false, duty: true, gtf: false, isLeitstelle: false, secrservchief: false, sfchief: false, frakSperre: null, frakInvite: null, level: 10 };
  Object.assign(boss, base, { fractionId: 6, fracRank: 12, dienstnummer: 'G-1' });
  Object.assign(lead, base, { fractionId: 6, fracRank: 10, dienstnummer: 'G-2' });
  Object.assign(mem, base, { fractionId: 6, fracRank: 3, dienstnummer: 'G-3', duty: false });
  Object.assign(cop, base, { fractionId: 2, fracRank: 12 });
  Object.assign(gang, base, { fractionId: 12, fracRank: 11 });
  Object.assign(free, base, { fractionId: 0, fracRank: 0 });
  Object.assign(soldier, base, { fractionId: 7, fracRank: 12, dienstnummer: 'A-1' });
  Object.assign(chief, base, { fractionId: 6, fracRank: 5, secrservchief: true, dienstnummer: 'G-8' });
});

describe('Übersicht (homeActive)', () => {
  it('GOV: eigene Mitglieder, Funk, Leitstelle, alle overviewData-/memberData-Felder (DEFCON seit 16.12.2026 in der Streifen-App)', async () => {
    mem.player.setShared('funkKanal', 42);
    lead.player.setShared('funkKanal', 0);
    lead.isLeitstelle = true;
    await call('laptop_GOVERMENT_homeActive', 1);
    const d = lastData(1, 'laptop_GOVERMENT_setHomeActiveData') as Record<string, unknown> & { officers: Record<string, unknown>[] };
    expect(Object.keys(d)).toEqual(['duty', 'specialduty', 'offduty', 'officers', 'leitstelle']); // STREIFENDEFCON 16.12.2026
    expect(d.duty).toBe(3);
    expect(d.offduty).toBe(1);
    expect(d.leitstelle).toBe('Lead Test');
    const m = d.officers.find((o) => o.id === 'G-3')!;
    expect(Object.keys(m)).toEqual(['id', 'dutyrank', 'name', 'rank', 'rankname', 'phone', 'duty', 'codename', 'funkChannel']);
    expect(m).toMatchObject({ name: 'Mem Test', rank: 3, phone: 5553, duty: false, funkChannel: '42' });
    expect(d.officers.find((o) => o.id === 'G-2')!.funkChannel).toBe('Aus'); // Kanal 0 → "Aus"
  });

  it('Zugriff: LSPD ab Rang 10 und Army ab Rang 10 ja, Gang/ohne Fraktion nein', async () => {
    await call('laptop_GOVERMENT_homeActive', 4);
    await call('laptop_GOVERMENT_homeActive', 7);
    await call('laptop_GOVERMENT_homeActive', 5);
    await call('laptop_GOVERMENT_homeActive', 6);
    expect(to(4, 'laptop_GOVERMENT_setHomeActiveData')).toHaveLength(1);
    expect(to(7, 'laptop_GOVERMENT_setHomeActiveData')).toHaveLength(1);
    expect(to(5, 'laptop_GOVERMENT_setHomeActiveData')).toHaveLength(0);
    expect(to(6, 'laptop_GOVERMENT_setHomeActiveData')).toHaveLength(0);
    cop.fracRank = 9;
    await call('laptop_GOVERMENT_homeActive', 4);
    expect(to(4, 'laptop_GOVERMENT_setHomeActiveData')).toHaveLength(1);
  });

  it('Army: Spezialdienst und Admindienst ausgeblendet', async () => {
    const s2 = await mk(9, 'Sf');
    Object.assign(s2, { fractionId: 7, fracRank: 4, specialduty: true, aduty: false, duty: true });
    await call('laptop_army_homeActive', 7);
    const d = lastData(7, 'laptop_army_setHomeActiveData') as { officers: { name: string }[]; duty: number };
    expect(d.officers.map((o) => o.name)).toEqual(['Soldier Test']);
    expect(d.duty).toBe(1);
    chars.characters.delete(s2.accountId);
  });
});

describe('Verwaltung', () => {
  it('manageActive: online + offline, sortiert, secrservchief, Suspendierung', async () => {
    const future = new Date(Date.now() + 86_400_000);
    mem.suspend = future;
    respond = (sql, params) =>
      sql.includes('WHERE `fractionID` = ?') && params[0] === 6
        ? [
            { id: 300, account_id: 30, firstname: 'Mem', lastname: 'Test', fracRank: 3, phoneNumber: 5553, gtf: 0, suspend: null },
            { id: 999, account_id: 99, firstname: 'Off', lastname: 'Line', fracRank: 11, phoneNumber: 1, gtf: 1, suspend: '2000-01-01 00:00:00' },
          ]
        : [];
    await call('laptop_GOVERMENT_manageActive', 8);
    const d = lastData(8, 'laptop_GOVERMENT_setManageActive') as Record<string, unknown> & { members: Record<string, unknown>[] };
    expect(Object.keys(d)).toEqual(['rank', 'currentCharacterId', 'swatchief', 'hrtchief', 'sfchief', 'secrservchief', 'unitManage', 'members', 'staffTools', 'canInvite', 'canKick', 'canRank', 'canFmedic', 'canRankRights']); // LAPSTAFF 14.12.2026: staffTools (Knöpfe Dienstzeiten/Protokoll); FRAKRECHTE 16.12.2026: Verwaltungs-Flags
    expect(d.secrservchief).toBe(true);
    expect(d.currentCharacterId).toBe(800);
    expect(d.members.map((m) => m.id)).toEqual([100, 999, 200, 800, 300]);
    expect(d.members.find((m) => m.id === 999)).toMatchObject({ online: false, gtf: true, suspend: null, accountID: 99 });
    expect(d.members.find((m) => m.id === 300)!.suspend).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    mem.suspend = null;
  });

  it('manageActive: FIB ab 10 ja, Army/LSPD nein', async () => {
    const fib = await mk(10, 'Fib');
    Object.assign(fib, { fractionId: 3, fracRank: 10 });
    await call('laptop_GOVERMENT_manageActive', 10);
    await call('laptop_GOVERMENT_manageActive', 7);
    await call('laptop_GOVERMENT_manageActive', 4);
    expect(to(10, 'laptop_GOVERMENT_setManageActive')).toHaveLength(1);
    expect(to(7, 'laptop_GOVERMENT_setManageActive')).toHaveLength(0);
    expect(to(4, 'laptop_GOVERMENT_setManageActive')).toHaveLength(0);
    chars.characters.delete(fib.accountId);
  });

  it('addMember: nur Leitung, Einladung per YesNo', async () => {
    await call('laptop_GOVERMENT_addMember', 3, 'free test');
    expect(to(6, 'hud_show')).toHaveLength(0);
    await call('laptop_GOVERMENT_addMember', 2, 'free test');
    expect(to(6, 'hud_show')).toHaveLength(1);
    expect(JSON.parse(String(to(6, 'hud_show')[0].args[1]))).toMatchObject({ id: 6, function: 'yesNo_fractionInvite' });
    expect(texts(2)).toContain('Du hast free test eingeladen!');
  });

  it('SICHERHEIT kick: fremde Fraktion/Gang kann weder online noch offline kündigen', async () => {
    gang.fracRank = 12;
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 4242, firstname: 'X', lastname: 'Y', fractionID: 2, fracRank: 3, frakInvite: null }] : []);
    await call('laptop_GOVERMENT_kick', 5, 4242);
    await call('laptop_GOVERMENT_kick', 1, 4242); // GOV-Leitung, Ziel aber LSPD (offline)
    await call('laptop_GOVERMENT_kick', 1, cop.accountId); // online, andere Fraktion
    expect(executed).toHaveLength(0);
    expect(texts(5)).toContain('Du bist dazu nicht berechtigt!');
    expect(texts(1).filter((t) => t === 'Du bist dazu nicht berechtigt!')).toHaveLength(2);
  });

  it('Audit 12.12.2026: mehrere Charaktere je Account – online in anderer Fraktion, GOV-Charakter offline wird gekündigt', async () => {
    respond = (sql, params) =>
      sql.includes('`account_id` = ? AND `fractionID` = ?') && params[1] === 6 ? [{ id: 4400, firstname: 'Zweit', lastname: 'Char', fractionID: 6, fracRank: 2, frakInvite: null }] : [];
    await call('laptop_GOVERMENT_kick', 1, cop.accountId);
    expect(cop.fractionId).toBe(2);
    const e = executed.find((x) => x.sql.includes('`fractionID` = NULL'))!;
    expect(e.params).toEqual([4400, 6]);
    expect(texts(1)).toContain('Du hast Zweit Char gekündigt!');
  });

  it('kick online: Reset im Speicher und in der DB, Frak-Sperre 7 Tage bei < 7 Tagen Mitgliedschaft', async () => {
    Object.assign(mem, { gtf: true, secrservchief: true, secrservcn: 'Eagle', frakInvite: new Date(Date.now() - 2 * 86_400_000), duty: true });
    // 12.12.2026: removeWeapons vor dem Dienst-Reset → trifft den Dienstsatz, Zivilsatz bleibt
    for (const s of Object.values(mem.weapons.sets)) s.clear();
    mem.weapons.sets.normal.set('WEAPON_BAT', { ammo: 1 });
    mem.weapons.active = new Map([['WEAPON_PISTOL', { ammo: 50 }]]);
    await call('laptop_GOVERMENT_kick', 2, mem.accountId);
    expect(executed.some((e) => e.sql.includes('DELETE FROM `character_weapons`') && e.params.join() === '300,1,0')).toBe(true);
    expect(mem.weapons.sets.duty.size).toBe(0);
    expect([...mem.weapons.sets.normal.keys()]).toEqual(['WEAPON_BAT']);
    for (const s of Object.values(mem.weapons.sets)) s.clear();
    mem.weapons.active = new Map();
    expect(mem).toMatchObject({ fractionId: 0, fracRank: 0, gtf: false, secrservchief: false, secrservcn: '', dienstnummer: '' });
    expect(mem.frakSperre!.getTime()).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    const reset = executed.find((e) => e.sql.includes('`fractionID` = NULL'))!;
    expect(reset.params).toEqual([300]);
    expect(executed.some((e) => e.sql.includes('`frakSperre` = ?') && e.params[1] === 300)).toBe(true);
    expect(texts(3)).toContain('Du wurdest von Lead Test gekündigt!');
    expect(to(2, 'laptop_GOVERMENT_setManageActive')).toHaveLength(1); // Gesamtprüfung 13.12.2026: Liste auch nach Online-Kick
  });

  it('kick: gleicher Rang verboten (wie UI), offline mit Fraktionsbedingung und Listen-Refresh', async () => {
    boss.fracRank = 10;
    await call('laptop_GOVERMENT_kick', 2, boss.accountId);
    expect(texts(2)).toContain('Du bist dazu nicht berechtigt!');
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 777, firstname: 'Off', lastname: 'Line', fractionID: 6, fracRank: 2, frakInvite: '2000-01-01 00:00:00' }] : []);
    await call('laptop_GOVERMENT_kick', 2, 7777);
    const e = executed.find((x) => x.sql.includes('`fractionID` = NULL'))!;
    expect(e.sql).toContain('AND `fractionID` = ?');
    expect(e.sql).not.toContain('frakSperre');
    expect(e.params).toEqual([777, 6]);
    expect(texts(2)).toContain('Du hast Off Line gekündigt!');
    expect(to(2, 'laptop_GOVERMENT_setManageActive')).toHaveLength(1);
  });

  it('uprank/downrank: Rechte, Grenzen, DB parametrisiert', async () => {
    await call('laptop_GOVERMENT_uprank', 3, chief.accountId); // Rang 3 → keine Leitung
    expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_GOVERMENT_uprank', 1, chief.accountId);
    expect(chief.fracRank).toBe(6);
    // Audit 12.12.2026: gemeinsame Rangänderung (staff.ts) mit Fraktionsbedingung
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', params: [6, 800, 6] });
    lead.fracRank = 11;
    await call('laptop_GOVERMENT_uprank', 1, lead.accountId); // 11 + 1 >= 12
    expect(lead.fracRank).toBe(11);
    await call('laptop_GOVERMENT_downrank', 1, chief.accountId);
    expect(chief.fracRank).toBe(5);
    mem.fracRank = 1;
    await call('laptop_GOVERMENT_downrank', 1, mem.accountId); // online nicht unter 1
    expect(mem.fracRank).toBe(1);
    await call('laptop_GOVERMENT_downrank', 7, chief.accountId); // Army-Spieler: still ignoriert
    expect(chief.fracRank).toBe(5);
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 555, fracRank: 4, firstname: 'O', lastname: 'L', fractionID: 6 }] : []);
    executed.length = 0;
    await call('laptop_GOVERMENT_downrank', 1, 5555);
    expect(executed[0].params).toEqual([3, 555, 6]);
  });

  it('SICHERHEIT gtf: Rang-11-Spieler anderer Fraktionen dürfen nicht; GOV-Chief darf; Texte', async () => {
    await call('laptop_GOVERMENT_gtf', 5, mem.accountId); // Gang Rang 11
    expect(mem.gtf).toBe(false);
    expect(texts(5)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_GOVERMENT_gtf', 1, cop.accountId); // Ziel nicht in GOV
    expect(cop.gtf).toBe(false);
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: -1 }] : []);
    await call('laptop_GOVERMENT_gtf', 1, mem.accountId);
    expect(mem.gtf).toBe(true);
    expect(texts(1)).toContain('Du hast Mem Test zum Secret Service hinzugefügt!');
    expect(texts(3)).toContain('Du bist nun beim Secret Service!');
    mem.specialduty = true;
    mem.duty = true;
    // 12.12.2026: Spezialdienst-Waffen bleiben im Spezialdienst-Satz (vorher nur Flag → falscher Satz)
    for (const s of Object.values(mem.weapons.sets)) s.clear();
    mem.weapons.active = new Map([['WEAPON_CARBINERIFLE', { ammo: 90 }]]);
    await call('laptop_GOVERMENT_gtf', 1, mem.accountId);
    expect(mem).toMatchObject({ gtf: false, specialduty: false });
    expect([...mem.weapons.sets.specialDuty.keys()]).toEqual(['WEAPON_CARBINERIFLE']);
    expect(mem.weapons.active.size).toBe(0);
    expect(to(3, 'switch_weapon_specialduty').at(-1)!.args).toEqual([false]);
    for (const s of Object.values(mem.weapons.sets)) s.clear();
    mem.weapons.active = new Map();
    // 13.12.2026: Entfernen gibt Codename/Chief/Commander mit frei (fraction/special-unit.ts), Protokoll log_special_unit
    expect(executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `gtf` = 0'))).toEqual({ sql: "UPDATE `characters` SET `gtf` = 0, `specialduty` = 0, `secrservcn` = '', `secrservchief` = 0, `unit_commander` = 0 WHERE `id` = ?", params: [300] });
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_special_unit`'))).toBe(true);
  });

  it('gtf-Cap: Rang 9 (Chief) → Cap greift, Rang 10 → Cap greift nicht', async () => {
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: 1 }] : sql.includes('COUNT(*)') ? [{ n: 1 }] : []);
    chief.fracRank = 9;
    await call('laptop_GOVERMENT_gtf', 8, mem.accountId);
    expect(mem.gtf).toBe(false);
    expect(texts(8)).toContain('Das GTF-Cap für diese Fraction ist bereits erreicht!');
    chief.fracRank = 10;
    await call('laptop_GOVERMENT_gtf', 8, mem.accountId);
    expect(mem.gtf).toBe(true);
  });

  it('gtf offline: Fraktionsbedingung im UPDATE', async () => {
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 321, gtf: 0, firstname: 'O', lastname: 'F', fractionID: 6 }] : sql.includes('fraction_special_cap') ? [] : []);
    // 13.12.2026: Fraktion wird in der Transaktion an der gesperrten Zeile geprüft (fraction/special-unit.ts)
    unitOffline = [{ id: 321, account_id: 3210, firstname: 'O', lastname: 'F', fractionID: 6, fracRank: 2, gtf: 0, chief: 0, unit_commander: 0, codename: '' }];
    await call('laptop_GOVERMENT_gtf', 1, 3210);
    unitOffline = [];
    expect(executed.find((e) => e.sql.startsWith('UPDATE'))).toEqual({ sql: 'UPDATE `characters` SET `gtf` = 1 WHERE `id` = ?', params: [321] });
    unitOffline = [{ id: 321, account_id: 3210, firstname: 'O', lastname: 'F', fractionID: 3, fracRank: 2, gtf: 0, chief: 0, unit_commander: 0, codename: '' }];
    executed.length = 0;
    await call('laptop_GOVERMENT_gtf', 1, 3210); // inzwischen in anderer Fraktion → nichts gespeichert
    unitOffline = [];
    expect(executed.filter((e) => e.sql.startsWith('UPDATE'))).toEqual([]);
    expect(texts(1)).toContain('Du hast O F zum Secret Service hinzugefügt!');
  });

  it('Army: gtf mit sfchief und Special-Forces-Texten', async () => {
    const s2 = await mk(11, 'Grunt');
    Object.assign(s2, { fractionId: 7, fracRank: 2, gtf: false });
    soldier.fracRank = 5;
    soldier.sfchief = true;
    await call('laptop_army_gtf', 7, s2.accountId);
    expect(s2.gtf).toBe(true);
    expect(texts(7)).toContain('Du hast Grunt Test zu den Special Forces hinzugefügt!');
    expect(texts(11)).toContain('Du bist nun bei den Special Forces!');
    chars.characters.delete(s2.accountId);
  });
});

describe('Notrufe', () => {
  it('servicesActive: serviceCallData mit Zeitformat; andere Fraktion bekommt leere Liste', async () => {
    addCall('gov', 1, 'Anrufer');
    addCall('gov', 2, 'Zweiter', 100);
    await call('laptop_GOVERMENT_servicesActive', 3);
    const d = lastData(3, 'laptop_GOVERMENT_setServiceActive') as Record<string, unknown>[];
    expect(d[0]).toEqual({ id: 1, name: 'Anrufer', text: '05-01-2026 07:08:09 - Hilfe', phone: '555', x: 1, y: 2, z: 3, acceptedBy: null, fractionTag: null });
    expect(d[1].acceptedBy).toBe('Jemand ');
    await call('laptop_GOVERMENT_servicesActive', 7);
    expect(lastData(7, 'laptop_GOVERMENT_setServiceActive')).toEqual([]);
  });

  it('acceptRequest: nur GOV, Name/Codename, Meldung an alle GOV, doppelt verboten', async () => {
    addCall('gov', 5, 'Opfer');
    await call('laptop_GOVERMENT_acceptRequest', 7, 5);
    expect(SVC.serviceCalls('gov').get(5)!.acceptedByCharacterID).toBeNull();
    mem.specialduty = true;
    await call('laptop_GOVERMENT_acceptRequest', 3, 5);
    expect(SVC.serviceCalls('gov').get(5)!.acceptedByCharacterID).toBeNull(); // Audit 12.12.2026: nicht im Dienst
    mem.duty = true;
    await call('laptop_GOVERMENT_acceptRequest', 3, 5);
    expect(SVC.serviceCalls('gov').get(5)).toMatchObject({ acceptedByCharacterID: 300, acceptedByFirstName: 'Secret Service Beamter', acceptedByLastName: '' });
    expect(texts(1)).toContain('Secret Service Beamter hat den dispatch von Opfer angenommen!');
    await call('laptop_GOVERMENT_acceptRequest', 1, 5);
    expect(texts(1)).toContain('Dieser Notruf wurde bereits angenommen!');
    expect(to(3, 'laptop_GOVERMENT_setServiceActive')).toHaveLength(1);
  });

  it('SICHERHEIT removeRequest: Fremde dürfen nicht, Name aus dem Notruf, kein Spam ohne Notruf', async () => {
    addCall('gov', 6, 'Echt', 100);
    await call('laptop_GOVERMENT_removeRequest', 6, 6, 'Fake');
    expect(SVC.serviceCalls('gov').has(6)).toBe(true);
    await call('laptop_GOVERMENT_removeRequest', 1, 99, 'Spam');
    expect(texts(3)).toHaveLength(0);
    addCall('gov', 7, 'Offen');
    await call('laptop_GOVERMENT_removeRequest', 1, 7, 'Offen');
    expect(texts(1)).toContain('Du musst den Notruf zuerst annehmen!');
    await call('laptop_GOVERMENT_removeRequest', 2, 6, 'Fake');
    expect(SVC.serviceCalls('gov').has(6)).toBe(false);
    expect(texts(3).some((t) => t.startsWith('Der Notruf von Echt wurde von ') && t.endsWith(' Lead Test abgeschlossen!'))).toBe(true);
  });

  it('Army: eigene Notrufliste', async () => {
    addCall('army', 1, 'Soldat');
    addCall('gov', 1, 'Gov');
    await call('laptop_army_servicesActive', 7);
    expect((lastData(7, 'laptop_army_setServiceActive') as { name: string }[]).map((c) => c.name)).toEqual(['Soldat']);
  });
});

describe('Delegationen (Akte, Kennzeichen, Rundmeldung)', () => {
  it('searchPlayer/requestVehicleData antworten mit Präfix; Army-Spieler bekommt unter GOVERMENT nichts', async () => {
    await call('laptop_GOVERMENT_searchPlayer', 1, '');
    expect(lastData(1, 'laptop_GOVERMENT_setSearchActive')).toEqual([]);
    await call('laptop_GOVERMENT_searchPlayer', 7, '');
    expect(to(7, 'laptop_GOVERMENT_setSearchActive')).toHaveLength(0);
    await call('laptop_army_searchPlayer', 7, '');
    expect(to(7, 'laptop_army_setSearchActive')).toHaveLength(1);
    await call('laptop_GOVERMENT_requestVehicleData', 1, '');
    expect(to(1, 'laptop_GOVERMENT_setVehicleData')[0].args[0]).toBe('[]');
  });

  it('Sperrzonen: getZones über GOVERMENT', async () => {
    await call('laptop_GOVERMENT_getZones', 1);
    expect(to(1, 'laptop_GOVERMENT_setZones')).toHaveLength(1);
  });

  it('BUG removeCrime (characterID, paragraph_id, 0): Kategorie aus dem Akteneintrag', async () => {
    respond = (sql) => (sql.includes('SELECT `category` FROM `character_crime`') ? [{ category: 4 }] : sql.includes('SELECT `id` FROM `character_crime`') ? [{ id: 5 }] : []);
    await call('laptop_GOVERMENT_removeCrime', 1, 300, 12, 0);
    // 12.12.2026: Auswahl per (Person, Kategorie, Paragraf), dann Archiv + Löschen per ID
    expect(queried.find((q) => q.sql.includes('SELECT `id` FROM `character_crime`'))!.params).toEqual([300, 4, 12]);
    const del = executed.find((e) => e.sql.startsWith('DELETE FROM `character_crime`'))!;
    expect(del.params).toEqual([5]);
  });

  it('removeCrime: ohne Dienst bzw. als Army unter GOVERMENT keine DB-Abfrage', async () => {
    boss.duty = false;
    await call('laptop_GOVERMENT_removeCrime', 1, 300, 12, 0);
    await call('laptop_GOVERMENT_removeCrime', 7, 300, 12, 0);
    expect(queried).toHaveLength(0);
    expect(executed).toHaveLength(0);
  });

  it('BUG-80 saveDetails: alle vier Felder werden übernommen, auch leere', async () => {
    await call('laptop_GOVERMENT_saveDetails', 1, 300, 'H', 'B2', 'N2');
    expect(mem.pdInformation).toMatchObject({ house: 'H', belong: 'B2', note: 'N2' });
    await call('laptop_GOVERMENT_saveDetails', 1, 300, '', '', 'nur Notiz');
    expect(mem.pdInformation).toMatchObject({ house: '', belong: '', note: 'nur Notiz' });
  });

  it('alle Events registriert (beide Präfixe)', () => {
    const names = [
      'homeActive', 'addMember', 'kick', 'downrank', 'uprank', 'manageActive', 'gtf', 'servicesActive', 'acceptRequest', 'removeRequest',
      'searchPlayer', 'requestVehicleData', 'sendMessage', 'sendNotification', 'announceZone', 'cancelZone', 'getZones',
      'extra_detailActive', 'extra_createcaseActive', 'requestParagraph', 'saveDetails', 'removeCrime', 'removeLicense', 'extendLicenseBan',
    ];
    for (const pr of ['GOVERMENT', 'army']) for (const n of names) expect(handlers.has(`laptop_${pr}_${n}`), `laptop_${pr}_${n}`).toBe(true);
  });
});
