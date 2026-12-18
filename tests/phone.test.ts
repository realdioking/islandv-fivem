import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-10 Smartphone. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const rows: { contacts: Row[]; chats: Row[]; msgs: Row[]; wallpaper: Row[] } = { contacts: [], chats: [], msgs: [], wallpaper: [] };
let nextId = 500;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `character_contacts`')) return rows.contacts as T[];
    if (sql.includes('FROM `character_chats_msg`')) return [...rows.msgs] as T[];
    if (sql.includes('FROM `character_chats`')) return rows.chats as T[];
    if (sql.includes('FROM `fraction`')) return [{ name: 'LSPD' }] as unknown as T[];
    if (sql.includes('FROM `account_setting`')) return rows.wallpaper as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: nextId++ };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Spieler 1, Nummer 1111
let b: Ch; // Spieler 2, Nummer 2222
let L: Ch; // Spieler 3, Leitstelle LSPD
let D: typeof import('../src/server/phone/data');
let A: typeof import('../src/server/phone/apps');
let K: typeof import('../src/server/phone/calls');
let S: typeof import('../src/server/phone/service');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const names = (src: number) => emitted.filter((e) => e.target === src).map((e) => e.name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  D = await import('../src/server/phone/data');
  A = await import('../src/server/phone/apps');
  K = await import('../src/server/phone/calls');
  S = await import('../src/server/phone/service');
  D.registerPhoneData();
  A.registerPhoneApps();
  K.registerPhoneCalls();
  S.registerPhoneService();
  (await import('../src/server/phone/call-keys')).registerCallKeys();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, nr: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.phoneNumber = nr;
    c.inv.addItem(4, 1);
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 1111, 'Anna');
  b = mk(2, 2222, 'Ben');
  L = mk(3, 3333, 'Lea');
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  rows.contacts = [];
  rows.chats = [];
  rows.msgs = [];
  D.resetPhoneData();
  K.resetCalls();
  S.clearServiceCalls();
  for (const c of [a, b, L]) {
    c.flightMode = false;
    c.dead = false;
    c.duty = false;
    c.fractionId = 0;
    c.isLeitstelle = false;
  }
  coords.set(1, [0, 0, 0]);
});

describe('Apps und Einstellungen', () => {
  it('Flugmodus blendet Kommunikations-Apps aus', async () => {
    await call('smartphone_requestApps', 1);
    expect(JSON.parse(String(to(1, 'smartphone_setApps').at(-1)!.args[0])).map((x: { window: string }) => x.window)).toEqual([
      'contact', 'phoneCall', 'messages', 'service', // APPMERGE 15.12.2026: Gruppen/Anrufverlauf als Reiter
      'banking', 'lifeinvader', 'navigation', 'vehNavigation', 'whereis', 'lottery', 'weazelNews', 'calendar', 'races', 'competitions', 'snake', 'settings', 'profil',
    ]);
    await call('smartphone_changeFlightMode', 1, true);
    expect(to(1, 'smartphone_setSettings').at(-1)!.args).toEqual([true, 0]);
    await call('smartphone_requestApps', 1);
    expect(JSON.parse(String(to(1, 'smartphone_setApps').at(-1)!.args[0])).map((x: { window: string }) => x.window)).toEqual(['snake', 'settings', 'profil']);
  });
  it('Hintergrundbild: gespeichert je Account, beim ersten Abruf geladen, ungültige Nummer verworfen', async () => {
    rows.wallpaper = [{ value: '3' }];
    await call('smartphone_requestSettings', 2);
    expect(to(2, 'smartphone_setSettings').at(-1)!.args[1]).toBe(3);
    executed.length = 0;
    await call('smartphone_changeWallpaper', 2, 5);
    expect(to(2, 'smartphone_setWallpaper').at(-1)!.args).toEqual([5]);
    expect(sqls('account_setting')[0]!.params).toEqual([expect.any(Number), 'phone_wallpaper', '5']);
    await call('smartphone_changeWallpaper', 2, 15); // nur 0–14
    expect(to(2, 'smartphone_setWallpaper')).toHaveLength(1);
    rows.wallpaper = [];
  });
});

describe('Kontakte', () => {
  it('SEC-57: Bearbeiten parametrisiert und nur eigene Kontakte', async () => {
    rows.contacts = [{ id: 7, number: 2222, name: 'Ben', favorite: 0 }];
    await D.loadContacts(a);
    await call('smartphone_editContact', 1, 7, "x', `money`=1e9 -- ", 2222);
    const u = sqls('UPDATE `character_contacts`')[0]!;
    expect(u.sql).not.toContain('money');
    expect(u.params).toEqual([2222, "x', `money`=1e9 -- ", 0, 7, 100]);
    executed.length = 0;
    await call('smartphone_deleteContact', 2, 7); // fremder Kontakt
    expect(sqls('DELETE')).toHaveLength(0);
  });
  it('Liste nach Name sortiert, Name im Anrufer', async () => {
    rows.contacts = [{ id: 1, number: 5, name: 'Zora', favorite: 1 }, { id: 2, number: 2222, name: 'Ben', favorite: 0 }];
    await D.loadContacts(a);
    expect(A.contactList(a).map((x) => x.name)).toEqual(['Ben', 'Zora']);
    expect(D.contactName(a, 2222)).toBe('Ben');
    expect(D.contactName(a, 9)).toBe('9');
  });
});

describe('Audit 12.12.2026 – Kontakte/SMS', () => {
  it('neuer Kontakt: Liste mit echter ID geht an die App', async () => {
    rows.contacts = [{ id: 41, number: 2222, name: 'Ben', favorite: 0 }];
    await call('smartphone_addNewContact', 1, 'Ben', 2222);
    expect(JSON.parse(String(to(1, 'smartphone_setContacts').at(-1)!.args[0]))).toEqual([{ id: 41, name: 'Ben', number: 2222, favorite: false }]);
  });
  it('sendSMS mit Chat-ID 0 und Nummer legt den Chat an (wie sendNewSMS)', async () => {
    await call('smartphone_sendSMS', 1, 0, 2222, 'Hallo');
    expect(sqls('INSERT INTO `character_chats` ')).toHaveLength(1);
    expect(to(1, 'Smartphone_sendInformationData')).toHaveLength(1);
  });
  it('gleichzeitige erste SMS legen nur einen Chat an; bestehender gelöschter Chat wird wieder eingeblendet', async () => {
    await Promise.all([call('smartphone_sendNewSMS', 1, 2222, 'Eins'), call('smartphone_sendNewSMS', 1, 2222, 'Zwei'), call('smartphone_sendNewSMS', 2, 1111, 'Drei')]);
    expect(sqls('INSERT INTO `character_chats` ')).toHaveLength(1);
    const chatId = Number(to(1, 'Smartphone_sendInformationData')[0]!.args[0]);
    await call('smartphone_deleteChat', 2, chatId);
    expect(D.removedForOwn(D.phoneOf(b).chats.get(chatId)!)).toBe(true);
    executed.length = 0;
    await call('smartphone_sendNewSMS', 1, 2222, 'Wieder da');
    expect(D.removedForOwn(D.phoneOf(b).chats.get(chatId)!)).toBe(false);
    expect(sqls('`deletedFirst` = 0, `deletedSecond` = 0')).toHaveLength(1);
  });
});

describe('SMS', () => {
  it('neuer Chat, Empfänger bekommt ihn; Folgenachricht geht an das Gegenüber des Chats', async () => {
    await call('smartphone_sendNewSMS', 1, 2222, 'Hallo');
    const chatId = Number(to(1, 'Smartphone_sendInformationData')[0]!.args[0]);
    expect(sqls('INSERT INTO `character_chats` ')[0]!.params).toEqual([1111, 2222]);
    expect(to(2, 'sound_play').at(-1)!.args[0]).toBe('sms');
    expect(D.phoneOf(b).chats.get(chatId)!.messages).toMatchObject([{ text: 'Hallo', self: false, number: 1111 }]);
    // ISLAND3: erste SMS eines neuen Chats – Hinweis/Island beim Empfänger (Chat-ID null, Absendernummer)
    expect(to(2, 'smartphone_insertNewText').at(-1)!.args).toEqual(['1111', 'Hallo', null, 1111]);
    // SEC-57: Client nennt eine falsche Nummer – zugestellt wird trotzdem nur an Ben
    await call('smartphone_sendSMS', 1, chatId, 3333, 'Zweite');
    // ISLAND3 15.12.2026: 4. Wert = Absendernummer (Klick auf die Dynamic Island öffnet den Chat)
    expect(to(2, 'smartphone_insertNewText').at(-1)!.args).toEqual(['1111', 'Zweite', chatId, 1111]);
    expect(to(3, 'smartphone_insertNewText')).toHaveLength(0);
  });
  it('BUG-72: geladene Nachrichten aus eigener Sicht, Löschen markiert die eigene Seite', async () => {
    rows.chats = [{ chatID: 9, firstNumber: 1111, secondNumber: 2222, lastChatMsg: '2026-12-12 10:00:00', deletedFirst: 0, deletedSecond: 0 }];
    rows.msgs = [{ senderNumber: 1111, text: 'von Anna', time: '2026-12-12 10:00:00' }, { senderNumber: 2222, text: 'von Ben', time: '2026-12-12 09:59:00' }];
    await D.loadChats(b);
    await call('smartphone_requestChat', 2, 9);
    expect(JSON.parse(String(to(2, 'smartphone_setSMSData').at(-1)!.args[0]))).toMatchObject([
      { text: 'von Ben', self: true },
      { text: 'von Anna', self: false, time: '12.12.2026 10:00:00' },
    ]);
    await call('smartphone_deleteChat', 2, 9);
    expect(sqls('`deletedSecond` = 1')).toHaveLength(1);
    await call('smartphone_requestChats', 2);
    expect(JSON.parse(String(to(2, 'smartphone_setSMSMenuData').at(-1)!.args[0]))).toEqual([]);
  });
  it('Standort im neu geöffneten Chat (Chat-ID 0) legt den Chat an; danach mit Chat-ID (12.12.2026)', async () => {
    await call('smartphone_sendSMSNavigation', 1, 0, 2222);
    const chatId = Number(to(1, 'Smartphone_sendInformationData')[0]!.args[0]);
    expect(chatId).toBeGreaterThan(0);
    expect(D.phoneOf(b).chats.get(chatId)!.messages.at(-1)).toMatchObject({ self: false, number: 1111 });
    expect(String(D.phoneOf(b).chats.get(chatId)!.messages.at(-1)!.text)).toMatch(/^LOC\$\$-?\d+X-?\d+$/);
    await call('smartphone_sendSMSNavigation', 1, chatId, 0);
    expect(D.phoneOf(b).chats.get(chatId)!.messages).toHaveLength(2);
    // ISLAND3 15.12.2026: Standort weiter ohne Chat-ID (offene Chatansicht fügt ihn nicht ein), aber mit Absendernummer
    const loc = to(2, 'smartphone_insertNewText').at(-1)!.args;
    expect(loc[2]).toBeNull();
    expect(loc[3]).toBe(1111);
    expect(sqls('INSERT INTO `character_chats` ')).toHaveLength(1);
    // an die eigene Nummer: nichts
    await call('smartphone_sendSMSNavigation', 1, 0, 1111);
    expect(sqls('INSERT INTO `character_chats` ')).toHaveLength(1);
  });
  it('Standort nur mit offenem Chat', async () => {
    await call('smartphone_sendLocationChat', 1, 2222);
    expect(notes(1).at(-1)).toBe('Du hast keinen Chat offen mit der Person!');
  });
});

describe('Anruf per Taste J/N und Flugmodus (12.12.2026)', () => {
  it('J nimmt den klingelnden Anruf an – nur der Angerufene', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_keyAnswer', 1, true); // Anrufer selbst: nichts
    expect(K.inCall(a)).toBe(false);
    await call('smartphone_keyAnswer', 2, true);
    expect(K.inCall(b)).toBe(true);
    expect(to(1, 'smartphone_callAccepted')).toHaveLength(1);
  });
  it('N lehnt ab: Anruf beendet auf beiden Seiten; im laufenden Gespräch wirkt N nicht', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_keyAnswer', 2, false);
    expect(K.callOf(a)).toBeUndefined();
    expect(to(1, 'smartphone_destroycall')).toHaveLength(1);
    await call('smartphone_call', 1, 2222);
    await call('smartphone_keyAnswer', 2, true);
    await call('smartphone_keyAnswer', 2, false);
    expect(K.inCall(a)).toBe(true);
  });
  it('J ohne Netz (Flugmodus) nimmt nicht an', async () => {
    await call('smartphone_call', 1, 2222);
    b.flightMode = true;
    await call('smartphone_keyAnswer', 2, true);
    expect(K.inCall(b)).toBe(false);
  });
  it('Flugmodus an beendet laufenden und klingelnden Anruf', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_changeFlightMode', 2, true);
    expect(K.callOf(a)).toBeUndefined();
    b.flightMode = false;
    await call('smartphone_call', 1, 2222);
    await call('smartphone_keyAnswer', 2, true);
    await call('smartphone_changeFlightMode', 1, true);
    expect(K.callOf(b)).toBeUndefined();
    expect(to(2, 'smartphone_destroycall').length).toBeGreaterThan(0);
  });
  it('Handy aus dem Inventar entfernt beendet den Anruf (bestehend, BUG-142)', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_keyAnswer', 2, true);
    const IE = await import('../src/server/inventory/item-effects');
    b.inv.removeItem(4);
    IE.itemLeftPocket(b, 4);
    expect(K.callOf(a)).toBeUndefined();
    b.inv.addItem(4, 1);
  });
});

describe('Anrufe – Audit 12.12.2026', () => {
  it('Tote sind nicht erreichbar und nehmen nicht ab', async () => {
    b.dead = true;
    await call('smartphone_call', 1, 2222);
    expect(K.callOf(a)).toBeUndefined();
    expect(names(1)).toEqual(['sound_play', 'smartphone_noCall']);
    b.dead = false;
    await call('smartphone_call', 1, 2222);
    b.dead = true;
    await call('smartphone_callAccept', 2, 1111);
    await call('smartphone_keyAnswer', 2, true);
    expect(K.inCall(b)).toBe(false);
  });
  it('keine stillen Abbrüche: ohne Handy, im Flugmodus, schon im Anruf → smartphone_noCall', async () => {
    a.flightMode = true;
    await call('smartphone_call', 1, 2222);
    expect(names(1)).toEqual(['sound_play', 'smartphone_noCall']);
    a.flightMode = false;
    await call('smartphone_call', 1, 2222);
    emitted.length = 0;
    await call('smartphone_call', 1, 3333);
    expect(names(1)).toEqual(['sound_play', 'smartphone_noCall']);
    expect(K.callOf(L)).toBeUndefined();
  });
  it('Tod (hooks.characterDied) beendet laufende Anrufe', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_callAccept', 2, 1111);
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.characterDied.run(b.player, 'standard');
    expect(K.callOf(a)).toBeUndefined();
  });
});

describe('Anrufe', () => {
  it('SEC-58: nur der Angerufene kann annehmen; Auflegen beendet beide Seiten', async () => {
    await call('smartphone_call', 1, 2222);
    expect(to(2, 'smartphone_callData')[0]!.args).toEqual([1111]);
    expect(to(1, 'smartphone_startCallMenu')).toHaveLength(1);
    await call('smartphone_callAccept', 1, 2222); // Anrufer selbst
    expect(K.inCall(a)).toBe(false);
    await call('smartphone_callAccept', 2, 1111);
    expect(K.inCall(a) && K.inCall(b)).toBe(true);
    expect(to(1, 'smartphone_callAccepted')[0]!.args).toEqual([2]);
    await call('smartphone_hangup', 2, null);
    expect(K.callOf(a)).toBeUndefined();
    expect(to(1, 'smartphone_destroycall')).toHaveLength(1);
    await call('smartphone_requestHistory', 1);
    expect(JSON.parse(String(to(1, 'smartphone_sendCallHistoryData').at(-1)!.args[0]))).toMatchObject([{ number: 2222, incomming: false }]);
  });
  it('PHONE3: nicht angenommener Anruf steht beim Angerufenen als verpasst in der Anrufliste, angenommener nicht', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_hangup', 1, null); // Anrufer legt vor der Annahme auf
    await call('smartphone_call', 1, 2222);
    await call('smartphone_callAccept', 2, 1111);
    await call('smartphone_hangup', 2, null);
    await call('smartphone_requestHistory', 2);
    const list = JSON.parse(String(to(2, 'smartphone_sendCallHistoryData').at(-1)!.args[0])) as { incomming: boolean; missed: boolean }[];
    expect(list.map((h) => [h.incomming, h.missed])).toEqual(expect.arrayContaining([[true, true], [true, false]]));
    await call('smartphone_requestHistory', 1);
    const own = JSON.parse(String(to(1, 'smartphone_sendCallHistoryData').at(-1)!.args[0])) as { missed: boolean }[];
    expect(own.every((h) => h.missed === false)).toBe(true);
  });
  it('besetzt, Flugmodus, unbekannte Nummer', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_call', 3, 2222);
    expect(names(3)).toEqual(['sound_play', 'smartphone_destroycall', 'smartphone_noCall']);
    K.resetCalls();
    emitted.length = 0;
    b.flightMode = true;
    await call('smartphone_call', 3, 2222);
    expect(names(3)).toEqual(['sound_play', 'smartphone_noCall']);
    emitted.length = 0;
    await call('smartphone_call', 3, 987654);
    expect(names(3)).toEqual(['sound_play', 'smartphone_noCall']);
  });
  it('Leitstelle 911 nur für Fraktionen; Leitstelle zeigt beim Anruf ihre Nummer', async () => {
    L.fractionId = 2;
    L.duty = true;
    L.isLeitstelle = true;
    await call('smartphone_call', 1, 911);
    expect(to(3, 'smartphone_callData')).toHaveLength(0);
    a.fractionId = 1;
    await call('smartphone_call', 1, 911);
    expect(to(3, 'smartphone_callData')[0]!.args).toEqual([1111]);
    expect(to(1, 'smartphone_setCalledPhonePerson')[0]!.args).toEqual(['911']);
    K.resetCalls();
    await call('smartphone_call', 3, 2222);
    expect(to(2, 'smartphone_setCalledPhonePerson')[0]!.args).toEqual(['911']);
  });
  it('BUG-73: Verlassen beendet den Anruf beim Gegenüber', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_callAccept', 2);
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(a.player);
    expect(K.callOf(b)).toBeUndefined();
    expect(to(2, 'smartphone_destroycall')).toHaveLength(1);
  });
  it('BUG-142: Handy verlässt die Tasche → Anruf endet (nur ohne weiteres Handy)', async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_callAccept', 2);
    const { itemLeftPocket } = await import('../src/server/inventory/item-effects');
    const had = a.inv.getItemAmount(4);
    a.inv.addItem(4, 1);
    itemLeftPocket(a, 4);
    expect(K.inCall(a)).toBe(true);
    a.inv.takeItem(4, a.inv.getItemAmount(4));
    itemLeftPocket(a, 4);
    expect(K.callOf(b)).toBeUndefined();
    expect(to(2, 'smartphone_destroycall')).toHaveLength(1);
    if (had) a.inv.addItem(4, had);
  });
});

describe('CONF 15.12.2026 – Teilnehmer hinzufügen', () => {
  const start = async () => {
    await call('smartphone_call', 1, 2222);
    await call('smartphone_callAccept', 2);
    emitted.length = 0;
  };
  it('Dritter wird angeklingelt, nimmt an und ist im selben Gespräch', async () => {
    await start();
    await call('smartphone_callAdd', 2, 3333);
    expect(to(2, 'smartphone_callAddResult')[0]!.args).toEqual(['']);
    expect(to(3, 'smartphone_callData')[0]!.args).toEqual([2222]);
    expect(K.inCall(L)).toBe(false);
    expect(JSON.parse(String(to(1, 'smartphone_callMembers').at(-1)!.args[0]))).toEqual([
      { name: '2222', state: 'active' },
      { name: '3333', state: 'ringing' },
    ]);
    await call('smartphone_callAccept', 3);
    expect(K.inCall(L)).toBe(true);
    expect(to(3, 'smartphone_callAccepted')).toHaveLength(1);
    expect(JSON.parse(String(to(3, 'voice_group').at(-1)!.args[0])).sort()).toEqual([1, 2]);
    expect(JSON.parse(String(to(1, 'voice_group').at(-1)!.args[0])).sort()).toEqual([2, 3]);
  });
  it('In der Konferenz verlässt nur der Auflegende; mit zwei Übrigen endet es beim nächsten', async () => {
    await start();
    await call('smartphone_callAdd', 1, 3333);
    await call('smartphone_callAccept', 3);
    emitted.length = 0;
    await call('smartphone_hangup', 1, null);
    expect(K.callOf(a)).toBeUndefined();
    expect(K.inCall(b) && K.inCall(L)).toBe(true);
    expect(to(2, 'smartphone_destroycall')).toHaveLength(0);
    expect(JSON.parse(String(to(2, 'voice_group').at(-1)!.args[0]))).toEqual([3]);
    await call('smartphone_hangup', 3, null);
    expect(K.callOf(b)).toBeUndefined();
    expect(to(2, 'smartphone_destroycall')).toHaveLength(1);
  });
  it('Ablehnen des Eingeladenen lässt das Gespräch laufen', async () => {
    await start();
    await call('smartphone_callAdd', 1, 3333);
    await call('smartphone_hangup', 3, null);
    expect(K.callOf(L)).toBeUndefined();
    expect(K.inCall(a) && K.inCall(b)).toBe(true);
    expect(to(1, 'smartphone_destroycall')).toHaveLength(0);
  });
  it('Fehler: nicht im Gespräch, besetzt, Leitstelle, schon dabei', async () => {
    await call('smartphone_callAdd', 1, 3333);
    expect(to(1, 'smartphone_callAddResult')[0]!.args).toEqual(['Du bist in keinem laufenden Gespräch.']);
    await start();
    await call('smartphone_callAdd', 1, 2222);
    expect(to(1, 'smartphone_callAddResult')[0]!.args).toEqual(['Diese Person ist schon im Gespräch.']);
    await call('smartphone_callAdd', 1, 911);
    expect(to(1, 'smartphone_callAddResult')[1]!.args).toEqual(['Die Leitstelle kann nicht zugeschaltet werden.']);
    L.flightMode = true;
    await call('smartphone_callAdd', 1, 3333);
    expect(to(1, 'smartphone_callAddResult')[2]!.args).toEqual(['Die Person ist nicht erreichbar.']);
  });
  it('Anruf per Taste J nimmt auch die Einladung an', async () => {
    await start();
    await call('smartphone_callAdd', 1, 3333);
    const { answerByKey } = await import('../src/server/phone/call-keys');
    answerByKey(L, true);
    expect(K.inCall(L)).toBe(true);
  });
});

describe('Service', () => {
  it('Notruf nur mit Dienst, Name mit Dienstnummer, Rufnummer optional', async () => {
    await call('smartphone_sendHelpRequest', 1, 1, true, 'Überfall');
    expect(notes(1).at(-1)).toBe('Der Service ist aktuell nicht erreichbar!');
    b.fractionId = 2;
    b.duty = true;
    a.fractionId = 3;
    a.duty = true;
    a.dienstnummer = '42';
    await call('smartphone_sendHelpRequest', 1, 1, false, 'Überfall');
    expect([...S.serviceCalls('lspd').values()]).toMatchObject([{ id: 0, name: 'FIB DN 42', text: 'Überfall', phone: '' }]);
    expect(notes(2).at(-1)).toBe('Es kam ein neuer Notruf!');
    expect(sqls('`log_service`')[0]!.params[2]).toBe('Anna Test() im SAPD Notruf:Überfall');
  });
});

describe('Banking-Überweisung (Handy)', () => {
  const setup = () => {
    a.bankId = 'IV-A';
    b.bankId = 'ben  TEST';
    a.moneyBank = 20_000;
    b.moneyBank = 0;
  };
  it('bucht Betrag plus 1 % Gebühr ab, schreibt dem Empfänger nur den Betrag gut', async () => {
    setup();
    await call('smartphone_bankTransfer', 1, 'ben  TEST', 10_000);
    expect(a.moneyBank).toBe(20_000 - 10_000 - 100);
    expect(b.moneyBank).toBe(10_000);
    expect(to(1, 'smartphone_bankTransferResult').at(-1)!.args).toEqual([true]);
    expect(JSON.parse(String(to(1, 'smartphone_responseBankData').at(-1)!.args[0])).bankMoney).toBe(9_900);
  });
  it('Gebühr kaufmännisch gerundet', async () => {
    const B = await import('../src/server/phone/banking');
    expect(B.transferFee(1_050)).toBe(11);
    expect(B.transferFee(1_049)).toBe(10);
  });
  it('lehnt unter 1.000, über 1.000.000, Kommabeträge, eigenes Konto und fehlende Deckung ab', async () => {
    setup();
    for (const [nr, amount] of [['ben  TEST', 999], ['ben  TEST', 1_000_001], ['ben  TEST', 1500.5], ['ben  TEST', -5000], ['Anna Test', 5000], ['Niemand Da', 5000], ['Ben', 5000]] as const) {
      await call('smartphone_bankTransfer', 1, nr, amount);
      expect(to(1, 'smartphone_bankTransferResult').at(-1)!.args).toEqual([false]);
    }
    a.moneyBank = 1_009; // 1.000 + 10 Gebühr nötig
    await call('smartphone_bankTransfer', 1, 'ben  TEST', 1_000);
    expect(to(1, 'smartphone_bankTransferResult').at(-1)!.args).toEqual([false]);
    expect(a.moneyBank).toBe(1_009);
    expect(b.moneyBank).toBe(0);
    a.moneyBank = 1_010;
    await call('smartphone_bankTransfer', 1, 'ben  TEST', 1_000);
    expect(a.moneyBank).toBe(0);
    expect(b.moneyBank).toBe(1_000);
  });
  it('Empfänger per Vor- und Nachname (12.12.2026): gleichnamige Charaktere → abgelehnt', async () => {
    setup();
    L.firstname = 'Ben';
    await call('smartphone_bankTransfer', 1, 'Ben Test', 5_000);
    expect(to(1, 'smartphone_bankTransferResult').at(-1)!.args).toEqual([false]);
    expect(b.moneyBank + L.moneyBank).toBe(0);
    L.firstname = 'Lea';
    await call('smartphone_bankTransfer', 1, 'Ben Test', 5_000);
    expect(b.moneyBank).toBe(5_000);
  });
  it('Gesamtprüfung 13.12.2026: Empfänger im Ausloggfenster (online = false) → keine Überweisung', async () => {
    setup();
    b.online = false;
    try {
      await call('smartphone_bankTransfer', 1, 'Ben Test', 5_000);
    } finally {
      b.online = true;
    }
    expect(to(1, 'smartphone_bankTransferResult').at(-1)!.args).toEqual([false]);
    expect([a.moneyBank, b.moneyBank]).toEqual([20_000, 0]);
  });
  it('ohne Handy oder im Flugmodus keine Überweisung', async () => {
    setup();
    a.flightMode = true;
    await call('smartphone_bankTransfer', 1, 'ben  TEST', 5_000);
    expect(a.moneyBank).toBe(20_000);
  });
});
