import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * Server-Seite des Hand-Objekts (Handy/Tablet beim Öffnen, 13.12.2026): Prüfung der gemeldeten Netz-ID
 * (Modell, Ersteller), höchstens ein Objekt je Spieler, Löschen beim Verlassen und nach Client-Meldung.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const entities = new Map<number, { model: number; creator: number }>();
const deleted: number[] = [];
const hash = (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0);
Object.assign(globalThis, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetHashKey: hash,
  NetworkGetEntityFromNetworkId: (netId: number) => netId - 1000,
  DoesEntityExist: (e: number) => entities.has(e),
  GetEntityModel: (e: number) => entities.get(e)?.model ?? 0,
  NetworkGetFirstEntityOwner: (e: number) => entities.get(e)?.creator ?? -1,
  DeleteEntity: (e: number) => (deleted.push(e), entities.delete(e)),
});

let H: typeof import('../src/server/character/hand-props');
let hooks: typeof import('../src/server/core/hooks').hooks;
let p: import('../src/server/core/player').IvPlayer;
beforeAll(async () => {
  H = await import('../src/server/character/hand-props');
  hooks = (await import('../src/server/core/hooks')).hooks;
  const { players } = await import('../src/server/core/player');
  p = players.get(7);
  H.registerHandProps();
});
beforeEach(() => {
  entities.clear();
  deleted.length = 0;
  emitted.length = 0;
});

describe('Hand-Objekt (Server)', () => {
  it('show/hide gehen an den Client', () => {
    H.showHandProp(p, 'tablet');
    H.hideHandProp(p);
    expect(emitted.map((e) => [e.target, e.name, ...e.args])).toEqual([
      [7, 'iv:handprop:show', 'tablet'],
      [7, 'iv:handprop:hide'],
    ]);
  });

  it('verwirft falsches Modell, fremde und fehlende Objekte', () => {
    entities.set(1, { model: hash('prop_cs_tablet'), creator: 7 });
    expect(H.adoptHandProp(p, 'phone', 1001)).toBe(false); // Modell passt nicht zur Art
    entities.set(2, { model: hash('prop_npc_phone_02'), creator: 8 });
    expect(H.adoptHandProp(p, 'phone', 1002)).toBe(false); // von einem anderen Spieler erzeugt
    expect(H.adoptHandProp(p, 'phone', 1099)).toBe(false); // existiert nicht
    expect(H.trackedHandProp(7)).toBeUndefined();
    expect(deleted).toEqual([]);
  });

  it('übernimmt ein gültiges Objekt; eine neue Meldung löscht das alte; Verlassen löscht das aktuelle', async () => {
    entities.set(3, { model: hash('prop_npc_phone_02'), creator: 7 });
    entities.set(4, { model: hash('prop_cs_tablet'), creator: 7 });
    expect(H.adoptHandProp(p, 'phone', 1003)).toBe(true);
    expect(H.trackedHandProp(7)).toBe(3);
    expect(H.adoptHandProp(p, 'tablet', 1004)).toBe(true);
    expect(deleted).toEqual([3]);
    await hooks.playerLeaving.run(p);
    expect(deleted).toEqual([3, 4]);
    expect(H.trackedHandProp(7)).toBeUndefined();
  });

  it('Events sind registriert', () => {
    expect(handlers.has('iv:handprop:created')).toBe(true);
    expect(handlers.has('iv:handprop:removed')).toBe(true);
    expect(hooks.playerLeaving.names()).toContain('handProps');
  });
});
