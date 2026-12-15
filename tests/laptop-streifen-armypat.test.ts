import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ARMYPAT-Ergänzung 15.12.2026 – gemeinsame Streifenansicht SAPD ↔ Army bei Army-Streifendienst-Freigabe
 * (src/server/laptop/streifen.ts, ui/.../laptopApps/streifen-partner.js, STREIFEN.vue, LSPD.vue, ARMY.vue).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  SetEntityCoords: () => undefined,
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

const vehicles: { id: number; fractionID: number; inGarage: number; numberPlate: string; displayName: string }[] = [];
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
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
  async transaction<R>(fn: (tx: Queryable) => Promise<R>): Promise<R> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let sapd: Ch; // 1: SAPD Rang 5
let army: Ch; // 2: Army Rang 5
let fib: Ch; // 3: FIB Rang 8 (Fremdzugriff auf SAPD/Army)
let gov: Ch; // 4: Regierung Rang 10 (Einsicht Staatsfraktionen)
let chief: Ch; // 5: SAPD Rang 10 (manuelle Freigabe)
let armyOff: Ch; // 6: Army außer Dienst
let ST: typeof import('../src/server/fraction/streifen');
let LS: typeof import('../src/server/laptop/streifen');
let AP: typeof import('../src/server/fraction/army-patrol');
let world: typeof import('../src/server/core/world').world;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const lists = (src: number) =>
  to(src, 'laptop_streifen_setData')
    .filter((e) => e.args[0] === 'streifen')
    .map((e) => JSON.parse(String(e.args[1])) as { id: number; name: string; fractionID: number; partner?: boolean; members: string[]; status: string }[]);
const last = (src: number) => lists(src).at(-1);
const brief = (l: { name: string; fractionID: number; partner?: boolean }[] | undefined) => (l ?? []).map((s) => `${s.name}/${s.fractionID}${s.partner ? '/P' : ''}`);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
/** Push-Listener laufen ohne await – auf die Mikrotasks warten */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ST = await import('../src/server/fraction/streifen');
  LS = await import('../src/server/laptop/streifen');
  AP = await import('../src/server/fraction/army-patrol');
  world = (await import('../src/server/core/world')).world;
  LS.registerLaptopStreifen();
  const chars = await import('../src/server/character/character');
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
  sapd = mk(1, 2, 5, 'Anna');
  army = mk(2, 7, 5, 'Bob');
  fib = mk(3, 3, 8, 'Fred');
  gov = mk(4, 6, 10, 'Gina');
  chief = mk(5, 2, 10, 'Sam');
  armyOff = mk(6, 7, 5, 'Olaf');
});

beforeEach(async () => {
  for (const c of [sapd, army, fib, gov, chief, armyOff]) {
    c.duty = c !== armyOff;
    c.specialduty = false;
    c.gtf = false;
  }
  world.defconLevel = 3;
  await AP.resetArmyPatrolForTests({ active: true, source: 'defcon', sourceDefcon: 3, actor: null });
  ST.resetStreifen();
  LS.clearVehicleNameCache();
  vehicles.length = 0;
  vehicles.push(
    { id: 11, fractionID: 2, inGarage: 0, numberPlate: 'SAPD1', displayName: 'Police Cruiser' },
    { id: 12, fractionID: 2, inGarage: 0, numberPlate: 'SAPD2', displayName: 'Police Buffalo' },
    { id: 13, fractionID: 2, inGarage: 0, numberPlate: 'SAPD3', displayName: 'Police Interceptor' },
    { id: 71, fractionID: 7, inGarage: 0, numberPlate: 'ARMY1', displayName: 'Crusader' },
    { id: 31, fractionID: 3, inGarage: 0, numberPlate: 'FIB1', displayName: 'FIB Granger' },
  );
  // Bestand: je eine Streife SAPD, Army, FIB sowie eine Special-Streife der SAPD (darf nie als Partner erscheinen)
  ST.createStreife('Adam-1', 11, 2, '', 'lspd');
  ST.createStreife('Bravo-1', 71, 7, '', 'army');
  ST.createStreife('Fox-1', 31, 3, '', 'fib');
  ST.createStreife('SWAT-1', 12, 2, 'Sam Test', 'special');
  emitted.length = 0;
});

describe('ARMYPAT-Ergänzung: Partnerstreifen beim Laden', () => {
  it('Freigabe aktiv: SAPD-App zeigt zusätzlich Army-Streifen, Army-App zusätzlich SAPD-Streifen (markiert, ohne Special)', async () => {
    await call('laptop_streifen_loadFor', 1, 'lspd');
    expect(brief(last(1))).toEqual(['Adam-1/2', 'Bravo-1/7/P']);
    await call('laptop_streifen_loadFor', 2, 'army');
    expect(brief(last(2))).toEqual(['Bravo-1/7', 'Adam-1/2/P']);
    // gleicher Weg über den Streifen-Reiter (homeActive → eigene Fraktion)
    await call('laptop_streifen_loadFor', 2, null);
    expect(brief(last(2))).toEqual(['Bravo-1/7', 'Adam-1/2/P']);
    // Partner-Einträge haben dieselben Felder wie eigene (keine weiteren Spielerdaten)
    const p = last(2)!.find((s) => s.partner)!;
    expect(Object.keys(p).sort()).toEqual(
      ['CreatedAt', 'IsEmergency', 'createdInSpecial', 'fractionID', 'id', 'memberRanks', 'members', 'name', 'partner', 'rideAlong', 'status', 'vehicleId', 'vehicleName'].sort(),
    );
  });

  it('Freigabe entzogen: keine Partnerstreifen', async () => {
    await AP.resetArmyPatrolForTests({ active: false });
    await call('laptop_streifen_loadFor', 1, 'lspd');
    expect(brief(last(1))).toEqual(['Adam-1/2']);
    await call('laptop_streifen_loadFor', 2, 'army');
    expect(brief(last(2))).toEqual(['Bravo-1/7']);
  });

  it('Filter: nur SAPD und Army in der eigenen App – FIB, Regierung, Fremdeinsicht und fremde App ohne Partner', async () => {
    await call('laptop_streifen_loadFor', 3, 'fib');
    expect(brief(last(3))).toEqual(['Fox-1/3']);
    await call('laptop_streifen_loadFor', 3, 'lspd'); // FIB Rang 8 sieht SAPD-Streifen (Bestand) – ohne Army-Partner
    expect(brief(last(3))).toEqual(['Adam-1/2']);
    await call('laptop_streifen_loadFor', 4, 'army'); // Regierung Rang 10 (Einsicht) – ohne SAPD-Partner
    expect(brief(last(4))).toEqual(['Bravo-1/7']);
    await call('laptop_streifen_loadFor', 5, 'army'); // SAPD Rang 10 in der Army-App – ohne Partner
    expect(brief(last(5))).toEqual(['Bravo-1/7']);
    await call('laptop_streifen_loadFor', 1, 'army'); // SAPD Rang 5 hat keine Einsicht in die Army-App
    expect(last(1)).toEqual([]);
    sapd.duty = false; // außer Dienst: leer wie im Bestand
    await call('laptop_streifen_loadFor', 1, 'lspd');
    expect(last(1)).toEqual([]);
  });

  it('patrolPartnerFor/patrolPartnerForViewer: nur 2 ↔ 7 bei Freigabe, nur eigene App mit Standard-Präfix', async () => {
    expect(LS.patrolPartnerFor(2)).toBe(7);
    expect(LS.patrolPartnerFor(7)).toBe(2);
    expect(LS.patrolPartnerFor(3)).toBeNull();
    expect(LS.patrolPartnerForViewer(sapd, 2, 'lspd')).toBe(7);
    expect(LS.patrolPartnerForViewer(sapd, 2, 'special')).toBeNull();
    expect(LS.patrolPartnerForViewer(fib, 2, 'lspd')).toBeNull();
    await AP.resetArmyPatrolForTests({ active: false });
    expect(LS.patrolPartnerFor(2)).toBeNull();
    expect(LS.patrolPartnerForViewer(army, 7, 'army')).toBeNull();
  });
});

describe('ARMYPAT-Ergänzung: Live-Aktualisierung', () => {
  it('SAPD legt Streife an → Army im Dienst erhält ihre Liste samt neuer SAPD-Streife; Fremdeinsicht ohne Partner', async () => {
    await call('laptop_streifen_create', 1, 'Adam-2', 13, 'lspd');
    expect(ST.allStreifen().some((s) => s.name === 'Adam-2')).toBe(true);
    expect(brief(last(1))).toEqual(['Adam-1/2', 'Adam-2/2', 'Bravo-1/7/P']);
    expect(brief(last(2))).toEqual(['Bravo-1/7', 'Adam-1/2/P', 'Adam-2/2/P']);
    expect(lists(2)).toHaveLength(1); // genau eine Liste je Empfänger
    expect(lists(6)).toHaveLength(0); // Army außer Dienst
    expect(brief(last(3))).toEqual(['Adam-1/2', 'Adam-2/2']); // FIB Rang 8 (Bestand) ohne Partner
    expect(brief(last(4))).toEqual(['Adam-1/2', 'Adam-2/2']); // Regierung Rang 10 ohne Partner
  });

  it('Army ändert Mitglieder/Status/Löschen → SAPD-Laptops aktualisiert', async () => {
    const bravo = ST.allStreifen().find((s) => s.name === 'Bravo-1')!;
    await call('laptop_streifen_addMember', 2, bravo.id, 'Olaf Test');
    expect(last(1)!.find((s) => s.id === bravo.id)!.members).toEqual(['Olaf Test']);
    await call('laptop_streifen_setStatus', 2, bravo.id, 'busy');
    expect(last(1)!.find((s) => s.id === bravo.id)!.status).toBe('busy');
    await call('laptop_streifen_delete', 2, bravo.id);
    expect(brief(last(1))).toEqual(['Adam-1/2']);
    expect(brief(last(2))).toEqual(['Adam-1/2/P']);
  });

  it('ohne Freigabe: Änderungen der SAPD erreichen die Army (Rang 5) nicht – Bestand', async () => {
    await AP.resetArmyPatrolForTests({ active: false });
    await call('laptop_streifen_create', 1, 'Adam-2', 13, 'lspd');
    expect(brief(last(1))).toEqual(['Adam-1/2', 'Adam-2/2']);
    expect(lists(2)).toHaveLength(0);
  });

  it('Freigabe entzogen (DEFCON 5) → fremde Streifen verschwinden sofort; erteilt (DEFCON 2) → erscheinen', async () => {
    AP.setDefconLevel(5);
    await settle();
    expect(brief(last(1))).toEqual(['Adam-1/2']);
    expect(brief(last(2))).toEqual(['Bravo-1/7']);
    expect(brief(last(5))).toEqual(['Adam-1/2']);
    expect(lists(3)).toHaveLength(0); // FIB/Regierung: kein Push (sehen nie Partnerstreifen)
    expect(lists(4)).toHaveLength(0);
    expect(lists(6)).toHaveLength(0); // außer Dienst
    emitted.length = 0;
    AP.setDefconLevel(2);
    await settle();
    expect(brief(last(1))).toEqual(['Adam-1/2', 'Bravo-1/7/P']);
    expect(brief(last(2))).toEqual(['Bravo-1/7', 'Adam-1/2/P']);
    await AP.flushArmyPatrolWrites();
  });

  it('manuelle Freigabe (SAPD Rang 10 bei DEFCON 4) und Entzug pushen ebenfalls', async () => {
    world.defconLevel = 4;
    await AP.resetArmyPatrolForTests({ active: false, sourceDefcon: 4 });
    expect(AP.setManualClearance(chief, true)).toBeNull();
    await settle();
    expect(brief(last(2))).toEqual(['Bravo-1/7', 'Adam-1/2/P']);
    emitted.length = 0;
    expect(AP.setManualClearance(chief, false)).toBeNull();
    await settle();
    expect(brief(last(2))).toEqual(['Bravo-1/7']);
    expect(brief(last(1))).toEqual(['Adam-1/2']);
    await AP.flushArmyPatrolWrites();
  });
});

describe('ARMYPAT-Ergänzung: fremde Streifen nur ansehen', () => {
  it('Army kann SAPD-Streifen trotz Freigabe nicht bearbeiten, beitreten, Status setzen, löschen, orten oder anfordern', async () => {
    const adam = ST.allStreifen().find((s) => s.name === 'Adam-1')!;
    await call('laptop_streifen_update', 2, adam.id, 'Gekapert', 71);
    await call('laptop_streifen_addMember', 2, adam.id, 'Bob Test');
    await call('laptop_streifen_setStatus', 2, adam.id, 'busy');
    await call('laptop_streifen_orten', 2, adam.id);
    await call('laptop_streifen_anforderung', 2, adam.id);
    await call('laptop_streifen_delete', 2, adam.id);
    const s = ST.streifenById(adam.id)!;
    expect(s).toBeDefined();
    expect(s.name).toBe('Adam-1');
    expect(s.vehicleId).toBe(11);
    expect(s.members).toEqual([]);
    expect(s.status).toBe('available');
    expect(to(2, 'player_setwaypoint')).toHaveLength(0);
    expect(notes(2)).toEqual([]);
    // umgekehrt: SAPD an der Army-Streife
    const bravo = ST.allStreifen().find((x) => x.name === 'Bravo-1')!;
    ST.addStreifenMember(bravo.id, 'Bob Test');
    await call('laptop_streifen_removeMember', 1, bravo.id, 'Bob Test');
    await call('laptop_streifen_setStatus', 1, bravo.id, 'unavailable');
    expect(ST.streifenById(bravo.id)!.members).toEqual(['Bob Test']);
    expect(ST.streifenById(bravo.id)!.status).toBe('available');
    // Anlegen in der App der anderen Fraktion bleibt gesperrt
    await call('laptop_streifen_create', 2, 'Fremd', 71, 'lspd');
    expect(ST.allStreifen().some((x) => x.name === 'Fremd')).toBe(false);
  });
});

describe('ARMYPAT-Ergänzung: Oberfläche', () => {
  it('streifen-partner.js: eigene + vom Server markierte Partnerstreifen, Kennzeichnung relativ zur App', async () => {
    // @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
    const F = await import('../ui/src/components/window/laptopApps/streifen-partner.js');
    const list = [
      { id: 1, fractionID: 2, name: 'A' },
      { id: 2, fractionID: 7, name: 'B', partner: true, status: 'busy' },
      { id: 3, fractionID: 2, name: 'S', createdInSpecial: true },
      { id: 4, fractionID: 3, name: 'F', partner: true },
    ];
    expect(F.appStreifen(list, 2)).toEqual([
      { id: 1, fractionID: 2, name: 'A', status: 'available', partner: false },
      { id: 2, fractionID: 7, name: 'B', partner: true, status: 'busy' },
    ]);
    // Army-Liste ohne Partnermarkierung (Fremdeinsicht) erscheint nicht in der SAPD-App
    expect(F.appStreifen([{ id: 9, fractionID: 7, name: 'X' }], 2)).toEqual([]);
    // SAPD-Liste mit Army-Partner in der Army-App: Army-Einträge sind dort eigene
    expect(F.appStreifen([{ id: 1, fractionID: 2, name: 'A' }, { id: 2, fractionID: 7, name: 'B', partner: true }], 7)).toEqual([
      { id: 2, fractionID: 7, name: 'B', partner: false, status: 'available' },
    ]);
    expect(F.appStreifen([{ id: 1, fractionID: 3, name: 'F' }], 3)).toHaveLength(1); // FIB unverändert
    expect(F.appStreifen('kaputt', 2)).toEqual([]);
    expect(F.ownStreifenCount(F.appStreifen(list, 2))).toBe(1);
    expect(F.patrolFractionTag(2)).toBe('SAPD');
    expect(F.patrolFractionTag(7)).toBe('Army');
  });

  it('STREIFEN.vue/LSPD.vue/ARMY.vue: Kennzeichnung, Legende, nur Ansicht; Farben in beiden Designs', () => {
    const dir = 'ui/src/components/window/laptopApps/';
    const streifen = readFileSync(dir + 'STREIFEN.vue', 'utf8');
    expect(streifen).toContain('streifen_partner_legend');
    expect(streifen).toContain("'streifen_fraction_' + s.fractionID");
    expect(streifen).toContain('<div v-if="!selectedPartner" class="streifen_detail_actions">');
    expect(streifen).toContain('<div v-if="!selectedPartner" class="streifen_status_section">');
    expect(streifen.match(/!foreignApp && !selectedPartner/g)).toHaveLength(2);
    expect(streifen.match(/if \(!this\.displaySelectedStreifen \|\| this\.selectedPartner\) return;/g)).toHaveLength(8);
    // TABLETAPPS 15.12.2026: Streifen sind die eigene App „Streifen“ – sie filtert je gewählter Ansicht (Fraktion) mit
    // appStreifen (eigene + markierte Partnerstreifen, ohne Special-Tab); LSPD.vue/ARMY.vue/FIB.vue haben keinen Reiter mehr
    expect(readFileSync(dir + 'STREIFENAPP.vue', 'utf8')).toContain('appStreifen(parsed, this.current)');
    for (const file of ['LSPD.vue', 'ARMY.vue', 'FIB.vue']) expect(readFileSync(dir + file, 'utf8')).not.toContain('<STREIFEN');
    const css = readFileSync('ui/src/style/laptop_streifen.css', 'utf8');
    expect(css).toContain('.streifen_fraction_2');
    expect(css).toContain('.streifen_fraction_7');
    const gen = readFileSync('ui/src/style/theme/gen/laptop_streifen.css', 'utf8');
    expect(gen).toContain('body.theme-new .streifen_fraction_2');
  });
});
