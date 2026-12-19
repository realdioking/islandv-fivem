import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** EVT-02 Halloween, Event-Objekte, Ostern, Advent, Event-Items, Training. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const armor = new Map<number, number>();
const given: { ped: number; hash: number }[] = [];
const removed: number[] = [];
let entity = 5000;
const sql: { q: string; p: readonly unknown[] }[] = [];
let rows: Row[] = [];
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
  GetEntityHealth: () => 200,
  GetEntityHeading: () => 90,
  SetEntityHeading: () => undefined,
  GetPedArmour: (e: number) => armor.get(e) ?? 0,
  SetPedArmour: (e: number, v: number) => armor.set(e, v),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  RemoveAllPedWeapons: (ped: number) => removed.push(ped),
  RemoveWeaponFromPed: (ped: number) => removed.push(ped),
  GiveWeaponToPed: (ped: number, hash: number) => given.push({ ped, hash }),
  SetPedAmmo: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  ClearPedTasks: () => undefined,
  CreateObjectNoOffset: () => ++entity,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DoesEntityExist: () => true,
  DeleteEntity: () => undefined,
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    return rows as T[];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    return { affectedRows: 1, insertId: 77 };
  },
};
type Ch = import('../src/server/character/character').Character;
let H: typeof import('../src/server/events/halloween');
let O: typeof import('../src/server/events/event-objects');
let S: typeof import('../src/server/events/seasonal');
let T: typeof import('../src/server/character/training');
let world: typeof import('../src/server/core/world').world;
let commandHandler: typeof import('../src/server/chat/registry').commandHandler;
let a: Ch;
let b: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const run = (c: Ch, msg: string) => {
  const words = msg.split(' ');
  return commandHandler(words[0]!.toLowerCase())!({ p: c.player, c, message: msg, words, check: msg.toLowerCase().split(' ') });
};
const place = (c: Ch, x: number, y: number, z: number) => coords.set(c.player.id, [x, y, z]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    ...[10, 27, 57, 69, 70, 71, 93, 97, 98, 100, 101, 102, 103, 116, 117, 119, 120, 121, 191, 192, 202, 226, 28, 29, 30, 31].map((itemID) => ({ itemID, name: 'I' + itemID, type_id: 0, weight: 0.1 })),
    { itemID: 142, name: 'Schneeball', type_id: 3, weight: 0.05, value_one: 'Snowball', value_two: '1' },
  ]);
  world = (await import('../src/server/core/world')).world;
  commandHandler = (await import('../src/server/chat/registry')).commandHandler;
  H = await import('../src/server/events/halloween');
  O = await import('../src/server/events/event-objects');
  S = await import('../src/server/events/seasonal');
  T = await import('../src/server/character/training');
  H.registerHalloween();
  O.registerEventObjects();
  S.registerSeasonal();
  T.registerTraining();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const perms = await import('../src/server/core/permissions');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = 'Max';
    c.lastname = 'Muster' + src;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1);
  b = mk(2);
  perms.setAdminLevel(a.player, 6);
});
beforeEach(() => {
  emitted.length = 0;
  sql.length = 0;
  given.length = 0;
  removed.length = 0;
  rows = [];
  H.resetHalloween();
  O.resetEventObjects();
  for (const c of [a, b]) {
    c.isZombie = false;
    c.dead = false;
    c.cuffed = false;
    c.health = 100;
    c.itemUse = false;
    c.animation = false;
    c.fractionId = 0;
    c.trainingLevel = 100;
    armor.set(c.player.id, 0);
    place(c, 0, 0, 0);
  }
});

describe('Halloween', () => {
  it('Zeitplan: EMP nach 3 min, Giftzone ab 6 min, kein Doppelstart, Stop setzt alles zurück', async () => {
    await run(a, '/event start halloween');
    expect(to(1, 'announce_send').length + to(-1, 'announce_send').length).toBeGreaterThan(0);
    await run(a, '/event start halloween');
    expect(notes(1)).toContain('Das Event läuft bereits!');
    vi.advanceTimersByTime(180_000);
    expect(world.eventName).toBe('halloween');
    expect(emitted.some((e) => e.name === 'player_setEvent' && e.args[0] === 'halloween')).toBe(true);
    vi.advanceTimersByTime(240_000);
    expect(world.weather).toBe('HALLOWEEN');
    vi.advanceTimersByTime(4000);
    expect(H.toxic.actualZone).toBeLessThan(6000);
    await run(a, '/event stop halloween');
    expect(world.eventName).toBe('');
    expect(world.weather).not.toBe('HALLOWEEN');
    expect(H.toxic.actualZone).toBe(6000);
    vi.advanceTimersByTime(720_000);
    expect(world.eventName).toBe('');
  });

  it('Giftzone: Schaden-Staffel, Weste zuerst (nicht negativ), dann Zombie', () => {
    expect([0, 119, 120, 180, 240, 300, 360, 540].map(H.toxicDamage)).toEqual([1, 1, 2, 4, 6, 8, 10, 20]);
    world.eventName = 'halloween';
    H.toxic.actualZone = 100;
    place(b, 5000, 0, 0);
    armor.set(2, 1);
    H.toxicTick();
    expect(armor.get(2)).toBe(0);
    b.health = 1;
    H.toxicTick();
    expect(b.isZombie).toBe(true);
    expect(to(2, 'player_setZombie')[0]!.args).toEqual([true]);
    a.isZombie = false;
    a.health = 100;
    place(a, H.toxic.loc.x, H.toxic.loc.y, H.toxic.loc.z);
    H.toxicTick();
    expect(a.health).toBe(100);
  });

  it('/infect, Ergebnis-Zähler, Purge-Waffe einmal, Zombie-Waffenwechsel entwaffnet', async () => {
    await run(a, '/infect max muster2');
    expect(b.isZombie).toBe(false); // nur während Halloween
    world.eventName = 'halloween';
    await run(a, '/infect Max Muster2');
    expect(b.isZombie).toBe(true);
    const Z = await import('../src/server/events/zombies');
    Z.countHalloweenKill(a, b);
    expect(H.halloweenResults().find((r) => r.name === 'Spieler gekillt')!.text).toBe('Max Muster2: 1');
    expect(H.halloweenResults().find((r) => r.name === 'Tod')!.text).toBe('Max Muster2');
    const { pressE } = await import('../src/server/keypress/press-e');
    place(a, 441.85898, -979.5375, 30.689583);
    await pressE(a.player, a);
    await pressE(a.player, a);
    expect(notes(1)).toEqual(expect.arrayContaining(['Du hast dir eine Special Carbine zum Schutz geholt!', 'Du hast dir bereits eine Waffe geholt!']));
    expect(given).toHaveLength(1);
    const W = await import('../src/server/weapons/index');
    await W.onWeaponSwitch(b, 'Unarmed', 'Pistol', 10);
    expect(removed).toContain(2);
  });
});

describe('Event-Objekte', () => {
  it('Kürbis wird gesammelt und entfernt, Schnee mit 2-s-Sperre, additem legt aktives Objekt an', async () => {
    rows = [
      { id: 1, x: 10, y: 0, z: 0, r: 0, object: 1, giveItemID: 102, collected: 0, removeAfterCollect: 1, disabled: 0 },
      { id: 2, x: 100, y: 0, z: 0, r: 0, object: 2, giveItemID: 142, collected: 0, removeAfterCollect: 0, disabled: 0 },
      { id: 3, x: 200, y: 0, z: 0, r: 0, object: 2, giveItemID: 142, collected: 0, removeAfterCollect: 0, disabled: 1 },
    ];
    expect(await O.loadEventObjects(fakeDb)).toBe(2);
    place(a, 10, 1, 0);
    expect(O.pressECollect(a)).toBe(true);
    expect(a.inv.getItemAmount(102)).toBe(1);
    expect(sql.some((s) => s.q.includes('SET `collected` = 1'))).toBe(true);
    expect(O.pressECollect(a)).toBe(false);
    place(a, 100, 4, 0);
    O.pressECollect(a);
    O.pressECollect(a);
    vi.advanceTimersByTime(2000);
    expect(a.inv.getItemAmount(142)).toBe(1);
    await run(a, '/event additem halloween');
    const ins = sql.find((s) => s.q.startsWith('INSERT INTO `event_objects`'))!;
    expect(ins.p.slice(4)).toEqual([1, 102, 1]);
    expect(O.eventObjects.has(77)).toBe(true);
  });
});

describe('Ostern, Advent, Items', () => {
  it('Ostereier nur in Reihenfolge, Fortschritt je Jahr gespeichert', () => {
    S.setSeasonalClock(() => new Date(2027, 2, 27)); // Ostersamstag 2027 (Ostern 28.3.)
    S.setEggsFound(a, 0);
    const egg = S.GOLDEN_EGGS;
    place(a, egg[1]!.x, egg[1]!.y, egg[1]!.z);
    expect(S.pressEEaster(a)).toBe(true);
    expect(S.eggsFoundOf(a)).toBe(0);
    place(a, egg[0]!.x, egg[0]!.y, egg[0]!.z);
    S.pressEEaster(a);
    expect(S.eggsFoundOf(a)).toBe(1);
    expect(notes(1)).toContain(S.EASTER_NOTES[1]);
    expect(sql.at(-1)!.p).toEqual([100, 2027, 1]);
    place(a, 1082.45374, -1999.2583, 36.49);
    S.pressEEaster(a);
    expect(S.eggsFoundOf(a)).toBe(2);
    S.setSeasonalClock(() => new Date(2027, 2, 30)); // Dienstag nach Ostern
    expect(S.pressEEaster(a)).toBe(false);
  });

  // 13.12.2026 (F5): Fortschritt nie verkleinern, Finden erst nach dem Laden
  it('Ostereier: vor dem Laden kein Fund, danach geladener Stand; Upsert mit GREATEST', async () => {
    S.setSeasonalClock(() => new Date(2027, 2, 27));
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(b.player); // Fortschritt von b aus dem Speicher entfernen
    rows = [{ found: 3 }];
    const egg = S.GOLDEN_EGGS;
    place(b, egg[0]!.x, egg[0]!.y, egg[0]!.z);
    expect(S.pressEEaster(b)).toBe(true);
    expect(notes(2).at(-1)).toBe('Dein Fortschritt wird noch geladen – versuche es gleich noch einmal.');
    expect(sql.filter((s) => s.q.startsWith('INSERT INTO `character_easter_progress`'))).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(0); // Laden abgeschlossen
    expect(S.eggsFoundOf(b)).toBe(3);
    S.pressEEaster(b); // Ei 1 erneut: zählt nicht, überschreibt nichts
    expect(S.eggsFoundOf(b)).toBe(3);
    place(b, egg[3]!.x, egg[3]!.y, egg[3]!.z);
    S.pressEEaster(b);
    expect(S.eggsFoundOf(b)).toBe(4);
    const up = sql.filter((s) => s.q.startsWith('INSERT INTO `character_easter_progress`'));
    expect(up).toHaveLength(1);
    expect(up[0]!.q).toContain('`found` = GREATEST(`found`, VALUES(`found`))');
    expect(up[0]!.p).toEqual([200, 2027, 4]);
  });

  it('Adventskalender einmal pro Tag', async () => {
    S.setSeasonalClock(() => new Date(2027, 11, 5));
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.characterLoaded.run(a.player); // 13.12.2026: Geschenk erst nach geladenem Kalender
    await vi.advanceTimersByTimeAsync(0);
    place(a, -2248.3875, 270.03024, 174.60744);
    expect(S.pressEAdvent(a)).toBe(true);
    S.pressEAdvent(a);
    expect(notes(1)).toEqual(['Du hast ein Geschenk bekommen!', 'Du hast bereits ein Geschenk bekommen!']);
    expect(a.inv.getItemAmount(191)).toBe(1);
  });

  // 13.12.2026: kein Geschenk vor dem Laden; geladener Tag zählt (keine Doppelvergabe nach spätem Laden)
  it('Adventskalender: vor dem Laden kein Geschenk, bereits geholter Tag aus der DB gilt', async () => {
    S.setSeasonalClock(() => new Date(2027, 11, 6));
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(b.player); // Kalender von b aus dem Speicher entfernen
    const before = b.inv.getItemAmount(191);
    rows = [{ day: 6 }];
    place(b, -2248.3875, 270.03024, 174.60744);
    expect(S.pressEAdvent(b)).toBe(true);
    S.pressEAdvent(b); // zweites E während des Ladens: kein zweiter Ladevorgang, kein Geschenk
    expect(notes(2).at(-1)).toBe('Dein Kalender wird noch geladen – versuche es gleich noch einmal.');
    expect(sql.filter((s) => s.q.includes('FROM `character_christmas`'))).toHaveLength(1);
    expect(b.inv.getItemAmount(191)).toBe(before);
    await vi.advanceTimersByTimeAsync(0);
    S.pressEAdvent(b);
    expect(notes(2).at(-1)).toBe('Du hast bereits ein Geschenk bekommen!');
    expect(b.inv.getItemAmount(191)).toBe(before);
    expect(sql.filter((s) => s.q.startsWith('INSERT IGNORE INTO `character_christmas`'))).toHaveLength(0);
  });

  it('Loot-Tabellen wie im Bestand', () => {
    const before = (id: number) => b.inv.getItemAmount(id);
    const n71 = before(71);
    S.pumpkinLoot(b, 70);
    expect(before(71)).toBe(n71 + 3);
    const n3 = JSON.stringify([...Array(300).keys()].map(before));
    S.pumpkinLoot(b, 3);
    expect(JSON.stringify([...Array(300).keys()].map(before))).toBe(n3);
    const t = before(121);
    S.boxLoot(b, true, 20);
    expect(before(121)).toBe(t + 15000);
    b.fractionId = 35;
    const w = before(192);
    S.presentLoot(b, true, 42, 0);
    expect(before(192)).toBe(w + 2);
    const r = before(93);
    S.presentLoot(b, false, 71, 0);
    expect(before(93)).toBe(r + 1);
  });
});

describe('Training', () => {
  it('Start, Abschluss (je 3 Übungen +5), Abbruch per E, Tod räumt auf', () => {
    T.setTrainingPoints([{ id: 1, pos: { x: 50, y: 50, z: 0 }, r: 0, anim: 'a', dict: 'd' }]);
    place(a, 50, 50.5, 0);
    Object.assign(a, { trainingProgress: 0, trainingGains: 0, trainingDay: '' });
    for (let i = 1; i <= 3; i++) {
      a.animation = false;
      expect(T.pressETraining(a)).toBe(true);
      expect(T.isTraining(a)).toBe(true);
      vi.advanceTimersByTime(180_000);
      expect(a.trainingLevel).toBe(i < 3 ? 100 : 105);
    }
    expect(notes(1)).toContain('Training abgeschlossen (2/3) – Trainings Level: 100%');
    expect(notes(1)).toContain('Dein neues Trainings Level: 105%');
    expect(sql.some((s) => s.q.includes('SET `trainingLevel` = ?, `training_progress` = ?'))).toBe(true);
    a.animation = false;
    T.pressETraining(a);
    expect(T.cancelTrainingByKey(a)).toBe(true);
    expect(notes(1)).toContain('Du hast das Training abgebrochen!');
    a.animation = false;
    T.pressETraining(a);
    a.dead = true;
    vi.advanceTimersByTime(1000);
    expect(T.isTraining(a)).toBe(false);
    a.dead = false;
    a.animation = false;
    a.trainingLevel = 125;
    T.pressETraining(a);
    expect(notes(1)).toContain('Du bist bereits voll Trainiert!');
  });
  it('TRAIN2: Beginn kostet 1 % Essen/Trinken; höchstens 3 Erhöhungen je Tag, neuer Tag zählt neu', () => {
    T.setTrainingPoints([{ id: 1, pos: { x: 50, y: 50, z: 0 }, r: 0, anim: 'a', dict: 'd' }]);
    place(a, 50, 50.5, 0);
    Object.assign(a, { trainingLevel: 100, trainingProgress: 0, trainingGains: 0, trainingDay: '', foodLevel: 50, thirstLevel: 40 });
    const train = () => {
      a.animation = false;
      T.pressETraining(a);
      vi.advanceTimersByTime(180_000);
    };
    train();
    expect([a.foodLevel, a.thirstLevel]).toEqual([49, 39]);
    for (let i = 0; i < 8; i++) train();
    expect(a.trainingLevel).toBe(115);
    expect(a.trainingGains).toBe(3);
    for (let i = 0; i < 3; i++) train();
    expect(a.trainingLevel).toBe(115);
    expect(notes(1)).toContain('Training abgeschlossen – heute bringt dir weiteres Training keine Punkte mehr.');
    a.trainingDay = '2000-01-01';
    for (let i = 0; i < 3; i++) train();
    expect(a.trainingLevel).toBe(120);
    expect(a.trainingGains).toBe(1);
  });
  it('TRAIN2: Beginn senkt Essen unter 10 % → −10', () => {
    T.setTrainingPoints([{ id: 1, pos: { x: 50, y: 50, z: 0 }, r: 0, anim: 'a', dict: 'd' }]);
    place(a, 50, 50.5, 0);
    Object.assign(a, { trainingLevel: 110, foodLevel: 10, thirstLevel: 50 });
    a.animation = false;
    T.pressETraining(a);
    expect(a.trainingLevel).toBe(100);
    T.cancelTrainingByKey(a);
  });
});

describe('Schnelltasten , und . (PLY-06, BUG-130)', () => {
  it('verbraucht genau ein Item erst bei Erfolg; ohne Item nichts; in der Arena ohne Item', async () => {
    const K = await import('../src/server/keypress/special');
    (await import('../src/server/inventory/catalog')).setItemCatalog([
      { itemID: 1, name: 'Erste Hilfe Kasten', type_id: 5, weight: 0.1 },
      { itemID: 10, name: 'Weste', type_id: 5, weight: 0.1 },
      { itemID: 201, name: 'Dienstweste', type_id: 5, weight: 0.1 },
    ]);
    a.duty = true;
    a.inv.addItem(1, 2);
    K.quickUseForTests(a, 'heal');
    expect(a.inv.getItemAmount(1)).toBe(2);
    vi.advanceTimersByTime(3000);
    expect(a.inv.getItemAmount(1)).toBe(1);
    expect(to(1, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    a.itemUse = false;
    K.quickUseForTests(a, 'vest');
    vi.advanceTimersByTime(5000);
    expect(armor.get(1)).toBe(0);
    a.inv.addItem(10, 1);
    K.quickUseForTests(a, 'vest');
    vi.advanceTimersByTime(5000);
    expect(armor.get(1)).toBe(100);
    expect(a.inv.getItemAmount(10)).toBe(0);
    a.duty = false;
    a.inPaintball = true;
    armor.set(1, 0);
    K.quickUseForTests(a, 'vest');
    vi.advanceTimersByTime(5000);
    expect(armor.get(1)).toBe(100);
    a.inPaintball = false;
  });
});
