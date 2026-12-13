import type { Migration, MigrationContext } from '../core/migrations';
import { ident } from '../core/migrations';
import type { SqlParam } from '../core/db';
import { isArchiveTable } from './v036-db05';

/**
 * Migrationen V041–V043 (Betreiber-Entscheidungen 12.12.2026). Grundsatz wie in allen Migrationen: nichts löschen,
 * nur Werte ändern, die nachweislich falsch sind, mehrfach ausführbar (jede Änderung prüft vorher den Ist-Zustand).
 * Alle drei ändern Bestandsdaten bzw. Schlüssel und laufen deshalb nach einem vollständigen Backup (backupFirst).
 */

const PK_EXISTS_SQL =
  "SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_TYPE = 'PRIMARY KEY' LIMIT 1";

/* ---------------------------------------------------------------------------------------------------------------
 * V041 – Fort Zancudo komplett zur Army (7), Fortsetzung von V039 (Garagen).
 * Live 12.12.2026 noch DOJ (6): Türen 700–703 (doors.fraction_id), Umkleide 69 (cloth_change.fracID),
 * Ausrüstung 29 (fraction_interaction.fractionID), Jumppoint 19 „Fort Zancudo Marshals“ (jumppoint.fractionID).
 * Alle vier Spalten sind eine einzelne Fraktions-ID (keine Liste): world/doors.ts canOpen (fractionId ≠ 0 → nur diese
 * Fraktion), world/places.ts (Jumppoint nur für j.fractionId), appearance/clothes.ts (Umkleide nur für fracId),
 * fraction/core.ts (Ausrüstungspunkt je fractionID) → ersetzen statt ergänzen.
 * Auswahl über den Namen (LIKE '%Zancudo%') und nur solange der Wert noch 6 ist; Einträge mit „DOJ“ im Namen bleiben
 * (z. B. Jumppoint 22 „DOJ Rettungsbunker Fort“ – führt vom DOJ-Bunker nach Zancudo, Entscheidung Betreiber).
 * Die Jumppoint-Beschreibung „Fort Zancudo Marshals“ wird im Spiel nicht angezeigt (places.ts liest sie nicht) und
 * bleibt deshalb unverändert. Hinweis: cloth_change.fracID hat im Dump einen Fremdschlüssel auf clothitem(id)
 * (Altlast) – clothitem 7 existiert live; fehlt sie, scheitert nur diese Tabelle und wird gemeldet.
 * ------------------------------------------------------------------------------------------------------------- */
export const ZANCUDO_TARGETS: readonly { table: string; name: string; fraction: string }[] = [
  { table: 'doors', name: 'name', fraction: 'fraction_id' },
  { table: 'cloth_change', name: 'Name', fraction: 'fracID' },
  { table: 'fraction_interaction', name: 'name', fraction: 'fractionID' },
  { table: 'jumppoint', name: 'description', fraction: 'fractionID' },
];
export const zancudoWhere = (t: { name: string; fraction: string }) =>
  `${ident(t.name)} LIKE '%Zancudo%' AND ${ident(t.name)} NOT LIKE '%DOJ%' AND ${ident(t.fraction)} = 6`;
const v041: Migration = {
  version: 41,
  name: 'zancudo_army_world',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('fraction'))) return;
    if ((await ctx.db.query('SELECT 1 FROM `fraction` WHERE `id` = 7 LIMIT 1')).length === 0) return;
    for (const t of ZANCUDO_TARGETS) {
      if (!(await ctx.tableExists(t.table)) || !(await ctx.columnExists(t.table, t.name)) || !(await ctx.columnExists(t.table, t.fraction))) continue;
      const ids = (await ctx.db.query<{ id: number }>(`SELECT \`id\` FROM ${ident(t.table)} WHERE ${zancudoWhere(t)} ORDER BY \`id\``)).map((r) => Number(r.id));
      if (ids.length === 0) continue;
      try {
        const r = await ctx.db.execute(`UPDATE ${ident(t.table)} SET ${ident(t.fraction)} = 7 WHERE ${zancudoWhere(t)}`);
        ctx.log(`${t.table}: ${r.affectedRows} Fort-Zancudo-Einträge DOJ → Army (IDs ${ids.join(', ')})`);
      } catch (e) {
        ctx.log(`FEHLER ${t.table}: Fort Zancudo nicht umgestellt (${e instanceof Error ? e.message : String(e)})`);
      }
    }
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V042 – Primärschlüssel für die zwei Tabellen, die V036 auslassen musste.
 * acp_questions: 26 Zeilen, `id` = Fragebogen (1–5, je 5–6 Zeilen), `qid` = Frage im Bogen (1–6); (id, qid) ist live
 *   eindeutig, qid nie NULL → PRIMARY KEY (id, qid), qid NOT NULL DEFAULT 0 (Spalten bleiben gleich, der Port liest die
 *   Tabelle nicht – Bestand: nur ACP). Gibt es doch NULL/Duplikate, kommt stattdessen eine neue Spalte `rowId`
 *   AUTO_INCREMENT als Schlüssel (nichts wird gelöscht).
 * server_informations: live leer. Bestand (SaveThreads.cs) schreibt nur `UPDATE … WHERE id = <Stunde 0–23>` bzw.
 *   `id = 25` (Live-Spieler) – deshalb kein AUTO_INCREMENT (id 0 muss gültig bleiben). Zeilen mit id NULL bekommen
 *   neue IDs oberhalb von max(id, 25), dann id NOT NULL + PRIMARY KEY. Bei doppelten IDs: auslassen und melden.
 * ------------------------------------------------------------------------------------------------------------- */
export const ACP_STATE_SQL = 'SELECT SUM(`qid` IS NULL) AS nq, COUNT(*) - COUNT(DISTINCT `id`, `qid`) AS dup FROM `acp_questions`';
export const ACP_PK_SQL = 'ALTER TABLE `acp_questions` MODIFY COLUMN `qid` INT(11) NOT NULL DEFAULT 0, ADD PRIMARY KEY (`id`, `qid`)';
export const ACP_ROWID_SQL = 'ALTER TABLE `acp_questions` ADD COLUMN `rowId` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST';
export const SI_STATE_SQL = 'SELECT SUM(`id` IS NULL) AS nn, COUNT(`id`) - COUNT(DISTINCT `id`) AS dup, GREATEST(COALESCE(MAX(`id`), 0), 25) AS top FROM `server_informations`';
export const SI_FILL_SQL = 'UPDATE `server_informations` SET `id` = ? WHERE `id` IS NULL LIMIT 1';
export const SI_PK_SQL = 'ALTER TABLE `server_informations` MODIFY COLUMN `id` INT(11) NOT NULL, ADD PRIMARY KEY (`id`)';
const hasPk = async (ctx: MigrationContext, table: string) => (await ctx.db.query(PK_EXISTS_SQL, [table])).length > 0;
const v042: Migration = {
  version: 42,
  name: 'acp_questions_server_informations_pk',
  backupFirst: true,
  async up(ctx) {
    if ((await ctx.tableExists('acp_questions')) && (await ctx.columnExists('acp_questions', 'qid')) && !(await hasPk(ctx, 'acp_questions'))) {
      const s = (await ctx.db.query<{ nq: unknown; dup: unknown }>(ACP_STATE_SQL))[0];
      if (Number(s?.nq ?? 0) === 0 && Number(s?.dup ?? 0) === 0) {
        await ctx.db.execute(ACP_PK_SQL);
        ctx.log('acp_questions: PRIMARY KEY (id, qid)');
      } else {
        await ctx.db.execute(ACP_ROWID_SQL);
        ctx.log(`acp_questions: (id, qid) nicht eindeutig (${Number(s?.nq ?? 0)} qid NULL, ${Number(s?.dup ?? 0)} doppelt) – neue Spalte rowId als PRIMARY KEY`);
      }
    }
    if ((await ctx.tableExists('server_informations')) && (await ctx.columnExists('server_informations', 'id')) && !(await hasPk(ctx, 'server_informations'))) {
      const s = (await ctx.db.query<{ nn: unknown; dup: unknown; top: unknown }>(SI_STATE_SQL))[0];
      if (Number(s?.dup ?? 0) > 0) {
        ctx.log(`server_informations: ${Number(s?.dup)} doppelte IDs – kein Primärschlüssel gesetzt (manuell prüfen)`);
        return;
      }
      const nulls = Number(s?.nn ?? 0);
      let next = Number(s?.top ?? 25) + 1;
      for (let i = 0; i < nulls; i++) await ctx.db.execute(SI_FILL_SQL, [next++]);
      await ctx.db.execute(SI_PK_SQL);
      ctx.log(`server_informations: ${nulls} fehlende IDs vergeben, PRIMARY KEY (id)`);
    }
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V043 – Kaputte Umlaute (Mojibake) reparieren.
 * Ursache: UTF-8-Bytes wurden als Windows-1252 gelesen und erneut als UTF-8 gespeichert („Gärtner“ → „GÃ¤rtner“),
 * teils zweimal („wÃƒÂ¤hrend“). MariaDBs `latin1` ist cp1252 (live geprüft: ƒ€„“–Ÿ → 83 80 84 93 96 9F).
 * Statt CONVERT(… USING latin1) auf die ganze Spalte wird jede Fundstelle einzeln repariert (repairMojibake):
 * nur Folgen „Startzeichen + Folgezeichen“, die als cp1252-Bytes gültiges UTF-8 ergeben, werden ersetzt. So bleiben
 * echte Umlaute, Emojis und andere Zeichen im selben Text unangetastet (CONVERT würde sie zu „?“ machen bzw. den
 * ganzen Wert ungültig), und doppelt kaputte Werte werden in mehreren Durchgängen (max. 3) repariert.
 * Erfasst: alle char/varchar/text-Spalten aller Tabellen außer Archivkopien (backup_…, …_legacy, …_merged) und der
 * Migrationstabelle, auch Spieler-Freitexte – aber nur Werte mit Muster-Treffer. Vorauswahl per REGEXP in SQL,
 * Prüfung/Reparatur in TypeScript, Schreiben je Zeile über den Primärschlüssel mit dem alten Wert als Bedingung
 * (ohne Primärschlüssel: alle Zeilen mit genau diesem Wert). Läuft nach V037 (utf8mb4), Fehler je Zeile (z. B.
 * eindeutiger Index) werden gezählt und gemeldet, die übrigen laufen weiter.
 * ------------------------------------------------------------------------------------------------------------- */
/** cp1252-Zeichen der Bytes 0x80–0x9F (ohne die fünf undefinierten, die MariaDB als U+0081 … durchreicht) */
const CP1252_HIGH: ReadonlyMap<number, number> = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);
const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, '0');
/** Zeichenklasse „UTF-8-Folgebyte (0x80–0xBF) als cp1252/latin1 gelesen“ */
const CONT_JS = `[\\u0080-\\u00BF${[...CP1252_HIGH.keys()].map((c) => `\\u${hex(c)}`).join('')}]`;
const CONT_SQL = `[\\x{80}-\\x{BF}${[...CP1252_HIGH.keys()].map((c) => `\\x{${hex(c)}}`).join('')}]`;
/** Startbyte 2 Byte (Â–ß = C2–DF) + 1, 3 Byte (à–ï = E0–EF) + 2, 4 Byte (ð–ô = F0–F4) + 3 Folgezeichen */
const MOJIBAKE_JS = new RegExp(`[\\u00C2-\\u00DF]${CONT_JS}|[\\u00E0-\\u00EF]${CONT_JS}{2}|[\\u00F0-\\u00F4]${CONT_JS}{3}`, 'g');
/** Vorauswahl in SQL (MariaDB PCRE, Spalte als utf8mb4_bin): Startzeichen + mindestens ein Folgezeichen */
export const MOJIBAKE_SQL_PATTERN = `[\\x{C2}-\\x{F4}]${CONT_SQL}`;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

function decodeSequence(seq: string): string {
  const bytes: number[] = [];
  for (const ch of seq) {
    const cp = ch.codePointAt(0)!;
    const b = cp <= 0xff ? cp : CP1252_HIGH.get(cp);
    if (b === undefined) return seq;
    bytes.push(b);
  }
  try {
    return UTF8.decode(Uint8Array.from(bytes)); // fatal: ungültiges/überlanges UTF-8 → Fehler → unverändert
  } catch {
    return seq;
  }
}
/** Repariert Mojibake-Folgen in einem Text (bis zu 3 Durchgänge für doppelt kaputte Werte); sonst unverändert. */
export function repairMojibake(value: string): string {
  let s = value;
  for (let pass = 0; pass < 3; pass++) {
    const next = s.replace(MOJIBAKE_JS, decodeSequence);
    if (next === s) break;
    s = next;
  }
  return s;
}

export const TEXT_COLUMNS_SQL =
  'SELECT c.TABLE_NAME AS t, c.COLUMN_NAME AS c FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME ' +
  "WHERE c.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE' AND c.DATA_TYPE IN ('char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext') " +
  "AND c.CHARACTER_SET_NAME IS NOT NULL AND c.EXTRA NOT LIKE '%GENERATED%' ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION";
export const PK_COLUMNS_SQL =
  "SELECT COLUMN_NAME AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = 'PRIMARY' ORDER BY SEQ_IN_INDEX";
const SKIP_TABLES = new Set(['islandv_schema_migrations']);
export const mojibakeCandidatesSql = (table: string, column: string, pk: readonly string[]) =>
  `SELECT ${[...pk.map((k, i) => `${ident(k)} AS \`k${i}\``), `${ident(column)} AS \`v\``].join(', ')} FROM ${ident(table)} ` +
  `WHERE CONVERT(${ident(column)} USING utf8mb4) COLLATE utf8mb4_bin REGEXP ?`;

export interface MojibakeColumnResult {
  table: string;
  column: string;
  candidates: number;
  fixed: number;
  failed: number;
  examples: [before: string, after: string][];
}
/** Repariert eine Spalte; `dryRun` nur zählen (für den Trockenlauf). */
export async function repairColumn(ctx: MigrationContext, table: string, column: string, dryRun = false): Promise<MojibakeColumnResult> {
  const pk = (await ctx.db.query<{ c: string }>(PK_COLUMNS_SQL, [table])).map((r) => String(r.c));
  const rows = await ctx.db.query<Record<string, unknown>>(mojibakeCandidatesSql(table, column, pk), [MOJIBAKE_SQL_PATTERN]);
  const res: MojibakeColumnResult = { table, column, candidates: rows.length, fixed: 0, failed: 0, examples: [] };
  const doneValues = new Set<string>();
  for (const r of rows) {
    const before = typeof r.v === 'string' ? r.v : Buffer.isBuffer(r.v) ? r.v.toString('utf8') : null;
    if (before === null) continue;
    const after = repairMojibake(before);
    if (after === before) continue;
    if (res.examples.length < 3) res.examples.push([before, after]);
    if (dryRun) {
      res.fixed++;
      continue;
    }
    try {
      if (pk.length > 0) {
        const where = pk.map((k) => `${ident(k)} = ?`).join(' AND ');
        const keys = pk.map((_, i) => r[`k${i}`] as SqlParam);
        const u = await ctx.db.execute(`UPDATE ${ident(table)} SET ${ident(column)} = ? WHERE ${where} AND ${ident(column)} = ? COLLATE utf8mb4_bin`, [after, ...keys, before]);
        res.fixed += u.affectedRows;
      } else {
        if (doneValues.has(before)) continue;
        doneValues.add(before);
        const u = await ctx.db.execute(`UPDATE ${ident(table)} SET ${ident(column)} = ? WHERE ${ident(column)} = ? COLLATE utf8mb4_bin`, [after, before]);
        res.fixed += u.affectedRows;
      }
    } catch {
      res.failed++;
    }
  }
  return res;
}
export async function mojibakeColumns(ctx: MigrationContext): Promise<{ t: string; c: string }[]> {
  return (await ctx.db.query<{ t: string; c: string }>(TEXT_COLUMNS_SQL))
    .map((r) => ({ t: String(r.t), c: String(r.c) }))
    .filter((r) => !isArchiveTable(r.t) && !SKIP_TABLES.has(r.t));
}
const v043: Migration = {
  version: 43,
  name: 'repair_mojibake',
  backupFirst: true,
  async up(ctx) {
    let total = 0;
    let failed = 0;
    for (const { t, c } of await mojibakeColumns(ctx)) {
      let r: MojibakeColumnResult;
      try {
        r = await repairColumn(ctx, t, c);
      } catch (e) {
        ctx.log(`FEHLER Umlaute ${t}.${c}: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      if (r.fixed === 0 && r.failed === 0) continue;
      total += r.fixed;
      failed += r.failed;
      ctx.log(`Umlaute ${t}.${c}: ${r.fixed} Zeilen repariert${r.failed ? `, ${r.failed} fehlgeschlagen` : ''}`);
    }
    ctx.log(`Umlaute: ${total} Werte repariert${failed ? `, FEHLER: ${failed} nicht geschrieben (z. B. eindeutiger Index) – bitte prüfen` : ''}`);
  },
};

/* V045 – Jumppoint 22 „DOJ Rettungsbunker Fort“ zur Army (Betreiber 13.12.2026; V041 hatte ihn bewusst ausgelassen).
 * Einzelne Fraktions-ID (world/places.ts), kein Gegenstück-Eintrag (live geprüft). Nur solange noch DOJ (6) und die
 * Army (7) existiert; Beschreibung (im Spiel nicht angezeigt) wird mit angepasst. */
const v045: Migration = {
  version: 45,
  name: 'jumppoint22_army',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('jumppoint')) || !(await ctx.tableExists('fraction'))) return;
    if ((await ctx.db.query('SELECT 1 FROM `fraction` WHERE `id` = 7 LIMIT 1')).length === 0) return;
    const r = await ctx.db.execute(
      "UPDATE `jumppoint` SET `fractionID` = 7, `description` = 'Army Rettungsbunker Fort' WHERE `id` = 22 AND `fractionID` = 6 AND `description` LIKE '%Rettungsbunker%'",
    );
    ctx.log(`jumppoint 22 (Rettungsbunker Fort): ${r.affectedRows === 1 ? 'DOJ → Army' : 'unverändert (bereits umgestellt oder nicht vorhanden)'}`);
  },
};

export const DATA_FIX_MIGRATIONS: readonly Migration[] = [v041, v042, v043];
/* V046 – character_vehicles.stolenImpoundOwner: Eigentümer eines gestohlen verwahrten Fahrzeugs (Gebühr entfällt,
 * Betreiber 13.12.2026). Rein additiv, NULL = normale Verwahrung. */
const v046: Migration = {
  version: 46,
  name: 'vehicle_stolen_impound',
  async up(ctx) {
    if (!(await ctx.tableExists('character_vehicles'))) return;
    await ctx.addColumnIfMissing('character_vehicles', 'stolenImpoundOwner', "INT NULL DEFAULT NULL COMMENT 'Diebstahl: Eigentümer holt ohne Gebühr ab (NULL = normal)'");
  },
};
export const JUMPPOINT_MIGRATIONS: readonly Migration[] = [v045, v046];
