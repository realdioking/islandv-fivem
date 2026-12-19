import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** JUMPVEH am Client: einfrieren → versetzen → Kollision abwarten → aufsetzen → freigeben. Server-Teil: tests/world.test.ts */
const calls: string[] = [];
let trailer = false;
let seat = 1;
let collisionAfter = 0;
let clock = 0;
Object.assign(globalThis, {
  onNet: () => undefined,
  emit: (n: string) => calls.push(`emit ${n}`),
  PlayerPedId: () => 1,
  GetVehiclePedIsIn: () => 50,
  NetworkGetNetworkIdFromEntity: () => 7,
  GetPedInVehicleSeat: () => seat,
  IsVehicleAttachedToTrailer: () => trailer,
  DoesEntityExist: () => true,
  GetEntityHeading: () => 33,
  GetGameTimer: () => (clock += 1000),
  DoScreenFadeOut: () => calls.push('out'),
  DoScreenFadeIn: () => calls.push('in'),
  SetEntityVelocity: () => undefined,
  FreezeEntityPosition: (_e: number, on: boolean) => calls.push(`freeze ${on}`),
  RequestCollisionAtCoord: () => undefined,
  SetEntityCoordsNoOffset: (_e: number, x: number, y: number, z: number) => calls.push(`pos ${x} ${y} ${z}`),
  SetEntityRotation: (_e: number, _x: number, _y: number, r: number) => calls.push(`rot ${r}`),
  HasCollisionLoadedAroundEntity: () => collisionAfter-- <= 0,
  SetVehicleOnGroundProperly: () => calls.push('ground'),
  SetGameplayCamRelativeHeading: () => undefined,
});

let J: typeof import('../../src/client/modules/vehicle-jump');
beforeAll(async () => {
  J = await import('../../src/client/modules/vehicle-jump');
});
beforeEach(() => {
  calls.length = 0;
  trailer = false;
  seat = 1;
  collisionAfter = 0;
});

describe('jumpWithVehicle', () => {
  it('Reihenfolge und Ankunftsrichtung', async () => {
    collisionAfter = 2;
    expect(await J.jumpWithVehicle(7, 1, 2, 3, 90)).toBe(true);
    expect(calls).toEqual(['out', 'freeze true', 'pos 1 2 3', 'rot 90', 'ground', 'freeze false', 'in']);
  });
  it('ohne Richtung bleibt die Fahrtrichtung', async () => {
    await J.jumpWithVehicle(7, 1, 2, 3, null);
    expect(calls).toContain('rot 33');
  });
  it('lädt die Kollision nie, wird das Fahrzeug trotzdem wieder freigegeben', async () => {
    collisionAfter = 1e9;
    await J.jumpWithVehicle(7, 1, 2, 3, null);
    expect(calls.slice(-2)).toEqual(['freeze false', 'in']);
  });
  it('Anhänger, Beifahrer und falsches Fahrzeug: nichts bewegen', async () => {
    trailer = true;
    expect(await J.jumpWithVehicle(7, 1, 2, 3, null)).toBe(false);
    expect(calls).toEqual(['emit notification_send']);
    trailer = false;
    seat = 2;
    expect(await J.jumpWithVehicle(7, 1, 2, 3, null)).toBe(false);
    seat = 1;
    expect(await J.jumpWithVehicle(8, 1, 2, 3, null)).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
