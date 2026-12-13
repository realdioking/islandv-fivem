import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Modul der Vue-UI ohne Typdeklaration
import * as H from '../../ui/src/components/hud/funk-hud-logic.js';

/** Funk-HUD-Logik der UI (ui/src/components/hud/funk-hud-logic.js), Betreiberwunsch 13.12.2026 */
type S = { id: number; name: string; talking: boolean; releasedAt: number; color: string; special: boolean };
const T = { hold: 1500, fade: 600 };

describe('Funk-HUD UI-Logik', () => {
  it('liest Nutzlast, prüft Farben und Zeiten, begrenzt die Liste', () => {
    const d = H.parsePayload(JSON.stringify({
      speakers: [
        { id: 1, name: 'A', talking: true, color: '#5aa9ff' },
        { id: 2, name: 'B', talking: false, color: 'red;background:url(x)' },
        { id: 'x', name: 'kaputt' },
      ],
      hud: { hold: 800, fade: -5 },
    }));
    expect(d.speakers.map((s: S) => [s.id, s.talking, s.color])).toEqual([[1, true, '#5aa9ff'], [2, false, '#ffffff']]);
    expect(d.timing).toEqual({ hold: 800, fade: 600 });
    const many = Array.from({ length: 30 }, (_, i) => ({ id: i, name: String(i) }));
    expect(H.parsePayload(JSON.stringify({ speakers: many })).speakers).toHaveLength(H.HARD_MAX);
    // Altform (nur Liste): alle senden
    expect(H.parsePayload(JSON.stringify([{ id: 5, name: 'C' }])).speakers[0].talking).toBe(true);
    expect(H.parsePayload('{kaputt').speakers).toEqual([]);
  });

  it('Aufhören: grau ab dem ersten Moment, dann ausblenden, dann weg – spätere Pakete verlängern nicht', () => {
    const talk = H.mergeSpeakers([], [{ id: 1, name: 'A', talking: true }], 0, T) as S[];
    expect(H.phaseOf(talk[0], 0, T)).toBe('talking');
    const rel = H.mergeSpeakers(talk, [{ id: 1, name: 'A', talking: false }], 1000, T) as S[];
    expect(rel[0]!.releasedAt).toBe(1000);
    expect(H.phaseOf(rel[0], 1000 + 1499, T)).toBe('released');
    expect(H.phaseOf(rel[0], 1000 + 1500, T)).toBe('fading');
    expect(H.phaseOf(rel[0], 1000 + 2100, T)).toBe('gone');
    expect(H.nextChange(rel, 1000, T)).toBe(1500);
    expect(H.nextChange(rel, 2600, T)).toBe(500);
    const again = H.mergeSpeakers(rel, [{ id: 1, name: 'A', talking: false }], 2000, T) as S[];
    expect(again[0]!.releasedAt).toBe(1000);
    expect(H.mergeSpeakers(again, [{ id: 1, name: 'A', talking: false }], 3100, T)).toEqual([]);
    // spricht wieder: zurück auf „sendet“
    expect((H.mergeSpeakers(again, [{ id: 1, name: 'A', talking: true }], 2500, T) as S[])[0]!.releasedAt).toBe(0);
    expect(H.nextChange(talk, 0, T)).toBeNull();
  });

  it('Reihenfolge und Auswahl kommen vom Server (Sendende zuerst, nach Sprechzeit)', () => {
    const list = [{ id: 3, name: 'C', talking: true }, { id: 1, name: 'A', talking: true }, { id: 2, name: 'B', talking: false }];
    const prev = [{ id: 9, name: 'alt', talking: true, releasedAt: 0 }];
    expect((H.mergeSpeakers(prev, list, 0, T) as S[]).map((s) => s.id)).toEqual([3, 1, 2]);
  });
});
