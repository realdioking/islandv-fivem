import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

// FiveM-Globals, die beim Laden der Servermodule gelesen werden (keine Ausführung von Natives in diesem Test)
Object.assign(globalThis as Record<string, unknown>, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
});
let M: typeof import('../src/server/laptop/streifen-overview');
const OVERVIEW_SPECIAL = 99;
beforeAll(async () => {
  M = await import('../src/server/laptop/streifen-overview');
});
const overviewData: typeof M.overviewData = (...a) => M.overviewData(...a);

/** STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ der Streifen-App (Sichtbarkeit, Zählung). Ingame nicht getestet. */
const viewer = (fractionId: number, fracRank: number, specialduty = false, gtf = false) => ({ characterId: 1, fractionId, fracRank, specialduty, gtf });
const ch = (fractionId: number, o: Partial<{ duty: boolean; specialduty: boolean; gtf: boolean; isLeitstelle: boolean }> = {}) => ({
  fractionId,
  duty: false,
  specialduty: false,
  gtf: false,
  isLeitstelle: false,
  ...o,
});

describe('Streifen-App – Übersicht', () => {
  it('alle sehen alle Behörden mit Leitstelle; Dienstzahl von FIB und Special Units nur für FIB und Special Units', () => {
    const rows = (v: ReturnType<typeof viewer>) => overviewData(v, [ch(3, { duty: true }), ch(2, { duty: true, specialduty: true })]).rows;
    const sapd = rows(viewer(2, 12));
    expect(sapd.map((r) => r.id)).toEqual([1, 2, 3, 4, 6, 7, OVERVIEW_SPECIAL]);
    expect(rows(viewer(2, 1)).filter((r) => r.duty === null).map((r) => r.id)).toEqual([3, OVERVIEW_SPECIAL]); // normales Mitglied
    expect(sapd.every((r) => r.duty !== null)).toBe(true); // SAPD-Leitung sieht beide
    expect(rows(viewer(1, 10)).filter((r) => r.duty === null).map((r) => r.id)).toEqual([OVERVIEW_SPECIAL]); // SAMD-Leitung: FIB ja, SU nein
    expect(rows(viewer(4, 12)).filter((r) => r.duty === null).map((r) => r.id)).toEqual([OVERVIEW_SPECIAL]); // DMV-Leitung
    for (const f of [6, 7]) expect(rows(viewer(f, 10)).every((r) => r.duty !== null)).toBe(true); // GOV/Army-Leitung
    expect(rows(viewer(3, 1)).every((r) => r.duty !== null)).toBe(true); // FIB
    expect(rows(viewer(2, 1, false, true)).filter((r) => r.duty === null).map((r) => r.id)).toEqual([3, OVERVIEW_SPECIAL]); // Unit-Mitglied ohne Special Duty
    expect(rows(viewer(7, 1, true)).every((r) => r.duty !== null)).toBe(true); // Special Duty
    expect(rows(viewer(3, 1)).find((r) => r.id === 3)!.duty).toBe(1);
    expect(rows(viewer(3, 1)).find((r) => r.id === OVERVIEW_SPECIAL)!.duty).toBe(1);
  });

  it('zählt nur im Dienst und Leitstelle je Behörde; Special Duty zählt bei Special Units, nicht bei der Fraktion', () => {
    const list = [ch(2, { duty: true, isLeitstelle: true }), ch(2, { duty: true }), ch(2), ch(2, { duty: true, specialduty: true, isLeitstelle: true }), ch(1)];
    expect(M.overviewRow(2, list)).toEqual({ id: 2, label: 'SAPD', duty: 2, leitstelle: true, number: '911' });
    expect(M.overviewRow(1, list)).toEqual({ id: 1, label: 'SAMD', duty: 0, leitstelle: false, number: '914' });
    expect(M.overviewRow(OVERVIEW_SPECIAL, list)).toEqual({ id: 99, label: 'Special Units', duty: 1, leitstelle: true, number: '999' });
    expect(M.overviewRow(3, list, false).duty).toBeNull();
    expect(M.overviewRow(2, [ch(2, { duty: true, specialduty: true, isLeitstelle: true })]).leitstelle).toBe(false);
  });

  it('liefert DEFCON und Streifendienstfreigabe mit', () => {
    const d = overviewData(viewer(2, 1), []);
    expect(typeof d.defcon).toBe('number');
    expect(d.clearance).toEqual(expect.objectContaining({ active: expect.any(Boolean), by: expect.any(String) }));
  });

  it('Einbindung: Server-Event, Client-Weiterleitung, Fenster (beide Designs)', () => {
    expect(readFileSync('src/server/laptop/service-apps.ts', 'utf8')).toContain('registerStreifenOverview();');
    const client = readFileSync('src/client/modules/laptop.ts', 'utf8');
    expect(client).toContain("forward('laptop_streifenapp_overview')");
    expect(client).toContain("callComponent('STREIFENAPP', 'setOverview'");
    const vue = readFileSync('ui/src/components/window/laptopApps/STREIFENAPP.vue', 'utf8');
    expect(vue).toContain('mp.trigger("laptop_streifenapp_overview")');
    expect(vue).toContain('setOverview(json)');
    expect(vue).toContain('body.theme-new-tablet .so_card');
    expect(vue).toContain('showOverview: true,'); // Startseite
    expect(vue).toContain('dapp_comp_bg dapp_islandv');
    expect(readFileSync('ui/src/components/window/laptopApps/EINSATZAPP.vue', 'utf8')).toContain('dapp_comp_bg dapp_islandv');
    expect(readFileSync('ui/src/style/laptop_dienstapps.css', 'utf8')).toContain('.dapp_islandv .dapp_comp_sub_bar');
  });
});
