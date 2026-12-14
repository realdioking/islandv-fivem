import type { Migration } from '../core/migrations';
import { allRights, defaultMinRank, MAX_RANK, type RightDef } from '../core/rights';

/** Tabellen (auch in Tests geprüft) */
export const MIN_RANK_TABLE = 'admin_right_min_rank';
export const TEAM_MUTE_TABLE = 'voice_team_mute';

export interface LegacyRankRight {
  rank: number;
  right_key: string;
  allowed: number;
}
export interface MinRankConversion {
  key: string;
  /** neuer Mindestrang (1–7, 8 = niemand außer Projektleiter) */
  minRank: number;
  /** Ränge 1–7, die das Recht durch die Umstellung NEU bekommen (vorher per Häkchen entzogen) */
  gained: number[];
  /** false: Mindestrang = Standard (keine Zeile nötig), nur Lücken geschlossen – steht nur im Protokoll */
  store: boolean;
}

/**
 * RIGHTS (Welle 4, 14.12.2026): alte Häkchen je Rang → Mindestrang je Recht.
 *
 * Für jedes Recht mit alten Einträgen wird der heutige Zustand je Rang 1–7 ermittelt (Häkchen aus `admin_rank_rights`,
 * sonst Standard). Mindestrang = niedrigster Rang, der das Recht heute hat; hat es kein Rang 1–7 → 8 („niemand“).
 * Höhere Ränge, denen das Recht heute per Häkchen entzogen war, bekommen es dadurch dazu – genau das ist der
 * Betreiberwunsch („Wenn ein gewisser Adminrang es kann, können es automatisch alle höheren“); sie stehen in `gained`.
 * Gespeichert wird nur, wenn der Mindestrang vom Standard abweicht (`store`; die neue Tabelle speichert nur Abweichungen).
 * Unbekannte Schlüssel (Recht nicht mehr angemeldet) werden übergangen – auch bisher waren sie wirkungslos.
 */
export function convertLegacyRankRights(rows: readonly LegacyRankRight[], defs: readonly RightDef[]): { conversions: MinRankConversion[]; unknown: string[] } {
  const byKey = new Map<string, Map<number, boolean>>();
  for (const r of rows) {
    const rank = Number(r.rank);
    if (!Number.isInteger(rank) || rank < 1 || rank >= MAX_RANK) continue;
    const key = String(r.right_key);
    if (!byKey.has(key)) byKey.set(key, new Map());
    byKey.get(key)!.set(rank, Number(r.allowed) === 1);
  }
  const defByKey = new Map(defs.map((d) => [d.key, d]));
  const conversions: MinRankConversion[] = [];
  const unknown: string[] = [];
  for (const [key, ticks] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const def = defByKey.get(key);
    if (!def) {
      unknown.push(key);
      continue;
    }
    const std = defaultMinRank(def);
    const today = (rank: number): boolean => ticks.get(rank) ?? rank >= std;
    let minRank = MAX_RANK;
    for (let r = 1; r < MAX_RANK; r++) {
      if (today(r)) {
        minRank = r;
        break;
      }
    }
    const gained: number[] = [];
    for (let r = minRank; r < MAX_RANK; r++) if (!today(r)) gained.push(r);
    if (minRank !== std || gained.length) conversions.push({ key, minRank, gained, store: minRank !== std });
  }
  return { conversions, unknown };
}

/**
 * V085 RIGHTS + Team-Mute (Welle 4, 14.12.2026).
 *
 * 1. `admin_right_min_rank`: Mindestrang je Recht (nur Abweichungen vom Standard). Bestehende Häkchen aus
 *    `admin_rank_rights` werden mit `convertLegacyRankRights` überführt (INSERT IGNORE – eine spätere Einstellung im Panel
 *    wird bei erneutem Lauf nicht überschrieben). `admin_rank_rights` bleibt unverändert als Sicherung stehen (Backup-Regel:
 *    nichts gelöscht, nichts überschrieben); der Server liest sie nicht mehr.
 *    Der Rechtekatalog entsteht beim Laden der Module (defineRights); main.ts lädt das Modul-Manifest vor runMigrations,
 *    die Standards sind hier also bekannt.
 * 2. `voice_team_mute`: Team-Stummschaltung je ACCOUNT (Charakterwechsel hebt sie nicht auf) mit Ablaufzeit, Grund,
 *    Admin (+ Rang zum Zeitpunkt), Aufhebung (wer/wann). Aktive Mutes: lifted_at IS NULL AND expires_at > NOW().
 *    Einträge bleiben nach Ablauf/Aufhebung als Verlauf erhalten.
 * Rein additiv, wiederholbar (IF NOT EXISTS / INSERT IGNORE).
 */
const v085: Migration = {
  version: 85,
  name: 'rights_min_rank_team_mute',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`${MIN_RANK_TABLE}\` (
      \`right_key\` VARCHAR(64) NOT NULL,
      \`min_rank\` TINYINT NOT NULL COMMENT '1–7, 8 = niemand außer Projektleiter',
      \`changed_by\` INT NULL DEFAULT NULL COMMENT 'Account (NULL = Migration V085)',
      \`changed_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`right_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`${TEAM_MUTE_TABLE}\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`account_id\` INT NOT NULL,
      \`admin_account\` INT NULL DEFAULT NULL,
      \`admin_rank\` TINYINT NOT NULL DEFAULT 0,
      \`reason\` VARCHAR(255) NOT NULL,
      \`minutes\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`lifted_by\` INT NULL DEFAULT NULL,
      \`lifted_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_voice_team_mute_active\` (\`account_id\`, \`lifted_at\`, \`expires_at\`),
      KEY \`idx_voice_team_mute_expires\` (\`lifted_at\`, \`expires_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);

    if (!(await ctx.tableExists('admin_rank_rights'))) {
      ctx.log('admin_rank_rights fehlt – keine alten Häkchen zu überführen');
      return;
    }
    const rows = await ctx.db.query<LegacyRankRight & Record<string, unknown>>('SELECT `rank`, `right_key`, `allowed` FROM `admin_rank_rights`');
    const { conversions, unknown } = convertLegacyRankRights(rows, allRights());
    for (const c of conversions) {
      if (c.store)
        await ctx.db.execute(`INSERT IGNORE INTO \`${MIN_RANK_TABLE}\` (\`right_key\`, \`min_rank\`, \`changed_by\`) VALUES (?, ?, NULL)`, [c.key, c.minRank]);
      ctx.log(`${c.key}: Mindestrang ${c.minRank}${c.gained.length ? ` (bekommen neu: Rang ${c.gained.join(', ')})` : ''}`);
    }
    if (unknown.length) ctx.log(`Nicht mehr angemeldete Rechte übergangen (wirkungslos): ${unknown.join(', ')}`);
    ctx.log(`${rows.length} alte Häkchen geprüft, ${conversions.filter((c) => c.store).length} abweichende Mindestränge gespeichert; admin_rank_rights bleibt als Sicherung erhalten`);
  },
};

export const RIGHTS_MIN_RANK_MIGRATIONS: readonly Migration[] = [v085];
