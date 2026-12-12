import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** PLY-04 Animationsfenster, Slots, Laufstile (AnimationEvent.cs, PressNumpad.cs) – SEC-92, BUG-134. */
const emitted: { name: string; args: unknown[] }[] = [];
const sql: { q: string; p: readonly unknown[] }[] = [];
const shared = new Map<string, unknown>();
let weapon = 0xa2719263;
let vehicle = 0;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, _t: unknown, ...args: unknown[]) => emitted.push({ name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHealth: () => 200,
  GetSelectedPedWeapon: () => weapon,
  GetVehiclePedIsIn: () => vehicle,
  Player: () => ({ state: { set: (k: string, v: unknown) => shared.set(k, v), get: (k: string) => shared.get(k) } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    return [];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let A: typeof import('../src/server/character/animation-menu');
let a: Ch;
let p: import('../src/server/core/player').IvPlayer;
const plays = () => emitted.filter((e) => e.name === 'iv:anim:play').map((e) => e.args.slice(0, 3).join('/'));
const ANIMS = [
  { id: 1, displayName: 'Umarmung', animDict: 'mp_ped_interaction', animName: 'hugs_guy_a', animFlag: 49, typeName: 'Geste', isPlayerAnim: true },
  { id: 2, displayName: 'Küssen weiblich', animDict: 'mp_ped_interaction', animName: 'kisses_guy_b', animFlag: 1, typeName: 'Geste', isPlayerAnim: true },
  { id: 80, displayName: 'Platzhalter', animDict: 'dasdad', animName: 'qweqwe', animFlag: 1, typeName: 'Geste', isPlayerAnim: true },
  { id: 281, displayName: 'Hund - Mops - Sitzen', animDict: 'creatures@pug@amb', animName: 'idle_a', animFlag: 47, typeName: 'Sonstige', isPlayerAnim: false },
];
const WALKS = [
  { id: 1, displayName: 'Verletzt', movementClipset: 'move_injured_generic' },
  { id: 38, displayName: 'Normal', movementClipset: 'remove' },
];

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  A = await import('../src/server/character/animation-menu');
  A.setAnimationData(ANIMS, WALKS);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  p = players.get(5);
  p.accountId = 50;
  a = new chars.Character(p, 50, 500);
  a.loaded = true;
  chars.characters.set(50, a);
});
beforeEach(() => {
  emitted.length = 0;
  sql.length = 0;
  shared.clear();
  p?.setShared('drunk', false);
  weapon = 0xa2719263;
  vehicle = 0;
  a.animationSlots = [1, 0, 0, 0, 2, 0, 0, 0, 1];
  a.pedId = 0;
  a.dead = a.cuffed = a.policeCuffed = a.isFishing = a.itemUse = false;
  a.animation = false;
});

describe('Slots', () => {
  it('Slotdaten wie sendNewKeybinds; doppelte Animation in beiden Slots benannt (A-13)', () => {
    const s = JSON.parse(A.slotsJson(a)) as { displayName: string; keybind: number }[];
    expect(s).toHaveLength(9);
    expect(s[0]).toEqual({ displayName: 'Umarmung', keybind: 1 });
    expect(s[1]!.displayName).toBe(' ');
    expect(s[8]!.displayName).toBe('Umarmung');
  });
  it('Slot 1 und Slot 5 spielen (A-03), Sperren: Waffe, Fahrzeug, tot, gefesselt, Angeln, Item, leer', () => {
    expect(A.playSlot(p, a, 1)).toBe(true);
    expect(A.playSlot(p, a, 5)).toBe(true);
    expect(plays()).toEqual(['mp_ped_interaction/hugs_guy_a/49', 'mp_ped_interaction/kisses_guy_b/1']);
    expect(A.playSlot(p, a, 2)).toBe(false);
    expect(A.playSlot(p, a, 10)).toBe(false);
    weapon = 123;
    expect(A.playSlot(p, a, 1)).toBe(false);
    weapon = 0xa2719263;
    vehicle = 9;
    expect(A.playSlot(p, a, 1)).toBe(false);
    vehicle = 0;
    for (const k of ['dead', 'cuffed', 'policeCuffed', 'isFishing', 'itemUse'] as const) {
      a[k] = true;
      expect(A.playSlot(p, a, 1)).toBe(false);
      a[k] = false;
    }
  });
  it('Belegen: nur Slot 1–9 und freigegebene IDs (A-04/A-05), parametrisiert', async () => {
    expect(await A.bindSlot(p, a, 2, 2)).toBe(true);
    expect(a.animationSlots[1]).toBe(2);
    const up = sql.find((s) => s.q.includes('UPDATE `characters` SET `anim2`'))!;
    expect(up.p).toEqual([2, 500]);
    expect(emitted.some((e) => e.name === 'animation_updateKeybinds')).toBe(true);
    expect(await A.bindSlot(p, a, 0, 2)).toBe(false);
    expect(await A.bindSlot(p, a, 10, 2)).toBe(false);
    expect(await A.bindSlot(p, a, 3, 80)).toBe(false); // Platzhalter
    expect(await A.bindSlot(p, a, 3, 281)).toBe(false); // Tier-Animation für Menschen
    expect(await A.bindSlot(p, a, 3, 999)).toBe(false);
    expect(sql.filter((s) => s.q.startsWith('UPDATE'))).toHaveLength(1);
  });
});

describe('Liste', () => {
  it('SEC-92 A-01: nur Einträge der Liste, passend zum Ped', () => {
    expect(A.playFromList(p, a, 'mp_ped_interaction', 'hugs_guy_a', 49)).toBe(true);
    expect(A.playFromList(p, a, 'mp_ped_interaction', 'hugs_guy_a', 1)).toBe(false); // anderes Flag
    expect(A.playFromList(p, a, 'random@arrests', 'idle', 49)).toBe(false);
    expect(A.playFromList(p, a, 'dasdad', 'qweqwe', 1)).toBe(false);
    expect(A.playFromList(p, a, 'creatures@pug@amb', 'idle_a', 47)).toBe(false);
    a.pedId = 3;
    expect(A.playFromList(p, a, 'creatures@pug@amb', 'idle_a', 47)).toBe(true);
    a.cuffed = true;
    expect(A.playFromList(p, a, 'creatures@pug@amb', 'idle_a', 47)).toBe(false);
  });
});

describe('Laufstile', () => {
  it('SEC-92 A-06: nur Liste oder none, nicht betrunken; gespeichert (V013)', async () => {
    a.walkingStyle = 'none';
    expect(await A.setWalkingStyle(p, a, 'move_injured_generic')).toBe(true);
    expect(shared.get('walkingStyle')).toBe('move_injured_generic');
    expect(sql.find((s) => s.q.includes('SET `walkingStyle`'))!.p).toEqual(['move_injured_generic', 500]);
    expect(A.savedWalkingStyle(a)).toBe('move_injured_generic');
    expect(await A.setWalkingStyle(p, a, 'none')).toBe(true);
    expect(sql.filter((s) => s.q.includes('SET `walkingStyle`')).at(-1)!.p).toEqual([null, 500]);
    expect(await A.setWalkingStyle(p, a, 'remove')).toBe(false);
    expect(await A.setWalkingStyle(p, a, 'random@clip')).toBe(false);
    p.setShared('drunk', true);
    expect(await A.setWalkingStyle(p, a, 'move_injured_generic')).toBe(false);
  });
  it('gespeicherter Laufstil, der nicht mehr in der Liste steht, gilt als none', () => {
    a.walkingStyle = 'move_m@gibtsnicht';
    expect(A.savedWalkingStyle(a)).toBe('none');
  });
});

describe('Ausnüchtern (checkDrunkPlayers)', () => {
  it('−0,1 je Durchlauf; unter 0,6 Ende mit gespeichertem Laufstil; ab 4,0 Erbrechen', async () => {
    const { soberUp } = await import('../src/server/character/drunk');
    a.walkingStyle = 'move_injured_generic';
    p.setShared('drunk', true);
    a.drunkLevel = 4.2;
    soberUp(a);
    expect(a.drunkLevel).toBeCloseTo(4.1);
    expect(plays()).toEqual(['missheistfbi3b_ig8_2/cpr_to_cower_victim/10']);
    a.itemUse = false;
    a.drunkLevel = 0.65;
    soberUp(a);
    expect(a.drunkLevel).toBe(0);
    expect(p.serverShared('drunk')).toBe(false);
    expect(shared.get('walkingStyle')).toBe('move_injured_generic');
    expect(emitted.some((e) => e.name === 'player_undrunk')).toBe(true);
  });
});

describe('Stop', () => {
  it('menu_Anim_StopAnim: nicht beim Angeln, nicht tot/im Fahrzeug', () => {
    A.playSlot(p, a, 1);
    a.isFishing = true;
    A.stopSlotAnimation(p, a);
    expect(a.animation).toBe(true);
    a.isFishing = false;
    vehicle = 4;
    A.stopSlotAnimation(p, a);
    expect(a.animation).toBe(true);
    vehicle = 0;
    A.stopSlotAnimation(p, a);
    expect(a.animation).toBe(false);
  });
});

describe('Laden', () => {
  it('Listen-Abfragen (für die SQL-Prüfung); leere DB ergibt leere Listen', async () => {
    await A.loadAnimations((await import('../src/server/core/db')).db());
    expect(sql.some((s) => s.q.includes('FROM `animation_list` INNER JOIN `animation_type`'))).toBe(true);
    expect(sql.some((s) => s.q.includes('FROM `walkingstylelist`'))).toBe(true);
    A.setAnimationData(ANIMS, WALKS);
  });
});
