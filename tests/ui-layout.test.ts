import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * UI-Layoutprüfung 15.12.2026 (Betreibermeldung: Texte ragen aus Kacheln, großes schwarzes Fenster bei den
 * Mitgliederknöpfen der Verwaltung). Statische Prüfung der Stylesheets – ersetzt keine Sichtprüfung ingame.
 * Spec: docs/specs/UI-layout-pruefung.md
 */
const style = (f: string) => readFileSync(`ui/src/style/${f}`, 'utf8');
const vue = (f: string) => readFileSync(`ui/src/components/window/laptopApps/${f}.vue`, 'utf8');
/** Rumpf der ersten Regel mit genau diesem Selektor */
const rule = (css: string, selector: string): string => {
  const i = css.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThan(-1);
  return css.slice(i, css.indexOf('}', i));
};

const APPS: [string, string][] = [
  ['lspd', 'laptop_lspd.css'],
  ['fib', 'laptop_fib.css'],
  ['army', 'laptop_army.css'],
  ['gov', 'laptop_gov.css'],
  ['lsmd', 'laptop_lsmd.css'],
  ['fs', 'laptop_fahrschule.css'],
  ['dnet', 'laptop_darknet.css'],
  ['mycompany', 'laptop_mycompany.css'],
  ['support', 'laptop_support.css'],
];

describe('Kacheln der Fraktions-Apps', () => {
  it('Übersichtskacheln, Seitenleiste und Mitgliederkacheln: Mindesthöhe statt fester Höhe, Umbruch langer Wörter', () => {
    for (const [p, f] of APPS) {
      const css = style(f);
      for (const sel of ['_comp_db_sideinfo', '_comp_db_tile', '_comp_db_tile_member']) {
        const body = rule(css, `.${p}${sel}`);
        expect(body, `${f} ${sel}`).toMatch(/\n\s*height: auto;/);
        expect(body, `${f} ${sel}`).toMatch(/min-height: \d+(\.\d+)?vh;/);
        expect(body, `${f} ${sel}`).not.toMatch(/\n\s*height: \d/);
        if (sel !== '_comp_db_sideinfo') expect(body, `${f} ${sel}`).toContain('overflow-wrap: break-word;');
      }
    }
  });

  it('Zeilen (Notrufe/Verwaltung): Textspalten dürfen schrumpfen, Knopfspalten behalten ihre Mindestbreite', () => {
    for (const [p, f] of APPS) {
      const css = style(f);
      expect(rule(css, `.${p}_emergency_sub > [class*="col-"]`), f).toMatch(/flex-shrink: 1;[\s\S]*min-width: 0;/);
      expect(css, f).toContain(`.${p}_emergency_sub > .col-auto {\n    min-width: min-content;`);
    }
  });

  it('Army-Streifendienst/DEFCON (seit STREIFENDEFCON 16.12.2026 in der Streifen-App): Knöpfe brechen um, Dialog nicht fixed', () => {
    const vue = readFileSync('ui/src/components/window/laptopApps/STREIFENAPP.vue', 'utf8');
    expect(vue).toMatch(/\.so_actions \{[^}]*flex-wrap: wrap;/);
    expect(vue).toMatch(/\.so_modal \{ position: absolute;/);
    expect(style('laptop_lspd.css')).not.toContain('.lspd_patrol_row');
  });
});

describe('Modals im Tablet', () => {
  it('Abdunklung nur über dem Bildschirm (#laptop): keine Laptop-Overlays mit position: fixed', () => {
    const overlays: [string, string][] = [
      ['lspd', 'laptop_lspd.css'],
      ['fib', 'laptop_fib.css'],
      ['army', 'laptop_army.css'],
      ['gov', 'laptop_gov.css'],
      ['dnet', 'laptop_darknet.css'],
      ['mycompany', 'laptop_mycompany.css'],
    ];
    for (const [p, f] of overlays) {
      const body = rule(style(f), `.${p}_modal_overlay`);
      expect(body, f).toContain('position: absolute;');
      expect(body, f).not.toContain('position: fixed');
    }
    for (const [p, f, box] of [['lspd', 'laptop_lspd.css', '_modal_suspend'], ['dnet', 'laptop_darknet.css', '_modal_box']]) {
      expect(rule(style(f), `.${p}${box}`), f).toMatch(/max-height: 94%;[\s\S]*overflow-y: auto;/);
    }
  });

  it('Dienstzeiten/Protokoll (StaffRecords): kein großes schwarzes Rechteck mehr, Maße in vh, Inhalt scrollt', () => {
    const src = vue('StaffRecords');
    const overlay = /\.sr_modal_overlay \{([^}]*)\}/.exec(src)?.[1] ?? '';
    expect(overlay).toContain('position: absolute;');
    expect(overlay).toContain('background: rgba(0, 0, 0, 0.12);');
    expect(overlay).not.toContain('fixed');
    const body = /\.sr_modal_body \{([^}]*)\}/.exec(src)?.[1] ?? '';
    expect(body).toContain('width: 72vh;');
    expect(body).toContain('max-height: 94%;');
    expect([...body.matchAll(/(\d+)px/g)].every((m) => Number(m[1]) <= 1)).toBe(true); // nur die 1px-Linie
    expect(src).toContain(`<div v-show="kind === 'duty'" class="sr_body_part">`);
    expect(src).toContain(`<div v-show="kind === 'log'" class="sr_body_part">`);
    expect(src).toMatch(/\.sr_body_part \{ min-height: 0; overflow-y: auto; \}/);
  });

  it('DUTYTIME/SERVICELOG: Schrift und Abstände in vh (Linien bis 3px bleiben)', () => {
    for (const f of ['DUTYTIME', 'SERVICELOG']) {
      const src = vue(f);
      const css = src.slice(src.indexOf('<style scoped>'), src.indexOf('</style>'));
      const px = [...css.matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
      expect(px.every((n) => n <= 3), f).toBe(true);
      expect(css, f).toMatch(/_content \{ max-height: 46vh;/);
    }
  });
});

describe('Handy', () => {
  it('Quiz-Knöpfe: Schrift in vh, Spielknopf mit Mindesthöhe', () => {
    const css = style('smartphone.css');
    const block = (sel: string) => css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
    expect(block('.sp_phone_header_quiz_startGame_button{')).toContain('font-size: 1.5vh;');
    expect(block('.sp_phone_header_quiz_createQuestions_button{')).toContain('font-size: 1.5vh;');
    expect(block('.sp_phone_header_quiz_games_button{')).toMatch(/height: auto;\s*min-height: 4\.8vh;/);
  });
});

describe('Special-Units-Mitgliederliste (SUFIT 16.12.2026)', () => {
  it('Spaltenbreite gemessen, keine Kürzung, leere Spalten ausgeblendet', () => {
    const vue = readFileSync('ui/src/components/window/laptopApps/SPECIAL.vue', 'utf8');
    const css = readFileSync('ui/src/style/laptop_special.css', 'utf8');
    expect(vue).toContain('ref="memberList"');
    expect(vue).toMatch(/updated: function \(\) \{\s*this\.fitMemberColumns\(\)/);
    expect(vue).toContain("list.classList.toggle('su_hide_' + col, w === 0)");
    expect(css).toContain('.special_mcol_name { flex: 0 0 var(--su-w-name, auto); }');
    expect(css).toContain('.special_mcol { overflow: visible; text-overflow: clip; }');
  });
});
