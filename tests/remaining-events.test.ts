import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/**
 * Restliche Server-Events: fremdes Inventar/Ausweise (SEC-93, BUG-136), Einladen (SEC-94), Ja/Nein-Schalter (SEC-95),
 * Sirene/Wegpunkt.
 */
const emitted: { name: string; target: unknown; args: unknown[] }[] = [];
const sql: { q: string; p: readonly unknown[] }[] = [];
const pos = new Map<number, [number, number, number]>();
const vehOf = new Map<number, number>();
const vehState = new Map<string, unknown>();
let crimeRows: Row[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ name, target, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerRoutingBucket: () => 0, // Gesamtprüfung 13.12.2026: Dimensionsprüfung beim Durchsuchen (inventory/other.ts)
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => pos.get(ped) ?? [0, 0, 0],
  GetEntityHealth: () => 200,
  GetVehiclePedIsIn: (ped: number) => vehOf.get(ped) ?? 0,
  GetPedInVehicleSeat: () => 0,
  Entity: () => ({
    state: new Proxy({} as Record<string, unknown>, {
      get: (_t, k: string) => (k === 'set' ? (key: string, v: unknown) => vehState.set(key, v) : vehState.get(k)),
    }),
  }),
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    if (q.includes('FROM `character_crime`')) return crimeRows as T[];
    if (q.includes('FROM `crime_paragraph`'))
      return [
        { paragraph_id: 1, category_id: 1, price: 500, jailtime: 0 },
        { paragraph_id: 2, category_id: 1, price: 1500, jailtime: 0 },
        { paragraph_id: 3, category_id: 1, price: 9000, jailtime: 20 },
      ] as unknown as T[];
    return [];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let O: typeof import('../src/server/inventory/other');
let T: typeof import('../src/server/interaction/transport');
let S: typeof import('../src/server/world/service-points');
let V: typeof import('../src/server/vehicles/occupants');
let me: Ch;
let other: Ch;
const notes = (src: number) =>
  emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 1, name: 'Brot', weight: 0.5 },
    { itemID: 22, name: 'Funkgerät', weight: 0.2 },
    { itemID: 238, name: 'Rucksack', weight: 2 },
  ]);
  await (await import('../src/server/laptop/akte')).loadParagraphs((await import('../src/server/core/db')).db());
  O = await import('../src/server/inventory/other');
  T = await import('../src/server/interaction/transport');
  S = await import('../src/server/world/service-points');
  V = await import('../src/server/vehicles/occupants');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p1 = players.get(1);
  p1.accountId = 10;
  me = new chars.Character(p1, 10, 100);
  const p2 = players.get(2);
  p2.accountId = 20;
  other = new chars.Character(p2, 20, 200);
  for (const c of [me, other]) {
    c.loaded = true;
    chars.characters.set(c.accountId, c);
  }
});
beforeEach(() => {
  emitted.length = 0;
  sql.length = 0;
  vehState.clear();
  vehOf.clear();
  pos.set(1, [0, 0, 0]);
  pos.set(2, [1, 0, 0]);
  for (const c of [me, other]) {
    c.cuffed = c.policeCuffed = c.dead = c.revived = c.duty = c.weapon = c.healthInsurance = false;
    c.fractionId = 0;
    c.fmedic = false;
    c.civildutyActive = false;
    c.licenseSperreWeapon = null;
    c.moneyHand = 0;
    c.inv.items.clear();
    c.inv.backpackItems.clear();
  }
  crimeRows = [];
});

describe('Ausweise aus dem Inventar (SEC-93)', () => {
  it('eigener Ausweis (-1) immer; im Staatsdienst der Dienstausweis', () => {
    expect(O.showPerso(me, -1)).toBe(true);
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('PersonalID');
    me.fractionId = 2;
    me.duty = true;
    O.showPerso(me, -1);
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('DutyID');
    expect(O.showLicenses(me, -1)).toBe(true);
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('Licenses');
  });
  it('fremde Dokumente nur bei durchsuchbarer Person in Reichweite', () => {
    expect(O.showPerso(me, 20)).toBe(false);
    expect(O.showLicenses(me, 20)).toBe(false);
    expect(O.personalIdByCharacter(me, 200)).toBe(false);
    other.cuffed = true;
    expect(O.showPerso(me, 20)).toBe(true);
    expect(O.personalIdByCharacter(me, 200)).toBe(true);
    pos.set(2, [50, 0, 0]);
    expect(O.showLicenses(me, 20)).toBe(false);
    expect(O.personalIdByCharacter(me, 100)).toBe(true); // eigener Charakter
  });
});

describe('inventory_dropItem_other', () => {
  it('nur bei gefesselter Person (ganzer Stapel), Log und Meldung', async () => {
    other.inv.addItem(1, 4);
    expect(await O.dropItemOther(me, 1, 0, 20)).toBe(false);
    expect(other.inv.getItemAmount(1)).toBe(4);
    other.policeCuffed = true;
    expect(await O.dropItemOther(me, 1, 0, 20)).toBe(true);
    expect(other.inv.getItemAmount(1)).toBe(0);
    expect(notes(1)).toContain('Du hast den Gegenstand weggeworfen!');
    expect(to(1, 'inventory_setData')).toHaveLength(1);
  });
  it('tote Person nur durch Staatsfraktion; Reichweite geprüft', async () => {
    other.dead = true;
    other.inv.addItem(1, 1);
    expect(await O.dropItemOther(me, 1, 0, 20)).toBe(false);
    me.fractionId = 2;
    pos.set(2, [10, 0, 0]);
    expect(await O.dropItemOther(me, 1, 0, 20)).toBe(false);
    pos.set(2, [1, 0, 0]);
    expect(await O.dropItemOther(me, 1, 0, 20)).toBe(true);
  });
  it('Funkgerät weg → Funk der Person aus; nicht an sich selbst', async () => {
    other.cuffed = true;
    other.inv.addItem(22, 1);
    await O.dropItemOther(me, 22, 0, 20);
    expect(to(2, 'hud_setFunk').at(-1)!.args).toEqual([false]);
    me.inv.addItem(1, 1);
    expect(await O.dropItemOther(me, 1, 0, 10)).toBe(false);
  });
  it('Rucksack mit Inhalt bleibt', async () => {
    other.cuffed = true;
    other.inv.addItem(238, 1);
    other.inv.backpackItems.add(1, 1);
    expect(await O.dropItemOther(me, 238, 0, 20)).toBe(false);
    expect(other.inv.getItemAmount(238)).toBe(1);
  });
});

describe('Einladen (SEC-94)', () => {
  it('Polizeiauto: nur Staatsfraktionen; ohne Fahrzeug Hinweis', () => {
    other.policeCuffed = true;
    expect(T.putInPoliceVehicle(me, other)).toBe(false);
    expect(notes(1)).toEqual([]);
    me.fractionId = 2;
    expect(T.putInPoliceVehicle(me, other)).toBe(false);
    expect(notes(1)).toEqual(['Bring die Person ans Auto!']);
  });
  it('RTW: nur LSMC/FMedic; Krankenhaus nur als Fahrer', () => {
    expect(T.putInRTW(me, other)).toBe(false);
    me.fmedic = true;
    expect(T.putInRTW(me, other)).toBe(false);
    expect(notes(1)).toEqual(['Bring die Person ans Auto!']);
    me.fractionId = 1;
    expect(T.putInHospital(me)).toBe(false);
  });
});

describe('Ja/Nein-Schalter (SEC-95)', () => {
  it('Waffenschein ist nicht mehr kaufbar (Phase 3): alte Ja/Nein-Antwort bewirkt nichts', async () => {
    me.moneyHand = 20000;
    me.weapon = false;
    expect(await S.buyWeaponPass(me, 1)).toBe(false);
    expect(me.weapon).toBe(false);
    expect(me.moneyHand).toBe(20000);
    expect(sql.some((s) => s.q.includes('SET `weapon` = 1'))).toBe(false);
  });
  it('Waffenschein-Schalter: nur in Reichweite, Hinweis auf die Behörden statt Kauf-Dialog', () => {
    expect(S.pressWeaponPassDesk(me.player, me)).toBe(false);
    pos.set(1, [S.WEAPON_PASS_DESK.x, S.WEAPON_PASS_DESK.y, S.WEAPON_PASS_DESK.z]);
    expect(S.pressWeaponPassDesk(me.player, me)).toBe(true);
    expect(to(1, 'hud_show')).toHaveLength(0);
    expect(notes(1).at(-1)).toContain('nicht mehr verkauft');
  });
  it('Krankenversicherung abschließen/kündigen, ablehnen', async () => {
    await S.setInsurance(me, true, 1);
    expect(me.healthInsurance).toBe(true);
    expect(notes(1).at(-1)).toBe('Du hast die Krankenversicherung abgeschlossen!');
    await S.setInsurance(me, false, 0);
    expect(me.healthInsurance).toBe(true);
    expect(notes(1).at(-1)).toBe('Du hast das Angebot abgelehnt!');
    await S.setInsurance(me, false, 1);
    expect(me.healthInsurance).toBe(false);
  });
  it('Strafzettel: Preis aus Paragraphen, Haftstrafe sperrt, bezahlt werden genau die offenen Einträge', async () => {
    pos.set(1, [S.TICKET_DESK.x, S.TICKET_DESK.y, S.TICKET_DESK.z]);
    await S.pressTicketDesk(me.player, me);
    expect(notes(1)).toEqual(['Du hast kein offenes Bußgeld!']);
    crimeRows = [
      { id: 7, category: 1, paragraph: 1 },
      { id: 8, category: 1, paragraph: 2 },
    ];
    await S.pressTicketDesk(me.player, me);
    expect(JSON.parse(String(to(1, 'hud_show').at(-1)!.args[1])).text).toBe('Du hast noch offene Tickets. Preis: $2.000');
    expect(await S.acceptTicket(me, 1)).toBe(true);
    expect(to(1, 'window_show').at(-1)!.args[0]).toBe('PaymentSelection');
    const fines = await S.openFines(me.characterId);
    sql.length = 0;
    await S.ticketPaid(me, fines, 2000);
    const deletes = sql.filter((s) => s.q.startsWith('DELETE FROM `character_crime`'));
    expect(deletes.map((d) => d.p[0])).toEqual([7, 8]);
    // Gesamtprüfung 13.12.2026: kein mouse_enable ohne Fenster mehr – Fenster zu, Maus frei (in dieser Reihenfolge)
    expect(to(1, 'mouse_enable')).toHaveLength(0);
    expect(to(1, 'mouse_set').at(-1)!.args).toEqual([false]);
    crimeRows = [...crimeRows, { id: 9, category: 1, paragraph: 3 }];
    expect(await S.acceptTicket(me, 1)).toBe(false);
  });
  it('Schönheitsklinik: Dialog mit serverseitigem Preis', () => {
    me.level = 3;
    pos.set(1, [S.CLINIC.x, S.CLINIC.y, S.CLINIC.z]);
    expect(S.pressClinic(me.player, me)).toBe(true);
    const yn = JSON.parse(String(to(1, 'hud_show').at(-1)!.args[1]));
    expect(yn.function).toBe('yesNo_enterClinical');
  });
});

describe('Sirene und Wegpunkt', () => {
  it('toggleSiren nur im Fahrzeug, wechselt den State Bag', () => {
    expect(V.toggleSiren(me.player)).toBeUndefined();
    vehOf.set(1, 77);
    expect(V.toggleSiren(me.player)).toBe(true);
    expect(vehState.get('sirenMuted')).toBe(true);
    expect(V.toggleSiren(me.player)).toBe(false);
  });
  it('Wegpunkt nur an Mitfahrende im selben Fahrzeug', () => {
    expect(V.shareWaypoint(me.player, 100, 200)).toBe(0);
    vehOf.set(1, 77);
    vehOf.set(2, 78);
    expect(V.shareWaypoint(me.player, 100, 200)).toBe(0);
    vehOf.set(2, 77);
    expect(V.shareWaypoint(me.player, 100, 200)).toBe(1);
    expect(to(2, 'player_setwaypoint').at(-1)!.args).toEqual([100, 200]);
  });
});
