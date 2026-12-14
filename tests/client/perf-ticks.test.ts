import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Funde 3 und 10): Client-Frame-Ticks ohne State-Bag-Lesen je Frame,
 * Tacho an die NUI höchstens 10×/s.
 */
const g = globalThis as Record<string, unknown>;
for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;

const alpha = new Map<number, number>();
const bagReads: number[] = [];
let active: number[] = []; // lokale Spielerindizes = Server-ID + 100
const bag = new Map<number, boolean>();
Object.assign(g, {
  GetActivePlayers: () => active,
  GetPlayerServerId: (pl: number) => pl - 100,
  GetPlayerFromServerId: (id: number) => (active.includes(id + 100) ? id + 100 : -1),
  GetPlayerPed: (pl: number) => pl + 1000,
  SetEntityAlpha: (ped: number, a: number) => alpha.set(ped, a),
  Player: (id: number) => ({
    state: {
      get invisible() {
        bagReads.push(id);
        return bag.get(id) ?? false;
      },
    },
  }),
});
const ped = (id: number) => id + 100 + 1000;

let C: typeof import('../../src/client/modules/controls');
beforeAll(async () => {
  C = await import('../../src/client/modules/controls');
});
beforeEach(() => {
  C.resetInvisibilityForTests();
  alpha.clear();
  bagReads.length = 0;
  bag.clear();
  active = [];
});

describe('Unsichtbarkeit (controls.ts) – Zwischenspeicher statt State Bag je Frame', () => {
  it('Bag-Name → Server-ID', () => {
    expect(C.serverIdFromBag('player:17')).toBe(17);
    expect(C.serverIdFromBag('entity:17')).toBe(-1);
  });
  it('Frame-Anteil liest keinen State Bag und setzt nur Unsichtbare', () => {
    active = [101, 102, 103];
    bag.set(2, true);
    C.reconcileInvisibility();
    expect(bagReads.sort()).toEqual([1, 2, 3]); // erster Kontakt: einmal lesen
    expect([alpha.get(ped(1)), alpha.get(ped(2)), alpha.get(ped(3))]).toEqual([255, 0, 255]);
    bagReads.length = 0;
    alpha.clear();
    for (let i = 0; i < 60; i++) C.applyInvisibility();
    expect(bagReads).toEqual([]);
    expect([...alpha.keys()]).toEqual([ped(2)]);
    expect(alpha.get(ped(2))).toBe(0);
    C.reconcileInvisibility();
    expect(bagReads).toEqual([]); // Bekannte werden nicht erneut gelesen
  });
  it('Änderung per Handler: unsichtbar sofort Alpha 0, sichtbar einmal 255', () => {
    active = [105];
    C.setInvisible(5, true);
    expect(alpha.get(ped(5))).toBe(0);
    expect(C.invisibleIdsForTests()).toEqual([5]);
    C.setInvisible(5, false);
    expect(alpha.get(ped(5))).toBe(255);
    expect(C.invisibleIdsForTests()).toEqual([]);
  });
  it('Unsichtbare bleiben außerhalb der Reichweite gespeichert, beim Wiederauftauchen wird neu gelesen', () => {
    active = [107];
    bag.set(7, true);
    C.reconcileInvisibility();
    active = [];
    C.reconcileInvisibility();
    expect(C.invisibleIdsForTests()).toEqual([7]);
    active = [107];
    alpha.clear();
    C.applyInvisibility(); // vor dem Abgleich schon unsichtbar (kein Aufblitzen)
    expect(alpha.get(ped(7))).toBe(0);
    bagReads.length = 0;
    bag.set(7, false); // Änderung verpasst, während er weg war
    C.reconcileInvisibility();
    expect(bagReads).toEqual([7]);
    expect(alpha.get(ped(7))).toBe(255);
    expect(C.invisibleIdsForTests()).toEqual([]);
  });
  it('init: State-Bag-Handler statt Lesen im Tick', () => {
    const src = readFileSync('src/client/modules/controls.ts', 'utf8');
    expect(src).toMatch(/AddStateBagChangeHandler\('invisible', ''/);
    const tick = src.slice(src.indexOf('export function applyInvisibility'), src.indexOf('export const invisibleIdsForTests'));
    expect(tick).not.toMatch(/\.state\./);
  });
});

describe('isCarrying (interaction.ts)', () => {
  it('Frame-Tick und carryTick nutzen den Zwischenspeicher, Handler auf den eigenen Bag', () => {
    const src = readFileSync('src/client/modules/interaction.ts', 'utf8');
    expect(src.match(/LocalPlayer\.state\.isCarrying/g)).toHaveLength(1); // nur einmal beim Start
    expect(src).toMatch(/AddStateBagChangeHandler\('isCarrying', `player:\$\{GetPlayerServerId\(PlayerId\(\)\)\}`/);
  });
});

describe('Tacho an die NUI (vehicles.ts)', () => {
  it('nur bei Änderung und höchstens alle 100 ms', async () => {
    const V = await import('../../src/client/modules/vehicles');
    expect(V.SPEED_NUI_MIN_INTERVAL_MS).toBe(100);
    expect(V.shouldSendSpeed(50, 50, 0, 10_000)).toBe(false); // unverändert
    expect(V.shouldSendSpeed(51, 50, 10_000, 10_050)).toBe(false); // zu früh – wird nachgereicht
    expect(V.shouldSendSpeed(51, 50, 10_000, 10_100)).toBe(true);
    // 60 Frames/s mit ständig wechselndem Wert → höchstens 10 Sendungen je Sekunde
    let last = -1;
    let lastAt = 0;
    let sent = 0;
    for (let f = 0; f < 60; f++) {
      const now = 20_000 + Math.round((f * 1000) / 60);
      if (V.shouldSendSpeed(f, last, lastAt, now)) {
        last = f;
        lastAt = now;
        sent++;
      }
    }
    expect(sent).toBeLessThanOrEqual(10);
    expect(sent).toBeGreaterThanOrEqual(9);
  });
});

describe('Gesamtprüfung 13.12.2026 (Perf. Runde 2): Fahrzeug-State-Bags und Blitzer (vehicles.ts)', () => {
  it('Türen/Teile: je Schlüssel ein Handler statt eines Handlers auf alle Bags', async () => {
    const src = readFileSync('src/client/modules/vehicles.ts', 'utf8');
    expect(src).not.toMatch(/AddStateBagChangeHandler\('', ''/);
    expect(src).toMatch(/for \(const key of DOOR_MOD_KEYS\) AddStateBagChangeHandler\(key, ''/);
    const V = await import('../../src/client/modules/vehicles');
    // dieselben Schlüssel wie applyDoorsAndMods (windowDown0–3 = Sitz -1…2, vehicles/menu.ts)
    expect([...V.DOOR_MOD_KEYS].sort()).toEqual(['bulletproofTyres', 'colorHeadlights', 'hoodOpen', 'mods', 'neon', 'trunkOpen', 'windowDown0', 'windowDown1', 'windowDown2', 'windowDown3']);
  });
  it('Motor: Frame-Tick liest den Zwischenspeicher, Change-Handler auf „engine“', () => {
    const src = readFileSync('src/client/modules/vehicles.ts', 'utf8');
    expect(src).toMatch(/AddStateBagChangeHandler\('engine', ''/);
    const tick = src.slice(src.indexOf('setTick(() => {'), src.indexOf('setInterval(vehicleWatch'));
    expect(tick).toContain('currentEngine(veh)');
    expect(tick).not.toMatch(/\.state\.engine/);
  });
  it('Blitzer: kein Native-Abstand mehr, Strecke seit dem letzten Takt zählt', async () => {
    const src = readFileSync('src/client/modules/vehicles.ts', 'utf8');
    expect(src).not.toContain('GetDistanceBetweenCoords');
    const S = await import('../../src/client/modules/speedcam-check');
    expect(S.nextCheckDelay(0)).toBe(250);
    expect(S.nextCheckDelay(20)).toBe(250);
    expect(S.nextCheckDelay(40)).toBe(100);
    const cam = { x: 0, y: 0, z: 0, distance: 20 };
    // Punktprüfung wie bisher
    expect(S.inCameraRange(null, [19, 0, 0], cam)).toBe(true);
    expect(S.inCameraRange(null, [21, 0, 0], cam)).toBe(false);
    // 400 km/h im 250-ms-Takt: ≈ 28 m je Takt – Punkte vor und hinter dem Blitzer liegen beide außerhalb, die Strecke nicht
    expect(S.inCameraRange([-22, 5, 0], [6 + 22.1, 5, 0], cam)).toBe(true);
    expect(S.inCameraRange(null, [28.1, 5, 0], cam)).toBe(false);
    // knapp vorbei bleibt vorbei
    expect(S.inCameraRange([-30, 21, 0], [30, 21, 0], cam)).toBe(false);
    // Sprung (Teleport) über 100 m: nur der aktuelle Punkt zählt
    expect(S.inCameraRange([-500, 0, 0], [500, 0, 0], cam)).toBe(false);
    // Simulation: jede Geschwindigkeit bis 500 km/h, jeder Versatz < Radius, Takt laut nextCheckDelay → nie übersprungen
    for (let kmh = 20; kmh <= 500; kmh += 15) {
      const ms = kmh / 3.6;
      for (let off = 0; off < 20; off += 3) {
        let hit = false;
        let prev: [number, number, number] | null = null;
        for (let t = 0, x = -300; x < 300; ) {
          const cur: [number, number, number] = [x, off, 0];
          if (S.inCameraRange(prev, cur, cam)) hit = true;
          prev = cur;
          const dt = S.nextCheckDelay(ms);
          x += (ms * dt) / 1000;
          t += dt;
        }
        expect(hit, `${kmh} km/h, Versatz ${off} m`).toBe(true);
      }
    }
  });
});
