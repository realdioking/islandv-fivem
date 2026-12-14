import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** RACE 13.12.2026: Client zeigt nur an – aktuelles und folgendes Tor, Fahrzeug im Countdown festhalten, HUD. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const remote: { name: string; args: unknown[] }[] = [];
const nui: { target: string; method: string; args: unknown[] }[] = [];
const checkpoints = new Map<number, unknown[]>();
const blips = new Set<number>();
const frozen = new Map<number, boolean>();
let next = 1;
let vehicle = 77;

Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  emit: () => undefined,
  SendNuiMessage: (json: string) => {
    const m = JSON.parse(json) as { type: string; target: string; method: string; args: unknown[] };
    if (m.type === 'call') nui.push({ target: m.target, method: m.method, args: m.args });
  },
  PlayerPedId: () => 1,
  GetVehiclePedIsIn: () => vehicle,
  FreezeEntityPosition: (e: number, v: boolean) => frozen.set(e, v),
  DoesEntityExist: () => true,
  CreateCheckpoint: (...a: unknown[]) => {
    const id = next++;
    checkpoints.set(id, a);
    return id;
  },
  SetCheckpointCylinderHeight: () => undefined,
  DeleteCheckpoint: (id: number) => checkpoints.delete(id),
  AddBlipForCoord: () => {
    const id = next++;
    blips.add(id);
    return id;
  },
  DoesBlipExist: (b: number) => blips.has(b),
  RemoveBlip: (b: number) => blips.delete(b),
  SetBlipColour: () => undefined,
  SetBlipRoute: () => undefined,
  SetBlipRouteColour: () => undefined,
  SetBlipSprite: () => undefined,
  ShowNumberOnBlip: () => undefined,
  PlaySoundFrontend: () => undefined,
});

let M: typeof import('../../src/client/modules/races');
const fire = async (name: string, ...args: unknown[]) => {
  for (const f of handlers.get(name) ?? []) f(...args);
  await new Promise((r) => setTimeout(r, 0));
};
const hud = () => nui.filter((x) => x.target === 'RaceHud').map((x) => JSON.parse(String(x.args[0])) as Record<string, unknown>);
const gates = [
  [0, 200, 0, 8, 0, 1],
  [0, 400, 0, 8, 0, 1],
  [0, 0, 0, 8, 1, 1],
];

beforeAll(async () => {
  M = await import('../../src/client/modules/races');
  M.initRaces();
});
beforeEach(() => {
  remote.length = 0;
  nui.length = 0;
  vehicle = 77;
});

describe('Anzeige der Tore', () => {
  it('displayPlan: aktuelles Tor deutlich mit Pfeil zum nächsten, folgendes blass, Ziel als Flagge', () => {
    const g = M.parseGates(gates);
    expect(M.displayPlan(g, 0).map((p) => [p.gate, p.type, p.alpha, p.pointTo])).toEqual([
      [0, 1, 170, [0, 400, 0]],
      [1, 1, 70, [0, 0, 0]],
    ]);
    expect(M.displayPlan(g, 2).map((p) => [p.gate, p.type])).toEqual([[2, 4]]);
    expect(M.displayPlan(g, 3)).toEqual([]);
  });
  it('parseGates verwirft unvollständige oder unplausible Einträge', () => {
    expect(M.parseGates([[1, 2, 3, 4, 0, 1], [1, 2], ['x', 2, 3, 4, 0, 1], 'kaputt'])).toEqual([[1, 2, 3, 4, 0, 1]]);
    expect(M.parseGates(null)).toEqual([]);
  });
});

describe('Ablauf', () => {
  it('Countdown hält das Fahrzeug fest, Start gibt frei und zeigt zwei Tore, Fortschritt und Ziel räumen auf', async () => {
    await fire('race_countdown', JSON.stringify({ name: 'Hafenrunde', seconds: 5, total: 3, laps: 1 }));
    expect(frozen.get(77)).toBe(true);
    expect(hud().at(-1)).toMatchObject({ state: 'countdown', seconds: 5 });
    await fire('race_go', JSON.stringify({ name: 'Hafenrunde', laps: 1, total: 3, gates }));
    expect(frozen.get(77)).toBe(false);
    expect(checkpoints.size).toBe(2);
    expect(blips.size).toBe(1);
    await fire('race_progress', JSON.stringify({ next: 2, elapsed: 4000, lap: 1 }));
    expect(checkpoints.size).toBe(1);
    expect(hud().at(-1)).toMatchObject({ state: 'running', cp: 2, elapsed: 4000 });
    await fire('race_finish', JSON.stringify({ ms: 6000, place: 2 }));
    expect(checkpoints.size).toBe(0);
    expect(blips.size).toBe(0);
    expect(hud().at(-1)).toMatchObject({ state: 'done', ms: 6000, note: 'Platz 2' });
  });
  it('Abbruch: freigeben, aufräumen, Grund im HUD; der Client meldet nie einen Checkpoint', async () => {
    await fire('race_countdown', JSON.stringify({ name: 'X', seconds: 3, total: 3, laps: 1 }));
    await fire('race_stop', 'Rennen abgebrochen – du bist ausgestiegen.');
    expect(frozen.get(77)).toBe(false);
    expect(hud().at(-1)).toMatchObject({ state: 'stop', note: 'Rennen abgebrochen – du bist ausgestiegen.' });
    expect(remote).toHaveLength(0);
  });
  it('Handy-App: Anfragen an den Server, Antworten an die App', async () => {
    await fire('races_requestTrack', 4);
    expect(remote).toEqual([{ name: 'races_requestTrack', args: [4] }]);
    await fire('smartphone_setRaceData', JSON.stringify({ tracks: [] }));
    expect(nui.at(-1)).toMatchObject({ target: 'races', method: 'setData', args: [{ tracks: [] }] });
  });
  it('SEASON: Reiter „Saison“ – Anfrage an den Server, Antwort an die App', async () => {
    await fire('races_requestSeason');
    expect(remote.at(-1)).toEqual({ name: 'races_requestSeason', args: [] });
    await fire('smartphone_setRaceSeason', JSON.stringify({ active: null, last: null }));
    expect(nui.at(-1)).toMatchObject({ target: 'races', method: 'setSeason', args: [{ active: null, last: null }] });
  });
});
