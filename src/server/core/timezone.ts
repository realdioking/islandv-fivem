/**
 * TZ 17.12.2026 (Betreiberentscheidung „lieber im Code lösen“): Der VPS läuft auf UTC – alle festen Uhrzeiten (Primetime,
 * Neustarts 12:00/02:00, Ladenöffnungszeiten, Payday, Lotto, Wettbewerbe, Log-/Backup-Zeiten) lagen dadurch im Winter eine
 * Stunde hinter der deutschen Zeit. Der Server rechnet jetzt in der Zeitzone aus der Convar `islandv_timezone`
 * (Standard Europe/Berlin, Sommer-/Winterzeit automatisch), unabhängig von der Systemzeitzone.
 *
 * - `process.env.TZ` wird gesetzt, bevor ein anderes Modul geladen wird (erster Import in main.ts). Node übernimmt die
 *   Änderung sofort für alle `Date`-Berechnungen.
 * - Die Datenbank-Sitzung bekommt denselben Versatz (`SET time_zone`, core/db.ts), damit `NOW()`/`CURDATE()` in SQL und
 *   Zeiten aus Node zusammenpassen. Ungültiger Zonenname → Warnung, Systemzeitzone bleibt.
 * - Einmaliger Effekt: DATETIME-Werte, die bisher in UTC geschrieben wurden (z. B. Bann-Ende), gelten ab jetzt als deutsche
 *   Zeit, also eine Stunde früher.
 */
export const DEFAULT_TIMEZONE = 'Europe/Berlin';

/** true, wenn Intl den Zonennamen kennt */
export function isValidTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('de-DE', { timeZone: zone });
    return zone.length > 0;
  } catch {
    return false;
  }
}

let applied: { zone: string; ok: boolean } | null = null;

/** Setzt die Zeitzone des Serverprozesses aus der Convar; liefert die wirksame Zone und ob sie gültig war. */
export function applyTimezone(get: (name: string, fallback: string) => string = GetConvar): { zone: string; ok: boolean } {
  const zone = (get('islandv_timezone', DEFAULT_TIMEZONE) || DEFAULT_TIMEZONE).trim();
  if (!isValidTimezone(zone)) {
    applied = { zone, ok: false };
    return applied;
  }
  process.env.TZ = zone;
  applied = { zone, ok: true };
  return applied;
}

/** Ergebnis von applyTimezone (für die Startmeldung) */
export const appliedTimezone = (): { zone: string; ok: boolean } | null => applied;

/** MySQL-Versatz der Prozesszeitzone zum Zeitpunkt d, z. B. „+01:00“ (Winter) bzw. „+02:00“ (Sommer) */
export function sqlOffset(d: Date = new Date()): string {
  const min = -d.getTimezoneOffset();
  const sign = min >= 0 ? '+' : '-';
  const abs = Math.abs(min);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}
