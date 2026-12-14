import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 12.12.2026 OPEN-D6 (Ladenraub /rob): Laden 2 h gesperrt (wie bisher), serverweit mind. 20 min zwischen zwei
 * Raubstarts, Meldungen mit Restzeit. Abhängigkeiten nachgebildet; Ablauf mit Szenario/SAPD: tests/szenario.test.ts.
 */
(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;
const notes: { text: string }[] = [];
vi.mock('../src/server/core/notify', () => ({ notify: (_p: unknown, _c: string, _h: string, text: string) => notes.push({ text }) }));
vi.mock('../src/server/fraction/core', () => ({ memberAmount: () => 10 }));
vi.mock('../src/server/fraction/szenario', () => ({ szenarioActive: () => false }));
vi.mock('../src/server/phone/service', () => ({ addLspdCall: () => undefined }));
vi.mock('../src/server/weapons/index', () => ({ currentWeapon: () => 'WEAPON_PISTOL' }));
vi.mock('../src/server/character/character', () => ({ characters: new Map() }));
vi.mock('../src/server/chat/registry', () => ({ command: () => undefined }));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));
const shopA = { id: 1, x: 0, y: 0, z: 0, description: 'A', shoprobAllowed: true, isGunstore: false };
const shopB = { id: 2, x: 1000, y: 0, z: 0, description: 'B', shoprobAllowed: true, isGunstore: false };
vi.mock('../src/server/economy/shop', () => ({ allShops: () => [shopA, shopB] }));

const R = await import('../src/server/economy/shoprob');

let at = { x: 0, y: 0, z: 0 };
const p = {
  distanceTo: (o: { x: number; y: number; z: number }) => Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z),
  triggerEvent: () => undefined,
};
const c = { characterId: 77, fractionId: 0, fracRank: 0, task: 0, player: p, dead: false, cuffed: false, policeCuffed: false, handTransaction: () => undefined };
const rob = (now: number) => R.rob(p as never, c as never, () => 0, now);
const MIN = 60_000;
const T0 = 1_000_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  R.resetShopRob();
  notes.length = 0;
  at = { x: 0, y: 0, z: 0 };
});

describe('Ladenraub-Sperren (OPEN-D6, 12.12.2026)', () => {
  it('Standardwerte: Abstand 20 min serverweit', () => {
    expect(R.ROB_GAP_MS()).toBe(20 * MIN);
  });
  it('serverweit mind. 20 min zwischen zwei Raubstarts, Meldung mit Restzeit', () => {
    rob(T0);
    expect(R.shopRobCooldown(T0 + 19 * MIN)).toBe(true);
    at = { x: 1000, y: 0, z: 0 }; // anderer Laden
    notes.length = 0;
    rob(T0 + 5 * MIN);
    expect(notes.at(-1)!.text).toBe('Gerade wurde erst ein Laden überfallen. Der nächste Raub ist in 15 Minuten möglich.');
    rob(T0 + 20 * MIN - 30_000);
    expect(notes.at(-1)!.text).toContain('in 30 Sekunden möglich');
    // nach 20 min: anderer Laden geht
    notes.length = 0;
    rob(T0 + 20 * MIN);
    expect(R.shopRobCooldown(T0 + 20 * MIN)).toBe(true); // neuer Start setzt den Abstand neu
    expect(notes.some((n) => n.text.includes('nicht'))).toBe(false);
    expect(R.shopLockLeft(2, T0 + 20 * MIN)).toBe(120 * MIN);
  });
  it('derselbe Laden bleibt 2 h gesperrt, Meldung mit Restzeit; danach wieder frei', () => {
    rob(T0);
    notes.length = 0;
    rob(T0 + 30 * MIN); // Abstand vorbei, Laden noch gesperrt
    expect(notes.at(-1)!.text).toBe('Dieser Laden wurde vor Kurzem überfallen. Er kann erst in 1 Stunde 30 Minuten wieder ausgeraubt werden.');
    expect(R.shopLockLeft(1, T0 + 120 * MIN)).toBe(0);
    notes.length = 0;
    rob(T0 + 120 * MIN);
    expect(notes.some((n) => n.text.includes('überfallen.'))).toBe(false);
    expect(R.shopLockLeft(1, T0 + 120 * MIN)).toBe(120 * MIN);
  });
  it('HEAT2 (14.12.2026): jeder Raubstart legt Heat (heat.shopRob) am Laden, abgelehnte nicht', async () => {
    const H = await import('../src/server/fraction/heat');
    H.resetHeatForTests();
    rob(T0);
    expect(H.heatOf('c:77')).toBe(H.HEAT.shopRob);
    expect(H.heatEntry('c:77')!.activity).toBe('shoprob');
    expect(H.heatEntry('c:77')!.pos).toEqual({ x: 0, y: 0, z: 0 });
    rob(T0 + MIN); // Abstand – abgelehnt
    expect(H.heatOf('c:77')).toBe(H.HEAT.shopRob);
  });
  it('Restzeit-Text', () => {
    expect(R.remainingText(1)).toBe('1 Sekunde');
    expect(R.remainingText(59_000)).toBe('59 Sekunden');
    expect(R.remainingText(60_000)).toBe('1 Minute');
    expect(R.remainingText(61_000)).toBe('2 Minuten');
    expect(R.remainingText(120 * MIN)).toBe('2 Stunden');
    expect(R.remainingText(61 * MIN)).toBe('1 Stunde 1 Minute');
  });
});
