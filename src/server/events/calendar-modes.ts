import { isHalloweenScheduled, startHalloween, stopHalloween } from './halloween';

/**
 * CAL – Event-Modi für den Kalender-Effekt „Event-Modus“ (13.12.2026, docs/specs/CAL-kalender.md §5.3).
 *
 * Nur vorhandene Event-Namen (world.eventName) mit eigener Start-/Stopp-Logik: derzeit ausschließlich „halloween“
 * (events/halloween.ts – EMP, Giftzone, Zombies, Purge-Waffe). Ein bloßes Setzen von world.eventName wäre unsicher:
 * Fahrzeuge, Handy-Netz und Tod verhalten sich dann wie im Halloween-Event, ohne dass dessen Ablauf (Durchsagen,
 * Zone, Rücksetzen) läuft. Deshalb startet und stoppt der Kalender das Event über dieselben Funktionen wie `/event`.
 * Weitere Modi (z. B. ein Weihnachts-Event) kommen hier hinzu, sobald es ein entsprechendes Event-Skript gibt.
 */
export interface CalendarEventMode {
  label: string;
  /** läuft das Event (oder sein Vorlauf) bereits? */
  running(): boolean;
  /** starten; false = lief schon */
  start(): boolean;
  stop(): void;
}

export const CALENDAR_EVENT_MODES: Readonly<Record<string, CalendarEventMode>> = {
  halloween: { label: 'Halloween (EMP, Zombies, Giftzone)', running: isHalloweenScheduled, start: startHalloween, stop: stopHalloween },
};
