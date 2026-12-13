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
    if (sql.includes('FROM `characters` WHERE `id` = ? LIMIT 1')) return dbRows.filter((r) => r.id === params[0]) as T[];
    if (sql.includes('FROM `characters` WHERE `gtf` = 1')) return dbRows.filter((r) => r.gtf === 1) as T[];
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
  const base = { duty: true, specialduty: false, swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' };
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
    expect(CN.canManageCodenames({ fractionId: 1, fracRank: 12, swatchief: false, hrtchief: false, secrservchief: false, sfchief: false })).toBe(false);
    // Chief einer fremden Unit zählt nicht
    expect(CN.canManageCodenames({ fractionId: 3, fracRank: 3, swatchief: true, hrtchief: false, secrservchief: false, sfchief: false })).toBe(false);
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
