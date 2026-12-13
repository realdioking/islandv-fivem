import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HAND_PROP_ANIM_GRACE_MS, HAND_PROP_CHECK_MS, HAND_PROPS, handPropRemoveReason, type HandPropPedState } from '../../src/shared/hand-props';

/**
 * Handy/Tablet in der Hand beim Öffnen (Betreiberwunsch 13.12.2026): Objekt passend zur Animation, vernetzt, ohne Leak
 * und ohne Dauer-Tick; entfernt bei Schließen, Animationswechsel/-stopp, Tod, Fesseln, Ragdoll, Einsteigen, Ped-Wechsel.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const remote: { name: string; args: unknown[] }[] = [];
const alive = new Set<number>();
const attached: { obj: number; bone: number; off: number[] }[] = [];
let nextObj = 100;
let now = 0;
let ped = 1;
let modelLoaded = true;
const pedState = { dead: false, cuffed: false, ragdoll: false, vehicle: false, anim: '' };

Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  GetCurrentResourceName: () => 'islandv',
  PlayerPedId: () => ped,
  GetGameTimer: () => now,
  GetHashKey: (s: string) => s.length,
  RequestModel: () => undefined,
  HasModelLoaded: () => modelLoaded,
  SetModelAsNoLongerNeeded: () => undefined,
  GetEntityCoords: () => [1, 2, 3],
  CreateObject: () => {
    const o = ++nextObj;
    alive.add(o);
    return o;
  },
  SetEntityCollision: () => undefined,
  GetPedBoneIndex: (_p: number, bone: number) => bone,
  AttachEntityToEntity: (obj: number, _p: number, bone: number, x: number, y: number, z: number) => attached.push({ obj, bone, off: [x, y, z] }),
  NetworkGetEntityIsNetworked: () => true,
  ObjToNet: (o: number) => o + 1000,
  DoesEntityExist: (o: number) => alive.has(o),
  DetachEntity: () => undefined,
  DeleteObject: (o: number) => alive.delete(o),
  IsEntityDead: () => pedState.dead,
  IsPedCuffed: () => pedState.cuffed,
  IsPedRagdoll: () => pedState.ragdoll,
  IsPedInAnyVehicle: () => pedState.vehicle,
  IsEntityPlayingAnim: (_p: number, dict: string, name: string) => pedState.anim === `${dict}/${name}`,
});

let M: typeof import('../../src/client/modules/hand-props');
beforeAll(async () => {
  vi.useFakeTimers();
  M = await import('../../src/client/modules/hand-props');
  M.initHandProps();
});
const fire = async (n: string, ...a: unknown[]) => {
  for (const h of handlers.get(n) ?? []) h(...a);
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const tick = async (ms: number) => {
  now += ms;
  await vi.advanceTimersByTimeAsync(ms);
};
const sent = (n: string) => remote.filter((r) => r.name === n);
const playing = (kind: 'phone' | 'tablet') => (pedState.anim = `${HAND_PROPS[kind].animDict}/${HAND_PROPS[kind].animName}`);

afterEach(async () => {
  await fire('iv:handprop:hide');
  Object.assign(pedState, { dead: false, cuffed: false, ragdoll: false, vehicle: false, anim: '' });
  ped = 1;
  modelLoaded = true;
  remote.length = 0;
  attached.length = 0;
});

describe('Hand-Objekt beim Öffnen', () => {
  it('Handy: vernetztes Objekt am Knochen, Netz-ID an den Server; Schließen löscht es und beendet die Überwachung', async () => {
    playing('phone');
    await fire('iv:handprop:show', 'phone');
    expect(M.heldHandProp()).toBe('phone');
    expect(attached).toHaveLength(1);
    expect(attached[0]!.bone).toBe(HAND_PROPS.phone.bone);
    const obj = attached[0]!.obj;
    expect(alive.has(obj)).toBe(true);
    expect(sent('iv:handprop:created')[0]!.args).toEqual(['phone', obj + 1000]);
    expect(vi.getTimerCount()).toBe(1); // nur die Überwachung, solange das Objekt gehalten wird
    await fire('iv:handprop:hide');
    expect(alive.has(obj)).toBe(false);
    expect(M.heldHandProp()).toBeNull();
    expect(sent('iv:handprop:removed')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0); // kein Dauer-Tick
  });

  it('erneutes Öffnen ersetzt das alte Objekt (keine Duplikate), unbekannte Art wird ignoriert', async () => {
    playing('tablet');
    await fire('iv:handprop:show', 'tablet');
    await fire('iv:handprop:show', 'tablet');
    const objs = attached.map((a) => a.obj);
    expect(objs).toHaveLength(2);
    expect(alive.has(objs[0]!)).toBe(false);
    expect(alive.has(objs[1]!)).toBe(true);
    expect(attached[1]!.bone).toBe(HAND_PROPS.tablet.bone);
    await fire('iv:handprop:show', 'koffer');
    expect(M.heldHandProp()).toBe('tablet');
  });

  it('Schließen während das Modell noch lädt: es entsteht kein Objekt (Generationszähler)', async () => {
    modelLoaded = false;
    playing('phone');
    const pending = M.showHandProp('phone');
    await fire('iv:handprop:hide');
    modelLoaded = true;
    await tick(10);
    await pending;
    expect(attached).toHaveLength(0);
    expect(M.heldHandProp()).toBeNull();
    expect(sent('iv:handprop:created')).toHaveLength(0);
  });

  it('kein Objekt, wenn tot, gefesselt oder im Fahrzeug geöffnet wird', async () => {
    pedState.vehicle = true;
    await fire('iv:handprop:show', 'phone');
    pedState.vehicle = false;
    pedState.dead = true;
    await fire('iv:handprop:show', 'phone');
    expect(attached).toHaveLength(0);
  });

  it.each([
    ['Tod', () => (pedState.dead = true)],
    ['Fesseln', () => (pedState.cuffed = true)],
    ['Ragdoll', () => (pedState.ragdoll = true)],
    ['Einsteigen', () => (pedState.vehicle = true)],
    ['Ped-Wechsel', () => (ped = 2)],
    ['Animation abgebrochen', () => (pedState.anim = '')],
  ])('Überwachung entfernt das Objekt bei %s', async (_name, change) => {
    playing('phone');
    await fire('iv:handprop:show', 'phone');
    const obj = attached[0]!.obj;
    await tick(HAND_PROP_CHECK_MS);
    expect(alive.has(obj)).toBe(true);
    change();
    await tick(HAND_PROP_ANIM_GRACE_MS);
    expect(alive.has(obj)).toBe(false);
    expect(M.heldHandProp()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('andere Animation oder Animationsstopp entfernt das Objekt sofort; die eigene Animation nicht', async () => {
    playing('phone');
    await fire('iv:handprop:show', 'phone');
    await fire('iv:anim:play', HAND_PROPS.phone.animDict, HAND_PROPS.phone.animName, 49, true);
    expect(M.heldHandProp()).toBe('phone');
    await fire('iv:anim:play', 'mp_arresting', 'idle', 49, true);
    expect(M.heldHandProp()).toBeNull();
    for (const ev of ['Client:StopAnim', 'Client:StopAnimInstant', 'Client:StopAnimSmooth']) {
      await fire('iv:handprop:show', 'phone');
      expect(M.heldHandProp()).toBe('phone');
      await fire(ev, 'a', 'b');
      expect(M.heldHandProp()).toBeNull();
    }
  });

  it('Ressourcenstopp räumt auf', async () => {
    playing('tablet');
    await fire('iv:handprop:show', 'tablet');
    const obj = attached[0]!.obj;
    await fire('onResourceStop', 'andere');
    expect(alive.has(obj)).toBe(true);
    await fire('onResourceStop', 'islandv');
    expect(alive.has(obj)).toBe(false);
  });
});

describe('Entscheidungsregel', () => {
  const base: HandPropPedState = { samePed: true, objectExists: true, dead: false, cuffed: false, ragdoll: false, inVehicle: false, playingAnim: true, sinceAttach: 0 };
  it('fehlende Animation erst nach der Ladetoleranz', () => {
    expect(handPropRemoveReason(base)).toBeNull();
    expect(handPropRemoveReason({ ...base, playingAnim: false, sinceAttach: HAND_PROP_ANIM_GRACE_MS - 1 })).toBeNull();
    expect(handPropRemoveReason({ ...base, playingAnim: false, sinceAttach: HAND_PROP_ANIM_GRACE_MS })).toBe('Animation beendet');
    expect(handPropRemoveReason({ ...base, objectExists: false })).toBe('Objekt fehlt');
  });
  it('Animationen der Tabelle sind genau die, die der Server beim Öffnen spielt', () => {
    const root = join(__dirname, '../../src/server');
    const phone = readFileSync(join(root, 'phone/apps.ts'), 'utf8');
    const laptop = readFileSync(join(root, 'laptop/core.ts'), 'utf8');
    expect(phone).toContain(`'${HAND_PROPS.phone.animDict}', '${HAND_PROPS.phone.animName}'`);
    expect(laptop).toContain(`'${HAND_PROPS.tablet.animDict}', '${HAND_PROPS.tablet.animName}'`);
    expect(phone).toContain("showHandProp(p, 'phone')");
    expect(laptop).toContain("showHandProp(p, 'tablet')");
  });
});
