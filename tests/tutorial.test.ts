import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Einsteiger-Tutorial (12.12.2026, character/tutorial.ts) mit nachgebildeten FiveM-Globals und einer DB, die
 * characters.tutorialStep samt der bedingten UPDATEs nachstellt. Ersetzt keinen Ingame-Test.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();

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
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** characters.tutorialStep je Charakter-ID (undefined = Zeile ohne Wert → NULL) */
const stepDb = new Map<number, number | null>();
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let failExecute = false;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (failExecute) throw new Error('DB weg');
    if (sql.includes('`tutorialStep`')) {
      const id = Number(params.at(-1));
      const cur = stepDb.get(id) ?? null;
      if (sql.includes('IS NOT NULL') && cur === null) return { affectedRows: 0, insertId: 0 };
      const set = /SET `tutorialStep` = (\?|NULL|\d+)/.exec(sql)![1]!;
      stepDb.set(id, set === 'NULL' ? null : set === '?' ? Number(params[0]) : Number(set));
      return { affectedRows: 1, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Tut = typeof import('../src/server/character/tutorial');
let t: Tut;
let chars: typeof import('../src/server/character/character');
let players: typeof import('../src/server/core/player').players;
let commandHandler: typeof import('../src/server/chat/registry').commandHandler;
let setSetting: typeof import('../src/server/core/server-settings').setSetting;
let CITYHALL: { x: number; y: number; z: number };
let INSURANCE_DESK: { x: number; y: number; z: number };

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const shown = (src: number) => {
  const last = to(src, 'tutorial_update').at(-1);
  return last ? (JSON.parse(String(last.args[0])) as { step: number; title: string; keys: string[][]; place: string; last: boolean; reward: number; replay: boolean }) : null;
};
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const place = (src: number, v: { x: number; y: number; z: number }) => coords.set(src, [v.x, v.y, v.z]);
const ATM = { x: 100, y: 100, z: 30 };
const JOB_POS = { x: -1366.0929, y: 56.7827, z: 54.0985 };
/** „Weiter“ nach der Mindestanzeigedauer */
const later = () => Date.now() + 10_000;

function makeChar(src: number, accId: number, charId: number, step: number | null): Ch {
  const p = players.get(src);
  p.accountId = accId;
  p.accountName = 'Acc' + accId;
  const c = new chars.Character(p, accId, charId);
  c.loaded = true;
  c.online = true;
  c.created = true;
  c.tutorialStep = step;
  chars.characters.set(accId, c);
  if (step !== null) stepDb.set(charId, step);
  buckets.set(src, 0);
  coords.set(src, [0, 0, 0]);
  return c;
}
async function cmd(c: Ch, text: string): Promise<void> {
  const words = text.split(' ');
  await commandHandler('/tutorial')!({ p: c.player, c, message: text, words, check: text.toLowerCase().split(' ') });
}

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  ({ players } = await import('../src/server/core/player'));
  ({ commandHandler } = await import('../src/server/chat/registry'));
  ({ setSetting } = await import('../src/server/core/server-settings'));
  ({ CITYHALL } = await import('../src/server/world/cityhall'));
  ({ INSURANCE_DESK } = await import('../src/server/world/service-points'));
  (await import('../src/server/economy/atm')).setAtms([
    { id: 1, name: 'weit', x: 5000, y: 5000, z: 0 },
    { id: 2, name: 'nah', ...ATM },
  ]);
  (await import('../src/server/economy/jobs')).setJobs([
    { id: 1, name: 'Gärtner', pos: JOB_POS, r: 0, ped: '', animDict: '', animName: '', money: 10, needVeh: true, time: 5, points: [] },
  ]);
  t = await import('../src/server/character/tutorial');
  t.registerTutorial();
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  failExecute = false;
  t.resetTutorialState();
});

describe('Einsteiger-Tutorial', () => {
  it('neuer Charakter: Schritt 1 wird gespeichert und erst nach dem Intro angezeigt', async () => {
    const c = makeChar(1, 10, 100, null);
    buckets.set(1, 1); // Intro läuft in Dimension 1
    c.player.data.set('introActive', true);
    t.beginTutorialForNewCharacter(c);
    await Promise.resolve();
    expect(stepDb.get(100)).toBe(1);
    expect(c.tutorialStep).toBe(1);
    await t.checkTutorials();
    expect(shown(1)).toBeNull();
    // complete_intro: Dimension 0, Intro-Flag weg
    c.player.data.delete('introActive');
    buckets.set(1, 0);
    await t.checkTutorials();
    const s = shown(1)!;
    expect(s.step).toBe(1);
    expect(s.keys.map((k) => k[0])).toEqual(expect.arrayContaining(['E', 'I', 'F2', 'F3', 'X', 'F6']));
    expect(to(1, 'player_setwaypoint')).toHaveLength(0); // Willkommen: kein Ort
  });

  it('„Weiter“ nur für den angezeigten Schritt und nicht sofort; Rathaus per Ankunft', async () => {
    const c = makeChar(1, 10, 100, 1);
    t.startTutorial(c, 1);
    expect(await t.nextStep(c, 1)).toBe(false); // Mindestanzeigedauer
    expect(await t.nextStep(c, 2, later())).toBe(false); // falscher Schritt
    expect(await t.nextStep(c, 1, later())).toBe(true);
    expect(shown(1)!.step).toBe(2);
    expect(stepDb.get(100)).toBe(2);
    expect(to(1, 'player_setwaypoint').at(-1)!.args).toEqual([CITYHALL.x, CITYHALL.y]);
    // weit weg: nichts
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(2);
    // an der Stadthalle: weiter zur Bank, Wegpunkt zum nächsten Automaten
    place(1, CITYHALL);
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(3);
    expect(stepDb.get(100)).toBe(3);
    expect(notes(1)).toContain('Stadthalle erreicht!');
    expect(to(1, 'player_setwaypoint').at(-1)!.args).toEqual([ATM.x, ATM.y]);
  });

  it('Bank → Job: ohne Job nur Wegpunkt zum Rathaus, mit Job zum Startpunkt; Koma pausiert', async () => {
    const c = makeChar(1, 10, 100, 3);
    t.startTutorial(c, 3);
    place(1, ATM);
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(4);
    expect(shown(1)!.place).toBe('Stadthalle (Job annehmen)');
    place(1, CITYHALL);
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(4); // Ankunft ohne Job zählt nicht
    c.jobId = 1;
    await t.checkTutorials();
    expect(shown(1)!.place).toBe('Startpunkt Gärtner');
    expect(to(1, 'player_setwaypoint').at(-1)!.args).toEqual([JOB_POS.x, JOB_POS.y]);
    c.dead = true;
    place(1, JOB_POS);
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(4);
    c.dead = false;
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(5);
    expect(shown(1)!.place).toBe('DMV');
    c.jobId = 0;
  });

  it('Krankenhaus-Schritt erklärt die Versicherung und zielt auf die Krankenkasse', async () => {
    const c = makeChar(1, 10, 100, 6);
    t.startTutorial(c, 6);
    const payload = JSON.parse(String(to(1, 'tutorial_update').at(-1)!.args[0])) as { text: string[] };
    expect(payload.text.join(' ')).toContain('50 %');
    expect(to(1, 'player_setwaypoint').at(-1)!.args).toEqual([INSURANCE_DESK.x, INSURANCE_DESK.y]);
    place(1, INSURANCE_DESK);
    await t.checkTutorials();
    expect(shown(1)!.step).toBe(7);
    expect(shown(1)!.last).toBe(true);
    expect(shown(1)!.reward).toBe(500);
  });

  it('Abschluss zahlt die Belohnung genau einmal, Wiederholung zahlt nichts', async () => {
    const c = makeChar(1, 10, 100, 7);
    const bank = c.moneyBank;
    t.startTutorial(c, 7);
    expect(await t.nextStep(c, 7, later())).toBe(true);
    expect(c.moneyBank).toBe(bank + 500);
    expect(stepDb.get(100)).toBeNull();
    expect(c.tutorialStep).toBeNull();
    expect(to(1, 'tutorial_hide')).toHaveLength(1);
    expect(t.tutorialRunning(c)).toBe(false);
    // /tutorial: Wiederholung ohne Speichern und ohne Belohnung
    executed.length = 0;
    await cmd(c, '/tutorial');
    expect(shown(1)!.replay).toBe(true);
    expect(shown(1)!.reward).toBe(0);
    for (let s = 1; s <= 7; s++) expect(await t.nextStep(c, s, later())).toBe(true);
    expect(c.moneyBank).toBe(bank + 500);
    expect(executed.filter((e) => e.sql.includes('tutorialStep'))).toHaveLength(0);
  });

  it('erneuter Abschluss eines bereits abgeschlossenen Durchlaufs (z. B. zweite Sitzung) zahlt nicht doppelt', async () => {
    const c = makeChar(1, 10, 101, 7);
    stepDb.set(101, null); // DB sagt: schon ausgezahlt
    const bank = c.moneyBank;
    t.startTutorial(c, 7);
    await t.nextStep(c, 7, later());
    expect(c.moneyBank).toBe(bank);
  });

  it('Überspringen merkt 0, /tutorial startet den ersten Durchlauf neu (mit Belohnung)', async () => {
    const c = makeChar(1, 10, 102, 3);
    t.startTutorial(c, 3);
    await cmd(c, '/tutorial skip');
    expect(stepDb.get(102)).toBe(0);
    expect(c.tutorialStep).toBe(0);
    expect(to(1, 'tutorial_hide')).toHaveLength(1);
    expect(t.tutorialRunning(c)).toBe(false);
    await cmd(c, '/tutorial skip');
    expect(notes(1).at(-1)).toBe('Es läuft gerade kein Tutorial.');
    await cmd(c, '/tutorial');
    expect(shown(1)!.step).toBe(1);
    expect(shown(1)!.replay).toBe(false);
    expect(stepDb.get(102)).toBe(1);
  });

  it('Client-Events: Überspringen-Knopf und ungültiger Schritt', async () => {
    const c = makeChar(1, 10, 103, 2);
    t.startTutorial(c, 2);
    await call('tutorial_next', 1, 99); // außerhalb 1..7 → verworfen
    await call('tutorial_next', 1, 'x');
    expect(shown(1)!.step).toBe(2);
    await call('tutorial_skip', 1);
    expect(stepDb.get(103)).toBe(0);
  });

  it('Spawn setzt einen offenen ersten Durchlauf fort, Altbestand (NULL) nicht', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    const c = makeChar(1, 10, 104, 5);
    await hooks.characterSpawned.run(c.player);
    expect(shown(1)!.step).toBe(5);
    emitted.length = 0;
    const old = makeChar(2, 11, 105, null);
    await hooks.characterSpawned.run(old.player);
    expect(shown(2)).toBeNull();
    // Verlassen räumt auf
    await hooks.playerLeaving.run(c.player);
    expect(t.tutorialRunning(c)).toBe(false);
  });

  it('Einstellung 0 $ und DB-Fehler: keine Zahlung', async () => {
    await setSetting(fakeDb, 'tutorial.reward', 0, 1);
    const c = makeChar(1, 10, 106, 7);
    const bank = c.moneyBank;
    t.startTutorial(c, 7);
    await t.nextStep(c, 7, later());
    expect(c.moneyBank).toBe(bank);
    await setSetting(fakeDb, 'tutorial.reward', 500, 1);
    const d = makeChar(1, 10, 107, 7);
    t.startTutorial(d, 7);
    failExecute = true;
    await t.nextStep(d, 7, later());
    expect(d.moneyBank).toBe(bank);
  });

  it('Charakterzeile: tutorialStep wird gelesen, fehlende Spalte gilt als fertig', () => {
    const c = makeChar(1, 10, 108, null);
    c.applyCharacterRow({ tutorialStep: 4 });
    expect(c.tutorialStep).toBe(4);
    c.applyCharacterRow({});
    expect(c.tutorialStep).toBeNull();
  });
});
