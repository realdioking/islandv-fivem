/**
 * Gemeinsame Planer-Hilfen der täglichen Betriebsaufgaben (OPS: Wirtschaftsbericht, OPS2: Konsistenz-Check).
 * 14.12.2026 (OPS2) aus ops/economy-report.ts herausgelöst, damit sich die Module nicht gegenseitig importieren;
 * economy-report.ts exportiert sie unverändert weiter.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** Kalendertag (Serverzeit) YYYY-MM-DD */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Fällig, wenn Uhrzeit erreicht und heute noch nicht gelaufen (verpasste Uhrzeit wird am selben Tag nachgeholt) */
export function isDue(now: Date, hour: number, minute: number, lastDay: string | null): boolean {
  if (now.getHours() * 60 + now.getMinutes() < hour * 60 + minute) return false;
  return lastDay !== dayKey(now);
}
