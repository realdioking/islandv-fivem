import { beforeAll, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';
import { legacySha1 } from '../src/server/core/password';
import { md5 } from '../src/shared/md5';

/**
 * Ablauftest AUTH-03 (Charaktererstellung, Schönheitsklinik, Intro) mit nachgebildeten FiveM-Globals und DB.
 * Ersetzt keinen Test auf einem echten FXServer (siehe docs/STATUS.md).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const state = new Map<string, Map<string, unknown>>();
const buckets = new Map<string, number>();
const coords = new Map<string, number[]>();
const headings = new Map<string, number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [10, 20, 30],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  SetEntityHeading: (ped: number, h: number) => headings.set(String(ped), h),
  GetEntityHeading: (ped: number) => headings.get(String(ped)) ?? 0,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetEntityHealth: () => 200,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(src, b),
  GetPlayerRoutingBucket: (src: string) => buckets.get(src) ?? 0,
  Player: (src: string) => {
    if (!state.has(src)) state.set(src, new Map());
    const m = state.get(src)!;
    return { state: { set: (k: string, v: unknown) => m.set(k, v) } };
  },
  // 13.12.2026: Discord-Pflicht beim Login (First-Connect + Discord) – je Spieler eigene Discord-ID
  getPlayerIdentifiers: (src: string) => [`license2:lic${src}`, `discord:1000000000000000${String(src).padStart(3, '0')}`, 'ip:1.2.3.4'],
  getPlayerTokens: () => ['4:tok'],
  DropPlayer: () => undefined,
  SetPlayerModel: () => undefined,
  source: 0,
});

const PW = md5('geheim');
const accounts = [
  { id: 7, username: 'Neu', password: legacySha1(PW), password_v2: null as string | null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null as string | null },
  { id: 8, username: 'Alt', password: legacySha1(PW), password_v2: null as string | null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null as string | null },
];
const charRows: Record<number, Row> = {
  3: { id: 3, account_id: 7, firstname: 'Neu', lastname: 'Ling', created: 0, level: 1, moneyBank: 1000, gender: 1, x: 1, y: 2, z: 3 },
  4: { id: 4, account_id: 8, firstname: 'Alt', lastname: 'Hase', created: 1, level: 3, moneyBank: 100000, gender: 0, x: 1, y: 2, z: 3 },
};
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let appearanceBackup: string | null = null;
let transactions = 0;
/** 12.12.2026: nächste Transaktion scheitern lassen (Speicherfehler beim Abschluss) */
let failNextTransaction = false;

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `account` WHERE `username`')) return accounts.filter((a) => a.username === p[0]).map((a) => ({ ...a }));
    if (sql.includes('FROM `account` WHERE `fivem_license`')) return accounts.filter((a) => a.fivem_license === p[0]).map((a) => ({ ...a }));
    if (sql.includes('FROM `characters` WHERE `account_id`')) return Object.values(charRows).filter((c) => c.account_id === p[0]);
    if (sql.includes('FROM `characters` WHERE `id` = ? AND `account_id`')) return charRows[Number(p[0])]?.account_id === p[1] ? [{ id: p[0] }] : [];
    if (sql.startsWith('SELECT * FROM `characters`')) return charRows[Number(p[0])] ? [{ ...charRows[Number(p[0])] }] : [];
    if (sql.includes('FROM `account` WHERE `id`')) return [{ adminJail: 0 }];
    if (sql.includes('FROM `character_skin`') && p[0] === 4) return [{ mother: 21, father: 3, shape: 0.5, skin: 0.25, hairPrimary: 2, hairSecondary: 3, eyeColor: 4 }];
    if (sql.includes('FROM `character_facefeature`') && p[0] === 4) return [{ faceFeatureID: 6, faceFeatureValue: 0.37 }];
    if (sql.includes('SELECT `appearance_backup`')) return appearanceBackup ? [{ appearance_backup: appearanceBackup }] : [];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `characters` SET `appearance_reset` = 1')) appearanceBackup = String(params[0]);
    if (sql.startsWith('UPDATE `account` SET `fivem_license`')) {
      const a = accounts.find((x) => x.id === params[1]);
      if (a) a.fivem_license = String(params[0]);
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    transactions++;
    if (failNextTransaction) {
      failNextTransaction = false;
      throw new Error("DB weg");
    }
    return fn(fakeDb);
  },
};

const joined = new Set<number>();
async function fire(name: string, src: number, ...args: unknown[]): Promise<void> {
  // Erstes Event eines Spielers: Verbinden nachstellen (main.ts legt ihn bei playerJoining an).
  if (!joined.has(src)) {
    joined.add(src);
    players.get(src);
  }
  // Gesamtprüfung 13.12.2026: login_sendInformation gilt nur nach dem Login-Fenster (loginMode link/choose) – nachstellen
  if (name === 'login_sendInformation' && !players.get(src).data.has('loginMode')) players.get(src).data.set('loginMode', 'choose');
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

let characters: typeof import('../src/server/character/character').characters;
let creator: typeof import('../src/server/character/creator');
let players: typeof import('../src/server/core/player').players;

async function loginAndSelect(src: number, user: string, charId: number): Promise<void> {
  await fire('login_sendInformation', src, PW, user);
  await sleep(10);
  await fire('login_select', src, charId);
}

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ({ characters } = await import('../src/server/character/character'));
  ({ players } = await import('../src/server/core/player'));
  creator = await import('../src/server/character/creator');
  (await import('../src/server/auth/login')).registerLogin();
  (await import('../src/server/character/lifecycle')).registerCharacterLifecycle();
  creator.registerCharacterCreator();
  await loginAndSelect(1, 'Neu', 3);
  await loginAndSelect(2, 'Alt', 4);
});

describe('Charaktererstellung (AUTH-03)', () => {
  it('neuer Charakter landet im Creator-Raum mit offener Bearbeitung', () => {
    expect(to(1, 'window_show').some((e) => e.args[0] === 'CreateChar')).toBe(true);
    expect(buckets.get('1')).toBe(107);
    expect(players.find(1)!.data.get('appearanceEdit')).toBe('create');
    // 15.12.2026 (Kopf in der Decke): Creator-Position ist Körpermitte → Client stellt auf den Boden, Suche knapp über z
    const at = to(1, 'iv:skin:apply').map((e) => JSON.parse(String(e.args[0])).at).filter(Boolean).at(-1);
    expect(at).toMatchObject({ x: 402.8664, z: -99.00027, ground: true, probe: 0.5 });
  });

  it('lädt das gespeicherte Aussehen und wendet es beim Spawn an', () => {
    const c = characters.get(8)!;
    expect(c.skin).toMatchObject({ mother: 21, father: 3, eyeColor: 4, gender: false });
    expect(c.skin.faceFeature[6]).toBeCloseTo(0.37);
    const apply = to(2, 'iv:skin:apply').at(-1)!;
    expect(JSON.parse(String(apply.args[0]))).toMatchObject({ model: -1667301416, appearance: { mother: 21 } });
  });

  it('Gender-Abfrage liefert 1 für männlich', async () => {
    await fire('createChar_requestGender', 1);
    expect(to(1, 'createChar_setGender').at(-1)!.args).toEqual([1]);
  });

  it('übernimmt Einzeländerungen nur in der Bearbeitung und nur gültige Werte', async () => {
    await fire('createChar_setParents', 1, 21, 3, 0.4, 0.6);
    await fire('createChar_setFace', 1, 6, 0.5);
    await fire('createChar_setHeadOverlay', 1, 2, 4, 0.7, 1, 2);
    await fire('createChar_setCloth', 1, 11, 15, 0);
    await fire('createChar_setEye', 1, 999); // ungültig
    const c = characters.get(7)!;
    expect(c.skin).toMatchObject({ mother: 21, father: 3, shape: 0.4, skin: 0.6, eyeColor: 0 });
    expect(c.skin.faceFeature[6]).toBe(0.5);
    expect(c.skin.headOverlay[2]).toEqual({ index: 4, opacity: 0.7, color: 1, secondaryColor: 2 });
    expect(c.skin.cloth[11]).toEqual({ drawable: 15, texture: 0 });

    // Spieler 2 hat keine Bearbeitung offen (Bestand: jederzeit möglich)
    await fire('createChar_setParents', 2, 1, 1, 1, 1);
    expect(characters.get(8)!.skin.mother).toBe(21);
  });

  it('Paket beim Abschluss: gleiche Prüfung wie Einzel-Events, ein ungültiger Eintrag verwirft alles (Phase 4)', async () => {
    const c = characters.get(7)!;
    await fire('createChar_package', 1, JSON.stringify([['createChar_setEye', [3]], ['createChar_setFace', [2, -0.25]], ['createChar_setCloth', [11, 20, 1]]]));
    expect(c.skin.eyeColor).toBe(3);
    expect(c.skin.faceFeature[2]).toBe(-0.25);
    expect(c.skin.cloth[11]).toEqual({ drawable: 20, texture: 1 });
    // ungültiger Wert → nichts übernommen
    await fire('createChar_package', 1, JSON.stringify([['createChar_setEye', [5]], ['createChar_setFace', [2, 7]]]));
    expect(c.skin.eyeColor).toBe(3);
    // fremdes Event im Paket → abgelehnt
    await fire('createChar_package', 1, JSON.stringify([['createChar_setEye', [6]], ['createChar_complete', []]]));
    expect(c.skin.eyeColor).toBe(3);
    // kein JSON / zu lang
    await fire('createChar_package', 1, 'kaputt');
    await fire('createChar_package', 1, JSON.stringify(Array.from({ length: 81 }, () => ['createChar_setEye', [7]])));
    expect(c.skin.eyeColor).toBe(3);
    // ohne Bearbeitung wirkungslos
    await fire('createChar_package', 2, JSON.stringify([['createChar_setEye', [9]]]));
    expect(characters.get(8)!.skin.eyeColor).toBe(4);
  });

  it('Drehen ändert die Blickrichtung nur in der Bearbeitung', async () => {
    await fire('createChar_rightCam', 1);
    expect(headings.get('1')).toBe((180.2 + 15) % 360);
    await fire('createChar_rightCam', 2);
    expect(headings.get('2') ?? 0).not.toBe(15);
  });

  it('Klinik-Abschluss und Verlassen sind ohne Klinik wirkungslos', async () => {
    const bank = characters.get(8)!.moneyBank;
    await fire('createChar_sendNewData', 2, '{}', '{}', '{}', '{}', '{}', '{}');
    await fire('createChar_exit', 2);
    expect(characters.get(8)!.moneyBank).toBe(bank);
    expect(executed.some((e) => e.sql.includes('UPDATE `fraction`'))).toBe(false);
  });

  it('complete_intro ohne Intro teleportiert nicht', async () => {
    coords.set('2', [5, 5, 5]);
    await fire('complete_intro', 2);
    expect(coords.get('2')).toEqual([5, 5, 5]);
  });

  it('createChar_complete: Speicherfehler lässt den Spieler im Creator, Fenster öffnet erneut (12.12.2026)', async () => {
    const c = characters.get(7)!;
    const p = players.find(1)!;
    coords.set('1', [402, -996, -99]);
    const shows = to(1, 'window_show').length;
    const closes = to(1, 'window_close').length;
    failNextTransaction = true;
    await fire('createChar_complete', 1);
    expect(c.created).toBe(false);
    expect(p.data.get('appearanceEdit')).toBe('create');
    expect(c.spawned).toBe(false); // 13.12.2026: noch im Creator-Raum → keine Position speichern
    expect(c.positionToSave()).toBeNull();
    expect(buckets.get('1')).toBe(107); // kein Wechsel in die Welt
    expect(coords.get('1')).toEqual([402, -996, -99]); // kein Teleport
    expect(to(1, 'window_close').length).toBe(closes);
    expect(to(1, 'window_show').length).toBe(shows + 1);
    expect(JSON.parse(String(to(1, 'createChar_setRecreateData').at(-1)!.args[0]))).toMatchObject({ gender: 1 });
    expect(String(to(1, 'notification_send').at(-1)!.args.join(' '))).toContain('Speichern fehlgeschlagen, bitte erneut auf Fertig klicken');
  });

  it('createChar_complete speichert in einer Transaktion und vergibt Bank-ID und Telefonnummer', async () => {
    const before = transactions;
    await fire('createChar_complete', 1);
    const c = characters.get(7)!;
    expect(transactions).toBe(before + 1);
    expect(c.created).toBe(true);
    expect(c.bankId).toBe('LS-100003');
    expect(c.phoneNumber).toBe(557702);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `characters` SET `created` = 1') && e.params[0] === 'LS-100003' && e.params[1] === 557702)).toBe(true);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `character_facefeature`') && e.params[0] === 3)).toHaveLength(20);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `character_skin`') && e.params[1] === 21)).toBe(true);
    expect(buckets.get('1')).toBe(1);
    expect(players.find(1)!.data.get('appearanceEdit')).toBeUndefined();
    // 13.12.2026: nach dem Teleport gilt der neue Charakter als gespawnt – Position/Leben/Weste der ersten Sitzung werden gespeichert
    expect(c.spawned).toBe(true);
    expect(c.positionToSave()).toMatchObject({ withVitals: true });

    // zweiter Aufruf wird ignoriert
    await fire('createChar_complete', 1);
    expect(transactions).toBe(before + 1);
  });

  it('zeigt das Intro und beendet es mit complete_intro', async () => {
    await sleep(600);
    const intro = to(1, 'window_show').find((e) => e.args[0] === 'InformationText')!;
    expect(JSON.parse(String(intro.args[1]))).toHaveLength(10);
    await fire('complete_intro', 1);
    expect(coords.get('1')!.map((v) => Math.round(v))).toEqual([-1084, -2720, 0]);
    expect(buckets.get('1')).toBe(0);
    await fire('complete_intro', 1);
    expect(to(1, 'stats_setVisible').filter((e) => e.args[0] === true)).toHaveLength(1);
  });

  it('Schönheitsklinik: bucht Preis und Fraktionsanteil, speichert das neue Aussehen', async () => {
    const p = players.find(2)!;
    expect(creator.openSurgery(p)).toBe(true);
    const loaded = JSON.parse(String(to(2, 'createChar_setLoadedData').at(-1)!.args[0]));
    expect(loaded.facefeatures.browHeight).toBe(37);
    expect(loaded.parents).toMatchObject({ selectedMother: 21, resemblace: 50, skinTone: 25 });

    await fire('createChar_sendNewData', 2, JSON.stringify({ eyeColorSelected: 7 }), JSON.stringify({ noseWidth: 40 }), JSON.stringify({ selectedMother: 5, selectedFather: 6, resemblace: 10, skinTone: 20 }), '{}', '{}', '{}');
    const c = characters.get(8)!;
    expect(c.moneyBank).toBe(100000 - 7500);
    expect(c.skin).toMatchObject({ eyeColor: 7, mother: 5, father: 6 });
    expect(c.skin.faceFeature[0]).toBeCloseTo(0.4);
    const fraction = executed.find((e) => e.sql.includes('UPDATE `fraction`'))!;
    expect(fraction.params).toEqual([750, 1]);
    expect(p.data.get('appearanceEdit')).toBeUndefined();
    expect(buckets.get('2')).toBe(0);
  });

  it('Schönheitsklinik verweigert ohne ausreichendes Guthaben', () => {
    const p = players.find(2)!;
    characters.get(8)!.moneyBank = 100;
    expect(creator.openSurgery(p)).toBe(false);
    expect(to(2, 'notification_send').length).toBeGreaterThan(0);
  });

  it('character_setskin_other nur für Spieler in der Nähe', async () => {
    coords.set('1', [0, 0, 0]);
    coords.set('2', [500, 0, 0]);
    const before = to(1, 'iv:skin:apply').length;
    await fire('character_setskin_other', 2, 7);
    expect(to(1, 'iv:skin:apply').length).toBe(before);
    coords.set('2', [3, 0, 0]);
    buckets.set('2', 0);
    buckets.set('1', 0);
    await fire('character_setskin_other', 2, 7);
    expect(to(1, 'iv:skin:apply').length).toBe(before + 1);
  });
});

describe('Charakter neu erstellen (Team, 12.12.2026)', () => {
  it('sichert das Aussehen, öffnet den vollen Creator in eigener Dimension und merkt den Rückkehrort', async () => {
    const c = characters.get(8)!;
    const p = c.player;
    coords.set('2', [100, 200, 30]);
    buckets.set('2', 0);
    c.skin.cloth[11] = { drawable: 77, texture: 1 };
    c.skin.cloth[2] = { drawable: 5, texture: 0 };
    executed.length = 0;
    expect(await creator.orderRecreate(c)).toBeNull();
    expect(JSON.parse(appearanceBackup!).cloth[11]).toEqual({ drawable: 77, texture: 1 });
    expect(c.appearanceReset).toBe(true);
    expect(p.data.get('appearanceEdit')).toBe('recreate');
    expect(buckets.get('2')).toBe(108);
    expect(c.positionToSave()).toMatchObject({ x: 100, y: 200, z: 30 });
    const data = JSON.parse(String(to(2, 'createChar_setRecreateData').at(-1)!.args[0]));
    expect(data).toMatchObject({ gender: 0, appearance: { hairListSelected: 5 } });
    expect(to(2, 'mouse_set').at(-1)!.args).toEqual([true]); // ohne vorheriges Fenster sonst kein Mauszeiger
    expect(await creator.orderRecreate(c)).toBe('Der Spieler bearbeitet gerade sein Aussehen!');
  });

  it('Abschluss: neues Gesicht/Frisur gespeichert, Kleidung wie vorher, zurück an den Ort, kein Intro/keine neue Nummer', async () => {
    const c = characters.get(8)!;
    const p = c.player;
    await fire('createChar_setEye', 2, 9);
    await fire('createChar_setCloth', 2, 11, 15, 0); // Starter-Oberteil aus dem Creator
    await fire('createChar_setCloth', 2, 2, 12, 0); // neue Frisur
    executed.length = 0;
    await fire('createChar_complete', 2);
    expect(c.skin.eyeColor).toBe(9);
    expect(c.skin.cloth[11]).toEqual({ drawable: 77, texture: 1 });
    expect(c.skin.cloth[2]).toEqual({ drawable: 12, texture: 0 });
    expect(executed.some((e) => e.sql.startsWith('UPDATE `characters` SET `appearance_reset` = 0'))).toBe(true);
    expect(executed.some((e) => e.sql.includes('`created` = 1'))).toBe(false);
    expect(c.appearanceReset).toBe(false);
    expect(c.editReturn).toBeNull();
    expect(p.data.get('appearanceEdit')).toBeUndefined();
    expect(buckets.get('2')).toBe(0);
    expect(coords.get('2')!.slice(0, 2)).toEqual([100, 200]);
  });

  it('Team kann das alte Aussehen aus der Sicherung zurückholen', async () => {
    const c = characters.get(8)!;
    expect(await creator.restoreAppearanceBackup(c.characterId, c)).toBe(true);
    expect(c.skin.eyeColor).not.toBe(9);
    expect(c.skin.cloth[2]).toEqual({ drawable: 5, texture: 0 });
  });
});
