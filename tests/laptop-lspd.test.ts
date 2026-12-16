import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { specialUnitRows } from './support/special-unit-rows';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – LSPD (LaptopLSPDEvent.cs) inkl. der gemeinsamen Staatsfraktions-Verwaltung. */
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
let L: typeof import('../src/server/laptop/lspd');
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

let chief: Ch; // 1: LSPD Rang 12
let lead: Ch; // 2: LSPD Rang 10
let cop: Ch; // 3: LSPD Rang 3
let fib: Ch; // 4: FIB Rang 10
let civ: Ch; // 5: ohne Fraktion
let gang: Ch; // 6: Gang Rang 5

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  SVC = await import('../src/server/phone/service');
  L = await import('../src/server/laptop/lspd');
  L.registerLaptopLspd();
  chief = await mk(1, 'Chief');
  lead = await mk(2, 'Lead');
  cop = await mk(3, 'Cop');
  fib = await mk(4, 'Fib');
  civ = await mk(5, 'Civ');
  gang = await mk(6, 'Gang');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  respond = () => [];
  SVC.clearServiceCalls();
  const base = { duty: true, specialduty: false, aduty: false, gtf: false, fmedic: false, swatchief: false, isLeitstelle: false, inPrison: false, frakInvite: null, frakSperre: null, suspend: null, level: 10, dienstnummer: '' };
  Object.assign(chief, base, { fractionId: 2, fracRank: 12, dienstnummer: '01' });
  Object.assign(lead, base, { fractionId: 2, fracRank: 10, dienstnummer: '02' });
  Object.assign(cop, base, { fractionId: 2, fracRank: 3, dienstnummer: '17', duty: false });
  Object.assign(fib, base, { fractionId: 3, fracRank: 10 });
  Object.assign(civ, base, { fractionId: 0, fracRank: 0, duty: false });
  Object.assign(gang, base, { fractionId: 12, fracRank: 5, duty: false });
});

describe('Übersicht / Notrufe / Häftlinge', () => {
  it('homeActive: Beamtenliste (memberData), Zähler, Leitstelle, DEFCON', async () => {
    cop.player.setShared('funkKanal', 7);
    chief.player.setShared('funkKanal', 0);
    lead.isLeitstelle = true;
    await call('laptop_lspd_homeActive', 3);
    const d = lastData<import('../src/server/laptop/lspd').OverviewData>(3, 'laptop_lspd_setLSPDOverview')!;
    // STREIFENDEFCON 16.12.2026: DEFCON und Army-Streifendienst stehen in der Streifen-App, nicht mehr in der Übersicht
    expect(Object.keys(d)).toEqual(['duty', 'specialduty', 'offduty', 'officers', 'leitstelle']);
    expect(d.duty).toBe(2);
    expect(d.offduty).toBe(1);
    expect(d.leitstelle).toBe('Lead Test');
    expect(d.officers).toContainEqual({ id: '17', dutyrank: null, name: 'Cop Test', rank: 3, rankname: 'Officer', phone: 5553, duty: false, codename: null, funkChannel: '7' });
    expect(d.officers.find((o) => o.name === 'Chief Test')!.funkChannel).toBe('Aus');
  });

  it('homeActive (STAATSUEBERSICHT 15.12.2026): FIB ab fib.stateOverviewMinRank (Standard 1), unter dem Wert leer', async () => {
    const st = await import('../src/server/core/server-settings');
    fib.fracRank = 1;
    await call('laptop_lspd_homeActive', 4);
    expect(lastData<{ officers: unknown[] }>(4, 'laptop_lspd_setLSPDOverview')!.officers).toHaveLength(3);
    await st.setSetting(fakeDb, 'fib.stateOverviewMinRank', 5, 1);
    fib.fracRank = 4;
    await call('laptop_lspd_homeActive', 4);
    expect(lastData<{ officers: unknown[]; duty: number }>(4, 'laptop_lspd_setLSPDOverview')).toMatchObject({ officers: [], duty: 0 });
    st.resetSettingValues();
    fib.fracRank = 10;
  });

  it('servicesActive: nur LSPD, Text mit Zeit "dd-MM-yyyy HH:mm:ss", fractionTag (SAPD)', async () => {
    SVC.serviceCalls('lspd').set(0, { id: 0, name: 'Anrufer', text: 'Hilfe', phone: '555', x: 1, y: 2, z: 3, time: new Date(2026, 0, 2, 3, 4, 5), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    await call('laptop_lspd_servicesActive', 3);
    expect(lastData<unknown[]>(3, 'laptop_lspd_setLSPDServiceActive')).toEqual([
      { id: 0, name: 'Anrufer', text: '02-01-2026 03:04:05 - Hilfe', phone: '555', x: 1, y: 2, z: 3, acceptedBy: null, fractionTag: '(SAPD)' },
    ]);
    await call('laptop_lspd_servicesActive', 4);
    expect(lastData<unknown[]>(4, 'laptop_lspd_setLSPDServiceActive')).toEqual([]);
  });

  it('acceptRequest: nur LSPD, setzt acceptedBy, meldet LSPD+FIB, zweimal → Fehler, feuert serviceCallsChanged', async () => {
    const changed: string[] = [];
    SVC.onServiceCallsChanged((k) => changed.push(k));
    SVC.serviceCalls('lspd').set(4, { id: 4, name: 'Anrufer', text: 'x', phone: '', x: 0, y: 0, z: 0, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    await call('laptop_lspd_acceptRequest', 5, 4);
    expect(SVC.serviceCalls('lspd').get(4)!.acceptedByCharacterID).toBeNull();
    // Audit 12.12.2026: ohne Dienst kein Annehmen
    await call('laptop_lspd_acceptRequest', 3, 4);
    expect(SVC.serviceCalls('lspd').get(4)!.acceptedByCharacterID).toBeNull();
    expect(texts(3)).toContain('Du musst im Dienst sein!');
    cop.duty = true;
    await call('laptop_lspd_acceptRequest', 3, 4);
    const c = SVC.serviceCalls('lspd').get(4)!;
    expect(c.acceptedByCharacterID).toBe(300);
    expect(c.acceptedByFirstName).toBe('Officer Cop Test');
    expect(texts(4)).toContain('Officer Cop Test hat den dispatch von Anrufer angenommen!');
    expect(texts(5)).toEqual([]);
    expect(lastData<{ acceptedBy: string }[]>(3, 'laptop_lspd_setLSPDServiceActive')![0].acceptedBy).toBe('Officer Cop Test ');
    expect(changed).toEqual(['lspd']);
    await call('laptop_lspd_acceptRequest', 1, 4);
    expect(texts(1)).toContain('Dieser Notruf wurde bereits angenommen!');
  });

  it('acceptRequest im Spezialdienst: Codename bzw. "SWAT Officer"', async () => {
    SVC.serviceCalls('lspd').set(1, { id: 1, name: 'A', text: 'x', phone: '', x: 0, y: 0, z: 0, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    Object.assign(cop, { specialduty: true, swatcn: '', duty: true });
    await call('laptop_lspd_acceptRequest', 3, 1);
    expect(SVC.serviceCalls('lspd').get(1)!.acceptedByFirstName).toBe('SWAT Officer');
  });

  it('removeRequest (SICHERHEIT): nur LSPD, nur angenommene, Name aus dem Notruf statt vom Client', async () => {
    SVC.serviceCalls('lspd').set(2, { id: 2, name: 'Echt', text: 'x', phone: '', x: 0, y: 0, z: 0, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    await call('laptop_lspd_removeRequest', 3, 2, 'Echt');
    expect(texts(3)).toContain('Du musst im Dienst sein!'); // Audit 12.12.2026
    cop.duty = true;
    await call('laptop_lspd_removeRequest', 3, 2, 'Echt');
    expect(texts(3)).toContain('Du musst den Notruf zuerst annehmen!');
    SVC.serviceCalls('lspd').get(2)!.acceptedByCharacterID = 100;
    await call('laptop_lspd_removeRequest', 5, 2, 'Spam an alle');
    expect(SVC.serviceCalls('lspd').has(2)).toBe(true);
    await call('laptop_lspd_removeRequest', 3, 99, 'Spam an alle');
    expect(texts(1).some((t) => t.includes('Spam'))).toBe(false);
    await call('laptop_lspd_removeRequest', 3, 2, 'Spam an alle');
    expect(SVC.serviceCalls('lspd').has(2)).toBe(false);
    expect(texts(4)).toContain('Officer Cop Test hat den dispatch von Echt abgeschlossen.');
  });

  it('prisonActive (BUG): Antwort an laptop_lspd_setPrisonActive, HE = prisonTime / 60', async () => {
    Object.assign(gang, { inPrison: true, prisonTime: 125 });
    await call('laptop_lspd_prisonActive', 3);
    expect(to(3, 'laptop_lspd_prisonActive')).toHaveLength(0);
    expect(lastData(3, 'laptop_lspd_setPrisonActive')).toEqual([{ id: 0, name: 'Gang Test', time: 2 }]);
    await call('laptop_lspd_prisonActive', 4);
    expect(to(4, 'laptop_lspd_setPrisonActive')).toHaveLength(0);
  });
});

describe('Akte / Rundmeldung (Delegation)', () => {
  it('saveDetails (SICHERHEIT): ohne LSPD-Dienst nichts, im Dienst parametrisiert gespeichert', async () => {
    respond = (sql) => (sql.includes('FROM `characters`') ? [{ id: 900, firstname: 'Off', lastname: 'Line' }] : []);
    await call('laptop_lspd_saveDetails', 5, 900, 'Haus', 'Gang', 'Notiz');
    expect(executed).toHaveLength(0);
    await call('laptop_lspd_saveDetails', 1, 900, "Haus'", 'Gang', 'Notiz');
    expect(executed[0].sql).toContain('INSERT INTO `character_lspd_information`');
    expect(executed[0].params).toEqual([900, "Haus'", 'Gang', 'Notiz']);
  });

  it('removeCrime: (characterId, reason_id, paragraph_id) → Kategorie/Paragraph richtig', async () => {
    // 12.12.2026: Auswahl per (Person, Kategorie, Paragraf), dann Archiv + Löschen per ID
    let sel: readonly unknown[] = [];
    respond = (sql, params) => (sql.includes('SELECT `id` FROM `character_crime`') ? ((sel = params), [{ id: 5 }]) : sql.includes('FROM `characters`') ? [{ firstname: 'Off', lastname: 'Line' }] : []);
    await call('laptop_lspd_removeCrime', 1, 900, 4, 12);
    expect(sel).toEqual([900, 4, 12]);
    const del = executed.find((e) => e.sql.startsWith('DELETE FROM `character_crime`'))!;
    expect(del.params).toEqual([5]);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_crime_archive`'))!.params).toEqual([expect.any(String), 'Aus der Akte gelöscht', 5]);
  });

  it('sendNotification: Rundmeldung erst ab Rang 7, Präfix lspd', async () => {
    await call('laptop_lspd_sendNotification', 3, 'Hallo');
    expect(emitted.some((e) => e.name === 'announce_send')).toBe(false);
    await call('laptop_lspd_sendNotification', 1, 'Hallo');
    expect(emitted.some((e) => e.name === 'announce_send')).toBe(true);
  });
});

describe('Verwaltung', () => {
  it('manageActive: online + offline, sortiert, memberSettings-Felder; FIB-Leitung darf, FIB Rang 9 nicht', async () => {
    chief.swatchief = true;
    cop.suspend = new Date(Date.now() + 86_400_000);
    respond = (sql) =>
      sql.includes('WHERE `fractionID` = ?')
        ? [
            { id: 100, account_id: 10, firstname: 'Chief', lastname: 'Test', fracRank: 12, phoneNumber: 1, gtf: 0, fmedic: 0, suspend: null },
            { id: 777, account_id: 77, firstname: 'Aaron', lastname: 'Off', fracRank: 3, phoneNumber: 4711, gtf: 1, fmedic: 0, suspend: '2099-01-02 03:04:00' },
          ]
        : [];
    await call('laptop_lspd_manageActive', 1);
    const d = lastData<{ rank: number; currentCharacterId: number; swatchief: boolean; hrtchief: boolean; members: Record<string, unknown>[] }>(1, 'laptop_lspd_setManageActive')!;
    expect(Object.keys(d)).toEqual(['rank', 'currentCharacterId', 'swatchief', 'hrtchief', 'sfchief', 'secrservchief', 'unitManage', 'members', 'staffTools', 'canInvite', 'canKick', 'canRank', 'canFmedic', 'canRankRights']); // LAPSTAFF 14.12.2026: staffTools (Knöpfe Dienstzeiten/Protokoll); FRAKRECHTE 16.12.2026: Verwaltungs-Flags
    expect(d).toMatchObject({ rank: 12, currentCharacterId: 100, swatchief: true, hrtchief: false });
    expect(d.members.map((m) => m.name)).toEqual(['Chief Test', 'Lead Test', 'Aaron Off', 'Cop Test']);
    expect(d.members[2]).toEqual({
      rank: 3, rankname: 'Officer', dutyrank: null, name: 'Aaron Off', id: 777, number: 4711, codename: null, accountID: 77, gtf: true, fmedic: false, civilduty: false, duty: false, specialduty: false, online: false, suspend: '2099-01-02 03:04', suspendBy: null, suspendReason: null, // 13.12.2026: nur für Leitung/FIB
    });
    expect(d.members[3]).toMatchObject({ rankname: 'Officer', online: true, suspend: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/) });
    await call('laptop_lspd_manageActive', 4);
    expect(lastData<{ swatchief: boolean }>(4, 'laptop_lspd_setManageActive')).toBeDefined();
    fib.fracRank = 9;
    emitted.length = 0;
    await call('laptop_lspd_manageActive', 4);
    expect(to(4, 'laptop_lspd_setManageActive')).toHaveLength(0);
  });

  it('kick online: Felder zurückgesetzt, Fraktionssperre, Waffen gelöscht, parametrisiert', async () => {
    cop.frakInvite = new Date(Date.now() - 2 * 86_400_000); // SAPD: unter 3 Tagen → 7 Tage Sperre (12.12.2026)
    Object.assign(cop, { gtf: true, swatcn: 'Ghost', dienstnummer: '17' });
    await call('laptop_lspd_kick', 1, 30);
    expect(cop).toMatchObject({ fractionId: 0, fracRank: 0, gtf: false, swatcn: '', dienstnummer: '' });
    expect(cop.frakSperre!.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    expect(executed.some((e) => e.sql === 'DELETE FROM `character_weapons` WHERE `character_id` = ?' && e.params[0] === 300)).toBe(true);
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `fractionID` = NULL'))!;
    expect(upd.sql).toContain('`frakSperre` = ?');
    expect(upd.sql).not.toContain('civilduty');
    expect(upd.params.at(-1)).toBe(300);
    expect(texts(3)).toContain('Du wurdest von Chief Test gekündigt!');
  });

  it('kick (SICHERHEIT): kein Leiter, gleicher Rang, fremde Fraktion → verweigert', async () => {
    await call('laptop_lspd_kick', 3, 20);
    expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_lspd_kick', 2, 20); // sich selbst / gleicher Rang
    expect(lead.fractionId).toBe(2);
    await call('laptop_lspd_kick', 1, 60); // Gang online → nicht in der LSPD → offline nicht gefunden
    expect(gang.fractionId).toBe(12);
    expect(texts(1)).toContain('Spieler nicht gefunden!');
    expect(executed).toHaveLength(0);
  });

  it('kick offline: Suche mit account_id UND fractionID, Update mit Fraktionsbedingung, Liste neu', async () => {
    respond = (sql, params) => (sql.includes('`account_id` = ? AND `fractionID` = ?') && params[0] === 999 ? [{ id: 9990, firstname: 'Off', lastname: 'Line', fracRank: 2, frakInvite: null }] : []);
    await call('laptop_lspd_kick', 1, 999);
    const upd = executed.find((e) => e.sql.includes('SET `fractionID` = NULL'))!;
    expect(upd.sql).toMatch(/WHERE `id` = \? AND `fractionID` = \?$/);
    expect(upd.params).toEqual([9990, 2]);
    expect(texts(1)).toContain('Du hast Off Line gekündigt!');
    expect(to(1, 'laptop_lspd_setManageActive')).toHaveLength(1);
  });

  it('Gesamtprüfung 13.12.2026: Leitung außer Dienst oder suspendiert kann per Event nicht verwalten', async () => {
    chief.duty = false;
    await call('laptop_lspd_kick', 1, 30);
    await call('laptop_lspd_uprank', 1, 30);
    await call('laptop_lspd_downrank', 1, 30);
    await call('laptop_lspd_fmedic', 1, 30);
    await call('laptop_lspd_gtf', 1, 30);
    await call('laptop_lspd_addMember', 1, 'Civ Test');
    expect(cop.fractionId).toBe(2);
    expect(cop.fracRank).toBe(3);
    expect(cop.fmedic).toBe(false);
    expect(cop.gtf).toBe(false);
    expect(to(5, 'hud_show')).toHaveLength(0);
    expect(executed).toHaveLength(0);
    expect(texts(1)).toContain('Du musst im Dienst sein, um die Fraktion zu verwalten!');
    // suspendiert (z. B. Dienst per Admin gesetzt): ebenfalls gesperrt
    Object.assign(chief, { duty: true, suspend: new Date(2099, 0, 2, 3, 4) });
    await call('laptop_lspd_kick', 1, 30);
    await call('laptop_lspd_uprank', 1, 30);
    expect(cop.fractionId).toBe(2);
    expect(cop.fracRank).toBe(3);
    expect(executed).toHaveLength(0);
    expect(texts(1)).toContain('Du bist bis 02.01.2099 03:04 Uhr suspendiert und kannst die Fraktion nicht verwalten!');
  });

  it('Gesamtprüfung 13.12.2026: Liste nach Kick eines Online-Mitglieds und nach Rangänderung neu gesendet', async () => {
    await call('laptop_lspd_uprank', 1, 30);
    expect(cop.fracRank).toBe(4);
    expect(to(1, 'laptop_lspd_setManageActive')).toHaveLength(1);
    await call('laptop_lspd_downrank', 1, 30);
    expect(to(1, 'laptop_lspd_setManageActive')).toHaveLength(2);
    await call('laptop_lspd_kick', 1, 30);
    expect(cop.fractionId).toBe(0);
    expect(to(1, 'laptop_lspd_setManageActive')).toHaveLength(3);
  });

  it('uprank/downrank: Grenzen, DB, Dienstblatt-Hook; offline Rang 1 bleibt (BUG)', async () => {
    const synced: [number, number][] = [];
    L.onLspdRankChanged((id, r) => {
      synced.push([id, r]);
    });
    await call('laptop_lspd_uprank', 1, 30);
    expect(cop.fracRank).toBe(4);
    expect(executed.at(-1)!.params).toEqual([4, 300]);
    await call('laptop_lspd_uprank', 2, 30); // 4+1 >= ... ok (5 < 10)
    expect(cop.fracRank).toBe(5);
    lead.fracRank = 10;
    cop.fracRank = 9;
    await call('laptop_lspd_uprank', 2, 30); // 9+1 >= 10 → verweigert
    expect(cop.fracRank).toBe(9);
    await call('laptop_lspd_downrank', 1, 30);
    expect(cop.fracRank).toBe(8);
    cop.fracRank = 1;
    await call('laptop_lspd_downrank', 1, 30);
    expect(cop.fracRank).toBe(1);
    respond = (sql) => (sql.includes('`account_id` = ? AND `fractionID` = ?') ? [{ id: 9990, fracRank: 1, firstname: 'Off', lastname: 'Line' }] : []);
    executed.length = 0;
    await call('laptop_lspd_downrank', 1, 999);
    expect(executed).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(synced).toEqual([
      [300, 4],
      [300, 5],
      [300, 8],
    ]);
    // 13.12.2026: Rekrut → Rang 1 erst ab Visum 4 (Staatsfraktion), online wie offline
    Object.assign(cop, { fracRank: 0, level: 3 });
    await call('laptop_lspd_uprank', 1, 30);
    expect(cop.fracRank).toBe(0);
    expect(texts(1).at(-1)).toBe('Cop Test braucht für Rang 1 in Staatsfraktionen mindestens Visum 4 (aktuell Visum 3).');
    cop.level = 4;
    await call('laptop_lspd_uprank', 1, 30);
    expect(cop.fracRank).toBe(1);
    respond = (sql) => (sql.includes('`account_id` = ? AND `fractionID` = ?') ? [{ id: 9990, fracRank: 0, firstname: 'Off', lastname: 'Line', level: 3 }] : []);
    executed.length = 0;
    await call('laptop_lspd_uprank', 1, 999);
    expect(executed).toHaveLength(0);
    expect(texts(1).at(-1)).toBe('Off Line braucht für Rang 1 in Staatsfraktionen mindestens Visum 4 (aktuell Visum 3).');
    respond = (sql) => (sql.includes('`account_id` = ? AND `fractionID` = ?') ? [{ id: 9990, fracRank: 0, firstname: 'Off', lastname: 'Line', level: 4 }] : []);
    await call('laptop_lspd_uprank', 1, 999);
    expect(executed.at(-1)!.params).toEqual([1, 9990, 2]);
  });

  it('gtf: Cap greift für Rang 9 (SWAT-Chief), nicht für Rang 10+; specialduty fällt beim Entfernen', async () => {
    const capped = (sql: string) => (sql.includes('fraction_special_cap') ? [{ v: 1 }] : sql.includes('COUNT(*)') ? [{ n: 5 }] : []);
    respond = capped;
    Object.assign(lead, { fracRank: 9, swatchief: true });
    await call('laptop_lspd_gtf', 2, 30);
    expect(texts(2)).toContain('Das GTF-Cap für diese Fraction ist bereits erreicht!');
    expect(cop.gtf).toBe(false);
    Object.assign(lead, { fracRank: 10, swatchief: true });
    await call('laptop_lspd_gtf', 2, 30);
    expect(cop.gtf).toBe(true);
    expect(texts(3)).toContain('Du bist nun im SWAT!');
    Object.assign(cop, { specialduty: true, duty: true });
    // 12.12.2026: Spezialdienst-Waffen bleiben im Spezialdienst-Satz, Dienstsatz wird ausgerüstet
    for (const s of Object.values(cop.weapons.sets)) s.clear();
    cop.weapons.sets.duty.set('WEAPON_PISTOL', { ammo: 10 });
    cop.weapons.active = new Map([['WEAPON_CARBINERIFLE', { ammo: 90 }]]);
    await call('laptop_lspd_gtf', 1, 30);
    expect(cop).toMatchObject({ gtf: false, specialduty: false });
    expect([...cop.weapons.sets.specialDuty.keys()]).toEqual(['WEAPON_CARBINERIFLE']);
    expect([...cop.weapons.active.keys()]).toEqual(['WEAPON_PISTOL']);
    expect(to(3, 'switch_weapon_specialduty').at(-1)!.args).toEqual([false]);
    for (const s of Object.values(cop.weapons.sets)) s.clear();
    cop.weapons.active = new Map();
    // 13.12.2026: Entfernen gibt Codename/Chief/Commander mit frei (fraction/special-unit.ts)
    expect(executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `gtf` = 0'))!.sql).toBe("UPDATE `characters` SET `gtf` = 0, `specialduty` = 0, `swatcn` = '', `swatchief` = 0, `unit_commander` = 0 WHERE `id` = ?");
    // 13.12.2026: Leitung ab specialUnit.chiefAssignMinRank (10, vorher 11), Chief oder Commander – Rang 9 ohne Rolle nicht
    Object.assign(lead, { fracRank: 9, swatchief: false, unitCommander: false });
    await call('laptop_lspd_gtf', 2, 30);
    expect(texts(2)).toContain('Du bist dazu nicht berechtigt!');
    expect(cop.gtf).toBe(false);
    respond = () => []; // kein Bestands-Cap
    Object.assign(lead, { fracRank: 9, swatchief: false, unitCommander: true }); // Commander darf
    await call('laptop_lspd_gtf', 2, 30);
    expect(cop.gtf).toBe(true);
    Object.assign(lead, { unitCommander: false });
  });

  it('fmedic: ab Rang 11, nur eigene Fraktion (SICHERHEIT)', async () => {
    await call('laptop_lspd_fmedic', 2, 30);
    expect(cop.fmedic).toBe(false);
    await call('laptop_lspd_fmedic', 1, 30);
    expect(cop.fmedic).toBe(true);
    expect(texts(1)).toContain('Du hast Cop Test zu Feldmedic hinzugefügt!');
    await call('laptop_lspd_fmedic', 1, 50); // Zivilist
    expect(civ.fmedic).toBe(false);
  });

  it('addMember: nur Leitung, Prüfungen und YesNo-Einladung', async () => {
    await call('laptop_lspd_addMember', 3, 'Civ Test');
    expect(to(5, 'hud_show')).toHaveLength(0);
    await call('laptop_lspd_addMember', 1, 'gang test');
    expect(texts(1)).toContain('Die Person ist bereits in einer Fraktion!');
    civ.level = 2; // 13.12.2026: Rekrut ab Visum 3
    await call('laptop_lspd_addMember', 1, 'Civ Test');
    expect(texts(1)).toContain('Civ Test braucht für eine Einladung mindestens Visum 3 (aktuell Visum 2).');
    civ.level = 10;
    civ.frakSperre = new Date(Date.now() + 2.5 * 86_400_000);
    await call('laptop_lspd_addMember', 1, 'Civ Test');
    expect(texts(1)).toContain('Der Spieler kann erst in 2 Tagen wieder eingeladen werden!');
    civ.frakSperre = null;
    await call('laptop_lspd_addMember', 1, 'civ test');
    expect(to(5, 'hud_show')).toHaveLength(1);
    expect(texts(1)).toContain('Du hast civ test eingeladen!');
  });
});

/**
 * FRAKRECHTE 16.12.2026: Verwaltung (Einladen, Kündigen, Rang, F-Medic) über delegierbare Rechte
 * (laptop/management-rights.ts). Vorgaben = bisherige Schwellen; Rangbeziehung und Dienstpflicht bleiben fest.
 */
describe('Verwaltungsrechte (FRAKRECHTE)', () => {
  let MR: typeof import('../src/server/fraction/member-rights');
  let rookie: Ch; // 7: LSPD Rang 1
  beforeAll(async () => {
    MR = await import('../src/server/fraction/member-rights');
    rookie = await mk(7, 'Rookie');
  });
  beforeEach(() => {
    Object.assign(rookie, { duty: true, specialduty: false, aduty: false, gtf: false, fmedic: false, frakInvite: null, frakSperre: null, suspend: null, level: 10, fractionId: 2, fracRank: 1 });
    cop.duty = true; // Verwaltung nur im Dienst (staff.ts manageBlockError)
  });
  /** Einzelrechte wie aus der Tabelle fraction_member_rights geladen */
  const grant = async (c: Ch, ...keys: string[]) => {
    await MR.loadMemberRights({ query: async () => keys.map((k) => ({ character_id: c.characterId, fraction_id: c.fractionId, right_key: k })) } as unknown as Queryable);
  };
  const reset = () => {
    MR.resetMemberRightsCache();
    MR.resetRankRights();
  };

  it('Vorgaben unverändert: Rang 9 darf weder einladen noch kündigen, Rang 10 schon', async () => {
    lead.fracRank = 9;
    await call('laptop_lspd_addMember', 2, 'Civ Test');
    expect(to(5, 'hud_show')).toHaveLength(0);
    await call('laptop_lspd_kick', 2, 70);
    expect(rookie.fractionId).toBe(2);
    expect(texts(2)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_lspd_uprank', 2, 70);
    expect(rookie.fracRank).toBe(1);
    lead.fracRank = 10;
    await call('laptop_lspd_addMember', 2, 'Civ Test');
    expect(to(5, 'hud_show')).toHaveLength(1);
    await call('laptop_lspd_kick', 2, 70);
    expect(rookie.fractionId).toBe(0);
  });

  it('Vorgabe F-Medic bleibt Rang 11; Flags in der Verwaltungsliste', async () => {
    await call('laptop_lspd_fmedic', 2, 70);
    expect(rookie.fmedic).toBe(false);
    await call('laptop_lspd_manageActive', 2);
    expect(lastData(2, 'laptop_lspd_setManageActive')).toMatchObject({ canInvite: true, canKick: true, canRank: true, canFmedic: false, canRankRights: true });
    await call('laptop_lspd_manageActive', 3);
    expect(lastData(3, 'laptop_lspd_setManageActive')).toMatchObject({ canInvite: false, canKick: false, canRank: false, canFmedic: false, canRankRights: false });
    // FIB-Suspendierer in fremder App: keine Verwaltungs-Flags
    await call('laptop_lspd_manageActive', 4);
    expect(lastData(4, 'laptop_lspd_setManageActive')).toMatchObject({ canInvite: false, canKick: false, canRank: false, canFmedic: false, canRankRights: false });
  });

  it('Einzelrecht: Rang 3 lädt ein, kündigt und befördert niedrigere Ränge; Flags folgen', async () => {
    try {
      await grant(cop, 'memberInvite', 'memberKick', 'memberRank', 'fmedic');
      await call('laptop_lspd_manageActive', 3);
      expect(lastData(3, 'laptop_lspd_setManageActive')).toMatchObject({ canInvite: true, canKick: true, canRank: true, canFmedic: true, canRankRights: false });
      await call('laptop_lspd_addMember', 3, 'Civ Test');
      expect(to(5, 'hud_show')).toHaveLength(1);
      await call('laptop_lspd_fmedic', 3, 70);
      expect(rookie.fmedic).toBe(true);
      await call('laptop_lspd_uprank', 3, 70); // 1 → 2 (< eigener Rang 3)
      expect(rookie.fracRank).toBe(2);
      await call('laptop_lspd_uprank', 3, 70); // 2 → 3 wäre der eigene Rang → verweigert (Rangbeziehung bleibt)
      expect(rookie.fracRank).toBe(2);
      await call('laptop_lspd_kick', 3, 70);
      expect(rookie.fractionId).toBe(0);
    } finally {
      reset();
    }
  });

  it('Einzelrecht: Rangbeziehung bleibt – kein Kündigen gleich- oder höherrangiger Mitglieder', async () => {
    try {
      await grant(cop, 'memberKick');
      rookie.fracRank = 3;
      await call('laptop_lspd_kick', 3, 70); // gleicher Rang
      expect(rookie.fractionId).toBe(2);
      await call('laptop_lspd_kick', 3, 20); // Leitung (Rang 10)
      expect(lead.fractionId).toBe(2);
      expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
      cop.duty = false; // Dienstpflicht bleibt
      rookie.fracRank = 1;
      await call('laptop_lspd_kick', 3, 70);
      expect(rookie.fractionId).toBe(2);
    } finally {
      reset();
    }
  });

  it('Rangrechte der Fraktion: „Mitglieder entlassen ab Rang 5“ lässt Rang 5 kündigen, Rang 4 nicht', async () => {
    try {
      await MR.setRankRight(2, 'memberKick', 5, 0);
      cop.fracRank = 4;
      await call('laptop_lspd_kick', 3, 70);
      expect(rookie.fractionId).toBe(2);
      cop.fracRank = 5;
      await call('laptop_lspd_kick', 3, 70);
      expect(rookie.fractionId).toBe(0);
      // andere Fraktionen bleiben bei der Vorgabe
      expect(MR.effectiveMinRank(3, 'memberKick')).toBe(10);
    } finally {
      reset();
    }
  });
});
