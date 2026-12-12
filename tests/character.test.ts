import { describe, expect, it } from 'vitest';
import { Character } from '../src/server/character/character';
import type { IvPlayer } from '../src/server/core/player';

function fakePlayer(pos = { x: 100, y: 200, z: 30 }) {
  const events: unknown[][] = [];
  const p = {
    accountName: 'tester',
    get position() {
      return pos;
    },
    triggerEvent: (...a: unknown[]) => events.push(a),
  } as unknown as IvPlayer;
  return { p, events };
}

const row = {
  id: 5,
  ped: null,
  gender: 1,
  birthDate: null,
  firstname: 'Erika',
  lastname: 'Muster',
  moneyHand: '150.25',
  moneyBank: 1000,
  health: null,
  armor: 20,
  level: 3,
  food: 80,
  thirst: null,
  exp: 7,
  created: 1,
  x: 1,
  y: 2,
  z: 3,
  fractionID: null,
  fracRank: 2,
  ownHouse: null,
  marriedCharacterID: 9,
  double_xp_until: '2026-12-31 23:59:59',
  adminJail: 1,
  adminJailTime: null,
  anim1: 4,
  anim9: 12,
};

describe('Character.applyCharacterRow (loadCharacterInformations)', () => {
  it('übernimmt Werte und Bestands-Standardwerte für NULL', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.applyCharacterRow(row);
    expect(c.firstname).toBe('Erika');
    expect(c.gender).toBe(true);
    expect(c.birthDate).toBe('12.12.2000');
    expect(c.moneyHand).toBe(150); // Phase 3: alte Cent-Beträge werden beim Laden gerundet
    expect(c.health).toBe(100);
    expect(c.thirstLevel).toBe(100);
    expect(c.ownHouse).toBe(-1);
    expect(c.fractionId).toBe(0);
    expect(c.marriedCharacterId).toBe(9);
    expect(c.adminJail).toBe(true);
    expect(c.doubleXpUntil?.getFullYear()).toBe(2026);
    expect(c.animationSlots).toEqual([4, 0, 0, 0, 0, 0, 0, 0, 12]);
  });

  it('Account-Knastspalten überschreiben (auch bei abweichender Schreibweise)', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.applyCharacterRow(row);
    c.applyJailColumns({ adminjail: '0', cpjail: '1', cpjailcheckpointstotal: '12', cpjailcheckpointsdone: null });
    expect(c.adminJail).toBe(false);
    expect(c.cpjail).toBe(true);
    expect(c.cpjailCheckpointsTotal).toBe(12);
    expect(c.cpjailCheckpointsDone).toBe(0);
  });
});

describe('Character.statsUpdate (saveStats)', () => {
  it('erzeugt parametrisierte Updates inkl. Position und Vitalwerten', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.applyCharacterRow(row);
    const u = c.statsUpdate();
    expect(u).toHaveLength(3);
    expect(u.every((x) => !/\d{2,}/.test(x.sql.replace('`id`', '')))).toBe(true);
    expect(u[0]!.params.at(-1)).toBe(5);
    expect(u[0]!.params[3]).toBe(9);
    expect(u[1]!.params[9]).toBeNull(); // fractionID 0 → NULL
    expect(u[2]!.params).toEqual([100, 200, 30, 100, 20, 5]);
  });

  it('PERF-02: regelmäßiges Speichern schreibt nur geänderte Zeilen, Vollspeicherung immer alles', async () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.applyCharacterRow(row);
    c.inPaintball = true; // ohne Waffen-Satz, nur die Stat-UPDATEs
    const sql: string[] = [];
    const q = { execute: async (s: string) => (sql.push(s), { affectedRows: 1, insertId: 0 }), query: async () => [] } as never;
    await c.saveStats(q, new Date(), { onlyChanged: true, activity: false });
    expect(sql).toHaveLength(1);
    await c.saveStats(q, new Date(), { onlyChanged: true, activity: false });
    expect(sql).toHaveLength(1); // unverändert → nichts
    c.moneyHand += 5;
    await c.saveStats(q, new Date(), { onlyChanged: true, activity: false });
    expect(sql).toHaveLength(2);
    await c.saveStats(q, new Date(), { activity: false }); // voll
    expect(sql).toHaveLength(3);
    await c.saveStats(q); // Standard: voll + log_activity
    expect(sql.at(-1)).toContain('log_activity');
  });

  it('speichert keine Position in Interiors, Paintball oder bei Nullkoordinaten', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.inHouseId = 3;
    expect(c.statsUpdate()).toHaveLength(2);
    c.inHouseId = -1;
    c.inPaintball = true;
    expect(c.statsUpdate()).toHaveLength(1);
    const z = new Character(fakePlayer({ x: 0, y: 0, z: 0 }).p, 7, 5);
    expect(z.statsUpdate()).toHaveLength(2);
  });

  it('Tote speichern die Todesposition ohne Vitalwerte', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.dead = true;
    c.deathLocation = { x: 5, y: 6, z: 7 };
    const u = c.statsUpdate();
    expect(u[2]!.params).toEqual([5, 6, 7, 5]);
  });

  it('nach Disconnect zählt die erfasste letzte Position', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.online = false;
    expect(c.statsUpdate()).toHaveLength(2);
    c.lastKnownPosition = { x: 11, y: 12, z: 13 };
    expect(c.statsUpdate()[2]!.params.slice(0, 3)).toEqual([11, 12, 13]);
  });
  it('vor setStats keine Position speichern (Audit 12.12.2026: Login-Strand)', () => {
    const c = new Character(fakePlayer().p, 7, 5);
    c.spawned = false;
    c.lastKnownPosition = { x: 11, y: 12, z: 13 };
    expect(c.positionToSave()).toBeNull();
    c.spawned = true; // setStats setzt das Flag
    expect(c.positionToSave()).not.toBeNull();
  });
});

describe('Geldbuchungen', () => {
  it('handTransaction aktualisiert Anzeige und weist NaN/Infinity ab', () => {
    const { p, events } = fakePlayer();
    const c = new Character(p, 7, 5);
    expect(() => c.handTransaction('Test', Number.NaN)).toThrow(RangeError);
    expect(c.moneyHand).toBe(0);
    expect(events).toEqual([]);
  });
});
