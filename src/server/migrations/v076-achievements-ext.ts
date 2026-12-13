import type { Migration } from '../core/migrations';

/**
 * V076 (13.12.2026, Betreiberwunsch „Errungenschaften auch cool“): Erfolge-Erweiterung (character/achievements.ts,
 * docs/specs/ACH-erfolge-erweiterung.md).
 *
 * - social_profiles.show_achievements: Spieler-Einstellung „Erfolge öffentlich zeigen“ im IslaPic-Profil (Standard an).
 *   Steuert nur das Abzeichen-Feld (Anzahl + letzte drei Titel) in der Profilansicht für andere.
 * Die neuen Erfolge selbst brauchen kein Schema: sie nutzen character_achievements (V053) mit neuen IDs.
 * Rein additiv und wiederholbar (Spalte nur, wenn sie fehlt; Tabelle nur, wenn V074 lief).
 */
const v076: Migration = {
  version: 76,
  name: 'achievements_ext',
  async up(ctx) {
    if (!(await ctx.tableExists('social_profiles'))) {
      ctx.log('social_profiles fehlt (V074 nicht ausgeführt) – show_achievements übersprungen');
      return;
    }
    if (await ctx.addColumnIfMissing('social_profiles', 'show_achievements', "TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Erfolge-Abzeichen im Profil für andere sichtbar'")) {
      ctx.log('social_profiles.show_achievements angelegt (Standard: sichtbar)');
    }
  },
};

export const ACHIEVEMENT_EXT_MIGRATIONS: readonly Migration[] = [v076];
