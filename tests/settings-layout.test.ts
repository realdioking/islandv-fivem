import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERAL_GROUP, OTHER_AREA, SETTINGS_AREAS, areaOf, compareGroups, groupLabels, labelPrefix } from '../src/server/admin/settings-layout';

/** SETTINGS2 16.12.2026: Gliederung von /settings (Bereiche, Gruppen). Ingame nicht getestet. */

/** Alle Kategorien aus defineSetting({…}) und defineSettingTool({…}) im Server-Code (Literal oder Konstante der Datei) */
function sourceCategories(): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) {
        const s = readFileSync(p, 'utf8');
        const blocks = s.match(/defineSetting(?:Tool)?\(\{[\s\S]*?\}\)/g) ?? [];
        for (const b of blocks) {
          const lit = /category:\s*'([^']+)'/.exec(b);
          if (lit) out.add(lit[1]!);
          const ref = /category:\s*([A-Z_][A-Z0-9_]*)\b/.exec(b);
          if (ref) {
            const c = new RegExp(`const ${ref[1]} = '([^']+)'`).exec(s);
            if (c) out.add(c[1]!);
          }
        }
      }
    }
  };
  walk('src/server');
  return out;
}

describe('/settings – Bereiche', () => {
  it('jede Kategorie im Code hat einen Hauptbereich (keine landet ungeplant unter „Sonstiges“)', () => {
    const cats = sourceCategories();
    expect(cats.size).toBeGreaterThan(60);
    const missing = [...cats].filter((c) => areaOf(c) === OTHER_AREA);
    expect(missing).toEqual([]);
  });

  it('keine Kategorie steht in zwei Bereichen, unbekannte → Sonstiges', () => {
    const all = SETTINGS_AREAS.flatMap((a) => a.categories);
    expect(new Set(all).size).toBe(all.length);
    expect(areaOf('Gibt es nicht')).toBe(OTHER_AREA);
    expect(areaOf('Schmuggel').name).toBe('Kriminalität');
    expect(areaOf('Fraktionen').name).toBe('Fraktionen & Staat');
  });
});

describe('/settings – Gruppen', () => {
  it('Präfix ab zwei Vorkommen wird Gruppe, sonst „Allgemein“ mit voller Bezeichnung', () => {
    expect(labelPrefix('Weed: Wachstum (Stunden)')).toBe('Weed');
    expect(labelPrefix('Ohne Präfix')).toBeNull();
    expect(groupLabels(['Weed: A', 'Weed: B', 'Camper-Lager: C', 'Ohne'])).toEqual([
      { group: 'Weed', short: 'A' },
      { group: 'Weed', short: 'B' },
      { group: GENERAL_GROUP, short: 'Camper-Lager: C' },
      { group: GENERAL_GROUP, short: 'Ohne' },
    ]);
    expect(['Weed', GENERAL_GROUP, 'Camper'].sort(compareGroups)).toEqual([GENERAL_GROUP, 'Camper', 'Weed']);
  });

  it('Panel liefert Bereiche und Gruppen; Fenster nutzt sie (beide Designs)', () => {
    const panel = readFileSync('src/server/admin/settings-panel.ts', 'utf8');
    expect(panel).toContain('JSON.stringify({ areas, categories,');
    const vue = readFileSync('ui/src/components/window/SettingsPanel.vue', 'utf8');
    for (const s of ['v-for="a in areaList"', 'v-for="g in groups"', 'onlyChanged', 's.short || s.label']) expect(vue).toContain(s);
    expect(vue).not.toMatch(/v-for="[^"]*"[^>]*v-if=|v-if="[^"]*"[^>]*v-for=/);
    const alt = readFileSync('ui/src/style/theme/alt/admin-panels.css', 'utf8');
    for (const c of ['.sp-area', '.sp-chip', '.sp-group-title', '.sp-crumb']) expect(alt).toContain(`body:not(.theme-new) ${c}`);
  });
});
