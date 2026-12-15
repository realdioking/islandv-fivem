import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
import { hasTabPermission, LAPTOP_TYPES } from '../src/shared/laptop-permissions.js';
import { readFileSync } from 'node:fs';

/**
 * TABLETAPPS 15.12.2026 (docs/specs/TABLETAPPS-streifen-einsatz-akten.md): Streifen, Einsatz und Akten als eigene
 * Tablet-Apps. Sichtbarkeit muss exakt der bisherigen Reiter-Sichtbarkeit entsprechen; die Fraktion der Ansicht kommt
 * nur vom Server. Ingame nicht geprüft.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  SetEntityCoords: () => undefined,
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let L: typeof import('../src/server/laptop/core');
let SA: typeof import('../src/server/laptop/service-apps');
let LS: typeof import('../src/server/laptop/streifen');
let ST: typeof import('../src/server/fraction/streifen');
let AP: typeof import('../src/server/fraction/army-patrol');
let EZ: typeof import('../src/server/laptop/einsatz');
let c: Ch; // 1: Testperson (Fraktion/Rang je Fall)
let sapd: Ch; // 2: SAPD Rang 5
let army: Ch; // 3: Army Rang 10 (Leitung)
let fib: Ch; // 4: FIB Rang 8

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const lastJson = (src: number, name: string) => {
  const l = to(src, name);
  return l.length ? JSON.parse(String(l[l.length - 1]!.args[0])) : undefined;
};
/** Streifen-Listen an einen Spieler: [Fraktion der Liste, IDs] */
const lists = (src: number) =>
  to(src, 'laptop_streifen_setData')
    .filter((e) => e.args[0] === 'streifen')
    .map((e) => [e.args[2] ?? null, (JSON.parse(String(e.args[1])) as { id: number }[]).map((s) => s.id)]);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  L = await import('../src/server/laptop/core');
  L.registerLaptopCore();
  SA = await import('../src/server/laptop/service-apps');
  LS = await import('../src/server/laptop/streifen');
  ST = await import('../src/server/fraction/streifen');
  AP = await import('../src/server/fraction/army-patrol');
  EZ = await import('../src/server/laptop/einsatz');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number, rank: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const ch = new chars.Character(p, p.accountId, src * 100);
    ch.firstname = 'T' + src;
    ch.lastname = 'Test';
    ch.loaded = true;
    ch.fractionId = fid;
    ch.fracRank = rank;
    ch.inv.addItem(L.LAPTOP_ITEM, 1);
    chars.characters.set(p.accountId, ch);
    return ch;
  };
  c = mk(1, 0, 0);
  sapd = mk(2, 2, 5);
  army = mk(3, 7, 10);
  fib = mk(4, 3, 8);
});
beforeEach(async () => {
  emitted.length = 0;
  for (const ch of [c, sapd, army, fib]) {
    ch.duty = true;
    ch.fmedic = false;
    ch.specialduty = false;
    ch.gtf = false;
  }
  c.fractionId = 0;
  c.fracRank = 0;
  ST.resetStreifen();
  await AP.resetArmyPatrolForTests({ active: false });
});

/** Fraktions-Apps mit Streifen-/Einsatz-/Akte-Reiter bis 15.12.2026 */
const FRACTION_APPS: [page: string, fraction: number, type: string][] = [
  ['LSMC', 1, LAPTOP_TYPES.LSMC],
  ['LSPD', 2, LAPTOP_TYPES.LSPD],
  ['FIB', 3, LAPTOP_TYPES.FIB],
  ['DRIVING', 4, LAPTOP_TYPES.DRIVING],
  ['GOVERMENT', 6, LAPTOP_TYPES.GOVERMENT],
  ['ARMY', 7, LAPTOP_TYPES.ARMY],
];
const pages = () => L.laptopApps(c, 0).map((a) => a.page);
/** Bisher: App in der Liste und Reiter erlaubt (UI) – für Streifen zusätzlich Daten vom Server (loadStreifenFor) */
const oldTab = (tab: string, serverData: (f: number) => boolean) =>
  FRACTION_APPS.filter(([page, f, type]) => pages().includes(page) && hasTabPermission(type, c.fractionId, tab, c.fracRank, c.fmedic) && serverData(f)).map(([, f]) => f);
const FRACTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15];
const RANKS = [0, 1, 5, 7, 8, 9, 10, 11, 12];
function* matrix() {
  for (const f of FRACTIONS)
    for (const r of RANKS)
      for (const duty of [true, false])
        for (const fmedic of [false, true]) {
          c.fractionId = f;
          c.fracRank = r;
          c.duty = duty;
          c.fmedic = fmedic;
          yield `${f}/${r}/${duty ? 'Dienst' : 'frei'}${fmedic ? '/fmedic' : ''}`;
        }
}

describe('Sichtbarkeit wie bisher (Fraktion × Rang × Dienst × fmedic)', () => {
  it('Streifen (STREIFENFIB 15.12.2026): eigene Fraktion; nur das FIB sieht zusätzlich alle anderen Behörden; eigene zuerst', () => {
    for (const k of matrix()) {
      const contexts = LS.streifenAppContexts(c);
      const own = LS.inStreifenService(c) && LS.STREIFEN_APP_FRACTIONS.includes(c.fractionId) ? [c.fractionId] : [];
      const others = own.length && c.fractionId === 3 ? LS.STREIFEN_APP_FRACTIONS.filter((f) => f !== 3) : [];
      expect(contexts, k).toEqual([...own, ...others]);
      expect(pages().includes('STREIFENAPP'), k).toBe(contexts.length > 0);
    }
  });
  it('Einsatz und Akten: nur die eigene Fraktion 2/3/6/7 im Dienst – wie die Reiter (fremde Apps hatten sie nie)', () => {
    for (const k of matrix()) {
      const einsatz = oldTab('einsatzActive', () => true);
      const akte = oldTab('searchActive', () => true);
      for (const f of [...einsatz, ...akte]) expect(f, k).toBe(c.fractionId); // fremde Reiter gab es nicht
      // eigene Fraktions-App 1/4 hat keinen Einsatz-/Akte-Reiter
      const withTabs = (l: number[]) => l.filter((f) => [2, 3, 6, 7].includes(f));
      expect(SA.einsatzAppVisible(c), k).toBe(withTabs(einsatz).length > 0);
      expect(!!SA.akteAppPrefix(c), k).toBe(withTabs(akte).length > 0);
      expect(pages().includes('EINSATZAPP'), k).toBe(SA.einsatzAppVisible(c));
      expect(pages().includes('AKTEAPP'), k).toBe(!!SA.akteAppPrefix(c));
    }
  });
  it('STREIFENFIB: FIB in jedem Rang alle Behörden; SAPD/Army/GOV auch als Leitung nur die eigene', () => {
    c.fractionId = 3;
    c.fracRank = 0;
    expect(LS.streifenAppContexts(c)).toEqual([3, 1, 2, 4, 6, 7]);
    c.fractionId = 2;
    c.fracRank = 12;
    expect(LS.streifenAppContexts(c)).toEqual([2]);
    c.fractionId = 6;
    expect(LS.streifenAppContexts(c)).toEqual([6]);
    c.fractionId = 7;
    c.fracRank = 5;
    expect(LS.streifenAppContexts(c)).toEqual([7]);
    c.fractionId = 12; // Gang
    c.fracRank = 12;
    expect(LS.streifenAppContexts(c)).toEqual([]);
  });
  it('Akten-Präfix aus der Fraktion (wie die bisherigen Apps), Einsatz nur im Dienst', () => {
    for (const [f, prefix] of [[2, 'lspd'], [3, 'fib'], [6, 'GOVERMENT'], [7, 'army'], [1, null], [4, null], [12, null]] as const) {
      c.fractionId = f;
      expect(SA.akteAppPrefix(c)).toBe(prefix);
    }
    c.fractionId = 2;
    c.duty = false;
    expect(SA.akteAppPrefix(c)).toBe(null);
    expect(SA.einsatzAppVisible(c)).toBe(false);
  });
  it('App-Liste: Einträge mit Symbol, nur mit Tablet', () => {
    c.fractionId = 2;
    c.fracRank = 5;
    const apps = L.laptopApps(c, 0).filter((a) => ['STREIFENAPP', 'EINSATZAPP', 'AKTEAPP'].includes(a.page));
    expect(apps.map((a) => [a.appName, a.page, a.icon])).toEqual([
      ['Streifen', 'STREIFENAPP', 'streifen.svg'],
      ['Einsatz', 'EINSATZAPP', 'einsatz.svg'],
      ['Akten', 'AKTEAPP', 'akten.png'],
    ]);
    c.inv.removeItem(L.LAPTOP_ITEM);
    expect(pages()).not.toContain('STREIFENAPP');
    c.inv.addItem(L.LAPTOP_ITEM, 1);
  });
});

describe('Server-Events der Apps', () => {
  it('Streifen öffnen: Ansichten vom Server, erste = eigene Fraktion, Liste mit Fraktion', async () => {
    c.fractionId = 3;
    c.fracRank = 8;
    await call('laptop_streifenapp_open', 1);
    expect(lastJson(1, 'laptop_streifenapp_setContexts')).toEqual({
      ownFraction: 3,
      current: 3,
      contexts: [
        { id: 3, label: 'FIB' },
        { id: 1, label: 'SAMD' },
        { id: 2, label: 'SAPD' },
        { id: 4, label: 'DMV' },
        { id: 6, label: 'GOV' },
        { id: 7, label: 'U.S.ARMY' },
      ],
    });
    expect(lists(1)).toEqual([[3, []]]);
  });
  it('Ansicht wählen: nur erlaubte Fraktionen – sonst die eigene', async () => {
    ST.createStreife('Adam-1', 11, 2, '', 'lspd');
    c.fractionId = 3;
    c.fracRank = 8;
    await call('laptop_streifenapp_select', 1, 2);
    expect(lastJson(1, 'laptop_streifenapp_setContexts').current).toBe(2);
    expect(lists(1)).toEqual([[2, [ST.allStreifen()[0]!.id]]]);
    emitted.length = 0;
    c.fractionId = 2; // SAPD: keine Einsicht in fremde Streifen (STREIFENFIB 15.12.2026)
    c.fracRank = 5; // unter R10 (sonst zusätzlich „Special Units“)
    await call('laptop_streifenapp_select', 1, 3);
    expect(lastJson(1, 'laptop_streifenapp_setContexts')).toMatchObject({ current: 2, contexts: [{ id: 2, label: 'SAPD' }] });
    expect(lists(1)).toEqual([[2, [ST.allStreifen()[0]!.id]]]);
    emitted.length = 0;
    await call('laptop_streifenapp_select', 1, 'x'); // ungültiges Argument → verworfen
    await call('laptop_streifenapp_select', 1, 1000);
    expect(to(1, 'laptop_streifenapp_setContexts')).toHaveLength(0);
  });
  it('außer Dienst: keine Ansicht, leere Listen ohne Fraktion', async () => {
    c.fractionId = 2;
    c.duty = false;
    await call('laptop_streifenapp_open', 1);
    expect(lastJson(1, 'laptop_streifenapp_setContexts')).toEqual({ ownFraction: 2, current: 0, contexts: [] });
    expect(to(1, 'laptop_streifen_setData').map((e) => e.args)).toEqual([
      ['streifen', '[]'],
      ['vehicles', '[]'],
    ]);
  });
  it('Einsatz öffnen: Fraktion und Einsätze der eigenen Fraktion; ohne Recht leer', async () => {
    c.fractionId = 6;
    await call('laptop_einsatzapp_open', 1);
    // SPECIAL-Verwaltung/Einsatz 15.12.2026: zusätzlich Ansichten und Fraktionen für die Zugriffsauswahl
    expect(lastJson(1, 'laptop_einsatzapp_setContext')).toMatchObject({ fractionId: 6, label: 'GOV', view: '', views: [{ id: '', label: 'GOV' }] });
    expect((lastJson(1, 'laptop_einsatzapp_setContext') as { accessOptions: { id: number }[] }).accessOptions.map((o) => o.id)).toEqual([2, 3, 6, 7]);
    expect(to(1, 'laptop_einsatz_setData').map((e) => e.args[0])).toEqual(['einsätze']);
    emitted.length = 0;
    c.fractionId = 1;
    await call('laptop_einsatzapp_open', 1);
    expect(lastJson(1, 'laptop_einsatzapp_setContext')).toEqual({ fractionId: 0, label: '', view: '', views: [], accessOptions: [] });
    expect(to(1, 'laptop_einsatz_setData').map((e) => e.args)).toEqual([['einsätze', '[]']]);
  });
  it('Akten öffnen: Präfix nur aus der Fraktion des Charakters', async () => {
    c.fractionId = 7;
    await call('laptop_akteapp_open', 1);
    expect(lastJson(1, 'laptop_akteapp_setContext')).toEqual({ prefix: 'army', fractionId: 7, label: 'U.S.ARMY' });
    c.fractionId = 4;
    await call('laptop_akteapp_open', 1);
    expect(lastJson(1, 'laptop_akteapp_setContext')).toEqual({ prefix: '', fractionId: 0, label: '' });
  });
});

describe('Live-Aktualisierung (Fraktion der Liste als 3. Argument)', () => {
  it('Änderung an SAPD-Streifen: eigene Fraktion und FIB erhalten die SAPD-Liste mit Fraktion 2, Army-Leitung nicht mehr', async () => {
    const s = ST.createStreife('Adam-1', 11, 2, '', 'lspd');
    await LS.broadcastStreifen(2);
    expect(lists(2)).toEqual([[2, [s.id]]]); // SAPD
    expect(lists(4)).toEqual([[2, [s.id]]]); // FIB (jeder Rang)
    expect(lists(3)).toEqual([]); // Army-Leitung: STREIFENFIB 15.12.2026 keine Fremdeinsicht
  });
  it('Army-Streifendienst-Freigabe: Partner erhält eigene Liste mit Partnerstreifen (keine Leitungs-Einsicht mehr)', async () => {
    await AP.resetArmyPatrolForTests({ active: true, source: 'defcon', sourceDefcon: 3, actor: null });
    const s = ST.createStreife('Adam-1', 11, 2, '', 'lspd');
    await LS.broadcastStreifen(2);
    expect(lists(2)).toEqual([[2, [s.id]]]);
    expect(lists(3)).toEqual([[7, [s.id]]]); // Army-App-Liste mit SAPD-Partnerstreife
    emitted.length = 0;
    army.fracRank = 5; // ohne Einsicht nur die eigene Liste
    await LS.broadcastStreifen(2);
    expect(lists(3)).toEqual([[7, [s.id]]]);
    army.fracRank = 10;
    emitted.length = 0;
    await LS.pushPartnerStreifen();
    expect(lists(2)).toEqual([[2, [s.id]]]);
    expect(lists(3)).toEqual([[7, [s.id]]]);
  });
});

describe('Oberfläche (statisch)', () => {
  const dir = 'ui/src/components/window/laptopApps/';
  it('Fraktions-Apps ohne Reiter Streifen/Einsatz/Akte, neue Apps eingebunden', () => {
    for (const f of ['LSPD', 'FIB', 'ARMY', 'GOVERMENT', 'LSMC', 'DRIVING']) {
      const src = readFileSync(`${dir}${f}.vue`, 'utf8');
      expect(src, f).not.toMatch(/<(STREIFEN|EINSATZ|AKTE)\b/);
      expect(src, f).not.toMatch(/hasTabPermission\('(streifenActive|einsatzActive|searchActive)'\)/);
    }
    const laptop = readFileSync('ui/src/components/window/Laptop.vue', 'utf8');
    for (const app of ['STREIFENAPP', 'EINSATZAPP', 'AKTEAPP']) {
      expect(laptop).toContain(`import ${app} from "./laptopApps/${app}.vue"`);
      const src = readFileSync(`${dir}${app}.vue`, 'utf8');
      expect(src).toMatch(new RegExp(`name: ["']${app}["']`));
      // altes und neues Design
      expect(src).toContain('<style scoped src="../../../style/laptop_dienstapps.css"></style>');
      expect(src).toContain('<style scoped src="../../../style/theme/gen/laptop_dienstapps.css"></style>');
    }
    // „Gesucht“ im FIB öffnet die Akte jetzt in der App „Akten“
    expect(readFileSync(`${dir}FIB.vue`, 'utf8')).toContain("this.laptopNav.open('AKTEAPP', { detail: member.id })");
    expect(readFileSync(`${dir}AKTEAPP.vue`, 'utf8')).toContain('this.laptopNav.take("AKTEAPP")');
  });
});

/*
 * SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Reiter Streifen/Einsatz der App „Special Units“
 * als Ansicht „Special Units“ der Apps Streifen und Einsatz – sichtbar genau wie bisher (Special-Zugriff + gtf im Dienst).
 */
describe('Ansicht „Special Units“ (SPECIAL-Verwaltung)', () => {
  it('Streifen: Ansicht 99 nur für gtf mit Special-Zugriff; Auswahl lädt die Special-Streifen', async () => {
    c.fractionId = 3;
    c.fracRank = 8;
    await call('laptop_streifenapp_open', 1);
    expect((lastJson(1, 'laptop_streifenapp_setContexts').contexts as { id: number }[]).some((x) => x.id === 99)).toBe(false);
    await call('laptop_streifenapp_select', 1, 99); // ohne Recht → eigene Fraktion
    expect(lastJson(1, 'laptop_streifenapp_setContexts').current).toBe(3);
    expect(emitted.filter((e) => e.target === 1 && e.name === 'laptop_special_setStreifen')).toHaveLength(0);

    c.gtf = true;
    c.specialduty = true;
    const special = ST.createStreife('SWAT-1', 0, 2, 'Viper', 'special');
    ST.createStreife('Adam-1', 11, 2, '', 'lspd');
    emitted.length = 0;
    await call('laptop_streifenapp_open', 1);
    expect(lastJson(1, 'laptop_streifenapp_setContexts').contexts).toContainEqual({ id: 99, label: 'Special Units' });
    expect(L.laptopApps(c, 0).map((a) => a.page)).toContain('STREIFENAPP');
    await call('laptop_streifenapp_select', 1, 99);
    expect(lastJson(1, 'laptop_streifenapp_setContexts').current).toBe(99);
    const sent = emitted.filter((e) => e.target === 1 && e.name === 'laptop_special_setStreifen').at(-1)!;
    expect((JSON.parse(String(sent.args[1])) as { id: number }[]).map((s) => s.id)).toEqual([special.id]);
  });

  it('SUZUGRIFF 15.12.2026: Ansicht „Special Units“ nur im Special Duty, außer R10+ PD/FIB/GOV/Army, Chiefs, Commander', () => {
    c.fractionId = 2;
    c.fracRank = 0;
    c.gtf = true; // Unit-Mitglied im normalen Dienst: kein Zugriff mehr
    expect(SA.specialStreifenView(c)).toBe(false);
    expect(EZ.specialEinsatzView(c)).toBe(false);
    c.specialduty = true;
    expect(SA.specialStreifenView(c)).toBe(true);
    expect(EZ.specialEinsatzView(c)).toBe(true);
    c.specialduty = false;
    c.gtf = false;
    for (const f of [2, 3, 6, 7]) {
      c.fractionId = f;
      c.fracRank = 9;
      expect(SA.specialStreifenView(c), `${f}/9`).toBe(false);
      c.fracRank = 10;
      expect(SA.specialStreifenView(c), `${f}/10`).toBe(true);
      expect(EZ.specialEinsatzView(c), `${f}/10`).toBe(true);
    }
    c.fractionId = 1; // SAMD R10: keine Unit-Aufsicht
    expect(SA.specialStreifenView(c)).toBe(false);
    c.fractionId = 2;
    c.fracRank = 3;
    c.swatchief = true;
    expect(SA.specialStreifenView(c)).toBe(true);
    c.swatchief = false;
    c.unitCommander = true;
    expect(SA.specialStreifenView(c)).toBe(true);
    c.unitCommander = false;
    c.duty = false;
    c.specialduty = true;
    expect(SA.specialStreifenView(c)).toBe(false); // außer Dienst nie
  });

  it('Einsatz: Ansicht „special“ nur mit Recht; Liste mit Kennung „special“', async () => {
    c.fractionId = 3;
    c.fracRank = 8;
    await call('laptop_einsatzapp_select', 1, 'special');
    expect(lastJson(1, 'laptop_einsatzapp_setContext')).toMatchObject({ view: '', views: [{ id: '', label: 'FIB' }] });
    expect(emitted.filter((e) => e.target === 1 && e.name === 'laptop_einsatz_setData').map((e) => e.args[2])).toEqual([undefined]);
    emitted.length = 0;
    c.gtf = true;
    c.specialduty = true;
    await call('laptop_einsatzapp_select', 1, 'special');
    expect(lastJson(1, 'laptop_einsatzapp_setContext')).toMatchObject({ view: 'special', views: [{ id: '', label: 'FIB' }, { id: 'special', label: 'Special Units' }] });
    expect(emitted.filter((e) => e.target === 1 && e.name === 'laptop_einsatz_setData').map((e) => e.args[2])).toEqual(['special']);
  });
});

describe('SPECIAL.vue (statisch, SPECIAL-Verwaltung 15.12.2026)', () => {
  const src = () => readFileSync('ui/src/components/window/laptopApps/SPECIAL.vue', 'utf8');
  it('keine Reiter Streifen/Einsatz mehr; Verwalten, Dienstzeiten/Protokoll (Bereich special) vorhanden', () => {
    const s = src();
    expect(s).not.toMatch(/makeActive\('(streifen|einsatz)Active'\)/);
    expect(s).not.toMatch(/<(STREIFEN|EINSATZ)\b/);
    expect(s).toContain('<StaffRecords ref="staffRecords" mode="special" scope="special" />');
    expect(s).toContain('<MemberStaffButtons v-if="member.ownUnit"');
    expect(s).toContain('@click="openManage(member)"');
    // Mitgliederzeile ohne Bootstrap-Spalten (vorher 16 von 12 → Telefon abgeschnitten)
    const row = /<div v-for="member in specialMemberSettings\.members"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(s)![0];
    expect(row).not.toMatch(/\bcol-\d/);
  });
});
