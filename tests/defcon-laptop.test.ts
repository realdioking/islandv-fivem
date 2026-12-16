import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * DEFCON per Laptop (Betreiberwunsch 14.12.2026, fraction/defcon.ts): Rechte (Fraktion, Rang 9/10, Suspendierung),
 * Stufenprüfung, gleiche Wirkung von /defcon und Laptop, Dienstprotokoll, Aktualisierung offener Laptops, UI statisch.
 * STREIFENDEFCON 16.12.2026: Ausrufen nur noch in der Streifen-App (Übersicht); die Fraktions-Apps zeigen kein DEFCON mehr.
 * Muster wie tests/army-patrol.test.ts: FiveM-Globals gestubbt, Fake-Datenbank. Ersetzt keinen Ingame-Test.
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
  GetEntityCoords: () => [1, 2, 3],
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
  GetHashKey: () => 1,
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(): Promise<T[]> {
    return [] as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let AP: typeof import('../src/server/fraction/army-patrol');
let D: typeof import('../src/server/fraction/defcon');
let SL: typeof import('../src/server/fraction/service-log');
let world: typeof import('../src/server/core/world').world;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
/** Durchsagen an alle (announceAll → announce_send an jeden Spieler; gezählt beim Zivilisten) */
const broadcasts = () => to(6, 'announce_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const lastData = <T = Record<string, unknown>>(src: number, name: string): T | undefined => {
  const e = to(src, name).at(-1);
  return e ? (JSON.parse(String(e.args.at(-1))) as T) : undefined;
};
const serviceLogRows = async () => {
  await SL.flushServiceLog();
  return executed.filter((e) => e.sql.includes('faction_service_log')).map((e) => e.params);
};
const mk = async (src: number, first: string): Promise<Ch> => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  p.accountName = `${first}Acc`;
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = first;
  c.lastname = 'Test';
  c.loaded = true;
  c.online = true;
  chars.characters.set(p.accountId, c);
  return c;
};
const reset = (c: Ch, o: Partial<Ch>) =>
  Object.assign(c, { fractionId: 0, fracRank: 0, duty: false, specialduty: false, aduty: false, gtf: false, fmedic: false, isLeitstelle: false, suspend: null, dienstnummer: '', ...o });

let cop: Ch; // 1: SAPD
let agent: Ch; // 2: FIB
let gov: Ch; // 3: Regierung (DOJ, 6)
let soldier: Ch; // 4: Army
let medic: Ch; // 5: SAMD (keine Staatsfraktion mit DEFCON-Recht)
let civ: Ch; // 6: Zivilist

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  world = (await import('../src/server/core/world')).world;
  AP = await import('../src/server/fraction/army-patrol');
  D = await import('../src/server/fraction/defcon');
  SL = await import('../src/server/fraction/service-log');
  (await import('../src/server/laptop/lspd')).registerLaptopLspd();
  (await import('../src/server/laptop/fib')).registerLaptopFib();
  (await import('../src/server/laptop/gov')).registerLaptopGov();
  (await import('../src/server/laptop/army')).registerLaptopArmy();
  (await import('../src/server/chat/commands-player')).registerPlayerCommands();
  D.registerLaptopDefcon();
  (await import('../src/server/laptop/streifen-overview')).registerStreifenOverview();
  cop = await mk(1, 'Cop');
  agent = await mk(2, 'Agent');
  gov = await mk(3, 'Richter');
  soldier = await mk(4, 'Soldat');
  medic = await mk(5, 'Medic');
  civ = await mk(6, 'Civ');
});

beforeEach(async () => {
  world.defconLevel = 4;
  await AP.resetArmyPatrolForTests({ active: false, source: 'defcon', sourceDefcon: 4, actor: null });
  D.resetDefconCooldownsForTests();
  // Dienst wird bewusst NICHT verlangt – alle außer Dienst
  reset(cop, { fractionId: 2, fracRank: 10 });
  reset(agent, { fractionId: 3, fracRank: 10 });
  reset(gov, { fractionId: 6, fracRank: 10 });
  reset(soldier, { fractionId: 7, fracRank: 10 });
  reset(medic, { fractionId: 1, fracRank: 12 });
  reset(civ, {});
  emitted.length = 0;
  executed.length = 0;
});

describe('Rechte (Laptop)', () => {
  it('SAPD, FIB, Regierung (6) und Army ab Rang 10 – auch außer Dienst; Rang 9, SAMD und Zivilisten nicht', () => {
    for (const c of [cop, agent, gov, soldier]) {
      expect(D.defconLaptopError(c), String(c.fractionId)).toBeNull();
      expect(D.canSetDefcon(c)).toBe(true);
    }
    expect(D.defconLaptopError({ ...cop, fracRank: 9 } as Ch)).toMatch(/mindestens Rang 10/);
    expect(D.defconLaptopError(medic)).toMatch(/Nur SAPD, FIB, Regierung und Army/);
    expect(D.defconLaptopError(civ)).toMatch(/Nur SAPD, FIB, Regierung und Army/);
    expect(D.defconLaptopError({ ...agent, suspend: new Date(Date.now() + 3600_000) } as Ch)).toMatch(/suspendiert/);
    expect(D.defconLaptopError({ ...agent, suspend: new Date(Date.now() - 3600_000) } as Ch)).toBeNull(); // abgelaufen
    expect(D.canSetDefcon(null)).toBe(false);
  });

  it('Rang 9 per Event: abgelehnt, keine Änderung, keine Durchsage', async () => {
    reset(cop, { fractionId: 2, fracRank: 9 });
    await call('laptop_defcon_set', 1, 2, 'STREIFENAPP');
    expect(world.defconLevel).toBe(4);
    expect(texts(1).at(-1)).toMatch(/mindestens Rang 10/);
    expect(broadcasts()).toHaveLength(0);
    expect(await serviceLogRows()).toHaveLength(0);
  });

  it('suspendiert per Event: abgelehnt', async () => {
    reset(agent, { fractionId: 3, fracRank: 12, suspend: new Date(Date.now() + 3600_000) });
    await call('laptop_defcon_set', 2, 1, 'STREIFENAPP');
    expect(world.defconLevel).toBe(4);
    expect(texts(2).at(-1)).toMatch(/suspendiert/);
  });

  it('Mindestrang über die Einstellung defcon.laptopMinRank', async () => {
    const S = await import('../src/server/core/server-settings');
    expect(D.defconLaptopMinRank()).toBe(10);
    expect(S.settingSpec('defcon.laptopMinRank')).toMatchObject({ category: 'Fraktionen', default: 10 });
    expect(await S.setSetting(fakeDb, 'defcon.laptopMinRank', 11, 1)).toMatchObject({ before: 10, after: 11 });
    expect(D.defconLaptopError(cop)).toMatch(/mindestens Rang 11/);
    expect(D.canSetDefcon(cop)).toBe(false);
    await S.setSetting(fakeDb, 'defcon.laptopMinRank', null, 1);
    expect(D.canSetDefcon(cop)).toBe(true);
  });
});

describe('Ausrufen per Laptop', () => {
  it('Regierung Rang 10 ruft DEFCON 2 aus: Stufe, Army-Freigabe, Durchsage an alle, Rückmeldung, Dienstprotokoll, Push', async () => {
    for (const c of [cop, agent, gov, soldier, medic]) c.duty = true; // im Streifendienst (Fraktion 1–10 im Dienst)
    await call('laptop_defcon_set', 3, 2, 'STREIFENAPP');
    await tick();
    expect(world.defconLevel).toBe(2);
    expect(AP.isArmyPatrolActive()).toBe(true);
    expect(broadcasts()).toContain('Es wurde DEFCON 2 ausgerufen!');
    expect(texts(3)).toContain('DEFCON-Stufe auf 2 gesetzt.');
    expect(await serviceLogRows()).toEqual([[6, gov.characterId, 'defcon_set', 'DEFCON 4 → 2 (Laptop)', '', 0]]); // ORGACT 14.12.2026: owner_type 0 (Fraktion)
    // STREIFENDEFCON: alle im Streifendienst erhalten die neue Übersicht (gebündelt: genau einmal trotz DEFCON- und
    // Freigabe-Änderung); der Ausrufende bekommt sie direkt; außer Dienst/Zivilisten nichts; laptop_defcon_update entfällt
    for (const src of [1, 2, 4, 5]) {
      expect(to(src, 'laptop_streifenapp_setOverview'), String(src)).toHaveLength(1);
      expect(lastData<{ defcon: number; clearance: { active: boolean } }>(src, 'laptop_streifenapp_setOverview')).toMatchObject({ defcon: 2, clearance: { active: true } });
    }
    expect(lastData(3, 'laptop_streifenapp_setOverview')).toMatchObject({ defcon: 2, canSetDefcon: true });
    expect(to(6, 'laptop_streifenapp_setOverview')).toHaveLength(0);
    expect(emitted.filter((e) => e.name === 'laptop_defcon_update')).toHaveLength(0);
  });

  it('gleiche Stufe: nur Hinweis, keine Durchsage, kein Protokoll', async () => {
    await call('laptop_defcon_set', 4, 4, 'STREIFENAPP');
    expect(world.defconLevel).toBe(4);
    expect(texts(4).at(-1)).toMatch(/DEFCON 4 gilt bereits/);
    expect(broadcasts()).toHaveLength(0);
    expect(await serviceLogRows()).toHaveLength(0);
  });

  it('Stufenprüfung: nur ganze Zahlen 1–5 (Event verwirft alles andere), changeDefcon prüft zusätzlich', async () => {
    for (const bad of [0, 6, -1, 2.5, 'x', '', null]) await call('laptop_defcon_set', 1, bad, 'STREIFENAPP');
    expect(world.defconLevel).toBe(4);
    expect(broadcasts()).toHaveLength(0);
    expect(D.changeDefcon(cop.player, cop, 7, 'laptop')).toBe('invalid');
    expect(D.changeDefcon(cop.player, cop, 1.5, 'laptop')).toBe('invalid');
    expect(world.defconLevel).toBe(4);
    expect(D.isValidDefcon(1) && D.isValidDefcon(5) && !D.isValidDefcon(0) && !D.isValidDefcon(5.1)).toBe(true);
  });

  it('Sperre 10 Sekunden je Charakter nach einer Ausrufung', () => {
    const t0 = 1_000_000;
    expect(D.setDefconFromLaptop(cop.player, cop, 3, 'STREIFENAPP', t0)).toBe('set');
    expect(D.setDefconFromLaptop(cop.player, cop, 2, 'STREIFENAPP', t0 + 5_000)).toBe('cooldown');
    expect(texts(1).at(-1)).toMatch(/Bitte warte noch 5 Sekunden/);
    expect(world.defconLevel).toBe(3);
    expect(D.setDefconFromLaptop(agent.player, agent, 2, 'STREIFENAPP', t0 + 5_000)).toBe('set'); // anderer Charakter
    expect(D.setDefconFromLaptop(cop.player, cop, 1, 'STREIFENAPP', t0 + 10_000)).toBe('set');
    expect(world.defconLevel).toBe(1);
  });

  it('Streifen-Übersicht liefert canSetDefcon (SAPD, FIB, Regierung, Army ab Rang 10); Fraktions-Apps ohne DEFCON', async () => {
    for (const c of [cop, agent, gov, soldier, medic]) c.duty = true;
    for (const src of [1, 2, 3, 4]) {
      await call('laptop_streifenapp_overview', src);
      expect(lastData(src, 'laptop_streifenapp_setOverview'), String(src)).toMatchObject({ defcon: 4, canSetDefcon: true });
    }
    await call('laptop_streifenapp_overview', 5);
    expect(lastData(5, 'laptop_streifenapp_setOverview')).toMatchObject({ canSetDefcon: false }); // SAMD
    reset(cop, { fractionId: 2, fracRank: 9, duty: true });
    await call('laptop_streifenapp_overview', 1);
    expect(lastData(1, 'laptop_streifenapp_setOverview')).toMatchObject({ canSetDefcon: false });
    // STREIFENDEFCON: Übersichten der Fraktions-Apps ohne defconLevel/canSetDefcon/patrolClearance
    reset(cop, { fractionId: 2, fracRank: 12 });
    await call('laptop_lspd_homeActive', 1);
    await call('laptop_fib_fibhomeActive', 2);
    await call('laptop_GOVERMENT_homeActive', 3);
    await call('laptop_army_homeActive', 4);
    for (const d of [lastData(1, 'laptop_lspd_setLSPDOverview'), lastData(2, 'laptop_fib_setHomeActiveData'), lastData(3, 'laptop_GOVERMENT_setHomeActiveData'), lastData(4, 'laptop_army_setHomeActiveData')]) {
      expect(d).toBeDefined();
      for (const k of ['defconLevel', 'canSetDefcon', 'patrolClearance']) expect(d, k).not.toHaveProperty(k);
    }
  });
});

describe('Nur in der Streifen-App (STREIFENDEFCON 16.12.2026)', () => {
  it('alte Fraktions-App-Kennungen oder keine Kennung: abgelehnt, keine Änderung, keine Durchsage, kein Protokoll', async () => {
    // je Spieler ein Aufruf (Event-Kosten 5 – Ratenbegrenzung)
    await call('laptop_defcon_set', 4, 2, 'ARMY'); // eigene Fraktions-App – früher erlaubt
    expect(world.defconLevel).toBe(4);
    expect(texts(4).at(-1)).toBe('Die DEFCON-Stufe änderst du in der Streifen-App (Übersicht).');
    await call('laptop_defcon_set', 3, 1, 'GOVERMENT');
    await call('laptop_defcon_set', 2, 1, 'constructor');
    await call('laptop_defcon_set', 6, 1); // alter/manipulierter Client ohne Kennung → Event verworfen
    expect(world.defconLevel).toBe(4);
    expect(broadcasts()).toHaveLength(0);
    expect(await serviceLogRows()).toHaveLength(0);
    expect(D.setDefconFromLaptop(soldier.player, soldier, 2, 'ARMY')).toBe('denied');
    expect(D.setDefconFromLaptop(soldier.player, soldier, 2, D.DEFCON_APP)).toBe('set');
    expect(D.DEFCON_APP).toBe('STREIFENAPP');
    expect(world.defconLevel).toBe(2);
  });

  it('Ablehnung in der Streifen-App: Übersicht kommt trotzdem (aktueller Stand)', async () => {
    reset(gov, { fractionId: 6, fracRank: 9, duty: true });
    await call('laptop_defcon_set', 3, 2, 'STREIFENAPP');
    expect(world.defconLevel).toBe(4);
    expect(lastData(3, 'laptop_streifenapp_setOverview')).toMatchObject({ defcon: 4, canSetDefcon: false });
  });
});

describe('/defcon nutzt dieselbe Funktion', () => {
  it('gleiche Rechte wie der Laptop (Rang 10, Suspendierung), gleiche Wirkung, Protokoll mit Quelle /defcon', async () => {
    const { handleChat } = await import('../src/server/chat/chat');
    reset(cop, { fractionId: 2, fracRank: 9 });
    await handleChat({ p: cop.player, c: cop, message: '/defcon 2' });
    expect(world.defconLevel).toBe(4); // Rang 9 reicht nicht (Grenze defcon.laptopMinRank = 10)
    expect(texts(1).at(-1)).toMatch(/mindestens Rang 10/);
    reset(cop, { fractionId: 2, fracRank: 10 });
    await handleChat({ p: cop.player, c: cop, message: '/defcon 2' });
    expect(world.defconLevel).toBe(2);
    expect(AP.isArmyPatrolActive()).toBe(true);
    expect(broadcasts()).toEqual(['Es wurde DEFCON 2 ausgerufen!']);
    expect(texts(1)).toContain('DEFCON-Stufe auf 2 gesetzt.');
    expect(await serviceLogRows()).toEqual([[2, cop.characterId, 'defcon_set', 'DEFCON 4 → 2 (/defcon)', '', 0]]); // ORGACT 14.12.2026: owner_type 0
    // gleiche Stufe erneut: Hinweis statt zweiter Durchsage
    await handleChat({ p: cop.player, c: cop, message: '/defcon 2' });
    expect(broadcasts()).toHaveLength(1);
    expect(texts(1).at(-1)).toMatch(/gilt bereits/);
  });

  it('Uhrzeit-Automatik und /defcon aktualisieren die Streifen-Übersicht ebenfalls', async () => {
    agent.duty = true;
    const clock = await import('../src/server/world/clock');
    clock.checkDefcon(new Date(2026, 11, 15, 23, 0, 5));
    expect(world.defconLevel).toBe(3);
    await tick();
    expect(lastData(2, 'laptop_streifenapp_setOverview')).toMatchObject({ defcon: 3 });
    expect(to(1, 'laptop_streifenapp_setOverview')).toHaveLength(0); // außer Dienst
  });
});

describe('UI (statisch)', () => {
  const vue = (name: string) => readFileSync(`ui/src/components/window/laptopApps/${name}.vue`, 'utf8');
  it('Streifen-App: Knöpfe 1–5 nur bei canSetDefcon, Bestätigungsdialog vor laptop_defcon_set mit Kennung STREIFENAPP', () => {
    const src = vue('STREIFENAPP');
    expect(src).toContain('<div v-if="overview.canSetDefcon" class="so_actions so_defcon_row">');
    expect(src).toContain('v-for="lvl in defconLevels"');
    expect(src).toContain('@click="defconConfirm = lvl"');
    expect(src).toContain('<div v-if="defconConfirm" class="so_modal" @click.self="defconConfirm = 0">');
    expect(src).toContain('{{ defconConfirmText(defconConfirm) }}');
    expect(src).toContain('@click="confirmDefcon()"');
    // Knöpfe senden nicht direkt – nur confirmDefcon löst das Server-Event aus
    expect(src.match(/mp\.trigger\("laptop_defcon_set"/g)?.length).toBe(1);
    expect(src).toMatch(/confirmDefcon\(\) \{\s*const level = this\.defconConfirm\s*this\.defconConfirm = 0\s*if \(level && this\.hasMp\(\)\) mp\.trigger\("laptop_defcon_set", level, "STREIFENAPP"\)/);
    expect(src).toContain('body.theme-new-tablet .so_lvl');
  });

  it('Fraktions-Apps ohne DEFCON-Kachel (entfernt, STREIFENDEFCON 16.12.2026)', () => {
    for (const name of ['LSPD', 'FIB', 'GOVERMENT', 'ARMY', 'LSMC', 'SPECIAL', 'DRIVING']) {
      const src = vue(name);
      expect(src, name).not.toMatch(/defconLevel|canSetDefcon|laptop_defcon_set|defcon-format/);
      expect(src, name).toContain('STREIFENDEFCON 16.12.2026: Kacheln DEFCON und Army-Streifendienst entfernt');
    }
  });

  it('Bestätigungstext (defcon-format.js)', async () => {
    // @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
    const F = await import('../ui/src/components/window/laptopApps/defcon-format.js');
    expect(F.defconConfirmText(2)).toBe('DEFCON 2 wirklich ausrufen? Alle Spieler erhalten eine Durchsage.');
    expect(F.DEFCON_LEVELS).toEqual([1, 2, 3, 4, 5]);
  });

  it('Client leitet laptop_defcon_set weiter; laptop_defcon_update entfällt', () => {
    const src = readFileSync('src/client/modules/laptop.ts', 'utf8');
    expect(src).toContain("forward('laptop_defcon_set')");
    expect(src).not.toContain("onEvent('laptop_defcon_update'");
  });

  it('Stile der alten Kachel entfernt (laptop_lspd.css und theme/gen)', () => {
    const css = readFileSync('ui/src/style/laptop_lspd.css', 'utf8');
    const gen = readFileSync('ui/src/style/theme/gen/laptop_lspd.css', 'utf8');
    for (const cls of ['.lspd_defcon_row', '.lspd_defcon_btn', '.lspd_patrol_tile']) {
      expect(css).not.toContain(cls);
      expect(gen).not.toContain(cls);
    }
  });
});
