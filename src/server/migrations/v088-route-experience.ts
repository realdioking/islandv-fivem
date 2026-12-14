import type { Migration } from '../core/migrations';

/** Tabellenname (auch in economy/route-experience.ts und den Tests verwendet) */
export const ROUTE_EXPERIENCE_TABLE = 'character_route_experience';

/**
 * V088 HOME2 (14.12.2026, docs/specs/HOME2-haus-umkleide-besichtigung-berufserfahrung.md): Berufserfahrung der
 * Routenjobs (economy/route-experience.ts). Eine Zeile je Charakter und Routenjob (Trucker 7, Lieferfahrer 8,
 * Busfahrer 9) mit der Zahl gültig abgeschlossener Touren; die Stufe wird daraus mit den Einstellungen berechnet
 * (keine gespeicherte Stufe – Balancing über /settings wirkt sofort und rückwirkend, ADR-022/031).
 * Primärschlüssel (character_id, job_id) für das Upsert beim Speichern und das Laden je Charakter.
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands).
 * Rein additiv (CREATE TABLE IF NOT EXISTS), keine bestehenden Daten berührt – kein Backup nötig.
 */
const v088: Migration = {
  version: 88,
  name: 'route_experience',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`${ROUTE_EXPERIENCE_TABLE}\` (
      \`character_id\` INT NOT NULL,
      \`job_id\` INT NOT NULL COMMENT 'Routenjob: 7 Trucker, 8 Lieferfahrer, 9 Busfahrer',
      \`tours\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'gültig abgeschlossene Touren',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`, \`job_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const ROUTE_EXPERIENCE_MIGRATIONS: readonly Migration[] = [v088];
