import { db, type Queryable } from '../core/db';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

/**
 * DOJ – Speicher der gültigen Anwaltszulassungen je characterId (14.12.2026, Betreiberwunsch „Anwalt unter Lizenzen“).
 *
 * Das Lizenzen-Dokument (interaction/documents.ts licensesJson) und die Akte (laptop/akte.ts buildDetail) zeigen die
 * Anwaltszulassung wie die übrigen Lizenzen. licensesJson ist synchron, deshalb liegt der Stand hier im Speicher:
 * - Start: loadLawyerLicenses() lädt alle gültigen Zulassungen (nicht entzogen, nicht abgelaufen) aus
 *   `justice_lawyer_licenses` (Eintrag in modules.ts).
 * - Erteilen/Entziehen (justice/lawyers.ts) aktualisieren den Speicher; jede DB-Abfrage der gültigen Zulassung
 *   (activeLicenseOf) gleicht ihn zusätzlich ab.
 * - Ablauf: wird beim Lesen über expiresAt geprüft (kein Tick); abgelaufene Einträge werden dabei entfernt.
 */
export interface CachedLawyerLicense {
  /** Zulassungs-ID (`justice_lawyer_licenses`.`id`) */
  id: number;
  /** Zulassungsnummer, z. B. SA-00003 */
  number: string;
  /** null = unbefristet */
  expiresAt: Date | null;
}

export const licenseNumber = (id: number): string => `SA-${String(id).padStart(5, '0')}`;

const cache = new Map<number, CachedLawyerLicense>();

/** Gültige Zulassung merken (ersetzt eine ältere des Charakters) */
export function rememberLawyerLicense(characterId: number, id: number, expiresAt: Date | null): void {
  if (!Number.isInteger(characterId) || !Number.isInteger(id)) return;
  cache.set(characterId, { id, number: licenseNumber(id), expiresAt });
}

/** Zulassung vergessen; mit licenseId nur, wenn der gemerkte Eintrag genau diese Zulassung ist */
export function forgetLawyerLicense(characterId: number, licenseId?: number): void {
  const cur = cache.get(characterId);
  if (cur && (licenseId === undefined || cur.id === licenseId)) cache.delete(characterId);
}

/** Gültige Zulassung des Charakters oder null (Ablauf wird hier geprüft) */
export function cachedLawyerLicense(characterId: number, now = new Date()): CachedLawyerLicense | null {
  const cur = cache.get(characterId);
  if (!cur) return null;
  if (cur.expiresAt && cur.expiresAt <= now) {
    cache.delete(characterId);
    return null;
  }
  return cur;
}

/** Ablaufdatum „14.01.2027“ (mit Uhrzeit: „14.01.2027 18:30“) bzw. null = unbefristet */
export function lawyerExpiry(lic: CachedLawyerLicense, withTime = false): string | null {
  return lic.expiresAt ? formatGermanDateTime(lic.expiresAt).slice(0, withTime ? 16 : 10) : null;
}

/** Anzeige der Gültigkeit: „bis 14.01.2027“ (mit Uhrzeit: „bis 14.01.2027 18:30“) bzw. „unbefristet“ */
export function lawyerValidity(lic: CachedLawyerLicense, withTime = false): string {
  const until = lawyerExpiry(lic, withTime);
  return until ? `bis ${until}` : 'unbefristet';
}

/** Start: alle gültigen Zulassungen laden; liefert die Anzahl */
export async function loadLawyerLicenses(q: Queryable = db()): Promise<number> {
  const rows = await q.query(
    'SELECT `id`, `character_id`, `expires_at` FROM `justice_lawyer_licenses` WHERE `revoked_at` IS NULL AND (`expires_at` IS NULL OR `expires_at` > NOW()) ORDER BY `id`',
  );
  cache.clear();
  // aufsteigend nach id: bei (unerwartet) mehreren gültigen Zulassungen gewinnt die neueste – wie activeLicenseOf
  for (const r of rows) rememberLawyerLicense(Number(r.character_id), Number(r.id), parseDbDate(r.expires_at));
  return cache.size;
}

/** Für Tests */
export function resetLawyerLicenseCache(): void {
  cache.clear();
}
