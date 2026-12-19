import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import './support/fivem-server-globals';
import { checkStepOrder, runLoadSteps, runRegisterSteps, runStartSteps, type LoadStep } from '../src/server/core/modules';
import type { Queryable } from '../src/server/core/db';
import { manifestTrace, stripComments } from './support/startup-trace';

/**
 * Modul-Manifest (Architektur-Review 14.12.2026, Schwäche 4):
 * - Startreihenfolge unverändert gegenüber Commit 30f2db9 (statische Startspur gegen tests/support/startup-order-30f2db9.json),
 * - fatal/optional je Ladeschritt wie bisher (inkl. Fehlertexte),
 * - `after`-Angaben erfüllt (keine Umsortierung),
 * - keine exportierte register…/load…-Funktion ohne Aufrufer („vergessenes System“).
 */

let manifest: typeof import('../src/server/modules');
beforeAll(async () => {
  vi.useFakeTimers();
  manifest = await import('../src/server/modules');
});
afterAll(() => vi.useRealTimers());

const read = (p: string) => readFileSync(p, 'utf8');

describe('Modul-Manifest: Startreihenfolge', () => {
  it('start() benutzt Lader, Registrierungen und Startdienste in derselben Reihenfolge wie Commit 30f2db9', () => {
    const baseline = JSON.parse(read('tests/support/startup-order-30f2db9.json')) as string[];
    const known = new Set(baseline);
    const trace = manifestTrace(read('src/server/main.ts'), read('src/server/modules.ts'));
    // neue Bezeichner (z. B. runLoadSteps oder spätere Systeme) zählen nicht – die bisherigen müssen exakt in Folge bleiben
    expect(trace.filter((t) => known.has(t))).toEqual(baseline);
    expect(baseline.length).toBe(219);
  });

  it('after-Angaben sind erfüllt, Namen je Phase eindeutig', () => {
    expect(checkStepOrder(manifest.LOAD_STEPS)).toEqual([]);
    expect(checkStepOrder(manifest.REGISTER_STEPS)).toEqual([]);
    expect(checkStepOrder(manifest.START_STEPS)).toEqual([]);
    // belegte Abhängigkeiten stehen im Manifest (F10-Kette, L-Kette)
    const reg = new Map(manifest.REGISTER_STEPS.map((s) => [s.name, s.after ?? []]));
    expect(reg.get('gangwar')).toEqual(['vehicles']); // toEqual statt toContain: der Globals-Proxy täuscht DOM-Klassen vor
    expect(reg.get('laboratories')).toEqual(['places']);
  });

  it('fatal/optional je Ladeschritt wie in main.ts bis 30f2db9 (.catch bei den neun bisherigen + neuen optionalen Schritten, mit unveränderten Texten)', () => {
    const optional = Object.fromEntries(manifest.LOAD_STEPS.filter((s) => s.optional).map((s) => [s.name, s.optional ? s.failMessage : '']));
    expect(JSON.parse(JSON.stringify(optional))).toEqual({
      'duty-time-stale': 'Dienstzeiten: offene Abschnitte nicht geschlossen',
      'org-activity-stale': 'Aktivität: offene Abschnitte nicht geschlossen',
      'service-number-index': 'Prüfung des Dienstnummer-Index fehlgeschlagen',
      laundering: 'Geldwäscher nicht geladen',
      smuggling: 'Schmuggelrouten nicht geladen',
      fence: 'Hehler-Standorte nicht geladen',
      lottery: 'Staatslotterie nicht geladen – Verkauf und Ziehung ruhen',
      calendar: 'Kalender nicht geladen – Termine und Effekte ruhen',
      races: 'Rennstrecken nicht geladen – Rennen ruhen',
      competitions: 'Wettbewerbe: laufendes Turnier nicht geladen',
      // Welle 4 (14.12.2026): neue, bewusst optionale Ladeschritte
      'army-patrol': 'Army-Streifendienst-Freigabe nicht geladen',
      'clothing-packs': 'Kleidungs-Packs nicht gestartet – Reihenfolge prüfen',
      'fence-closure': 'Hehler-Schließungen nicht geladen',
      'community-goal': 'Gemeinschaftsziel nicht geladen – der Takt versucht es erneut',
      // CRASH 15.12.2026: Asservaten-Bestand und Absturzorte
      evidence: 'Beweismittel-Bestand nicht geladen',
      'crash-sites': 'Absturzorte nicht geladen',
      'rank-names': 'Eigene Rangbezeichnungen nicht geladen (eingebaute gelten)', // RANKNAMES 15.12.2026
      'fraction-rank-rights': 'Fraktions-Rangrechte nicht geladen (Vorgaben gelten)', // FRAKRECHTE 16.12.2026
      'admin-ranks-load': 'Adminränge nicht geladen (Grundränge gelten)', // ADMINRANG 17.12.2026
      chiptuning: 'Chip-Tuning-Händler nicht geladen', // CHIPTUNE 19.12.2026
      'weapon-variants': 'Waffen mit Aufsätzen nicht geladen (wirken wie die Basis-Waffe)', // WAFFEN2 19.12.2026
    });
    expect(manifest.LOAD_STEPS.length).toBe(71); // WAFFEN2 weapon-variants + CHIPTUNE chiptuning + ADMINRANG admin-ranks-load + FRAKRECHTE fraction-rank-rights + 58 bis 30f2db9 + army-patrol, fence-closure, community-goal (Welle 4) + lawyer-licenses + org-activity-stale + evidence, crash-sites (CRASH) + rank-names (RANKNAMES) + clothing-packs (CLOTHORDER)
  });
});

describe('Modul-Manifest: Ablauf (core/modules.ts)', () => {
  const db = {} as Queryable;
  const step = (name: string, calls: string[], fail = false): LoadStep => ({
    name,
    load: async () => {
      calls.push(name);
      if (fail) throw new Error(`${name} kaputt`);
    },
  });

  it('Ladeschritte laufen strikt nacheinander in Array-Reihenfolge', async () => {
    const calls: string[] = [];
    let active = 0;
    const slow = (name: string): LoadStep => ({
      name,
      load: async () => {
        active++;
        expect(active).toBe(1);
        await Promise.resolve();
        calls.push(name);
        active--;
      },
    });
    await runLoadSteps([slow('a'), slow('b'), slow('c')], db, { error: () => undefined });
    expect(calls).toEqual(['a', 'b', 'c']);
  });

  it('fataler Fehler bricht ab, nachfolgende Lader laufen nicht', async () => {
    const calls: string[] = [];
    const error = vi.fn();
    await expect(runLoadSteps([step('a', calls), step('b', calls, true), step('c', calls)], db, { error })).rejects.toThrow('b kaputt');
    expect(calls).toEqual(['a', 'b']);
    expect(error).not.toHaveBeenCalled();
  });

  it('optionaler Fehler wird mit failMessage geloggt, der Start läuft weiter', async () => {
    const calls: string[] = [];
    const error = vi.fn();
    const bad: LoadStep = { ...step('b', calls, true), optional: true, failMessage: 'B nicht geladen' };
    await runLoadSteps([step('a', calls), bad, step('c', calls)], db, { error });
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]![0]).toBe('B nicht geladen');
    expect((error.mock.calls[0]![1] as Error).message).toBe('b kaputt');
  });

  it('Registrierung und Startdienste in Array-Reihenfolge; Fehler wirft durch', () => {
    const calls: string[] = [];
    runRegisterSteps([{ name: 'x', register: () => calls.push('x') }, { name: 'y', register: () => calls.push('y') }]);
    runStartSteps([{ name: 'z', start: () => calls.push('z') }]);
    expect(calls).toEqual(['x', 'y', 'z']);
    expect(() =>
      runRegisterSteps([
        {
          name: 'boom',
          register: () => {
            throw new Error('boom');
          },
        },
      ]),
    ).toThrow('boom');
  });

  it('checkStepOrder meldet doppelte Namen, unbekannte und verletzte after-Angaben, sortiert nicht um', () => {
    const steps = [{ name: 'a', after: ['b'] }, { name: 'b' }, { name: 'b' }, { name: 'c', after: ['x'] }];
    expect(checkStepOrder(steps)).toEqual(['Name doppelt: b', 'a steht vor seiner Abhängigkeit b', 'c: after-Eintrag „x“ existiert nicht']);
    expect(steps.map((s) => s.name)).toEqual(['a', 'b', 'b', 'c']);
  });
});

describe('Modul-Manifest: kein vergessenes System', () => {
  /**
   * Exportierte register…/load…-Funktionen ohne jeden Aufrufer im Servercode. Jede Ausnahme braucht einen Grund;
   * ein veralteter Eintrag (Funktion weg oder inzwischen aufgerufen) lässt den Test ebenfalls fehlschlagen.
   */
  const NOT_CALLED_IN_SERVER: Record<string, string> = {
    loadOutfitsFor: 'Test-Zugang zu loadOutfits (tests/wardrobe.test.ts)',
    loadSpindsFor: 'Test-Zugang zu loadSpinds (tests/storage.test.ts)',
    loadProcessBagsForTests: 'Test-Zugang (tests/eco06.test.ts)',
    loadLabBagForTests: 'Test-Zugang (tests/laboratory.test.ts)',
    loadRouteExperienceForTests: 'Test-Zugang zur Berufserfahrung (HOME2, tests/home2.test.ts)',
    loadSkillForTests: 'Test-Zugang zu farming-skill load() – derzeit von keinem Test genutzt (offen, nicht entfernt)',
  };

  function serverFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? serverFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name).replace(/\\/g, '/')] : []));
  }

  it('jede exportierte register…/load…-Funktion steht im Manifest/main.ts oder wird im Servercode aufgerufen', () => {
    const files = serverFiles('src/server');
    const src = new Map(files.map((f) => [f, read(f)]));
    // Code ohne Kommentare, Import-Zeilen und Re-Exporte: ein bloßer Import ist noch kein Aufruf
    const body = new Map(
      files.map((f) => [
        f,
        stripComments(src.get(f)!)
          .replace(/^import[\s\S]*?from\s+'[^']+';?/gm, '')
          .replace(/^export\s*\{[^}]*\}\s*from\s*'[^']+';?/gm, ''),
      ]),
    );
    const exported: { name: string; file: string }[] = [];
    for (const [file, text] of src) {
      for (const m of text.matchAll(/^export (?:async )?function ((?:register|load)[A-Z]\w*)|^export const ((?:register|load)[A-Z]\w*)\s*=/gm)) exported.push({ name: (m[1] ?? m[2])!, file });
    }
    expect(exported.length).toBeGreaterThan(250);

    const uses = (name: string) => {
      const re = new RegExp(`\\b${name}\\b`, 'g');
      let n = 0;
      for (const [file, text] of body) n += (text.match(re) ?? []).length - (exported.some((e) => e.name === name && e.file === file) ? 1 : 0);
      return n;
    };
    const inManifest = new Set([...`${body.get('src/server/main.ts')}\n${body.get('src/server/modules.ts')}`.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]));

    const forgotten = exported.filter((e) => !inManifest.has(e.name) && uses(e.name) === 0 && !(e.name in NOT_CALLED_IN_SERVER)).map((e) => `${e.name} (${e.file})`);
    expect(forgotten).toEqual([]);
    // Ausnahmeliste aktuell halten
    const stale = Object.keys(NOT_CALLED_IN_SERVER).filter((n) => !exported.some((e) => e.name === n) || inManifest.has(n) || uses(n) > 0);
    expect(stale).toEqual([]);
  });
});
