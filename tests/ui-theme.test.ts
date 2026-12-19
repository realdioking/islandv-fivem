import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Phase 4: Server-Einstellungen (Register, Prüfung, Laden/Speichern), Design Neu/Alt je Spieler mit Server-Standard
 * und der Theme-Generator (generierte Dateien aktuell, Palettenzuordnung, Einbindung in jede Komponente).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
Object.assign(globalThis as Record<string, unknown>, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerPed: (src: string) => Number(src),
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** Kleine In-Memory-Tabellen für server_setting und account_setting */
const serverSetting = new Map<string, string>();
const accountSetting = new Map<string, string>();
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `server_setting`')) return [...serverSetting].map(([key, value]) => ({ key, value })) as unknown as T[];
    if (sql.includes('FROM `account_setting`')) {
      const v = accountSetting.get(`${params[0]}|${params[1]}`);
      return (v === undefined ? [] : [{ value: v }]) as unknown as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT INTO `server_setting`')) serverSetting.set(String(params[0]), String(params[1]));
    else if (sql.startsWith('DELETE FROM `server_setting`')) serverSetting.delete(String(params[0]));
    else if (sql.startsWith('INSERT INTO `account_setting`')) accountSetting.set(`${params[0]}|${params[1]}`, String(params[2]));
    else if (sql.startsWith('DELETE FROM `account_setting`')) accountSetting.delete(`${params[0]}|${params[1]}`);
    return { affectedRows: 1, insertId: 0 };
  },
};
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

let S: typeof import('../src/server/core/server-settings');
let T: typeof import('../src/server/ui/theme');
let hooks: typeof import('../src/server/core/hooks').hooks;
let reg: typeof import('../src/server/chat/registry');
let players: typeof import('../src/server/core/player').players;

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  S = await import('../src/server/core/server-settings');
  T = await import('../src/server/ui/theme');
  hooks = (await import('../src/server/core/hooks')).hooks;
  reg = await import('../src/server/chat/registry');
  players = (await import('../src/server/core/player')).players;
  T.registerUiTheme();
  for (const src of [1, 2]) players.get(src).accountId = src * 10;
});
beforeEach(async () => {
  emitted.length = 0;
  serverSetting.clear();
  accountSetting.clear();
  S.resetSettingValues();
  T.resetThemePrefs();
});

describe('Server-Einstellungen', () => {
  const num = () => S.settingSpec('test.zahl') ?? S.defineSetting({ key: 'test.zahl', label: 'Zahl', category: 'Test', type: 'int', default: 5, min: 1, max: 10 }).spec;
  it('Standard ohne DB-Eintrag, Prüfung von Typ und Grenzen', () => {
    const spec = num();
    expect(S.currentValue('test.zahl')).toBe(5);
    expect(S.parseSetting(spec, '7')).toEqual({ value: 7 });
    expect(S.parseSetting(spec, '11')).toEqual({ error: 'Erlaubt: 1–10.' });
    expect(S.parseSetting(spec, '2.5')).toEqual({ error: 'Nur ganze Zahlen.' });
    expect(S.parseSetting(spec, 'abc')).toEqual({ error: 'Keine Zahl.' });
    expect(S.parseSetting({ key: 'a.b', label: '', category: '', type: 'bool', default: false }, 'true')).toEqual({ value: true });
  });
  it('Setzen speichert, Laden übernimmt, null setzt auf Standard zurück; ungültige DB-Werte werden ignoriert', async () => {
    num();
    expect(await S.setSetting(fakeDb, 'test.zahl', '8', 99)).toEqual({ before: 5, after: 8 });
    expect(serverSetting.get('test.zahl')).toBe('8');
    S.resetSettingValues();
    expect(S.currentValue('test.zahl')).toBe(5);
    expect(await S.loadSettings(fakeDb)).toBe(1);
    expect(S.currentValue('test.zahl')).toBe(8);
    expect(await S.setSetting(fakeDb, 'test.zahl', null, 99)).toEqual({ before: 8, after: 5 });
    expect(serverSetting.has('test.zahl')).toBe(false);
    serverSetting.set('test.zahl', '"999"');
    serverSetting.set('gibt.esnicht', '1');
    expect(await S.loadSettings(fakeDb)).toBe(0);
    expect(S.currentValue('test.zahl')).toBe(5);
    expect(await S.setSetting(fakeDb, 'test.zahl', '0', 99)).toEqual({ error: 'Erlaubt: 1–10.' });
    expect(await S.setSetting(fakeDb, 'gibt.esnicht', '1', 99)).toEqual({ error: 'Unbekannte Einstellung.' });
  });
  it('doppelte oder ungültige Schlüssel werden abgelehnt', () => {
    num();
    expect(() => S.defineSetting({ key: 'test.zahl', label: '', category: '', type: 'bool', default: false })).toThrow();
    expect(() => S.defineSetting({ key: 'ohnepunkt', label: '', category: '', type: 'bool', default: false })).toThrow();
  });
});

describe('Design Neu/Alt', () => {
  const run = (src: number, msg: string) => {
    const words = msg.split(' ');
    return reg.commandHandler(words[0]!)!({ p: players.get(src), c: undefined as never, message: msg, words, check: msg.toLowerCase().split(' ') });
  };
  it('Server-Standard ist „alt“; Spieler ohne Wahl folgen dem Standard, auch wenn er geändert wird', async () => {
    await hooks.characterLoaded.run(players.get(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['old', 'default', false]);
    emitted.length = 0;
    await S.setSetting(fakeDb, 'ui.defaultTheme', 'new', 1);
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'default', false]);
    await S.setSetting(fakeDb, 'ui.defaultTheme', null, 1);
  });
  it('/design speichert je Account (nur mit Freigabe ui.playerChoice); eigene Wahl bleibt bei geändertem Standard', async () => {
    await S.setSetting(fakeDb, 'ui.playerChoice', 'true', 1);
    await run(2, '/design neu');
    expect(accountSetting.get('20|ui.theme')).toBe('new');
    expect(to(2, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'new', true]);
    emitted.length = 0;
    await S.setSetting(fakeDb, 'ui.defaultTheme', 'old', 1);
    expect(to(2, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'new', true]);
    T.resetThemePrefs();
    expect(await T.loadPreference(20)).toBe('new');
    await run(2, '/design standard');
    expect(accountSetting.has('20|ui.theme')).toBe(false);
    expect(T.themeFor(20)).toBe('old');
  });
  it('Handy-Einstellung: nur gültige Werte', async () => {
    await S.setSetting(fakeDb, 'ui.playerChoice', 'true', 1);
    const h = handlers.get('ui_setThemePreference')![0]!;
    (globalThis as Record<string, unknown>).source = 1;
    await h('alt');
    expect(accountSetting.get('10|ui.theme')).toBe('old');
    await h('quatsch');
    expect(accountSetting.get('10|ui.theme')).toBe('old');
  });
});

describe('Design serverweit über /settings (UI-ALT 15.12.2026)', () => {
  const run = (src: number, msg: string) => {
    const words = msg.split(' ');
    return reg.commandHandler(words[0]!)!({ p: players.get(src), c: undefined as never, message: msg, words, check: msg.toLowerCase().split(' ') });
  };
  it('Standard: Spielerwahl aus, Server-Design „alt“ für alle', () => {
    expect(S.currentValue('ui.playerChoice')).toBe(false);
    expect(S.settingSpec('ui.playerChoice')!.category).toBe('Oberfläche');
    expect(T.themeFor(10)).toBe('old');
  });
  it('gespeicherte Spielerwahl bleibt in der DB, wird aber vom Server-Design überstimmt', async () => {
    accountSetting.set('10|ui.theme', 'new');
    await hooks.characterLoaded.run(players.get(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(T.storedPreferenceOf(10)).toBe('new');
    expect(T.preferenceOf(10)).toBe('default');
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['old', 'default', false]);
    expect(accountSetting.get('10|ui.theme')).toBe('new');
  });
  it('Umstellen in /settings schaltet alle verbundenen Clients sofort um – auch mit abweichender Spielerwahl', async () => {
    accountSetting.set('10|ui.theme', 'old');
    await T.loadPreference(10);
    emitted.length = 0;
    await S.setSetting(fakeDb, 'ui.defaultTheme', 'new', 1);
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'default', false]);
    expect(to(2, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'default', false]);
    // Freigabe an → gespeicherte Wahl gilt sofort wieder
    await S.setSetting(fakeDb, 'ui.playerChoice', 'true', 1);
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['old', 'old', true]);
    expect(to(2, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['new', 'default', true]);
  });
  it('ohne Freigabe: Handy-Event und /design schreiben nichts', async () => {
    const h = handlers.get('ui_setThemePreference')![0]!;
    (globalThis as Record<string, unknown>).source = 1;
    await h('neu');
    expect(accountSetting.has('10|ui.theme')).toBe(false);
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['old', 'default', false]);
    await run(2, '/design neu');
    expect(accountSetting.has('20|ui.theme')).toBe(false);
    expect(T.themeFor(20)).toBe('old');
  });
});

describe('UIAREA 16.12.2026: Design je Bereich (Smartphone, Tablet, Funkgerät, HUD)', () => {
  const areas = (src: number) => to(src, 'ui_setTheme').at(-1)!.args[3];
  const ui = (p: string) => readFileSync(new URL('../ui/src/' + p, import.meta.url), 'utf8');
  it('vier Einstellungen in „Oberfläche“, Standard „Wie Gesamtdesign“', () => {
    for (const a of ['phone', 'tablet', 'radio', 'hud', 'notify', 'announce', 'items']) {
      const spec = S.settingSpec(`ui.theme.${a}`)!;
      expect(spec.category).toBe('Oberfläche');
      expect(spec.default).toBe('default');
      expect(S.currentValue(`ui.theme.${a}`)).toBe('default');
    }
    expect(S.settingSpec('ui.theme.radio')!.label).toBe('Oberfläche: Design Funkgerät');
    // UIAREA2: Benachrichtigungen und Ankündigungen
    expect(S.settingSpec('ui.theme.notify')!.label).toBe('Oberfläche: Design Benachrichtigungen');
    expect(S.settingSpec('ui.theme.announce')!.label).toBe('Oberfläche: Design Ankündigungen');
  });
  it('„Wie Gesamtdesign“ folgt dem wirksamen Design; Alt/Neu je Bereich gilt fest und wird sofort an alle gesendet', async () => {
    await S.setSetting(fakeDb, 'ui.playerChoice', null, 1);
    await S.setSetting(fakeDb, 'ui.defaultTheme', 'old', 1);
    expect(areas(1)).toEqual({ phone: 'old', tablet: 'old', radio: 'old', hud: 'old', notify: 'old', announce: 'old', items: 'old' });
    emitted.length = 0;
    await S.setSetting(fakeDb, 'ui.theme.phone', 'new', 1);
    expect(to(1, 'ui_setTheme').at(-1)!.args.slice(0, 3)).toEqual(['old', 'default', false]);
    expect(areas(1)).toEqual({ phone: 'new', tablet: 'old', radio: 'old', hud: 'old', notify: 'old', announce: 'old', items: 'old' });
    expect(areas(2)).toEqual({ phone: 'new', tablet: 'old', radio: 'old', hud: 'old', notify: 'old', announce: 'old', items: 'old' });
    await S.setSetting(fakeDb, 'ui.defaultTheme', 'new', 1);
    await S.setSetting(fakeDb, 'ui.theme.hud', 'old', 1);
    expect(areas(1)).toEqual({ phone: 'new', tablet: 'new', radio: 'new', hud: 'old', notify: 'new', announce: 'new', items: 'new' });
    // Spielerwahl (mit Freigabe) gilt für „Wie Gesamtdesign“, nicht für fest eingestellte Bereiche
    await S.setSetting(fakeDb, 'ui.playerChoice', 'true', 1);
    accountSetting.set('10|ui.theme', 'old');
    await T.loadPreference(10);
    expect(T.areaThemesFor(10)).toEqual({ phone: 'new', tablet: 'old', radio: 'old', hud: 'old', notify: 'old', announce: 'old', items: 'old' });
    expect(await S.setSetting(fakeDb, 'ui.theme.tablet', 'bunt', 1)).toHaveProperty('error');
    expect(S.currentValue('ui.theme.tablet')).toBe('default');
    for (const k of ['ui.theme.phone', 'ui.theme.hud', 'ui.defaultTheme', 'ui.playerChoice']) await S.setSetting(fakeDb, k, null, 1);
    accountSetting.delete('10|ui.theme');
    await T.loadPreference(10);
  });
  it('UI: main.js setzt theme-new-<bereich>, Bereichs-Komponenten und -Styles hängen nur an ihrer Klasse', async () => {
    const main = ui('main.js');
    expect(main).toContain("document.body.classList.toggle('theme-new-' + a, v === 'new')");
    expect(main).toContain("import { THEME_AREAS } from './theme-areas.mjs'");
    const { areaOfComponent } = await import('../ui/src/theme-areas.mjs');
    expect(areaOfComponent('window/smartphoneApps/contact.vue')).toBe('phone');
    expect(areaOfComponent('window/laptopApps/AKTE.vue')).toBe('tablet');
    expect(areaOfComponent('window/Funk.vue')).toBe('radio');
    expect(areaOfComponent('hud/Stats.vue')).toBe('hud');
    expect(areaOfComponent('hud/Notification.vue')).toBe('notify');
    expect(areaOfComponent('hud/Announce.vue')).toBe('announce');
    expect(areaOfComponent('window/Inventory.vue')).toBeNull();
    const { readdirSync, statSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const base = new URL('../ui/src/components/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    let checked = 0;
    for (const f of walk(base).filter((p) => p.endsWith('.vue'))) {
      const rel = relative(base, f).replace(/\\/g, '/');
      const area = areaOfComponent(rel);
      if (!area) continue;
      const src = readFileSync(f, 'utf8');
      expect(src, rel).not.toMatch(/\.theme-new(?![-\w])/);
      expect(src, rel).not.toContain('$theme.current');
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
    const { styleAreas } = await import('../scripts/gen-ui-theme.mjs');
    const sa = styleAreas();
    expect(sa.get('smartphone.css')).toBe('phone');
    expect(sa.get('radio.css')).toBe('radio');
    expect(sa.get('laptop_akte.css')).toBe('tablet');
    expect(sa.get('notification.css')).toBe('notify');
    expect(sa.get('theme/windows/announce.css')).toBe('announce');
    expect(sa.get('inventory.css')).toBeNull();
    for (const [rel, area] of sa) {
      if (!area || rel.startsWith('theme/gen/')) continue;
      let css = '';
      try { css = ui('style/' + rel); } catch { continue; }
      expect(css, rel).not.toMatch(/\.theme-new(?![-\w])/);
    }
    expect(ui('style/theme/gen/smartphone.css')).toContain('body.theme-new-phone ');
    expect(ui('style/theme/gen/smartphone.css')).not.toMatch(/body\.theme-new /);
    expect(ui('components/window/Window.vue')).toContain('document.body.classList.contains("theme-new-" + slide.dataset.slide)');
    // Grundlagen: Bereiche ausgenommen, eigene Regeln je Bereich (Spezifität wie zuvor über :where)
    const base2 = ui('style/theme/base.css');
    expect(base2).toContain("body.theme-new select:where(:not(.sp_pos *, .lap_pos *, .radio_pos *))");
    expect(base2).toContain('body.theme-new-phone :where(.sp_pos) select');
  });
  it('Client reicht die Bereiche an die UI weiter', () => {
    const nui = readFileSync(new URL('../src/client/core/nui.ts', import.meta.url), 'utf8');
    expect(nui).toContain("callComponent('uiTheme', 'set', [String(theme), String(preference), choice === true, areas && typeof areas === 'object' ? areas : {}], true)");
  });
});

describe('Theme-Generator', () => {
  it('Palettenfarben werden ersetzt, Transparenz bleibt, fremde Farben bleiben', async () => {
    const { mapValue } = await import('../scripts/gen-ui-theme.mjs');
    expect(mapValue('#4f6c82')).toBe('rgb(var(--iv-accent-rgb))');
    expect(mapValue('1px solid rgba(175, 194, 208, 0.2)')).toBe('1px solid rgba(var(--iv-text-rgb), 0.2)');
    expect(mapValue('#123456')).toBeNull();
  });
  it('Farbflächen werden getönt: Grün auf Grün, Knöpfe, Zustände, Akzent-Menüeinträge (Durchsicht 12.12.2026)', async () => {
    const { themeFor } = await import('../scripts/gen-ui-theme.mjs');
    const css = themeFor(`
      .x_btn_yes { background: rgba(79, 130, 111, 0.7); color: rgba(140, 197, 176, 0.7); border-radius: 0.3vh; }
      .x_btn_yes:hover { background: rgba(79, 130, 111, 0.8); }
      .selected { background: rgba(79, 130, 111, 0.7); color: rgba(140, 197, 176, 1); }
      .selected:hover { background: rgba(79, 130, 111, 0.8); }
      .menu_item { background-color: #5a7e9a; }
      .win_top { background: #4f6c82; color: #afc2d0; }
      .bar { background: #4f6c82; }`).join('\n');
    const block = (sel: string) => css.split('}').find((b) => b.trim().startsWith('body.theme-new ' + sel + ' {')) ?? '';
    for (const sel of ['.x_btn_yes', '.selected']) {
      expect(block(sel)).toContain('background: rgba(var(--iv-success-rgb), 0.18)');
      expect(block(sel)).toContain('color: var(--iv-success-light)');
    }
    expect(block('.x_btn_yes')).toContain('border-radius: 0.72vh');
    expect(block('.x_btn_yes:hover')).toContain('rgba(var(--iv-success-rgb), 0.3)');
    expect(block('.selected:hover')).toContain('rgba(var(--iv-success-rgb), 0.3)');
    expect(block('.menu_item')).toContain('rgba(var(--iv-accent-rgb), 0.16)');
    // Kopfzeile behält ihre Rahmen-Rolle, sonstige Flächen werden nur umgefärbt
    expect(block('.win_top')).toContain('border-bottom: 0.25vh solid rgb(var(--iv-accent-rgb))');
    expect(block('.bar')).not.toContain('0.16');
  });
  it('generierte Dateien und Einbindungen sind aktuell (sonst: node scripts/gen-ui-theme.mjs)', async () => {
    const { generate } = await import('../scripts/gen-ui-theme.mjs');
    const { files, components } = generate();
    expect([...components.keys()]).toEqual([]);
    for (const [path, css] of files) expect(readFileSync(path, 'utf8'), path).toBe(css);
    expect(files.size).toBeGreaterThan(60);
  });
});

describe('Einstellungs-Panel', () => {
  let P: typeof import('../src/server/admin/settings-panel');
  let rights: typeof import('../src/server/core/rights');
  let perm: typeof import('../src/server/core/permissions');
  beforeAll(async () => {
    // Systeme mit ingame änderbaren Zeiten laden (melden ihre Einstellungen an)
    await import('../src/server/death/index');
    await import('../src/server/economy/payday');
    await import('../src/server/economy/shoprob');
    await import('../src/server/fraction/gangwar');
    await import('../src/server/fraction/laboratory');
    await import('../src/server/fraction/weed');
    P = await import('../src/server/admin/settings-panel');
    rights = await import('../src/server/core/rights');
    perm = await import('../src/server/core/permissions');
    P.registerSettingsPanel();
  });
  const fire = async (name: string, src: number, ...args: unknown[]) => {
    (globalThis as Record<string, unknown>).source = src;
    for (const h of handlers.get(name) ?? []) await h(...args);
  };
  it('Zeiten melden sich mit dem bisherigen Wert als Standard an (Einheit Minuten/Stunden)', async () => {
    const t = await import('../src/server/core/tuning');
    t.setQuickTest(false);
    expect(S.currentValue('payday.interval')).toBe(60);
    expect(S.currentValue('death.injuredTime')).toBe(6);
    expect(S.currentValue('death.totalTime')).toBe(16);
    expect(S.currentValue('shoprob.lockTime')).toBe(120);
    expect(S.currentValue('shoprob.globalGap')).toBe(20); // 12.12.2026 OPEN-D6: ersetzt shoprob.cooldownStart
    expect(S.currentValue('gangwar.cooldown')).toBe(180);
    expect(S.currentValue('laboratory.breakTime')).toBe(10);
    expect(S.currentValue('laboratory.protection')).toBe(24);
    expect(S.currentValue('weed.growTime')).toBe(8);
    const payday = await import('../src/server/economy/payday');
    const gangwar = await import('../src/server/fraction/gangwar');
    expect(payday.PAYDAY_SECONDS()).toBe(3600);
    expect(gangwar.COOLDOWN_MS()).toBe(180 * 60_000);
    // ohne Neustart: sofort wirksam
    await S.setSetting(fakeDb, 'gangwar.cooldown', '90', 1);
    expect(gangwar.COOLDOWN_MS()).toBe(90 * 60_000);
    t.setQuickTest(null);
  });
  it('nur mit Recht; Änderung geprüft, gespeichert, Panel aktualisiert', async () => {
    const p = players.get(1);
    perm.setAdminLevel(p, 0);
    await reg.commandHandler('/settings')!({ p, c: undefined as never, message: '/settings', words: ['/settings'], check: ['/settings'] });
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(await P.changeSetting(p, 'payday.interval', '30')).toBe('Dazu fehlt dir das Recht.');
    const R = rights.rightDef('einstellungen.settings')!;
    expect(R.minRank).toBe(8);
    perm.setAdminLevel(p, 8);
    await reg.commandHandler('/settings')!({ p, c: undefined as never, message: '/settings', words: ['/settings'], check: ['/settings'] });
    const shown = to(1, 'window_show').at(-1)!;
    expect(shown.args[0]).toBe('SettingsPanel');
    const data = JSON.parse(String(shown.args[1])) as { categories: { name: string; settings: { key: string }[] }[] };
    expect(data.categories.map((c) => c.name)).toEqual(expect.arrayContaining(['Oberfläche', 'Wirtschaft', 'Tod', 'Fraktionen', 'Kriminalität']));
    await fire('settings_set', 1, 'payday.interval', '999');
    expect(serverSetting.has('payday.interval')).toBe(false);
    await fire('settings_set', 1, 'payday.interval', '45');
    expect(serverSetting.get('payday.interval')).toBe('45');
    expect(to(1, 'settings_setData')).not.toHaveLength(0);
    await fire('settings_reset', 1, 'payday.interval');
    expect(serverSetting.has('payday.interval')).toBe(false);
  });
});

describe('Design „Alt“ für Fenster ohne Bestandsvorbild (UI-ALT 15.12.2026)', () => {
  const ui = (p: string) => readFileSync(new URL('../ui/src/' + p, import.meta.url), 'utf8');
  const ALT: Record<string, string> = {
    'components/window/SettingsPanel.vue': 'admin-panels.css',
    'components/window/RightsPanel.vue': 'admin-panels.css',
    'components/window/BalancePanel.vue': 'admin-panels.css',
    'components/window/TestChecklist.vue': 'testchecklist.css',
    'components/hud/PhoneIsland.vue': 'phone-island.css',
    'components/hud/RaceHud.vue': 'racehud.css',
    'components/window/smartphoneApps/groups.vue': 'groups.css',
  };
  it('jede betroffene Komponente bindet ihr Alt-Stylesheet scoped ein', () => {
    for (const [file, css] of Object.entries(ALT)) expect(ui(file), file).toMatch(new RegExp(`<style scoped src="[./]+style/theme/alt/${css.replace('.', '\\.')}"></style>`));
  });
  it('Alt-Stylesheets greifen nur ohne theme-new (Neu bleibt unverändert)', async () => {
    const { createRequire } = await import('node:module');
    const postcss = createRequire(new URL('../ui/package.json', import.meta.url))('postcss') as typeof import('postcss');
    for (const css of new Set(Object.values(ALT))) {
      const root = postcss.parse(ui('style/theme/alt/' + css));
      let rules = 0;
      root.walkRules((r) => {
        rules++;
        // UIAREA: Alt-Stylesheets der Bereiche (Handy) hängen an der Bereichsklasse
        for (const sel of r.selectors) expect(sel.trim(), css).toMatch(/^body:not\(\.theme-new(-phone|-tablet|-radio|-hud)?\) /);
      });
      expect(rules, css).toBeGreaterThan(0);
    }
  });
  it('Design-Wahl im Handy nur sichtbar, wenn /settings sie erlaubt; UI übernimmt die Freigabe', () => {
    expect(ui('components/window/smartphoneApps/settings.vue')).toMatch(/<div v-if="\$theme\.choice" class="[^"]*">\s*<div[^>]*>Design der Oberfläche/);
    expect(ui('main.js')).toMatch(/theme\.choice = choice === true/);
  });
});
