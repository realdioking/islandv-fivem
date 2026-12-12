import { emitAll } from '../core/events';
import { createLogger } from '../core/logger';
import { every } from '../core/timers';
import { world } from '../core/world';

/**
 * Phase 3 – Feiertage automatisch nach Datum (ROADMAP „Feiertage & Events“).
 * - Ostern: Karfreitag bis Ostermontag nach dem echten Osterdatum. Der Bestand hatte fest 2.–5. April – das war
 *   2021 genau Karfreitag–Ostermontag; in anderen Jahren lag die Eiersuche neben Ostern.
 * - Halloween (31.10.): Wetter „HALLOWEEN“. Das große Halloween-Event (EMP, Zombies) startet weiter nur ein Admin.
 * - Weihnachten (24.–26.12.): Wetter „XMAS“ (Schnee, Spuren im Schnee am Client).
 * Feiertagswetter wird nur gesetzt, solange kein Admin-Event läuft; danach kommt das vorherige Wetter zurück –
 * außer ein Admin hat das Wetter in der Zwischenzeit selbst geändert.
 */
const log = createLogger('holidays');
const CHECK_MS = 10 * 60_000;

/** Ostersonntag (gregorianisch, Algorithmus nach Meeus/Jones/Butcher) */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 86_400_000;

/** Karfreitag bis Ostermontag */
export function isEaster(d: Date): boolean {
  const sunday = dayStart(easterSunday(d.getFullYear()));
  const t = dayStart(d);
  return Math.round((t - sunday) / DAY) >= -2 && Math.round((t - sunday) / DAY) <= 1;
}
export const isHalloweenDay = (d: Date): boolean => d.getMonth() === 9 && d.getDate() === 31;
export const isChristmas = (d: Date): boolean => d.getMonth() === 11 && d.getDate() >= 24 && d.getDate() <= 26;

export function holidayWeather(d: Date): string | null {
  if (isChristmas(d)) return 'XMAS';
  if (isHalloweenDay(d)) return 'HALLOWEEN';
  return null;
}

/** Vom Feiertag gesetztes Wetter und das Wetter davor */
let auto: { weather: string; before: string } | null = null;

export function tickHolidays(now = new Date()): void {
  if (world.eventName) return; // Admin-Event steuert das Wetter selbst
  const want = holidayWeather(now);
  if (want && world.weather !== want) {
    if (auto && world.weather !== auto.weather) auto = null; // Admin hat zwischendurch geändert → das ist der neue Ausgangswert
    if (!auto) auto = { weather: want, before: world.weather };
    auto.weather = want;
    world.weather = want;
    emitAll('player_weather', want);
    log.info(`Feiertagswetter ${want}`);
  } else if (!want && auto) {
    if (world.weather === auto.weather) {
      world.weather = auto.before;
      emitAll('player_weather', auto.before);
      log.info(`Feiertag vorbei, Wetter zurück auf ${auto.before}`);
    }
    auto = null;
  }
}

export function registerHolidays(): void {
  tickHolidays();
  every('holidays', CHECK_MS, () => tickHolidays());
}

/** Für Tests */
export function resetHolidays(): void {
  auto = null;
}
