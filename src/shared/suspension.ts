/**
 * Suspendierung von Beamten (Spalte `characters.suspend`, DATETIME „suspendiert bis“) – reine Hilfsfunktionen ohne
 * Server-Abhängigkeiten, damit Dienst-Prüfungen (fraction/core.ts, fraction/civilduty.ts, Admin-Befehle) und die
 * FIB-Verwaltung (fraction/suspension.ts) dieselbe Regel benutzen.
 *
 * Unbefristet (Betreiberwunsch 13.12.2026: „solange nicht in den Dienst“, bis die Suspendierung aufgehoben wird):
 * Das Bestandsmodell kennt nur ein Enddatum. Statt einer zweiten Spalte steht dort der größte DATETIME-Wert
 * 9999-12-31 23:59:59 – alle vorhandenen Prüfungen (`suspend > jetzt`) und Listen der Fraktions-Apps funktionieren damit
 * unverändert; Anzeigen erkennen ihn über `isUnlimitedSuspension` und schreiben „unbefristet“.
 */
export const UNLIMITED_SUSPENSION_YEAR = 9999;
export const unlimitedSuspensionDate = (): Date => new Date(UNLIMITED_SUSPENSION_YEAR, 11, 31, 23, 59, 59);
export const isUnlimitedSuspension = (d: Date): boolean => d.getFullYear() >= UNLIMITED_SUSPENSION_YEAR;

/** Aktive Suspendierung (Enddatum in der Zukunft) */
export const isSuspended = (c: { suspend: Date | null }, now: number = Date.now()): boolean => c.suspend !== null && c.suspend.getTime() > now;

const two = (n: number) => String(n).padStart(2, '0');
/** "dd.MM.yyyy HH:mm" */
export const formatSuspensionDate = (d: Date): string => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

/** „unbefristet“ bzw. „bis dd.MM.yyyy HH:mm Uhr“ – für Sätze wie „Du bist … suspendiert“ */
export const suspensionPhrase = (d: Date): string => (isUnlimitedSuspension(d) ? 'unbefristet' : `bis ${formatSuspensionDate(d)} Uhr`);

/** Meldung beim gesperrten Dienstantritt (Dienst, Spezialdienst, Zivildienst) */
export function suspendedDutyText(suspend: Date, what: 'Dienst' | 'Spezialdienst' | 'Zivildienst'): string {
  const verb = what === 'Dienst' ? 'dich nicht in den Dienst melden' : what === 'Spezialdienst' ? 'keinen Spezialdienst gehen' : 'nicht in den Zivildienst gehen';
  return `Du bist ${suspensionPhrase(suspend)} suspendiert und kannst ${verb}!`;
}
