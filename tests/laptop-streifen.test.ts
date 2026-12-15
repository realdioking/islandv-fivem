import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – Streifen- und Einsatz-App (LaptopStreifenEvent.cs, LaptopEinsatzEvent.cs). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** Fraktionsfahrzeuge (character_vehicles) und Codenamen (characters) der Test-DB */
const vehicles: { id: number; fractionID: number; inGarage: number; numberPlate: string; displayName: string }[] = [];
const dbChars: Record<string, Row> = {};
const queries: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queries.push({ sql, params });
    if (sql.includes('FROM `characters`')) {
      const r = dbChars[`${params[0]} ${params[1]}`];
      return (r ? [r] : []) as T[];
    }
    if (sql.includes('INNER JOIN `vehicles`')) {
      const v = vehicles.find((x) => x.id === params[0]);
      return (v ? [{ displayName: v.displayName }] : []) as unknown as T[];
    }
    if (sql.includes('WHERE `id` = ? AND `fractionID` = ? AND `inGarage` = 0')) {
      return vehicles.filter((v) => v.id === params[0] && v.fractionID === params[1] && v.inGarage === 0).map((v) => ({ id: v.id })) as unknown as T[];
    }
    if (sql.includes('WHERE cv.`fractionID` = ? AND cv.`inGarage` = 0')) {
      return vehicles.filter((v) => v.fractionID === params[0] && v.inGarage === 0).map((v) => ({ id: v.id, numberPlate: v.numberPlate, displayName: v.displayName })) as unknown as T[];
    }
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let lspd: Ch; // 1: LSPD Rang 5
let lspd2: Ch; // 2: LSPD Rang 3
let fib: Ch; // 3: FIB Rang 8
let gang: Ch; // 4: Gang
let lsmc: Ch; // 5: LSMC
let ST: typeof import('../src/server/fraction/streifen');
let LS: typeof import('../src/server/laptop/streifen');
let LE: typeof import('../src/server/laptop/einsatz');
let chars: typeof import('../src/server/character/character');
const changes: import('../src/server/laptop/streifen').StreifenChange[] = [];

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const data = (src: number, event: string, win: string) => {
  const list = to(src, event).filter((e) => e.args[0] === win);
  const last = list[list.length - 1];
  return last ? JSON.parse(String(last.args[1])) : undefined;
};
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ST = await import('../src/server/fraction/streifen');
  LS = await import('../src/server/laptop/streifen');
  LE = await import('../src/server/laptop/einsatz');
  LS.registerLaptopStreifen();
  LE.registerLaptopEinsatz();
  LS.onStreifenChanged((c) => changes.push(c));
  chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  lspd = mk(1, 2, 5, 'Anna');
  lspd2 = mk(2, 2, 3, 'Ben');
  fib = mk(3, 3, 8, 'Fred');
  gang = mk(4, 12, 11, 'Gino');
  lsmc = mk(5, 1, 5, 'Mia');
});

beforeEach(() => {
  emitted.length = 0;
  queries.length = 0;
  changes.length = 0;
  vehicles.length = 0;
  for (const k of Object.keys(dbChars)) delete dbChars[k];
  for (const c of [lspd, lspd2, fib, gang, lsmc]) {
    c.duty = true;
    c.specialduty = false;
    c.gtf = false;
    c.swatcn = '';
    c.hrtcn = '';
    c.sfcn = '';
    c.secrservcn = '';
  }
  lspd.fracRank = 5;
  fib.fracRank = 8;
  ST.resetStreifen();
  LE.resetEinsatzState();
  vehicles.push(
    { id: 11, fractionID: 2, inGarage: 0, numberPlate: 'LSPD1', displayName: 'Police Cruiser' },
    { id: 12, fractionID: 2, inGarage: 0, numberPlate: 'LSPD2', displayName: 'Police Buffalo' },
    { id: 13, fractionID: 2, inGarage: 1, numberPlate: 'LSPD3', displayName: 'Police Bike' },
    { id: 31, fractionID: 3, inGarage: 0, numberPlate: 'FIB1', displayName: 'FIB Granger' },
  );
});
afterEach(() => vi.useRealTimers());

const createLspd = async (name = 'Adam-1', vehicleId = 11) => {
  await call('laptop_streifen_create', 1, name, vehicleId, 'lspd');
  return ST.allStreifen().find((s) => s.name === name.trim())!;
};

describe('Streifen: Laden und Rechte', () => {
  it('ohne Dienst/Gang: leere Listen, keine Erstellung', async () => {
    lspd.duty = false;
    await call('laptop_streifen_load', 1);
    expect(to(1, 'laptop_streifen_setData').map((e) => e.args)).toEqual([
      ['streifen', '[]'],
      ['vehicles', '[]'],
    ]);
    await call('laptop_streifen_create', 1, 'X', 11, 'lspd');
    await call('laptop_streifen_create', 4, 'X', 11, '');
    expect(ST.allStreifen()).toHaveLength(0);
    expect(queries).toHaveLength(0);
  });

  it('load: Streifen der Fraktion (JSON-Form) und ausgeparkte Fahrzeuge (parametrisiert)', async () => {
    await createLspd();
    emitted.length = 0;
    queries.length = 0;
    await call('laptop_streifen_load', 1);
    const s = data(1, 'laptop_streifen_setData', 'streifen');
    expect(s).toEqual([
      {
        id: 1,
        name: 'Adam-1',
        vehicleId: 11,
        fractionID: 2,
        members: [],
        memberRanks: [],
        status: 'available',
        IsEmergency: false,
        CreatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,7})?[+-]\d\d:\d\d$/),
        createdInSpecial: false,
        rideAlong: false,
        vehicleName: 'Police Cruiser',
      },
    ]);
    // 12.12.2026: Auswahlliste mit Modellname, Belegung und Mitfahrt-Optionen (ohne eigene Fraktion)
    expect(data(1, 'laptop_streifen_setData', 'vehicles')).toEqual({
      vehicles: [
        { id: 11, numberPlate: 'LSPD1', name: 'Police Cruiser', inStreife: true },
        { id: 12, numberPlate: 'LSPD2', name: 'Police Buffalo', inStreife: false },
      ],
      rideAlong: [
        { id: -1, name: 'Mitfahrt bei LSMC' },
        { id: -3, name: 'Mitfahrt bei FIB' },
        { id: -6, name: 'Mitfahrt bei GOV' },
        { id: -7, name: 'Mitfahrt bei ARMY' },
      ],
    });
    const vq = queries.find((q) => q.sql.includes('`numberPlate`'))!;
    expect(vq.params).toEqual([2]);
  });

  it('Mitfahrt (12.12.2026): −Fraktion statt Fahrzeug, mehrfach erlaubt, nicht ortbar; eigene Fraktion abgelehnt', async () => {
    const s1 = await createLspd('Mit-FIB', -3);
    expect(s1.vehicleId).toBe(-3);
    const s2 = await createLspd('Mit-FIB-2', -3);
    expect(s2.vehicleId).toBe(-3);
    expect(await createLspd('Mit-SAPD', -2)).toBeUndefined();
    expect(notes(1)).toContain('Ungültige Mitfahrt-Auswahl!');
    emitted.length = 0;
    await call('laptop_streifen_orten', 1, s1.id);
    expect(notes(1).at(-1)).toBe('Diese Streife hat kein eigenes Fahrzeug (Mitfahrt bei FIB) – Orten nicht möglich.');
    expect(to(1, 'player_setwaypoint')).toEqual([]);
    await call('laptop_streifen_load', 1);
    const list = data(1, 'laptop_streifen_setData', 'streifen');
    expect(list.find((x: { name: string }) => x.name === 'Mit-FIB')).toMatchObject({ vehicleName: 'Mitfahrt bei FIB', rideAlong: true });
  });

  it('loadFor: FIB ab Rang 8 sieht LSPD-Streifen (ohne Fahrzeuge), LSPD Rang 5 keine FIB-Streifen, LSMC nie FIB', async () => {
    await createLspd();
    await call('laptop_streifen_create', 3, 'FIB-1', 31, 'fib');
    emitted.length = 0;
    await call('laptop_streifen_loadFor', 3, 'lspd');
    expect(data(3, 'laptop_streifen_setData', 'streifen').map((s: { name: string }) => s.name)).toEqual(['Adam-1']);
    expect(data(3, 'laptop_streifen_setData', 'vehicles')).toEqual([]);
    await call('laptop_streifen_loadFor', 1, 'fib');
    expect(data(1, 'laptop_streifen_setData', 'streifen')).toEqual([]);
    await call('laptop_streifen_loadFor', 5, 'fib');
    expect(data(5, 'laptop_streifen_setData', 'streifen')).toEqual([]);
    // homeActive sendet null → eigene Fraktion
    await call('laptop_streifen_loadFor', 1, null);
    expect(data(1, 'laptop_streifen_setData', 'streifen').map((s: { name: string }) => s.name)).toEqual(['Adam-1']);
  });
});

describe('Streifen: Erstellen/Bearbeiten', () => {
  it('Fahrzeugprüfung, Duplikat, Erfolg mit Modal-Schließen, Broadcast und Leitstellen-Hook', async () => {
    await call('laptop_streifen_create', 1, '  ', 11, 'lspd');
    expect(notes(1)).toContain('Name ungültig!');
    await call('laptop_streifen_create', 1, 'A', 13, 'lspd');
    expect(notes(1)).toContain('Fahrzeug existiert nicht oder ist eingeparkt!');
    expect(queries.find((q) => q.sql.includes('`id` = ? AND `fractionID`'))!.params).toEqual([13, 2]);
    emitted.length = 0;
    const s = await createLspd(' Adam-1 ');
    expect(s.name).toBe('Adam-1');
    expect(ST.createdInApp(s.id)).toBe('lspd');
    expect(notes(1)).toContain('Streife erstellt!');
    expect(to(1, 'laptop_streifen_closeCreateModal')).toHaveLength(1);
    expect(to(2, 'laptop_streifen_setData')).toHaveLength(1); // Broadcast an LSPD-Kollegen
    expect(to(3, 'laptop_streifen_setData')).toHaveLength(1); // FIB Rang 8 (Cross-Faction)
    expect(to(5, 'laptop_streifen_setData')).toHaveLength(0);
    expect(changes).toEqual([{ kind: 'create', streifenId: s.id, removeBlipVehicleIds: [] }]);
    await call('laptop_streifen_create', 1, 'B', 11, 'lspd');
    expect(notes(1)).toContain('Fahrzeug ist bereits in einer Streife!');
  });

  it('Gesamtprüfung 13.12.2026: Broadcast nur an Empfänger im Dienst (auch Fremdzugriff FIB ab Rang 8)', async () => {
    lspd2.duty = false;
    fib.duty = false;
    emitted.length = 0;
    await createLspd();
    expect(to(2, 'laptop_streifen_setData')).toHaveLength(0);
    expect(to(3, 'laptop_streifen_setData')).toHaveLength(0);
    expect(to(1, 'laptop_streifen_setData').length).toBeGreaterThan(0);
  });

  it('Sicherheit: appPrefix "special" vom Client ohne Spezialdienst wird nicht übernommen; im Spezialdienst immer special', async () => {
    await call('laptop_streifen_create', 1, 'Fake', 11, 'special');
    expect(ST.createdInApp(1)).toBe('lspd');
    lspd.specialduty = true;
    lspd.gtf = true;
    lspd2.gtf = true;
    lspd2.specialduty = true; // SUZUGRIFF 15.12.2026: Special-Liste nur im Special Duty
    emitted.length = 0;
    await call('laptop_streifen_create', 1, 'SWAT', 12, '');
    const s = ST.allStreifen().find((x) => x.name === 'SWAT')!;
    expect(ST.wasCreatedInSpecial(s.id)).toBe(true);
    expect(data(2, 'laptop_special_setStreifen', 'streifen')[0]).toMatchObject({ name: 'SWAT', vehicleName: 'Police Buffalo', createdInSpecial: true });
  });

  it('createStreifenSpecial: nur im Spezialdienst, Ersteller wird Mitglied', async () => {
    await LS.createStreifenSpecial(lspd.player, 'S-1', 11);
    expect(notes(1)).toContain('Du musst im Spezialdienst sein, um Streifen zu erstellen!');
    lspd.specialduty = true;
    lspd.gtf = true;
    lspd.swatcn = 'Viper';
    await LS.createStreifenSpecial(lspd.player, 'S-1', 11);
    const s = ST.allStreifen()[0]!;
    expect(s.members).toEqual(['Anna Test']);
    expect(ST.wasCreatedBy(s.id, 'anna test')).toBe(true);
    expect(data(1, 'laptop_special_setStreifen', 'streifen')[0].members).toEqual(['Viper']);
  });

  it('update/setStatus/delete nur eigene Fraktion, mit Texten und Hook', async () => {
    const s = await createLspd();
    changes.length = 0;
    emitted.length = 0;
    await call('laptop_streifen_update', 3, s.id, 'Hack', 31);
    await call('laptop_streifen_setStatus', 3, s.id, 'busy');
    await call('laptop_streifen_delete', 3, s.id);
    expect(ST.streifenById(s.id)).toMatchObject({ name: 'Adam-1', status: 'available' });
    expect(emitted).toHaveLength(0);

    await call('laptop_streifen_update', 1, s.id, 'Adam-2', 12);
    expect(ST.streifenById(s.id)).toMatchObject({ name: 'Adam-2', vehicleId: 12 });
    expect(notes(1)).toContain('Streife aktualisiert!');
    expect(changes.pop()).toEqual({ kind: 'update', streifenId: s.id, removeBlipVehicleIds: [11] });

    await call('laptop_streifen_setStatus', 1, s.id, 'kaputt');
    expect(notes(1)).toContain('Ungültiger Status!');
    await call('laptop_streifen_setStatus', 1, s.id, 'busy');
    expect(notes(1)).toContain("Status auf 'Einsatz' gesetzt!");
    expect(changes.pop()).toEqual({ kind: 'status', streifenId: s.id, removeBlipVehicleIds: [12] });

    await call('laptop_streifen_delete', 1, s.id);
    expect(notes(1)).toContain("Streife 'Adam-2' gelöscht. Blip entfernt.");
    expect(ST.streifenById(s.id)).toBeUndefined();
    expect(changes.pop()).toEqual({ kind: 'delete', streifenId: s.id, removeBlipVehicleIds: [12] });
  });
});

describe('Streifen: Mitglieder', () => {
  it('addMember nur Online-Spieler der eigenen Fraktion; Codenamen online/offline', async () => {
    const s = await createLspd();
    await call('laptop_streifen_addMember', 1, s.id, 'Gino Test');
    expect(notes(1)).toContain('Spieler nicht verfügbar!');
    await call('laptop_streifen_addMember', 1, s.id, 'ben test');
    expect(s.members).toEqual(['Ben Test']);
    lspd2.specialduty = true;
    lspd2.swatcn = 'Hawk';
    ST.addStreifenMember(s.id, 'Otto Offline');
    dbChars['Otto Offline'] = { fractionID: 3, swatcn: null, hrtcn: 'Ghost', sfcn: '', secrservcn: '', specialduty: 1 };
    emitted.length = 0;
    await call('laptop_streifen_load', 1);
    expect(data(1, 'laptop_streifen_setData', 'streifen')[0].members).toEqual(['Hawk', 'Ghost']);
    const cq = queries.find((q) => q.sql.includes('FROM `characters`'))!;
    expect(cq.params).toEqual(['Otto', 'Offline']);
  });

  it('removeMember per Codename und (Bug-Fix) mit anderer Groß-/Kleinschreibung', async () => {
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    ST.addStreifenMember(s.id, 'Otto Offline');
    dbChars['Otto Offline'] = { fractionID: 2, swatcn: 'Ghost', hrtcn: null, sfcn: null, secrservcn: null, specialduty: 1 };
    await call('laptop_streifen_removeMember', 1, s.id, 'Ghost');
    expect(s.members).toEqual(['Ben Test']);
    await call('laptop_streifen_removeMember', 1, s.id, 'BEN TEST');
    expect(s.members).toEqual([]);
  });
});

describe('Streifen: Orten und Anforderung', () => {
  it('Sicherheit: nur sichtbare Streifen; Fahrzeug nicht gespawnt; Wegpunkt', async () => {
    const s = await createLspd();
    emitted.length = 0;
    await call('laptop_streifen_orten', 4, s.id);
    await call('laptop_streifen_orten', 5, s.id);
    expect(emitted).toHaveLength(0);
    await call('laptop_streifen_orten', 1, s.id);
    expect(notes(1)).toContain('Fahrzeug ist nicht gespawnt!');
    const { IvVehicle, addVehicle, removeVehicle } = await import('../src/server/vehicles/vehicle');
    const v = new IvVehicle({ id: 11, displayName: 'Police Cruiser', fractionID: 2 });
    v.entity = 500;
    coords.set(500, [10, 20, 30]);
    addVehicle(v);
    await call('laptop_streifen_orten', 3, s.id); // FIB Rang 8 darf LSPD-Streifen sehen
    expect(to(3, 'player_setwaypoint')[0]!.args).toEqual([10, 20]);
    removeVehicle(v);
  });

  it('Anforderung: Mitglieder bekommen Text und Wegpunkt', async () => {
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    coords.set(1, [5, 6, 7]);
    emitted.length = 0;
    await call('laptop_streifen_anforderung', 4, s.id);
    expect(emitted).toHaveLength(0);
    await call('laptop_streifen_anforderung', 1, s.id);
    expect(notes(2)).toEqual(['Anna Test hat euch angefordert!']);
    expect(to(2, 'player_setwaypoint')[0]!.args).toEqual([5, 6]);
    expect(notes(1)).toEqual(['Standort an Mitglieder gesendet!']);
  });
});

describe('Einsätze', () => {
  it('Sicherheit: Gang/LSMC/ohne Dienst können keine Einsätze anlegen oder lesen', async () => {
    await call('laptop_einsatz_create', 4, 'Fake', 5, false, true);
    await call('laptop_einsatz_create', 5, 'Fake', 5, false, true);
    await call('laptop_einsatz_bell', 4);
    expect(ST.allEinsaetze()).toHaveLength(0);
    await call('laptop_einsatz_create', 1, 'Real', 5, false, false);
    emitted.length = 0;
    await call('laptop_einsatz_load', 4);
    expect(to(4, 'laptop_einsatz_setData')[0]!.args).toEqual(['einsätze', '[]']);
  });

  it('create: Prüfungen, JSON-Form, Broadcast an die Fraktion', async () => {
    await call('laptop_einsatz_create', 1, ' ', 5, false, false);
    expect(notes(1)).toContain('Name ungültig!');
    await call('laptop_einsatz_create', 1, 'X', 0, false, false);
    expect(notes(1)).toContain('Cap muss größer als 0 sein!');
    emitted.length = 0;
    await call('laptop_einsatz_create', 1, ' Bank ', 4, true, false);
    expect(notes(1)).toEqual(['Einsatz erstellt!']);
    expect(data(2, 'laptop_einsatz_setData', 'einsätze')).toEqual([
      {
        id: 1,
        name: 'Bank',
        cap: 4,
        fractionID: 2,
        isFactionInternal: true,
        createdBy: 'Anna Test',
        createdAt: expect.any(String),
        registeredCount: 0,
        registeredStreifen: [],
        access: [2], // SPECIAL-Verwaltung/Einsatz 15.12.2026: intern = nur die eigene Fraktion
      },
    ]);
    expect(to(3, 'laptop_einsatz_setData')).toHaveLength(0);
    // interner Einsatz ist für FIB unsichtbar
    await call('laptop_einsatz_load', 3);
    expect(data(3, 'laptop_einsatz_setData', 'einsätze')).toEqual([]);
  });

  it('Ersteller im Spezialdienst: Codename bzw. Standardname', () => {
    lspd.specialduty = true;
    expect(LE.creatorDisplayName(lspd)).toBe('SWAT Officer');
    lspd.swatcn = 'Viper';
    expect(LE.creatorDisplayName(lspd)).toBe('Viper');
    fib.specialduty = true;
    expect(LE.creatorDisplayName(fib)).toBe('HRT Agent');
  });

  it('register/unregister/update mit Cap und Texten', async () => {
    await call('laptop_einsatz_create', 1, 'Bank', 2, false, false);
    await call('laptop_einsatz_register', 1, 1);
    expect(notes(1)).toContain('Du bist in keiner aktiven Streife!');
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Anna Test');
    ST.addStreifenMember(s.id, 'Ben Test');
    lspd2.specialduty = true;
    lspd2.swatcn = 'Hawk';
    emitted.length = 0;
    await call('laptop_einsatz_register', 1, 1);
    expect(notes(1)).toContain('Streife erfolgreich registriert!');
    expect(data(2, 'laptop_einsatz_setData', 'einsätze')[0]).toMatchObject({
      registeredCount: 2,
      registeredStreifen: [{ streifenId: s.id, streifenName: 'Adam-1', members: ['Anna Test', 'Hawk'] }],
    });
    await call('laptop_einsatz_register', 1, 1);
    expect(notes(1)).toContain('Einsatz ist bereits voll!');
    await call('laptop_einsatz_update', 1, 1, 'Bank', 1);
    expect(notes(1)).toContain('Cap kann nicht kleiner als aktuelle Registrierungen (2) sein!');
    await call('laptop_einsatz_update', 3, 1, 'Hack', 9);
    expect(notes(3)).toContain('Einsatz nicht gefunden!');
    await call('laptop_einsatz_unregister', 1, 1, s.id);
    expect(notes(1)).toContain('Streife erfolgreich ausgetragen!');
    await call('laptop_einsatz_unregister', 1, 1, s.id);
    expect(notes(1)).toContain('Austragung fehlgeschlagen!');
    await call('laptop_einsatz_delete', 1, 1);
    expect(notes(1)).toContain("Einsatz 'Bank' gelöscht!");
  });

  it('Audit 12.12.2026: eigene Streife aus fremdem Einsatz austragen, fremde Streife nicht', async () => {
    await call('laptop_einsatz_create', 3, 'FIB-Lage', 10, false, false);
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Anna Test');
    await call('laptop_einsatz_register', 1, 1);
    expect(notes(1)).toContain('Streife erfolgreich registriert!');
    await call('laptop_einsatz_unregister', 2, 1, s.id); // Ben ist nicht in der Streife
    expect(notes(2)).toContain('Einsatz nicht gefunden!');
    await call('laptop_einsatz_unregister', 1, 1, s.id);
    expect(notes(1)).toContain('Streife erfolgreich ausgetragen!');
    expect(ST.einsatzById(1)!.registeredStreifen).toHaveLength(0);
  });

  it('Sicherheit: interner Einsatz einer anderen Fraktion ist per ID nicht eintragbar/anforderbar', async () => {
    await call('laptop_einsatz_create', 3, 'Geheim', 5, true, false);
    await call('laptop_streifen_create', 1, 'Adam-1', 11, 'lspd');
    ST.addStreifenMember(1, 'Anna Test');
    emitted.length = 0;
    await call('laptop_einsatz_register', 1, 1);
    await call('laptop_einsatz_requestMarker', 1, 1);
    expect(notes(1)).toEqual(['Einsatz nicht gefunden!', 'Einsatz nicht gefunden!']);
    expect(ST.einsatzById(1)!.registeredStreifen).toHaveLength(0);
  });

  it('Bell 1199 + J-Taste: Benachrichtigung nur bei grün/gelb, quickRegister trägt ein, sonst still', async () => {
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    emitted.length = 0;
    await call('laptop_einsatz_quickRegister', 2);
    expect(emitted).toHaveLength(0);
    await call('laptop_einsatz_bell', 1);
    expect(ST.allEinsaetze()[0]).toMatchObject({ name: '1199', cap: 33, isFactionInternal: false });
    expect(notes(1)).toContain('Einsatz 1199 erstellt!');
    expect(notes(2)).toContain('Neuer Einsatz: 1199 - Drücke J zum Eintragen!');
    expect(notes(1)).not.toContain('Neuer Einsatz: 1199 - Drücke J zum Eintragen!'); // nicht in einer Streife
    await call('laptop_einsatz_quickRegister', 2);
    expect(notes(2)).toContain('Streife erfolgreich registriert!');
    emitted.length = 0;
    await call('laptop_einsatz_quickRegister', 2);
    expect(emitted).toHaveLength(0);

    ST.setStreifenStatus(s.id, 'unavailable');
    emitted.length = 0;
    await call('laptop_einsatz_create', 1, 'Rot', 5, false, true);
    expect(notes(2)).toEqual([]);
  });

  it('J-Taste läuft nach 3 s ab; Bug-Fix: der alte Timer löscht keine neuere Eintragung', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    await call('laptop_einsatz_create', 1, 'Eins', 5, false, true);
    vi.advanceTimersByTime(2000);
    // Audit 12.12.2026: Alarmierung je Charakter nur alle 30 s
    await call('laptop_einsatz_create', 1, 'Gesperrt', 5, false, true);
    expect(ST.allEinsaetze().some((e) => e.name === 'Gesperrt')).toBe(false);
    LE.resetEinsatzState(); // Sperre aufheben (der alte J-Timer läuft weiter)
    await call('laptop_einsatz_create', 1, 'Zwei', 5, false, true);
    vi.advanceTimersByTime(1500);
    expect(LE.pendingQuickRegisterFor(20)).toBe(2);
    vi.advanceTimersByTime(2000);
    expect(LE.pendingQuickRegisterFor(20)).toBeUndefined();
  });

  it('loadFor: special nur mit Special-Zugriff (Einsätze von LSPD/FIB/GOV/ARMY), fremder Präfix leer', async () => {
    await call('laptop_einsatz_create', 1, 'L-intern', 5, true, false);
    await call('laptop_einsatz_create', 3, 'F-intern', 5, true, false);
    emitted.length = 0;
    await call('laptop_einsatz_loadFor', 1, 'special');
    expect(to(1, 'laptop_einsatz_setData')[0]!.args).toEqual(['einsätze', '[]']);
    lspd.gtf = true; // SUZUGRIFF 15.12.2026: Mitglied ohne Special Duty → weiter leer
    emitted.length = 0;
    await call('laptop_einsatz_loadFor', 1, 'special');
    expect(to(1, 'laptop_einsatz_setData')[0]!.args).toEqual(['einsätze', '[]']);
    lspd.specialduty = true;
    await call('laptop_einsatz_loadFor', 1, 'special');
    expect(data(1, 'laptop_einsatz_setData', 'einsätze').map((e: { name: string }) => e.name)).toEqual(['L-intern', 'F-intern']);
    lspd.specialduty = false;
    await call('laptop_einsatz_loadFor', 1, 'fib');
    expect(data(1, 'laptop_einsatz_setData', 'einsätze')).toEqual([]);
    await call('laptop_einsatz_loadFor', 1, 'lspd');
    expect(data(1, 'laptop_einsatz_setData', 'einsätze').map((e: { name: string }) => e.name)).toEqual(['L-intern']);
  });

  it('requestMarker: eingetragene Einheiten bekommen Text und Wegpunkt', async () => {
    await call('laptop_einsatz_create', 1, 'Bank', 5, false, false);
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    await call('laptop_einsatz_register', 2, 1);
    coords.set(3, [1, 2, 3]);
    emitted.length = 0;
    await call('laptop_einsatz_requestMarker', 3, 1);
    expect(notes(2)).toEqual(['Fred Test hat euch angefordert!']);
    expect(to(2, 'player_setwaypoint')[0]!.args).toEqual([1, 2]);
    expect(notes(3)).toEqual(['Standort an alle registrierten Einheiten gesendet!']);
  });

  it('Gesamtprüfung 13.12.2026: requestMarker erreicht auch Einheiten im Spezialdienst (eingetragen mit Codename)', async () => {
    await call('laptop_einsatz_create', 1, 'Bank', 5, false, false);
    const s = await createLspd();
    ST.addStreifenMember(s.id, 'Ben Test');
    Object.assign(lspd2, { specialduty: true, swatcn: 'Hawk' });
    await call('laptop_einsatz_register', 2, 1);
    expect(ST.einsatzById(1)!.registeredStreifen[0]!.members).toContain('Hawk');
    coords.set(3, [1, 2, 3]);
    emitted.length = 0;
    await call('laptop_einsatz_requestMarker', 3, 1);
    expect(notes(2)).toEqual(['Fred Test hat euch angefordert!']);
    expect(to(2, 'player_setwaypoint')[0]!.args).toEqual([1, 2]);
  });
});

/*
 * SPECIAL-Verwaltung/Einsatz 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Einsätze behördenübergreifend –
 * Zugriffsliste je Einsatz, Glocke an alle Exekutivbehörden, Special-Ansicht und Special-Duty-Protokoll.
 */
describe('Einsatz behördenübergreifend (SPECIAL-Verwaltung)', () => {
  let army: Ch; // 6: Army Rang 6
  let gov: Ch; // 7: GOV Rang 6
  beforeAll(async () => {
    const { players } = await import('../src/server/core/player');
    const mk = (src: number, fid: number, first: string): Ch => {
      const p = players.get(src);
      p.accountId = src * 10;
      const c = new chars.Character(p, p.accountId, src * 100);
      Object.assign(c, { firstname: first, lastname: 'Test', loaded: true, fractionId: fid, fracRank: 6 });
      chars.characters.set(p.accountId, c);
      return c;
    };
    army = mk(6, 7, 'Alex');
    gov = mk(7, 6, 'Gina');
  });
  beforeEach(() => {
    for (const c of [army, gov]) Object.assign(c, { duty: true, specialduty: false, gtf: false });
  });
  const ids = (src: number) => ((data(src, 'laptop_einsatz_setData', 'einsätze') ?? []) as { id: number }[]).map((e) => e.id);

  it('Zugriffsliste: nur 2/3/6/7, eigene immer; leer = Bestand (intern → eigene, sonst alle)', () => {
    expect(ST.normalizeEinsatzAccess(2, false)).toEqual([2, 3, 6, 7]);
    expect(ST.normalizeEinsatzAccess(2, true)).toEqual([2]);
    expect(ST.normalizeEinsatzAccess(3, false, [7])).toEqual([3, 7]);
    expect(LE.parseAccessList('7, 3 ,99,1,abc,7')).toEqual([7, 3]);
    expect(LE.parseAccessList('')).toBeUndefined();
  });

  it('Plus mit Auswahl SAPD+Army: Army sieht und darf eintragen, FIB/GOV nicht; Bearbeiten/Löschen nur die anlegende Fraktion', async () => {
    await call('laptop_einsatz_create', 1, 'Hafen', 6, false, false, '7');
    const e = ST.allEinsaetze()[0]!;
    expect(e).toMatchObject({ name: 'Hafen', fractionID: 2, access: [2, 7], isFactionInternal: false });
    // Live-Liste an SAPD und Army, nicht an FIB/GOV
    expect(ids(1)).toEqual([e.id]);
    expect(ids(6)).toEqual([e.id]);
    expect(to(3, 'laptop_einsatz_setData')).toHaveLength(0);
    expect(to(7, 'laptop_einsatz_setData')).toHaveLength(0);
    await call('laptop_einsatz_load', 3);
    expect(data(3, 'laptop_einsatz_setData', 'einsätze')).toEqual([]);
    // Army trägt die eigene Streife ein
    const s = ST.createStreife('Army-1', 0, 7, 'Alex Test');
    ST.addStreifenMember(s.id, 'Alex Test');
    await call('laptop_einsatz_register', 6, e.id);
    expect(ST.einsatzById(e.id)!.registeredStreifen.map((r) => r.streifenId)).toEqual([s.id]);
    // FIB darf nicht eintragen
    const f = ST.createStreife('FIB-1', 0, 3, 'Fred Test');
    ST.addStreifenMember(f.id, 'Fred Test');
    await call('laptop_einsatz_register', 3, e.id);
    expect(ST.einsatzById(e.id)!.registeredStreifen.map((r) => r.streifenId)).toEqual([s.id]);
    // Army darf nicht bearbeiten/löschen
    await call('laptop_einsatz_update', 6, e.id, 'Umbenannt', 3);
    await call('laptop_einsatz_delete', 6, e.id);
    expect(ST.einsatzById(e.id)).toMatchObject({ name: 'Hafen', cap: 6 });
  });

  it('Kästchen „intern“ ohne Auswahl wie bisher: nur die eigene Fraktion', async () => {
    await call('laptop_einsatz_create', 6, 'Basis', 4, true, false);
    expect(ST.allEinsaetze()[0]).toMatchObject({ fractionID: 7, access: [7], isFactionInternal: true });
    expect(to(1, 'laptop_einsatz_setData')).toHaveLength(0);
  });

  it('Glocke: 1199 an alle Exekutivbehörden – Zugriff, Live-Liste und Alarmierung der Streifen von SAPD, FIB, GOV und Army', async () => {
    const sapd = ST.createStreife('Adam-1', 0, 2, 'Ben Test');
    ST.addStreifenMember(sapd.id, 'Ben Test');
    const fibS = ST.createStreife('FIB-1', 0, 3, 'Fred Test');
    ST.addStreifenMember(fibS.id, 'Fred Test');
    const armyS = ST.createStreife('Army-1', 0, 7, 'Alex Test');
    ST.addStreifenMember(armyS.id, 'Alex Test');
    const govS = ST.createStreife('GOV-1', 0, 6, 'Gina Test');
    ST.addStreifenMember(govS.id, 'Gina Test');
    // Nachtrag 15.12.2026: GOV nur im Special Duty – eine grüne GOV-Streife ohne Special Duty wird nicht alarmiert
    await call('laptop_einsatz_bell', 1);
    const e = ST.allEinsaetze()[0]!;
    expect(e).toMatchObject({ name: '1199', cap: 33, access: [2, 3, 6, 7] });
    for (const src of [1, 2, 3, 6, 7]) expect(ids(src)).toEqual([e.id]);
    expect(to(5, 'laptop_einsatz_setData')).toHaveLength(0); // LSMC nicht
    const alarm = 'Neuer Einsatz: 1199 - Drücke J zum Eintragen!';
    expect(notes(2)).toContain(alarm);
    expect(notes(3)).toContain(alarm);
    expect(notes(6)).toContain(alarm);
    expect(notes(7)).not.toContain(alarm);
    expect(notes(7).filter((n) => n.startsWith('Neuer Einsatz'))).toEqual([]);
    // J-Taste der Army trägt die Army-Streife ein
    await call('laptop_einsatz_quickRegister', 6);
    expect(ST.einsatzById(e.id)!.registeredStreifen.map((r) => r.streifenId)).toEqual([armyS.id]);
  });

  it('Special-Ansicht: gtf mit Special-Zugriff erhält die gemeinsame Liste mit Kennung „special“', async () => {
    fib.gtf = true;
    fib.specialduty = true;
    expect(LE.specialEinsatzView(fib)).toBe(true);
    expect(LE.specialEinsatzView(lspd)).toBe(false);
    await call('laptop_einsatz_create', 1, 'Intern', 3, true, false);
    const tagged = to(3, 'laptop_einsatz_setData').filter((x) => x.args[2] === 'special');
    expect(tagged).toHaveLength(1);
    expect((JSON.parse(String(tagged[0]!.args[1])) as { name: string }[]).map((x) => x.name)).toEqual(['Intern']);
    // die normale Liste (ohne Kennung) bekommt FIB für einen SAPD-internen Einsatz nicht
    expect(to(3, 'laptop_einsatz_setData').filter((x) => x.args[2] === undefined)).toHaveLength(0);
  });
});

describe('Einsatz-Nachtrag (Glocke GOV Special Duty, Zugriff ändern)', () => {
  const army = () => chars.characters.get(60)!;
  const gov = () => chars.characters.get(70)!;
  beforeEach(() => {
    for (const c of [army(), gov()]) Object.assign(c, { duty: true, specialduty: false, gtf: false });
  });
  const ids = (src: number) => ((data(src, 'laptop_einsatz_setData', 'einsätze') ?? []) as { id: number }[]).map((e) => e.id);

  it('Glocke: GOV im Special Duty wird alarmiert (ohne Streife ohne J), GOV-Streife ohne Special Duty nicht; SAPD/FIB/Army wie bisher', async () => {
    Object.assign(gov(), { gtf: true, specialduty: true });
    const sapd = ST.createStreife('Adam-1', 0, 2, 'Ben Test', 'lspd');
    ST.addStreifenMember(sapd.id, 'Ben Test');
    await call('laptop_einsatz_bell', 1);
    expect(notes(7)).toEqual(['Neuer Einsatz: 1199 (alle Exekutivbehörden)']);
    expect(LE.pendingQuickRegisterFor(70)).toBeUndefined();
    expect(notes(2)).toContain('Neuer Einsatz: 1199 - Drücke J zum Eintragen!');
    // GOV im Special Duty mit grüner Streife: mit J
    LE.resetEinsatzState();
    ST.resetStreifen();
    emitted.length = 0;
    const g = ST.createStreife('GOV-1', 0, 6, 'Gina Test', 'GOVERMENT');
    ST.addStreifenMember(g.id, 'Gina Test');
    await call('laptop_einsatz_bell', 1);
    expect(notes(7)).toEqual(['Neuer Einsatz: 1199 - Drücke J zum Eintragen!']);
    expect(LE.pendingQuickRegisterFor(70)).toBe(ST.allEinsaetze()[0]!.id);
    // Plus mit Benachrichtigung: GOV-Regel gilt nur für die Glocke
    LE.resetEinsatzState();
    emitted.length = 0;
    gov().specialduty = false;
    await call('laptop_einsatz_create', 1, 'Plus', 5, false, true);
    expect(notes(7)).toEqual(['Neuer Einsatz: Plus - Drücke J zum Eintragen!']);
  });

  it('Zugriff ändern: nur die anlegende Fraktion, eigene bleibt, Entzogene verlieren Einsatz und Anmeldungen, Broadcast an alt+neu', async () => {
    await call('laptop_einsatz_create', 1, 'Hafen', 10, false, false, '3,7');
    const e = ST.allEinsaetze()[0]!;
    const a = ST.createStreife('Army-1', 0, 7, 'Alex Test', 'army');
    ST.addStreifenMember(a.id, 'Alex Test');
    await call('laptop_einsatz_register', 6, e.id);
    const sp = ST.createStreife('SWAT-1', 0, 7, 'Viper', 'special');
    ST.addStreifenMember(sp.id, 'Viper');
    ST.registerStreife(e.id, sp.id, 'SWAT-1', ['Viper']);
    expect(e.registeredStreifen.map((r) => r.streifenId)).toEqual([a.id, sp.id]);
    // Army (nicht anlegend) darf nicht ändern
    await call('laptop_einsatz_update', 6, e.id, 'Hafen', 10, '7');
    expect(e.access).toEqual([2, 3, 7]);
    emitted.length = 0;
    await call('laptop_einsatz_update', 1, e.id, 'Hafen', 10, '3');
    expect(e.access).toEqual([2, 3]);
    // Army-Anmeldung entfernt, Special-Streife bleibt (Special Units sehen Einsätze von 2/3/6/7 unabhängig von der Liste)
    expect(e.registeredStreifen.map((r) => r.streifenId)).toEqual([sp.id]);
    expect(ids(6)).toEqual([]); // Army bekommt die neue (leere) Liste
    expect(ids(3)).toEqual([e.id]);
    expect(to(7, 'laptop_einsatz_setData')).toHaveLength(0); // GOV hatte nie Zugriff
    // eigene Fraktion lässt sich nicht entfernen; leere Angabe = unverändert
    await call('laptop_einsatz_update', 1, e.id, 'Hafen', 10, '6');
    expect(e.access).toEqual([2, 6]);
    expect(e.isFactionInternal).toBe(false);
    await call('laptop_einsatz_update', 1, e.id, 'Hafen 2', 10);
    expect(e).toMatchObject({ name: 'Hafen 2', access: [2, 6] });
    await call('laptop_einsatz_update', 1, e.id, 'Hafen 2', 10, '99');
    expect(e).toMatchObject({ access: [2], isFactionInternal: true });
  });
});
