import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Character } from '../src/server/character/character';

/**
 * ADMINTAG (15.12.2026): Nametag-Daten (Name, Charakter-ID) gehen nur an Admins im Dienst bzw. mit eingeblendeten
 * Namen, gefiltert nach Adminrang wie im Bestand (module/player/index.js: adminRank >= Ziel-adminRank).
 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerName: () => 'Anzeige',
  Player: () => ({ state: { set: () => undefined } }),
});

let N: typeof import('../src/server/admin/nametags');
let players: typeof import('../src/server/core/player').players;
let characters: typeof import('../src/server/character/character').characters;
let hooks: typeof import('../src/server/core/hooks').hooks;

beforeAll(async () => {
  N = await import('../src/server/admin/nametags');
  ({ players } = await import('../src/server/core/player'));
  ({ characters } = await import('../src/server/character/character'));
  ({ hooks } = await import('../src/server/core/hooks'));
  N.registerAdminNametags();
});

function mk(id: number, level: number, extra: Partial<Character> = {}) {
  const p = players.get(id);
  p.accountId = 1000 + id;
  p.data.set('adminlevel', level);
  const c = { player: p, online: true, fullName: `Vor${id} Nach${id}`, characterId: 500 + id, aduty: false, showName: false, ...extra } as unknown as Character;
  characters.set(p.accountId, c);
  return { p, c };
}
const last = (id: number) => emitted.filter((e) => e.target === id && e.name === N.NAMETAG_EVENT).at(-1);
const listOf = (id: number) => JSON.parse(String(last(id)!.args[0])) as { id: number; name: string; charId: number }[];

beforeEach(() => {
  for (const p of players.all()) players.remove(p.id);
  characters.clear();
  emitted.length = 0;
});

describe('Admin-Nametags – Datenfreigabe', () => {
  it('Nicht-Admin bzw. Admin außer Dienst bekommt eine leere Liste', () => {
    const { p } = mk(1, 0);
    mk(2, 0);
    N.sendNametags(p);
    expect(listOf(1)).toEqual([]);
    const a = mk(3, 5);
    N.sendNametags(a.p);
    expect(listOf(3)).toEqual([]);
  });

  it('Admin im Dienst: alle anderen Spieler mit Charakter, ohne sich selbst, nur Rang ≤ eigenem Rang', () => {
    const admin = mk(1, 3, { aduty: true });
    mk(2, 0);
    mk(3, 3);
    mk(4, 5); // höherer Rang: Bestand zeigte ihn nicht
    players.get(5); // ohne Charakter (Login): kein Eintrag
    N.sendNametags(admin.p);
    // ADMINTAG2 15.12.2026: dazu Accountname (DB) und Fraktions-ID
    expect(listOf(1).map(({ id, name, charId }) => ({ id, name, charId }))).toEqual([
      { id: 2, name: 'Vor2 Nach2', charId: 502 },
      { id: 3, name: 'Vor3 Nach3', charId: 503 },
    ]);
    expect(listOf(1).every((e) => 'account' in e && 'frac' in e)).toBe(true);
  });

  it('showName (F7) ohne Admindienst gilt wie im Bestand ebenfalls', () => {
    const admin = mk(1, 5, { showName: true });
    mk(2, 0);
    N.sendNametags(admin.p);
    expect(listOf(1).map((e) => e.id)).toEqual([2]);
  });

  it('Charakter geladen / Spieler geht: nur Betrachter werden aktualisiert, der Gehende fehlt', async () => {
    const admin = mk(1, 3, { aduty: true });
    mk(2, 0);
    const joining = mk(3, 0);
    await hooks.characterLoaded.run(joining.p);
    expect(listOf(1).map((e) => e.id)).toEqual([2, 3]);
    expect(last(2)).toBeUndefined(); // Nicht-Admins bekommen nichts
    expect(last(3)).toBeUndefined();
    await hooks.playerLeaving.run(joining.p);
    expect(listOf(1).map((e) => e.id)).toEqual([2]);
    expect(admin.c.aduty).toBe(true);
  });
});
