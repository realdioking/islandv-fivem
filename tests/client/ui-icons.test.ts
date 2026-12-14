import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 4): Die NUI nutzt nur noch das lokale Font Awesome 5
 * (ui/src/style/fontawesome.css); Font Awesome 6 vom CDN wurde aus ui/public/index.html (seit Vite: ui/index.html) entfernt. Jede in der UI oder in
 * Server-/Client-Texten verwendete Symbolklasse `fa-…` muss deshalb im lokalen Font Awesome 5 definiert sein.
 */
const root = join(import.meta.dirname, '..', '..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : [p];
  });
const fa = readFileSync(join(root, 'ui', 'src', 'style', 'fontawesome.css'), 'utf8');
const defined = new Set([...fa.matchAll(/\.(fa-[a-z0-9-]+)/g)].map((m) => m[1]));
/**
 * Bekannte Lücken außerhalb des UI-Bereichs (im Bericht gemeldet, nicht hier behoben):
 * fa-soap – src/server/character/achievements.ts (Erfolge „Geldwäsche“), erst ab FA 5.13; Vorschlag fa-tint/fa-shower.
 */
const KNOWN_OUTSIDE_UI = new Set(['fa-soap']);

function iconUses(files: string[]) {
  const uses = new Map<string, string>();
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bfa-[a-z0-9-]+/g)) if (!uses.has(m[0])) uses.set(m[0], f);
  }
  return uses;
}

describe('Symbole nur aus dem lokalen Font Awesome 5', () => {
  it('index.html lädt nichts von externen Servern (kein CDN)', () => {
    // Vue-3-Migration Schritt 1 (14.12.2026): index.html liegt für Vite direkt in ui/ (vorher ui/public/index.html)
    const html = readFileSync(join(root, 'ui', 'index.html'), 'utf8');
    expect(html).not.toMatch(/<(link|script)[^>]+(href|src)\s*=\s*["']https?:/i);
    expect(html).not.toContain('cdnjs');
  });
  it('alle fa-Klassen der UI sind im lokalen Font Awesome 5 definiert', () => {
    const files = walk(join(root, 'ui', 'src')).filter((f) => /\.(vue|js)$/.test(f));
    const missing = [...iconUses(files)].filter(([k]) => !defined.has(k));
    expect(missing).toEqual([]);
  });
  it('alle fa-Klassen in Server-/Client-Texten sind definiert (bis auf gemeldete Lücken)', () => {
    const files = walk(join(root, 'src')).filter((f) => /\.ts$/.test(f));
    const missing = [...iconUses(files)].filter(([k]) => !defined.has(k) && !KNOWN_OUTSIDE_UI.has(k));
    expect(missing).toEqual([]);
  });
  it('das Funk-Symbol im HUD ist eine lokale SVG (Alt- und Neu-Design)', () => {
    const stats = readFileSync(join(root, 'ui', 'src', 'components', 'hud', 'Stats.vue'), 'utf8');
    expect(stats).not.toContain('fa-walkie-talkie');
    expect(stats.match(/<radio-icon \/>/g)).toHaveLength(2);
    const icon = readFileSync(join(root, 'ui', 'src', 'components', 'hud', 'RadioIcon.vue'), 'utf8');
    expect(icon).toMatch(/<svg[^>]*viewBox="0 0 384 512"/);
    expect(icon).toContain('fill: currentColor');
  });
});
