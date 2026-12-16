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
const overviewRowsFor: typeof M.overviewRowsFor = (...a) => M.overviewRowsFor(...a);
const overviewRow: typeof M.overviewRow = (...a) => M.overviewRow(...a);
const overviewData: typeof M.overviewData = (...a) => M.overviewData(...a);
const seesRestricted: typeof M.seesRestricted = (...a) => M.seesRestricted(...a);

/** STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ der Streifen-App (Sichtbarkeit, Zählung). Ingame nicht getestet. */
const viewer = (fractionId: number, fracRank: number, specialduty = false) => ({ fractionId, fracRank, specialduty });
const ch = (fractionId: number, o: Partial<{ duty: boolean; specialduty: boolean; gtf: boolean; isLeitstelle: boolean }> = {}) => ({
  fractionId,
  duty: false,
  specialduty: false,
  gtf: false,
  isLeitstelle: false,
  ...o,
});

describe('Streifen-App – Übersicht', () => {
  it('alle sehen alle Behörden außer FIB und Special Units; Leitung (Rang 10+) und Special Duty sehen alles', () => {
    expect(overviewRowsFor(viewer(2, 5))).toEqual([1, 2, 4, 6, 7]);
    expect(overviewRowsFor(viewer(1, 9))).toEqual([1, 2, 4, 6, 7]);
    expect(overviewRowsFor(viewer(2, 10))).toEqual([1, 2, 3, 4, 6, 7, OVERVIEW_SPECIAL]);
    expect(overviewRowsFor(viewer(7, 3, true))).toEqual([1, 2, 3, 4, 6, 7, OVERVIEW_SPECIAL]);
    // eigene Fraktion immer sichtbar (FIB-Mitglied unter Rang 10 sieht FIB, aber keine Special Units)
    expect(overviewRowsFor(viewer(3, 4))).toEqual([1, 2, 3, 4, 6, 7]);
    expect(seesRestricted(viewer(6, 10))).toBe(true);
    expect(seesRestricted(viewer(6, 9))).toBe(false);
  });

  it('zählt online/im Dienst und Leitstelle je Behörde; Special Units über gtf/Special Duty', () => {
    const list = [
      ch(2, { duty: true, isLeitstelle: true }),
      ch(2, { duty: true }),
      ch(2),
      ch(2, { duty: true, specialduty: true, gtf: true, isLeitstelle: true }),
      ch(1),
      ch(3, { duty: true, gtf: true }),
    ];
    expect(overviewRow(2, list)).toEqual({ id: 2, label: 'SAPD', online: 4, duty: 3, leitstelle: true, number: '911' });
    expect(overviewRow(1, list)).toEqual({ id: 1, label: 'SAMD', online: 1, duty: 0, leitstelle: false, number: '914' });
    expect(overviewRow(OVERVIEW_SPECIAL, list)).toEqual({ id: 99, label: 'Special Units', online: 2, duty: 1, leitstelle: true, number: '999' });
    // Leitstelle im Special Duty zählt nicht als Fraktions-Leitstelle
    expect(overviewRow(2, [ch(2, { duty: true, specialduty: true, isLeitstelle: true })]).leitstelle).toBe(false);
  });

  it('liefert DEFCON und Streifendienstfreigabe mit', () => {
    const d = overviewData(viewer(2, 1), []);
    expect(typeof d.defcon).toBe('number');
    expect(d.clearance).toEqual(expect.objectContaining({ active: expect.any(Boolean), by: expect.any(String) }));
    expect(d.rows.map((r) => r.id)).toEqual([1, 2, 4, 6, 7]);
  });

  it('Einbindung: Server-Event, Client-Weiterleitung, Fenster (beide Designs)', () => {
    expect(readFileSync('src/server/laptop/service-apps.ts', 'utf8')).toContain('registerStreifenOverview();');
    const client = readFileSync('src/client/modules/laptop.ts', 'utf8');
    expect(client).toContain("forward('laptop_streifenapp_overview')");
    expect(client).toContain("callComponent('STREIFENAPP', 'setOverview'");
    const vue = readFileSync('ui/src/components/window/laptopApps/STREIFENAPP.vue', 'utf8');
    expect(vue).toContain('mp.trigger("laptop_streifenapp_overview")');
    expect(vue).toContain('setOverview(json)');
    expect(vue).toContain('body.theme-new .so_card');
  });
});
