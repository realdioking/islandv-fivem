import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – JS-Modul der UI ohne Typen
import { commonName, filterGroups, groupCloths, variantKey } from '../ui/src/components/window/cloth-variants.js';

/** KLEIDUNGVARIANTEN 16.12.2026: Laden/Umkleide zeigen ein Kleidungsstück einmal, Farben erst nach Klick. Ingame nicht getestet. */
type C = { id?: number; clothName: string; price?: number; component: number; drawable: number; texture: number; accessoire: boolean };
const c = (clothName: string, drawable: number, texture: number, extra: Partial<C> = {}): C => ({ clothName, component: 11, drawable, texture, accessoire: false, price: 100, ...extra });

describe('Kleidung gruppieren', () => {
  it('ein Eintrag je Slot + Drawable, Varianten nach Textur, Name aus gemeinsamem Anfang', () => {
    const g = groupCloths([c('Hoodie rot', 5, 2), c('Lederjacke', 9, 0), c('Hoodie schwarz', 5, 0), c('Hoodie weiß', 5, 1)]);
    expect(g.map((x: { name: string }) => x.name)).toEqual(['Hoodie', 'Lederjacke']);
    expect(g[0].items.map((x: C) => x.texture)).toEqual([0, 1, 2]);
    expect(g[0].labels).toEqual(['schwarz', 'weiß', 'rot']);
    expect(g[1].labels).toEqual(['Farbe 1']);
  });

  it('nummerierte Namen → „Farbe N“, Props und Kleidung mit gleichem Drawable getrennt, Preisspanne', () => {
    const g = groupCloths([c('Shirt 1', 3, 0, { price: 50 }), c('Shirt 2', 3, 1, { price: 80 }), c('Hut', 3, 0, { accessoire: true, component: 11 })]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ name: 'Shirt', labels: ['Farbe 1', 'Farbe 2'], minPrice: 50, maxPrice: 80 });
    expect(commonName(['Jeans – blau', 'Jeans – schwarz'])).toBe('Jeans');
    expect(commonName(['Alpha', 'Beta'])).toBe('');
    expect(groupCloths([c('Alpha', 1, 0), c('Beta 2', 1, 1)])[0].name).toBe('Alpha');
  });

  it('Suche findet Gruppen- und Variantennamen; Variantenschlüssel ohne id (Umkleide)', () => {
    const g = groupCloths([c('Hoodie rot', 5, 0), c('Hoodie blau', 5, 1), c('Jacke', 6, 0)]);
    expect(filterGroups(g, 'BLAU').map((x: { name: string }) => x.name)).toEqual(['Hoodie']);
    expect(filterGroups(g, '')).toHaveLength(2);
    expect(variantKey(c('x', 5, 1))).toBe('c11:5:1');
  });
});

describe('Einbindung', () => {
  it('Laden und Umkleide nutzen die Gruppierung; Kauf/Anziehen nur in der aufgeklappten Auswahl', () => {
    for (const f of ['ClothShop', 'ClothChange']) {
      const s = readFileSync(`ui/src/components/window/${f}.vue`, 'utf8');
      expect(s).toContain('mixins: [clothVariantsMixin]');
      expect(s).toContain('v-for="g in visibleGroups"');
      expect(s).toContain('class="cv_panel"');
      expect(s).not.toContain('clothsSearch');
    }
    const shop = readFileSync('ui/src/components/window/ClothShop.vue', 'utf8');
    expect(shop).toContain('@click="addCloth(activeOf(g))"');
    expect(shop).toContain('this.selectedCloth.splice(i, 1)');
    expect(readFileSync('ui/src/components/window/ClothChange.vue', 'utf8')).toContain('@click="selectCloth(activeOf(g))"');
    expect(readFileSync('ui/src/components/window/ClothChange.vue', 'utf8')).toMatch(/outfit8: \{/);
    expect(readFileSync('ui/src/style/ClothShop.css', 'utf8')).toContain('.cv_chip.cv_on');
  });
});
