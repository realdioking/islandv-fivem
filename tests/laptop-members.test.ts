import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – COMPANY (Business-Mitglieder), DARKNET (Gang-Mitglieder) und die Einladungen (YesNo). */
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
/** Gesamtprüfung 13.12.2026: betroffene Zeilen je Schreibzugriff (Standard 1) */
let affectedRows: (sql: string) => number = () => 1;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  // 13.12.2026: Kündigung gibt Dienstnummer/Codenamen in einer Transaktion frei (fraction/service-identity.ts)
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    // ORGACT 14.12.2026: Protokollzeilen (faction_service_log) prüft tests/orgact.test.ts – hier nur die Fachaktionen
    if (!sql.startsWith('INSERT INTO `faction_service_log`')) executed.push({ sql, params });
    return { affectedRows: affectedRows(sql), insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let INV: typeof import('../src/server/laptop/invites');
const all: Ch[] = [];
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
  return e ? (JSON.parse(String(e.args.at(-1))) as Record<string, unknown>) : undefined;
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
  all.push(c);
  return c;
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  INV = await import('../src/server/laptop/invites');
  (await import('../src/server/laptop/darknet')).registerLaptopDarknet();
  (await import('../src/server/laptop/company')).registerLaptopCompany(); // registriert die Einladungen kein zweites Mal
});

/* ================= DARKNET ================= */
describe('DARKNET', () => {
  let boss: Ch; // 1: Fraktion 12, Rang 11
  let lead: Ch; // 2: Fraktion 12, Rang 10
  let member: Ch; // 3: Fraktion 12, Rang 3
  let cop: Ch; // 4: LSPD Rang 12
  let free: Ch; // 5: ohne Fraktion
  beforeAll(async () => {
    boss = await mk(1, 'Boss');
    lead = await mk(2, 'Lead');
    member = await mk(3, 'Mem');
    cop = await mk(4, 'Cop');
    free = await mk(5, 'Free');
  });
  beforeEach(() => {
    emitted.length = 0;
    executed.length = 0;
    respond = () => [];
    INV.clearInvites();
    Object.assign(boss, { fractionId: 12, fracRank: 11, fmedic: false, aduty: false });
    Object.assign(lead, { fractionId: 12, fracRank: 10, fmedic: false, aduty: false });
    Object.assign(member, { fractionId: 12, fracRank: 3, fmedic: false, duty: false, frakSperre: null, aduty: false, level: 10 });
    Object.assign(cop, { fractionId: 2, fracRank: 12, fmedic: false, aduty: false, level: 10 });
    Object.assign(free, { fractionId: 0, fracRank: 0, level: 10, frakSperre: null, aduty: false });
  });

  it('Übersicht: Online-Mitglieder mit Funk, Gesamtzahl aus der DB', async () => {
    member.player.setShared('funkKanal', 42);
    boss.player.setShared('funkKanal', -1);
    respond = (sql) => (sql.includes('COUNT(*)') ? [{ n: 9 }] : []);
    await call('laptop_darknet_homeActive', 3);
    const d = lastData(3, 'laptop_darknet_setOverview') as { total: number; online: number; members: Record<string, unknown>[] };
    expect(d.total).toBe(9);
    expect(d.online).toBe(3);
    expect(d.members).toContainEqual({ id: 300, name: 'Mem Test', rank: 3, rankname: null, phone: 5553, funkChannel: '42' }); // RANKNAMES: ohne eigene Bezeichnung null
    expect(d.members.find((m) => m.id === 100)!.funkChannel).toBe('Aus');
  });

  it('Fraktion 32: Nicht-Leitung sieht nur den eigenen Rang, Admindienst ausgeblendet', async () => {
    boss.fractionId = 32;
    member.fractionId = 32;
    lead.fractionId = 32;
    lead.aduty = true;
    await call('laptop_darknet_homeActive', 3);
    const d = lastData(3, 'laptop_darknet_setOverview') as { members: { id: number; rank: number }[] };
    expect(d.members.map((m) => [m.id, m.rank])).toEqual([
      [100, 0],
      [300, 3],
    ]);
  });

  /** FRAKRECHTE 16.12.2026: Gang-Verwaltung über delegierbare Rechte (laptop/management-rights.ts) */
  it('Rechte: Rang 3 mit Einzelrecht kündigt/F-Medic, Fraktion 32 „Ränge sehen ab Rang 3“, Leitung bleibt geschützt', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    try {
      await call('laptop_darknet_manageActive', 3);
      expect(lastData(3, 'laptop_darknet_setManageActive')).toMatchObject({ canInvite: false, canKick: false, canRank: false, canFmedic: false, canRankRights: false });
      await call('laptop_darknet_manageActive', 1);
      expect(lastData(1, 'laptop_darknet_setManageActive')).toMatchObject({ canInvite: true, canKick: true, canRank: true, canFmedic: true, canRankRights: true });
      await MR.loadMemberRights({ query: async () => [{ character_id: member.characterId, fraction_id: 12, right_key: 'fmedic' }, { character_id: member.characterId, fraction_id: 12, right_key: 'memberKick' }] } as unknown as Queryable);
      await call('laptop_darknet_fmedic', 3, 30); // sich selbst – Ziel in derselben Gang
      expect(member.fmedic).toBe(true);
      await call('laptop_darknet_kick', 3, 20); // Rangbeziehung: Leitung (Rang 10) bleibt
      expect(lead.fractionId).toBe(12);
      expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
      // Fraktion 32: Ränge sehen über Rangrechte der Fraktion
      boss.fractionId = 32;
      member.fractionId = 32;
      lead.fractionId = 32;
      await call('laptop_darknet_homeActive', 3);
      expect((lastData(3, 'laptop_darknet_setOverview') as { members: { id: number; rank: number }[] }).members.find((m) => m.id === 100)!.rank).toBe(0);
      await MR.setRankRight(32, 'memberRanksView', 3, 0);
      await call('laptop_darknet_homeActive', 3);
      expect((lastData(3, 'laptop_darknet_setOverview') as { members: { id: number; rank: number }[] }).members.find((m) => m.id === 100)!.rank).toBe(11);
    } finally {
      MR.resetMemberRightsCache();
      MR.resetRankRights();
    }
  });

  it('Verwaltung: online + offline, sortiert, fmedic gesetzt (BUG), alle memberListData-Felder', async () => {
    boss.fmedic = true;
    respond = (sql) =>
      sql.includes('`fractionID` = ?')
        ? [
            { id: 300, account_id: 30, firstname: 'Mem', lastname: 'Test', fracRank: 3, phoneNumber: 5553, fmedic: 0 },
            { id: 900, account_id: 90, firstname: 'Off', lastname: 'Line', fracRank: 5, phoneNumber: 777, fmedic: 1 },
          ]
        : [];
    await call('laptop_darknet_manageActive', 1);
    const d = lastData(1, 'laptop_darknet_setManageActive') as { rank: number; members: Record<string, unknown>[] };
    expect(d.rank).toBe(11);
    expect(d.members.map((m) => m.name)).toEqual(['Boss Test', 'Lead Test', 'Off Line', 'Mem Test']);
    expect(d.members[0]).toEqual({
      rank: 11, rankname: null, dutyrank: null, name: 'Boss Test', id: 100, number: 5551, codename: null, accountID: 10,
      gtf: false, fmedic: true, civilduty: false, duty: false, specialduty: false, online: true, suspend: null,
    });
    expect(d.members[2]).toMatchObject({ id: 900, accountID: 90, fmedic: true, online: false, number: 777 });
  });

  it('Einladen nur durch Leitung; Prüfungen Level, Fraktion, Sperre', async () => {
    await call('laptop_darknet_addMember', 3, 'Free Test');
    expect(to(5, 'hud_show')).toHaveLength(0);
    free.level = 2; // 13.12.2026: Rekrut in jede Fraktion ab Visum 3 (Darknet vorher Level 7)
    await call('laptop_darknet_addMember', 2, 'free test');
    expect(texts(2)).toContain('Free Test braucht für eine Einladung mindestens Visum 3 (aktuell Visum 2).');
    free.level = 3;
    await call('laptop_darknet_addMember', 2, 'free test');
    expect(to(5, 'hud_show')).toHaveLength(1);
    INV.clearInvites();
    emitted.length = 0;
    free.level = 10;
    free.frakSperre = new Date(Date.now() + 3.5 * 86_400_000);
    await call('laptop_darknet_addMember', 2, 'free test');
    expect(texts(2)).toContain('Der Spieler kann erst in 3 Tagen wieder eingeladen werden!');
    free.frakSperre = null;
    await call('laptop_darknet_addMember', 2, 'Cop Test');
    expect(texts(2)).toContain('Die Person ist bereits wo eingestellt!');
    await call('laptop_darknet_addMember', 4, 'Free Test'); // LSPD-Leitung, keine Gang
    expect(to(5, 'hud_show')).toHaveLength(0);
    await call('laptop_darknet_addMember', 2, 'free test');
    expect(texts(2)).toContain('Du hast free test eingeladen!');
    expect(JSON.parse(String(to(5, 'hud_show')[0]!.args[1]))).toEqual({ title: 'Bestätigung', text: 'Du wurdest in eine Fraktion eingeladen.', id: 12, function: 'yesNo_fractionInvite' });
  });

  it('Einladung annehmen nur mit echter Einladung (SEC: Fraktions-ID vom Client)', async () => {
    await call('yesNo_fractionInvite', 5, 2, 1); // ungebeten LSPD beitreten
    expect(free.fractionId).toBe(0);
    await call('laptop_darknet_addMember', 1, 'Free Test');
    await call('yesNo_fractionInvite', 5, 2, 1); // falsche ID
    expect(free.fractionId).toBe(0);
    await call('yesNo_fractionInvite', 5, 12, 1);
    expect(free.fractionId).toBe(12);
    expect(free.fracRank).toBe(0); // Rekrut (Betreiberwunsch 12.12.2026)
    expect(executed.find((e) => e.sql.includes('`frakInvite`'))!.params).toEqual([12, 0, expect.any(String), 500]);
    expect(executed.find((e) => e.sql.includes('log_fractionactivity'))!.params).toEqual([500, 1, 12]);
    expect(texts(5)).toContain('Du bist der Organisation beigetreten!');
    await call('yesNo_fractionInvite', 5, 12, 1); // nur einmal
    expect(executed.filter((e) => e.sql.includes('`frakInvite`'))).toHaveLength(1);
  });

  it('12.12.2026: Annehmen prüft Fraktionssperre und Level; Beitritt verwirft übrige Einladungen', async () => {
    INV.sendFractionInvite(free, 12);
    INV.sendFractionInvite(free, 13);
    free.frakSperre = new Date(Date.now() + 3.5 * 86_400_000); // z. B. nach Rauswurf mit noch offener Einladung
    await call('yesNo_fractionInvite', 5, 12, 1);
    expect(free.fractionId).toBe(0);
    expect(texts(5)).toContain('Du kannst erst in 3 Tagen wieder einer Fraktion beitreten!');
    free.frakSperre = null;
    INV.sendFractionInvite(free, 12);
    free.level = 2; // 13.12.2026: Mindest-Visum zentral (Rekrut ab 3), beim Annehmen erneut geprüft
    await call('yesNo_fractionInvite', 5, 12, 1);
    expect(free.fractionId).toBe(0);
    expect(texts(5)).toContain('Du kannst dieser Fraktion erst ab Visum 3 beitreten!');
    free.level = 10;
    INV.sendFractionInvite(free, 12);
    await call('yesNo_fractionInvite', 5, 12, 1);
    expect(free.fractionId).toBe(12);
    // Einladung von Fraktion 13 ist verworfen: nach dem Verlassen kein Beitritt mehr damit
    Object.assign(free, { fractionId: 0, fracRank: 0 });
    await call('yesNo_fractionInvite', 5, 13, 1);
    expect(free.fractionId).toBe(0);
  });

  it('Gesamtprüfung 13.12.2026: zwei Einladungen gleichzeitig annehmen → nur ein Beitritt', async () => {
    Object.assign(free, { fractionId: 0, fracRank: 0, frakSperre: null, level: 10 });
    INV.sendFractionInvite(free, 12);
    INV.sendFractionInvite(free, 13);
    executed.length = 0;
    await Promise.all([call('yesNo_fractionInvite', 5, 12, 1), call('yesNo_fractionInvite', 5, 13, 1)]);
    expect(free.fractionId).toBe(12);
    expect(executed.filter((e) => e.sql.includes('`frakInvite`'))).toHaveLength(1);
    Object.assign(free, { fractionId: 0, fracRank: 0 });
  });

  it('Gesamtprüfung 13.12.2026: in der DB schon Mitglied (affectedRows 0) → kein Beitritt im Speicher', async () => {
    Object.assign(free, { fractionId: 0, fracRank: 0, frakSperre: null, level: 10 });
    INV.sendFractionInvite(free, 12);
    affectedRows = (sql) => (sql.includes('`frakInvite`') ? 0 : 1);
    try {
      await call('yesNo_fractionInvite', 5, 12, 1);
    } finally {
      affectedRows = () => 1;
    }
    expect(free.fractionId).toBe(0);
    expect(executed.at(-1)!.sql).toContain('(`fractionID` IS NULL OR `fractionID` = 0)');
    expect(texts(5)).toContain('Du gehörst bereits einer Fraktion an!');
    expect(texts(5)).not.toContain('Du bist der Organisation beigetreten!');
  });

  it('Kick: nur Leitung, gleiche Fraktion, niedrigerer Rang; setzt Sperre, fmedic/duty auch in der DB', async () => {
    await call('laptop_darknet_kick', 3, 20); // Rang 3 kickt Leitung
    expect(lead.fractionId).toBe(12);
    expect(texts(3)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_darknet_kick', 2, 10); // Rang 10 kickt Rang 11
    expect(boss.fractionId).toBe(12);
    await call('laptop_darknet_kick', 1, 40); // fremde Fraktion
    expect(cop.fractionId).toBe(2);
    member.fmedic = true;
    member.frakInvite = new Date(Date.now() - 86_400_000); // seit 1 Tag dabei → 7 Tage Sperre
    await call('laptop_darknet_kick', 2, 30);
    expect(member.fractionId).toBe(0);
    expect(member.fmedic).toBe(false);
    expect(member.frakSperre!.getTime()).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `characters`'))!;
    expect(upd.sql).toContain('`fmedic` = 0');
    expect(upd.params[1]).toBe(300);
    expect(texts(3)).toContain('Du wurdest von Lead Test gekündigt!');
    expect(to(2, 'laptop_darknet_setManageActive')).toHaveLength(1); // Gesamtprüfung 13.12.2026: Liste auch nach Online-Kick
  });

  it('Kick offline: Fraktion und Rang aus der DB geprüft (SEC: Bestand ohne Prüfung)', async () => {
    respond = (sql, params) => (sql.includes('`account_id` = ?') && params[0] === 77 ? [{ id: 700, firstname: 'Ex', lastname: 'Cop', fractionID: 2, fracRank: 3 }] : []);
    await call('laptop_darknet_kick', 1, 77);
    expect(executed).toHaveLength(0);
    expect(texts(1)).toContain('Du bist dazu nicht berechtigt!');
    respond = (sql, params) => (sql.includes('`account_id` = ?') && params[0] === 77 ? [{ id: 700, firstname: 'Ex', lastname: 'Gang', fractionID: 12, fracRank: 3, frakInvite: new Date(Date.now() - 5 * 86_400_000) }] : []);
    await call('laptop_darknet_kick', 1, 77);
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `characters`'))!;
    expect(upd.params).toEqual([expect.any(String), 700, 12]);
    expect(executed.find((e) => e.sql.includes('log_fractionactivity'))!.params).toEqual([700, 0, 12]);
    expect(texts(1)).toContain('Du hast Ex Gang gekündigt!');
    expect(to(1, 'laptop_darknet_setManageActive')).toHaveLength(1);
    await call('laptop_darknet_kick', 1, 12345);
    expect(texts(1)).toContain('Spieler nicht gefunden!');
  });

  it('Uprank/Downrank: nur Gang-Leitung, nicht bis zum eigenen Rang, keine Staatsfraktion', async () => {
    await call('laptop_darknet_uprank', 1, 30);
    expect(member.fracRank).toBe(4);
    // 12.12.2026: Rang wird gespeichert (vorher nur im laufenden Server)
    expect(executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `fracRank` = ?'))!.params).toEqual([4, member.characterId, member.fractionId]);
    member.fracRank = 9;
    await call('laptop_darknet_uprank', 1, 30);
    expect(member.fracRank).toBe(10);
    await call('laptop_darknet_uprank', 1, 30); // 11 = eigener Rang
    expect(member.fracRank).toBe(10);
    await call('laptop_darknet_downrank', 2, 10); // Rang 10 stuft Rang 11 herab
    expect(boss.fracRank).toBe(11);
    lead.fracRank = 10;
    const other = boss;
    other.fracRank = 10;
    await call('laptop_darknet_downrank', 2, 10); // gleichrangig (Bestand erlaubt, UI nicht)
    expect(boss.fracRank).toBe(10);
    boss.fracRank = 11;
    await call('laptop_darknet_downrank', 1, 30);
    expect(member.fracRank).toBe(9);
    // LSPD-Leitung über die Darknet-Events
    const cop2 = await mk(6, 'Cop2');
    Object.assign(cop2, { fractionId: 2, fracRank: 3 });
    await call('laptop_darknet_uprank', 4, 60);
    await call('laptop_darknet_downrank', 4, 60);
    expect(cop2.fracRank).toBe(3);
    expect(texts(4)).toContain('Du bist dazu nicht berechtigt!');
    // offline: aus der DB, gespeichert mit Fraktionsbedingung
    executed.length = 0;
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 777, fracRank: 3, firstname: 'Off', lastname: 'Line', fractionID: member.fractionId, level: 10 }] : []);
    await call('laptop_darknet_uprank', 1, 99_999);
    expect(executed.find((e) => e.sql.includes('SET `fracRank` = ?'))!.params).toEqual([4, 777, member.fractionId]);
    // 13.12.2026: Rekrut → Rang 1 in Bad-Fraktionen erst ab Visum 5 (online und offline)
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 777, fracRank: 0, firstname: 'Off', lastname: 'Line', fractionID: member.fractionId, level: 4 }] : []);
    executed.length = 0;
    await call('laptop_darknet_uprank', 1, 99_999);
    expect(executed.filter((e) => e.sql.includes('SET `fracRank` = ?'))).toHaveLength(0);
    expect(texts(1).at(-1)).toBe('Off Line braucht für Rang 1 in Bad-Fraktionen mindestens Visum 5 (aktuell Visum 4).');
    respond = () => [];
    Object.assign(member, { fracRank: 0, level: 4 });
    await call('laptop_darknet_uprank', 1, 30);
    expect(member.fracRank).toBe(0);
    member.level = 5;
    await call('laptop_darknet_uprank', 1, 30);
    expect(member.fracRank).toBe(1);
    await call('laptop_darknet_downrank', 1, 30); // Herabstufen ohne Visum-Prüfung; nicht unter Rang 1
    expect(member.fracRank).toBe(1);
  });

  it('fmedic: Rang 11 eigene Gang; Leitung (Rang 10+) ist vom Cap ausgenommen (OPEN-L1)', async () => {
    await call('laptop_darknet_fmedic', 4, 30); // LSPD Rang 12 an Gangmitglied
    expect(member.fmedic).toBe(false);
    await call('laptop_darknet_fmedic', 2, 30); // Rang 10
    expect(member.fmedic).toBe(false);
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: 1 }] : sql.includes('COUNT(*)') ? [{ n: 1 }] : []);
    await call('laptop_darknet_fmedic', 1, 30); // Cap erreicht, aber Rang 11 vergibt trotzdem
    expect(member.fmedic).toBe(true);
    expect(texts(1)).not.toContain('Das FMEDIC-Cap ist bereits erreicht!');
    expect(executed.at(-1)!.params).toEqual([1, 300]);
    expect(texts(3)).toContain('Du bist nun Feldmedic!');
    respond = (sql) => (sql.includes('fraction_special_cap') ? [{ v: 0 }] : []);
    await call('laptop_darknet_fmedic', 1, 30); // Entfernen trotz Cap 0 erlaubt
    expect(member.fmedic).toBe(false);
  });

  it('fmedic offline nur für die eigene Fraktion', async () => {
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 800, fmedic: 0, firstname: 'Off', lastname: 'Cop', fractionID: 2 }] : []);
    await call('laptop_darknet_fmedic', 1, 88);
    expect(executed).toHaveLength(0);
    respond = (sql) => (sql.includes('`account_id` = ?') ? [{ id: 800, fmedic: 0, firstname: 'Off', lastname: 'Gang', fractionID: 12 }] : []);
    await call('laptop_darknet_fmedic', 1, 88);
    expect(executed.at(-1)!.params).toEqual([1, 800, 12]);
    expect(texts(1)).toContain('Du hast Off Gang zu Feldmedic hinzugefügt!');
  });
});

/* ================= COMPANY ================= */
describe('COMPANY', () => {
  let owner: Ch; // 11
  let manager: Ch; // 12
  let worker: Ch; // 13
  let outsider: Ch; // 14
  let other: Ch; // 15 – anderes Unternehmen
  let flags: Map<number, { owner: number; coOwner: number; bankPermission: number }>;
  beforeAll(async () => {
    owner = await mk(11, 'Owner');
    manager = await mk(12, 'Manager');
    worker = await mk(13, 'Worker');
    outsider = await mk(14, 'Outsider');
    other = await mk(15, 'Other');
  });
  beforeEach(() => {
    emitted.length = 0;
    executed.length = 0;
    INV.clearInvites();
    for (const c of [owner, manager, worker]) Object.assign(c, { inBusiness: true, businessId: 5, aduty: false, fractionId: 0 });
    Object.assign(outsider, { inBusiness: false, businessId: 0 });
    Object.assign(other, { inBusiness: true, businessId: 6 });
    flags = new Map([
      [1100, { owner: 1, coOwner: 0, bankPermission: 0 }],
      [1200, { owner: 0, coOwner: 1, bankPermission: 0 }],
      [1300, { owner: 0, coOwner: 0, bankPermission: 0 }],
      [1500, { owner: 1, coOwner: 0, bankPermission: 0 }],
    ]);
    respond = (sql, params) => {
      if (sql.includes('FROM `business` ')) return [5, 6].includes(Number(params[0])) ? [{ id: params[0] }] : [];
      if (sql.includes('COUNT(*)')) return [{ n: 4 }];
      if (sql.includes('FROM `business_member` WHERE `businessID` = ? AND')) {
        const f = flags.get(Number(params[1]));
        const biz = Number(params[1]) === 1500 ? 6 : 5;
        return f && biz === Number(params[0]) ? [f] : [];
      }
      if (sql.includes('FROM `business_member` WHERE `businessID` = ?')) {
        return [...flags].filter(([id]) => (id === 1500 ? 6 : 5) === Number(params[0])).map(([id, f]) => ({ memberCharacterID: id, ...f }));
      }
      if (sql.includes('`account_id` = ?') && params[0] === 99) return [{ id: 9900, firstname: 'Off', lastname: 'Worker', businessID: 5 }];
      return [];
    };
  });

  it('Übersicht und Verwaltung', async () => {
    await call('laptop_company_homeActive', 13);
    const o = lastData(13, 'laptop_company_setOverview') as { total: number; online: number; members: Record<string, unknown>[] };
    expect(o.total).toBe(4);
    expect(o.online).toBe(3);
    expect(o.members[0]).toEqual({ id: 1100, name: 'Owner Test', phone: 5561, funkChannel: 'Aus' });
    await call('laptop_company_manageActive', 13);
    const m = lastData(13, 'laptop_company_setManageActive') as { isOwner: boolean; isCoOwner: boolean; members: Record<string, unknown>[] };
    expect(m.isOwner).toBe(false);
    expect(m.members).toEqual([
      { name: 'Owner Test', rank: 'Besitzer', id: 0, number: 5561, accountID: 110, characterId: 1100 }, // ORGACT 14.12.2026: characterId
      { name: 'Manager Test', rank: 'Manager', id: 1, number: 5562, accountID: 120, characterId: 1200 },
      { name: 'Worker Test', rank: 'Mitarbeiter', id: 2, number: 5563, accountID: 130, characterId: 1300 },
    ]);
    await call('laptop_company_homeActive', 14);
    expect(lastData(14, 'laptop_company_setOverview')).toEqual({ total: 0, online: 0, members: [] });
  });

  it('Einladen nur Besitzer/Manager; Annahme nur mit Einladung (SEC: Unternehmens-ID vom Client)', async () => {
    await call('laptop_company_addMember', 13, 'Outsider Test');
    expect(to(14, 'hud_show')).toHaveLength(0);
    await call('yesNo_companyInvite', 14, 5, 1);
    expect(outsider.inBusiness).toBe(false);
    await call('laptop_company_addMember', 12, 'Other Test');
    expect(texts(12)).toContain('Die Person ist bereits in einem Unternehmen!');
    await call('laptop_company_addMember', 12, 'outsider test');
    expect(JSON.parse(String(to(14, 'hud_show')[0]!.args[1]))).toEqual({ title: 'Unternehmen', text: 'Du wurdest in ein Unternehmen eingeladen!', id: 5, function: 'yesNo_companyInvite' });
    await call('yesNo_companyInvite', 14, 6, 1); // fremdes Unternehmen
    expect(outsider.inBusiness).toBe(false);
    await call('yesNo_companyInvite', 14, 5, 1);
    expect(outsider.inBusiness).toBe(true);
    expect(outsider.businessId).toBe(5);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `business_member`'))!.params).toEqual([5, 1400]);
    expect(texts(14)).toContain('Du bist dem Unternehmen beigetreten!');
  });

  it('Audit 12.12.2026: Einladung in ein inzwischen aufgelöstes Unternehmen wird nicht angenommen', async () => {
    const I = await import('../src/server/laptop/invites');
    I.sendCompanyInvite(outsider, 99);
    await call('yesNo_companyInvite', 14, 99, 1);
    expect(outsider.inBusiness).toBe(false);
    expect(texts(14)).toContain('Das Unternehmen existiert nicht mehr!');
    expect(executed.filter((e) => e.sql.includes('business'))).toHaveLength(0);
  });

  it('Kündigen: Mitarbeiter nicht, Manager darf Mitarbeiter, nicht Besitzer/Manager, nur eigenes Unternehmen', async () => {
    await call('laptop_company_kick', 13, 120);
    expect(texts(13)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_company_kick', 12, 110);
    expect(texts(12)).toContain('Du kannst Besitzer oder Manager nicht kündigen!');
    await call('laptop_company_kick', 11, 150);
    expect(texts(11)).toContain('Die Person ist nicht in deinem Unternehmen!');
    expect(executed).toHaveLength(0);
    await call('laptop_company_kick', 12, 130);
    expect(worker.inBusiness).toBe(false);
    expect(executed.map((e) => e.params)).toEqual([[5, 1300], [1300]]);
    expect(texts(13)).toContain('Du wurdest von Manager Test gekündigt!');
  });

  it('Kündigen offline', async () => {
    flags.set(9900, { owner: 0, coOwner: 0, bankPermission: 1 });
    await call('laptop_company_kick', 11, 99);
    expect(texts(11)).toContain('Du hast Off Worker gekündigt!');
    expect(executed[0]!.sql).toContain('DELETE FROM `business_member`');
  });

  it('Rang: nur Besitzer; up Mitarbeiter→Finanz→Manager, Manager bleibt (BUG); down Manager→Finanz', async () => {
    await call('laptop_company_uprank', 12, 130);
    expect(texts(12)).toContain('Du bist dazu nicht berechtigt!');
    await call('laptop_company_uprank', 11, 130);
    expect(executed.at(-1)!.params).toEqual([0, 0, 1, 5, 1300]);
    flags.set(1300, { owner: 0, coOwner: 0, bankPermission: 1 });
    await call('laptop_company_uprank', 11, 130);
    expect(executed.at(-1)!.params).toEqual([0, 1, 0, 5, 1300]);
    executed.length = 0;
    await call('laptop_company_uprank', 11, 120);
    expect(executed).toHaveLength(0);
    await call('laptop_company_downrank', 11, 120);
    expect(executed.at(-1)!.params).toEqual([0, 0, 1, 5, 1200]);
    expect(texts(12)).toContain('Dein Rang wurde von Owner Test geändert!');
    executed.length = 0;
    await call('laptop_company_downrank', 11, 150);
    expect(executed).toHaveLength(0);
  });
});
