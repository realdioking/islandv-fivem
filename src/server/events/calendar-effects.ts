/**
 * CAL – aktive Kalender-Effekte (13.12.2026, docs/specs/CAL-kalender.md §5).
 *
 * Bewusst ohne Importe: Payday (economy/payday.ts) und die Nebenjobs (economy/jobs.ts, economy/route-jobs.ts) lesen hier
 * nur den aktuell geltenden Faktor, ohne das Kalendermodul (DB, UI, Halloween-Anbindung) zu laden. Gesetzt wird der
 * Zustand ausschließlich vom Kalender-Takt (events/calendar.ts → applyCalendarEffects). Ohne aktiven Effekt gilt 1 –
 * dann verhalten sich Payday und Jobs exakt wie vorher.
 *
 * Überlappung: Der Kalender setzt je Effektart den größten Faktor aller gleichzeitig laufenden Einträge (kein
 * Aufaddieren). Ein persönlicher Doppel-Payday-Gutschein (Item 376) und ein Kalender-Doppel-Payday werden ebenfalls nicht
 * multipliziert: Payday nimmt den größeren der beiden Faktoren.
 */
const state = { payday: 1, job: 1 };

/** Gültigen Faktor erzwingen: endlich, ≥ 1 (ein Effekt kann nie etwas verringern) */
const safe = (v: number): number => (Number.isFinite(v) && v > 1 ? v : 1);

/** Vom Kalender-Takt gesetzt (größter Faktor der laufenden Einträge, bereits auf die Höchstwerte begrenzt) */
export function applyCalendarEffects(next: { payday: number; job: number }): void {
  state.payday = safe(next.payday);
  state.job = safe(next.job);
}

/** Faktor „Doppel-Payday“ aus dem Kalender (1 = kein Effekt) */
export const calendarPaydayFactor = (): number => state.payday;
/** Faktor „Bonus Jobs“ aus dem Kalender auf den Nebenjob-Lohn (1 = kein Effekt) */
export const calendarJobFactor = (): number => state.job;

/** Für Tests und das Zurücksetzen beim Entladen */
export function resetCalendarEffects(): void {
  state.payday = 1;
  state.job = 1;
}
