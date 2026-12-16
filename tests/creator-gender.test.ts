import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultAppearance } from '../src/shared/appearance';

/** CREATORBART/CREATORELTERN/CREATORFARBE 16.12.2026. Ingame nicht getestet. */
const src = readFileSync('ui/src/components/window/index.js', 'utf8');
const vue = readFileSync('ui/src/components/window/CreateChar.vue', 'utf8');

describe('Charakter-Editor', () => {
  it('Server 1 = Mann → Editorliste 0 (Männer, mit Bart); 0 = Frau → Liste 1', () => {
    const body = /export function editorGender\(serverGender\) \{([\s\S]*?)\n\}/.exec(src)![1];
    const editorGender = new Function('serverGender', body) as (g: unknown) => number;
    expect(editorGender(1)).toBe(0);
    expect(editorGender(0)).toBe(1);
    expect(src).toContain('this.gender = editorGender(gender)');
    expect(src).toContain('this.gender = editorGender(temp.gender)');
    expect(src).toMatch(/beard: \{[^}]*male: true/); // Bart nur bei Liste 0
    expect(src).toContain('.filter((o) => !o.male || this.gender == 0)');
  });

  it('Eltern-Standard 50/50 und sofort angewendet', () => {
    expect(defaultAppearance()).toMatchObject({ shape: 0.5, skin: 0.5 });
    expect(src).toMatch(/resemblace: 50,\s*skinTone: 50/);
    expect(src).toMatch(/editorGender\(gender\)[\s\S]{0,600}this\.setParents\(\)/);
  });

  it('Farbauswahl in beiden Designs, keine 0–63-Schieberegler mehr', () => {
    expect(vue).not.toContain('max="63"');
    expect((vue.match(/<color-picker variant="old"|<color-picker v-if="gender == 0" variant="old"/g) || []).length).toBe(5);
    expect((vue.match(/<color-picker :colors/g) || []).length).toBe(2);
    expect(src).toContain('components: { ColorPicker }');
  });
});
