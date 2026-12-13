import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Queryable } from '../src/server/core/db';

/**
 * 13.12.2026 Settings-Audit (Fahrzeuge, Waffen, Welt): neue Einstellungen sind angemeldet, Standard = bisheriger
 * fester Wert, und die Stellen lesen den Wert bei jedem Aufruf (live, ohne Neustart).
 */
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetHashKey: () => 1,
  source: 0,
});

const fakeDb = {
  async query() {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 1 };
  },
} as unknown as Queryable;

let SS: typeof import('../src/server/core/server-settings');

beforeAll(async () => {
  SS = await import('../src/server/core/server-settings');
  await import('../src/server/vehicles/garage');
  await import('../src/server/vehicles/menu');
  await import('../src/server/vehicles/speedcam');
  await import('../src/server/vehicles/tuning');
  await import('../src/server/vehicles/vehicle-items');
  await import('../src/server/vehicles/rental');
  await import('../src/server/vehicles/theft');
  await import('../src/server/vehicles/fuel');
  await import('../src/server/vehicles/storage');
  await import('../src/server/vehicles/loading');
  await import('../src/server/vehicles/dealer');
  await import('../src/server/weapons/evidence');
  await import('../src/server/weapons/items');
  await import('../src/server/world/boombox');
  await import('../src/server/world/doors');
  await import('../src/server/world/lifeinvader');
  await import('../src/server/world/service-points');
});
afterEach(() => SS.resetSettingValues());

const DEFAULTS: Record<string, number> = {
  'garage.towSeconds': 25,
  'garage.impoundFee': 5000,
  'garage.impoundFractionShare': 500,
  'vehicles.evidenceBurnMinutes': 10,
  'speedcam.cooldownSeconds': 6,
  'speedcam.toleranceKmh': 15,
  'tuning.maxWorkPrice': 50_000,
  'tuning.partPricePercent': 1,
  'tuning.workTimePercent': 100,
  'tuning.platePrice': 3000,
  'tuning.wishPlatePrice': 10_000,
  'tuning.unplatePrice': 1000,
  'tuning.washPrice': 500,
  'vehicleItems.repairSeconds': 10,
  'vehicleItems.repairHeliSeconds': 30,
  'vehicleItems.jerrycanSeconds': 10,
  'vehicleItems.gpsSeconds': 8,
  'vehicleItems.alarmSeconds': 30,
  'vehicleItems.trackerSeconds': 6,
  'vehicleItems.detectorSeconds': 30,
  'vehicleItems.jerrycanLiters': 4,
  'rental.warnBeforeMinutes': 5,
  'rental.undamagedHealth': 980,
  'theft.alarmRange': 150,
  'theft.alarmSeconds': 30,
  'fuel.oilPumpCapacity': 4800,
  'fuel.oilPerTickMin': 35,
  'fuel.oilPerTickRandom': 49,
  'fuel.electricBusinessPercent': 25,
  'vehicles.gloveBoxMaxWeight': 3,
  'vehicles.parkOutHours': 20,
  'vehicles.parkOutHoursLong': 86,
  'dealer.testDrivePrice': 5000,
  'dealer.testDriveMinutes': 5,
  'dealer.rotateMinDays': 10,
  'dealer.rotateRandomDays': 8,
  'dealer.dealerSharePercent': 3,
  'evidence.ammoDropMinutes': 60,
  'evidence.evaluationSeconds': 10,
  'weapons.minLevel': 3,
  'boombox.minDistance': 20,
  'doors.relockMinutes': 60,
  'doors.lockpickBreakPercent': 70,
  'doors.torchBreakPercent': 80,
  'doors.cuffFreeMinSeconds': 31,
  'doors.cuffFreeRandomSeconds': 29,
  'lifeinvader.adPrice': 250,
  'tickets.sapdSharePercent': 50,
  'tickets.fibSharePercent': 25,
};

describe('Settings-Audit Fahrzeuge/Waffen/Welt', () => {
  it('alle neuen Einstellungen angemeldet, Standard = bisheriger Wert, Standard liegt im Bereich', () => {
    for (const [key, def] of Object.entries(DEFAULTS)) {
      const spec = SS.settingSpec(key);
      expect(spec, key).toBeDefined();
      expect(SS.currentValue(key), key).toBe(def);
      if (spec && (spec.type === 'int' || spec.type === 'number')) {
        expect(def, key).toBeGreaterThanOrEqual(spec.min);
        expect(def, key).toBeLessThanOrEqual(spec.max);
      }
    }
  });

  it('Ausparkdauer und Werkstattzeit wirken live', async () => {
    const L = await import('../src/server/vehicles/loading');
    const T = await import('../src/server/vehicles/tuning');
    expect(L.parkHours(99)).toBe(20);
    expect(L.parkHours(100)).toBe(86);
    await SS.setSetting(fakeDb, 'vehicles.parkOutHours', 48, 1);
    await SS.setSetting(fakeDb, 'vehicles.parkOutHoursLong', 120, 1);
    expect(L.parkHours(99)).toBe(48);
    expect(L.parkHours(100)).toBe(120);

    const parts = [{ categoryID: 0, tuningID: 1 }, { categoryID: 10, tuningID: 2 }]; // 15 + 50 Minuten
    expect(T.tuningMinutes(parts)).toBe(65);
    await SS.setSetting(fakeDb, 'tuning.workTimePercent', 50, 1);
    expect(T.tuningMinutes(parts)).toBe(33);
  });

  it('Probefahrt-Preis und -Dauer kommen live aus den Einstellungen', async () => {
    const D = await import('../src/server/vehicles/dealer');
    expect(D.TEST_DRIVE.price).toBe(5000);
    expect(D.TEST_DRIVE.durationMs).toBe(5 * 60_000);
    await SS.setSetting(fakeDb, 'dealer.testDrivePrice', 2500, 1);
    await SS.setSetting(fakeDb, 'dealer.testDriveMinutes', 10, 1);
    expect(D.TEST_DRIVE.price).toBe(2500);
    expect(D.TEST_DRIVE.durationMs).toBe(10 * 60_000);
  });

  it('Bereichsgrenzen: Kennzeichenpreis nicht unter die festen Rechnungsposten, Blitzer-Sperre mind. 3 s', async () => {
    expect(await SS.setSetting(fakeDb, 'tuning.platePrice', 1000, 1)).toEqual({ error: 'Erlaubt: 2250–1000000.' });
    expect(await SS.setSetting(fakeDb, 'speedcam.cooldownSeconds', 1, 1)).toEqual({ error: 'Erlaubt: 3–600.' });
  });
});
