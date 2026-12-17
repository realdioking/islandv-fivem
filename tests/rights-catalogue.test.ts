import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { IvPlayer } from '../src/server/core/player';

/**
 * Phase 1c – Rechtekatalog: alle Server-Module mit benannten Rechten (über main.ts) laden und prüfen, dass der Katalog
 * konsistent ist und die Standardwerte den bisherigen Rangprüfungen entsprechen (keine Verhaltensänderung ohne Häkchen).
 * Natives werden wie in server-registration.test.ts gestubbt.
 */
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetCurrentResourceName: () => 'islandv',
  RegisterCommand: () => undefined,
  exports: deep(),
  source: 0,
});
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

type Rights = typeof import('../src/server/core/rights');
let R: Rights;

const player = (rank: number, extra: Record<string, unknown> = {}) => {
  const data = new Map<string, unknown>([['adminlevel', rank], ...Object.entries(extra)]);
  return { data } as unknown as IvPlayer;
};
/** Ränge 0–8, denen ein Recht standardmäßig zusteht */
// ADMINLEITER 17.12.2026: Level 1 ist kein Adminrang mehr (Gamedesigner = Zusatzrolle); Mindestrang 1 = alle Teamränge
const ranksWith = (key: string) => [0, 2, 3, 4, 5, 6, 7, 8].filter((r) => R.can(player(r), key));
const from = (n: number) => [2, 3, 4, 5, 6, 7, 8].filter((r) => r >= n);

function filesWithRights(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const f = join(dir, name);
    if (statSync(f).isDirectory()) out.push(...filesWithRights(f));
    else if (f.endsWith('.ts') && !f.endsWith(join('core', 'rights.ts')) && /defineRights?\(/.test(readFileSync(f, 'utf8'))) out.push(f);
  }
  return out;
}

beforeAll(async () => {
  await import('../src/server/main');
  R = await import('../src/server/core/rights');
  R.resetRights();
});

describe('Rechtekatalog', () => {
  it('ist vollständig angemeldet: Schlüssel eindeutig, ≤ 64 Zeichen, Label/Kategorie, Rang 1–8', () => {
    const all = R.allRights();
    expect(all.length).toBeGreaterThan(100);
    expect(new Set(all.map((d) => d.key)).size).toBe(all.length);
    for (const d of all) {
      expect(d.key.length, d.key).toBeLessThanOrEqual(64);
      expect(d.key, d.key).toMatch(/^[a-z][a-zA-Z0-9]*\.[a-zA-Z0-9]+$/);
      expect(d.label.trim().length, d.key).toBeGreaterThan(0);
      expect(d.category.trim().length, d.key).toBeGreaterThan(0);
      expect(Number.isInteger(d.minRank) && d.minRank >= 1 && d.minRank <= 8, d.key).toBe(true);
      for (const r of d.defaultRanks ?? []) expect(r >= 1 && r <= 8, d.key).toBe(true);
      for (const role of d.roles ?? []) expect(R.isRole(role), d.key).toBe(true);
    }
  });

  it('jedes Modul mit Rechten ist über main.ts erreichbar', () => {
    const files = filesWithRights(join(__dirname, '..', 'src', 'server'));
    expect(files.length).toBeGreaterThan(30);
    const categories = new Set(R.allRights().map((d) => d.category));
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/defineRights\('([^']+)'/g)) expect(categories.has(m[1]!), `${f}: ${m[1]}`).toBe(true);
    }
  });

  it('Standardwerte entsprechen den bisherigen Rangprüfungen', () => {
    const expected: Record<string, number> = {
      'moderation.kick': 3,
      'moderation.ban': 4,
      'moderation.unban': 4,
      'moderation.afreeze': 4,
      'teleport.goto': 1,
      'teleport.stp': 6,
      'teleport.noclip': 4,
      'fahrzeuge.veh': 3,
      'fahrzeuge.mveh': 5,
      'fahrzeuge.motorAdmin': 4,
      'items.giveitem': 5,
      'items.giveall': 6,
      'knast.ajail': 4,
      'spieler.kill': 7,
      'spieler.revive': 4,
      'teamchat.a': 5,
      'teamchat.t': 1,
      'welt.weather': 4,
      'welt.restart': 6,
      'team.setRank': 7,
      'fraktionen.setfs': 7,
      'fraktionen.duty': 6,
      'anticheat.acinfo': 3,
      'anticheat.acpardon': 6,
      'anticheat.acstats': 6,
      'anticheat.weaponExempt': 5,
      'charakter.recreatechar': 4,
      'charakter.restorechar': 6,
      'bauen.createshop': 7,
      'bauen.sfi': 8,
      'events.event': 6,
      'events.infect': 5,
      'support.use': 3,
      'support.kick': 3,
      'laptop.gifts': 7,
      'laptop.openWithoutItem': 3,
      'tuning.freeTuning': 8,
      'tueren.fraktion': 5,
      'waffen.forbiddenWeapons': 8,
      'waffen.firework': 1,
      'admindienst.aduty': 1,
      'admindienst.showName': 4,
      // Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): Info wie /acinfo, Reset nur Projektleitung
      'szenarien.capInfo': 3,
      'szenarien.capReset': 8,
    };
    for (const [key, min] of Object.entries(expected)) {
      expect(R.rightDef(key), key).toBeDefined();
      expect(ranksWith(key), key).toEqual(from(min));
    }
    // Sonderfall „nur Rang 7“ (Rang 8 erreicht die Stelle nie, siehe weapons/index.ts)
    expect(ranksWith('waffen.forbiddenNoBan')).toEqual([7, 8]);
  });

  it('Zusatzrollen geben ihre Rechte unabhängig vom Rang, Häkchen überschreiben den Standard', () => {
    expect(R.can(player(0, { teamVer: 1 }), 'team.setRank')).toBe(true);
    expect(R.can(player(0, { teamVer: 1 }), 'team.setTeamVer')).toBe(false);
    expect(R.can(player(0, { frakVer: 1 }), 'fraktionen.remfs')).toBe(true);
    expect(R.can(player(0, { roles: ['gamedesign'] }), 'bauen.createshop')).toBe(true);
    expect(R.can(player(0, { roles: ['gamedesign'] }), 'bauen.refreshvehicles')).toBe(false);
    // ADMINLEITER: Gamedesigner (Zusatzrolle) behält alle Rechte „ab Team“ (bisher Adminrang 1), aber nicht mehr
    expect(R.can(player(0, { roles: ['gamedesign'] }), 'teleport.goto')).toBe(true);
    expect(R.can(player(0, { roles: ['gamedesign'] }), 'moderation.kick')).toBe(false);
    expect(R.can(player(0, { roles: ['eventver'] }), 'events.event')).toBe(true);
    expect(R.can(player(6, { roles: ['eventver'] }), 'moderation.kick')).toBe(true);
    expect(R.can(player(2, { roles: ['eventver'] }), 'moderation.kick')).toBe(false);
  });
});
