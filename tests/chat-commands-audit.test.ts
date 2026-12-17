import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * PLY-07 / ADM-01 – Restliche Chat-Befehle aus ChatEvent.chat_send (admin/commands/vehicles.ts, items.ts, recovery.ts,
 * fraction-ranks.ts, player-misc.ts). Ablauftests mit nachgebildeten FiveM-Globals; ersetzt keinen Test auf einem FXServer.
 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const states = new Map<number, Record<string, unknown>>();
const inVeh = new Map<number, number>(); // Ped → Fahrzeug
const intoVehicle: [number, number, number][] = [];
const deleted = new Set<number>();
const weaponsGiven: [number, number, number][] = [];
const headings = new Map<number, number>();
let nextVeh = 1000;
let testServer = false;
let businessRows: Row[] = [];
let memberRows: Row[] = [];
/** 13.12.2026: DB-Zeile für die Freigabe von Dienstnummer/Codename (fraction/service-identity.ts) */
let identityRow: Row | null = null;
/** 13.12.2026: Codename in der DB schon vergeben (Offline-Inhaber) */
let codenameInDb = false;
const queriedSql: string[] = [];
/** 13.12.2026: hält die Fahrzeugart-Abfrage an, um Races in /aveh und /veh nachzustellen */
let vehTypeGate: Promise<void> | null = null;

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};
const stateOf = (e: number) => {
  const t = states.get(e) ?? {};
  states.set(e, t);
  return new Proxy(t, { get: (o, k) => (k === 'set' ? (key: string, v: unknown) => (o[key] = v) : o[k as string]) });
};

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: (e: number) => headings.get(e) ?? 90,
  SetEntityHeading: (e: number, h: number) => headings.set(e, h),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  SetEntityRoutingBucket: () => undefined,
  GetHashKey: hashOf,
  DoesEntityExist: (e: number) => e > 0 && !deleted.has(e),
  DeleteEntity: (e: number) => deleted.add(e),
  Player: () => ({ state: { set: () => undefined } }),
  Entity: (e: number) => ({ state: stateOf(e) }),
  CreateVehicleServerSetter: (_h: number, _t: string, x: number, y: number, z: number) => {
    const e = nextVeh++;
    coords.set(e, [x, y, z]);
    return e;
  },
  SetVehicleColours: () => undefined,
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleDoorsLocked: () => undefined,
  SetPedIntoVehicle: (ped: number, veh: number, seat: number) => intoVehicle.push([ped, veh, seat]),
  GetAllVehicles: () => [...coords.keys()].filter((e) => e >= 1000 && !deleted.has(e)),
  NetworkGetNetworkIdFromEntity: (e: number) => e + 50000,
  GiveWeaponToPed: (ped: number, hash: number, ammo: number) => weaponsGiven.push([ped, hash, ammo]),
  RemoveAllPedWeapons: () => undefined, // 13.12.2026: giveAll leert den Ped vorher (gegen Munitionsvermehrung)
  SetCurrentPedWeapon: () => undefined,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query(sql: string, params: readonly SqlParam[] = []): Promise<Row[]> {
    queriedSql.push(sql);
    // 13.12.2026: Special-Unit-Kern (fraction/special-unit.ts) sperrt Ziel/Chiefs mit FOR UPDATE – aus den Testcharakteren
    if (sql.includes('AS `chief`')) {
      const t = Object.values(C).find((x) => x.characterId === params[0]);
      return t ? [{ id: t.characterId, account_id: t.accountId, firstname: t.firstname, lastname: t.lastname, fractionID: t.fractionId, fracRank: t.fracRank, gtf: t.gtf ? 1 : 0, chief: t.swatchief ? 1 : 0, unit_commander: t.unitCommander ? 1 : 0, codename: t.swatcn }] : [];
    }
    if (sql.includes('AND `swatchief` = 1 FOR UPDATE')) {
      return Object.values(C).filter((x) => x.fractionId === params[0] && x.swatchief).map((x) => ({ id: x.characterId, account_id: x.accountId, firstname: x.firstname, lastname: x.lastname }));
    }
    if (sql.includes('FOR UPDATE')) return identityRow ? [identityRow] : [];
    if (sql.includes('WHERE LOWER(`swatcn`) = ?')) return codenameInDb ? [{ 1: 1 }] : [];
    if (sql.includes('FROM `vehicles` WHERE `vehicleName`')) {
      if (vehTypeGate) await vehTypeGate;
      return [{ vehicleType: 3 }];
    }
    // DISCORDSYNC 17.12.2026: /sf nur für bestehende Fraktionen (fraction/core.ts loadFractions)
    if (sql === 'SELECT * FROM `fraction`') return [2, 3, 12].map((id) => ({ id, name: 'F' + id, fractionGarage: null }));
    if (sql.includes('FROM `business` WHERE')) return businessRows;
    if (sql.includes('FROM `business_member`')) return memberRows;
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
type VehMod = typeof import('../src/server/vehicles/vehicle');
let V: VehMod;
let handleChat: typeof import('../src/server/chat/chat').handleChat;
let chars: typeof import('../src/server/character/character');
let dealer: typeof import('../src/server/vehicles/dealer');
const C: Record<string, Ch> = {};

async function say(c: Ch, message: string): Promise<void> {
  await handleChat({ p: c.player, c, message });
  await vi.advanceTimersByTimeAsync(0);
}
const to = (c: Ch, name: string) => emitted.filter((e) => e.target === c.player.id && e.name === name);
const notes = (c: Ch) => to(c, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { color: string; header: string; text: string });
const lastNote = (c: Ch) => notes(c).at(-1)?.text;
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
/** Schreibzugriffe ohne Admin-Log */
const dataSql = () => executed.filter((e) => !e.sql.includes('`log_admin`'));

function dbVehicle(id: number, over: Partial<Record<string, unknown>> = {}) {
  const v = new V.IvVehicle({ id, typeId: 1, vehicleName: 'sultan', displayName: 'Sultan', ownerCharacterID: 0, numberPlate: 'LS' + id, x: 0, y: 0, z: 0, r: 0, fuel: 20, fuelMax: 60, km: 12.34567, ...over });
  v.spawn();
  V.addVehicle(v);
  return v;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  V = await import('../src/server/vehicles/vehicle');
  dealer = await import('../src/server/vehicles/dealer');
  handleChat = (await import('../src/server/chat/chat')).handleChat;
  await (await import('../src/server/fraction/core')).loadFractions(fakeDb as never);
  (await import('../src/server/admin/commands')).registerAdminCommands();
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone' },
    { itemID: 50, name: 'Wasser' },
    { itemID: 368, name: 'Notizblock' },
  ]);
  const { players } = await import('../src/server/core/player');
  const mk = (key: string, src: number, level: number, extra: Partial<Ch> = {}) => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    p.data.set('adminlevel', level);
    coords.set(src, [src * 100, 0, 0]);
    const c = new chars.Character(p, p.accountId, src * 7);
    c.firstname = 'Vor' + key;
    c.lastname = 'Nach' + key;
    c.loaded = true;
    Object.assign(c, extra);
    chars.characters.set(p.accountId, c);
    C[key] = c;
  };
  mk('Spieler', 1, 0);
  mk('Gd', 2, 0); // ADMINLEITER 17.12.2026: Gamedesigner = Zusatzrolle (Rechte „ab allen Teamrängen“), kein Adminrang
  players.get(2).data.set('roles', ['gamedesign']);
  mk('Sup', 3, 3, { aduty: true });
  mk('Mod', 4, 4);
  mk('Admin', 5, 5);
  mk('Super', 6, 6);
  mk('Mgr', 7, 7);
  mk('Lspd', 8, 0, { fractionId: 2, fracRank: 12 });
  mk('Cop', 9, 0, { fractionId: 2, fracRank: 3, gtf: true });
  mk('Fib', 11, 0, { fractionId: 3, fracRank: 5 });
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  weaponsGiven.length = 0;
  intoVehicle.length = 0;
  inVeh.clear();
  testServer = false;
});

describe('Admin-Fahrzeuge /aveh und /veh', () => {
  it('/aveh ab Level 1: Oppressor mit ID −10000·charID, zweiter Aufruf entfernt ihn', async () => {
    await say(C.Spieler!, '/aveh');
    expect(V.vehicleById(-10000 * C.Spieler!.characterId)).toBeUndefined();
    const gd = C.Gd!;
    await say(gd, '/aveh');
    const v = V.vehicleById(-10000 * gd.characterId)!;
    expect(v).toBeDefined();
    expect(v.modelName).toBe('Oppressor2');
    expect([v.plate, v.displayName, v.primaryColor, v.ownerCharacterId, v.fractionId, v.locked, v.engine]).toEqual(['ADMIN', 'ADMINVEHICLE', 150, gd.characterId, -1, false, true]);
    await vi.advanceTimersByTimeAsync(250);
    expect(intoVehicle).toContainEqual([gd.player.ped, v.entity, -1]);
    // nichts in die Datenbank (Bestand: spawned)
    await v.saveSync();
    await v.savePosition();
    v.gloveBox.add(50, 1);
    expect(dataSql()).toHaveLength(0);
    const ent = v.entity;
    await say(gd, '/aveh');
    expect(V.vehicleById(-10000 * gd.characterId)).toBeUndefined();
    expect(deleted.has(ent)).toBe(true);
  });

  it('/veh ab Level 3: erzeugt −charID, zweiter Aufruf tauscht das Modell mit rotem Neon', async () => {
    await say(C.Gd!, '/veh sultan');
    expect(V.vehicleById(-C.Gd!.characterId)).toBeUndefined();
    const sup = C.Sup!;
    await say(sup, '/veh Sultan');
    const v = V.vehicleById(-sup.characterId)!;
    expect(v.modelName).toBe('sultan'); // Bestand: checkWord (klein)
    const first = v.entity;
    v.fuel = 3;
    await say(sup, '/veh buzzard');
    expect(V.vehicleById(-sup.characterId)).toBe(v);
    expect(deleted.has(first)).toBe(true);
    expect(v.entity).not.toBe(first);
    expect(V.vehicleByEntity(v.entity)).toBe(v);
    expect(v.vehicleType).toBe(3); // aus `vehicles` für CreateVehicleServerSetter
    expect([v.modelName, v.fuel, v.primaryColor]).toEqual(['buzzard', 100, 0]);
    expect(states.get(v.entity)!.neon).toEqual([255, 0, 0]);
    V.despawnAndForget(v);
  });

  // 13.12.2026 (F1): Race über die DB-Abfrage der Fahrzeugart
  it('doppeltes /aveh während der Abfrage erzeugt genau ein Fahrzeug (kein verwaistes Entity)', async () => {
    const mod = C.Mod!;
    let release!: () => void;
    vehTypeGate = new Promise((r) => (release = r));
    const before = nextVeh;
    const first = handleChat({ p: mod.player, c: mod, message: '/aveh' });
    const second = handleChat({ p: mod.player, c: mod, message: '/aveh' });
    await vi.advanceTimersByTimeAsync(0);
    release();
    vehTypeGate = null;
    await Promise.all([first, second]);
    expect(nextVeh - before).toBe(1);
    const v = V.vehicleById(-10000 * mod.characterId)!;
    expect(v.exists()).toBe(true);
    // danach funktioniert das Umschalten wieder normal
    await say(mod, '/aveh');
    expect(V.vehicleById(-10000 * mod.characterId)).toBeUndefined();
  });

  it('/veh: wird das Fahrzeug während der Abfrage entfernt, entsteht kein neues', async () => {
    const adm = C.Admin!;
    await say(adm, '/veh sultan');
    const v = V.vehicleById(-adm.characterId)!;
    let release!: () => void;
    vehTypeGate = new Promise((r) => (release = r));
    const before = nextVeh;
    const pending = handleChat({ p: adm.player, c: adm, message: '/veh buzzard' });
    await vi.advanceTimersByTimeAsync(0);
    expect(v.exists()).toBe(true); // erst nach der Abfrage despawnen
    V.despawnAndForget(v); // z. B. /dv eines anderen Teammitglieds
    release();
    vehTypeGate = null;
    await pending;
    expect(nextVeh).toBe(before);
    expect(V.vehicleById(-adm.characterId)).toBeUndefined();
  });

  it('/veh ohne Fahrzeug: erscheint während der Abfrage eines unter der ID, wird kein zweites registriert', async () => {
    const sup = C.Super!;
    let release!: () => void;
    vehTypeGate = new Promise((r) => (release = r));
    const pending = handleChat({ p: sup.player, c: sup, message: '/veh sultan' });
    await vi.advanceTimersByTimeAsync(0);
    const other = dbVehicle(-sup.characterId); // gleiche ID bereits belegt
    const before = nextVeh;
    release();
    vehTypeGate = null;
    await pending;
    expect(nextVeh).toBe(before);
    expect(V.vehicleById(-sup.characterId)).toBe(other);
    V.despawnAndForget(other);
  });
});

describe('/fixveh, /getveh, /gotoveh', () => {
  it('/fixveh im Fahrzeug: Tank voll, Schäden zurück, veh_fix an alle; unter Level 3 nichts', async () => {
    const v = dbVehicle(501);
    v.health = 200;
    v.wheels = [1, 1, 0, 0];
    inVeh.set(C.Gd!.player.ped, v.entity);
    await say(C.Gd!, '/fixveh');
    expect(v.health).toBe(200);
    inVeh.set(C.Sup!.player.ped, v.entity);
    await say(C.Sup!, '/fixveh');
    expect([v.fuel, v.health, v.wheels]).toEqual([60, 1000, [0, 0, 0, 0]]);
    expect(emitted.find((e) => e.name === 'veh_fix' && e.target === -1)!.args).toEqual([v.entity + 50000]);
    expect(lastNote(C.Sup!)).toBe('Das Fahrzeug wurde repariert!');
    V.despawnAndForget(v);
  });

  it('/fixveh zu Fuß repariert alle Fahrzeuge in 3 m, ohne Tank', async () => {
    const near = dbVehicle(502);
    const far = dbVehicle(503);
    coords.set(near.entity, [301, 0, 0]);
    coords.set(far.entity, [310, 0, 0]);
    near.health = far.health = 100;
    await say(C.Sup!, '/fixveh');
    expect([near.health, near.fuel, far.health]).toEqual([1000, 20, 100]);
    V.despawnAndForget(near);
    V.despawnAndForget(far);
  });

  it('/getveh holt das Fahrzeug und speichert die Position; /gotoveh teleportiert zum Fahrzeug', async () => {
    const v = dbVehicle(504);
    coords.set(v.entity, [5, 5, 5]);
    await say(C.Gd!, '/getveh 504');
    expect(coords.get(v.entity)).toEqual([5, 5, 5]);
    await say(C.Sup!, '/getveh abc');
    await say(C.Sup!, '/getveh 504');
    expect(coords.get(v.entity)).toEqual([300, 0, 0]);
    expect(lastNote(C.Sup!)).toBe('Du hast das Fahrzeug mit der ID 504 zu dir teleportiert!');
    await vi.advanceTimersByTimeAsync(600);
    expect(sqls('UPDATE `character_vehicles` SET `fuel`')[0]!.params).toEqual([20, 300, 0, 0, 90, 504]);
    coords.set(v.entity, [7, 8, 9]);
    await say(C.Sup!, '/gotoveh 504');
    expect(coords.get(C.Sup!.player.ped)).toEqual([7, 8, 9]);
    expect(lastNote(C.Sup!)).toBe('VorSup NachSup(Acc3) hat sich zu dem Fahrzeug mit der ID 504 teleportiert!');
    coords.set(C.Sup!.player.ped, [300, 0, 0]);
    V.despawnAndForget(v);
  });
});

describe('/dv, /dvr, /mveh, /dvm', () => {
  it('/dv ohne ID braucht jetzt Level 3 (Bestand: jeder Spieler) und parkt parametrisiert ein', async () => {
    const v = dbVehicle(601, { km: 12.34567, fuel: 20.456 });
    inVeh.set(C.Spieler!.player.ped, v.entity);
    await say(C.Spieler!, '/dv');
    expect(V.vehicleById(601)).toBe(v);
    inVeh.set(C.Sup!.player.ped, v.entity);
    await say(C.Sup!, '/dv');
    expect(V.vehicleById(601)).toBeUndefined();
    expect(executed[0]).toEqual({ sql: 'UPDATE `character_vehicles` SET `inGarage` = 1, `engine` = 0, `km` = ?, `fuel` = ? WHERE `id` = ?', params: [12.346, 20.46, 601] });
    expect(lastNote(C.Sup!)).toBe('Das Fahrzeug mit der ID 601 wurde eingeparkt!');
  });

  it('/dv ID parkt ein, negative ID entfernt Admin-Fahrzeuge ohne Datenbank', async () => {
    dbVehicle(602);
    await say(C.Gd!, '/dv 602');
    expect(V.vehicleById(602)).toBeDefined();
    await say(C.Sup!, '/dv 602');
    expect(V.vehicleById(602)).toBeUndefined();
    expect(dataSql()).toHaveLength(1);
    await say(C.Sup!, '/veh sultan');
    executed.length = 0;
    await say(C.Sup!, `/dv ${-C.Sup!.characterId}`);
    expect(V.vehicleById(-C.Sup!.characterId)).toBeUndefined();
    expect(dataSql()).toHaveLength(0);
    expect(lastNote(C.Sup!)).toBe(`Das Fahrzeug mit der ID ${-C.Sup!.characterId} wurde eingeparkt!`);
  });

  it('/dvr parkt registrierte und löscht freie Fahrzeuge im Radius', async () => {
    await say(C.Sup!, '/dvr');
    expect(lastNote(C.Sup!)).toBe('Nutze: /dvr [Radius]');
    await say(C.Sup!, '/dvr x');
    expect(lastNote(C.Sup!)).toBe('Ungültiger Radius!');
    const a = dbVehicle(603);
    coords.set(a.entity, [302, 0, 0]);
    const free = nextVeh++;
    coords.set(free, [304, 0, 0]);
    const far = dbVehicle(604);
    coords.set(far.entity, [400, 0, 0]);
    await say(C.Sup!, '/dvr 5,5');
    expect(lastNote(C.Sup!)).toBe('2 Fahrzeuge im Umkreis von 5.5m eingeparkt!');
    expect(deleted.has(free)).toBe(true);
    expect(V.vehicleById(603)).toBeUndefined();
    expect(V.vehicleById(604)).toBe(far);
    V.despawnAndForget(far);
  });

  it('/mveh und /dvm ab Level 5', async () => {
    await say(C.Mod!, '/mveh adder');
    expect(dataSql()).toHaveLength(0);
    const before = nextVeh;
    await say(C.Admin!, '/mveh adder');
    const ent = before;
    expect(states.get(ent)!.engine).toBe(true);
    const { multiVehicleModel } = await import('../src/server/admin/commands/vehicles');
    expect(multiVehicleModel(ent)).toBe('adder');
    await say(C.Mod!, '/dvm');
    expect(deleted.has(ent)).toBe(false);
    await say(C.Admin!, '/dvm');
    expect(deleted.has(ent)).toBe(true);
    expect(multiVehicleModel(ent)).toBeUndefined();
  });
});

describe('/sfv, /refreshveh, /mod', () => {
  it('/sfv ab Level 6 legt Fraktionsfahrzeuge parametrisiert an, höchstens 100', async () => {
    await say(C.Admin!, '/sfv 2 1 5 2 0 1');
    await say(C.Super!, '/sfv 2 1 5');
    await say(C.Super!, '/sfv 2 1 5 101 0 1');
    expect(dataSql()).toHaveLength(0);
    await say(C.Super!, '/sfv 2 7 5 2 12 13');
    const ins = sqls('INSERT INTO `character_vehicles`');
    expect(ins).toHaveLength(2);
    expect(ins[0]!.params).toEqual([5, 12, 13, 7, 2]);
    expect(lastNote(C.Super!)).toBe('Fahrzeug hinzugefügt!');
  });

  it('/refreshveh nur für Level 7: rotiert und lädt das Angebot neu', async () => {
    dealer.setDealers([
      { id: 9, name: 'Test', ped: 'a', x: 0, y: 0, z: 0, r: 0, money: 0, cam: { x: 0, y: 0, z: 0 }, veh: { x: 0, y: 0, z: 0, r: 0 }, maxVehicles: 3, ignoreReroll: false, nextRotate: new Date(0), offers: [] },
    ]);
    await say(C.Super!, '/refreshveh');
    expect(dataSql()).toHaveLength(0);
    await say(C.Mgr!, '/refreshveh');
    expect(executed[0]).toEqual({ sql: 'DELETE FROM `vehicleshop_vehicles` WHERE `vehicleshopID` = ?', params: [9] });
    expect(sqls('UPDATE `vehicleshop` SET `nextRotate`')).toHaveLength(1);
    expect(lastNote(C.Mgr!)).toBe('Acc7 hat die Rotation der Fahrzeuge durchgeführt!');
  });

  it('/mod nur auf dem Testserver ab Level 7, setzt das Tuningteil per State Bag', async () => {
    const v = dbVehicle(605);
    inVeh.set(C.Mgr!.player.ped, v.entity);
    await say(C.Mgr!, '/mod 11 3');
    expect(states.get(v.entity)!.mods).toEqual([]);
    testServer = true;
    await say(C.Mgr!, '/mod 11 3');
    expect(states.get(v.entity)!.mods).toEqual([[11, 3]]);
    expect(v.tuning.size).toBe(0); // nicht gespeichert
    V.despawnAndForget(v);
  });
});

describe('/giveitem, /giveall, /rocket, /rocketall', () => {
  it('/giveitem: Rechte, Syntax, Anzahl ≥ 1, Item und Ziel', async () => {
    await say(C.Mod!, '/giveitem VorSpieler NachSpieler 50 2');
    expect(lastNote(C.Mod!)).toBe('Deine Rechte reichen hierfür nicht aus.');
    await say(C.Admin!, '/giveitem VorSpieler');
    expect(lastNote(C.Admin!)).toBe('Benutzung: /giveitem [Vorname Nachname|Accountname] [ItemID] [Anzahl]');
    await say(C.Admin!, '/giveitem VorSpieler NachSpieler 50');
    expect(lastNote(C.Admin!)).toBe('ItemID und Anzahl müssen Zahlen sein!');
    await say(C.Admin!, '/giveitem VorSpieler NachSpieler x 2');
    expect(lastNote(C.Admin!)).toBe('ItemID und Anzahl müssen Zahlen sein!');
    await say(C.Admin!, '/giveitem VorSpieler NachSpieler 50 -5');
    expect(lastNote(C.Admin!)).toBe('Die Anzahl muss mindestens 1 sein!');
    await say(C.Admin!, '/giveitem VorSpieler NachSpieler 999 2');
    expect(lastNote(C.Admin!)).toBe('Es gibt kein Item mit dieser ID!');
    await say(C.Admin!, '/giveitem Niemand Da 50 2');
    expect(lastNote(C.Admin!)).toBe('Der angegebene Spieler wurde nicht gefunden oder ist offline.');
    const before = C.Spieler!.inv.getItemAmount(50);
    await say(C.Admin!, '/giveitem VorSpieler NachSpieler 50 2');
    expect(C.Spieler!.inv.getItemAmount(50)).toBe(before + 2);
    expect(lastNote(C.Admin!)).toBe('Du hast VorSpieler NachSpieler 2x Wasser gegeben!');
    expect(lastNote(C.Spieler!)).toBe('Ein Admin hat dir 2x Wasser gegeben.');
  });

  it('/giveall ab Level 6 an alle mit Ankündigung', async () => {
    await say(C.Admin!, '/giveall 50 1');
    const before = C.Cop!.inv.getItemAmount(50);
    await say(C.Super!, '/giveall 50 3');
    expect(C.Cop!.inv.getItemAmount(50)).toBe(before + 3);
    const ann = to(C.Spieler!, 'announce_send').map((e) => JSON.parse(String(e.args[0])) as { text: string; color: string });
    expect(ann.at(-1)).toMatchObject({ text: 'Acc6 gibt jedem: 3xWasser', color: '#773f3f' });
    expect(lastNote(C.Super!)).toBe('Du hast allen 3xWasser gegeben!');
  });

  it('/rocket und /rocketall ab Level 6; Feuerwerk führt nicht mehr zum Bann', async () => {
    await say(C.Admin!, '/rocket');
    expect(weaponsGiven).toHaveLength(0);
    await say(C.Super!, '/rocket');
    expect(weaponsGiven).toEqual([[C.Super!.player.ped, hashOf('WEAPON_FIREWORK'), 5]]);
    await say(C.Super!, '/rocketall');
    expect(weaponsGiven.filter((w) => w[2] === 3).length).toBeGreaterThanOrEqual(Object.keys(C).length);
    const { onWeaponSwitch } = await import('../src/server/weapons/index');
    await onWeaponSwitch(C.Spieler!, 'Unarmed', 'Firework', null);
    expect(to(C.Spieler!, 'switch_weapon').at(-1)!.args).toEqual([true]);
    expect(lastNote(C.Spieler!)).not.toBe('Bye Bye!');
  });
});

describe('/revive, /reviveall, /uncuff, /remped', () => {
  it('/revive ab Level 4 belebt, entfernt den Notruf des Patienten und informiert Medics', async () => {
    const t = C.Spieler!;
    const medic = C.Fib!;
    medic.fmedic = true;
    medic.duty = true;
    t.dead = true;
    t.respawn = true;
    t.deathTime = 5;
    t.inv.addItem(4, 1);
    const calls = await import('../src/server/death/medic-calls');
    calls.clearMedicCalls();
    calls.addMedicCall(t);
    expect(calls.medicCalls()).toHaveLength(1);
    await say(C.Sup!, '/revive VorSpieler NachSpieler');
    expect(t.dead).toBe(true);
    await say(C.Mod!, '/revive vorspieler nachspieler');
    expect([t.dead, t.respawn, t.deathTime, t.health, t.foodLevel]).toEqual([false, false, 0, 100, 100]);
    expect(calls.medicCalls()).toHaveLength(0);
    expect(lastNote(C.Mod!)).toBe('Acc1 wurde wiederbelebt!');
    expect(lastNote(t)).toBe('Dir wurde eine neue Chance gewährt!');
    expect(lastNote(medic)).toBe('VorSpieler NachSpieler konnte behandelt werden!');
    const order = emitted.filter((e) => e.target === t.player.id).map((e) => e.name);
    expect(order.indexOf('window_force')).toBeLessThan(order.indexOf('player_setDeath'));
    expect(to(t, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    medic.fmedic = false;
    medic.duty = false;
  });

  it('/reviveall ab Level 6 belebt alle (Bestand: nur den ersten)', async () => {
    C.Cop!.dead = true;
    C.Lspd!.dead = true;
    await say(C.Super!, '/reviveall');
    expect(C.Cop!.dead).toBe(true); // Bestand verlangt zwei (ungenutzte) Wörter
    await say(C.Admin!, '/reviveall a b');
    expect(C.Cop!.dead).toBe(true);
    await say(C.Super!, '/reviveall a b');
    expect([C.Cop!.dead, C.Lspd!.dead]).toEqual([false, false]);
    expect(sqls('INSERT INTO `log_admin`').filter((e) => String(e.params[2]).includes('alle Spieler wiederbelebt'))).toHaveLength(1);
  });

  it('/uncuff ab Level 3 nur im Admindienst; Client wird entfesselt', async () => {
    const t = C.Cop!;
    t.cuffed = true;
    t.policeCuffed = true;
    await say(C.Mod!, '/uncuff VorCop NachCop'); // Level 4, aber nicht im Dienst
    expect(t.cuffed).toBe(true);
    await say(C.Sup!, '/uncuff VorCop NachCop');
    expect([t.cuffed, t.policeCuffed]).toEqual([false, false]);
    expect(to(t, 'player_setCuffed').at(-1)!.args).toEqual([false]);
    expect(lastNote(C.Sup!)).toBe('Du hast VorCop NachCop(Acc9) entfesselt!');
  });

  it('/remped ab Level 5: Ziel bzw. selbst, Maske ab und Aussehen neu', async () => {
    await say(C.Mod!, '/remped VorCop NachCop');
    expect(to(C.Cop!, 'iv:skin:apply')).toHaveLength(0);
    await say(C.Admin!, '/remped VorCop NachCop');
    expect(to(C.Cop!, 'iv:skin:component')[0]!.args).toEqual([1, 0, 0]);
    expect(to(C.Cop!, 'iv:skin:apply')).toHaveLength(1);
    await say(C.Admin!, '/remped');
    expect(to(C.Admin!, 'iv:skin:apply')).toHaveLength(1);
  });
});

describe('/dienstnummer, /chief, /codename', () => {
  it("/dienstnummer: Rang 9+, eigene Fraktion, 1–9999 ohne führende Null, serverweit eindeutig, none = '', Protokoll", async () => {
    await say(C.Cop!, '/dienstnummer VorCop NachCop 12');
    expect(lastNote(C.Cop!)).toBe('Du hast keine Berechtigung diesen Befehl zu benutzen.');
    const boss = C.Lspd!;
    await say(boss, '/dienstnummer VorFib NachFib 12');
    expect(lastNote(boss)).toBe('Du kannst die Dienstnummer nur für Mitglieder deiner eigenen Fraktion ändern.');
    await say(boss, '/dienstnummer VorCop NachCop 1a');
    expect(lastNote(boss)).toBe('Die Dienstnummer darf nur aus Ziffern bestehen.');
    await say(boss, '/dienstnummer VorCop NachCop 0123');
    expect(lastNote(boss)).toBe('Die Dienstnummer muss eine Zahl zwischen 1 und 9999 sein (keine führenden Nullen).');
    await say(boss, "/dienstnummer VorCop NachCop 1'--");
    expect(dataSql()).toHaveLength(0);
    await say(boss, '/dienstnummer VorCop NachCop 42');
    expect(C.Cop!.dienstnummer).toBe('42');
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `dienstnummer` = ? WHERE `id` = ? AND `fractionID` = ?', params: ['42', C.Cop!.characterId, 2] });
    expect(executed[1]!.sql).toContain('INSERT INTO `log_service_number`');
    expect(executed[1]!.params).toEqual([2, C.Cop!.characterId, 'VorCop NachCop', '', '42', boss.characterId, 'VorLspd NachLspd', 'command']);
    await say(boss, '/dienstnummer VorLspd NachLspd 42');
    expect(lastNote(boss)).toBe('Die Dienstnummer 42 ist bereits an VorCop NachCop vergeben.');
    // 13.12.2026: serverweit eindeutig – auch eine Nummer aus einer anderen Fraktion ist belegt
    C.Fib!.dienstnummer = '77';
    await say(boss, '/dienstnummer VorCop NachCop 77');
    expect(lastNote(boss)).toBe('Die Dienstnummer 77 ist bereits an VorFib NachFib vergeben.');
    C.Fib!.dienstnummer = '';
    await say(boss, '/dienstnummer VorCop NachCop none');
    expect(C.Cop!.dienstnummer).toBe('');
    // Spalte NOT NULL: '' statt NULL (NULL scheiterte unter STRICT_TRANS_TABLES)
    expect(executed.at(-2)).toEqual({ sql: 'UPDATE `characters` SET `dienstnummer` = ? WHERE `id` = ? AND `fractionID` = ?', params: ['', C.Cop!.characterId, 2] });
    expect(executed.at(-1)!.params.slice(3, 5)).toEqual(['42', '']);
  });

  it('/chief: Rang 12, ungültiges Ziel setzt den amtierenden Chief nicht mehr ab', async () => {
    const boss = C.Lspd!;
    await say(C.Cop!, '/chief VorCop NachCop');
    expect(lastNote(C.Cop!)).toBe('Du hast keine Berechtigung diesen Befehl zu benutzen.');
    await say(boss, '/chief VorCop NachCop');
    expect(C.Cop!.swatchief).toBe(true);
    expect(lastNote(boss)).toBe('VorCop NachCop wurde zum SWAT Chief ernannt.');
    expect(lastNote(C.Cop!)).toBe('Du wurdest zum SWAT Chief ernannt!');
    await say(boss, '/chief Niemand Da');
    expect(lastNote(boss)).toBe('Spieler nicht gefunden (Vor- und Nachname oder Accountname).');
    await say(boss, '/chief VorFib NachFib');
    expect(lastNote(boss)).toBe('Der Spieler gehört nicht zur richtigen Fraktion.');
    expect(C.Cop!.swatchief).toBe(true);
    await say(boss, '/chief none');
    expect(C.Cop!.swatchief).toBe(false);
    // 13.12.2026: gemeinsamer Kern (fraction/special-unit.ts) – Transaktion + Protokoll log_special_unit
    expect(sqls('UPDATE `characters` SET `swatchief` = 0 WHERE `id` = ?').at(-1)!.params).toEqual([C.Cop!.characterId]);
    expect(sqls('INSERT INTO `log_special_unit`').at(-1)!.params.slice(0, 2)).toEqual([2, 'chief']);
    expect(lastNote(boss)).toBe('Der aktuelle SWAT Chief wurde entfernt.');
  });

  it('/codename: Rang 10 oder Chief, nur GTF, nur Buchstaben, Präfix und eindeutig', async () => {
    await say(C.Fib!, '/codename VorFib NachFib adler');
    expect(lastNote(C.Fib!)).toBe('Du hast keine Berechtigung diesen Befehl zu benutzen.');
    await say(C.Spieler!, '/codename a b c');
    expect(lastNote(C.Spieler!)).toBe('Dieser Befehl ist nur für SAPD (SWAT), FIB (HRT), Army (SF) oder Secret Service verfügbar.');
    const boss = C.Lspd!;
    await say(boss, '/codename VorLspd NachLspd adler');
    expect(lastNote(boss)).toBe('VorLspd NachLspd ist kein GTF-Mitglied.');
    await say(boss, '/codename VorCop NachCop adl3r');
    expect(lastNote(boss)).toBe('Der Codename darf nur Buchstaben enthalten (A-Z).');
    await say(boss, '/codename VorCop NachCop Adler');
    expect(C.Cop!.swatcn).toBe('SWAT_ADLER');
    // 13.12.2026: gemeinsamer Weg mit dem Laptop (fraction/codename.ts) – speichert nur in eigener Fraktion + Unit
    // SPECIAL-Verwaltung 15.12.2026: zusätzlich Special-Duty-Protokoll (faction_service_log, owner_type 2) – hier ausgeblendet
    const core = executed.filter((e) => !e.sql.startsWith('INSERT INTO `faction_service_log`'));
    expect(core.at(-2)).toEqual({ sql: 'UPDATE `characters` SET `swatcn` = ? WHERE `id` = ? AND `fractionID` = ? AND `gtf` = 1', params: ['SWAT_ADLER', C.Cop!.characterId, 2] });
    // Protokoll in derselben Transaktion (V062 log_special_unit)
    expect(core.at(-1)!.params).toEqual([2, 'codename', C.Cop!.characterId, 'VorCop NachCop', '', 'SWAT_ADLER', C.Lspd!.characterId, 'VorLspd NachLspd', 'command']);
    expect(lastNote(C.Cop!)).toBe('Dir wurde der SWAT-Codename SWAT_ADLER zugewiesen.');
    // gleicher Codename wie bisher: Hinweis statt „bereits vergeben“ (Bestand zählte das Ziel selbst mit), nichts gespeichert
    const n = executed.length;
    await say(boss, '/codename VorCop NachCop adler');
    expect(lastNote(boss)).toBe('VorCop NachCop hat bereits den Codename SWAT_ADLER.');
    expect(executed.length).toBe(n);
    // Präfix mitgetippt wird entfernt, zu lang wird abgelehnt (Spalte varchar(50) − Präfix)
    await say(boss, '/codename VorCop NachCop swat_adler');
    expect(lastNote(boss)).toBe('VorCop NachCop hat bereits den Codename SWAT_ADLER.');
    await say(boss, '/codename VorCop NachCop ' + 'a'.repeat(46));
    expect(lastNote(boss)).toBe('Der Codename darf höchstens 45 Buchstaben lang sein (ohne Präfix).');
    await say(boss, '/codename VorCop NachCop none');
    expect(C.Cop!.swatcn).toBe('');
    // 13.12.2026: '' statt NULL – die Codename-Spalten sind NOT NULL (NULL scheiterte unter STRICT_TRANS_TABLES)
    expect(executed.filter((e) => !e.sql.startsWith('INSERT INTO `faction_service_log`')).at(-2)!.params).toEqual(['', C.Cop!.characterId, 2]); // SPECIAL-Verwaltung 15.12.2026: ohne Special-Protokoll
  });
});

describe('/note und /att', () => {
  it('/note: Länge, Notizblock, Fahrzeug, Besitz; Text parametrisiert, Notizblock verbraucht', async () => {
    const c = C.Cop!;
    await say(c, '/note');
    expect(lastNote(c)).toBe('Benutzung: /note [Text]');
    await say(c, '/note elfzeichen!');
    expect(lastNote(c)).toBe('Die Notiz darf maximal 10 Zeichen lang sein!');
    await say(c, "/note x'");
    expect(lastNote(c)).toBe('Du besitzt keinen Notizblock!');
    c.inv.addItem(368, 2);
    await say(c, "/note x'");
    expect(lastNote(c)).toBe('Du musst in einem Fahrzeug sitzen!');
    const foreign = dbVehicle(701, { ownerCharacterID: 999 });
    inVeh.set(c.player.ped, foreign.entity);
    await say(c, "/note x'");
    expect(lastNote(c)).toBe('Du hast keine Berechtigung für dieses Fahrzeug!');
    const own = dbVehicle(702, { ownerCharacterID: c.characterId, displayName: 'Sultan', numberPlate: 'LS1' });
    inVeh.set(c.player.ped, own.entity);
    executed.length = 0;
    await say(c, "/note Hallo x'");
    expect(executed[0]).toEqual({ sql: 'UPDATE `character_vehicles` SET `note` = ? WHERE `id` = ?', params: ["hallo x'", 702] });
    expect(own.note).toBe("hallo x'");
    expect(lastNote(c)).toBe("Notiz für 'Sultan' (LS1) gespeichert: 'hallo x''");
    expect(c.inv.getItemAmount(368)).toBe(1);
    V.despawnAndForget(foreign);
    V.despawnAndForget(own);
  });

  it('/note Business-Fahrzeug nur für den Besitzer', async () => {
    const c = C.Cop!;
    const v = dbVehicle(703, { businessID: 5 });
    inVeh.set(c.player.ped, v.entity);
    businessRows = [{ id: 5, name: 'Firma', money: 0, ownHouse: 0 }];
    memberRows = [{ owner: 0, coOwner: 1, bankPermission: 0 }];
    await say(c, '/note test');
    expect(lastNote(c)).toBe('Nur der Business-Besitzer kann dies!');
    memberRows = [{ owner: 1, coOwner: 0, bankPermission: 0 }];
    await say(c, '/note test');
    expect(v.note).toBe('test');
    businessRows = [];
    memberRows = [];
    V.despawnAndForget(v);
  });

  it('/att hängt das Objekt des Bestands an (nur mit Zahl)', async () => {
    await say(C.Spieler!, '/att');
    expect(to(C.Spieler!, 'attatchment_add')).toHaveLength(0);
    await say(C.Spieler!, '/att 3');
    expect(to(C.Spieler!, 'attatchment_add')[0]!.args).toEqual([57005, 1338703913, [-0.05, 0.368, 0.22], [0, 30, 90]]);
  });
});

describe('/close', () => {
  it('ist im Support-Chat-Zweig von chat.ts portiert, nicht als eigener Befehl', async () => {
    const { commandHandler } = await import('../src/server/chat/registry');
    expect(commandHandler('/close')).toBeUndefined();
  });
});

describe('Dienstidentität: Freigabe beim Fraktionswechsel und Codename-Prüfung (13.12.2026)', () => {
  it('/codename: Offline-Inhaber in der DB blockiert die Vergabe', async () => {
    codenameInDb = true;
    await say(C.Lspd!, '/codename VorCop NachCop falke');
    codenameInDb = false;
    expect(lastNote(C.Lspd!)).toBe('Der Codename SWAT_FALKE ist bereits vergeben.');
    expect(C.Cop!.swatcn).toBe('');
  });

  it('/sf: Wechsel der Fraktion gibt Dienstnummer und Codename frei (DB, Speicher, log_service_number), Rangänderung nicht', async () => {
    const cop = C.Cop!;
    Object.assign(cop, { fractionId: 2, fracRank: 3, dienstnummer: '17', swatcn: 'SWAT_ADLER' });
    identityRow = { firstname: 'VorCop', lastname: 'NachCop', dienstnummer: '17', swatcn: 'SWAT_ADLER', hrtcn: '', sfcn: '', secrservcn: '' };
    queriedSql.length = 0;
    await say(C.Mgr!, '/sf 9 2 4');
    expect(queriedSql.some((q) => q.includes('FOR UPDATE'))).toBe(false);
    expect(cop.dienstnummer).toBe('17');
    await say(C.Mgr!, '/sf 9 3 4');
    identityRow = null;
    expect(cop).toMatchObject({ fractionId: 3, fracRank: 4, dienstnummer: '', swatcn: '', hrtcn: '', sfcn: '', secrservcn: '' });
    expect(sqls("SET `dienstnummer` = '', `swatcn` = ''")[0]!.params).toEqual([cop.characterId]);
    const log = sqls('INSERT INTO `log_service_number`')[0]!;
    expect(log.params).toEqual([2, cop.characterId, 'VorCop NachCop', '17', '', C.Mgr!.characterId, 'VorMgr NachMgr', 'sf']);
    Object.assign(cop, { fractionId: 2, fracRank: 3 });
  });

  it('13.12.2026 /sf: Mitglieder-Cap erreicht → nur Hinweis, Admin setzt trotzdem (Übersteuerung)', async () => {
    const S = await import('../src/server/core/server-settings');
    const cop = C.Cop!;
    try {
      await S.setSetting(fakeDb as unknown as Parameters<typeof S.setSetting>[0], 'fraction.memberCap.fib', 1, 1); // FIB hat schon C.Fib → voll
      await say(C.Mgr!, '/sf 9 3 4');
      expect(cop.fractionId).toBe(3);
      expect(notes(C.Mgr!).map((n) => n.text)).toContain('Die Fraktion hat ihre Mitgliederobergrenze bereits erreicht (1/1). Wird trotzdem gesetzt (Admin-Übersteuerung).');
      emitted.length = 0;
      await say(C.Mgr!, '/sf 9 3 5'); // nur Rangänderung in derselben Fraktion → kein Hinweis
      expect(notes(C.Mgr!).some((n) => n.text.includes('Mitgliederobergrenze'))).toBe(false);
    } finally {
      S.resetSettingValues();
      Object.assign(cop, { fractionId: 2, fracRank: 3 });
    }
  });
});
