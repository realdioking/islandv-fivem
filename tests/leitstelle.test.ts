import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-05 Leitstelle, Zivildienst, Helikamera. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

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
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** Gesamtprüfung 13.12.2026: Takt der Leitstellen-Blips ist einstellbar – gestartete Timer mitschreiben */
const timers = vi.hoisted(() => ({ started: [] as { name: string; ms: number }[], stopped: [] as string[] }));
vi.mock('../src/server/core/timers', () => ({
  every: (name: string, ms: number) => timers.started.push({ name, ms }),
  after: () => undefined,
  stop: (name: string) => timers.stopped.push(name),
}));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    // LAPSTAFF 14.12.2026: Dienstprotokoll (faction_service_log, fire-and-forget) wird in tests/lapstaff.test.ts geprüft
    if (sql.includes('`faction_service_log`')) return { affectedRows: 1, insertId: 1 };
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chief: Ch; // LSPD Rang 9
let cop: Ch; // LSPD Rang 3
let cop2: Ch; // LSPD Rang 3
let agent: Ch; // FIB, Zivildienst-berechtigt
let civ: Ch;
let L: typeof import('../src/server/fraction/leitstelle');
let ST: typeof import('../src/server/fraction/streifen');
let V: typeof import('../src/server/vehicles/vehicle');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  L = await import('../src/server/fraction/leitstelle');
  ST = await import('../src/server/fraction/streifen');
  V = await import('../src/server/vehicles/vehicle');
  L.registerLeitstelle();
  (await import('../src/server/fraction/civilduty')).registerCivilduty();
  (await import('../src/server/fraction/helicam')).registerHelicam();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    c.fracRank = rank;
    chars.characters.set(p.accountId, c);
    return c;
  };
  chief = mk(1, 2, 9, 'Chief');
  cop = mk(2, 2, 3, 'Cop');
  cop2 = mk(3, 2, 3, 'Zweit');
  agent = mk(4, 3, 5, 'Agent');
  civ = mk(5, 0, 0, 'Civ');
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  for (const c of [chief, cop, cop2, agent, civ]) {
    c.duty = c.fractionId > 0;
    c.isLeitstelle = false;
    c.specialduty = false;
  }
  L.resetLeitstelleForTests();
  ST.resetStreifen();
});

describe('/leitstelle (ChatEvent)', () => {
  it('nur im Dienst einer Fraktion 1–10', () => {
    cop.duty = false;
    L.toggleLeitstelle(cop);
    expect(notes(2)).toContain('Du musst im Dienst sein, um die Leitstelle übernehmen oder abgeben zu können.');
    civ.duty = true;
    L.toggleLeitstelle(civ);
    expect(notes(5)).toContain('Du hast keine Berechtigung diesen Befehl zu benutzen.');
    expect(civ.isLeitstelle).toBe(false);
  });
  it('übernehmen, absetzen, abgeben mit Meldungen an die Fraktion', () => {
    L.toggleLeitstelle(cop);
    expect(cop.isLeitstelle).toBe(true);
    expect(notes(1)).toContain('Cop Test hat die Leitstelle (911) übernommen.');
    expect(notes(4)).toHaveLength(0); // FIB nicht
    emitted.length = 0;
    L.toggleLeitstelle(cop2);
    expect(cop.isLeitstelle).toBe(false);
    expect(cop2.isLeitstelle).toBe(true);
    expect(notes(2)).toContain('Die Leitstelle wurde dir von Zweit Test entzogen.');
    expect(notes(3)).toContain('Cop Test wurde als Leitstelle abgesetzt.');
    emitted.length = 0;
    L.toggleLeitstelle(cop2);
    expect(cop2.isLeitstelle).toBe(false);
    expect(notes(1)).toContain('Die Leitstelle (911) wurde von Zweit Test abgegeben.');
  });
  it('Spezialdienst-Leitstelle (999) getrennt von der Fraktions-Leitstelle', () => {
    L.toggleLeitstelle(cop);
    agent.specialduty = true;
    L.toggleLeitstelle(agent);
    expect(cop.isLeitstelle).toBe(true);
    expect(agent.isLeitstelle).toBe(true);
    expect(notes(4)).toContain('Agent Test hat die Leitstelle (999) übernommen.');
  });
  it('Befehl registriert; Verlassen gibt frei', async () => {
    const { commandHandler } = await import('../src/server/chat/registry');
    expect(commandHandler('/leitstelle')).toBeDefined();
    L.toggleLeitstelle(cop);
    emitted.length = 0;
    L.releaseOnLeave(cop);
    expect(cop.isLeitstelle).toBe(false);
    expect(notes(1)).toContain('Die Leitstelle (911) wurde freigegeben.');
    expect(notes(2)).toHaveLength(0);
  });
});

describe('Fahrzeugblips (LeitstelleBlips)', () => {
  it('Farbe nach Status', () => {
    expect(L.blipColor('available', false)).toBe(2);
    expect(L.blipColor('busy', false)).toBe(5);
    expect(L.blipColor('unavailable', false)).toBe(1);
    expect(L.blipColor('busy', true)).toBe(1);
  });
  it('Leitstelle oder Rang ≥ 9 sieht Streifenfahrzeuge der eigenen Fraktion; Wegfall einmal leer', () => {
    const v = new V.IvVehicle({ id: 21, displayName: 'Cruiser', fractionID: 2, vehicleType: 0 });
    v.entity = 700;
    coords.set(700, [1, 2, 3]);
    V.addVehicle(v);
    const fremd = new V.IvVehicle({ id: 22, displayName: 'FIB', fractionID: 3, vehicleType: 0 });
    fremd.entity = 701;
    V.addVehicle(fremd);
    const s = ST.createStreife('Adam-1', 21, 2);
    ST.createStreife('FIB-1', 22, 3);
    ST.setStreifenStatus(s.id, 'busy');
    expect(L.vehicleBlipData(cop)).toEqual([]);
    expect(L.vehicleBlipData(chief)).toEqual([[21, 1, 2, 3, 'Adam-1', 0, 5]]);
    cop.isLeitstelle = true;
    expect(L.vehicleBlipData(cop)).toHaveLength(1);
    cop.isLeitstelle = false;
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update')).toHaveLength(1);
    expect(to(2, 'Client:LeitstelleBlips:Update')).toHaveLength(0); // keine leeren Dauer-Nachrichten
    chief.duty = false;
    emitted.length = 0;
    L.updateBlipsForAll();
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update').map((e) => e.args[0])).toEqual([[]]);
    V.removeVehicle(v);
    V.removeVehicle(fremd);
  });
});

describe('ARMYPAT-Karte: Streifenmarker SAPD ↔ Army bei Freigabe', () => {
  it('ohne Freigabe nur eigene, mit Freigabe auch die der Partnerfraktion (mit Kürzel); FIB nie', async () => {
    const AP = await import('../src/server/fraction/army-patrol');
    const mk = (id: number, frac: number, ent: number) => {
      const v = new V.IvVehicle({ id, displayName: 'X', fractionID: frac, vehicleType: 0 });
      v.entity = ent;
      coords.set(ent, [1, 2, 3]);
      V.addVehicle(v);
      return v;
    };
    const vs = [mk(31, 2, 731), mk(32, 7, 732), mk(33, 3, 733)];
    const made = [ST.createStreife('Adam-1', 31, 2), ST.createStreife('Bravo-1', 32, 7), ST.createStreife('FIB-1', 33, 3)];
    try {
      await AP.resetArmyPatrolForTests({ active: false });
      expect(L.viewerBlipData(2).map((e) => e[4])).toEqual(['Adam-1']);
      expect(L.viewerBlipData(7).map((e) => e[4])).toEqual(['Bravo-1']);
      await AP.resetArmyPatrolForTests({ active: true });
      expect(L.viewerBlipData(2).map((e) => e[4])).toEqual(['Adam-1', 'Army · Bravo-1']);
      expect(L.viewerBlipData(7).map((e) => e[4])).toEqual(['Bravo-1', 'SAPD · Adam-1']);
      expect(L.viewerBlipData(3).map((e) => e[4])).toEqual(['FIB-1']);
    } finally {
      await AP.resetArmyPatrolForTests({ active: false });
      for (const s of made) ST.deleteStreife(s.id);
      for (const v of vs) V.removeVehicle(v);
    }
  });
});

describe('Zivildienst', () => {
  const POINT = [119.21938, -727.4314, 242.15189];
  it('E am Punkt, Deckname nur nach E (SEC-65), Verlassen per Ja/Nein', async () => {
    agent.civilduty = true;
    agent.civildutyActive = false;
    await call('civilduty_enter', 4, 'Max', 'Muster');
    expect(agent.civildutyActive).toBe(false);
    const CD = await import('../src/server/fraction/civilduty');
    coords.set(4, [0, 0, 0]);
    expect(CD.pressECivilduty(agent.player, agent)).toBe(false);
    coords.set(4, POINT);
    expect(CD.pressECivilduty(agent.player, agent)).toBe(true);
    expect(to(4, 'hud_show')[0]!.args).toEqual(['CivildutyName', '']);
    await call('civilduty_enter', 4, '  Max  ', 'Muster');
    expect(agent.civildutyActive).toBe(true);
    expect(agent.civildutyFirstName).toBe('Max');
    expect(executed.at(-1)!.params).toEqual(['Max', 'Muster', 400]);
    expect(notes(4)).toContain('Du bist nun im Zivildienst unter dem Namen Max Muster.');
    await call('yesNo_civildutyLeave', 4, 0, 1);
    expect(agent.civildutyActive).toBe(true); // ohne E kein Verlassen
    CD.pressECivilduty(agent.player, agent);
    expect(JSON.parse(String(to(4, 'hud_show').at(-1)!.args[1]))).toMatchObject({ function: 'yesNo_civildutyLeave' });
    await call('yesNo_civildutyLeave', 4, 0, 1);
    expect(agent.civildutyActive).toBe(false);
    expect(agent.civildutyFirstName).toBeNull();
    expect(notes(4)).toContain('Du hast den Zivildienst verlassen.');
  });
  it('leerer Name: Hinweis, Fenster bleibt nutzbar', async () => {
    const CD = await import('../src/server/fraction/civilduty');
    coords.set(4, POINT);
    agent.civildutyActive = false;
    CD.pressECivilduty(agent.player, agent);
    await call('civilduty_enter', 4, ' ', 'X');
    expect(notes(4)).toContain('Bitte Vorname und Nachname angeben.');
    await call('civilduty_enter', 4, 'A', 'B');
    expect(agent.civildutyActive).toBe(true);
    agent.civildutyActive = false;
  });
});

describe('Helikamera', () => {
  it('nur im Fraktions-Helikopter von 2/3/7; Scan-Daten nur von dort (SEC-66)', async () => {
    const heli = new V.IvVehicle({ id: 31, displayName: 'Maverick', fractionID: 2, vehicleType: 3 });
    heli.entity = 900;
    V.addVehicle(heli);
    const car = new V.IvVehicle({ id: 32, displayName: 'Cruiser', fractionID: 2, vehicleType: 0 });
    car.entity = 901;
    V.addVehicle(car);
    coords.set(1, [0, 0, 100]);
    coords.set(5, [10, 10, 0]);
    civ.masked = false;
    await call('requestHelicam', 1);
    await call('helicamRequestCharacterData', 1, 5);
    expect(emitted).toHaveLength(0);
    inVeh.set(1, 901);
    await call('requestHelicam', 1);
    expect(to(1, 'enablehelicam')).toHaveLength(0);
    inVeh.set(1, 900);
    await call('requestHelicam', 1);
    expect(to(1, 'enablehelicam')).toHaveLength(1);
    await call('helicamRequestCharacterData', 1, 5);
    expect(to(1, 'helicamCharacterData')[0]!.args).toEqual(['Civ', 'Test', civ.birthDate, false]);
    coords.set(5, [1000, 1000, 0]);
    emitted.length = 0;
    await call('helicamRequestCharacterData', 1, 5);
    expect(emitted).toHaveLength(0);
    inVeh.delete(1);
    V.removeVehicle(heli);
    V.removeVehicle(car);
  });
  it('Scan zeigt bei Zivildienst die Tarnidentität (BUG-82)', async () => {
    const H = await import('../src/server/fraction/helicam');
    agent.civildutyActive = true;
    agent.civildutyFirstName = 'Max';
    agent.civildutyLastName = 'Muster';
    const d = H.scanData(agent);
    expect(d.slice(0, 2)).toEqual(['Max', 'Muster']);
    expect(d[2]).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    agent.civildutyActive = false;
    agent.civildutyFirstName = null;
    agent.civildutyLastName = null;
  });
  it('Scheinwerfer nur an Spieler im Umkreis', async () => {
    const heli = new V.IvVehicle({ id: 33, displayName: 'Maverick', fractionID: 3, vehicleType: 3 });
    heli.entity = 902;
    V.addVehicle(heli);
    inVeh.set(1, 902);
    coords.set(2, [0, 0, 0]);
    coords.set(5, [5000, 0, 0]);
    await call('helicamSpotlightSync', 1, 0, 0, 50, 0, 0, -1);
    expect(to(2, 'helicamSpotlightAt')).toHaveLength(1);
    expect(to(2, 'helicamSpotlightAt')[0]!.args.at(-1)).toBe(100); // Entfernung (ohne Angabe: 100)
    expect(to(5, 'helicamSpotlightAt')).toHaveLength(0);
    expect(to(1, 'helicamSpotlightAt')).toHaveLength(0);
    inVeh.delete(1);
    V.removeVehicle(heli);
  });
});

describe('Leitstellen-Blips Performance (Gesamtprüfung 13.12.2026)', () => {
  const setup = () => {
    const v = new V.IvVehicle({ id: 41, displayName: 'Cruiser', fractionID: 2, vehicleType: 0 });
    v.entity = 710;
    coords.set(710, [10.04, 20.06, 30]);
    V.addVehicle(v);
    ST.createStreife('Adam-2', 41, 2);
    return v;
  };
  it('Standardtakt 250 ms (4 Hz), Änderung der Einstellung startet den Takt neu', async () => {
    expect(L.blipIntervalMs()).toBe(250);
    expect(timers.started.filter((t) => t.name === 'leitstelle-blips').at(-1)!.ms).toBe(250);
    const SS = await import('../src/server/core/server-settings');
    try {
      await SS.setSetting(fakeDb, 'fraction.leitstelleBlipInterval', 500, 1);
      expect(timers.stopped.at(-1)).toBe('leitstelle-blips');
      expect(timers.started.at(-1)).toEqual({ name: 'leitstelle-blips', ms: 500 });
      expect('error' in (await SS.setSetting(fakeDb, 'fraction.leitstelleBlipInterval', 50, 1))).toBe(true);
    } finally {
      SS.resetSettingValues();
    }
  });
  it('nur bei Änderung senden; gerundete Koordinaten; Entfernen erzwingt Neusendung', () => {
    const v = setup();
    cop.isLeitstelle = true;
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update').map((e) => e.args[0])).toEqual([[[41, 10, 20.1, 30, 'Adam-2', 0, 2]]]);
    expect(to(2, 'Client:LeitstelleBlips:Update')).toHaveLength(1);
    emitted.length = 0;
    coords.set(710, [10.01, 20.09, 30]); // Messrauschen unter 0,1 m
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update')).toHaveLength(0);
    expect(to(2, 'Client:LeitstelleBlips:Update')).toHaveLength(0);
    coords.set(710, [15, 20, 30]);
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update')).toHaveLength(1);
    expect(to(2, 'Client:LeitstelleBlips:Update')).toHaveLength(1);
    emitted.length = 0;
    L.removeVehicleBlipForAll(999);
    L.updateBlipsForAll();
    expect(to(1, 'Client:LeitstelleBlips:Update')).toHaveLength(1);
    cop.isLeitstelle = false;
    V.removeVehicle(v);
  });
  it('Liste je Fraktion einmal pro Takt (eine Fahrzeugschleife für alle Betrachter)', () => {
    const v = setup();
    cop.isLeitstelle = true;
    cop2.fracRank = 9;
    // Positionsabfragen des Streifenwagens zählen: vorher je Betrachter eine, jetzt eine je Takt und Fraktion
    const orig = g.GetEntityCoords as (e: number) => number[];
    let reads = 0;
    g.GetEntityCoords = (e: number) => (e === 710 && reads++, orig(e));
    try {
      L.updateBlipsForAll();
    } finally {
      g.GetEntityCoords = orig;
    }
    expect(reads).toBe(1); // drei Betrachter (Chief Rang 9, Leitstelle, Rang 9) derselben Fraktion
    const sent = [1, 2, 3].map((src) => JSON.stringify(to(src, 'Client:LeitstelleBlips:Update').at(-1)!.args[0]));
    expect(new Set(sent).size).toBe(1);
    cop.isLeitstelle = false;
    cop2.fracRank = 3;
    V.removeVehicle(v);
  });
});
