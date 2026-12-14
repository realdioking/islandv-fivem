import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';
import { VEHICLE_RECORD_TABLES } from '../src/server/vehicles/delete-records';

/**
 * Fraktionsfahrzeug-Panel (/fraktionsfahrzeuge, admin/fraction-vehicles.ts): Rechte bei jeder Aktion, Prüfung von
 * Fraktion/Garage/Modell/Menge, Anlegen wie /sfv in einer Transaktion, Übersicht, Löschen inkl. Fahrzeug in der Welt.
 * In-Memory-Datenbank und gestubbte Natives – ersetzt keinen Test auf einem FXServer.
 */
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const deletedEntities = new Set<number>();
let nextEntity = 5000;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetCurrentResourceName: () => 'islandv',
  GetPlayerPed: (src: string) => Number(src),
  GetEntityCoords: () => [1, 2, 3],
  CreateVehicleServerSetter: () => nextEntity++,
  DoesEntityExist: (e: number) => e > 0 && !deletedEntities.has(e),
  DeleteEntity: (e: number) => deletedEntities.add(e),
  exports: deep(),
  source: 0,
});
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

/* ---------- In-Memory-Datenbank ---------- */
const fractionsTbl = [
  { id: 2, name: 'San Andreas Police Department', vehColor: 0 },
  { id: 12, name: 'La Cosa Nostra', vehColor: 17 },
  { id: 7, name: 'United States Army', vehColor: 0 },
];
const garagesTbl = [
  { id: 3, garageName: 'LSPD Garage', garageType: 0, fractionID: 2 },
  { id: 40, garageName: 'LSPD-Heli', garageType: 3, fractionID: 2 },
  { id: 23, garageName: 'La Cosa Nostra Garage', garageType: 0, fractionID: 12 },
  { id: 4, garageName: 'Alles-Garage', garageType: 5, fractionID: 12 },
  { id: 6, garageName: 'Öffentliche Garage', garageType: 0, fractionID: null },
];
const spawnpoints = [{ garageID: 3 }, { garageID: 3 }, { garageID: 23 }];
const vehiclesTbl = [
  { id: 100, vehicleName: 'police', displayName: 'Police Cruiser', vehicleType: 0, deactivated: 0 },
  { id: 200, vehicleName: 'polmav', displayName: 'Police Maverick', vehicleType: 3, deactivated: 0 },
];
let cvTbl: Record<string, unknown>[] = [];
let nextCv = 1;
const executed: { sql: string; params: readonly SqlParam[]; tx: boolean }[] = [];
let inTx = false;

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.startsWith('SELECT `id`, `name`, `vehColor` FROM `fraction`')) return fractionsTbl;
    if (sql.startsWith('SELECT `id`, `name` FROM `fraction` WHERE `id` = ?')) return fractionsTbl.filter((f) => f.id === p[0]);
    if (sql.includes('FROM `garages` g WHERE g.`fractionID` IS NOT NULL'))
      return garagesTbl.filter((x) => x.fractionID).map((x) => ({ id: x.id, garageName: x.garageName, garageType: x.garageType, fractionID: x.fractionID, spawns: spawnpoints.filter((s) => s.garageID === x.id).length }));
    if (sql.startsWith('SELECT `id`, `garageName`, `garageType`, `fractionID` FROM `garages` WHERE `id` = ?')) return garagesTbl.filter((x) => x.id === p[0]);
    if (sql.startsWith('SELECT `id`, `vehicleName`, `displayName`, `vehicleType`, `deactivated` FROM `vehicles`')) return vehiclesTbl;
    if (sql.startsWith('SELECT `id`, `vehicleName`, `displayName`, `vehicleType` FROM `vehicles` WHERE `id` = ?')) return vehiclesTbl.filter((v) => v.id === p[0]);
    const join = (r: Record<string, unknown>) => {
      const v = vehiclesTbl.find((x) => x.id === r.vehicleID);
      return { ...r, vehicleName: v?.vehicleName, displayName: v?.displayName, garageName: garagesTbl.find((x) => x.id === r.garageID)?.garageName, fractionName: fractionsTbl.find((f) => f.id === r.fractionID)?.name };
    };
    if (sql.includes('FROM `character_vehicles` cv') && sql.includes('WHERE cv.`id` = ?')) return cvTbl.filter((r) => r.id === p[0] && r.fractionID).map(join);
    if (sql.includes('FROM `character_vehicles` cv')) return cvTbl.filter((r) => r.fractionID).map(join);
    // Gesamtprüfung 13.12.2026: deleteVehicleRecords sperrt die Zeile zuerst (FOR UPDATE, nur Fraktionsfahrzeuge)
    if (sql.startsWith('SELECT `id` FROM `character_vehicles` WHERE `id` = ?') && sql.endsWith('FOR UPDATE')) {
      executed.push({ sql, params: p, tx: inTx });
      return cvTbl.filter((r) => r.id === p[0] && r.fractionID).map((r) => ({ id: r.id }));
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params, tx: inTx });
    if (sql.startsWith('INSERT INTO `character_vehicles`')) {
      const id = nextCv++;
      cvTbl.push({ id, vehicleID: params[0], primaryColor: params[1], secondaryColor: params[2], garageID: params[3], fractionID: params[4], numberPlate: '', inGarage: 1, towed: 0 });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('DELETE FROM `character_vehicles` WHERE `id` = ?')) {
      const before = cvTbl.length;
      cvTbl = cvTbl.filter((r) => !(r.id === params[0] && r.fractionID));
      return { affectedRows: before - cvTbl.length, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    inTx = true;
    try {
      return await fn(fakeDb);
    } finally {
      inTx = false;
    }
  },
};

type Ch = import('../src/server/character/character').Character;
let registry: typeof import('../src/server/chat/registry');
let perm: typeof import('../src/server/core/permissions');
let V: typeof import('../src/server/vehicles/vehicle');
let FV: typeof import('../src/server/admin/fraction-vehicles');
let admin: Ch;
let mod: Ch;

const to = (c: Ch, name: string) => emitted.filter((e) => e.target === c.player.id && e.name === name);
const notes = (c: Ch) => to(c, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, c: Ch, ...args: unknown[]) => {
  g.source = c.player.id;
  for (const h of handlers.get(name) ?? []) await h(...args);
};
const run = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await registry.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};
const inserts = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'));
const logs = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  registry = await import('../src/server/chat/registry');
  perm = await import('../src/server/core/permissions');
  V = await import('../src/server/vehicles/vehicle');
  FV = await import('../src/server/admin/fraction-vehicles');
  FV.registerFractionVehiclePanel();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = first;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = first;
    c.lastname = 'Test';
    chars.characters.set(p.accountId, c);
    perm.setAdminLevel(p, level);
    return c;
  };
  admin = mk(1, 'Ada', 6);
  mod = mk(2, 'Mo', 5);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  perm.setAdminLevel(admin.player, 6);
});

describe('/fraktionsfahrzeuge öffnen', () => {
  it('nur mit Recht (Standard ab Rang 6); Fenster bekommt Fraktionen, nur Fraktionsgaragen, Modelle, Übersicht', async () => {
    await run(mod, '/fraktionsfahrzeuge');
    expect(to(mod, 'window_show')).toHaveLength(0);
    expect(notes(mod)).toEqual(['Dazu fehlt dir das Recht.']);

    await run(admin, '/fraktionsfahrzeuge');
    const [show] = to(admin, 'window_show');
    expect(show!.args[0]).toBe('FractionVehicles');
    const data = JSON.parse(String(show!.args[1]));
    expect(data.fractions.map((f: { id: number }) => f.id)).toEqual([2, 12, 7]);
    expect(data.garages.map((x: { id: number }) => x.id)).toEqual([3, 40, 23, 4]); // keine öffentliche Garage
    expect(data.garages.find((x: { id: number }) => x.id === 3).spawns).toBe(2);
    expect(data.models).toHaveLength(2);
    expect([data.max, data.canDelete]).toEqual([100, true]);
  });
});

describe('Setzen', () => {
  it('prüft Fraktion, Garage der Fraktion, Modell und Garagentyp – nichts wird angelegt', async () => {
    const cases: [number[], string][] = [
      [[99, 3, 100, 1, 0, 0], 'Diese Fraktion existiert nicht.'],
      [[2, 999, 100, 1, 0, 0], 'Diese Garage existiert nicht.'],
      [[2, 23, 100, 1, 0, 0], 'Diese Garage gehört nicht zur gewählten Fraktion.'],
      [[2, 6, 100, 1, 0, 0], 'Diese Garage gehört nicht zur gewählten Fraktion.'],
      [[2, 3, 555, 1, 0, 0], 'Dieses Fahrzeugmodell existiert nicht.'],
      [[2, 3, 200, 1, 0, 0], 'Dieser Fahrzeugtyp passt nicht in die gewählte Garage.'],
    ];
    for (const [args, text] of cases) {
      emitted.length = 0;
      await fire('fv_set', admin, ...args);
      expect(notes(admin), String(args)).toEqual([text]);
    }
    // Menge/Farben außerhalb der Grenzen verwirft bereits die Argumentprüfung
    for (const args of [[2, 3, 100, 0, 0, 0], [2, 3, 100, 101, 0, 0], [2, 3, 100, 1, -1, 0], [2, 3, 100, 1, 0, 161], [2, 3, 100, 'x', 0, 0]]) await fire('fv_set', admin, ...args);
    expect(inserts()).toHaveLength(0);
    expect(logs()).toHaveLength(0);
  });

  it('legt die Menge wie /sfv in einer Transaktion an, eingeparkt in der Garage; Admin-Log; Übersicht wird neu gesendet', async () => {
    cvTbl = [];
    await fire('fv_set', admin, 2, 3, 100, 3, 12, 13);
    const ins = inserts();
    expect(ins).toHaveLength(3);
    expect(ins.every((e) => e.tx)).toBe(true);
    expect(ins[0]!.params).toEqual([100, 12, 13, 3, 2]);
    expect(ins[0]!.sql.includes("'1', ?, ?, NULL")).toBe(true); // inGarage 1, garageID, fractionID, businessID NULL
    expect(cvTbl.every((r) => r.garageID === 3 && r.fractionID === 2 && r.inGarage === 1)).toBe(true);
    expect(logs()).toHaveLength(1);
    expect(String(logs()[0]!.params[2]).includes('3x Police Cruiser')).toBe(true);
    expect(notes(admin)).toEqual(['3 Fahrzeuge gesetzt.']);
    const [list] = to(admin, 'fv_setVehicles');
    expect(JSON.parse(String(list!.args[0])).vehicles.map((v: { id: number; garage: string }) => [v.id, v.garage])).toEqual([
      [1, 'LSPD Garage'],
      [2, 'LSPD Garage'],
      [3, 'LSPD Garage'],
    ]);
  });

  it('Garagentyp 5 nimmt jeden Fahrzeugtyp auf', async () => {
    await fire('fv_set', admin, 12, 4, 200, 1, 0, 0);
    expect(inserts()).toHaveLength(1);
    expect(notes(admin)).toEqual(['Fahrzeug gesetzt.']);
  });

  it('Rechte werden bei jeder Aktion neu geprüft, nicht nur beim Öffnen', async () => {
    await run(admin, '/fraktionsfahrzeuge');
    perm.setAdminLevel(admin.player, 5);
    await fire('fv_set', admin, 2, 3, 100, 1, 0, 0);
    await fire('fv_refresh', admin);
    expect(inserts()).toHaveLength(0);
    expect(to(admin, 'fv_setVehicles')).toHaveLength(0);
    expect(notes(admin)).toEqual(['Dazu fehlt dir das Recht.']);
  });
});

describe('Übersicht und Löschen', () => {
  it('Übersicht zeigt nur Fraktionsfahrzeuge mit Status; ausgeparkt = in der Welt', async () => {
    cvTbl = [
      { id: 50, vehicleID: 100, fractionID: 2, garageID: 3, numberPlate: 'SAPD1', inGarage: 0, towed: 0 },
      { id: 51, vehicleID: 100, fractionID: null, garageID: 6, numberPlate: 'PRIV', inGarage: 1, towed: 0 },
    ];
    const v = new V.IvVehicle({ id: 50, typeId: 100, vehicleName: 'police', displayName: 'Police Cruiser', fractionID: 2, numberPlate: 'SAPD1', x: 0, y: 0, z: 0, r: 0 });
    v.spawn();
    V.addVehicle(v);
    const list = await FV.overview();
    expect(list.map((e) => [e.id, e.plate, e.spawned, e.inGarage])).toEqual([[50, 'SAPD1', true, false]]);
  });

  it('Löschen: nur Fraktionsfahrzeuge, in einer Transaktion samt Inventar/Schlüssel, entfernt das Fahrzeug aus der Welt', async () => {
    const v = V.vehicleById(50)!;
    const ent = v.entity;
    await fire('fv_delete', admin, 51); // Privatfahrzeug
    expect(notes(admin)).toEqual(['Dieses Fraktionsfahrzeug existiert nicht (mehr).']);
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);

    emitted.length = 0;
    await fire('fv_delete', admin, 50);
    const dels = executed.filter((e) => e.sql.startsWith('DELETE'));
    // Gesamtprüfung 13.12.2026: alle abhängigen Tabellen (vehicles/delete-records.ts), Fahrzeugzeile zuletzt
    expect(dels.map((e) => e.sql.split('`')[1])).toEqual([...VEHICLE_RECORD_TABLES.map((t) => t.table), 'character_vehicles']);
    expect(dels.every((e) => e.tx && e.params[0] === 50)).toBe(true);
    expect(executed.find((e) => e.sql.endsWith('FOR UPDATE'))?.tx).toBe(true);
    expect(dels.at(-1)!.sql.includes('`fractionID` IS NOT NULL')).toBe(true);
    expect(V.vehicleById(50)).toBeUndefined();
    expect(deletedEntities.has(ent)).toBe(true);
    expect(cvTbl.map((r) => r.id)).toEqual([51]);
    expect(String(logs()[0]!.params[2]).includes('aus der Welt entfernt')).toBe(true);
    expect(notes(admin)).toEqual(['Fahrzeug 50 gelöscht.']);
    expect(to(admin, 'fv_setVehicles')).toHaveLength(1);
  });

  it('Löschen ohne Recht: nichts passiert', async () => {
    cvTbl = [{ id: 60, vehicleID: 100, fractionID: 2, garageID: 3, numberPlate: '', inGarage: 1, towed: 0 }];
    await fire('fv_delete', mod, 60);
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
    expect(cvTbl).toHaveLength(1);
    expect(notes(mod)).toEqual(['Dazu fehlt dir das Recht.']);
  });
});
