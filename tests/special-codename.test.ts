import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026: Codenamen der Sondereinheiten in der Laptop-App „Special Units“ (Rang ≥ Mindestrang oder Chief, nur eigene
 * Fraktion + Unit, Präfix fest) – gemeinsamer Weg mit /codename (fraction/codename.ts).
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
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  CancelEvent: () => undefined,
  source: 0,
});

/** Charaktere nur in der DB (Offline) – Spalten wie in `characters` */
let dbRows: Row[];
let updateDelay: Promise<void> | null;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const taken = /WHERE LOWER\(`(\w+)`\) = \? AND `id` <> \?/.exec(sql);
    if (taken) return dbRows.filter((r) => String(r[taken[1]!] ?? '').toLowerCase() === params[0] && r.id !== params[1]).slice(0, 1) as T[];
    if (sql.includes('FROM `characters` WHERE `id` = ? LIMIT 1') && !sql.includes('AS `chief`')) return dbRows.filter((r) => r.id === params[0]) as T[];
    if (sql.includes('FROM `characters` WHERE `gtf` = 1')) return dbRows.filter((r) => r.gtf === 1) as T[];
    // 13.12.2026: Sperr- und Zählabfragen des Special-Unit-Kerns (fraction/special-unit.ts)
    const CHIEF: Record<number, string> = { 2: 'swatchief', 3: 'hrtchief', 6: 'secrservchief', 7: 'sfchief' };
    const CN: Record<number, string> = { 2: 'swatcn', 3: 'hrtcn', 6: 'secrservcn', 7: 'sfcn' };
    if (sql.includes('AS `chief`')) {
      return dbRows
        .filter((r) => r.id === params[0])
        .map((r) => ({ ...r, chief: r[CHIEF[Number(r.fractionID)] ?? ''] ?? 0, codename: r[CN[Number(r.fractionID)] ?? ''] ?? '', unit_commander: r.unit_commander ?? 0 })) as unknown as T[];
    }
    const chiefs = /WHERE `fractionID` = \? AND `(\w+chief)` = 1 FOR UPDATE/.exec(sql);
    if (chiefs) return dbRows.filter((r) => r.fractionID === params[0] && Number(r[chiefs[1]!]) === 1) as T[];
    if (sql.includes('AND `unit_commander` = 1 FOR UPDATE')) return dbRows.filter((r) => r.fractionID === params[0] && Number(r.unit_commander ?? 0) === 1) as T[];
    if (sql.includes('AND `gtf` = 1 AND `fracRank` < ? FOR UPDATE')) return dbRows.filter((r) => r.fractionID === params[0] && r.gtf === 1 && Number(r.fracRank) < Number(params[1])) as T[];
    if (sql.includes('COALESCE(SUM(')) {
      const chief = /SUM\(`(\w+chief)` = 1\)/.exec(sql)![1]!;
      const own = dbRows.filter((r) => r.fractionID === params[1]);
      return [{ chiefs: own.filter((r) => Number(r[chief]) === 1).length, commanders: own.filter((r) => Number(r.unit_commander ?? 0) === 1).length, members: own.filter((r) => r.gtf === 1 && Number(r.fracRank) < Number(params[0])).length }] as unknown as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    const m = /^UPDATE `characters` SET `(\w+)` = \? WHERE `id` = \? AND `fractionID` = \? AND `gtf` = 1$/.exec(sql);
    if (m) {
      if (updateDelay) await updateDelay;
      const row = dbRows.find((r) => r.id === params[1] && r.fractionID === params[2] && r.gtf === 1);
      if (row) row[m[1]!] = params[0] as string;
      return { affectedRows: row ? 1 : 0, insertId: 0 };
    }
    // 13.12.2026: allgemeine UPDATEs des Special-Unit-Kerns: SET `a` = ?|Wert, … WHERE `id` = ?
    const gen = /^UPDATE `characters` SET (.+) WHERE `id` = \?$/.exec(sql);
    if (gen) {
      let i = 0;
      const sets = gen[1]!.split(', ').map((a) => {
        const [col, val] = a.split(' = ') as [string, string];
        return [col.replace(/`/g, ''), val === '?' ? params[i++] : val === "''" ? '' : Number(val)] as const;
      });
      const row = dbRows.find((r) => r.id === params[i]);
      if (row) for (const [col, v] of sets) row[col] = v as never;
      return { affectedRows: row ? 1 : 0, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let CN: typeof import('../src/server/fraction/codename');
let S: typeof import('../src/server/laptop/special');
let settings: typeof import('../src/server/core/server-settings');
let lead: Ch;
let chief: Ch;
let member: Ch;
let plain: Ch;
let fibUnit: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const updates = () => executed.filter((e) => e.sql.startsWith('UPDATE `characters` SET'));
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const lastList = (src: number) => {
  const e = emitted.filter((x) => x.target === src && x.name === 'laptop_special_setManageActive').at(-1);
  return e ? (JSON.parse(String(e.args.at(-1))) as { codenameUnit: { prefix: string; name: string; maxLength: number } | null; members: Record<string, unknown>[] }) : undefined;
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  settings = await import('../src/server/core/server-settings');
  CN = await import('../src/server/fraction/codename');
  S = await import('../src/server/laptop/special');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: first, lastname: 'Test' });
    chars.characters.set(p.accountId, c);
    return c;
  };
  lead = mk(1, 'Leitung'); // Account 10, Charakter 100
  chief = mk(2, 'Chief'); // 20 / 200
  member = mk(3, 'Swat'); // 30 / 300
  plain = mk(4, 'Streife'); // 40 / 400
  fibUnit = mk(5, 'Hrt'); // 50 / 500
  S.registerLaptopSpecial();
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  updateDelay = null;
  settings.resetSettingValues();
  const base = { duty: true, specialduty: false, unitCommander: false, swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' };
  Object.assign(lead, base, { fractionId: 2, fracRank: 10, gtf: false });
  Object.assign(chief, base, { fractionId: 2, fracRank: 4, gtf: true, swatchief: true });
  Object.assign(member, base, { fractionId: 2, fracRank: 3, gtf: true, swatcn: 'SWAT_VIPER' });
  Object.assign(plain, base, { fractionId: 2, fracRank: 9, gtf: true });
  Object.assign(fibUnit, base, { fractionId: 3, fracRank: 3, gtf: true, hrtcn: 'HRT_GHOST' });
  // DB-Stand: alle Online-Charaktere + Offline-Mitglieder
  dbRows = [lead, chief, member, plain, fibUnit].map((c) => ({
    id: c.characterId,
    account_id: c.accountId,
    firstname: c.firstname,
    lastname: c.lastname,
    fracRank: c.fracRank,
    phoneNumber: 0,
    fractionID: c.fractionId,
    gtf: c.gtf ? 1 : 0,
    swatcn: c.swatcn,
    hrtcn: c.hrtcn,
    sfcn: '',
    secrservcn: '',
    swatchief: c.swatchief ? 1 : 0,
    hrtchief: 0,
    secrservchief: 0,
    sfchief: 0,
  }));
  dbRows.push(
    { id: 9900, account_id: 990, firstname: 'Off', lastname: 'Line', fracRank: 2, phoneNumber: 0, fractionID: 2, gtf: 1, swatcn: 'SWAT_FALKE', hrtcn: '', sfcn: '', secrservcn: '', swatchief: 0, hrtchief: 0, secrservchief: 0, sfchief: 0 },
    { id: 9901, account_id: 991, firstname: 'Ohne', lastname: 'Unit', fracRank: 2, phoneNumber: 0, fractionID: 2, gtf: 0, swatcn: '', hrtcn: '', sfcn: '', secrservcn: '', swatchief: 0, hrtchief: 0, secrservchief: 0, sfchief: 0 },
    { id: 9902, account_id: 992, firstname: 'Fib', lastname: 'Off', fracRank: 2, phoneNumber: 0, fractionID: 3, gtf: 1, swatcn: '', hrtcn: '', sfcn: '', secrservcn: '', swatchief: 0, hrtchief: 0, secrservchief: 0, sfchief: 0 },
  );
});

describe('Präfix und Eingabe', () => {
  it('Präfix fest je Fraktion, nur Buchstaben, groß; Präfix mitgetippt wird entfernt; leer/none = entfernen', () => {
    const swat = CN.codenameUnitOf(2)!;
    expect([2, 3, 6, 7].map((f) => CN.codenameUnitOf(f)!.prefix)).toEqual(['SWAT_', 'HRT_', 'SECRSERV_', 'SF_']);
    expect(CN.codenameUnitOf(1)).toBeUndefined();
    expect(CN.parseCodename(swat, ' adler ')).toEqual({ value: 'SWAT_ADLER' });
    expect(CN.parseCodename(swat, 'Bär')).toEqual({ value: 'SWAT_BÄR' });
    expect(CN.parseCodename(swat, 'swat_adler')).toEqual({ value: 'SWAT_ADLER' });
    expect(CN.parseCodename(CN.codenameUnitOf(3)!, 'SWAT_ADLER')).toEqual({ error: CN.MSG_LETTERS });
    expect(CN.parseCodename(swat, '')).toEqual({ value: '' });
    expect(CN.parseCodename(swat, 'None')).toEqual({ value: '' });
    for (const bad of ['adl3r', 'a b', "x'--", 'SWAT_']) expect(CN.parseCodename(swat, bad)).toEqual({ error: CN.MSG_LETTERS });
    expect(CN.parseCodename(swat, 'a'.repeat(45))).toEqual({ value: 'SWAT_' + 'A'.repeat(45) });
    expect(CN.parseCodename(swat, 'a'.repeat(46))).toEqual({ error: CN.msgTooLong(45) });
    expect(CN.codenameMaxLength(CN.codenameUnitOf(6)!)).toBe(41);
  });

  it('Berechtigung: Rang ≥ Einstellung (Standard 10) oder Chief der eigenen Unit; Mindestrang einstellbar', async () => {
    expect([lead, chief, member, plain].map(CN.canManageCodenames)).toEqual([true, true, false, false]);
    expect(CN.canManageCodenames({ characterId: 1, fractionId: 1, fracRank: 12, swatchief: false, hrtchief: false, secrservchief: false, sfchief: false, unitCommander: false })).toBe(false);
    // Chief einer fremden Unit zählt nicht
    expect(CN.canManageCodenames({ characterId: 1, fractionId: 3, fracRank: 3, swatchief: true, hrtchief: false, secrservchief: false, sfchief: false, unitCommander: false })).toBe(false);
    await settings.setSetting(fakeDb, 'specialUnit.codenameMinRank', 9, 1);
    expect(CN.canManageCodenames(plain)).toBe(true);
    await settings.setSetting(fakeDb, 'specialUnit.codenameMinRank', 11, 1);
    expect(CN.canManageCodenames(lead)).toBe(false);
    expect(CN.canManageCodenames(chief)).toBe(true);
  });
});

describe('Laptop „Special Units“ › Verwaltung', () => {
  it('Liste: bearbeitbar nur Unit-Mitglieder der eigenen Fraktion; Präfix-Info nur für Berechtigte', async () => {
    await call('laptop_special_manageActive', 1);
    const d = lastList(1)!;
    expect(d.codenameUnit).toEqual({ prefix: 'SWAT_', name: 'SWAT-Codename', maxLength: 45 });
    const byName = (n: string) => d.members.find((m) => m.name === n)!;
    expect(byName('Swat Test')).toMatchObject({ codename: 'SWAT_VIPER', codenameEditable: true, codenamePart: 'VIPER' });
    expect(byName('Off Line')).toMatchObject({ codename: 'SWAT_FALKE', codenameEditable: true, online: false, codenamePart: 'FALKE' });
    expect(byName('Hrt Test')).toMatchObject({ codename: 'HRT_GHOST', codenameEditable: false, codenamePart: '' });
    expect(byName('Fib Off')).toMatchObject({ codenameEditable: false });
    expect(d.members.some((m) => m.name === 'Ohne Unit')).toBe(false);
    // Rang 9 ohne Chief: Liste wie bisher, aber nichts bearbeitbar
    plain.specialduty = true;
    await call('laptop_special_manageActive', 4);
    const p = lastList(4)!;
    expect(p.codenameUnit).toBeNull();
    expect(p.members.every((m) => m.codenameEditable === false)).toBe(true);
  });

  it('Leitung setzt Codename eines Online-Mitglieds: DB zuerst (mit Fraktion + Unit), dann Speicher, Meldungen, neue Liste', async () => {
    await call('laptop_special_setCodename', 1, 300, 'adler');
    expect(updates()).toEqual([{ sql: 'UPDATE `characters` SET `swatcn` = ? WHERE `id` = ? AND `fractionID` = ? AND `gtf` = 1', params: ['SWAT_ADLER', 300, 2] }]);
    expect(member.swatcn).toBe('SWAT_ADLER');
    expect(notes(1).at(-1)).toBe('Swat Test wurde der Codename SWAT_ADLER zugewiesen.');
    expect(notes(3).at(-1)).toBe('Dir wurde von Leitung Test der SWAT-Codename SWAT_ADLER zugewiesen.');
    expect(lastList(1)!.members.find((m) => m.name === 'Swat Test')).toMatchObject({ codename: 'SWAT_ADLER' });
  });

  it('Chief (Rang 4) darf; Entfernen speichert leeren Text und benachrichtigt', async () => {
    await call('laptop_special_setCodename', 2, 300, '');
    expect(updates()[0]!.params).toEqual(['', 300, 2]);
    expect(member.swatcn).toBe('');
    expect(notes(2).at(-1)).toBe('Der SWAT-Codename von Swat Test wurde entfernt.');
    expect(notes(3).at(-1)).toBe('Dein SWAT-Codename wurde von Chief Test entfernt.');
  });

  it('Offline-Mitglied über die DB', async () => {
    await call('laptop_special_setCodename', 1, 9900, 'Habicht');
    expect(updates()[0]!.params).toEqual(['SWAT_HABICHT', 9900, 2]);
    expect(dbRows.find((r) => r.id === 9900)!.swatcn).toBe('SWAT_HABICHT');
    expect(notes(1).at(-1)).toBe('Off Line wurde der Codename SWAT_HABICHT zugewiesen.');
  });

  it('abgelehnt: ohne Recht, nicht im Dienst, fremde Fraktion, nicht in der Unit, ungültig, vergeben (auch offline) – nichts gespeichert', async () => {
    await call('laptop_special_setCodename', 4, 300, 'adler'); // Rang 9, kein Chief
    expect(notes(4).at(-1)).toBe('Du bist dazu nicht berechtigt!');
    lead.duty = false; // App nur im Dienst
    await call('laptop_special_setCodename', 1, 300, 'adler');
    expect(notes(1).at(-1)).toBe('Du bist dazu nicht berechtigt!');
    lead.duty = true;
    await call('laptop_special_setCodename', 1, 500, 'adler'); // HRT online (FIB)
    expect(notes(1).at(-1)).toBe(CN.MSG_NOT_UNIT);
    await call('laptop_special_setCodename', 1, 9902, 'adler'); // FIB offline
    expect(notes(1).at(-1)).toBe(CN.MSG_NOT_UNIT);
    await call('laptop_special_setCodename', 1, 100, 'adler'); // eigene Fraktion, aber nicht in der Unit
    expect(notes(1).at(-1)).toBe(CN.MSG_NOT_UNIT);
    await call('laptop_special_setCodename', 1, 9901, 'adler'); // offline, nicht in der Unit
    expect(notes(1).at(-1)).toBe(CN.MSG_NOT_UNIT);
    await call('laptop_special_setCodename', 1, 300, 'adl3r');
    expect(notes(1).at(-1)).toBe(CN.MSG_LETTERS);
    await call('laptop_special_setCodename', 1, 300, 'falke'); // Offline-Inhaber in der DB
    expect(notes(1).at(-1)).toBe('Der Codename SWAT_FALKE ist bereits vergeben.');
    await call('laptop_special_setCodename', 1, 9900, 'Viper'); // Online-Inhaber
    expect(notes(1).at(-1)).toBe('Der Codename SWAT_VIPER ist bereits vergeben.');
    await call('laptop_special_setCodename', 1, 300, 'viper'); // unverändert
    expect(notes(1).at(-1)).toBe('Swat Test hat bereits den Codename SWAT_VIPER.');
    expect(updates()).toEqual([]);
    expect(member.swatcn).toBe('SWAT_VIPER');
  });

  it('Ziel hat die Unit inzwischen verlassen (DB-Stand): WHERE-Bedingung verhindert das Speichern, Speicher unverändert', async () => {
    dbRows.find((r) => r.id === 300)!.gtf = 0;
    await call('laptop_special_setCodename', 1, 300, 'adler');
    expect(notes(1).at(-1)).toBe(CN.MSG_NOT_UNIT);
    expect(member.swatcn).toBe('SWAT_VIPER');
  });

  it('gleichzeitige Vergabe desselben Namens: nur eine geht durch', async () => {
    let release!: () => void;
    updateDelay = new Promise<void>((r) => (release = r));
    const a = call('laptop_special_setCodename', 1, 300, 'adler');
    const b = call('laptop_special_setCodename', 2, 9900, 'adler');
    await new Promise((r) => setTimeout(r, 5));
    release();
    await Promise.all([a, b]);
    expect(updates()).toHaveLength(1);
    expect(member.swatcn).toBe('SWAT_ADLER');
    expect(notes(2).at(-1)).toBe('Der Codename SWAT_ADLER ist bereits vergeben.');
  });

  it('Selbst: Leitung in der Unit darf den eigenen Codename setzen (wie /codename im Bestand), ohne Selbstbenachrichtigung', async () => {
    Object.assign(chief, { fracRank: 10, swatchief: false });
    await call('laptop_special_setCodename', 2, 200, 'Eule');
    expect(chief.swatcn).toBe('SWAT_EULE');
    expect(notes(2)).toEqual(['Chief Test wurde der Codename SWAT_EULE zugewiesen.']);
  });
});

/* ---------------------------------------------------------------------------------------------------------------
 * 13.12.2026: Chief/Commander, Leitungsrang, Kontingente und Unit-Mitgliedschaft (fraction/special-unit.ts)
 * --------------------------------------------------------------------------------------------------------------- */
describe('Special Units › Chief und Commander', () => {
  let SU: typeof import('../src/server/fraction/special-unit');
  beforeAll(async () => {
    SU = await import('../src/server/fraction/special-unit');
  });
  const row = (id: number) => dbRows.find((r) => r.id === id)!;
  const logs = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_special_unit`')).map((e) => e.params);
  // SPECIAL-Verwaltung 15.12.2026: Chief/Commander ernennt jetzt erst ab specialUnit.roleAssignMinRank (Standard 12) – die
  // Leitung dieser Fälle hat deshalb Rang 12 (bleibt Leitungsrang ≥ 10); Rang 10/11 siehe special-verwaltung.test.ts
  beforeEach(() => {
    lead.fracRank = 12;
  });

  it('Commander dürfen Codenamen ändern (Nachtrag Betreiber), ohne Rolle nicht', async () => {
    await call('laptop_special_setCodename', 4, 300, 'Adler'); // Rang 9 ohne Rolle
    expect(notes(4).at(-1)).toBe('Du bist dazu nicht berechtigt!');
    plain.unitCommander = true;
    expect(CN.canManageCodenames(plain)).toBe(true);
    await call('laptop_special_setCodename', 4, 300, 'Adler');
    expect(member.swatcn).toBe('SWAT_ADLER');
    expect(logs().at(-1)).toEqual([2, 'codename', 300, 'Swat Test', 'SWAT_VIPER', 'SWAT_ADLER', 400, 'Streife Test', 'laptop']);
  });

  it('Leitung kreuzt Chief an: genau einer (Standard) – der alte wird in derselben Transaktion ersetzt, Meldungen, Liste', async () => {
    await call('laptop_special_setChief', 1, 300, true);
    expect(member.swatchief).toBe(true);
    expect(chief.swatchief).toBe(false);
    expect([row(300).swatchief, row(200).swatchief]).toEqual([1, 0]);
    expect(notes(1)).toContain('Swat Test ist jetzt Chief der Einheit SWAT.');
    expect(notes(1)).toContain('Chief Test ist nicht mehr Chief (ersetzt).');
    expect(notes(3).at(-1)).toBe('Du bist jetzt Chief der Einheit SWAT (von Leitung Test).');
    expect(notes(2).at(-1)).toBe('Du bist nicht mehr Chief der Einheit SWAT.');
    expect(logs().map((l) => [l[1], l[2], l[4], l[5]])).toEqual([
      ['chief', 200, 'Chief', ''],
      ['chief', 300, '', 'Chief'],
    ]);
    const d = lastList(1)! as unknown as { unitRoles: Record<string, unknown>; members: Record<string, unknown>[] };
    expect(d.unitRoles).toMatchObject({ unit: 'SWAT', canChief: true, canCommander: true, chiefs: { count: 1, max: 1 }, commanders: { count: 0, max: 3 }, members: { count: 4, max: 0 } });
    expect(d.members.find((m) => m.name === 'Swat Test')).toMatchObject({ chief: true, commander: false, ownUnit: true, chiefEditable: true, lead: false });
    expect(d.members.find((m) => m.name === 'Hrt Test')).toMatchObject({ ownUnit: false, chiefEditable: false });
    // Häkchen weg = kein Chief
    await call('laptop_special_setChief', 1, 300, false);
    expect(member.swatchief).toBe(false);
    expect(row(300).swatchief).toBe(0);
  });

  it('maxChiefs > 1: kein Ersetzen, Ablehnung bei vollem Kontingent', async () => {
    await settings.setSetting(fakeDb, 'specialUnit.maxChiefs', 2, 1);
    await call('laptop_special_setChief', 1, 300, true);
    expect([chief.swatchief, member.swatchief]).toEqual([true, true]);
    await call('laptop_special_setChief', 1, 9900, true);
    expect(notes(1).at(-1)).toBe(SU.msgChiefsFull(2, 2));
    expect(row(9900).swatchief).toBe(0);
  });

  it('Leitungsrang kann weder Chief noch Commander werden; Chief kann nicht Commander sein; Ernennung zum Chief nimmt Commander', async () => {
    plain.fracRank = 10;
    row(400).fracRank = 10;
    await call('laptop_special_setChief', 1, 400, true);
    expect(notes(1).at(-1)).toBe(SU.msgLeadNoRole(10));
    await call('laptop_special_setCommander', 1, 400, true);
    expect(notes(1).at(-1)).toBe(SU.msgLeadNoRole(10));
    await call('laptop_special_setCommander', 1, 200, true); // Chief
    expect(notes(1).at(-1)).toBe(SU.MSG_CHIEF_NOT_COMMANDER);
    await call('laptop_special_setCommander', 1, 300, true);
    expect(member.unitCommander).toBe(true);
    await call('laptop_special_setChief', 1, 300, true);
    expect(member).toMatchObject({ swatchief: true, unitCommander: false });
    expect(row(300)).toMatchObject({ swatchief: 1, unit_commander: 0 });
    // Ernennungsrang per Einstellung (SPECIAL-Verwaltung 15.12.2026: specialUnit.roleAssignMinRank statt chiefAssignMinRank)
    lead.fracRank = 11;
    expect(SU.canAssignChief(lead)).toBe(false);
    await settings.setSetting(fakeDb, 'specialUnit.roleAssignMinRank', 11, 1);
    expect(SU.canAssignChief(lead)).toBe(true);
  });

  it('Rechte: Chief kreuzt Commander an (nicht Chief), Commander kreuzt nichts an; nicht im eigenen Namen; nur eigene Unit', async () => {
    await call('laptop_special_setChief', 2, 300, true);
    expect(notes(2).at(-1)).toBe('Du bist dazu nicht berechtigt!');
    await call('laptop_special_setCommander', 2, 300, true);
    expect(member.unitCommander).toBe(true);
    expect(notes(3).at(-1)).toBe('Du bist jetzt Commander der Einheit SWAT (von Chief Test).');
    await call('laptop_special_setCommander', 3, 9900, true); // Commander
    expect(notes(3).at(-1)).toBe('Du bist dazu nicht berechtigt!');
    await call('laptop_special_setChief', 1, 100, true); // sich selbst (Live-Server)
    expect(notes(1).at(-1)).toBe('Du kannst dich nicht selbst ernennen.');
    await call('laptop_special_setCommander', 1, 500, true); // HRT
    expect(notes(1).at(-1)).toBe(SU.MSG_NOT_MEMBER);
    await call('laptop_special_setCommander', 1, 9901, true); // eigene Fraktion, nicht in der Unit
    expect(notes(1).at(-1)).toBe(SU.MSG_NOT_UNIT_MEMBER);
  });

  it('Commander-Obergrenze (specialUnit.maxCommanders) wird in der Transaktion geprüft', async () => {
    await settings.setSetting(fakeDb, 'specialUnit.maxCommanders', 1, 1);
    await call('laptop_special_setCommander', 1, 300, true);
    await call('laptop_special_setCommander', 1, 9900, true);
    expect(notes(1).at(-1)).toBe(SU.msgCommandersFull(1, 1));
    expect(row(9900).unit_commander).toBeUndefined();
    await call('laptop_special_setCommander', 1, 300, false);
    await call('laptop_special_setCommander', 1, 9900, true);
    expect(row(9900).unit_commander).toBe(1);
  });

  it('Mitglieder-Cap: Leitung zählt nicht und darf immer; sonst Ablehnung bei voll', async () => {
    const actor = { characterId: 100, name: 'Leitung Test' };
    await settings.setSetting(fakeDb, 'specialUnit.maxMembers', 4, 1); // zählend: 200, 300, 400, 9900
    const r1 = await SU.setUnitMembership(actor, 2, 9901, true, 'laptop', { by: lead });
    expect(r1).toEqual({ ok: false, error: SU.msgMembersFull(4, 4) });
    const r2 = await SU.setUnitMembership(actor, 2, 100, true, 'laptop', { by: lead }); // Rang 10
    expect(r2).toMatchObject({ ok: true, changed: true });
    expect(lead.gtf).toBe(true);
    await settings.setSetting(fakeDb, 'specialUnit.maxMembers', 5, 1);
    expect(await SU.setUnitMembership(actor, 2, 9901, true, 'laptop', { by: lead })).toMatchObject({ ok: true, changed: true });
    expect(row(9901).gtf).toBe(1);
  });

  it('Entfernen aus der Unit gibt Codename, Chief und Commander frei; Commander darf keinen Chief/keine Leitung entfernen', async () => {
    const asCommander = { ...plain, unitCommander: true } as typeof plain;
    const actor = { characterId: 400, name: 'Streife Test' };
    expect(await SU.setUnitMembership(actor, 2, 200, false, 'laptop', { by: asCommander })).toEqual({ ok: false, error: SU.MSG_TARGET_ABOVE });
    Object.assign(member, { unitCommander: true });
    row(300).unit_commander = 1;
    const r = await SU.setUnitMembership(actor, 2, 300, false, 'laptop', { by: asCommander });
    expect(r).toMatchObject({ ok: true, changed: true });
    expect(member).toMatchObject({ gtf: false, swatcn: '', swatchief: false, unitCommander: false });
    expect(row(300)).toMatchObject({ gtf: 0, specialduty: 0, swatcn: '', swatchief: 0, unit_commander: 0 });
    expect(logs().at(-1)!.slice(1, 6)).toEqual(['member', 300, 'Swat Test', 'SWAT (Codename SWAT_VIPER, Commander)', '']);
    lead.gtf = true;
    row(100).gtf = 1;
    expect(await SU.setUnitMembership(actor, 2, 100, false, 'laptop', { by: asCommander })).toEqual({ ok: false, error: SU.MSG_TARGET_ABOVE });
  });
});

/*
 * SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Ernennungen ab Rang 12 (Chief und Commander),
 * Chief nur Commander; Dienstzeiten/Protokoll ab Rang 10, Chief oder Commander; Special-Duty-Protokoll (owner_type 2).
 */
describe('Special Units › Verwaltung (Rang 12, Protokoll)', () => {
  let SU: typeof import('../src/server/fraction/special-unit');
  let SL: typeof import('../src/server/fraction/service-log');
  beforeAll(async () => {
    SU = await import('../src/server/fraction/special-unit');
    SL = await import('../src/server/fraction/service-log');
  });
  const serviceLog = () =>
    executed.filter((e) => e.sql.startsWith('INSERT INTO `faction_service_log`')).map((e) => ({ fraction: e.params[0], actor: e.params[1], action: e.params[2], detail: e.params[3], target: e.params[4], owner: e.params[5] }));

  // Nachtrag 15.12.2026 (Betreiber: „R12+ Chief und Commander … Chief sowie R10 und R11 können Commander wählen“)
  it('Rang 10 und 11 ernennen Commander (nicht Chief), Rang 12 beides, Rang 9 nichts', async () => {
    lead.fracRank = 9;
    expect(SU.canAssignCommander(lead)).toBe(false);
    for (const rank of [10, 11]) {
      lead.fracRank = rank;
      expect(SU.canAssignChief(lead)).toBe(false);
      expect(SU.canAssignCommander(lead)).toBe(true);
      await call('laptop_special_setChief', 1, 300, true);
      expect(notes(1).at(-1)).toBe('Du bist dazu nicht berechtigt!');
      await call('laptop_special_setCommander', 1, 300, true);
      expect(member.unitCommander).toBe(true);
      await call('laptop_special_setCommander', 1, 300, false);
      expect(member.unitCommander).toBe(false);
    }
    expect(member.swatchief).toBe(false);
    // Einstellung specialUnit.commanderAssignMinRank
    await settings.setSetting(fakeDb, 'specialUnit.commanderAssignMinRank', 11, 1);
    lead.fracRank = 10;
    expect(SU.canAssignCommander(lead)).toBe(false);
    settings.resetSettingValues();
    // Chief ernennt nur Commander
    expect(SU.canAssignChief(chief)).toBe(false);
    expect(SU.canAssignCommander(chief)).toBe(true);
    lead.fracRank = 12;
    await call('laptop_special_setCommander', 1, 300, true);
    expect(member.unitCommander).toBe(true);
    await call('laptop_special_setCommander', 1, 300, false);
    await call('laptop_special_setChief', 1, 300, true);
    expect(member.swatchief).toBe(true);
    // Leitungsrang (≥ 10, specialUnit.chiefAssignMinRank) bleibt über Chief/Commander
    lead.fracRank = 12;
    expect(SU.isUnitLead(lead)).toBe(true);
  });

  it('Liste: Verwalten-Rechte je Mitglied und Knöpfe Dienstzeiten/Protokoll nur mit Recht', async () => {
    lead.fracRank = 11;
    await call('laptop_special_manageActive', 1);
    let d = lastList(1)! as unknown as { staffTools: Record<string, unknown>; currentCharacterId: number; members: Record<string, unknown>[] };
    expect(d.members.find((m) => m.name === 'Swat Test')).toMatchObject({ chiefEditable: false, commanderEditable: true }); // Nachtrag: Commander ab Rang 10
    expect(d.staffTools).toMatchObject({ dutyTime: true, serviceLog: true, logLabel: 'Special-Duty-Protokoll' }); // Rang 11 ≥ 10
    expect(d.currentCharacterId).toBe(100);
    lead.fracRank = 12;
    await call('laptop_special_manageActive', 1);
    d = lastList(1)! as unknown as typeof d;
    expect(d.members.find((m) => m.name === 'Swat Test')).toMatchObject({ chiefEditable: true, commanderEditable: true });
  });

  it('Dienstzeiten/Protokoll: ab Rang 10, Chief oder Commander der eigenen Unit', () => {
    lead.fracRank = 10;
    expect(SU.canViewSpecialRecords(lead)).toBe(true);
    lead.fracRank = 9;
    expect(SU.canViewSpecialRecords(lead)).toBe(false);
    expect(SU.canViewSpecialRecords(chief)).toBe(true); // Rang 4, Chief
    expect(SU.canViewSpecialRecords(plain)).toBe(false); // Rang 9 ohne Rolle
    plain.unitCommander = true;
    expect(SU.canViewSpecialRecords(plain)).toBe(true);
    expect(SU.canViewSpecialRecords(fibUnit)).toBe(false); // FIB-Mitglied ohne Rang/Rolle
  });

  it('Special-Duty-Protokoll: Ernennungen und Codenamen mit owner_type 2, Fraktion der Unit; normale Dienstaktionen nicht', async () => {
    lead.fracRank = 12;
    await call('laptop_special_setChief', 1, 300, true);
    await call('laptop_special_setCodename', 1, 300, 'Adler');
    await SL.flushServiceLog();
    const special = serviceLog().filter((l) => l.owner === SL.OWNER_SPECIAL);
    expect(special.map((l) => l.action)).toEqual(expect.arrayContaining(['special_chief_remove', 'special_chief_set', 'special_codename']));
    expect(special.every((l) => l.fraction === 2 && l.actor === 100)).toBe(true);
    expect(special.find((l) => l.action === 'special_codename')).toMatchObject({ target: 'Swat Test', detail: 'SWAT_VIPER → SWAT_ADLER' });
    // Dienstaktion außerhalb des Special Duty landet nicht im Special-Protokoll
    executed.length = 0;
    SL.logService(lead, 'duty_on');
    await SL.flushServiceLog();
    expect(serviceLog().map((l) => l.owner)).toEqual([SL.OWNER_FRACTION]);
    // nur Special-Kategorien wählbar
    expect(SL.SCOPE_CATEGORIES.special).toEqual(['dienst', 'streife', 'einsatz', 'special']);
    expect(SL.SCOPE_CATEGORIES.state).not.toContain('special');
  });

  it('Abfrage des Special-Protokolls: owner_type 2 plus Special Duty an/aus aus dem Fraktionsprotokoll', async () => {
    const seen: { sql: string; params: readonly SqlParam[] }[] = [];
    const q = { query: async (sql: string, params: readonly SqlParam[] = []) => (seen.push({ sql, params }), []), execute: async () => ({ affectedRows: 0, insertId: 0 }) } as unknown as import('../src/server/core/db').Queryable;
    await SL.serviceLogPage(2, 300, { ownerType: SL.OWNER_SPECIAL, now: Date.UTC(2026, 11, 15) }, q);
    expect(seen[0]!.sql).toContain('(`owner_type` = ? OR (`owner_type` = ? AND `action` IN (?, ?)))');
    expect(seen[0]!.params.slice(0, 6)).toEqual([2, 0, 'special_on', 'special_off', 2, 300]);
    seen.length = 0;
    await SL.serviceLogPage(2, 300, { now: Date.UTC(2026, 11, 15) }, q);
    expect(seen[0]!.sql).toContain('WHERE `owner_type` = ? AND `faction_id` = ?');
    expect(seen[0]!.params.slice(0, 3)).toEqual([0, 2, 300]);
  });
});
