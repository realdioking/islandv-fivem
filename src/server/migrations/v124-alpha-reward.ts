import type { Migration } from '../core/migrations';

/**
 * V124 ALPHAREWARD (Betreiber 18.12.2026: Alpha-Belohnung „Geld nach Spieltagen“). Rein additiv: zwei Spalten an
 * `account_alpha` (V117) – wann und wie viel ausgezahlt wurde. `reward_at IS NULL` = noch offen; das bedingte UPDATE
 * darauf ist die Sperre gegen doppelte Auszahlung (economy/starter.ts grantAlphaReward).
 */
const v124: Migration = {
  version: 124,
  name: 'alpha_reward',
  async up(ctx) {
    await ctx.addColumnIfMissing('account_alpha', 'reward_at', "DATETIME NULL DEFAULT NULL COMMENT 'Alpha-Belohnung ausgezahlt am'");
    await ctx.addColumnIfMissing('account_alpha', 'reward_amount', "INT NULL DEFAULT NULL COMMENT 'ausgezahlte Alpha-Belohnung ($)'");
  },
};

export const ALPHA_REWARD_MIGRATIONS: readonly Migration[] = [v124];
