import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * TABLETAPPS 15.12.2026 (docs/specs/TABLETAPPS-streifen-einsatz-akten.md): Client-Weiterleitung für die Tablet-Apps
 * Streifen, Einsatz und Akten – Server-Antworten erreichen die neuen Fenster, App-Events gehen an den Server. Ingame nicht geprüft.
 */
type Fn = (...a: unknown[]) => unknown;
const local = new Map<string, Fn[]>(); // NUI-Events kommen wie Server-Events über onNet (core/events.ts onEvent)
const net = new Map<string, Fn[]>();
const remote: { name: string; args: unknown[] }[] = [];
const nui: { target: string; method: string; args: unknown[]; refs?: string[]; fallbackMethod?: string }[] = [];
Object.assign(globalThis, {
  on: (n: string, f: Fn) => local.set(n, [...(local.get(n) ?? []), f]),
  onNet: (n: string, f: Fn) => net.set(n, [...(net.get(n) ?? []), f]),
  emit: () => undefined,
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  TriggerLatentServerEvent: () => undefined,
  SendNuiMessage: (json: string) => nui.push(JSON.parse(json) as (typeof nui)[number]),
  PlayerPedId: () => 1,
  GetEntityCoords: () => [0, 0, 0],
});
const fire = async (map: Map<string, Fn[]>, name: string, ...args: unknown[]) => {
  for (const f of map.get(name) ?? []) await f(...args);
  await new Promise((r) => setTimeout(r, 0));
};
const calls = (target: string) => nui.filter((m) => m.target === target).map((m) => [m.method, ...m.args]);

beforeAll(async () => {
  (await import('../../src/client/modules/laptop')).initLaptop();
});
beforeEach(() => {
  remote.length = 0;
  nui.length = 0;
});

describe('Streifen-App', () => {
  it('Liste mit Fraktion an STREIFENAPP; ohne Fraktion (leer, außer Dienst) mit null', async () => {
    await fire(net, 'laptop_streifen_setData', 'streifen', '[{"id":1}]', 2);
    await fire(net, 'laptop_streifen_setData', 'streifen', '[]');
    expect(calls('STREIFENAPP')).toEqual([
      ['setStreifen', 'streifen', '[{"id":1}]', 2],
      ['setStreifen', 'streifen', '[]', null],
    ]);
    // die Fraktions-Apps haben keinen Streifen-Reiter mehr; SPECIAL-Verwaltung 15.12.2026: SPECIAL auch nicht (Ansicht „Special Units“ der App)
    expect(nui.filter((m) => m.method === 'setStreifen').map((m) => m.target).sort()).toEqual(['STREIFENAPP', 'STREIFENAPP']);
  });
  it('Ansichten vom Server, Öffnen und Wahl an den Server', async () => {
    await fire(net, 'laptop_streifenapp_setContexts', '{"current":2}');
    expect(calls('STREIFENAPP')).toEqual([['setContexts', '{"current":2}']]);
    await fire(net, 'laptop_streifenapp_open');
    await fire(net, 'laptop_streifenapp_select', 7);
    expect(remote).toEqual([
      { name: 'laptop_streifenapp_open', args: [] },
      { name: 'laptop_streifenapp_select', args: [7] },
    ]);
  });
  it('Aktionen ohne App-Präfix gehen unverändert an die Streifen-Events', async () => {
    await fire(net, 'laptop_streifen_create', 'Adam-1', 11);
    await fire(net, 'laptop_streifen_orten', 5);
    expect(remote).toEqual([
      { name: 'laptop_streifen_create', args: ['Adam-1', 11, ''] },
      { name: 'laptop_streifen_orten', args: [5] },
    ]);
  });
});

describe('Einsatz-App', () => {
  it('Kontext und Einsätze an EINSATZAPP, Aktionen ohne Präfix an den Server', async () => {
    await fire(net, 'laptop_einsatzapp_setContext', '{"fractionId":2}');
    await fire(net, 'laptop_einsatz_setData', 'einsätze', '[]');
    expect(calls('EINSATZAPP')).toEqual([
      ['setContext', '{"fractionId":2}'],
      ['setEinsätze', 'einsätze', '[]'],
    ]);
    for (const ev of ['laptop_einsatzapp_open', 'laptop_einsatz_bell', 'laptop_einsatz_register']) await fire(net, ev, ...(ev.endsWith('register') ? [3] : []));
    expect(remote.map((r) => r.name)).toEqual(['laptop_einsatzapp_open', 'laptop_einsatz_bell', 'laptop_einsatz_register']);
  });
});

describe('Akten-App', () => {
  it('Antworten aller Präfixe an AKTEAPP (ref akteComponent, sonst Rückfall auf der App)', async () => {
    await fire(net, 'laptop_lspd_setSearchActive', '[{"id":1}]');
    await fire(net, 'laptop_fib_setdetailActive', '{"id":2}');
    await fire(net, 'laptop_GOVERMENT_setcreatecaseActive', '{}');
    await fire(net, 'laptop_army_setParagraph', '[]');
    expect(nui.map((m) => [m.target, m.refs, m.method, m.fallbackMethod])).toEqual([
      ['AKTEAPP', ['akteComponent'], 'setSearchActive', 'setSearchActive'],
      ['AKTEAPP', ['akteComponent'], 'setDetailActive', 'setDetailActive'],
      ['AKTEAPP', ['akteComponent'], 'setCategory', 'setCategory'],
      ['AKTEAPP', ['akteComponent'], 'setSubMenu', 'setSubMenu'],
    ]);
    expect(nui[1]!.args).toEqual([{ id: 2 }]);
  });
  it('Haftbefehl-Hinweis an die Akte der App, Öffnen an den Server', async () => {
    await fire(net, 'laptop_warrants_setData', 'status', '{"active":true}');
    expect(nui.map((m) => [m.target, m.method])).toEqual([['AKTEAPP', 'setWarrantStatus']]);
    await fire(net, 'laptop_akteapp_open');
    expect(remote).toEqual([{ name: 'laptop_akteapp_open', args: [] }]);
  });
});

describe('Akten-App: Aktionen mit Server-Präfix (15.12.2026)', () => {
  const emitted: { name: string; args: unknown[] }[] = [];
  beforeEach(() => {
    emitted.length = 0;
    (globalThis as Record<string, unknown>).emit = (name: string, ...args: unknown[]) => emitted.push({ name, args });
  });

  it('ohne Kontext nichts; mit Kontext laptop_<präfix>_<aktion> lokal; fremder Präfix/ungültige Aktion verworfen', async () => {
    await fire(net, 'laptop_akteapp_action', 'searchPlayer', 'Max');
    expect(emitted).toEqual([]);
    await fire(net, 'laptop_akteapp_setContext', JSON.stringify({ prefix: 'fib', fractionId: 3, label: 'FIB' }));
    await fire(net, 'laptop_akteapp_action', 'searchPlayer', 'Max');
    await fire(net, 'laptop_akteapp_action', 'bad name!', 1);
    expect(emitted).toEqual([{ name: 'laptop_fib_searchPlayer', args: ['Max'] }]);
    await fire(net, 'laptop_akteapp_setContext', JSON.stringify({ prefix: 'lsmc' }));
    await fire(net, 'laptop_akteapp_action', 'searchPlayer', 'Max');
    expect(emitted).toHaveLength(1);
  });
});

/* SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Ansicht „Special Units“ und Special-Duty-Fenster */
describe('Special Units (SPECIAL-Verwaltung)', () => {
  it('Special-Streifen an STREIFENAPP, nicht mehr an SPECIAL', async () => {
    await fire(net, 'laptop_special_setStreifen', 'streifen', '[{"id":4,"createdInSpecial":true}]');
    expect(calls('STREIFENAPP')).toEqual([['setSpecialStreifen', 'streifen', '[{"id":4,"createdInSpecial":true}]']]);
    expect(calls('SPECIAL')).toEqual([]);
  });
  it('Einsatz-Liste mit Kennung „special“ nur an EINSATZAPP (Ansicht Special), ohne Kennung wie bisher', async () => {
    await fire(net, 'laptop_einsatz_setData', 'einsätze', '[1]', 'special');
    expect(calls('EINSATZAPP')).toEqual([['setEinsätze', 'einsätze', '[1]', 'special']]);
    expect(calls('EINSATZ')).toEqual([]);
    expect(calls('SPECIAL')).toEqual([]);
    nui.length = 0;
    await fire(net, 'laptop_einsatz_setData', 'einsätze', '[2]');
    expect(calls('EINSATZAPP')).toEqual([['setEinsätze', 'einsätze', '[2]']]);
    expect(calls('EINSATZ')).toEqual([['setData', 'einsätze', '[2]']]);
  });
  it('Ansicht wählen geht an den Server', async () => {
    await fire(net, 'laptop_einsatzapp_select', 'special');
    expect(remote).toEqual([{ name: 'laptop_einsatzapp_select', args: ['special'] }]);
  });
  it('Special-Duty-Zeiten und -Protokoll erreichen StaffRecords der App SPECIAL', async () => {
    await fire(net, 'laptop_specialtime_open');
    await fire(net, 'laptop_specialtime_detail', 300);
    expect(remote).toEqual([
      { name: 'laptop_specialtime_open', args: [] },
      { name: 'laptop_specialtime_detail', args: [300] },
    ]);
    await fire(net, 'laptop_specialtime_setData', 'overview', '{}');
    expect(nui.at(-1)).toMatchObject({ target: 'SPECIAL', method: 'setData', refs: ['staffRecords', 'dutyTimeComponent'], args: ['overview', '{}'] });
    await fire(net, 'laptop_servicelog_setData', 'page', '{}');
    expect(nui.filter((m) => m.target === 'SPECIAL').at(-1)).toMatchObject({ refs: ['staffRecords', 'serviceLogComponent'], args: ['page', '{}'] });
  });
});
