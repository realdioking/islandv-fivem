import type { Migration } from '../core/migrations';

/** Indizes auf Bestands-Logtabellen (Name, Tabelle, Spalten) – auch in tests/ops2.test.ts geprüft */
export const OPS2_LOG_INDEXES: readonly { index: string; table: string; columns: readonly string[] }[] = [
  // Item-Fluss je Charakter (laptop/support-itemflow.ts) und Dupe-Frühwarnung im Tagesbericht (ops/item-anomalies.ts)
  { index: 'idx_lim_char_time', table: 'log_itemmove', columns: ['charID', 'time'] },
  { index: 'idx_lim_time', table: 'log_itemmove', columns: ['time'] },
  { index: 'idx_lisg_given_time', table: 'log_itemsgiven', columns: ['givenCharacterName', 'time'] },
  { index: 'idx_lisg_char_time', table: 'log_itemsgiven', columns: ['characterName', 'time'] },
  { index: 'idx_lisg_time', table: 'log_itemsgiven', columns: ['time'] },
  { index: 'idx_lid_char_time', table: 'log_itemdelete', columns: ['characterID', 'time'] },
  { index: 'idx_lid_ia_time', table: 'log_itemdelete', columns: ['iA', 'time'] },
  { index: 'idx_liu_char_time', table: 'log_itemuse', columns: ['characterID', 'dateTime'] },
];

/**
 * V090 OPS2 (Betreiberwunsch 14.12.2026, docs/specs/OPS2-betrieb2.md) – rein additiv, keine Bestandsdaten geändert.
 *
 * - consistency_run: Ergebnis je Konsistenz-Prüflauf (nachts, manuell, Bereinigung) als JSON (ops/consistency.ts).
 * - consistency_backup: Sicherung jeder Zeile, die /konsistenz bereinigen löscht (vollständige Zeile als JSON,
 *   Quelltabelle, Prüfung, Lauf, auslösender Account). Wiederherstellen per Hand aus dieser Tabelle möglich.
 * - ops_maintenance: Zustand des Wartungsmodus (eine Zeile, id = 1): Grund, geplanter Beginn, erwartetes Ende.
 *   Der Schalter selbst ist die Einstellung ops.maintenance (server_setting) – beides überlebt einen Neustart.
 * - Indizes auf den Item-Logs für Item-Fluss-Auswertung und Dupe-Frühwarnung (nur, wenn Tabelle und Spalten vorhanden).
 *   Hinweis: CREATE INDEX auf großen Logtabellen dauert beim ersten Start einige Sekunden bis Minuten.
 */
const v090: Migration = {
  version: 90,
  name: 'ops2_consistency_maintenance_itemlog_indexes',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`consistency_run\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`kind\` VARCHAR(8) NOT NULL COMMENT 'nightly (Planer), manual (/konsistenz neu), cleanup (/konsistenz bestätigen)',
      \`started_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`finished_at\` DATETIME NULL DEFAULT NULL,
      \`findings\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Summe gefundener Bezüge (je Prüfung höchstens das Abfragelimit)',
      \`account_id\` INT NULL DEFAULT NULL COMMENT 'auslösendes Teammitglied (NULL = Planer)',
      \`result\` MEDIUMTEXT NOT NULL COMMENT 'Ergebnis je Prüfung (JSON)',
      PRIMARY KEY (\`id\`),
      KEY \`idx_consistency_run_kind\` (\`kind\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`consistency_backup\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`run_id\` INT UNSIGNED NOT NULL COMMENT 'consistency_run.id der Bereinigung',
      \`check_key\` VARCHAR(64) NOT NULL,
      \`source_table\` VARCHAR(64) NOT NULL,
      \`row_data\` MEDIUMTEXT NOT NULL COMMENT 'gelöschte Zeile vollständig (JSON)',
      \`account_id\` INT NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_consistency_backup_run\` (\`run_id\`),
      KEY \`idx_consistency_backup_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`ops_maintenance\` (
      \`id\` TINYINT UNSIGNED NOT NULL COMMENT 'immer 1',
      \`reason\` VARCHAR(160) NOT NULL DEFAULT '',
      \`starts_at\` DATETIME NULL DEFAULT NULL COMMENT 'geplanter Beginn (Countdown-Ende)',
      \`expected_end\` DATETIME NULL DEFAULT NULL COMMENT 'erwartetes Ende (NULL = offen)',
      \`account_id\` INT NULL DEFAULT NULL,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    for (const ix of OPS2_LOG_INDEXES) {
      if (!(await ctx.tableExists(ix.table))) {
        ctx.log(`${ix.table} fehlt – Index ${ix.index} übersprungen`);
        continue;
      }
      let ok = true;
      for (const c of ix.columns) if (!(await ctx.columnExists(ix.table, c))) ok = false;
      if (!ok) {
        ctx.log(`${ix.table}: Spalte fehlt – Index ${ix.index} übersprungen`);
        continue;
      }
      await ctx.db.execute(`CREATE INDEX IF NOT EXISTS \`${ix.index}\` ON \`${ix.table}\` (${ix.columns.map((c) => `\`${c}\``).join(', ')})`);
    }
  },
};

export const OPS2_MIGRATIONS: readonly Migration[] = [v090];
