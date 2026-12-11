/**
 * Globaler Serverzustand aus Bridge/Var.cs, soweit er von mehreren Systemen gelesen wird.
 * Wird nur serverseitig geändert (Admin-Befehle, Wetter-System, Restart-Timer).
 */
export const world = {
  /** true, sobald Datenbank und Migrationen bereit sind. */
  ready: false,
  /** Var.allowConnect – wird vor geplanten Neustarts auf false gesetzt. */
  allowConnect: true,
  /** Var.weather */
  weather: 'EXTRASUNNY',
  /** Var.keypress */
  keypress: true,
  /** Var.eventName (z. B. "halloween") */
  eventName: '',
  /** Var.defconLevel (/defcon) */
  defconLevel: 3,
  /** Var.gwd – Army-Ausbildung (/gwd) */
  gwd: false,
  /** Var.minigame (/event … minigame): u. a. keine Blitzer */
  minigame: false,
};
