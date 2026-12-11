import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Schutzmechanismen aus der Gesamtprüfung: State-Bag-Schutz (SEC-25), keine Registereinträge durch
 * späte Events (BUG-27). Nachgebildete FiveM-Globals; ersetzt keinen Test auf einem echten FXServer.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerPed: () => 0,
  source: 0,
});

let guard: typeof import('../src/server/core/statebag-guard');
let playerMod: typeof import('../src/server/core/player');

beforeAll(async () => {
  guard = await import('../src/server/core/statebag-guard');
  playerMod = await import('../src/server/core/player');
});

describe('State-Bag-Schutz', () => {
  it('setzt Client-Änderungen an Serverwerten zurück', () => {
    const p = playerMod.players.get(5);
    p.setShared('invisible', false);
    expect(guard.checkStateBagChange('player:5', 'invisible', false)).toBeUndefined();
    expect(guard.checkStateBagChange('player:5', 'invisible', true)).toEqual({ src: '5', restore: false });
  });

  it('schützt bekannte Schlüssel auch vor dem ersten Serverwert', () => {
    playerMod.players.get(6);
    expect(guard.checkStateBagChange('player:6', 'adminRank', 8)).toEqual({ src: '6', restore: null });
  });

  it('vergleicht Objekte inhaltlich und lässt fremde Schlüssel und Bags in Ruhe', () => {
    const p = playerMod.players.get(7);
    p.setShared('faceFeature', [0.1, 0.2]);
    expect(guard.checkStateBagChange('player:7', 'faceFeature', [0.1, 0.2])).toBeUndefined();
    expect(guard.checkStateBagChange('player:7', 'proximity', { index: 2 })).toBeUndefined();
    expect(guard.checkStateBagChange('entity:12', 'invisible', true)).toBeUndefined();
    expect(guard.checkStateBagChange('player:99', 'invisible', true)).toBeUndefined();
  });
});

describe('Event-Eingang', () => {
  it('Events unbekannter (getrennter) Spieler legen keinen Registereintrag an', async () => {
    const { onClient } = await import('../src/server/core/events');
    let called = false;
    onClient('test_late', [], () => {
      called = true;
    }, { requireLogin: false });
    g.source = 4242;
    for (const h of handlers.get('test_late') ?? []) await h();
    expect(called).toBe(false);
    expect(playerMod.players.find(4242)).toBeUndefined();
  });
});
