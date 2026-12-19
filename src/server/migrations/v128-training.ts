import type { Migration } from '../core/migrations';

/**
 * V128 TRAIN2 (Betreiber 19.12.2026: Trainingsstand 90–125 in 5er-Schritten, je 3 erfolgreiche Übungen +5, höchstens 3
 * Erhöhungen am Tag, −5 je Tag). Rein additiv, Standardwerte = noch nichts gezählt (kein Backup nötig).
 * Tage als VARCHAR(10) „JJJJ-MM-TT“ (Serverzeitzone), damit der Treiber kein Date-Objekt mit UTC-Versatz liefert.
 */
const v128: Migration = {
  version: 128,
  name: 'character_training_counters',
  async up(ctx) {
    if (!(await ctx.tableExists('characters'))) return;
    await ctx.addColumnIfMissing('characters', 'training_progress', "INT NOT NULL DEFAULT 0 COMMENT 'erfolgreiche Übungen seit der letzten Erhöhung'");
    await ctx.addColumnIfMissing('characters', 'training_gains', "INT NOT NULL DEFAULT 0 COMMENT 'Erhöhungen am Tag training_day'");
    await ctx.addColumnIfMissing('characters', 'training_day', "VARCHAR(10) NULL DEFAULT NULL COMMENT 'Tag des Erhöhungszählers'");
    await ctx.addColumnIfMissing('characters', 'training_decay_day', "VARCHAR(10) NULL DEFAULT NULL COMMENT 'Tag des letzten Tagesabbaus'");
  },
};

export const TRAINING_MIGRATIONS: readonly Migration[] = [v128];
