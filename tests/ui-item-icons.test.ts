/**
 * ICONFIX 15.12.2026: jedes Item der Datenbank (Stand RageMP-DB, tests/fixtures/item-images.json) und jedes Item aus den
 * eigenen Migrationen bekommt ein vorhandenes SVG-Icon; das Verzeichnis item-icon-index.json ist aktuell.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import images from './fixtures/item-images.json';

interface IconModule {
  ALIAS: Record<string, string>;
  BY_ID: Record<number, string>;
  itemIconPath(image: string, itemId?: number): string;
  resolveItemIcon(image: string, itemId?: number): string | null;
  useIconTheme(theme: { areas: { items: string } }): void;
  itemIconFallback(e: { target: unknown }): void;
}
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
const { ALIAS, BY_ID, itemIconPath, resolveItemIcon, useIconTheme, itemIconFallback } = (await import('../ui/src/components/window/inventory/item-icon.js')) as IconModule;

const root = path.resolve(__dirname, '../ui/public/icons/items');
const exists = (f: string): boolean => fs.existsSync(path.join(root, f));

describe('Item-Icons (ICONFIX)', () => {
  it('Verzeichnis item-icon-index.json ist aktuell', () => {
    expect(() => execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/gen-item-icons.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
  it('alle Alias- und ID-Ziele existieren', () => {
    for (const f of [...Object.values(ALIAS), ...Object.values(BY_ID)]) expect(exists(f), f).toBe(true);
  });
  it('jedes Datenbank-Item findet ein vorhandenes Icon (auch weapons/ → weapon/, falsche Schreibweise, SOON)', () => {
    const missing = (images as [number, string][]).filter(([id, img]) => {
      const r = resolveItemIcon(img, id);
      return r === null || !exists(r);
    });
    expect(missing).toEqual([]);
  });
  it('Beispiele aus dem Ingame-Fehler', () => {
    useIconTheme({ areas: { items: 'new' } });
    expect(itemIconPath('weapons/assaultRifle.png', 11)).toBe('icons/items/weapon/assaultrifle.svg');
    expect(itemIconPath('weapons/pumpshotgun.png', 32)).toBe('icons/items/weapon/pumpshotgun.svg');
    expect(itemIconPath('ammunation/carbineRifleBullet.png', 268)).toBe('icons/items/ammunation/assaultriflemunition.svg');
    expect(itemIconPath('ressource/fish/shark.png', 305)).toBe('icons/items/fish/hai.svg');
    expect(itemIconPath('gibt/es/nicht.png', 99999)).toBe('icons/items/blank.svg');
  });
  it('Items aus eigenen Migrationen (≥ 700) haben ein SVG', () => {
    const dir = path.resolve(__dirname, '../src/server/migrations');
    const found: string[] = [];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
      for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\[(7\d\d), '[^']+', [\d.]+, '([^']+\.png)'/g)) found.push(m[2]!);
    }
    expect(found.length).toBeGreaterThan(0);
    for (const img of found) expect(resolveItemIcon(img), img).not.toBeNull();
  });
  it('19.12.2026 ICONALT: altes Design → Original-PNG bzw. Icon im alten Stil, Neu → eigenes SVG', () => {
    useIconTheme({ areas: { items: 'old' } });
    expect(itemIconPath('weapons/pumpshotgun.png', 32)).toBe('icons/items/weapon/pumpshotgun.png');
    expect(itemIconPath('attachment/schalldaempfer.png', 1400)).toBe('icons/items-alt/attachment/schalldaempfer.svg');
    useIconTheme({ areas: { items: 'new' } });
    expect(itemIconPath('attachment/schalldaempfer.png', 1400)).toBe('icons/items/attachment/schalldaempfer.svg');
    expect(itemIconPath('weapons/pumpshotgun.png', 32)).toBe('icons/items/weapon/pumpshotgun.svg');
    useIconTheme({ areas: { items: 'old' } });
  });
  it('ICONALT: Icons im alten Stil sind aktuell und vorhanden', () => {
    expect(() => execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/gen-item-icons-alt.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
    const idx = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../ui/src/components/window/inventory/item-icon-alt-index.json'), 'utf8')) as { png: string[]; alt: string[] };
    expect(idx.alt.length).toBeGreaterThan(0);
    for (const f of idx.alt) expect(fs.existsSync(path.resolve(__dirname, '../ui/public/icons/items-alt', f)), f).toBe(true);
  });
  it('ICONALT: Ersatzkette für fehlende Bilder (alt → SVG → PNG → leer, ohne Schleife)', () => {
    const el = { tagName: 'IMG', src: '', dataset: {} as Record<string, string>, getAttribute: () => el.src, setAttribute: (_: string, v: string) => (el.src = v) };
    el.src = 'icons/items-alt/eat/pear.svg';
    const steps: string[] = [];
    for (let i = 0; i < 6; i++) {
      const before = el.src;
      itemIconFallback({ target: el });
      if (el.src === before) break;
      steps.push(el.src);
    }
    expect(steps).toEqual(['icons/items/eat/pear.svg', 'icons/items/eat/pear.png', 'icons/items/blank.svg']);
    itemIconFallback({ target: { tagName: 'IMG', getAttribute: () => 'https://nui-img/x/y', dataset: {}, setAttribute: () => { throw new Error('nicht anfassen'); } } });
  });
});
