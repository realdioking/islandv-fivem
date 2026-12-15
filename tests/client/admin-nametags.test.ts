import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * ADMINTAG (15.12.2026): Admin-Nametags im Client (Port module/player/index.js render-Handler) und der
 * NUI-Fehler „Cannot read properties of null (reading 'scrollHeight')“.
 */
const g = globalThis as Record<string, unknown>;
for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;

let active: number[] = []; // lokale Spielerindizes = Server-ID + 100; 99 = eigener Spieler
const bags = new Map<number, Record<string, unknown>>();
const bagReads: string[] = [];
let ticks = 0;
let tickCounter = 0;
Object.assign(g, {
  PlayerId: () => 99,
  GetActivePlayers: () => [99, ...active],
  GetPlayerServerId: (pl: number) => pl - 100,
  Player: (id: number) => ({
    state: new Proxy(
      {},
      {
        get: (_t, k) => {
          bagReads.push(`${id}.${String(k)}`);
          return bags.get(id)?.[String(k)];
        },
      },
    ),
  }),
  setTick: () => {
    ticks++;
    return ++tickCounter;
  },
  clearTick: () => {
    ticks--;
  },
});

let N: typeof import('../../src/client/modules/admin-nametags');
let local: typeof import('../../src/client/core/player-state').localPlayer;
beforeAll(async () => {
  N = await import('../../src/client/modules/admin-nametags');
  ({ localPlayer: local } = await import('../../src/client/core/player-state'));
});
beforeEach(() => {
  N.resetNametagsForTests();
  active = [];
  bags.clear();
  bagReads.length = 0;
  ticks = 0;
  local.aduty = false;
  local.adminRank = 0;
});

describe('Admin-Nametags (Client)', () => {
  it('Bestandslogik: Text, Leben-Skala, Admindienst-Hinweis', () => {
    expect(N.nametagLabel({ name: 'Max Muster', charId: 12, account: 'maxacc', frac: 3 }, 'steamname')).toBe('Max Muster (maxacc) [12] Frak 3');
    expect(N.nametagLabel({ name: 'Max Muster', charId: 12, account: '', frac: 0 }, 'steamname')).toBe('Max Muster (steamname) [12] Frak 0');
    expect(N.healthFraction(200)).toBe(1);
    expect(N.healthFraction(150)).toBe(0.5);
    expect(N.healthFraction(0)).toBe(0);
    expect(N.dutyLabelVisible({ aduty: false, adminRank: 0 }, { adminRank: 3, spy: false })).toBe(true);
    expect(N.dutyLabelVisible({ aduty: true, adminRank: 8 }, { adminRank: 3, spy: false })).toBe(false); // selbst im Dienst
    expect(N.dutyLabelVisible({ aduty: false, adminRank: 5 }, { adminRank: 3, spy: false })).toBe(false); // höherer Rang
    expect(N.dutyLabelVisible({ aduty: false, adminRank: 0 }, { adminRank: 3, spy: true })).toBe(false); // /spy
  });

  it('ohne Serverliste und ohne Admin im Dienst: kein Tick, keine State-Bag-Lesungen je Durchlauf', () => {
    active = [101, 102];
    N.refreshNametags();
    expect(N.nametagTickActiveForTests()).toBe(false);
    expect(bagReads.sort()).toEqual(['1.aduty', '2.aduty']); // erster Kontakt: einmal
    bagReads.length = 0;
    N.refreshNametags();
    expect(bagReads).toEqual([]);
    expect(ticks).toBe(0);
  });

  it('Serverliste → Ziele nur für gestreamte Spieler, Tick läuft; leere Liste stoppt ihn', () => {
    active = [101, 102];
    N.setNametagEntries(JSON.stringify([{ id: 1, name: 'Max Muster', charId: 7 }, { id: 9, name: 'Weit Weg', charId: 8 }, { id: 'x', name: 1 }]));
    N.refreshNametags();
    expect(N.nametagTargetsForTests()).toEqual([{ player: 101, serverId: 1, info: { name: 'Max Muster', charId: 7, account: '', frac: 0 }, duty: false }]);
    expect(ticks).toBe(1);
    N.refreshNametags();
    expect(ticks).toBe(1); // nicht doppelt gestartet
    N.setNametagEntries('[]');
    N.refreshNametags();
    expect(ticks).toBe(0);
    N.setNametagEntries('kaputt');
    N.refreshNametags();
    expect(N.nametagTargetsForTests()).toEqual([]);
  });

  it('Admin im Dienst in der Nähe: roter Hinweis für normale Spieler, nicht bei /spy', () => {
    active = [103];
    bags.set(3, { aduty: true, adminRank: 3, spy: false });
    N.refreshNametags();
    expect(N.nametagTargetsForTests()).toEqual([{ player: 103, serverId: 3, info: null, duty: true }]);
    N.setDuty(3, false); // State-Bag-Handler: Dienst beendet
    N.refreshNametags();
    expect(N.nametagTargetsForTests()).toEqual([]);
    expect(ticks).toBe(0);
    bags.set(3, { aduty: true, adminRank: 3, spy: true });
    N.setDuty(3, true);
    N.refreshNametags();
    expect(N.nametagTargetsForTests()).toEqual([]);
  });
});

describe('NUI: kein scrollHeight-Zugriff auf null (Client-Fehlerlog 15.12.2026)', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(vue|js|ts)$/.test(f)) files.push(p);
    }
  };
  walk('ui/src');

  it('jede Zuweisung x.scrollTop = x.scrollHeight ist durch eine Null-Prüfung abgesichert', () => {
    const bad: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const m = /([\w$.]+)\.scrollTop\s*=\s*\1\.scrollHeight/.exec(line);
          if (!m) return;
          const v = m[1]!.replace(/[.$]/g, (c) => `\\${c}`);
          if (!new RegExp(`if \\(${v}\\)|${v} &&`).test(line)) bad.push(`${f}:${i + 1}`);
        });
    }
    expect(bad).toEqual([]);
  });

  it('messages.vue: Chat-Verlauf nur scrollen, wenn er gerendert ist', () => {
    const vue = readFileSync('ui/src/components/window/smartphoneApps/messages.vue', 'utf8');
    expect(vue).toContain('if (container) container.scrollTop = container.scrollHeight');
    expect(vue).not.toMatch(/^\s*container\.scrollTop = container\.scrollHeight/m);
  });
});
