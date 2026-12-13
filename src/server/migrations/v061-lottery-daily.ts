import type { Migration } from '../core/migrations';

/**
 * V061 (13.12.2026, Betreiberwunsch tägliche Ziehung um 20 Uhr ohne Gewinnernamen): Staatslotterie (economy/lottery.ts).
 *
 * - lottery_draws.winner_notified: Der Gewinner wird nicht mehr öffentlich genannt, sondern persönlich benachrichtigt.
 *   Ist er bei der Ziehung offline, geschieht das beim nächsten Einloggen; die Spalte merkt sich, ob die Meldung schon
 *   zugestellt wurde (0 = ausstehend). Standard 1, damit bestehende Ziehungen (vor V061) keine nachträgliche Meldung
 *   auslösen; die Ziehung setzt für eine Ziehung mit Gewinner 0. Die Abfrage beim Einloggen nutzt den vorhandenen Index
 *   `idx_lottery_draws_winner` (winner_character_id).
 * Rein additiv, keine Bestandsdaten geändert.
 */
const v061: Migration = {
  version: 61,
  name: 'lottery_winner_notified',
  async up(ctx) {
    await ctx.addColumnIfMissing(
      'lottery_draws',
      'winner_notified',
      "TINYINT(1) NOT NULL DEFAULT 1 COMMENT '0 = Gewinner noch nicht persönlich benachrichtigt (offline gewonnen)'",
    );
  },
};

export const LOTTERY_DAILY_MIGRATIONS: readonly Migration[] = [v061];
