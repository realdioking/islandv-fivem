import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Character } from '../src/server/character/character';
import type { IvPlayer } from '../src/server/core/player';

/**
 * CMDS (14.12.2026) – /befehle und die gemeinsame Zugangsprüfung des Befehlsregisters.
 * Registriert alle Server-Systeme wie tests/server-registration.test.ts (gestubbte Natives, ohne Datenbank) und prüft
 * dann ALLE registrierten Befehle: Beschreibung vorhanden, Rechte-Schlüssel existieren, Rechteprüfungen im Handler sind
 * deklariert; dazu Sichtbarkeit je Rang/Rolle/Fraktion, Seiten/Filter und die Sperre vor der Ausführung.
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
let testServer = false;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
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

type Registry = typeof import('../src/server/chat/registry');
type Help = typeof import('../src/server/chat/command-help');
type Rights = typeof import('../src/server/core/rights');
let R: Registry;
let H: Help;
let RT: Rights;
let S: typeof import('../src/server/core/server-settings');
let handleChat: typeof import('../src/server/chat/chat').handleChat;

beforeAll(async () => {
  vi.useFakeTimers();
  const main = await import('../src/server/main');
  main.registerSystems();
  R = await import('../src/server/chat/registry');
  H = await import('../src/server/chat/command-help');
  RT = await import('../src/server/core/rights');
  S = await import('../src/server/core/server-settings');
  handleChat = (await import('../src/server/chat/chat')).handleChat;
  vi.useRealTimers();
});
afterEach(() => {
  testServer = false;
  RT.resetRights();
  S.resetSettingValues();
});
const fakeDb = { execute: async () => ({}), query: async () => [] } as never;

const notes: { header: string; text: string }[] = [];
/** CMDSUI: Fensterdaten (befehle_open) */
const opened: string[] = [];
let nextId = 1;
function player(level = 0, roles: string[] = []): IvPlayer {
  const data = new Map<string, unknown>([['adminlevel', level], ['roles', roles]]);
  return {
    id: nextId++,
    accountId: nextId,
    data,
    triggerEvent: (name: string, json: string) => {
      if (name === 'notification_send') notes.push(JSON.parse(json) as { header: string; text: string });
      if (name === 'befehle_open') opened.push(json);
    },
  } as unknown as IvPlayer;
}
function char(p: IvPlayer, extra: Partial<Character> = {}): Character {
  return { player: p, fractionId: 0, fracRank: 0, inPrison: false, inPaintball: false, supportChat: false, aduty: false, suspend: null, ...extra } as unknown as Character;
}
const names = (p: IvPlayer, c: Character) => new Set(H.helpEntries(p, c).map((e) => e.name));
const usages = (p: IvPlayer, c: Character) => H.helpEntries(p, c).map((e) => e.usage);

/* ---------- Vollständigkeit über alle registrierten Befehle ---------- */

function sources(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith('.ts')) out.push(readFileSync(p, 'utf8'));
  }
  return out;
}
/** Handlertext je Befehlsname (bis zum nächsten command( bzw. 40 Zeilen) */
function handlerTexts(): Map<string, string> {
  const map = new Map<string, string>();
  for (const src of sources('src/server')) {
    const lines = src.split('\n');
    lines.forEach((line, i) => {
      const m = line.match(/command\('(\/[a-zA-Z0-9_]+)'/);
      if (!m) return;
      const body: string[] = [line];
      for (let j = i + 1; j < Math.min(lines.length, i + 40) && !/^\s*command\(/.test(lines[j]!); j++) body.push(lines[j]!);
      map.set(m[1]!, (map.get(m[1]!) ?? '') + body.join('\n'));
    });
  }
  return map;
}
/** Direkte Rechte-/Fraktions-/Testserver-Prüfungen und Helfer, die selbst prüfen */
const CHECK = /\bcan\(|adminLevel\(|isOwner\(|fracRank|fractionId|testServer|allowedTypes|toggleAduty|setDuty|clothCommand|boomboxSenderCommand|toggleLeitstelle|findHint|openVehicleWithWarrant|collectProtection|inPrison|inPaintball/;

/** Befehle, die jeder Spieler sieht (bewusst frei; Bedingungen prüft der Handler am Ort/Zustand) */
const FREE = [
  '/befehle', '/changepw', '/design', '/dropmoney', '/erfolge', '/eventjoin', '/eventleave', '/eventtop', '/firmenverleih', '/gebiete',
  '/kalender', '/kaution', '/kredit', '/lotto', '/mute', '/note', '/ooc', '/redeem', '/refreshped', '/rennen', '/rob', '/saison', '/scheidung', '/schmuggel',
  '/support', '/taxameter', '/ticket', '/turnier', '/tutorial', '/waschen', '/wettbewerb',
  '/besichtigen', // HOME2 14.12.2026: Hausbesichtigung (Ort/Haus prüft housing/house-viewing.ts)
  '/ziele', '/gemeinschaftsziel', // GOALS 14.12.2026: Stand für alle, Team-Varianten mit Recht ziele.community
  '/tausch', // ECO2 14.12.2026: sicherer Tausch (Nähe/Zustand prüft economy/trade.ts)
  '/umkleide', // HOME2 14.12.2026: Ort/Berechtigung prüft der Handler (housing/houses.ts openHouseWardrobe)
];
/** Geprüfte Treffer der Suchmuster, die KEINE Zugangsprüfung sind (mit Grund) */
const REVIEWED_NO_ACCESS_CHECK: Record<string, string> = {
  '/note': 'fracRank/fractionId betreffen das Fahrzeug (Fraktionsfahrzeug ab Rang 10), nicht den Befehl',
  '/support': 'testServer steuert nur den Discord-Webhook',
};

describe('CMDS – Befehlsregister vollständig beschrieben', () => {
  it('jeder registrierte Befehl hat eine Beschreibung, jedes genannte Recht existiert', () => {
    const all = R.registeredCommands();
    expect(all.length).toBeGreaterThan(190);
    expect(all.filter((n) => !R.commandMeta(n))).toEqual([]);
    const badRights: string[] = [];
    for (const n of all) {
      const m = R.commandMeta(n)!;
      const keys = [m.right, ...(m.variants ?? []).map((v) => v.right)].flatMap((r) => (r === undefined ? [] : typeof r === 'string' ? [r] : [...r]));
      for (const k of keys) if (!RT.rightDef(k)) badRights.push(`${n}: ${k}`);
      expect(m.usage ?? n, n).toMatch(new RegExp(`^${n.replace('/', '\\/')}\\b`));
    }
    expect(badRights).toEqual([]);
  });

  it('jeder Befehl mit Rechteprüfung im Handler hat eine deklarative Bedingung; freie Befehle sind genau die erwarteten', () => {
    const texts = handlerTexts();
    const declared = (n: string) => {
      const m = R.commandMeta(n)!;
      return m.right !== undefined || m.allow !== undefined || m.testServerOnly === true || m.hidden === true;
    };
    const missing: string[] = [];
    const free: string[] = [];
    for (const n of R.registeredCommands()) {
      const m = R.commandMeta(n)!;
      if (declared(n)) continue;
      // Spielerbefehle, deren Rechteprüfung nur Unterbefehle betrifft, nennen diese als Varianten mit Recht
      const variantsDeclared = (m.variants ?? []).every((v) => v.right !== undefined || v.allow !== undefined) && (m.variants ?? []).length > 0;
      const text = texts.get(n) ?? '';
      if (CHECK.test(text) && !variantsDeclared && !(n in REVIEWED_NO_ACCESS_CHECK)) missing.push(n);
      free.push(n);
    }
    console.log(`Frei sichtbare Befehle (${free.length}): ${free.join(' ')}`);
    expect(missing).toEqual([]);
    expect(free.sort()).toEqual(FREE.filter((n) => !declared(n)).sort());
  });

  it('versteckte Befehle erscheinen nie, sind aber ausführbar', () => {
    const p = player(8);
    expect(names(p, char(p)).has('/att')).toBe(false);
    expect(R.canUse(p, char(p), '/att')).toBe(true);
  });
});

/* ---------- Sichtbarkeit je Rang, Rolle, Fraktion ---------- */

describe('CMDS – /befehle zeigt nur erlaubte Befehle', () => {
  it('Normalspieler: keine Team-, Event-Leitungs-, Fraktions- oder Testserverbefehle', () => {
    const p = player(0);
    const c = char(p);
    const entries = H.helpEntries(p, c);
    expect(entries.filter((e) => e.group === 'Team' || e.group === 'Testserver' || e.group === 'Fraktion')).toEqual([]);
    const n = names(p, c);
    for (const x of ['/befehle', '/support', '/ooc', '/eventjoin', '/kalender']) expect(n.has(x), x).toBe(true);
    for (const x of ['/heal', '/kick', '/aduty', '/t', '/ev', '/strecke', '/gwd', '/defcon', '/jailtime', '/quitarena', '/rechte', '/nuke']) expect(n.has(x), x).toBe(false);
    expect(usages(p, c).includes('/kalender löschen <ID>')).toBe(false);
    expect(usages(p, c).some((u) => u.startsWith('/turnier start'))).toBe(false);
  });

  it('Adminrang 1 sieht Rang-1-Befehle, aber keine Rang-2/3-Befehle', () => {
    const p = player(2); // ADMINLEITER: niedrigster Rang (Einreisebeamter) – Level 1 ist kein Adminrang mehr
    const n = names(p, char(p));
    for (const x of ['/aduty', '/t', '/togglechat', '/goto', '/gethere', '/back', '/aveh', '/hypotheken', '/gotohouse']) expect(n.has(x), x).toBe(true);
    for (const x of ['/kick', '/w', '/veh', '/heal', '/ban', '/a', '/ev']) expect(n.has(x), x).toBe(false);
    const team = H.helpEntries(p, char(p)).filter((e) => e.group === 'Team');
    expect(new Set(team.map((e) => e.section))).toEqual(new Set(['Team · alle Teamränge']));
  });

  it('Adminrang 3 sieht Rang-1- und Rang-3-Befehle gruppiert nach Rang, nicht Rang 4', () => {
    const p = player(3);
    const n = names(p, char(p));
    for (const x of ['/t', '/kick', '/w', '/veh', '/acinfo', '/warn']) expect(n.has(x), x).toBe(true);
    for (const x of ['/ban', '/heal', '/tban']) expect(n.has(x), x).toBe(false);
    const sections = [...new Set(H.helpEntries(p, char(p)).filter((e) => e.group === 'Team').map((e) => e.section))];
    expect(sections).toEqual(['Team · alle Teamränge', 'Team · ab Stufe 2 (Supporter)']);
  });

  it('Mindestrang im Rechte-Panel wirkt sofort (Rang 1 bekommt /kick)', async () => {
    await RT.loadRankRights({ query: async () => [{ right_key: 'moderation.kick', min_rank: 1 }] } as never); // RIGHTS 14.12.2026: Mindestrang statt Häkchen
    const p = player(2);
    expect(names(p, char(p)).has('/kick')).toBe(true);
    // Gruppe richtet sich nach dem niedrigsten Rang mit dem Recht
    expect(H.helpEntries(p, char(p)).find((e) => e.name === '/kick')!.section).toBe('Team · alle Teamränge');
  });

  it('Rang 8 sieht alle nicht versteckten Befehle außer exakten Rang-7-Befehlen und Testserver', () => {
    const p = player(8);
    const n = names(p, char(p));
    for (const x of ['/rechte', '/settings', '/acset', '/kick', '/ev', '/strecke']) expect(n.has(x), x).toBe(true);
    for (const x of ['/nuke', '/showmsg', '/refreshveh', '/mod', '/island', '/buildlist']) expect(n.has(x), x).toBe(false);
    testServer = true;
    const t = names(p, char(p));
    for (const x of ['/mod', '/island', '/buildlist', '/checkliste', '/setanim']) expect(t.has(x), x).toBe(true);
    expect(t.has('/getteam')).toBe(false); // exakt Rang 7
    const p7 = player(7);
    const n7 = names(p7, char(p7));
    for (const x of ['/nuke', '/showmsg', '/getteam']) expect(n7.has(x), x).toBe(true);
  });

  it('Zusatzrolle Eventverwaltung ohne Adminrang: Event-Befehle und Unterbefehle, keine Teambefehle', () => {
    const p = player(0, ['eventver']);
    const c = char(p);
    const n = names(p, c);
    for (const x of ['/ev', '/event', '/strecke']) expect(n.has(x), x).toBe(true);
    for (const x of ['/kick', '/aduty', '/heal']) expect(n.has(x), x).toBe(false);
    expect(usages(p, c).includes('/kalender löschen <ID>')).toBe(true);
    expect(usages(p, c).some((u) => u.startsWith('/turnier start'))).toBe(true);
  });

  it('Fraktionsbefehle je nach Fraktion und Rang', () => {
    const p = player(0);
    const army9 = names(p, char(p, { fractionId: 7, fracRank: 9 }));
    const army10 = names(p, char(p, { fractionId: 7, fracRank: 10 }));
    const army11 = names(p, char(p, { fractionId: 7, fracRank: 11 }));
    expect(army9.has('/gwd')).toBe(false);
    expect(army9.has('/dienstnummer')).toBe(true);
    expect(army9.has('/leitstelle')).toBe(true);
    expect(army10.has('/gwd')).toBe(true);
    expect(army10.has('/defcon')).toBe(true); // seit 14.12.2026 ab Rang 10 (defcon.laptopMinRank)
    expect(army11.has('/defcon')).toBe(true);
    expect(names(p, char(p, { fractionId: 7, fracRank: 12 })).has('/chief')).toBe(true);
    expect(names(p, char(p, { fractionId: 1, fracRank: 12 })).has('/chief')).toBe(false); // SAMD hat keinen Chief
    const gang = names(p, char(p, { fractionId: 15, fracRank: 1 }));
    expect(gang.has('/schutzgeld')).toBe(true);
    expect(gang.has('/leitstelle')).toBe(false);
    expect(gang.has('/tuerlog')).toBe(false);
    expect(names(p, char(p, { fractionId: 15, fracRank: 10 })).has('/tuerlog')).toBe(true); // Leitung
    expect(names(p, char(p, { fractionId: 2, fracRank: 1 })).has('/beschluss')).toBe(true);
    expect(names(p, char(p, { fractionId: 3, fracRank: 1 })).has('/findhint')).toBe(true);
    expect(names(p, char(p, { inPrison: true })).has('/jailtime')).toBe(true);
  });
});

/* ---------- Seiten und Filter ---------- */

describe('CMDS – Seiten und Suchwort', () => {
  const entries = Array.from({ length: 11 }, (_, i) => ({
    name: `/b${i}`,
    group: 'Allgemein' as const,
    section: i < 6 ? 'Allgemein' : 'Team · alle Teamränge',
    order: i < 6 ? 0 : 401,
    usage: `/b${i}`,
    desc: i === 3 ? 'Spieler heilen' : `Beschreibung ${i}`,
  }));
  it('teilt in Seiten und fasst je Überschrift zusammen', () => {
    const p1 = H.helpPage(entries, '', 1, 8);
    expect(p1).toMatchObject({ page: 1, pages: 2, total: 11 });
    expect(p1.sections.map((s) => [s.title, s.lines.length])).toEqual([
      ['Allgemein', 6],
      ['Team · alle Teamränge', 2],
    ]);
    expect(H.helpPage(entries, '', 2, 8).sections[0]!.lines).toHaveLength(3);
    expect(H.helpPage(entries, '', 99, 8).page).toBe(2); // über das Ende → letzte Seite
    expect(H.helpPage(entries, '', 0, 8).page).toBe(1);
  });
  it('filtert nach Name, Beschreibung und Gruppe', () => {
    expect(H.helpPage(entries, 'heilen', 1, 8).sections).toEqual([{ title: 'Allgemein', lines: ['/b3 – Spieler heilen'] }]);
    expect(H.helpPage(entries, 'TEAM', 1, 8).total).toBe(5);
    expect(H.helpPage(entries, 'gibtsnicht', 1, 8).total).toBe(0);
  });
  it('liest Suchwort und Seite aus den Wörtern', () => {
    expect(H.parseHelpArgs(['/befehle'])).toEqual({ query: '', page: 1 });
    expect(H.parseHelpArgs(['/befehle', '2'])).toEqual({ query: '', page: 2 });
    expect(H.parseHelpArgs(['/befehle', 'fahrzeug'])).toEqual({ query: 'fahrzeug', page: 1 });
    expect(H.parseHelpArgs(['/befehle', 'fahrzeug', '3'])).toEqual({ query: 'fahrzeug', page: 3 });
    expect(H.parseHelpArgs(['/befehle', '', 'x'.repeat(80)]).query).toHaveLength(40);
  });
});

/* ---------- Ausführung über den Chat ---------- */

describe('CMDS – Sperre vor der Ausführung und /befehle im Chat', () => {
  it('Normalspieler: Adminbefehl läuft nicht; bisherige Ablehnungsmeldung bleibt, stille Befehle bleiben still', async () => {
    notes.length = 0;
    const p = player(0);
    await handleChat({ p, c: char(p), message: '/heal Max Muster' });
    expect(notes).toEqual([]); // kein „Verwendung“-Hinweis mehr an Nicht-Admins
    await handleChat({ p, c: char(p), message: '/giveitem Max Muster 1 1' });
    expect(notes.at(-1)).toMatchObject({ header: 'Fehler', text: 'Deine Rechte reichen hierfür nicht aus.' });
    await handleChat({ p, c: char(p, { fractionId: 2, fracRank: 5 }), message: '/defcon 3' });
    expect(notes.at(-1)).toMatchObject({ header: 'DEFCON', text: 'Du hast keine Berechtigung, die DEFCON-Stufe zu ändern.' });
  });

  it('Rückfall-Modus „chat“: /befehle zeigt Seiten als Benachrichtigungen; Suchwort ohne Treffer meldet das', async () => {
    await S.setSetting(fakeDb, 'befehle.mode', 'chat', 1);
    notes.length = 0;
    opened.length = 0;
    const p = player(0);
    await handleChat({ p, c: char(p), message: '/befehle' });
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0]!.header).toMatch(/^Befehle 1\/\d+ · Allgemein$/);
    expect(notes.at(-1)!.text).toMatch(/Weiter: \/befehle 2$/);
    expect(notes.map((n) => n.text).join(' ')).not.toMatch(/\/heal|\/kick|\/aduty/);
    notes.length = 0;
    await handleChat({ p, c: char(p), message: '/befehle kick' });
    expect(notes).toEqual([expect.objectContaining({ text: 'Kein Befehl passt zu „kick“. Ohne Suchwort: /befehle' })]);
    notes.length = 0;
    const admin = player(3);
    await handleChat({ p: admin, c: char(admin), message: '/befehle kick' });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.header).toBe('Befehle „kick“ 1/1 · Team · ab Stufe 2 (Supporter)');
    expect(notes[0]!.text).toBe('/kick <Vorname Nachname|Accountname> <Grund> – Spieler kicken');
    expect(opened).toEqual([]);
  });
});

/* ---------- CMDSUI: Fenster statt Benachrichtigungen ---------- */

type Payload = import('../src/shared/command-help').CommandHelpPayload;
const flat = (d: Payload) => d.sections.flatMap((s) => s.entries.map((e) => ({ ...e, group: s.group, title: s.title })));

describe('CMDSUI – /befehle öffnet das Fenster mit der erlaubten Liste', () => {
  it('Standard „fenster“: ein befehle_open, keine Benachrichtigungen; nur erlaubte Befehle', async () => {
    notes.length = 0;
    opened.length = 0;
    const p = player(0);
    await handleChat({ p, c: char(p), message: '/befehle' });
    expect(notes).toEqual([]);
    expect(opened).toHaveLength(1);
    const d = JSON.parse(opened[0]!) as Payload;
    expect(d.filter).toBe('');
    expect(d.truncated).toBe(false);
    const all = flat(d);
    expect(d.total).toBe(all.length);
    expect(all.length).toBe(H.helpEntries(p, char(p)).length);
    const text = all.map((e) => e.u).join(' ');
    expect(text.includes('/befehle')).toBe(true); // toContain scheitert hier am gestubbten globalThis (Node)
    expect(text).not.toMatch(/\/heal|\/kick|\/aduty|\/att\b/);
    expect(d.sections.map((s) => s.group).includes('Team')).toBe(false);
  });

  it('Gruppen in fester Reihenfolge, Team nach Rang unterteilt, Dienst-Hinweise gesetzt', async () => {
    opened.length = 0;
    const admin = player(3);
    await handleChat({ p: admin, c: char(admin, { fractionId: 7, fracRank: 11 }), message: '/befehle' });
    const d = JSON.parse(opened[0]!) as Payload;
    const groups = [...new Set(d.sections.map((s) => s.group))];
    expect(groups).toEqual(R.COMMAND_GROUPS.filter((g) => groups.includes(g)));
    expect(groups).toEqual(expect.arrayContaining(['Allgemein', 'Fraktion', 'Team']));
    expect(d.sections.filter((s) => s.group === 'Team').map((s) => s.title)).toEqual(['Team · alle Teamränge', 'Team · ab Stufe 2 (Supporter)']);
    // jede Überschrift genau einmal (zusammenhängend)
    expect(new Set(d.sections.map((s) => s.title)).size).toBe(d.sections.length);
    const all = flat(d);
    expect(all.find((e) => e.u.startsWith('/leitstelle'))!.duty).toBe('dienst');
    expect(all.find((e) => e.u.startsWith('/goto '))!.duty).toBe('admindienst');
    expect(all.find((e) => e.u.startsWith('/kick'))!.duty).toBeUndefined();
    expect(all.some((e) => e.u.startsWith('/ban'))).toBe(false);
  });

  it('Suchwort füllt den Filter vor, die Liste bleibt vollständig; Seitenzahl entfällt', async () => {
    opened.length = 0;
    const p = player(0);
    await handleChat({ p, c: char(p), message: '/befehle fahrzeug 2' });
    const d = JSON.parse(opened[0]!) as Payload;
    expect(d.filter).toBe('fahrzeug');
    expect(d.total).toBe(H.helpEntries(p, char(p)).length);
  });

  it('Größe begrenzt: lange Texte gekürzt, Gesamtlänge und Anzahl gedeckelt', async () => {
    const C = await import('../src/shared/command-help');
    const many = Array.from({ length: 2000 }, (_, i) => ({
      name: `/x${i}`,
      group: 'Allgemein' as const,
      section: i < 1000 ? 'Allgemein' : 'S'.repeat(300),
      order: 0,
      usage: `/x${i} ${'<a>'.repeat(100)}`,
      desc: 'd'.repeat(500),
    }));
    const d = H.helpPayload(many, 'q'.repeat(100));
    expect(d.truncated).toBe(true);
    expect(JSON.stringify(d).length).toBeLessThanOrEqual(C.COMMAND_HELP_JSON_MAX);
    expect(d.total).toBeLessThanOrEqual(C.COMMAND_HELP_ENTRIES_MAX);
    expect(d.filter.length).toBeLessThanOrEqual(C.COMMAND_HELP_FILTER_MAX);
    for (const e of flat(d)) {
      expect(e.u.length).toBeLessThanOrEqual(C.COMMAND_HELP_USAGE_MAX);
      expect(e.d.length).toBeLessThanOrEqual(C.COMMAND_HELP_DESC_MAX);
    }
    const small = H.helpPayload(many.slice(0, 3), '');
    expect(small).toMatchObject({ total: 3, truncated: false });
    expect(small.sections).toHaveLength(1);
    // Anzahl-Grenze greift auch bei kurzen Einträgen
    const short = H.helpPayload(Array.from({ length: 900 }, (_, i) => ({ ...many[0]!, usage: `/y${i}`, desc: '' })), '');
    expect(short.total).toBe(C.COMMAND_HELP_ENTRIES_MAX);
    expect(short.truncated).toBe(true);
  });

  it('Dienst-Hinweis aus der Beschreibung', () => {
    expect(H.dutyOf('Leitstelle übernehmen/abgeben (im Dienst)')).toBe('dienst');
    expect(H.dutyOf('Hinweis auf Drogendealer suchen (FIB im Dienst)')).toBe('dienst');
    expect(H.dutyOf('Taxameter starten, beenden oder abbrechen (Taxidienst)')).toBe('dienst');
    expect(H.dutyOf('Spieler zu sich holen (im Admindienst)')).toBe('admindienst');
    expect(H.dutyOf('Dienst für dich oder andere setzen')).toBeUndefined();
    expect(H.dutyOf('Dienstnummer vergeben (ab Rang 9)')).toBeUndefined();
  });

  it('leere Liste ergibt leere Nutzlast', () => {
    notes.length = 0;
    opened.length = 0;
    expect(H.helpPayload([], 'x')).toMatchObject({ total: 0, sections: [], truncated: false, filter: 'x' });
  });
});

describe('Gesamtprüfung 13.12.2026 (Perf.): /befehle mit zwischengespeichertem Katalog', () => {
  let adminLevelName: (r: number) => string;
  let AL: typeof import('../src/server/core/admin-ladder');
  beforeAll(async () => {
    ({ adminLevelName } = await import('../src/server/core/permissions'));
    AL = await import('../src/server/core/admin-ladder');
  });
  const descOf = (right: string | readonly string[] | undefined): string => {
    const first = right === undefined ? '' : typeof right === 'string' ? right : right[0] ?? '';
    const label = RT.rightDef(first)?.label ?? '';
    const i = label.indexOf(' – ');
    return label.startsWith('/') && i >= 0 ? label.slice(i + 3) : label;
  };
  /** bisherige Berechnung ohne Zwischenspeicher (Referenz) */
  function reference(p: IvPlayer, c: Character): { name: string; section: string; usage: string; desc: string }[] {
    const lowest = (right: string | readonly string[] | undefined): number | null => {
      const keys = right === undefined ? [] : typeof right === 'string' ? [right] : right;
      if (keys.length === 0) return null;
      // ADMINLEITER 17.12.2026: Schwelle „alle Teamränge“ (ID 1), dann die Leiter von unten
      for (const id of [AL.TEAM_THRESHOLD_ID, ...AL.ladderRanks().map((r) => r.id)]) if (keys.some((k) => (id === AL.TEAM_THRESHOLD_ID ? RT.minRankOf(k) === id : RT.rankAllowed(k, id)))) return id;
      return null;
    };
    const out: { name: string; order: number; section: string; usage: string; desc: string }[] = [];
    const push = (name: string, meta: ReturnType<typeof R.commandMeta>, usage: string, desc: string, right: string | readonly string[] | undefined) => {
      const group = meta?.group ?? 'Allgemein';
      const base = R.COMMAND_GROUPS.indexOf(group) * 100;
      const rank = group === 'Team' ? lowest(right) : null;
      const sec = group !== 'Team' ? { section: group, order: base } : rank === null ? { section: 'Team', order: base + 99 } : rank === AL.TEAM_THRESHOLD_ID ? { section: 'Team · alle Teamränge', order: base } : { section: `Team · ab Stufe ${AL.stageOf(rank)} (${AL.ladderName(rank) ?? adminLevelName(rank)})`, order: base + AL.stageOf(rank) };
      out.push({ name, ...sec, usage, desc });
    };
    for (const name of R.registeredCommands()) {
      const meta = R.commandMeta(name);
      if (meta?.hidden || !R.canUse(p, c, name)) continue;
      push(name, meta, meta?.usage ?? name, meta?.desc ?? descOf(meta?.right), meta?.right);
      for (const v of meta?.variants ?? []) if (R.canSeeVariant(p, c, v)) push(name, meta, v.usage, v.desc, v.right ?? meta?.right);
    }
    return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name) || a.usage.localeCompare(b.usage)).map(({ name, section, usage, desc }) => ({ name, section, usage, desc }));
  }
  it('gleiche Liste wie die bisherige Berechnung (Rang 0, 1, 3, 8, Rolle Eventverwaltung, Fraktion im Dienst)', () => {
    const cases: [IvPlayer, Partial<Character>][] = [
      [player(0), {}],
      [player(2), {}],
      [player(3), {}],
      [player(8), { aduty: true }],
      [player(0, ['eventver']), {}],
      [player(0), { fractionId: 1, fracRank: 12 } as Partial<Character>],
    ];
    for (const [p, extra] of cases) {
      const c = char(p, extra);
      const got = H.helpEntries(p, c).map(({ name, section, usage, desc }) => ({ name, section, usage, desc }));
      expect(got).toEqual(reference(p, c));
      expect(got.length).toBeGreaterThan(0);
    }
  });
  it('Katalog wird nur bei neuen Befehlen neu aufgebaut; Rechte-Häkchen wirken weiter sofort', async () => {
    H.resetHelpCatalog();
    const p = player(2);
    const first = H.helpEntries(p, char(p)).length;
    expect(H.helpEntries(p, char(p)).length).toBe(first);
    R.command('/perftestbefehl', () => undefined, { group: 'Allgemein', usage: '/perftestbefehl', desc: 'Test' });
    expect(H.helpEntries(p, char(p)).some((e) => e.name === '/perftestbefehl')).toBe(true);
    await RT.loadRankRights({ query: async () => [{ right_key: 'moderation.kick', min_rank: 1 }] } as never); // RIGHTS 14.12.2026: Mindestrang statt Häkchen
    expect(H.helpEntries(p, char(p)).find((e) => e.name === '/kick')!.section).toBe('Team · alle Teamränge');
  });
});
