import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – Dienst-Apps SAMD/LSMC, DMV/Fahrschule und Special Units. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];

const g = globalThis as Record<string, unknown>;
const buckets = new Map<number, number>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [1, 2, 3],
  SetEntityCoords: () => undefined,
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0, // DMVLIZENZ: Dimension je Spieler
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  GetHashKey: () => 1,
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  // 13.12.2026: Kündigung gibt Dienstnummer/Codenamen in einer Transaktion frei (fraction/service-identity.ts)
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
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
let MC: typeof import('../src/server/death/medic-calls');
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
const reset = (c: Ch, o: Partial<Ch>) =>
  Object.assign(c, {
    fractionId: 0, fracRank: 0, duty: false, specialduty: false, fmedic: false, gtf: false, aduty: false, level: 10, frakSperre: null, frakInvite: null,
    swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, swatcn: '', hrtcn: '', sfcn: '', secrservcn: '', dienstnummer: '', isLeitstelle: false,
    firstAid: false, car: false, truck: false, licenseSperreCar: null, suspend: null,
    ...o,
  });

let chief: Ch; // 1: SAMD Rang 11
let medic: Ch; // 2: SAMD Rang 5
let cop: Ch; // 3: LSPD Rang 12
let civ: Ch; // 4: Zivilist
let dmvBoss: Ch; // 5: DMV Rang 10
let dmv: Ch; // 6: DMV Rang 2
let swat: Ch; // 7: LSPD Rang 8, GTF, Spezialdienst
let fib: Ch; // 8: FIB Rang 10

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  MC = await import('../src/server/death/medic-calls');
  SVC = await import('../src/server/phone/service');
  (await import('../src/server/laptop/lsmc')).registerLaptopLsmc();
  (await import('../src/server/laptop/driving')).registerLaptopDriving();
  (await import('../src/server/economy/payment')).registerPayment();
  (await import('../src/server/laptop/special')).registerLaptopSpecial();
  chief = await mk(1, 'Chief');
  medic = await mk(2, 'Medic');
  cop = await mk(3, 'Cop');
  civ = await mk(4, 'Civ');
  dmvBoss = await mk(5, 'Boss');
  dmv = await mk(6, 'Lehrer');
  swat = await mk(7, 'Swat');
  fib = await mk(8, 'Agent');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  respond = () => [];
  MC.clearMedicCalls();
  SVC.clearServiceCalls();
  reset(chief, { fractionId: 1, fracRank: 11, duty: true, dienstnummer: '01', isLeitstelle: true });
  reset(medic, { fractionId: 1, fracRank: 5, frakInvite: new Date(Date.now() - 3 * 86_400_000) });
  reset(cop, { fractionId: 2, fracRank: 12, duty: true });
  reset(civ, {});
  reset(dmvBoss, { fractionId: 4, fracRank: 10, duty: true });
  reset(dmv, { fractionId: 4, fracRank: 2, duty: true, dienstnummer: '44' });
  reset(swat, { fractionId: 2, fracRank: 8, duty: true, specialduty: true, gtf: true, swatcn: 'Viper', fmedic: true });
  reset(fib, { fractionId: 3, fracRank: 10, duty: true });
});

/* ================= SAMD / LSMC ================= */
describe('LSMC', () => {
  it('Übersicht: SAMD, FIB/DOJ ab Rang 10 und Staatsleitung ab Rang 10 im Dienst (12.12.2026); overviewData-Form', async () => {
    await call('laptop_lsmc_homeActive', 4);
    expect(to(4, 'laptop_lsmc_setHomeActiveData')).toHaveLength(0);
    // SAPD-Leitung im Dienst: gegenseitige Einsicht der Staats-Apps
    await call('laptop_lsmc_homeActive', 3);
    expect(to(3, 'laptop_lsmc_setHomeActiveData')).toHaveLength(cop.fracRank >= 10 && cop.duty ? 1 : 0);
    chief.player.setShared('funkKanal', 7);
    medic.player.setShared('funkKanal', 0);
    await call('laptop_lsmc_homeActive', 8);
    const d = lastData(8, 'laptop_lsmc_setHomeActiveData') as Record<string, unknown>;
    expect(Object.keys(d)).toEqual(['duty', 'specialduty', 'offduty', 'officers', 'leitstelle']); // STREIFENDEFCON 16.12.2026: ohne defconLevel
    expect(d).toMatchObject({ duty: 1, offduty: 1, leitstelle: 'Chief Test' });
    expect((d.officers as unknown[])[0]).toEqual({ id: '01', dutyrank: null, name: 'Chief Test', rank: 11, rankname: 'Medical Director', phone: 5551, duty: true, codename: null, funkChannel: '7' });
    expect((d.officers as { funkChannel: string }[])[1]!.funkChannel).toBe('Aus');
  });

  it('Notrufe: Zeitformat, Zugriff SAMD und Feldmedic, sonst leer', async () => {
    const c = MC.addCustomMedicCall({ name: 'Opfer', reason: 'Hilfe', phone: '123', x: 1, y: 2, z: 3 });
    c.time = new Date(2026, 0, 5, 7, 8, 9);
    await call('laptop_lsmc_servicesActive', 4);
    expect(lastData(4, 'laptop_lsmc_setServiceActive')).toEqual([]);
    await call('laptop_lsmc_servicesActive', 7); // LSPD-Feldmedic
    expect(lastData(7, 'laptop_lsmc_setServiceActive')).toEqual([
      { id: 0, name: 'Opfer', text: '05-01-2026 07:08:09 - Hilfe', phone: '123', x: 1, y: 2, z: 3, acceptedBy: null, fractionTag: null },
    ]);
  });

  it('Annehmen und Abschließen; Abschließen ohne Recht verboten (SEC)', async () => {
    const c = MC.addCustomMedicCall({ name: 'Opfer', reason: 'Hilfe', phone: '123', x: 1, y: 2, z: 3 });
    // Audit 12.12.2026: ohne Dienst weder annehmen noch abschließen
    await call('laptop_lsmc_acceptRequest', 2, c.id);
    expect(c.acceptedByCharacterID).toBeNull();
    expect(texts(2)).toContain('Du musst im Dienst sein!');
    medic.duty = true;
    await call('laptop_lsmc_removeRequest', 2, c.id, 'x');
    expect(texts(2)).toContain('Du musst den Notruf zuerst annehmen!');
    await call('laptop_lsmc_acceptRequest', 2, c.id);
    expect(c.acceptedByCharacterID).toBe(200);
    const { rankName } = await import('../src/server/interaction/documents');
    expect(c.acceptedByFirstName).toBe(`${rankName(1, 5)} Medic Test`);
    expect(texts(1)).toContain(`${c.acceptedByFirstName} hat den dispatch von Opfer angenommen!`);
    expect(texts(7)).toHaveLength(1); // Feldmedic
    expect((lastData(2, 'laptop_lsmc_setServiceActive') as { acceptedBy: string }[])[0]!.acceptedBy).toBe(`${c.acceptedByFirstName} `);
    await call('laptop_lsmc_acceptRequest', 1, c.id);
    expect(texts(1)).toContain('Dieser Notruf wurde bereits angenommen!');
    // Zivilist darf nicht abschließen und keine Meldung mit eigenem Namen verbreiten
    await call('laptop_lsmc_removeRequest', 4, c.id, 'Fake');
    expect(MC.medicCallById(c.id)).toBeDefined();
    emitted.length = 0;
    await call('laptop_lsmc_removeRequest', 7, c.id, 'Fake'); // Spezialdienst-Feldmedic: Codename
    expect(MC.medicCallById(c.id)).toBeUndefined();
    expect(texts(1)).toContain('Der Notruf von Opfer wurde von Viper abgeschlossen!');
  });

  it('OPEN-L3: keine Selbstausstellung (Erste-Hilfe-Schein, Führerschein)', async () => {
    chief.firstAid = false;
    await call('laptop_lsmc_addEHK', 1, 'chief test');
    expect(chief.firstAid).toBe(false);
    expect(texts(1)).toContain('Du kannst dir den Erste-Hilfe-Schein nicht selbst ausstellen!');
    dmvBoss.car = false;
    await call('laptop_driving_givelicense', 5, 'boss test', 1);
    expect(dmvBoss.car).toBe(false);
    expect(texts(5)).toContain('Du kannst dir selbst keinen Führerschein ausstellen!');
    expect(executed).toHaveLength(0);
  });

  it('Erste-Hilfe-Schein ab Rang 8', async () => {
    medic.duty = true; // nur im Dienst (Audit 12.12.2026)
    await call('laptop_lsmc_addEHK', 2, 'civ test');
    expect(texts(2)).toContain('Du darf den Schein nicht ausgestellen!');
    expect(civ.firstAid).toBe(false);
    await call('laptop_lsmc_addEHK', 1, 'civ test');
    expect(civ.firstAid).toBe(true);
    expect(executed.at(-1)).toEqual({ sql: 'UPDATE `characters` SET `firstAid` = 1 WHERE `id` = ?', params: [400] });
    expect(texts(1)).toContain('Du hast Civ Test den Erste-Hilfe-Schein ausgestellt!');
    expect(texts(4)).toContain('Du hast den Erste-Hilfe-Schein bekommen!');
  });

  it('Einladen nur Leitung; Prüfung Fraktion/Level', async () => {
    await call('laptop_lsmc_addMember', 2, 'Civ Test');
    expect(to(4, 'hud_show')).toHaveLength(0);
    await call('laptop_lsmc_addMember', 1, 'Cop Test');
    expect(texts(1)).toContain('Die Person ist bereits in einer Fraktion!');
    civ.level = 2;
    await call('laptop_lsmc_addMember', 1, 'Civ Test');
    expect(texts(1)).toContain('Civ Test braucht für eine Einladung mindestens Visum 3 (aktuell Visum 2).');
    civ.level = 3; // 13.12.2026: Rekrut in jede Fraktion ab Visum 3 (vorher Level 4)
    await call('laptop_lsmc_addMember', 1, 'Civ Test');
    expect(JSON.parse(String(to(4, 'hud_show')[0]!.args[1]))).toMatchObject({ id: 1, function: 'yesNo_fractionInvite' });
  });

  it('Verwaltung: online + offline, Suspendierung, memberSettings', async () => {
    medic.suspend = new Date(2099, 1, 3, 4, 5);
    respond = (sql) => (sql.includes('`suspend` FROM') ? [{ id: 900, account_id: 90, firstname: 'Off', lastname: 'Line', fracRank: 7, phoneNumber: 9, suspend: '2000-01-01 00:00:00' }] : []);
    await call('laptop_lsmc_manageActive', 3);
    expect(to(3, 'laptop_lsmc_setManageActive')).toHaveLength(0);
    await call('laptop_lsmc_manageActive', 2);
    const d = lastData(2, 'laptop_lsmc_setManageActive') as { rank: number; currentCharacterId: number; members: Record<string, unknown>[] };
    expect(queried.at(-1)!.params).toEqual([1]);
    expect(Object.keys(d)).toEqual(['rank', 'currentCharacterId', 'swatchief', 'hrtchief', 'sfchief', 'secrservchief', 'members', 'staffTools', 'canInvite', 'canKick', 'canRank', 'canFmedic', 'canRankRights']); // LAPSTAFF 14.12.2026: staffTools (Knöpfe Dienstzeiten/Protokoll); FRAKRECHTE 16.12.2026: Verwaltungs-Flags
    expect(d.currentCharacterId).toBe(200);
    expect(d.members.map((m) => m.name)).toEqual(['Chief Test', 'Off Line', 'Medic Test']);
    expect(d.members[2]).toMatchObject({ suspend: '2099-02-03 04:05', online: true, accountID: 20 });
    expect(d.members[1]).toMatchObject({ suspend: null, online: false, accountID: 90, number: 9 });
  });

  it('Kick: nur SAMD-Ziele (SEC), Sperre und volle Rücksetzung in der DB', async () => {
    await call('laptop_lsmc_kick', 1, 30); // LSPD-Chief über den SAMD-Laptop
    expect(cop.fractionId).toBe(2);
    expect(texts(1)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_lsmc_kick', 2, 10); // Rang 5 kickt Leitung
    expect(chief.fractionId).toBe(1);
    medic.fmedic = true;
    await call('laptop_lsmc_kick', 1, 20);
    expect(medic).toMatchObject({ fractionId: 0, fracRank: 0, fmedic: false, duty: false });
    const u = executed.find((e) => e.sql.includes('`fractionID` = NULL'))!;
    expect(u.sql).toContain('`gtf` = 0, `fmedic` = 0, `specialduty` = 0');
    expect(u.params).toEqual([expect.stringMatching(/^\d{4}-\d{2}-\d{2} /), 200]);
    expect(executed.some((e) => e.sql.includes('log_fractionactivity'))).toBe(true);
    expect(texts(2)).toContain('Du wurdest von Chief Test gekündigt!');
    expect(to(1, 'laptop_lsmc_setManageActive')).toHaveLength(1); // Gesamtprüfung 13.12.2026: Liste auch nach Online-Kick
  });

  it('Kick offline: fremde Fraktion verboten (SEC), sonst Update mit Fraktionsbedingung', async () => {
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 2, fracRank: 3, frakInvite: null }];
    await call('laptop_lsmc_kick', 1, 90);
    expect(executed.filter((e) => e.sql.startsWith('UPDATE'))).toHaveLength(0);
    respond = (sql) => (sql.includes('LIMIT 1') ? [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 3, frakInvite: null }] : []);
    await call('laptop_lsmc_kick', 1, 90);
    const u = executed.find((e) => e.sql.startsWith('UPDATE'))!;
    expect(u.params).toEqual([900, 1]);
    expect(texts(1)).toContain('Du hast Off Line gekündigt!');
    expect(to(1, 'laptop_lsmc_setManageActive')).toHaveLength(1);
  });

  it('Up-/Downrank: Ziel muss SAMD sein (SEC); offline nicht unter Rang 1 (BUG)', async () => {
    await call('laptop_lsmc_uprank', 1, 70);
    expect(swat.fracRank).toBe(8);
    await call('laptop_lsmc_uprank', 1, 20);
    expect(medic.fracRank).toBe(6);
    // 12.12.2026: gemeinsame Rangänderung (staff.ts) prüft beim UPDATE zusätzlich die Fraktion
    expect(executed.at(-1)!.params).toEqual([6, 200, 1]);
    expect(texts(1).at(-1)).toBe('Du hast Medic Test zu Rang 6 · Medical Supervisor befördert.'); // RANKNAMES 15.12.2026
    await call('laptop_lsmc_downrank', 1, 20);
    expect(medic.fracRank).toBe(5);
    // 13.12.2026: Rekrut → Rang 1 im Staat erst ab Visum 4 (offline: Level aus der DB)
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 0, level: 3 }];
    executed.length = 0;
    await call('laptop_lsmc_uprank', 1, 90);
    expect(executed).toHaveLength(0);
    expect(texts(1).at(-1)).toBe('Off Line braucht für Rang 1 in Staatsfraktionen mindestens Visum 4 (aktuell Visum 3).');
    // 12.12.2026: Uprank von Rang 0 möglich (offline)
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 0, level: 4 }];
    await call('laptop_lsmc_uprank', 1, 90);
    expect(executed.at(-1)!.params).toEqual([1, 900, 1]);
    expect(texts(1).at(-1)).toBe('Du hast Off Line zu Rang 1 · Aide befördert.'); // RANKNAMES 15.12.2026
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 1 }];
    executed.length = 0;
    await call('laptop_lsmc_downrank', 1, 90);
    expect(executed).toHaveLength(0);
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 4 }];
    await call('laptop_lsmc_downrank', 1, 90);
    expect(executed.at(-1)!.params).toEqual([3, 900, 1]);
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 1, fracRank: 10 }];
    await call('laptop_lsmc_uprank', 1, 90);
    expect(texts(1).at(-1)).toBe('Du bist dazu nicht berechtigt!');
  });
});

/* ================= DMV ================= */
describe('DRIVING', () => {
  /** FRAKRECHTE 16.12.2026: gemeinsame Verwaltung (staff.ts) über delegierbare Rechte – Vorgaben unverändert */
  it('Verwaltungsrechte: Rang 9 ohne Recht nichts; Einzelrecht bzw. Rangrechte der Fraktion erlauben Kündigen/Rang/Einladen', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    try {
      dmvBoss.fracRank = 9;
      await call('laptop_driving_addMember', 5, 'Civ Test');
      expect(to(4, 'hud_show')).toHaveLength(0);
      await call('laptop_driving_uprank', 5, 60);
      expect(dmv.fracRank).toBe(2);
      await call('laptop_driving_kick', 5, 60);
      expect(dmv.fractionId).toBe(4);
      expect(texts(5)).toContain('Du bist dazu nicht berechtigt!');
      // Einzelrecht der Leitung (fraction_member_rights) für Rang 9
      await MR.loadMemberRights({ query: async () => [{ character_id: dmvBoss.characterId, fraction_id: 4, right_key: 'memberRank' }] } as unknown as Queryable);
      await call('laptop_driving_manageActive', 5);
      expect(lastData(5, 'laptop_driving_setManageActive')).toMatchObject({ canRank: true, canKick: false, canInvite: false, canFmedic: false, canRankRights: false });
      await call('laptop_driving_uprank', 5, 60);
      expect(dmv.fracRank).toBe(3);
      // Rangrechte der Fraktion: Einladen und Entlassen ab Rang 9
      await MR.setRankRight(4, 'memberInvite', 9, 0);
      await MR.setRankRight(4, 'memberKick', 9, 0);
      await call('laptop_driving_addMember', 5, 'Civ Test');
      expect(to(4, 'hud_show')).toHaveLength(1);
      await call('laptop_driving_kick', 5, 60);
      expect(dmv.fractionId).toBe(0);
    } finally {
      MR.resetMemberRightsCache();
      MR.resetRankRights();
    }
  });

  it('Übersicht und Anfragen', async () => {
    await call('laptop_driving_homeActive', 4);
    expect(to(4, 'laptop_driving_setHomeActive')).toHaveLength(0);
    await call('laptop_driving_homeActive', 6);
    expect((lastData(6, 'laptop_driving_setHomeActive') as { duty: number }).duty).toBe(2);
    SVC.serviceCalls('driving').set(0, { id: 0, name: 'Kunde', text: 'Prüfung', phone: '', x: 0, y: 0, z: 0, time: new Date(2026, 11, 1, 10, 0, 0), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    await call('laptop_driving_servicesActive', 4);
    expect(lastData(4, 'laptop_driving_setServiceActive')).toEqual([]);
    await call('laptop_driving_acceptRequest', 6, 0);
    const list = lastData(6, 'laptop_driving_setServiceActive') as { text: string; acceptedBy: string }[];
    expect(list[0]!.text).toBe('01-12-2026 10:00:00 - Prüfung');
    expect(list[0]!.acceptedBy).toContain('Lehrer Test');
    await call('laptop_lsmv_removeRequest', 4, 0, 'Fake'); // SEC: Zivilist
    expect(SVC.serviceCalls('driving').has(0)).toBe(true);
    await call('laptop_lsmv_removeRequest', 5, 0, 'Fake');
    expect(SVC.serviceCalls('driving').has(0)).toBe(false);
    expect(texts(6)).toContain('Die Anfrage von Kunde wurde von Boss Test abgeschlossen!');
  });

  it('Führerschein: Rang, Sperre, Kollegen erst nach Ausstellung (BUG)', async () => {
    await call('laptop_driving_givelicense', 6, 'civ test', 2); // LKW ab Rang 3
    expect(texts(6)).toContain('Du kannst den Führerschein nicht ausstellen!');
    expect(texts(5)).toHaveLength(0);
    expect(civ.truck).toBe(false);
    civ.licenseSperreCar = new Date(2099, 0, 2, 3, 4);
    await call('laptop_driving_givelicense', 6, 'civ test', 1);
    expect(texts(4)).toContain('Du hast eine PKW-Sperre bis 02.01.2099 03:04!');
    expect(texts(6)).toContain('Civ Test hat eine aktive PKW-Sperre!');
    civ.licenseSperreCar = null;
    // DMVLIZENZ 15.12.2026: erst Zahlungsfenster (Bar/Karte), Lizenz erst nach der Zahlung
    civ.moneyHand = 10_000;
    await call('laptop_driving_givelicense', 6, 'civ test', 1);
    expect(civ.car).toBe(false);
    expect(texts(6)).toContain('Zahlungsaufforderung über $5000 an Civ Test gesendet.');
    const shown = to(4, 'window_show').at(-1)!;
    expect(shown.args[0]).toBe('PaymentSelection');
    const pay = JSON.parse(String(shown.args[1])) as { transactionId: number; price: number };
    expect(pay.price).toBe(5000);
    // keine Doppelvergabe, solange die Zahlung offen ist
    await call('laptop_driving_givelicense', 6, 'civ test', 1);
    expect(texts(6)).toContain('Für Civ Test läuft bereits eine Ausstellung von den PKW Führerschein!');
    await call('paymentSelection_trigger', 4, 'cash', pay.transactionId);
    expect(civ.car).toBe(true);
    expect(civ.moneyHand).toBe(5000);
    expect(executed.some((e) => e.sql === 'UPDATE `characters` SET `car` = 1 WHERE `id` = ?' && e.params[0] === 400)).toBe(true);
    expect(texts(4)).toContain('Du hast den PKW Führerschein bekommen!');
    expect(texts(5)).toContain('Lehrer Test hat Civ Test den PKW Führerschein ausgestellt!');
    // bereits vorhanden → nichts
    await call('laptop_driving_givelicense', 6, 'civ test', 1);
    expect(texts(6)).toContain('Civ Test besitzt den PKW Führerschein bereits!');
    await call('laptop_driving_givelicense', 3, 'civ test', 2); // LSPD
    expect(civ.truck).toBe(false);
  });

  it('DMVLIZENZ: nur gegenüber (Abstand, Dimension), Abbruch gibt die Lizenz wieder frei, Preise als Einstellung', async () => {
    const D = await import('../src/server/laptop/driving');
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((l) => D.licensePrice(l))).toEqual([5000, 8000, 4000, 7500, 15_000, 25_000, 6000, 10_000]);
    civ.boat = false;
    buckets.set(4, 5);
    await call('laptop_driving_givelicense', 5, 'civ test', 4); // DMV-Leitung Rang 10
    expect(texts(5)).toContain('Civ Test muss dir gegenüberstehen!');
    buckets.delete(4);
    await call('laptop_driving_givelicense', 5, 'niemand da', 4);
    expect(texts(5)).toContain('Person konnte nicht gefunden werden!');
    await call('laptop_driving_givelicense', 5, 'civ test', 4);
    const pay = JSON.parse(String(to(4, 'window_show').at(-1)!.args[1])) as { transactionId: number };
    await call('paymentSelection_trigger', 4, 'cancel', pay.transactionId);
    expect(civ.boat).toBe(false);
    expect(texts(5)).toContain('Civ Test hat den Bootsschein nicht bezahlt.');
    emitted.length = 0;
    await call('laptop_driving_givelicense', 5, 'civ test', 4);
    expect(to(4, 'window_show').at(-1)!.args[0]).toBe('PaymentSelection');
    D.clearPendingLicenses();
  });

  it('Kick/Rang nur DMV-Leitung (SEC); Online-Kick setzt duty/dienstnummer auch in der DB (BUG)', async () => {
    dmv.fractionId = 2; // fremde Fraktion gleicher Leitung
    await call('laptop_driving_kick', 3, 60); // LSPD-Chief über den DMV-Laptop
    expect(dmv.fractionId).toBe(2);
    await call('laptop_driving_uprank', 3, 60);
    expect(dmv.fracRank).toBe(2);
    dmv.fractionId = 4;
    await call('laptop_driving_uprank', 5, 60);
    expect(dmv.fracRank).toBe(3);
    await call('laptop_driving_downrank', 5, 60);
    expect(dmv.fracRank).toBe(2);
    // 12.12.2026: gespeichert und nicht unter Rang 1
    expect(executed.filter((e) => e.sql.includes('SET `fracRank` = ?')).at(-1)!.params).toEqual([2, dmv.characterId, 4]);
    dmv.fracRank = 1;
    await call('laptop_driving_downrank', 5, 60);
    expect(dmv.fracRank).toBe(1);
    dmv.fracRank = 2;
    // 12.12.2026: Rauswurf gibt Leitstelle frei und trägt aus Streifen aus
    const ST = await import('../src/server/fraction/streifen');
    const st = ST.createStreife('DMV-1', 1, 4);
    ST.addStreifenMember(st.id, 'Lehrer Test');
    dmv.isLeitstelle = true;
    await call('laptop_driving_kick', 5, 60);
    expect(dmv).toMatchObject({ fractionId: 0, fracRank: 0, duty: false, dienstnummer: '', isLeitstelle: false });
    expect(ST.streifenById(st.id)!.members).toEqual([]);
    ST.deleteStreife(st.id);
    const u = executed.find((e) => e.sql.includes('`fractionID` = NULL'))!;
    expect(u.sql).toContain('`duty` = 0');
    // 13.12.2026: Dienstnummer/Codenamen gibt der zentrale Weg in derselben Transaktion frei (fraction/service-identity.ts)
    expect(queried.some((q) => q.sql.includes('FOR UPDATE') && q.params[0] === dmv.characterId)).toBe(true);
    expect(u.sql).not.toContain('`gtf`');
    respond = () => [{ id: 900, firstname: 'Off', lastname: 'Line', fractionID: 7, fracRank: 1, frakInvite: null }];
    executed.length = 0;
    await call('laptop_driving_kick', 5, 90);
    expect(executed.filter((e) => e.sql.startsWith('UPDATE'))).toHaveLength(0);
  });
});

/* ================= SPECIAL ================= */
describe('SPECIAL', () => {
  it('Übersicht nur mit App-Zugriff (SEC); Codename, Dienstgrad', async () => {
    await call('laptop_special_homeActive', 4);
    expect(to(4, 'laptop_special_setSPECIALOverview')).toHaveLength(0);
    cop.swatchief = true;
    await call('laptop_special_homeActive', 7);
    const d = lastData(7, 'laptop_special_setSPECIALOverview') as { officers: Record<string, unknown>[]; duty: number; specialduty: number; offduty: number };
    expect(d.duty).toBe(1);
    expect(d.specialduty).toBe(1);
    expect(d.offduty).toBe(7);
    expect(d.officers.find((o) => o.name === 'Swat Test')).toMatchObject({ codename: 'Viper', duty: true, dutyrank: '' });
    expect(d.officers.find((o) => o.name === 'Cop Test')).toMatchObject({ dutyrank: cop.fracRank >= 10 ? 'Directorate' : 'SWAT Chief', duty: false });
  });

  it('Bezeichnung vor dem Namen (19.12.2026): R10+ Directorate, Chief/Commander je Unit, Mitglieder leer', async () => {
    const { dutyRank } = await import('../src/server/fraction/unit-title');
    for (const [fid, unit] of [[2, 'SWAT'], [3, 'HRT'], [6, 'SS'], [7, 'SF']] as const) {
      expect(dutyRank(fid, 5, true, false)).toBe(`${unit} Chief`);
      expect(dutyRank(fid, 5, false, true)).toBe(`${unit} Commander`);
      expect(dutyRank(fid, 5, false, false)).toBe('');
      expect(dutyRank(fid, 10, true, false)).toBe('Directorate');
    }
  });

  it('Dienstausweis im Special Duty (19.12.2026): Directorate, Chief, Commander, sonst Titel des Mitglieds', async () => {
    const { dutyIdJson } = await import('../src/server/interaction/documents');
    const none = { swatchief: false, hrtchief: false, secrservchief: false, sfchief: false, unitCommander: false };
    const rank = (fractionId: number, over: object = {}) =>
      (JSON.parse(dutyIdJson({ specialduty: true, fractionId, fracRank: 5, swatcn: '', hrtcn: '', secrservcn: '', sfcn: '', ...none, ...over } as never)) as { rank: string }).rank;
    expect([2, 3, 6, 7].map((f) => rank(f))).toEqual(['SWAT Officer', 'HRT Agent', 'SS Beamter', 'SF Soldat']);
    expect([rank(2, { swatchief: true }), rank(3, { hrtchief: true }), rank(6, { secrservchief: true }), rank(7, { sfchief: true })]).toEqual(['SWAT Chief', 'HRT Chief', 'SS Chief', 'SF Chief']);
    expect([2, 3, 6, 7].map((f) => rank(f, { unitCommander: true }))).toEqual(['SWAT Commander', 'HRT Commander', 'SS Commander', 'SF Commander']);
    expect(rank(2, { fracRank: 12 })).toBe('Directorate');
  });

  it('Verwaltung: GTF online + offline mit Rangname (BUG)', async () => {
    respond = () => [{ id: 900, account_id: 90, firstname: 'Off', lastname: 'Line', fracRank: 10, phoneNumber: 1, swatcn: '', hrtcn: 'Ghost', sfcn: null, secrservcn: null, fractionID: 3, swatchief: 0, hrtchief: 1, secrservchief: 0, sfchief: 0 }];
    await call('laptop_special_manageActive', 4);
    expect(to(4, 'laptop_special_setManageActive')).toHaveLength(0);
    await call('laptop_special_manageActive', 7);
    const d = lastData(7, 'laptop_special_setManageActive') as { members: Record<string, unknown>[]; currentCharacterId: number };
    // SPECIAL-Verwaltung 15.12.2026: eigene Charakter-ID (Knopf „Dienstzeiten“ beim eigenen Namen, MemberStaffButtons)
    expect(d.currentCharacterId).toBe(700);
    expect(d.members[0]).toMatchObject({ name: 'Off Line', codename: 'Ghost', dutyrank: 'Directorate', rankname: 'Bureau Director', online: false });
    expect(d.members[1]).toMatchObject({ name: 'Swat Test', codename: 'Viper', online: true, accountID: 70 });
  });

  it('Special Units ohne Notrufe/Rundmeldungen (Betreiberentscheidung 12.12.2026); Notruf pusht nicht mehr an GTF', async () => {
    for (const n of ['servicesActive', 'acceptRequest', 'removeRequest', 'sendNotification']) expect(handlers.has(`laptop_special_${n}`)).toBe(false);
    const { players } = await import('../src/server/core/player');
    SVC.sendHelpRequest(players.get(4), civ, 1, true, 'Hilfe');
    expect(to(7, 'laptop_special_setServiceActive')).toHaveLength(0);
  });

  it('Special-Streifen gehen an die zentrale Logik', async () => {
    await call('laptop_special_streifenActive', 4); // ohne Dienst: leere Listen
    expect(emitted.some((e) => e.target === 4)).toBe(true);
    for (const n of ['create', 'update', 'delete', 'addMember', 'removeMember', 'orten', 'anforderung', 'setStatus']) expect(handlers.has(`laptop_special_streifen_${n}`)).toBe(true);
  });
});
