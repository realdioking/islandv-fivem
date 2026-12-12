import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-11 Laptop – Support-Computer, GIFTS, Fahrzeuge. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const dropped: { src: string; reason: string }[] = [];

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
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  DropPlayer: (src: string, reason: string) => dropped.push({ src, reason }),
  GetPlayerEndpoint: () => '127.0.0.1',
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queries: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
let failExecute: RegExp | null = null;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queries.push({ sql, params });
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (failExecute && failExecute.test(sql)) throw new Error('DB-Fehler');
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 42 };
  },
};

type Ch = import('../src/server/character/character').Character;
let admin: Ch; // src 1, Level 4
let user: Ch; // src 2, kein Team
let mod7: Ch; // src 3, Level 7
let S: typeof import('../src/server/admin/support');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { color: string; header: string; text: string });
const texts = (src: number) => notes(src).map((n) => n.text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number, name: string) => {
  const e = to(src, name).at(-1);
  return e ? (JSON.parse(String(e.args.at(-1))) as unknown) : undefined;
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 5, name: 'Wasser', weight: 1 },
    { itemID: 3, name: 'Laptop', weight: 1 },
    { itemID: 9, name: 'Apfel', weight: 1 },
  ]);
  S = await import('../src/server/admin/support');
  (await import('../src/server/laptop/support')).registerLaptopSupport();
  (await import('../src/server/laptop/gifts')).registerLaptopGifts();
  (await import('../src/server/laptop/vehicles')).registerLaptopVehicles();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, acc: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = acc;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.teamspeakId = `TS${src}`;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  admin = mk(1, 'Ada', 'AdaAcc', 4);
  user = mk(2, 'Udo', 'UdoAcc', 0);
  mod7 = mk(3, 'Max', 'MaxAcc', 7);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queries.length = 0;
  dropped.length = 0;
  respond = () => [];
  failExecute = null;
  S.supportCalls.clear();
  for (const c of [admin, user, mod7]) {
    c.supportChat = false;
    c.supportAccountName = '';
    c.aduty = false;
    c.toggleChat = true;
    c.dead = false;
  }
  coords.set(1, [0, 0, 0]);
  coords.set(2, [50, 60, 70]);
  buckets.set(2, 7);
});

/* ---------------- Support ---------------- */
describe('Support – Rechte (SEC: Bestand ohne Prüfung)', () => {
  it('Spieler ohne Teamlevel bekommt keine Listen und kann keine Tickets schließen', async () => {
    S.addSupportCall('UdoAcc', 'Udo Test', ' Text: Hilfe', 1, 2, 3);
    await call('laptop_support_supporthomeActive', 2);
    await call('laptop_support_supportplayerlistActive', 2);
    await call('laptop_support_supportteamActive', 2);
    await call('laptop_support_removeTicket', 2, 0);
    await call('laptop_support_teleport', 2, 0);
    expect(to(2, 'laptop_support_setData')).toHaveLength(0);
    expect(S.supportCalls.size).toBe(1);
    expect(coords.get(2)).toEqual([50, 60, 70]);
  });
});

describe('Support – Tickets', () => {
  it('Ticketliste "Zeitpunkt: HH:mm:ss - Text"', async () => {
    const t = S.addSupportCall('UdoAcc', 'Udo Test', ' Text: Hilfe', 1, 2, 3);
    t.time = new Date(2026, 11, 12, 9, 5, 7);
    await call('laptop_support_supporthomeActive', 1);
    const e = to(1, 'laptop_support_setData').at(-1)!;
    expect(e.args[0]).toBe('ticket');
    expect(JSON.parse(String(e.args[1]))).toEqual([{ id: t.id, charName: 'Udo Test', reason: 'Zeitpunkt: 09:05:07 -  Text: Hilfe' }]);
  });

  it('annehmen: Bearbeiter wird einmal gesetzt, Ersteller und Team (Level 4+) informiert', async () => {
    const t = S.addSupportCall('UdoAcc', 'udo test', 'Hilfe', 1, 2, 3);
    await call('laptop_support_acceptTicket', 1, t.id);
    await call('laptop_support_acceptTicket', 1, t.id);
    expect(t.worker).toBe('Ada Test');
    expect(t.text).toBe('Bearbeiter: Ada Test - Hilfe');
    expect(texts(2)).toContain('Deine Supportanfrage wird bearbeitet!');
    expect(texts(3)).toContain('Ada Test(AdaAcc) bearbeitet das Ticket von udo test(UdoAcc)');
  });

  it('Chat starten verbindet Admin und Ersteller; zweiter Start abgelehnt', async () => {
    const t = S.addSupportCall('UdoAcc', 'Udo Test', 'Hilfe', 1, 2, 3);
    await call('laptop_support_chat', 1, t.id);
    expect(admin.supportChat && user.supportChat).toBe(true);
    expect(admin.supportAccountName).toBe('UdoAcc');
    expect(user.supportAccountName).toBe('AdaAcc');
    await call('laptop_support_chat', 1, t.id);
    expect(texts(1)).toContain('Es wurde bereits ein Chat gestartet!');
  });

  it('Teleport zum Ticket merkt die alte Position', async () => {
    coords.set(1, [9, 9, 9]);
    const t = S.addSupportCall('UdoAcc', 'Udo Test', 'Hilfe', 11, 22, 33);
    // Audit 12.12.2026: nur im Admindienst
    admin.aduty = false;
    await call('laptop_support_teleport', 1, t.id);
    expect(coords.get(1)).toEqual([9, 9, 9]);
    admin.aduty = true;
    await call('laptop_support_teleport', 1, t.id);
    expect(coords.get(1)).toEqual([11, 22, 33]);
    expect(admin.supportLocation).toEqual({ x: 9, y: 9, z: 9 });
    expect(executed.some((e) => e.sql.includes('log_admin') && e.params.includes('Ada Test(AdaAcc) hat sich zu Udo Test(UdoAcc) teleportiert!'))).toBe(true);
  });

  it('schließen: entfernt auch Tickets offline gegangener Spieler (BUG) und sendet die Liste', async () => {
    const t1 = S.addSupportCall('WegAcc', 'Weg Gegangen', 'alt', 0, 0, 0);
    const t2 = S.addSupportCall('UdoAcc', 'Udo Test', 'neu', 0, 0, 0);
    t2.time = new Date(2026, 0, 2, 3, 4, 5);
    await call('laptop_support_removeTicket', 1, t1.id);
    expect(S.supportCalls.has(t1.id)).toBe(false);
    expect(lastData(1, 'laptop_support_setData')).toEqual([{ id: t2.id, charName: 'Udo Test', reason: '02-01-2026 03:04:05 - neu' }]);
    admin.supportChat = true;
    user.supportChat = true;
    await call('laptop_support_removeTicket', 1, t2.id);
    expect(texts(2)).toEqual(expect.arrayContaining(['Dein Ticket wurde geschlossen', 'Der Chat wurde beendet!']));
    expect(admin.supportChat || user.supportChat).toBe(false);
  });
});

describe('Support – Spieler', () => {
  it('Spielerliste und Team (absteigend nach Level)', async () => {
    await call('laptop_support_supportplayerlistActive', 1);
    expect(lastData(1, 'laptop_support_setData')).toEqual(
      expect.arrayContaining([{ id: 200, charName: 'Udo Test', accName: 'UdoAcc', voiceHash: 'TS2' }]),
    );
    await call('laptop_support_supportteamActive', 1);
    const team = lastData(1, 'laptop_support_setData') as { accName: string; rank: number }[];
    expect(team.map((x) => [x.accName, x.rank])).toEqual([
      ['MaxAcc', 7],
      ['AdaAcc', 4],
    ]);
  });

  it('Teleport zu Spieler nur im Admindienst', async () => {
    await call('laptop_support_teleport_player', 1, 'udoacc ');
    expect(coords.get(1)).toEqual([0, 0, 0]);
    admin.aduty = true;
    await call('laptop_support_teleport_player', 1, 'udoacc ');
    expect(coords.get(1)).toEqual([51, 60, 70]);
    expect(buckets.get(1)).toBe(7);
    expect(texts(1)).toContain('Du hast dich zu Udo Test(udoacc ) teleportiert!');
    expect(texts(2)).toContain('AdaAcc hat sich zu dir teleportiert!');
  });

  it('Spieler zu mir; Chat umschalten', async () => {
    admin.aduty = true;
    coords.set(1, [5, 5, 5]);
    await call('laptop_support_teleport_player_to_me', 1, 'UdoAcc');
    expect(coords.get(2)).toEqual([5, 5, 5]);
    await call('laptop_support_toggle_chat', 1, 'UdoAcc');
    expect(user.supportChat && admin.supportChat).toBe(true);
    expect(admin.supportAccountName).toBe('UdoAcc');
    await call('laptop_support_toggle_chat', 1, 'UdoAcc');
    expect(user.supportChat || admin.supportChat).toBe(false);
  });

  it('Kick ab Level 3: einmalige Ansage, nur wenn gefunden', async () => {
    await call('laptop_support_kick', 2, 'AdaAcc', 'x');
    expect(dropped).toHaveLength(0);
    await call('laptop_support_kick', 1, 'Niemand', 'x');
    expect(to(-1, 'announce_send').length + emitted.filter((e) => e.name === 'announce_send').length).toBe(0);
    await call('laptop_support_kick', 1, 'UdoAcc', '');
    expect(dropped).toEqual([{ src: '2', reason: 'Du wurdest gekickt!' }]);
    const ann = emitted.filter((e) => e.name === 'announce_send').map((e) => JSON.parse(String(e.args[0])) as { sender: string; text: string });
    // genau eine Ansage je verbundenem Spieler
    expect(new Set(ann.map((a) => a.text))).toEqual(new Set(['Der Spieler Udo Test wurde von AdaAcc vom Server Gekickt! Grund: Kein Grund angegeben']));
    expect(ann[0]!.sender).toBe('KICK');
    expect(texts(1)).toContain('Du hast UdoAcc gekickt!');
  });

  it('Bann ab Level 4 per Account-ID, Kick nach 10 s', async () => {
    vi.useFakeTimers();
    try {
      await call('laptop_support_ban', 3, 'UdoAcc', 'Cheat'); // Level 7 darf
      expect(executed.find((e) => e.sql.includes('`banned` = 1'))!.params).toEqual([20]);
      expect(buckets.get(2)).toBe(100);
      expect(dropped).toHaveLength(0);
      vi.advanceTimersByTime(10_000);
      expect(dropped).toHaveLength(1);
      const ann = emitted.filter((e) => e.name === 'announce_send').map((e) => JSON.parse(String(e.args[0])) as { sender: string; text: string });
      expect(ann[0]).toMatchObject({ sender: 'BANN', text: 'Der Spieler Udo Test wurde von Max Test vom Server Gebannt! Grund: Cheat' });
    } finally {
      vi.useRealTimers();
    }
    executed.length = 0;
    await call('laptop_support_ban', 2, 'AdaAcc', 'x');
    expect(executed).toHaveLength(0);
  });

  it('Revive ab Level 4', async () => {
    user.dead = true;
    user.deathTime = 100;
    user.foodLevel = 5;
    await call('laptop_support_revive', 2, 'UdoAcc');
    expect(user.dead).toBe(true);
    await call('laptop_support_revive', 1, 'UdoAcc');
    expect(user.dead).toBe(false);
    expect(user.deathTime).toBe(0);
    expect(user.foodLevel).toBe(100);
    expect(to(2, 'player_setDeath')[0]!.args).toEqual([false]);
    expect(texts(1)).toContain('UdoAcc wurde wiederbelebt!');
    expect(texts(2)).toContain('Dir wurde eine neue Chance gewährt!');
  });
});

/* ---------------- GIFTS ---------------- */
describe('GIFTS', () => {
  it('unter Level 7: keine Berechtigung', async () => {
    await call('laptop_gifts_load', 1);
    expect(texts(1)).toEqual(['Keine Berechtigung!']);
    await call('laptop_gifts_createCode', 1, 'abc', 1, '[]', 0, 0, '[]');
    expect(executed).toHaveLength(0);
    await call('laptop_gifts_codesActive', 1);
    expect(to(1, 'laptop_gifts_setData')).toHaveLength(0);
  });

  it('Daten: Items sortiert, Fahrzeuge, Codes mit Zusammenfassung', async () => {
    respond = (sql) => {
      if (sql.includes('FROM `redeem_codes`')) {
        return [
          {
            id: 4,
            code: 'XMAS',
            max_redeems: 10,
            current_redeems: 2,
            items_json: '[{"itemID":5,"amount":3},{"itemId":9},{"itemID":777,"amount":1}]',
            money_hand: 1500,
            money_bank: 0,
            vehicles_json: '[{"vehicleId":7,"amount":1},{"vehicleID":8}]',
            created_by_name: 'Max Test (MaxAcc)',
            created_at: '2026-12-01 18:30:00',
          },
        ];
      }
      if (sql.includes('`deactivated` = 0')) return [{ id: 7, displayName: 'Adder', vehicleName: 'adder' }];
      if (sql.includes('FROM `vehicles`')) return [{ id: 7, displayName: 'Adder' }];
      return [];
    };
    await call('laptop_gifts_load', 3);
    const d = lastData(3, 'laptop_gifts_setData') as { items: { id: number; name: string }[]; vehicles: unknown[]; codes: Record<string, unknown>[] };
    expect(d.items.map((i) => i.name)).toEqual(['Apfel', 'Laptop', 'Wasser']);
    expect(d.vehicles).toEqual([{ id: 7, displayName: 'Adder', vehicleName: 'adder' }]);
    expect(d.codes).toEqual([
      {
        id: 4,
        code: 'XMAS',
        maxRedemptions: 10,
        currentRedemptions: 2,
        rewardSummary: 'Bargeld: $1.500 | Item: Wasser x3 | Item: Apfel x1 | Fahrzeug: Adder x1 | Fahrzeug: ID 8 x1',
        createdBy: 'Max Test (MaxAcc)',
        createdAt: '01.12.2026 18:30',
      },
    ]);
  });

  it('Code anlegen: Großschreibung, Prüfungen, parametrisiert, bereinigtes JSON, insertId', async () => {
    await call('laptop_gifts_createCode', 3, '  ', 1, '[]', 0, 0, '[]');
    expect(texts(3)).toContain('Code darf nicht leer sein!');
    await call('laptop_gifts_createCode', 3, 'x', 0, '[]', 0, 0, '[]');
    expect(texts(3)).toContain('Mindestens 1 Einlösung erforderlich!');
    respond = (sql) => (sql.includes('FROM `redeem_codes`') ? [{ id: 1 }] : []);
    await call('laptop_gifts_createCode', 3, 'dup', 1, '[]', 0, 0, '[]');
    expect(texts(3)).toContain('Dieser Code existiert bereits!');
    respond = () => [];
    emitted.length = 0;
    await call('laptop_gifts_createCode', 3, " neu'1 ", 5, '[{"itemID":5,"amount":2},{"itemID":-1},{"x":1}]', 100.5, 0, 'kaputt');
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `redeem_codes`'))!;
    expect(ins.sql).not.toContain("NEU'1");
    expect(ins.params).toEqual(["NEU'1", 5, 30, 'Max Test (MaxAcc)', '[{"itemID":5,"amount":2}]', 101, 0, '[]']);
    expect(executed.find((e) => e.sql.includes('`redeem_log`'))!.params).toEqual([30, 'Max Test (MaxAcc)', "NEU'1", 42]);
    expect(texts(3)).toContain("Code 'NEU'1' erfolgreich erstellt!");
    expect(to(3, 'laptop_gifts_codeCreated')).toHaveLength(1);
  });

  it('negative Geldbeträge werden verworfen', async () => {
    await call('laptop_gifts_createCode', 3, 'NEG', 1, '[]', -500, 0, '[]');
    expect(executed).toHaveLength(0);
  });

  it('Datenbankfehler beim Speichern: keine Erfolgsmeldung', async () => {
    failExecute = /redeem_codes/;
    await call('laptop_gifts_createCode', 3, 'ERR', 1, '[]', 0, 0, '[]');
    expect(texts(3)).not.toContain("Code 'ERR' erfolgreich erstellt!");
    expect(to(3, 'laptop_gifts_codeCreated')).toHaveLength(0);
  });
});

/* ---------------- Fahrzeuge ---------------- */
describe('Fahrzeuge', () => {
  it('eigene Fahrzeuge mit Garage, Hausgarage, ohne GPS "Unbekannt"', async () => {
    respond = (sql) => {
      if (sql.includes('INNER JOIN `garages`'))
        return [
          { id: 1, displayName: 'Adder', numberPlate: 'IV 1', gps: 1, inGarage: 1, garageName: 'Pillbox' },
          { id: 2, displayName: 'Blista', numberPlate: 'IV 2', gps: 0, inGarage: 0, garageName: 'Pillbox' },
        ];
      if (sql.includes('>= 1001')) return [{ id: 3, displayName: 'Faggio', numberPlate: 'IV 3', gps: 1, inGarage: 1, garageID: 1005 }];
      return [];
    };
    await call('laptop_vehicles_getlist', 2);
    expect(queries.every((q) => q.params[0] === 200)).toBe(true);
    expect(lastData(2, 'laptop_vehicles_setlist')).toEqual([
      { id: 1, displayName: 'Adder', numberPlate: 'IV 1', inGarage: true, garageName: 'Pillbox' },
      { id: 2, displayName: 'Blista', numberPlate: 'IV 2', inGarage: false, garageName: 'Unbekannt' },
      { id: 3, displayName: 'Faggio', numberPlate: 'IV 3', inGarage: true, garageName: 'Haus 5' },
    ]);
  });
});
