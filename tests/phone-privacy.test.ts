import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PHONE2 16.12.2026: Nummern blockieren, „Wo ist?“-Standortfreigaben, Klingel-/SMS-Ton (phone/blocks|whereis|tones.ts). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();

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
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** Inhalt der Fake-Datenbank */
const tables = {
  blocks: [] as { characterID: number; number: number }[],
  shares: [] as { owner_id: number; viewer_id: number; accepted: number }[],
  tones: [] as { characterID: number; ringtone: string; sms_tone: string }[],
  /** offline Charaktere: id → Nummer */
  offline: new Map<number, number>(),
};
let numberOf: (id: number) => number = () => 0;
let idOf: (nr: number) => number = () => 0;
let nextId = 900;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const p = params as number[];
    if (sql.includes('FROM `character_phone_blocks` b JOIN')) {
      const ownerId = idOf(p[0]!);
      return tables.blocks.filter((b) => b.characterID === ownerId && b.number === p[1]).map(() => ({ x: 1 })) as unknown as T[];
    }
    if (sql.includes('FROM `character_phone_blocks`')) return tables.blocks.filter((b) => b.characterID === p[0]) as unknown as T[];
    if (sql.includes('FROM `character_location_shares`')) {
      return tables.shares
        .filter((s) => s.owner_id === p[0] || s.viewer_id === p[1])
        .map((s) => ({ ...s, ownerNumber: numberOf(s.owner_id), viewerNumber: numberOf(s.viewer_id) })) as unknown as T[];
    }
    if (sql.includes('FROM `character_phone_settings`')) return tables.tones.filter((t) => t.characterID === p[0]) as unknown as T[];
    if (sql.includes('SELECT `id` FROM `characters` WHERE `phoneNumber`')) {
      const id = idOf(p[0]!);
      return (id ? [{ id }] : []) as unknown as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    const p = params as number[];
    if (sql.startsWith('INSERT IGNORE INTO `character_phone_blocks`')) tables.blocks.push({ characterID: p[0]!, number: p[1]! });
    if (sql.startsWith('DELETE FROM `character_phone_blocks`')) tables.blocks = tables.blocks.filter((b) => !(b.characterID === p[0] && b.number === p[1]));
    if (sql.startsWith('INSERT IGNORE INTO `character_location_shares`')) tables.shares.push({ owner_id: p[0]!, viewer_id: p[1]!, accepted: 0 });
    if (sql.startsWith('UPDATE `character_location_shares`')) for (const s of tables.shares) if (s.owner_id === p[0] && s.viewer_id === p[1]) s.accepted = 1;
    if (sql.startsWith('DELETE FROM `character_location_shares`')) tables.shares = tables.shares.filter((s) => !(s.owner_id === p[0] && s.viewer_id === p[1]));
    return { affectedRows: 1, insertId: nextId++ };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Spieler 1, Nummer 1111, Charakter 100
let b: Ch; // Spieler 2, Nummer 2222, Charakter 200
let c3: Ch; // Spieler 3, Nummer 3333, Charakter 300
let D: typeof import('../src/server/phone/data');
let K: typeof import('../src/server/phone/calls');
let B: typeof import('../src/server/phone/blocks');
let W: typeof import('../src/server/phone/whereis');
let T: typeof import('../src/server/phone/tones');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const lastData = (src: number) => JSON.parse(String(to(src, 'whereis_setData').at(-1)!.args[0])) as ReturnType<typeof W.whereisData>;
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  D = await import('../src/server/phone/data');
  K = await import('../src/server/phone/calls');
  B = await import('../src/server/phone/blocks');
  W = await import('../src/server/phone/whereis');
  T = await import('../src/server/phone/tones');
  const A = await import('../src/server/phone/apps');
  D.registerPhoneData();
  A.registerPhoneApps();
  K.registerPhoneCalls();
  B.registerPhoneBlocks();
  W.registerWhereis();
  T.registerPhoneTones();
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
  c3 = mk(3, 3333, 'Cem');
  const online = () => [a, b, c3];
  numberOf = (id) => online().find((x) => x.characterId === id)?.phoneNumber ?? tables.offline.get(id) ?? 0;
  idOf = (nr) => online().find((x) => x.phoneNumber === nr)?.characterId ?? [...tables.offline].find(([, n]) => n === nr)?.[0] ?? 0;
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  tables.blocks = [];
  tables.shares = [];
  tables.tones = [];
  tables.offline.clear();
  D.resetPhoneData();
  K.resetCalls();
  B.resetBlocks();
  W.resetWhereis();
  T.resetTones();
  for (const c of [a, b, c3]) {
    c.flightMode = false;
    c.dead = false;
    await B.loadBlocks(c);
  }
  coords.set(1, [10.4, 20.6, 0]);
  coords.set(2, [-500, 300, 0]);
  coords.set(3, [1000, 1000, 0]);
  buckets.clear();
});

describe('Nummer blockieren', () => {
  it('blockieren/entblocken: parametrisiert gespeichert, Liste an die Oberfläche, eigene Nummer verboten', async () => {
    await call('smartphone_blockNumber', 2, 1111);
    expect(B.hasBlocked(b, 1111)).toBe(true);
    expect(sqls('INSERT IGNORE INTO `character_phone_blocks`')[0]!.params).toEqual([200, 1111]);
    expect(JSON.parse(String(to(2, 'smartphone_setBlocked').at(-1)!.args[0]))).toEqual([{ number: 1111, name: '1111' }]);
    await call('smartphone_blockNumber', 2, 2222);
    expect(notes(2).at(-1)).toContain('eigene Nummer');
    await call('smartphone_unblockNumber', 2, 1111);
    expect(B.hasBlocked(b, 1111)).toBe(false);
    expect(sqls('DELETE FROM `character_phone_blocks`')[0]!.params).toEqual([200, 1111]);
    // ungültige Eingaben verwirft die Event-Prüfung
    await call('smartphone_blockNumber', 2, 'x; DROP TABLE');
    await call('smartphone_blockNumber', 2, -5);
    expect(sqls('INSERT IGNORE INTO `character_phone_blocks`')).toHaveLength(1);
  });

  it('Anruf einer blockierten Nummer klingelt nicht – Anrufer hört „besetzt“ wie bei nicht erreichbar', async () => {
    await B.blockNumber(b, 1111);
    await call('smartphone_call', 1, 2222);
    expect(K.callOf(b)).toBeUndefined();
    expect(to(2, 'smartphone_callData')).toHaveLength(0);
    expect(to(1, 'smartphone_noCall')).toHaveLength(1);
    // andere Richtung bleibt möglich
    await call('smartphone_call', 2, 1111);
    expect(K.callOf(a)).toBeDefined();
  });

  it('SMS einer blockierten Nummer wird weder gespeichert noch zugestellt', async () => {
    await B.blockNumber(b, 1111);
    executed.length = 0;
    await call('smartphone_sendNewSMS', 1, 2222, 'Hallo');
    expect(sqls('character_chats_msg')).toHaveLength(0);
    expect(sqls('INSERT INTO `character_chats`')).toHaveLength(0);
    expect(to(2, 'smartphone_insertNewText')).toHaveLength(0);
    expect(notes(1).at(-1)).toBe('Die SMS konnte nicht zugestellt werden.');
    // nicht blockiert: geht durch
    await call('smartphone_sendNewSMS', 3, 2222, 'Hi');
    expect(to(2, 'smartphone_insertNewText')).toHaveLength(1);
  });

  it('Blockierender offline: Prüfung über die Datenbank', async () => {
    tables.offline.set(700, 7777);
    tables.blocks.push({ characterID: 700, number: 1111 });
    expect(await B.blockedByNumber(7777, 1111)).toBe(true);
    expect(await B.blockedByNumber(7777, 3333)).toBe(false);
  });

  it('Höchstzahl blockierter Nummern (Einstellung phone.maxBlockedNumbers)', async () => {
    const S = await import('../src/server/core/server-settings');
    const setSettingValue = (k: string, v: number) => S.setSetting(fakeDb, k, v, 1);
    await setSettingValue('phone.maxBlockedNumbers', 2);
    try {
      expect(await B.blockNumber(a, 5001)).toBeNull();
      expect(await B.blockNumber(a, 5002)).toBeNull();
      expect(await B.blockNumber(a, 5003)).toContain('Höchstens 2');
    } finally {
      await setSettingValue('phone.maxBlockedNumbers', 50);
    }
  });
});

describe('Wo ist?', () => {
  it('Freigabe erst nach Annahme sichtbar; Positionen gerundet; Entziehen beendet die Sicht', async () => {
    await call('whereis_share', 1, 2222);
    expect(sqls('INSERT IGNORE INTO `character_location_shares`')[0]!.params).toEqual([100, 200]);
    let d = lastData(2);
    expect(d.people).toMatchObject([{ id: 100, number: 1111, accepted: false, signal: false, x: null }]);
    expect(notes(2).at(-1)).toContain('möchte den Standort mit dir teilen');
    expect(W.canSee(b, a)).toBe(false);

    await call('whereis_accept', 2, 100);
    expect(W.canSee(b, a)).toBe(true);
    d = lastData(2);
    expect(d.people).toMatchObject([{ id: 100, accepted: true, online: true, signal: true, x: 10, y: 21 }]);
    expect(lastData(1).sharing).toEqual([{ id: 200, number: 2222, name: '2222', accepted: true }]);
    // Anna sieht Ben NICHT (nur einseitig freigegeben)
    await call('whereis_request', 1);
    expect(lastData(1).people).toEqual([]);

    await call('whereis_revoke', 1, 200);
    expect(W.canSee(b, a)).toBe(false);
    expect(lastData(2).people).toEqual([]);
    expect(tables.shares).toEqual([]);
  });

  it('Ablehnen durch den Betrachter löscht die Freigabe', async () => {
    await W.shareWith(a, 2222);
    await call('whereis_decline', 2, 100);
    expect(tables.shares).toEqual([]);
    expect(lastData(1).sharing).toEqual([]);
  });

  it('kein Signal: Flugmodus oder andere Dimension → keine Position', async () => {
    await W.shareWith(a, 2222);
    await W.acceptShare(b, 100);
    a.flightMode = true;
    expect(W.whereisData(b, Date.now() + 60_000).people[0]).toMatchObject({ online: true, signal: false, x: null });
    a.flightMode = false;
    buckets.set(1, 5);
    expect(W.whereisData(b, Date.now() + 120_000).people[0]).toMatchObject({ signal: false });
  });

  it('Drosselung: schnellere Anfragen bekommen die zuletzt ermittelten Positionen', async () => {
    await W.shareWith(a, 2222);
    await W.acceptShare(b, 100);
    const t0 = 1_000_000;
    expect(W.whereisData(b, t0).people[0]).toMatchObject({ x: 10 });
    coords.set(1, [99, 99, 0]);
    expect(W.whereisData(b, t0 + 1000).people[0]).toMatchObject({ x: 10 }); // innerhalb von 5 s
    expect(W.whereisData(b, t0 + 6000).people[0]).toMatchObject({ x: 99 });
  });

  it('Prüfungen: eigene/unbekannte Nummer, doppelt, blockiert, Höchstzahl', async () => {
    expect(await W.shareWith(a, 1111)).toBe('Ungültige Nummer.');
    expect(await W.shareWith(a, 9999)).toBe('Kein Anschluss unter dieser Nummer.');
    expect(await W.shareWith(a, 2222)).toBeNull();
    expect(await W.shareWith(a, 2222)).toContain('bereits');
    await B.blockNumber(c3, 1111); // Cem hat Anna blockiert
    expect(await W.shareWith(a, 3333)).toBe('Die Freigabe ist nicht möglich.');
    const S = await import('../src/server/core/server-settings');
    const setSettingValue = (k: string, v: number) => S.setSetting(fakeDb, k, v, 1);
    await setSettingValue('phone.whereisMaxShares', 1);
    try {
      tables.offline.set(800, 8888);
      expect(await W.shareWith(a, 8888)).toContain('schon mit 1 Personen');
    } finally {
      await setSettingValue('phone.whereisMaxShares', 20);
    }
  });

  it('Annehmen nur durch den Betrachter einer bestehenden Anfrage', async () => {
    await W.shareWith(a, 2222);
    expect(await W.acceptShare(c3, 100)).toBe(false); // Cem hat keine Anfrage
    expect(await W.acceptShare(a, 100)).toBe(false); // Inhaber selbst
    expect(W.canSee(c3, a)).toBe(false);
  });

  it('Freigaben werden beim Laden des Charakters aus der Datenbank übernommen', async () => {
    tables.shares.push({ owner_id: 300, viewer_id: 100, accepted: 1 });
    await W.loadShares(a);
    expect(W.canSee(a, c3)).toBe(true);
    expect(W.whereisData(a, 5_000_000).people[0]).toMatchObject({ id: 300, number: 3333, x: 1000, y: 1000 });
  });
});

describe('Klingelton und SMS-Ton', () => {
  it('Auswahl gespeichert, unbekannte Kennungen abgelehnt', async () => {
    await call('smartphone_setTone', 2, 'ringtone', 'marimba');
    await call('smartphone_setTone', 2, 'sms', 'chime');
    expect(T.toneChoice(b)).toEqual({ ringtone: 'marimba', smsTone: 'chime' });
    expect(sqls('character_phone_settings').at(-1)!.params).toEqual([200, 'marimba', 'chime']);
    await call('smartphone_setTone', 2, 'ringtone', '../../evil');
    await call('smartphone_setTone', 2, 'alarm', 'call');
    expect(T.toneChoice(b)).toEqual({ ringtone: 'marimba', smsTone: 'chime' });
    const payload = JSON.parse(String(to(2, 'smartphone_setTones').at(-1)!.args[0]));
    expect(payload.ringtone).toBe('marimba');
    expect(payload.ringtones.map((t: { id: string }) => t.id)).toContain('classic');
  });

  it('eingehender Anruf spielt den gewählten Klingelton, eingehende SMS den gewählten SMS-Ton', async () => {
    await T.setTone(b, 'ringtone', 'classic');
    await T.setTone(b, 'sms', 'beep');
    await call('smartphone_call', 1, 2222);
    expect(to(2, 'sound_play').at(-1)!.args).toEqual(['tones/ring_classic.wav', 20, true]);
    K.resetCalls();
    await call('smartphone_sendNewSMS', 1, 2222, 'Hallo');
    expect(to(2, 'sound_play').at(-1)!.args).toEqual(['tones/sms_beep.wav', 30, false]);
  });

  it('Standard ohne Eintrag; gespeicherte ungültige Werte fallen auf den Standard zurück', async () => {
    expect(T.ringtoneSound(c3)).toBe('call');
    expect(T.smsToneSound(c3)).toBe('sms');
    tables.tones.push({ characterID: 300, ringtone: 'weg', sms_tone: 'ping' });
    await T.loadTones(c3);
    expect(T.toneChoice(c3)).toEqual({ ringtone: 'call', smsTone: 'ping' });
  });

  it('jede Ton-Datei existiert (Projektklang .mp3 oder erzeugtes .wav)', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const t of [...T.RINGTONES, ...T.SMS_TONES]) {
      if (!t.sound.includes('/')) continue; // Bestandsklänge liegen nicht im Repository (ui/public/sounds ist ausgenommen)
      expect(existsSync(join(__dirname, '..', 'ui', 'public', 'sounds', t.sound)), t.sound).toBe(true);
    }
  });
});

describe('erzeugte Töne', () => {
  it('ui/public/sounds/tones entspricht scripts/gen-phone-tones.mjs (sonst: node scripts/gen-phone-tones.mjs)', async () => {
    const { execFileSync } = await import('node:child_process');
    const { join } = await import('node:path');
    expect(() => execFileSync(process.execPath, [join(__dirname, '..', 'scripts', 'gen-phone-tones.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
