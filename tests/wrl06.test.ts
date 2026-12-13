import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-06 – Boombox, Lifeinvader, Taxi, Hochzeit. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const created: { model: number; z: number; obj: number }[] = [];
const rotated = new Map<number, number>();
let nextObj = 1000;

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
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  CreateObjectNoOffset: (model: number, _x: number, _y: number, z: number) => {
    const obj = nextObj++;
    created.push({ model, z, obj });
    return obj;
  },
  SetEntityRotation: (e: number, pitch: number) => rotated.set(e, pitch),
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let insertId = 500;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(_sql: string): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: sql.startsWith('INSERT') ? insertId++ : 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
let B: typeof import('../src/server/world/boombox');
let L: typeof import('../src/server/world/lifeinvader');
let T: typeof import('../src/server/world/taxi');
let H: typeof import('../src/server/world/wedding');
let S: typeof import('../src/server/phone/service');
let a: Ch; // Priester / Fahrer
let b: Ch;
let c2: Ch;
let d: Ch;
const at = (src: number, x: number, y: number, z: number) => coords.set(src, [x, y, z]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 4, name: 'Handy', weight: 0.2, usable: true },
    { itemID: 93, name: 'Verlobungsring', weight: 0.01 },
    { itemID: 94, name: 'Ehering', weight: 0.01 },
    { itemID: 127, name: 'Boombox', weight: 2, usable: true },
  ]);
  B = await import('../src/server/world/boombox');
  L = await import('../src/server/world/lifeinvader');
  T = await import('../src/server/world/taxi');
  H = await import('../src/server/world/wedding');
  S = await import('../src/server/phone/service');
  B.registerBoombox();
  L.registerLifeinvader();
  T.registerTaxi();
  H.registerWedding();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Muster';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
  c2 = mk(3, 'Cleo');
  d = mk(4, 'Dora');
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  for (const c of [a, b, c2, d]) {
    c.itemUse = false;
    c.task = 0;
    c.jobId = 0;
    c.inJob = false;
    c.marriedCharacterId = 0;
    c.moneyHand = 1000;
    c.moneyBank = 1000;
    c.flightMode = false;
    for (const id of [4, 93, 94, 127]) c.inv.removeItem(id);
  }
});

describe('Lifeinvader', () => {
  it('kostet 250 $, benachrichtigt Handys ohne Flugmodus, Text wie im Bestand bereinigt', () => {
    b.inv.addItem(4);
    c2.inv.addItem(4);
    c2.flightMode = true;
    L.sendNews(a.player, a, 'Verkaufe "Auto"', new Date(2026, 11, 12, 9, 5, 7));
    expect(a.moneyHand).toBe(750);
    expect(notes(1)).toContain('Du hast die Nachricht versendet!');
    expect(notes(2)).toContain('Es gibt neue News!');
    expect(notes(3)).not.toContain('Es gibt neue News!');
    const last = S.newsList()[0]!;
    expect(last.text).toBe('12-12-2026 09:05:07 - Verkaufe  Auto ');
    expect(executed.some((e) => e.sql.includes('log_lifeinvader') && e.params[3] === 'Verkaufe  Auto ')).toBe(true);
    a.moneyHand = 100;
    L.sendNews(a.player, a, 'x');
    expect(notes(1)).toContain('Du hast nicht genug Geld!');
    expect(a.moneyHand).toBe(100);
  });
  it('Löschen und neue Anzeige: IDs bleiben eindeutig (BUG-99)', () => {
    L.sendNews(a.player, a, 'eins');
    L.sendNews(a.player, a, 'zwei');
    const [zwei, eins] = S.newsList();
    expect(L.removeNews(eins!.id)).toBe(true);
    L.sendNews(a.player, a, 'drei');
    const ids = S.newsList().map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(zwei!.id);
    expect(L.removeNews(eins!.id)).toBe(false);
  });
});

describe('Taxi', () => {
  it('Dienst nur als Taxifahrer an der Zentrale (SEC-71)', () => {
    at(1, T.TAXI_CENTER.x, T.TAXI_CENTER.y, T.TAXI_CENTER.z);
    T.joinTaxi(a.player, a, 50, 10);
    expect(a.inJob).toBe(false);
    a.jobId = 5;
    expect(T.pressETaxi(a.player, a)).toBe(true);
    T.joinTaxi(a.player, a, 50, 10);
    expect(a.inJob).toBe(true);
    expect(S.taxiDriverList()).toEqual([{ id: 100, name: 'Anna Muster', driveKM: 10, driveTo: 50 }]);
    T.joinTaxi(a.player, a, 50, 10);
    expect(notes(1)).toContain('Du bist bereits im Dienst!');
    T.exitTaxi(a.player, a);
    expect(a.inJob).toBe(false);
    expect(S.taxiDriverList()).toEqual([]);
  });
  it('Annahme nur für eigene Anfragen, Anfahrt wird vom Konto bezahlt', () => {
    at(1, T.TAXI_CENTER.x, T.TAXI_CENTER.y, T.TAXI_CENTER.z);
    a.jobId = 5;
    d.jobId = 5;
    T.joinTaxi(a.player, a, 50, 10);
    d.inJob = true;
    S.taxiDrivers.set(d.characterId, { costDriveTo: 999, costPerKM: 1 });
    S.sendServiceRequest(b.player, b, a.characterId, 4, true, 'Bitte abholen');
    const id = [...S.allTaxiCalls().keys()].pop()!;
    T.acceptTaxiCall(d.player, d, id); // fremder Fahrer
    expect(b.moneyBank).toBe(1000);
    expect(S.allTaxiCalls().has(id)).toBe(true);
    T.acceptTaxiCall(a.player, a, id);
    expect(b.moneyBank).toBe(950);
    expect(a.moneyBank).toBe(1050);
    expect(notes(2)).toContain('Deine Anfrage wurde angenommen!');
    expect(S.allTaxiCalls().has(id)).toBe(false);
    T.exitTaxi(a.player, a);
    S.taxiDrivers.delete(d.characterId);
  });
  // 13.12.2026 (F4): Kündigung im Rathaus während des Taxidienstes räumt wie exitTaxi auf
  it('Job kündigen im Dienst: aus Fahrerliste ausgetragen, offene Anfragen verfallen', async () => {
    const { quitJob } = await import('../src/server/world/cityhall');
    at(1, T.TAXI_CENTER.x, T.TAXI_CENTER.y, T.TAXI_CENTER.z);
    a.jobId = 5;
    T.joinTaxi(a.player, a, 50, 10);
    S.sendServiceRequest(b.player, b, a.characterId, 4, true, 'Bitte abholen');
    const id = [...S.allTaxiCalls().keys()].pop()!;
    expect(S.allTaxiCalls().get(id)!.driverCharacterId).toBe(a.characterId);
    quitJob(a.player, a);
    expect([a.inJob, a.jobId]).toEqual([false, 0]);
    expect(S.taxiDrivers.has(a.characterId)).toBe(false);
    expect(S.taxiDriverList()).toEqual([]);
    expect(S.allTaxiCalls().has(id)).toBe(false);
  });
  // 13.12.2026: Verlassen des Servers räumt wie exitTaxi auch offene Anfragen an den Fahrer
  it('Fahrer verlässt den Server: aus Fahrerliste ausgetragen, offene Anfragen verfallen', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    at(1, T.TAXI_CENTER.x, T.TAXI_CENTER.y, T.TAXI_CENTER.z);
    a.jobId = 5;
    T.joinTaxi(a.player, a, 50, 10);
    S.sendServiceRequest(b.player, b, a.characterId, 4, true, 'Bitte abholen');
    const id = [...S.allTaxiCalls().keys()].pop()!;
    await hooks.playerLeaving.run(a.player);
    expect(S.taxiDrivers.has(a.characterId)).toBe(false);
    expect(S.allTaxiCalls().has(id)).toBe(false);
  });
});

describe('Hochzeit', () => {
  const altar = () => {
    for (const s of [1, 2, 3]) at(s, H.ALTAR.x, H.ALTAR.y, H.ALTAR.z);
  };
  const yesNo = (src: number) => to(src, 'hud_show').map((e) => JSON.parse(String(e.args[1])) as { function: string; id: number; text: string });
  it('ganzer Ablauf: Ringe werden Eheringe, Ehe gespeichert, Ansage', async () => {
    altar();
    a.jobId = 6;
    b.inv.addItem(93);
    c2.inv.addItem(93);
    H.sendWedding(a.player, a, 'ben muster', 'Cleo Muster');
    const q1 = yesNo(2)[0]!;
    expect(q1).toMatchObject({ function: 'yesNo_weddingRequestFirst', id: 300, text: 'Möchtest du Cleo Muster heiraten?' });
    H.answerFirst(b.player, b, 300, 1);
    const q2 = yesNo(3)[0]!;
    expect(q2).toMatchObject({ function: 'yesNo_weddingRequestSecond', id: 200 });
    await H.answerSecond(c2.player, c2, 200, 1);
    expect(b.marriedCharacterId).toBe(300);
    expect(c2.marriedCharacterId).toBe(200);
    expect(b.inv.hasItem(93) || c2.inv.hasItem(93)).toBe(false);
    expect(b.inv.getItemAmount(94)).toBe(1);
    expect(executed.filter((e) => e.sql.startsWith('UPDATE characters SET marriedCharacterID'))).toHaveLength(2);
    expect(emitted.some((e) => e.name === 'announce_send' && String(e.args[0]).includes('Wir haben ein neues Paar! Cleo Muster und Ben Muster'))).toBe(true);
  });
  it('nur der Priester, Person 2 muss in der Nähe sein (BUG-101), gefälschte Antwort-ID wirkungslos (SEC-72)', async () => {
    altar();
    b.inv.addItem(93);
    c2.inv.addItem(93);
    H.sendWedding(a.player, a, 'Ben Muster', 'Cleo Muster');
    expect(yesNo(2)).toHaveLength(0);
    a.jobId = 6;
    at(3, 0, 0, 0);
    H.sendWedding(a.player, a, 'Ben Muster', 'Cleo Muster');
    expect(notes(1)).toContain('Die Personen ist nicht in deiner Nähe!');
    expect(yesNo(2)).toHaveLength(0);
    altar();
    H.sendWedding(a.player, a, 'Ben Muster', 'Cleo Muster');
    H.answerFirst(b.player, b, 400, 1); // andere ID als gefragt
    expect(yesNo(4)).toHaveLength(0);
    expect(yesNo(3)).toHaveLength(0);
    await H.answerSecond(d.player, d, 200, 1); // nie gefragt
    expect(d.marriedCharacterId).toBe(0);
    expect(b.marriedCharacterId).toBe(0);
  });
  it('keine Selbst- oder Doppelehe (BUG-102), Nein wird gemeldet', () => {
    altar();
    a.jobId = 6;
    b.inv.addItem(93);
    c2.inv.addItem(93);
    H.sendWedding(a.player, a, 'Ben Muster', 'Ben Muster');
    expect(notes(1)).toContain('Diese Ehe kann nicht geschlossen werden!');
    b.marriedCharacterId = 400;
    H.sendWedding(a.player, a, 'Ben Muster', 'Cleo Muster');
    expect(yesNo(2)).toHaveLength(0);
    b.marriedCharacterId = 0;
    H.sendWedding(a.player, a, 'Ben Muster', 'Cleo Muster');
    H.answerFirst(b.player, b, 300, 0);
    expect(notes(2)).toContain("Du hast 'Nein' gesagt!");
    expect(yesNo(3)).toHaveLength(0);
  });
});

describe('Boombox', () => {
  it('abstellen, 20 m Abstand, Fenster nur für den Besitzer, Sender wechseln, aufheben (BUG-98)', () => {
    a.inv.addItem(127);
    b.inv.addItem(127);
    at(1, 100, 100, 10);
    B.useBoombox(a.player, a);
    vi.advanceTimersByTime(5000);
    const box = B.boomboxes.get(100)!;
    expect(box.pos).toEqual({ x: 100, y: 100, z: 9.3 });
    expect(created.at(-1)!.model).toBe(1729911864);
    at(2, 110, 100, 10);
    B.useBoombox(b.player, b);
    expect(notes(2)).toContain('Du kannst hier keine platzieren!');
    at(2, 100, 100.5, 10);
    expect(B.pressEBoombox(b.player, b)).toBe(true);
    expect(to(2, 'window_show')).toHaveLength(0);
    expect(B.pressEBoombox(a.player, a)).toBe(true);
    expect(to(1, 'boombox_sendData').at(-1)!.args).toEqual(['', '', 'none.png', false]);
    expect(B.senderData(box)).toEqual(['', '', 'none.png', false]);
    box.active = true;
    box.sender = B.SENDERS.fireFm.id;
    B.switchSender(box);
    expect(B.senderData(box)).toEqual(['SlizzerRizzer', 'House', 'SlizzerRizzer.png', true]);
    B.switchSender(box);
    expect(B.senderData(box)[0]).toBe('FireFM');
    emitted.length = 0;
    B.useBoombox(a.player, a);
    vi.advanceTimersByTime(5200);
    expect(B.boomboxes.has(100)).toBe(false);
    expect(deleted).toContain(box.obj);
    expect(to(1, 'progress_visible').at(-1)!.args).toEqual([false]);
    expect(a.inv.hasItem(127)).toBe(true);
  });

  it('Audit 12.12.2026: Verlassen löscht Boombox und Eintrag', async () => {
    a.inv.addItem(127);
    at(1, 300, 300, 10);
    B.useBoombox(a.player, a);
    vi.advanceTimersByTime(5000);
    const box = B.boomboxes.get(100)!;
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(a.player);
    vi.advanceTimersByTime(200);
    expect(B.boomboxes.has(100)).toBe(false);
    expect(deleted).toContain(box.obj);
  });
});
