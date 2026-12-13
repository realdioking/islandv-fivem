import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** Betreiberwunsch 13.12.2026 (nächster Geldautomat): genau ein grüner Dollar-Blip am nächstgelegenen Automaten. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const alive = new Set<number>();
const created: { id: number; x: number; y: number; z: number }[] = [];
const moved: { id: number; x: number; y: number }[] = [];
const props = new Map<number, Record<string, unknown>>();
let next = 1;
let pos: [number, number, number] = [0, 0, 0];
let hidden = false;
let visibilityListener: (() => void) | null = null;

vi.mock('../../src/client/modules/world', () => ({
  isCategoryHidden: (cat: string) => cat === 'atm' && hidden,
  onBlipVisibilityChange: (fn: () => void) => {
    visibilityListener = fn;
  },
}));

const set = (b: number, k: string, v: unknown) => props.set(b, { ...(props.get(b) ?? {}), [k]: v });
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: () => undefined,
  PlayerPedId: () => 1,
  GetEntityCoords: () => pos,
  AddBlipForCoord: (x: number, y: number, z: number) => {
    const id = next++;
    alive.add(id);
    created.push({ id, x, y, z });
    return id;
  },
  SetBlipCoords: (id: number, x: number, y: number) => moved.push({ id, x, y }),
  SetBlipSprite: (b: number, v: number) => set(b, 'sprite', v),
  SetBlipColour: (b: number, v: number) => set(b, 'color', v),
  SetBlipScale: (b: number, v: number) => set(b, 'scale', v),
  SetBlipAsShortRange: (b: number, v: boolean) => set(b, 'short', v),
  BeginTextCommandSetBlipName: () => undefined,
  AddTextComponentSubstringPlayerName: (t: string) => set(next - 1, 'name', t),
  EndTextCommandSetBlipName: () => undefined,
  DoesBlipExist: (b: number) => alive.has(b),
  RemoveBlip: (b: number) => alive.delete(b),
});

const fire = async (n: string, ...a: unknown[]) => {
  for (const f of handlers.get(n) ?? []) f(...a);
  await Promise.resolve();
  await Promise.resolve();
};
const LIST = JSON.stringify([
  [100, 0, 30],
  [0, 500, 20],
  [-800, -800, 10],
]);

let E: typeof import('../../src/client/modules/economy');
beforeAll(async () => {
  vi.useFakeTimers();
  E = await import('../../src/client/modules/economy');
  E.initEconomy();
});
beforeEach(() => {
  E.clearAtmBlip();
  created.length = 0;
  moved.length = 0;
  hidden = false;
  pos = [0, 0, 0];
});

describe('Nächster Geldautomat (Client)', () => {
  it('nearestAtmIndex nach 2D-Distanz (Höhe zählt nicht), leere Liste → -1', () => {
    const list = [
      [10, 0, 500],
      [0, 20, 0],
    ] as const;
    expect(E.nearestAtmIndex(list, 0, 0)).toBe(0);
    expect(E.nearestAtmIndex(list, 0, 18)).toBe(1);
    expect(E.nearestAtmIndex([], 0, 0)).toBe(-1);
  });

  it('parseAtmList verwirft Ungültiges', () => {
    expect(E.parseAtmList('[[1,2,3],[1,2],["a",1,2],null,[4,5,6]]')).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    expect(E.parseAtmList('kein json')).toEqual([]);
    expect(E.parseAtmList('{"x":1}')).toEqual([]);
  });

  it('legt genau einen grünen Dollar-Blip am nächsten Automaten an', async () => {
    await fire('atm_blipList', true, LIST);
    expect(created).toHaveLength(1);
    const b = created[0]!;
    expect([b.x, b.y, b.z]).toEqual([100, 0, 30]);
    expect(props.get(b.id)).toMatchObject({ sprite: 108, color: 2, scale: 0.8, short: true, name: 'Geldautomat' });
  });

  it('setzt den Blip um statt neu anzulegen, wenn ein anderer Automat näher ist (Prüfung alle 3 s)', async () => {
    await fire('atm_blipList', true, LIST);
    const id = created[0]!.id;
    pos = [0, 450, 0];
    vi.advanceTimersByTime(E.ATM_BLIP_INTERVAL_MS - 1);
    expect(moved).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(moved).toEqual([{ id, x: 0, y: 500 }]);
    // gleicher nächster Automat → kein erneutes Umsetzen
    vi.advanceTimersByTime(E.ATM_BLIP_INTERVAL_MS * 3);
    expect(moved).toHaveLength(1);
    expect(created).toHaveLength(1);
    expect(alive.has(id)).toBe(true);
  });

  it('erneute Liste (z. B. neuer Charakter) erzeugt keinen zweiten Blip und kein zweites Intervall', async () => {
    await fire('atm_blipList', true, LIST);
    await fire('atm_blipList', true, LIST);
    expect(created).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('Serverschalter aus bzw. Login/Charakterwechsel: Blip weg, Intervall gestoppt', async () => {
    await fire('atm_blipList', true, LIST);
    const id = created[0]!.id;
    await fire('atm_blipList', false, '[]');
    expect(alive.has(id)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    await fire('atm_blipList', true, LIST);
    const id2 = created[1]!.id;
    await fire('iv:auth:loggedIn');
    expect(alive.has(id2)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(E.ATM_BLIP_INTERVAL_MS * 2);
    expect(created).toHaveLength(2);
  });

  it('Spieleroption (Handy → Blips → Nächster Geldautomat) blendet aus und wieder ein', async () => {
    await fire('atm_blipList', true, LIST);
    const id = created[0]!.id;
    hidden = true;
    visibilityListener!();
    expect(alive.has(id)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    hidden = false;
    visibilityListener!();
    expect(created).toHaveLength(2);
    expect(alive.has(created[1]!.id)).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
  });
});
