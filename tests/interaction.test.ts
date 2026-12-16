import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-05 X-Menü: Personen-Aktionen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const health = new Map<number, number>();
const bucket = new Map<string, number>();
const headings = new Map<number, number>();
let clock = Date.now();

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerPing: () => 30,
  GetEntityHealth: (ped: number) => health.get(ped) ?? 200,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: (ped: number) => headings.get(ped) ?? 0,
  SetEntityHeading: () => undefined,
  GetPlayerRoutingBucket: (src: string) => bucket.get(String(src)) ?? 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  RemoveWeaponFromPed: () => undefined,
  RemoveAllPedWeapons: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetSelectedPedWeapon: () => hashOf('WEAPON_PISTOL'),
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  NetworkGetEntityOwner: (e: number) => e,
  CancelEvent: () => undefined,
  CreateObjectNoOffset: () => 500,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DeleteEntity: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let interactionRows: Row[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('fraction_interaction') ? interactionRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Opfer
let b: Ch; // Täter / Medic
let I: typeof import('../src/server/interaction');
let carry: typeof import('../src/server/interaction/carry');
let docs: typeof import('../src/server/interaction/documents');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
const sql = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1 },
    { itemID: 7, name: 'Defibrilator', type_id: 6, weight: 1 },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 50, name: 'Kabelbinder', type_id: 6, weight: 0.1 },
    { itemID: 203, name: 'Sack', type_id: 6, weight: 0.2 },
  ]);
  I = await import('../src/server/interaction');
  carry = await import('../src/server/interaction/carry');
  docs = await import('../src/server/interaction/documents');
  (await import('../src/server/keypress')).registerKeypress();
  I.registerInteraction();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});
beforeEach(() => {
  clock += 60_000;
  vi.useFakeTimers({ now: clock });
  emitted.length = 0;
  executed.length = 0;
  headings.clear();
  carry.clearCarrying();
  for (const c of [a, b]) {
    Object.assign(c, {
      dead: false, respawn: false, smgKnockdown: false, fractionId: 0, fracRank: 0, duty: false, specialduty: false, moneyHand: 0,
      cuffed: false, policeCuffed: false, isRagdolled: false, sack: false, civildutyActive: false, itemUse: false,
    });
    c.inv.removeItems();
  }
  // Anna (Ziel) bei y=0 blickt nach Norden (+y); Ben steht 1 m südlich = hinter ihr
  coords.set('1', [100, 0, 30]);
  coords.set('2', [100, -1, 30]);
});
afterEach(() => vi.useRealTimers());

const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

describe('Festnehmen', () => {
  it('Blickrichtung: hinten/seitlich ja, vorne nein, auch bei Blick nach Osten (BUG-43)', () => {
    expect(I.isBehind({ x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 0 }, 0)).toBe(true);
    expect(I.isBehind({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, 0)).toBe(false);
    // Heading 270 = Blick nach Osten (+x): hinten ist Westen
    expect(I.isBehind({ x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 270)).toBe(true);
    expect(I.isBehind({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 270)).toBe(false);
  });
  it('Zivilist braucht Kabelbinder und verbraucht ihn', () => {
    I.cuff(b, a);
    expect(a.cuffed).toBe(false);
    expect(notes(2).at(-1)!.text).toContain('Kabelbinder');
    b.inv.addItem(50, 1);
    I.cuff(b, a);
    expect(a.cuffed).toBe(true);
    expect(b.inv.getItemAmount(50)).toBe(0);
    expect(to(1, 'player_setCuffed').at(-1)!.args).toEqual([true]);
  });
  it('15.12.2026: erst Festnahme-Animation, Gefesselt-Haltung erst danach (nicht im selben Moment)', () => {
    b.fractionId = 2;
    I.cuff(b, a);
    const anims = () => to(1, 'iv:anim:play').map((e) => `${e.args[0]}/${e.args[1]}`);
    expect(anims().at(-1)).toBe('mp_arrest_paired/crook_p2_back_right');
    expect(anims()).not.toContain('mp_arresting/idle');
    vi.advanceTimersByTime(4000);
    expect(anims().at(-1)).toBe('mp_arresting/idle');
    // inzwischen gelöst → keine Haltung
    I.cuff(b, a);
    const n = anims().length;
    coords.set('2', [100, -1, 30]);
    I.cuff(b, a);
    I.cuff(b, a);
    vi.advanceTimersByTime(4000);
    expect(anims().slice(n)).not.toContain('mp_arresting/idle');
  });
  it('Staat fesselt ohne Item (policeCuffed) und beendet den SMG-Knockdown', () => {
    b.fractionId = 2;
    a.smgKnockdown = true;
    I.cuff(b, a);
    expect(a.policeCuffed).toBe(true);
    expect(a.smgKnockdown).toBe(false);
    expect(to(1, 'player_setSmgKnockdown').length).toBe(1);
  });
  it('von vorne wird abgelehnt, erneutes Fesseln befreit', () => {
    b.fractionId = 2;
    coords.set('2', [100, 1, 30]);
    I.cuff(b, a);
    expect(a.policeCuffed).toBe(false);
    coords.set('2', [100, -1, 30]);
    I.cuff(b, a);
    I.cuff(b, a);
    expect(a.policeCuffed).toBe(false);
    expect(to(1, 'player_setCuffed').at(-1)!.args).toEqual([false]);
  });
  it('zu weit weg oder tot: nichts', () => {
    b.fractionId = 2;
    coords.set('2', [100, -3, 30]);
    I.cuff(b, a);
    coords.set('2', [100, -1, 30]);
    a.dead = true;
    I.cuff(b, a);
    expect(a.policeCuffed).toBe(false);
  });
  it('Gesamtprüfung 13.12.2026: gleiche Koordinaten, andere Dimension (Hausinterior) → nichts', () => {
    b.fractionId = 2;
    bucket.set('1', 1005);
    try {
      I.cuff(b, a);
      expect(a.policeCuffed).toBe(false);
      bucket.set('2', 1005);
      I.cuff(b, a);
      expect(a.policeCuffed).toBe(true);
    } finally {
      bucket.delete('1');
      bucket.delete('2');
    }
  });
});

describe('Geld geben (SEC-36)', () => {
  it('nur mit Erwartung, positiven Beträgen und genug Bargeld', async () => {
    b.moneyHand = 500;
    await call('giveMoney_sendMoney', 2, 100, a.accountId);
    expect(a.moneyHand).toBe(0); // ohne vorheriges Menü abgelehnt
    I.openGiveMoney(b, a);
    expect(to(2, 'hud_show').at(-1)!.args).toEqual(['GiveMoney', a.accountId]);
    await call('giveMoney_sendMoney', 2, -100, a.accountId);
    expect(a.moneyHand).toBe(0);
    expect(b.moneyHand).toBe(500);
    I.giveMoney(b, a, 600);
    expect(notes(2).at(-1)!.text).toContain('nicht genug');
    I.giveMoney(b, a, 120.555);
    expect(b.moneyHand).toBe(379); // 120,555 → 121 $ (Phase 3)
    expect(a.moneyHand).toBe(121);
  });
  it('Entfernung > 3 m', () => {
    b.moneyHand = 50;
    coords.set('2', [100, -4, 30]);
    I.giveMoney(b, a, 10);
    expect(b.moneyHand).toBe(50);
  });
});

describe('Tragen', () => {
  it('nur liegende, gefesselte oder ausgeknockte Personen; nicht im Koma', () => {
    carry.startCarry(b, a);
    expect(carry.carriedBy(b.accountId)).toBeUndefined();
    a.dead = true;
    a.respawn = true;
    carry.startCarry(b, a);
    expect(notes(2).at(-1)!.text).toContain('Koma');
    a.respawn = false;
    carry.startCarry(b, a);
    expect(carry.carriedBy(b.accountId)).toBe(a.accountId);
    expect(to(1, 'player_carried_start').length).toBe(1);
  });
  it('E setzt ab, bevor andere E-Aktionen laufen', async () => {
    a.cuffed = true;
    carry.startCarry(b, a);
    const { pressE } = await import('../src/server/keypress/press-e');
    await pressE(b.player, b);
    expect(carry.carriedBy(b.accountId)).toBeUndefined();
    expect(to(1, 'player_carried_stop').length).toBe(1);
    expect(notes(1).at(-1)!.text).toContain('abgesetzt');
  });
  it('Getragener wird nicht doppelt getragen; Tod des Trägers setzt ab', async () => {
    a.smgKnockdown = true;
    carry.startCarry(b, a);
    const chars = await import('../src/server/character/character');
    const p3 = (await import('../src/server/core/player')).players.get(3);
    p3.accountId = 30;
    const c3 = new chars.Character(p3, 30, 300);
    coords.set('3', [100, 0.5, 30]);
    carry.startCarry(c3, a);
    expect(notes(3).at(-1)!.text).toContain('bereits getragen');
    carry.stopCarryOnDeath(b);
    expect(carry.carrierOf(a.accountId)).toBeUndefined();
  });
});

describe('Ausweise', () => {
  it('Dienstausweis im Dienst, sonst Personalausweis; Lizenzen anonym im Dienst', () => {
    b.fractionId = 2;
    b.fracRank = 11;
    b.duty = true;
    b.dienstnummer = 'PD-7';
    I.showPersonalId(b, a);
    const duty = to(1, 'hud_show').at(-1)!.args;
    expect(duty[0]).toBe('DutyID');
    expect(JSON.parse(String(duty[1]))).toEqual({ name: 'San Andreas Police Department', id: 'PD-7', rank: 'Deputy Chief', clearance: 'Sicherheitsfreigabe C' });
    I.showLicense(b, a);
    expect(JSON.parse(String(to(1, 'hud_show').at(-1)!.args[1])).name).toBe('Unbekannt');
    b.duty = false;
    I.showPersonalId(b, a);
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('PersonalID');
  });
  it('Personalausweis (15.12.2026): Einreise- und Geburtsdatum als TT.MM.JJJJ', () => {
    const was = [b.createdDate, b.birthDate, b.civildutyActive];
    b.civildutyActive = false;
    b.createdDate = '2026-12-15 16:40:00';
    b.birthDate = '27.08.2007';
    expect(JSON.parse(docs.personalIdJson(b))).toMatchObject({ enterDate: '15.12.2026', birthDate: '27.08.2007' });
    [b.createdDate, b.birthDate, b.civildutyActive] = was as [string, string, boolean];
  });
  it('Personalausweis (15.12.2026): Unterschrift mit Vor- und Nachname', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('ui/src/components/hud/PersonalID.vue', 'utf8');
    expect(src).toContain('<div class="ausweis_unterschrift text-center">{{ signature }}</div>');
    expect(src).not.toMatch(/parts\.slice\(1\)/);
  });
  it('IDCOPY (16.12.2026): Name nur beim fremden Personalausweis zum Kopieren markiert', async () => {
    expect(JSON.parse(docs.personalIdJson(b)).copyName).toBeUndefined();
    expect(JSON.parse(docs.personalIdJson(b, true)).copyName).toBe(true);
    b.duty = false;
    I.showPersonalId(b, a);
    expect(JSON.parse(String(to(1, 'hud_show').at(-1)!.args[1])).copyName).toBe(true);
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('ui/src/components/hud/PersonalID.vue', 'utf8');
    expect(src).toContain('if (this.personalID.copyName && this.personalID.name) copyText(');
  });
  it('Zivildienst: Tarndaten bleiben gleich, kein Dienstausweis', () => {
    b.civildutyActive = true;
    const one = docs.personalIdJson(b);
    expect(docs.personalIdJson(b)).toBe(one);
    expect(docs.dutyIdJson(b)).toBe('');
    expect(docs.rankName(7, 3)).toBe('Coporal');
    expect(docs.clearance(1, 9)).toBe('');
  });
});

describe('Sack und Tattoo', () => {
  it('Sack braucht Item 203 und nur Zivil/Gruppierung', () => {
    b.fractionId = 2;
    b.inv.addItem(203, 1);
    I.bagOnHead(b, a);
    expect(a.sack).toBe(false);
    b.fractionId = 0;
    I.bagOnHead(b, a);
    expect(a.sack).toBe(true);
    expect(b.inv.getItemAmount(203)).toBe(0);
    I.bagOnHead(b, a);
    expect(a.sack).toBe(false);
    expect(to(1, 'hud_close').at(-1)!.args).toEqual(['Blackout']);
  });
  it('Tattooentfernung: Angebot nur an der Klinik, kostet 25.000$', async () => {
    b.fractionId = 1;
    b.fracRank = 3;
    I.offerTattooRemoval(b, a);
    expect(to(1, 'hud_show').length).toBe(0);
    coords.set('2', [-450.6, -322.3, 34.9]);
    coords.set('1', [-450.6, -321.5, 34.9]);
    I.offerTattooRemoval(b, a);
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('YesNo');
    a.moneyHand = 30000;
    await call('yesNo_removeTattoo', 1, -1, 1);
    expect(a.moneyHand).toBe(5000);
    expect(sql('character_decorations').length).toBe(1);
  });
});
