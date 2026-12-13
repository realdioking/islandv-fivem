import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Gesamtprüfung 13.12.2026: statische Prüfungen der Laptop-Apps (Vue-Quellen), ersetzen keinen Ingame-Test. */
const app = (name: string) => readFileSync(`ui/src/components/window/laptopApps/${name}.vue`, 'utf8');

describe('Laptop-Apps (Vue-Quellen)', () => {
  it('Rang wird nicht mehr lokal gezählt; offener Verwalten-Dialog wird an die neue Liste gebunden', () => {
    for (const name of ['ARMY', 'DARKNET', 'DRIVING', 'FIB', 'GOVERMENT', 'LSMC', 'LSPD']) {
      const src = app(name);
      expect(src, name).not.toMatch(/member\.rank [+-]= 1/);
      expect(src, name).toMatch(/const fresh = \(this\.\w+\.members \|\| \[\]\)\.find\(\(m\) => m\.accountID === this\.selectedMemberForManage\.accountID\)/);
    }
  });

  it('Betreiberwunsch 13.12.2026: Gesucht-Liste ohne Orten-Knopf und ohne „HE“-Angabe, Akte per Zeilenklick bleibt', () => {
    const src = app('FIB');
    expect(src).not.toContain('laptop_fib_locateCharacter');
    expect(src).not.toContain('fib_wanted_locate_btn');
    expect(src).not.toMatch(/parts\.push\('HE/);
    expect(src).toContain('@click="openWantedAkte(member)"');
    expect(src).toContain('laptop_fib_locatePlayer'); // Ortungsfeld oben bleibt
  });
});
