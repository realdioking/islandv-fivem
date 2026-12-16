import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

/** ADDVEH 16.12.2026: /addvehicle und /addvehicleshop (Ableitungen, Eingaben, Einbindung). Ingame nicht getestet. */
Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb, on: () => undefined, onNet: () => undefined, emitNet: () => undefined });

let A: typeof import('../src/server/admin/commands/addvehicle');
let M: typeof import('../src/server/vehicles/model-type');
beforeAll(async () => {
  A = await import('../src/server/admin/commands/addvehicle');
  M = await import('../src/server/vehicles/model-type');
});

describe('/addvehicle – Ableitungen', () => {
  it('Hash wie GetHashKey und wie im Bestand („0x…“ groß)', () => {
    expect(A.joaat('adder')).toBe(0xb779a091);
    expect(A.joaat('ADDER')).toBe(0xb779a091);
    expect(A.hashText('aleutian')).toBe('0xFDAEBF27'); // Bestand V028
    expect(A.hashText('arbitergt')).toBe('0x5C54030C');
  });

  it('Fahrzeugart und Kraftstoff aus der GTA-Klasse', () => {
    expect([14, 15, 16, 10, 20, 0, 7, 8].map(A.vehicleTypeFromClass)).toEqual([2, 3, 4, 1, 1, 0, 0, 0]);
    expect(A.fuelTypeFor(0, true, 7)).toBe(0); // Elektro
    expect(A.fuelTypeFor(1, false, 20)).toBe(1); // LKW Diesel
    expect(A.fuelTypeFor(3, false, 15)).toBe(3); // Heli Kerosin
    expect(A.fuelTypeFor(0, false, 6)).toBe(2); // Benzin
    expect(A.fuelTypeFor(0, false, 13)).toBe(2); // Fahrrad
  });

  it('Standardwerte: Median gleicher Art, Elektro getrennt, sonst Rückfall', async () => {
    const rows = [
      { fuelMax: 60, fuelKm: 0.5, maxWeight: 10, fuelType: 2 },
      { fuelMax: 80, fuelKm: 0.6, maxWeight: 20, fuelType: 2 },
      { fuelMax: 70, fuelKm: 0.7, maxWeight: 30, fuelType: 2 },
      { fuelMax: 100, fuelKm: 0.2, maxWeight: 15, fuelType: 0 },
    ];
    const q = { query: async (_s: string, p: unknown[]) => (p[0] === 0 ? rows : []), execute: async () => ({ affectedRows: 0, insertId: 0 }) } as never;
    expect(await A.defaultsFor(q, 0, 2)).toEqual({ fuelMax: 70, fuelKm: 0.6, maxWeight: 20 });
    expect(await A.defaultsFor(q, 0, 0)).toEqual({ fuelMax: 100, fuelKm: 0.2, maxWeight: 15 });
    expect(await A.defaultsFor(q, 3, 3)).toEqual({ fuelMax: 300, fuelKm: 1.5, maxWeight: 20 });
    expect(A.median([])).toBeNull();
    expect(A.median([4, 1, 3, 2])).toBe(2.5);
  });

  it('Preis: 150000, 150.000, 150k, 1,5m nicht; Text ungültig', () => {
    expect(A.parsePrice('150000')).toBe(150000);
    expect(A.parsePrice('150.000')).toBe(150000);
    expect(A.parsePrice('150k')).toBe(150000);
    expect(A.parsePrice('2m')).toBe(2_000_000);
    expect(A.parsePrice('abc')).toBeNaN();
    expect(A.parsePrice('-5')).toBeNaN();
    expect(A.parsePrice(undefined)).toBeNaN();
  });

  it('Client-Antwort wird begrenzt und bereinigt', () => {
    expect(A.sanitizeProbe({ model: 'ivcar', ok: true, cls: 8, electric: true, label: 'Pegassi <b>Bati</b>' })).toEqual({ model: 'ivcar', ok: true, cls: 8, electric: true, label: 'Pegassi bBati/b' });
    expect(A.sanitizeProbe({ model: 'x', ok: 'yes', cls: 99 })).toMatchObject({ ok: false, cls: 0, electric: false });
    expect(A.sanitizeProbe(null)).toBeNull();
  });
});

describe('Eigene Zweiräder (V111 modelClass)', () => {
  it('spawnType erkennt eingetragene Motorräder, Bestandsliste bleibt', () => {
    expect(M.spawnType('ivbike', 0)).toBe('automobile');
    M.addExtraBike('IVBike');
    expect(M.spawnType('ivbike', 0)).toBe('bike');
    M.setExtraBikes(['other']);
    expect(M.spawnType('ivbike', 0)).toBe('automobile');
    expect(M.spawnType('bati', 0)).toBe('bike');
    expect([...M.BIKE_CLASSES]).toEqual([8, 13]);
  });

  it('Migration V111 rein additiv; Laden der Zweiräder beim Start', async () => {
    const { VEHICLE_MODEL_CLASS_MIGRATIONS } = await import('../src/server/migrations/v111-vehicle-model-class');
    const calls: string[] = [];
    await VEHICLE_MODEL_CLASS_MIGRATIONS[0]!.up({ tableExists: async () => true, addColumnIfMissing: async (t: string, c: string) => (calls.push(`${t}.${c}`), true), db: { execute: async () => ({}) }, log: () => undefined } as never);
    expect(calls).toEqual(['vehicles.modelClass']);
    expect(readFileSync('src/server/migrations/index.ts', 'utf8')).toContain('...VEHICLE_MODEL_CLASS_MIGRATIONS,');
    expect(readFileSync('src/server/vehicles/loading.ts', 'utf8')).toContain("WHERE `modelClass` IN (8, 13)");
  });
});

describe('Einbindung', () => {
  it('Befehle, Rechte ab Rang 6, Einstellungen, Rückkanal nur nach Anfrage, Client-Prüfung', () => {
    const srv = readFileSync('src/server/admin/commands/addvehicle.ts', 'utf8');
    for (const s of ["command('/addvehicle'", "command('/addvehicleshop'", 'requireExpectation: true', "key: 'vehicles.addMaxPrice'", "key: 'vehicles.addPaymentDivisor'", 'INSERT INTO `vehicleshop_vehicles_rotation`']) expect(srv).toContain(s);
    expect(srv).toMatch(/addvehicle: \{ label: [^}]*minRank: 6 \}/);
    expect(readFileSync('src/server/admin/commands/index.ts', 'utf8')).toContain('registerAddVehicleCommands();');
    const cat = readFileSync('src/server/chat/command-catalog.ts', 'utf8');
    expect(cat).toContain("'/addvehicle': { group: 'Team'");
    expect(cat).toContain("'/addvehicleshop': { group: 'Team'");
    const cli = readFileSync('src/client/modules/asset-check.ts', 'utf8');
    expect(cli).toContain("onEvent('iv:addvehicle_probe'");
    expect(cli).toContain("callRemote('addvehicle_result'");
    expect(cli).toContain('GetVehicleClassFromName(h)');
  });
});
