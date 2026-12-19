import type { Migration } from '../core/migrations';
import { ident } from '../core/migrations';
import { v028 } from './v028-catalog';
import { GAMEPLAY_DATA_MIGRATIONS } from './v032-gameplay-data';
import { DB05_MIGRATIONS } from './v036-db05';
import { DATA_FIX_MIGRATIONS, JUMPPOINT_MIGRATIONS } from './v041-data-fixes';
import { FEATURE_MIGRATIONS } from './v044-features';
import { BOOMBOX_MIGRATIONS } from './v056-boombox-stations';
import { WARRANT_MIGRATIONS } from './v049-warrants';
import { LIFEINVADER_MODERATION_MIGRATIONS } from './v047-lifeinvader-moderation';
import { DIVORCE_LOTTERY_MIGRATIONS } from './v048-divorce-lottery';
import { DOOR_ACCESS_MIGRATIONS } from './v054-door-access-log';
import { LOAN_MIGRATIONS } from './v050-loans';
import { ACHIEVEMENT_MIGRATIONS } from './v053-achievements';
import { HUNTING_MIGRATIONS } from './v052-hunting';
import { WEAZEL_NEWS_MIGRATIONS } from './v051-weazel-news';
import { SERVICE_NUMBER_MIGRATIONS } from './v058-service-numbers';
import { WANTED_INDEX_MIGRATIONS } from './v059-wanted-index';
import { LOTTERY_DAILY_MIGRATIONS } from './v061-lottery-daily';
import { SUSPENSION_MIGRATIONS } from './v060-suspensions';
import { SPECIAL_UNIT_MIGRATIONS } from './v062-special-unit-roles';
import { TEST_CHECKLIST_MIGRATIONS } from './v063-test-checklist';
import { ACCOUNT_FIRST_CONNECT_MIGRATIONS } from './v064-account-first-connect';
import { SZENARIO_RESULT_MIGRATIONS } from './v065-szenario-results';
import { JUSTICE_MIGRATIONS } from './v068-justice';
import { DUTY_TIME_MIGRATIONS } from './v067-duty-time';
import { CALENDAR_MIGRATIONS } from './v069-calendar';
import { OPS_MIGRATIONS } from './v066-ops';
import { SOCIAL_MIGRATIONS } from './v074-social';
import { CRIME_CONTRACT_MIGRATIONS } from './v070-crime-contracts';
import { VEHICLE_MAINTENANCE_MIGRATIONS } from './v075-vehicle-maintenance';
import { COMPETITION_MIGRATIONS } from './v073-competitions';
import { CRIME2_MIGRATIONS } from './v071-crime2';
import { RACE_MIGRATIONS } from './v072-races';
import { ACHIEVEMENT_EXT_MIGRATIONS } from './v076-achievements-ext';
import { EMAIL_INDEX_MIGRATIONS } from './v077-email-index';
import { BAIL_STINT_MIGRATIONS } from './v078-bail-stint';
import { SMUGGLING_INVALID_MIGRATIONS } from './v079-smuggling-invalid';
import { CRIMEX_MIGRATIONS } from './v080-crimex-fence';
import { SEASON_SCORING_MIGRATIONS } from './v081-season-scoring';
import { SZENARIO_ENCOUNTER_MIGRATIONS } from './v082-szenario-encounter';
import { SZENARIO_INVOLVED_MIGRATIONS } from './v083-szenario-involved';
import { SOCIAL_FEED_INDEX_MIGRATIONS } from './v084-social-feed-index';
import { RIGHTS_MIN_RANK_MIGRATIONS } from './v085-rights-min-rank';
import { ROUTE_EXPERIENCE_MIGRATIONS } from './v088-route-experience';
import { GOALS_MIGRATIONS } from './v089-goals';
import { OPS2_MIGRATIONS } from './v090-ops2';
import { HEAT2_MIGRATIONS } from './v092-heat2';
import { ARMY_PATROL_MIGRATIONS } from './v093-army-patrol';
import { SERVICE_LOG_MIGRATIONS } from './v094-service-log';
import { UPLOAD_MIGRATIONS } from './v095-uploaded-image';
import { ISLAACC_MIGRATIONS } from './v096-islapic-accounts';
import { TEST_CHECKLIST_AUTO_MIGRATIONS } from './v097-test-checklist-auto';
import { ORGACT_MIGRATIONS } from './v098-org-activity';
import { AKTE_CASE_MIGRATIONS } from './v099-akte-cases';
import { AKTE_CLARIFY_MIGRATIONS } from './v100-akte-clarify';
import { SLOT_LAYOUT_MIGRATIONS } from './v101-slot-layout';
import { CRIME_POSITION_MIGRATIONS } from './v102-crime-positions';
import { CRASH_MIGRATIONS } from './v103-crash-evidence';
import { EVIDENCE_POINT_MIGRATIONS } from './v104-evidence-points';
import { SEA_ROUTE_MIGRATIONS } from './v105-sea-routes';
import { RANK_NAME_MIGRATIONS } from './v106-rank-names';
import { FRACTION_NAME_MIGRATIONS } from './v107-fraction-names';
import { SOCIAL_FRACTION_NAME_MIGRATIONS } from './v108-social-fraction-names';
import { SOCIAL_FRACTION_HANDLE_MIGRATIONS } from './v109-social-fraction-handles';
import { CHECKLIST_AUTO_RESET_MIGRATIONS } from './v110-checklist-auto-reset';
import { VEHICLE_MODEL_CLASS_MIGRATIONS } from './v111-vehicle-model-class';
import { CLOTHING_PACKS_MIGRATIONS } from './v112-clothing-packs';
import { RANK_RIGHTS_MIGRATIONS } from './v113-rank-rights';
import { PHONE_PRIVACY_MIGRATIONS } from './v114-phone-privacy';
import { QUICK_ROW2_MIGRATIONS } from './v115-quick-slots-row2';
import { DISCORD_RULES_MIGRATIONS } from './v116-discord-rules';
import { STARTER_MIGRATIONS } from './v117-starter-alpha';
import { DISCORD_SYNC_MIGRATIONS } from './v118-discord-sync';
import { FRACTION_ARCHIVE_MIGRATIONS } from './v119-fraction-archive';
import { ADMIN_RANK_MIGRATIONS } from './v120-admin-ranks';
import { ADMIN_LADDER_MIGRATIONS } from './v121-admin-ladder';
import { WEB_SESSION_MIGRATIONS } from './v122-web-session';
import { REFERRAL_MIGRATIONS } from './v123-referral';
import { ALPHA_REWARD_MIGRATIONS } from './v124-alpha-reward';
import { PRIVACY_MIGRATIONS } from './v125-privacy';
import { ELEVATOR_MIGRATIONS } from './v126-elevator';
import { JUMPPOINT_VEHICLE_MIGRATIONS } from './v127-jumppoint-vehicle';
import { TRAINING_MIGRATIONS } from './v128-training';
import { CHIPTUNE_MIGRATIONS } from './v129-chiptuning';
import { WEAPON_ITEM_MIGRATIONS } from './v130-weapon-items';
import { FRACTION_LOCKER_MIGRATIONS } from './v131-fraction-locker';
import { WEAPON_ATTACHMENT_MIGRATIONS } from './v132-weapon-attachments';

/**
 * V001 – FiveM-Identität (ADR-004).
 * Ergänzt den Account um FiveM-Identifier und ein neues Passwortformat; der alte SHA1-Hash in `password`
 * bleibt unverändert, damit ACP/Website weiter funktionieren.
 */
const v001: Migration = {
  version: 1,
  name: 'fivem_identity',
  async up(ctx) {
    await ctx.addColumnIfMissing('account', 'fivem_license', "VARCHAR(80) NULL DEFAULT NULL COMMENT 'license2:/license: der verknüpften Rockstar-Lizenz'");
    await ctx.addColumnIfMissing('account', 'password_v2', "VARCHAR(128) NULL DEFAULT NULL COMMENT 'scrypt-Hash (FiveM-Login)'");
    await ctx.addColumnIfMissing('account', 'fivem_linked_at', 'DATETIME NULL DEFAULT NULL');
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS ${ident('account_identifiers')} (
      \`account_id\` INT UNSIGNED NOT NULL,
      \`type\` VARCHAR(16) NOT NULL,
      \`value\` VARCHAR(128) NOT NULL,
      \`first_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`last_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`type\`, \`value\`, \`account_id\`),
      KEY \`idx_account\` (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS ${ident('account_tokens')} (
      \`account_id\` INT UNSIGNED NOT NULL,
      \`token\` VARCHAR(128) NOT NULL,
      \`last_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`token\`, \`account_id\`),
      KEY \`idx_account\` (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    const idx = await ctx.db.query("SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'account' AND INDEX_NAME = 'idx_fivem_license' LIMIT 1");
    if (idx.length === 0) await ctx.db.execute('ALTER TABLE `account` ADD INDEX `idx_fivem_license` (`fivem_license`)');
  },
};

/**
 * V002 – Angleichung Schema ↔ Code (DATABASE_ANALYSIS Abschnitt 2, KNOWN_ISSUES DB-01/DB-02).
 */
const v002: Migration = {
  version: 2,
  name: 'schema_alignment',
  async up(ctx) {
    // DB-02: Waffen-Sets (normal / Dienst / Spezialdienst)
    await ctx.addColumnIfMissing('character_weapons', 'isDuty', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ctx.addColumnIfMissing('character_weapons', 'isSpecialDuty', 'TINYINT(1) NOT NULL DEFAULT 0');

    // DB-01: fraction_laboratory hat im Dump eine andere Struktur als der Code erwartet.
    if ((await ctx.tableExists('fraction_laboratory')) && !(await ctx.columnExists('fraction_laboratory', 'inv_x'))) {
      const rows = await ctx.rowCount('fraction_laboratory');
      if (rows > 0 || !ctx.allowStructural) {
        throw new Error(
          `fraction_laboratory hat die alte Struktur (${rows} Zeilen). Backup erstellen, Daten prüfen und mit islandv_migrate_structural=true erneut starten.`,
        );
      }
      await ctx.db.execute('RENAME TABLE `fraction_laboratory` TO `fraction_laboratory_legacy`');
      ctx.log('fraction_laboratory (leer, alte Struktur) in fraction_laboratory_legacy umbenannt');
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fraction_laboratory\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`fraction_id\` INT NOT NULL,
      \`x\` DOUBLE NOT NULL, \`y\` DOUBLE NOT NULL, \`z\` DOUBLE NOT NULL,
      \`xx\` DOUBLE NOT NULL, \`yy\` DOUBLE NOT NULL, \`zz\` DOUBLE NOT NULL,
      \`inv_x\` DOUBLE NOT NULL, \`inv_y\` DOUBLE NOT NULL, \`inv_z\` DOUBLE NOT NULL,
      \`item_id\` INT NULL DEFAULT NULL, \`item_id2\` INT NULL DEFAULT NULL, \`item_id3\` INT NULL DEFAULT NULL,
      \`amount\` INT NOT NULL DEFAULT 0, \`amount2\` INT NOT NULL DEFAULT 0, \`amount3\` INT NOT NULL DEFAULT 0,
      \`getitem_id\` INT NOT NULL DEFAULT 0, \`getamount\` INT NOT NULL DEFAULT 0,
      \`locked\` TINYINT(1) NOT NULL DEFAULT 1,
      \`breakable_cooldown_until\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_fraction\` (\`fraction_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V003 – Knast-Gründe als Text (KNOWN_ISSUES DB-08).
 * Im Dump sind `adminjailreason` und `cpjailreason` FLOAT; der Bestand schrieb Text hinein. MariaDB lehnt das im
 * strikten Modus ab, das ganze UPDATE scheitert (im Bestand still verschluckt → Knast wurde nicht gespeichert).
 * FLOAT → TEXT ist verlustfrei (vorhandene Zahlen werden zu Text).
 */
const v003: Migration = {
  version: 3,
  name: 'jail_reason_text',
  async up(ctx) {
    for (const column of ['adminJailReason', 'cpjailReason']) {
      const r = await ctx.db.query<{ t: string }>(
        'SELECT DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
        ['account', column],
      );
      const type = String(r[0]?.t ?? '').toLowerCase();
      if (!type) {
        await ctx.addColumnIfMissing('account', column, 'TEXT NULL DEFAULT NULL');
      } else if (type === 'float' || type === 'double' || type === 'decimal') {
        await ctx.db.execute(`ALTER TABLE \`account\` MODIFY COLUMN ${ident(column)} TEXT NULL DEFAULT NULL`);
        ctx.log(`Spalte account.${column} von ${type} auf TEXT erweitert`);
      }
    }
  },
};

/**
 * V004 – Fingerabdruck-Spalten (KNOWN_ISSUES DB-09).
 * Der Code schreibt einen 8-stelligen Text (CharacterPoliceInformation.GenerateAndSetFingerprint) und ein Ablaufdatum,
 * die Spalten sind im Dump FLOAT. Umgestellt wird nur, solange die Spalte leer ist (FLOAT-Werte wären ohnehin keine
 * gültigen Fingerabdrücke); stehen Werte darin, nur mit islandv_migrate_structural=true nach einer Sicherung.
 */
const FLOAT_FIXES: readonly [table: string, column: string, definition: string][] = [
  ['character_ammo_evidence', 'fingerprint', 'VARCHAR(16) NULL DEFAULT NULL'],
  ['character_lspd_information', 'fingerprint', 'VARCHAR(16) NULL DEFAULT NULL'],
  ['character_lspd_information', 'fingerprint_expires_at', 'DATETIME NULL DEFAULT NULL'],
];
const v004: Migration = {
  version: 4,
  name: 'fingerprint_types',
  async up(ctx) {
    for (const [table, column, definition] of FLOAT_FIXES) {
      const r = await ctx.db.query<{ t: string }>(
        'SELECT DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
        [table, column],
      );
      const type = String(r[0]?.t ?? '').toLowerCase();
      if (type !== 'float' && type !== 'double') continue; // fehlt oder schon richtig
      const filled = await ctx.db.query<{ n: number }>(`SELECT COUNT(${ident(column)}) AS n FROM ${ident(table)}`);
      const n = Number(filled[0]?.n ?? 0);
      if (n > 0 && !ctx.allowStructural) {
        throw new Error(`${table}.${column} enthält ${n} Werte. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
      }
      await ctx.db.execute(`ALTER TABLE ${ident(table)} MODIFY COLUMN ${ident(column)} ${definition}`);
      ctx.log(`Spalte ${table}.${column} von ${type} auf ${definition.split(' ')[0]} umgestellt`);
    }
  },
};

/**
 * V005 (DB-10): character_weapons hatte UNIQUE (character_id, weaponHash). SaveWeaponsToDatabase legt dieselbe Waffe
 * aber getrennt für Zivil, Dienst und Spezialdienst an – sobald eine Waffe in zwei Sätzen lag, scheiterte die ganze
 * Speichertransaktion und kein Munitionsstand wurde mehr gespeichert. Schlüssel um isDuty/isSpecialDuty erweitert.
 * Nur Lockerung: keine Zeile wird verändert oder gelöscht.
 */
const v005: Migration = {
  version: 5,
  name: 'character_weapons_key',
  async up(ctx) {
    if (!(await ctx.tableExists('character_weapons'))) return;
    const cols = await ctx.db.query<{ c: string }>(
      "SELECT COLUMN_NAME AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'character_weapons' AND INDEX_NAME = 'character_id' ORDER BY SEQ_IN_INDEX",
    );
    const current = cols.map((r) => String(r.c));
    if (current.join(',') === 'character_id,weaponHash,isDuty,isSpecialDuty') return;
    await ctx.db.execute(
      current.length
        ? 'ALTER TABLE `character_weapons` DROP INDEX `character_id`, ADD UNIQUE KEY `character_id` (`character_id`, `weaponHash`, `isDuty`, `isSpecialDuty`)'
        : 'ALTER TABLE `character_weapons` ADD UNIQUE KEY `character_id` (`character_id`, `weaponHash`, `isDuty`, `isSpecialDuty`)',
    );
    ctx.log('character_weapons: eindeutiger Schlüssel um isDuty/isSpecialDuty erweitert');
  },
};

/**
 * V006 (DB-12): character_emails hat `sender` und `body` als FLOAT (vermutlich aus einem Import mit geratenen Typen).
 * Jede Mail des Bestands (Blitzer, Bußgelder, Akte) scheiterte im strikten Modus bzw. speicherte 0. Wie V004: nur
 * umstellen, wenn die Spalte leer ist – sonst Abbruch, bis ein Backup bestätigt ist (islandv_migrate_structural=true).
 */
const EMAIL_FIXES: [column: string, definition: string][] = [
  ['sender', 'VARCHAR(255) NULL DEFAULT NULL'],
  ['body', 'TEXT NULL DEFAULT NULL'],
];
const v006: Migration = {
  version: 6,
  name: 'character_emails_types',
  async up(ctx) {
    if (!(await ctx.tableExists('character_emails'))) return;
    for (const [column, definition] of EMAIL_FIXES) {
      const r = await ctx.db.query<{ t: string }>(
        "SELECT DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'character_emails' AND COLUMN_NAME = ? LIMIT 1",
        [column],
      );
      const type = String(r[0]?.t ?? '').toLowerCase();
      if (type !== 'float' && type !== 'double') continue;
      const filled = await ctx.db.query<{ n: number }>(`SELECT COUNT(${ident(column)}) AS n FROM \`character_emails\``);
      const n = Number(filled[0]?.n ?? 0);
      if (n > 0 && !ctx.allowStructural) {
        throw new Error(`character_emails.${column} enthält ${n} Werte. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
      }
      await ctx.db.execute(`ALTER TABLE \`character_emails\` MODIFY COLUMN ${ident(column)} ${definition}`);
      ctx.log(`Spalte character_emails.${column} von ${type} auf ${definition.split(' ')[0]} umgestellt`);
    }
  },
};

/**
 * V007 (DB-13): house_expansion_inventory hat keinen eindeutigen Schlüssel. Das Speichern per ON DUPLICATE KEY legte
 * deshalb jedes Mal neue Zeilen an. Schlüssel (houseid, itemid) ergänzen. Gibt es schon doppelte Zeilen, bricht die
 * Migration ab (zusammenführen verändert Daten – nur nach Backup, islandv_migrate_structural=true).
 */
const v007: Migration = {
  version: 7,
  name: 'house_expansion_key',
  async up(ctx) {
    if (!(await ctx.tableExists('house_expansion_inventory'))) return;
    const idx = await ctx.db.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'house_expansion_inventory' AND INDEX_NAME = 'house_item' LIMIT 1",
    );
    if (idx.length > 0) return;
    const dup = await ctx.db.query<{ n: number }>(
      'SELECT COUNT(*) AS n FROM (SELECT 1 FROM `house_expansion_inventory` GROUP BY `houseid`, `itemid` HAVING COUNT(*) > 1) d',
    );
    const n = Number(dup[0]?.n ?? 0);
    if (n > 0) {
      if (!ctx.allowStructural) throw new Error(`house_expansion_inventory enthält ${n} doppelte Einträge. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
      // Audit 12.12.2026: Rest eines abgebrochenen Laufs (nur abgeleitete Daten, Original unverändert) – sonst brach CREATE ab
      await ctx.db.execute('DROP TABLE IF EXISTS `house_expansion_inventory_merged`');
      await ctx.db.execute('CREATE TABLE `house_expansion_inventory_merged` LIKE `house_expansion_inventory`');
      await ctx.db.execute('INSERT INTO `house_expansion_inventory_merged` (`houseid`, `itemid`, `amount`) SELECT `houseid`, `itemid`, SUM(`amount`) FROM `house_expansion_inventory` GROUP BY `houseid`, `itemid`');
      await ctx.db.execute('RENAME TABLE `house_expansion_inventory` TO `house_expansion_inventory_legacy`, `house_expansion_inventory_merged` TO `house_expansion_inventory`');
      ctx.log(`house_expansion_inventory: ${n} doppelte Einträge zusammengeführt, Original als house_expansion_inventory_legacy behalten`);
    }
    await ctx.db.execute('ALTER TABLE `house_expansion_inventory` ADD UNIQUE KEY `house_item` (`houseid`, `itemid`)');
    ctx.log('house_expansion_inventory: eindeutiger Schlüssel (houseid, itemid) ergänzt');
  },
};

/**
 * V008 (DB-14): character_spind und fraction_spind haben wie house_expansion_inventory (DB-13) keinen eindeutigen
 * Schlüssel – jedes Speichern legte neue Zeilen an. Schlüssel (characterid, itemid) ergänzen; doppelte Zeilen nur
 * nach Backup-Freigabe zusammenführen, das Original bleibt als `_legacy`.
 */
const SPIND_TABLES = ['character_spind', 'fraction_spind'] as const;
const v008: Migration = {
  version: 8,
  name: 'spind_keys',
  async up(ctx) {
    for (const table of SPIND_TABLES) {
      if (!(await ctx.tableExists(table))) continue;
      const idx = await ctx.db.query(
        "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = 'character_item' LIMIT 1",
        [table],
      );
      if (idx.length > 0) continue;
      const t = ident(table);
      const dup = await ctx.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${t} GROUP BY \`characterid\`, \`itemid\` HAVING COUNT(*) > 1) d`);
      const n = Number(dup[0]?.n ?? 0);
      if (n > 0) {
        if (!ctx.allowStructural) throw new Error(`${table} enthält ${n} doppelte Einträge. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
        const merged = ident(`${table}_merged`);
        await ctx.db.execute(`DROP TABLE IF EXISTS ${merged}`); // Rest eines abgebrochenen Laufs (Audit 12.12.2026)
        await ctx.db.execute(`CREATE TABLE ${merged} LIKE ${t}`);
        await ctx.db.execute(`INSERT INTO ${merged} (\`characterid\`, \`itemid\`, \`amount\`) SELECT \`characterid\`, \`itemid\`, SUM(\`amount\`) FROM ${t} GROUP BY \`characterid\`, \`itemid\``);
        await ctx.db.execute(`RENAME TABLE ${t} TO ${ident(`${table}_legacy`)}, ${merged} TO ${t}`);
        ctx.log(`${table}: ${n} doppelte Einträge zusammengeführt, Original als ${table}_legacy behalten`);
      }
      await ctx.db.execute(`ALTER TABLE ${t} ADD UNIQUE KEY \`character_item\` (\`characterid\`, \`itemid\`)`);
      ctx.log(`${table}: eindeutiger Schlüssel (characterid, itemid) ergänzt`);
    }
  },
};

/**
 * V009 (DB-16, Laptop PLY-11):
 * - redeem_codes.created_by_name ist DATETIME (Import mit geratenen Typen); LaptopGiftsEvent schreibt dort den Namen
 *   des Admins → jeder neue Gift-Code scheitert im strikten Modus. Wie V006 nur umstellen, wenn die Spalte leer ist.
 * - fraction_special_cap hat nur `id`; FractionCapHandler liest fractionID/gtfCap/fmedicCap (OPEN-F2). Spalten
 *   ergänzen (NULL = kein Cap, wie GetGTFCap/GetFMedicCap ohne Zeile). Bestehende Zeilen bleiben unverändert.
 */
const v009: Migration = {
  version: 9,
  name: 'redeem_codes_and_special_cap',
  async up(ctx) {
    if (await ctx.tableExists('redeem_codes')) {
      const r = await ctx.db.query<{ t: string }>(
        "SELECT DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'redeem_codes' AND COLUMN_NAME = 'created_by_name' LIMIT 1",
      );
      const type = String(r[0]?.t ?? '').toLowerCase();
      if (type === 'datetime' || type === 'timestamp' || type === 'date') {
        const filled = await ctx.db.query<{ n: number }>('SELECT COUNT(`created_by_name`) AS n FROM `redeem_codes`');
        const n = Number(filled[0]?.n ?? 0);
        if (n > 0 && !ctx.allowStructural) {
          throw new Error(`redeem_codes.created_by_name enthält ${n} Werte. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
        }
        await ctx.db.execute('ALTER TABLE `redeem_codes` MODIFY COLUMN `created_by_name` VARCHAR(255) NULL DEFAULT NULL');
        ctx.log(`Spalte redeem_codes.created_by_name von ${type} auf VARCHAR(255) umgestellt`);
      }
    }
    if (await ctx.tableExists('fraction_special_cap')) {
      await ctx.addColumnIfMissing('fraction_special_cap', 'fractionID', 'INT NULL DEFAULT NULL');
      await ctx.addColumnIfMissing('fraction_special_cap', 'gtfCap', "INT NULL DEFAULT NULL COMMENT 'max. GTF-Mitglieder, NULL = kein Cap'");
      await ctx.addColumnIfMissing('fraction_special_cap', 'fmedicCap', "INT NULL DEFAULT NULL COMMENT 'max. Feldmedics, NULL = kein Cap'");
    }
  },
};

/**
 * V010 (BUG-95, FRA-02 Labore): `fraction_laboratory_inventory` hat keinen Schlüssel. Der Bestand speicherte mit
 * INSERT … ON DUPLICATE KEY UPDATE – ohne Schlüssel entstand bei jedem Speichern eine neue Zeile. Eindeutiger
 * Schlüssel (characterid, itemid). Gibt es schon doppelte Zeilen, stoppt die Migration (Backup, Daten prüfen).
 */
const v010: Migration = {
  version: 10,
  name: 'laboratory_inventory_key',
  async up(ctx) {
    if (!(await ctx.tableExists('fraction_laboratory_inventory'))) {
      await ctx.db.execute(
        'CREATE TABLE `fraction_laboratory_inventory` (`amount` INT NULL DEFAULT NULL, `characterid` INT NULL DEFAULT NULL, `itemid` INT NULL DEFAULT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci',
      );
    }
    const idx = await ctx.db.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fraction_laboratory_inventory' AND INDEX_NAME = 'uniq_character_item' LIMIT 1",
    );
    if (idx.length > 0) return;
    const dup = await ctx.db.query<{ n: number }>(
      'SELECT COUNT(*) AS n FROM (SELECT 1 FROM `fraction_laboratory_inventory` GROUP BY `characterid`, `itemid` HAVING COUNT(*) > 1) d',
    );
    const n = Number(dup[0]?.n ?? 0);
    if (n > 0) throw new Error(`fraction_laboratory_inventory hat ${n} doppelte Einträge. Backup erstellen, Daten zusammenführen und erneut starten.`);
    await ctx.db.execute('ALTER TABLE `fraction_laboratory_inventory` ADD UNIQUE KEY `uniq_character_item` (`characterid`, `itemid`)');
    ctx.log('fraction_laboratory_inventory: eindeutiger Schlüssel (characterid, itemid) ergänzt');
  },
};

/**
 * V011 (BUG-96, ECO-09): `redeem_redemptions.character_name` ist im Dump FLOAT, RedeemHandler schreibt den Namen.
 * Im strikten Modus scheitert jedes Einlösen. Wie V009 nur umstellen, wenn die Spalte leer ist (sonst Freigabe).
 */
const v011: Migration = {
  version: 11,
  name: 'redeem_redemptions_name',
  async up(ctx) {
    if (!(await ctx.tableExists('redeem_redemptions'))) return;
    const r = await ctx.db.query<{ t: string }>(
      "SELECT DATA_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'redeem_redemptions' AND COLUMN_NAME = 'character_name' LIMIT 1",
    );
    const type = String(r[0]?.t ?? '').toLowerCase();
    if (!['float', 'double', 'decimal', 'int', 'datetime'].includes(type)) return;
    const filled = await ctx.db.query<{ n: number }>('SELECT COUNT(`character_name`) AS n FROM `redeem_redemptions`');
    const n = Number(filled[0]?.n ?? 0);
    if (n > 0 && !ctx.allowStructural) {
      throw new Error(`redeem_redemptions.character_name enthält ${n} Werte. Backup erstellen und mit islandv_migrate_structural=true erneut starten.`);
    }
    await ctx.db.execute('ALTER TABLE `redeem_redemptions` MODIFY COLUMN `character_name` VARCHAR(255) NULL DEFAULT NULL');
    ctx.log(`Spalte redeem_redemptions.character_name von ${type} auf VARCHAR(255) umgestellt`);
  },
};

/**
 * EVT-02 E-10/E-12: Oster- und Adventsfortschritt je Jahr. Die Bestandstabellen character_easter
 * (UNIQUE characterID+found, kein Jahr) und character_christmas_2020 (kein Jahr) bleiben unangetastet.
 */
const v012: Migration = {
  version: 12,
  name: 'seasonal_progress_per_year',
  async up(ctx) {
    await ctx.db.execute(
      'CREATE TABLE IF NOT EXISTS `character_easter_progress` (`character_id` INT UNSIGNED NOT NULL, `year` SMALLINT UNSIGNED NOT NULL, `found` TINYINT UNSIGNED NOT NULL DEFAULT 0, PRIMARY KEY (`character_id`, `year`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );
    await ctx.db.execute(
      'CREATE TABLE IF NOT EXISTS `character_christmas` (`character_id` INT UNSIGNED NOT NULL, `year` SMALLINT UNSIGNED NOT NULL, `day` TINYINT UNSIGNED NOT NULL, `taken_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (`character_id`, `year`, `day`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );
  },
};

/**
 * V013 – PLY-04 Laufstile (Betreiberwunsch 12.12.2026): der gewählte Laufstil wird gespeichert, weitere GTA-Laufstile.
 * Nur Ergänzungen: neue Spalte (NULL = kein Laufstil) und neue Zeilen in walkingstylelist, wenn das Clipset noch fehlt –
 * bestehende Zeilen bleiben unverändert.
 */
export const EXTRA_WALKING_STYLES: readonly (readonly [string, string])[] = [
  ['Lässig 2', 'move_m@casual@b'],
  ['Lässig 3', 'move_m@casual@c'],
  ['Lässig 4', 'move_m@casual@d'],
  ['Lässig 5', 'move_m@casual@e'],
  ['Lässig 6', 'move_m@casual@f'],
  ['Selbstbewusst', 'move_m@confident'],
  ['Business 2', 'move_m@business@b'],
  ['Business 3', 'move_m@business@c'],
  ['Business Weiblich', 'move_f@business@a'],
  ['Mollig Männlich', 'move_m@chubby@a'],
  ['Mollig Weiblich', 'move_f@chubby@a'],
  ['Feminin Männlich', 'move_m@femme@'],
  ['Feminin Weiblich', 'move_f@femme@'],
  ['Gangster Weiblich', 'move_f@gangster@ng'],
  ['Normal Männlich', 'move_m@generic'],
  ['Normal Weiblich', 'move_f@generic'],
  ['Standard Männlich', 'move_m@multiplayer'],
  ['Standard Weiblich', 'move_f@multiplayer'],
  ['High Heels', 'move_f@heels@c'],
  ['High Heels 2', 'move_f@heels@d'],
  ['Wandern Männlich', 'move_m@hiking'],
  ['Wandern Weiblich', 'move_f@hiking'],
  ['Beeilen Weiblich', 'move_f@hurry@a'],
  ['Verletzt Männlich', 'move_m@injured'],
  ['Verletzt Weiblich', 'move_f@injured'],
  ['Einschüchternd 2', 'move_m@intimidation@1h'],
  ['Polizist', 'move_m@intimidation@cop@unarmed'],
  ['Fröhlich Männlich', 'move_m@joy@a'],
  ['Fröhlich Weiblich', 'move_f@joy@a'],
  ['Vornehm Männlich', 'move_m@posh@'],
  ['Vornehm Weiblich', 'move_f@posh@'],
  ['Frech Männlich', 'move_m@sassy'],
  ['Ängstlich Männlich', 'move_m@scared'],
  ['Traurig Weiblich', 'move_f@sad@a'],
  ['Fliehen Weiblich', 'move_f@flee@a'],
  ['Joggen', 'move_m@jog@'],
  ['Werkzeuggürtel', 'move_m@tool_belt@a'],
  ['Laubbläser', 'move_m@leaf_blower'],
  ['Gehstock', 'move_lester_CaneUp'],
  ['Lester', 'move_heist_lester'],
  ['Alien', 'move_m@alien'],
  ['Schwer gepanzert', 'anim_group_move_ballistic'],
  ['Lamar', 'anim_group_move_lemar_alley'],
  ['Müllmann', 'clipset@move@trash_fast_turn'],
  ['Eimer', 'move_ped_bucket'],
  ['Wischmopp', 'move_ped_mop'],
  ['Geduckt', 'move_ped_crouched'],
  ['Hausmeister', 'move_p_m_zero_janitor'],
  ['Langsam 2', 'move_p_m_zero_slow'],
  ['Franklin', 'move_p_m_one'],
  ['Aktentasche', 'move_p_m_one_briefcase'],
  ['Angetrunken', 'move_m@drunk@slightlydrunk'],
  ['Betrunken', 'move_m@drunk@moderatedrunk'],
  ['Stark betrunken', 'move_m@drunk@verydrunk'],
];
const v013: Migration = {
  version: 13,
  name: 'walking_style_saved_and_extended',
  async up(ctx) {
    await ctx.addColumnIfMissing('characters', 'walkingStyle', "VARCHAR(64) NULL DEFAULT NULL COMMENT 'gewählter Laufstil (movementClipset)'");
    for (const [name, clip] of EXTRA_WALKING_STYLES) {
      const exists = await ctx.db.query('SELECT 1 FROM `walkingstylelist` WHERE `movementClipset` = ? LIMIT 1', [clip]);
      if (exists.length === 0) await ctx.db.execute('INSERT INTO `walkingstylelist` (`displayName`, `movementClipset`) VALUES (?, ?)', [name, clip]);
    }
  },
};

/**
 * V014 – Anti-Cheat-Stufenmodell (Phase 1b, ADR-019): strukturierte Verdachtsfälle und Akte je Account
 * (Anzahl bestätigter Verstöße, Bewährung). `log_anticheat` bleibt für das ACP unverändert bestehen.
 */
const v014: Migration = {
  version: 14,
  name: 'anticheat_detections_and_cases',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`ac_detection\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`account_id\` INT NOT NULL,
      \`character_id\` INT NOT NULL,
      \`detector\` VARCHAR(32) NOT NULL,
      \`severity\` VARCHAR(8) NOT NULL,
      \`details\` VARCHAR(255) NOT NULL,
      \`x\` DOUBLE NOT NULL DEFAULT 0,
      \`y\` DOUBLE NOT NULL DEFAULT 0,
      \`z\` DOUBLE NOT NULL DEFAULT 0,
      \`confirmed\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_account_time\` (\`account_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`ac_case\` (
      \`account_id\` INT NOT NULL,
      \`offences\` INT NOT NULL DEFAULT 0,
      \`last_offence\` DATETIME NULL DEFAULT NULL,
      \`probation_until\` DATETIME NULL DEFAULT NULL,
      \`last_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V015 – Charakter neu erstellen lassen (Betreiberwunsch 12.12.2026): offener Auftrag (überlebt Disconnect) und
 * Sicherung des bisherigen Aussehens als JSON (Wiederherstellung durch das Team möglich).
 */
const v015: Migration = {
  version: 15,
  name: 'character_appearance_reset',
  async up(ctx) {
    await ctx.addColumnIfMissing('characters', 'appearance_reset', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Team hat Neuerstellung des Aussehens angeordnet'");
    await ctx.addColumnIfMissing('characters', 'appearance_backup', "MEDIUMTEXT NULL DEFAULT NULL COMMENT 'Aussehen vor der letzten Neuerstellung (JSON)'");
  },
};

/**
 * V016 – Phase 1c Rechte-Panel: abweichende Häkchen je Adminrang (nur Abweichungen vom Standard) und neue
 * Zusatzrollen (Eventverwaltung, Gamedesign). Teamverwaltung/Fraktionsverwaltung bleiben in `account.teamver/frakver`.
 * Dazu Verwarnungen (`account_warn`, `account.warns` = Anzahl aktiver) und strukturiertes Admin-Log: Rang, Ziel-Account, Ort/Dimension, Vorher/Nachher (bestehende Zeilen bleiben, Spalten NULL).
 */
const v016: Migration = {
  version: 16,
  name: 'admin_rights_and_roles',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`admin_rank_rights\` (
      \`rank\` TINYINT NOT NULL,
      \`right_key\` VARCHAR(64) NOT NULL,
      \`allowed\` TINYINT(1) NOT NULL,
      PRIMARY KEY (\`rank\`, \`right_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`account_roles\` (
      \`account_id\` INT NOT NULL,
      \`role\` VARCHAR(32) NOT NULL,
      \`granted_by\` INT NULL DEFAULT NULL,
      \`granted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`account_id\`, \`role\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`account_warn\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`account_id\` INT NOT NULL,
      \`admin_account\` INT NULL DEFAULT NULL,
      \`reason\` VARCHAR(512) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`revoked_by\` INT NULL DEFAULT NULL,
      \`revoked_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_account_warn_account\` (\`account_id\`, \`revoked_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.addColumnIfMissing('log_admin', 'admin_rank', 'TINYINT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'target_account', 'INT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'x', 'FLOAT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'y', 'FLOAT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'z', 'FLOAT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'dimension', 'INT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'before_value', 'TEXT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('log_admin', 'after_value', 'TEXT NULL DEFAULT NULL');
    await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_log_admin_acc_time` ON `log_admin` (`accID`, `time`)');
    await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_log_admin_target_time` ON `log_admin` (`target_account`, `time`)');
  },
};

/**
 * V017 – Anti-Cheat Teil 2: Rückbuchung und Charakter der letzten Strafe (für „Strafe aufheben“), Einspruchsvermerk,
 * ingame einstellbare Schwellen (`ac_settings`, nur Abweichungen vom Code-Standard).
 */
const v017: Migration = {
  version: 17,
  name: 'anticheat_release_and_settings',
  async up(ctx) {
    await ctx.addColumnIfMissing('ac_case', 'last_refund', "INT NOT NULL DEFAULT 0 COMMENT 'Rückbuchung der letzten Strafe ($)'");
    await ctx.addColumnIfMissing('ac_case', 'last_character_id', 'INT NULL DEFAULT NULL');
    await ctx.addColumnIfMissing('ac_case', 'note', "VARCHAR(512) NULL DEFAULT NULL COMMENT 'Einspruch/Vermerk des Teams'");
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`ac_settings\` (
      \`setting_key\` VARCHAR(64) NOT NULL,
      \`value\` DOUBLE NOT NULL,
      PRIMARY KEY (\`setting_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/** V018 – Phase 2b Balancing: Waffenschaden je Waffe, Handling je Fahrzeugmodell, Verlauf für Rückgängig */
const v018: Migration = {
  version: 18,
  name: 'balancing',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`weapon_balance\` (
      \`weapon\` VARCHAR(32) NOT NULL,
      \`damage_factor\` DOUBLE NOT NULL,
      PRIMARY KEY (\`weapon\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`vehicle_handling\` (
      \`model\` VARCHAR(32) NOT NULL,
      \`field\` VARCHAR(40) NOT NULL,
      \`value\` DOUBLE NOT NULL,
      PRIMARY KEY (\`model\`, \`field\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`balance_history\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`kind\` VARCHAR(16) NOT NULL,
      \`target\` VARCHAR(32) NOT NULL,
      \`field\` VARCHAR(40) NOT NULL,
      \`before_value\` DOUBLE NULL DEFAULT NULL,
      \`after_value\` DOUBLE NULL DEFAULT NULL,
      \`account_id\` INT NULL DEFAULT NULL,
      \`undone\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V019 – Phase 3 Geld ohne Nachkomma (Betreiber: kaufmännisch runden, vorher Backup).
 * Kontostände, Beträge und Festpreise werden ganze Dollar (BIGINT). Rundung über DECIMAL, damit x,5 immer von null
 * weg gerundet wird (DOUBLE-ROUND rundet je nach C-Bibliothek zur geraden Zahl).
 * Bewusst NICHT umgestellt, weil sie mit Mengen/Zeit multipliziert werden (Sätze, Ergebnis wird gerundet):
 * farming_sell.price (je Paket), vehicles(_dumb).vehiclePayment (KFZ-Steuer je Fahrzeug, teils 0,03 $).
 * Keine Geldspalten: Gewichte, Lagergröße, km/h, Abstand.
 */
export const MONEY_COLUMNS: readonly (readonly [string, string])[] = [
  ['atm', 'money'], ['barbershop', 'price'], ['business', 'money'],
  ['characters', 'moneyBank'], ['characters', 'moneyHand'], ['characters', 'partnerPayday'], ['characters', 'workedMoney'],
  ['clothitem', 'price'], ['clothshop', 'money'], ['crime_paragraph', 'price'], ['dealer_items', 'max'], ['dealer_items', 'min'],
  ['fraction', 'money'], ['fraction_payday', 'amount'], ['fraction_weapon', 'price'], ['fuelstation', 'price'], ['hairstyles', 'price'],
  ['house', 'housePay'], ['house', 'income'], ['house', 'price'], ['item_seller_items', 'price'], ['jobs', 'money'],
  ['log_business_money', 'amount'], ['log_business_money', 'total'], ['log_company_money', 'amount'], ['log_company_money', 'total'],
  ['log_fraction_money', 'amount'], ['log_fraction_money', 'total'], ['log_money', 'amount'], ['log_money', 'total'],
  ['oilstation', 'price'], ['storage', 'price'], ['storage', 'tax'], ['tattoo_list', 'tattooPrice'], ['tattoo_shop', 'price'],
  ['tuning_store', 'price'], ['vehicles', 'price'], ['vehicleshop', 'money'], ['vehicles_dumb', 'price'],
  // Ladenpreise (Stückpreis im Laden, ≥ 1 $) und Gutscheine
  ['item_list', 'price'], ['shop', 'price'], ['shop_item', 'customPrice'], ['redeem_codes', 'money_bank'], ['redeem_codes', 'money_hand'],
];
const v019: Migration = {
  version: 19,
  name: 'money_whole_dollars',
  backupFirst: true,
  async up(ctx) {
    for (const [table, column] of MONEY_COLUMNS) {
      const r = await ctx.db.query<{ t: string; n: string; d: string | null }>(
        'SELECT DATA_TYPE AS t, IS_NULLABLE AS n, COLUMN_DEFAULT AS d FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [table, column],
      );
      const info = r[0];
      if (!info) continue; // Tabelle/Spalte gibt es hier nicht
      const type = String(info.t).toLowerCase();
      if (type !== 'double' && type !== 'float' && type !== 'decimal') continue; // schon umgestellt
      const t = ident(table);
      const c = ident(column);
      await ctx.db.execute(`UPDATE ${t} SET ${c} = ROUND(CAST(${c} AS DECIMAL(20,2))) WHERE ${c} <> ROUND(${c})`);
      const nullable = String(info.n).toUpperCase() === 'YES';
      const raw = info.d === null || info.d === undefined || String(info.d).toUpperCase() === 'NULL' ? null : Number(info.d);
      const def = raw !== null && Number.isFinite(raw) ? ` DEFAULT ${Math.sign(raw) * Math.round(Math.abs(raw))}` : nullable ? ' DEFAULT NULL' : '';
      await ctx.db.execute(`ALTER TABLE ${t} MODIFY COLUMN ${c} BIGINT ${nullable ? 'NULL' : 'NOT NULL'}${def}`);
      ctx.log(`${table}.${column}: ${type} → BIGINT (ganze Dollar)`);
    }
  },
};

/** V020 – Phase 3: Einzelrechte für Fraktionsmitglieder, Protokoll ausgestellter Lizenzen */
const v020: Migration = {
  version: 20,
  name: 'fraction_member_rights',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fraction_member_rights\` (
      \`character_id\` INT NOT NULL,
      \`right_key\` VARCHAR(32) NOT NULL,
      \`fraction_id\` INT NOT NULL,
      \`granted_by\` INT NULL DEFAULT NULL,
      \`granted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`, \`right_key\`),
      KEY \`idx_fraction\` (\`fraction_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_license_issue\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`license\` VARCHAR(16) NOT NULL,
      \`character_id\` INT NOT NULL,
      \`issuer_character_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_character\` (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V021 – Phase 3 Wirtschaft: Farming-Skill je Charakter; Dreck-Verkaufspreis 5,40 $ → 3,60 $, weil das Ernten 1,5×
 * schneller wird und Dreck ohne Verarbeiter direkt verkauft wird (Stundenertrag bleibt ≈ 9.700 $ statt 14.600 $).
 * Der Preis wird nur geändert, wenn er noch auf dem alten Wert steht (spätere Anpassungen bleiben unberührt).
 */
const v021: Migration = {
  version: 21,
  name: 'farming_skill_and_balance',
  backupFirst: true,
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_farming_skill\` (
      \`character_id\` INT NOT NULL,
      \`job_item\` INT NOT NULL DEFAULT 0,
      \`count\` INT NOT NULL DEFAULT 0,
      \`pending_item\` INT NOT NULL DEFAULT 0,
      \`pending_count\` INT NOT NULL DEFAULT 0,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute('UPDATE `farming_sell` SET `price` = 3.6 WHERE `itemID` = 104 AND `price` = 5.4');
    ctx.log('farming_sell: Dreck 5,40 $ → 3,60 $');
  },
};

/** V022 – Phase 3: Schließzeit der Händler nach einer Razzia (fraction/dealer-closure.ts), übersteht Neustarts */
const v022: Migration = {
  version: 22,
  name: 'dealer_raid',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`dealer_raid\` (
      \`dealer_id\` INT NOT NULL,
      \`closed_until\` DATETIME NOT NULL,
      PRIMARY KEY (\`dealer_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/** V023 – Phase 3: Radarstationen (Kontrollturm) für das Army-Radar (fraction/air-sea-radar.ts) */
const v023: Migration = {
  version: 23,
  name: 'radar_station',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`radar_station\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(40) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`z\` DOUBLE NOT NULL,
      \`radius\` SMALLINT NOT NULL,
      \`dimension\` INT NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/** V024 – Phase 3: Heat für Produktion/Verkauf (fraction/heat.ts), übersteht Neustarts */
const v024: Migration = {
  version: 24,
  name: 'crime_heat',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`crime_heat\` (
      \`subject\` VARCHAR(16) NOT NULL,
      \`heat\` DOUBLE NOT NULL DEFAULT 0,
      \`x\` DOUBLE NOT NULL DEFAULT 0,
      \`y\` DOUBLE NOT NULL DEFAULT 0,
      \`z\` DOUBLE NOT NULL DEFAULT 0,
      \`level\` TINYINT NOT NULL DEFAULT 0,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`subject\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/** V025 – Phase 3: Gruppenchats im Handy (phone/groups.ts) */
const v025: Migration = {
  version: 25,
  name: 'phone_groups',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`phone_group\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(32) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`last_message\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`phone_group_member\` (
      \`group_id\` INT NOT NULL,
      \`character_id\` INT NOT NULL,
      \`phone_number\` INT NOT NULL,
      \`role\` TINYINT NOT NULL DEFAULT 0 COMMENT '0 Mitglied, 1 Admin, 2 Main-Admin',
      \`joined_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (\`group_id\`, \`character_id\`),
      KEY \`character_id\` (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`phone_group_msg\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`group_id\` INT NOT NULL,
      \`sender_character_id\` INT NOT NULL DEFAULT 0,
      \`sender_number\` INT NOT NULL DEFAULT 0 COMMENT '0 = Systemzeile',
      \`text\` VARCHAR(1000) NOT NULL,
      \`time\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`group_id\` (\`group_id\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/** V026 – Phase 4: ingame änderbare Server-Einstellungen (core/server-settings.ts) und Spieler-Einstellungen (Design Neu/Alt) */
const v026: Migration = {
  version: 26,
  name: 'server_and_account_settings',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`server_setting\` (
      \`key\` VARCHAR(64) NOT NULL,
      \`value\` VARCHAR(512) NOT NULL COMMENT 'JSON',
      \`updated_by\` INT NOT NULL DEFAULT 0 COMMENT 'Account-ID',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`account_setting\` (
      \`account_id\` INT NOT NULL,
      \`key\` VARCHAR(32) NOT NULL,
      \`value\` VARCHAR(64) NOT NULL,
      PRIMARY KEY (\`account_id\`, \`key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V027 – Lizenzsperren in der Akte (Betreiberwunsch 12.12.2026, laptop/akte.ts): Protokoll für Entziehen, Sperre
 * verhängen, verlängern und aufheben. Die Sperre selbst bleibt in den vorhandenen Spalten `characters.licenseSperre*`.
 */
const v027: Migration = {
  version: 27,
  name: 'log_license_ban',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_license_ban\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`action\` VARCHAR(8) NOT NULL COMMENT 'remove, ban, extend, lift',
      \`license\` VARCHAR(16) NOT NULL,
      \`character_id\` INT NOT NULL,
      \`executor_character_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL,
      \`ban_until\` DATETIME NULL DEFAULT NULL COMMENT 'Sperrende nach der Aktion (NULL = keine Sperre)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_character\` (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

/**
 * V029 – Erlaubte Charakteranzahl je Account (Betreiberwunsch 12.12.2026, Support-Laptop → Adminpanel).
 * Standard 1 = Stand aller Accounts heute (je 1 Charakter). Neue Charaktere legt der Gameserver nicht an
 * (Bestand: außerhalb, z. B. Website/UCP) – diese Stelle muss die Spalte beim Anlegen prüfen.
 */
const v029: Migration = {
  version: 29,
  name: 'account_max_characters',
  async up(ctx) {
    await ctx.addColumnIfMissing('account', 'maxCharacters', "TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'erlaubte Charaktere (Adminpanel)'");
  },
};

/**
 * V030 (12.12.2026, Betreiberwunsch): Feldmedics der Army bekommen wie SAPD/FIB einen Defibrillator im
 * Ausrüstungslager (fraction_weapon, isfmedic = 1). Kopiert die SAPD-Zeile; INSERT IGNORE über den UNIQUE-Schlüssel
 * → mehrfach ausführbar, ändert keine vorhandenen Zeilen.
 */
const v030: Migration = {
  version: 30,
  name: 'army_fmedic_defibrillator',
  async up(ctx) {
    if (!(await ctx.tableExists('fraction_weapon'))) return;
    await ctx.db.execute(
      "INSERT IGNORE INTO `fraction_weapon` (`fractionID`, `title`, `description`, `function`, `fractionRank`, `isgtf`, `isfmedic`, `type`, `itemID`, `price`) " +
        "SELECT 7, 'Defibrilator', '1x Defibrilator', 'nativeUI_addDefibrilator', 1, 0, 1, 0, NULL, 0 FROM DUAL WHERE EXISTS (SELECT 1 FROM `fraction` WHERE `id` = 7)",
    );
  },
};

/**
 * V031 (12.12.2026, Betreiberwunsch): Aktenarchiv. Straftaten, die beim Einsperren, Löschen oder Bezahlen aus
 * `character_crime` verschwinden, werden mit Grund und Ausführendem hier abgelegt (laptop/akte-archive.ts) und nach
 * einem Monat gelöscht. Nur neue Tabelle – vorhandene Daten bleiben unberührt.
 */
const v031: Migration = {
  version: 31,
  name: 'character_crime_archive',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_crime_archive\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT UNSIGNED NOT NULL,
      \`category\` INT NOT NULL,
      \`paragraph\` INT NOT NULL,
      \`givenBy\` VARCHAR(128) NULL DEFAULT NULL,
      \`dateTime\` DATETIME NULL DEFAULT NULL COMMENT 'ursprüngliche Eintragung',
      \`archivedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`archivedBy\` VARCHAR(128) NOT NULL DEFAULT '',
      \`reason\` VARCHAR(255) NOT NULL DEFAULT '',
      PRIMARY KEY (\`id\`),
      KEY \`idx_character_archived\` (\`character_id\`, \`archivedAt\`),
      KEY \`idx_archived\` (\`archivedAt\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const MIGRATIONS: readonly Migration[] = [v001, v002, v003, v004, v005, v006, v007, v008, v009, v010, v011, v012, v013, v014, v015, v016, v017, v018, v019, v020, v021, v022, v023, v024, v025, v026, v027, v028, v029, v030, v031,
  // V032–V035, V039, V040: Spieldaten (Weed, Items 322–376, Szenarien, Händler, Fort Zancudo, Index Fraktionskasse)
  ...GAMEPLAY_DATA_MIGRATIONS,
  // V036–V038: DB-05 Primärschlüssel, utf8mb4, 0000-00-00
  ...DB05_MIGRATIONS,
  // V041–V043: Fort Zancudo (Türen/Umkleide/Equip/Jumppoint) → Army, Primärschlüssel acp_questions/server_informations, Umlaute
  ...DATA_FIX_MIGRATIONS,
  // V044: Gang-Gebiete, Tutorial, Support-Tickets, Marktplatz
  ...FEATURE_MIGRATIONS,
  // V045: Jumppoint 22 Rettungsbunker Fort → Army; V046: Diebstahl-Markierung Verwahrstelle
  ...JUMPPOINT_MIGRATIONS,
  // V056: Boombox-Senderliste (OPEN-W4)
  ...BOOMBOX_MIGRATIONS,
  // V049: Haftbefehle mit Kopfgeld (DOJ, laptop/warrants.ts)
  ...WARRANT_MIGRATIONS,
  // V047: Lifeinvader Kategorien/Ablauf/Meldungen, Indizes Geld-Logs (Geldfluss im Support-Laptop)
  ...LIFEINVADER_MODERATION_MIGRATIONS,
  // V048: Staatslotterie (Ziehungen, Lose; economy/lottery.ts)
  ...DIVORCE_LOTTERY_MIGRATIONS,
  // V054: Zugangsprotokoll Fraktionstüren/Jumppoints (world/door-access-log.ts)
  ...DOOR_ACCESS_MIGRATIONS,
  // V050: Finanzierung/Kredite Autohaus und Immobilien (economy/loans.ts)
  ...LOAN_MIGRATIONS,
  // V053: Erfolge/Achievements je Charakter (character/achievements.ts)
  ...ACHIEVEMENT_MIGRATIONS,
  // V052: Jagd mit Jagdschein (economy/hunting.ts): Lizenzspalten, Items 377–383, Waffenladen, Wildhändler
  ...HUNTING_MIGRATIONS,
  // V051: Weazel News als Firma (Artikel, Werbeplätze; business/weazel-news.ts)
  ...WEAZEL_NEWS_MIGRATIONS,
  // V058: Dienstnummern serverweit eindeutig (virtuelle Spalte + UNIQUE), Änderungsprotokoll (fraction/service-number.ts)
  ...SERVICE_NUMBER_MIGRATIONS,
  // V059: Index (character_id, category, paragraph) für die Gesucht-Liste (laptop/wanted.ts)
  ...WANTED_INDEX_MIGRATIONS,
  // V061: Staatslotterie täglich – Spalte winner_notified (Gewinnmeldung beim Einloggen; economy/lottery.ts)
  ...LOTTERY_DAILY_MIGRATIONS,
  // V060: Suspendierung von Beamten durch das FIB – Grund/Aussteller am Charakter, Protokoll (fraction/suspension.ts)
  ...SUSPENSION_MIGRATIONS,
  // V062: Commander der Sondereinheiten (characters.unit_commander) + Protokoll log_special_unit (fraction/special-unit.ts)
  ...SPECIAL_UNIT_MIGRATIONS,
  // V063: Ingame-Testcheckliste – gemeinsamer Teststand je Punkt (devtools/checklist.ts, nur Testserver)
  ...TEST_CHECKLIST_MIGRATIONS,
  // V064: Account-Erstellung beim ersten Verbinden – Discord-ID/Accountname eindeutig, account_tokens.first_seen (auth/registration.ts)
  ...ACCOUNT_FIRST_CONNECT_MIGRATIONS,
  // V065: Szenario-Ergebnisse für das dynamische Cap (fraction/szenario-cap.ts)
  ...SZENARIO_RESULT_MIGRATIONS,
  // V068: DOJ-Paket – Kaution, Anwaltszulassung/Mandate, Durchsuchungsbeschlüsse + Protokoll (justice/*)
  ...JUSTICE_MIGRATIONS,
  // V067: Dienstzeiterfassung der Staatsfraktionen – Tabelle duty_session (fraction/duty-time.ts)
  ...DUTY_TIME_MIGRATIONS,
  // V069: Saison- und Event-Kalender – calendar_entries, calendar_seasons, character_calendar_settings (events/calendar.ts)
  ...CALENDAR_MIGRATIONS,
  // V066: Betriebs-Paket – log_client_error, economy_snapshot, support_ticket_context, Datumsindizes Logs (ops/)
  ...OPS_MIGRATIONS,
  // V074: Tablet-App „IslaPic“ – Profile, Beiträge, Kommentare, Likes, Follows, Meldungen (laptop/social.ts)
  ...SOCIAL_MIGRATIONS,
  // V070: Auftragsbrett (Treuhand, Pseudonyme, Nachrichten, Meldungen) + Hauseinbruch-Protokoll (crime/contracts.ts, crime/burglary.ts)
  ...CRIME_CONTRACT_MIGRATIONS,
  // V075: Fahrzeugwartung – vehicle_maintenance (Startwerte = aktueller km), log_vehicle_maintenance (vehicles/maintenance.ts)
  ...VEHICLE_MAINTENANCE_MIGRATIONS,
  // V073: Wettbewerbe Angeln und Jagd – competition_catches/_tournaments/_settlements/_prizes (economy/competitions.ts)
  ...COMPETITION_MIGRATIONS,
  // V071: CRIME2 – Schwarzgeld/Schmuggelkiste (Items 710–711), business.launders, Geldwäsche, Schmuggelrouten, Radarzonen (economy/laundering.ts, economy/smuggling.ts)
  ...CRIME2_MIGRATIONS,
  // V072: Rennstrecken mit Bestzeiten – race_tracks, race_checkpoints, race_times, race_weekly_prizes (races/races.ts)
  ...RACE_MIGRATIONS,
  // V076: Erfolge-Erweiterung – social_profiles.show_achievements (IslaPic-Abzeichen, character/achievements.ts)
  ...ACHIEVEMENT_EXT_MIGRATIONS,
  // V077 (Gesamtprüfung 13.12.2026): Index character_emails (character_id, read) – Ungelesen-Zähler, E-Mail-Liste, Bußgelder
  ...EMAIL_INDEX_MIGRATIONS,
  // V078 (Gesamtprüfung 13.12.2026): Kaution je Haft – characters.prisonStint, justice_bails.prison_stint (justice/bail.ts)
  ...BAIL_STINT_MIGRATIONS,
  // V079 (Gesamtprüfung 13.12.2026): log_smuggling.result um „invalid“ erweitert (unplausible Bewegung, economy/smuggling.ts)
  ...SMUGGLING_INVALID_MIGRATIONS,
  // V080 CRIMEX: Schmuck/Uhren (Items 720–723), Goldhandel kauft sie, Hehler „für alle“ – fence_point, fence_sale (crime/fence.ts)
  ...CRIMEX_MIGRATIONS,
  // V081 SEASON: Saison-Wertung Rennen/Wettbewerbe – season_settlements, season_results, Index race_times (events/season-scoring.ts)
  ...SEASON_SCORING_MIGRATIONS,
  // V082 SZCAP: szenario_result um Begegnung/Gefecht/Lebende/Wertungsgrund erweitert (fraction/szenario-cap.ts)
  ...SZENARIO_ENCOUNTER_MIGRATIONS,
  // V083 SZCAP: szenario_result.state_involved/bad_involved – nur Gefechtsbeteiligte zählen (fraction/szenario-cap.ts)
  ...SZENARIO_INVOLVED_MIGRATIONS,
  // V084 (Gesamtprüfung 13.12.2026, Performance): Index social_posts (character_id, deleted_at, id) – IslaPic-Feed „Folge ich“ (laptop/social.ts)
  ...SOCIAL_FEED_INDEX_MIGRATIONS,
  // V085 RIGHTS: admin_right_min_rank (Mindestrang je Recht, Überführung aus admin_rank_rights, die als Sicherung bleibt) + voice_team_mute (/vmute) (core/rights.ts, voice/mute.ts)
  ...RIGHTS_MIN_RANK_MIGRATIONS,
  // V088 HOME2: Berufserfahrung Routenjobs – character_route_experience (economy/route-experience.ts)
  ...ROUTE_EXPERIENCE_MIGRATIONS,
  // V089 GOALS: Tages-/Wochen-/Gemeinschaftsziele – goal_pool, character_goals, community_goals, community_goal_contrib (character/goals.ts, events/community-goal.ts)
  ...GOALS_MIGRATIONS,
  // V090 OPS2: consistency_run/_backup, ops_maintenance, Indizes Item-Logs (ops/consistency.ts, ops/maintenance.ts, laptop/support-itemflow.ts)
  ...OPS2_MIGRATIONS,
  // V092 HEAT2: crime_heat.activity (Tipp-Text je Aktivität), fence_closure (Hehler hochgenommen/Umzug) (fraction/heat.ts, crime/fence-heat.ts)
  ...HEAT2_MIGRATIONS,
  // V093 ARMYPAT: Army-Streifendienst-Freigabe – army_patrol_clearance (Zustand + DEFCON-Stufe), army_patrol_clearance_log (fraction/army-patrol.ts)
  ...ARMY_PATROL_MIGRATIONS,
  // V094 LAPSTAFF: faction_service_log (Dienstprotokoll je Mitglied, 30 Tage) (fraction/service-log.ts)
  ...SERVICE_LOG_MIGRATIONS,
  // V095 UPLOAD: uploaded_image, social_posts.upload_id, social_profiles.avatar_upload_id (uploads/uploads.ts, laptop/social-photos.ts)
  ...UPLOAD_MIGRATIONS,
  // V096 ISLAACC: social_profiles owner_type/owner_id/org_key/deleted_at, actor_character_id, social_reports.target_id BIGINT, social_account_access, social_account_log (laptop/social-accounts.ts, social-org.ts)
  ...ISLAACC_MIGRATIONS,
  // V097 CHECKAUTO: test_checklist_auto (erste automatische Erkennung je Punkt), test_checklist_pin (≤ 3 HUD-Pins je Account) (devtools/checklist.ts, nur Testserver)
  ...TEST_CHECKLIST_AUTO_MIGRATIONS,
  // V098 ORGACT: faction_service_log.owner_type (+ idx_service_log_owner), org_activity_session (fraction/org-activity.ts, laptop/org-activity.ts)
  ...ORGACT_MIGRATIONS,
  // V099 AKTEFALL: character_crime_case, character_crime.case_id (+ idx_crime_case), character_crime_archive.case_id, Altbestand-Fall je Person (laptop/akte.ts, akte-cases.ts)
  ...AKTE_CASE_MIGRATIONS,
  // V100 AKTEKLAERUNG: Akte in Klärung befristet (review_until/review_count), Bußgeldmail ↔ Akteneintrag (character_emails.crime_id)
  ...AKTE_CLARIFY_MIGRATIONS,
  // V101 SLOTINV: inventory_slot_layout – Slot-Anordnung über den Inventartabellen (inventory/slot-store.ts), rein additiv
  ...SLOT_LAYOUT_MIGRATIONS,
  // V102 15.12.2026: Schmuggelrouten + Hehler-Standorte (crime-positions)
  ...CRIME_POSITION_MIGRATIONS,
  // V103 15.12.2026: MAZ/Heli-Absturz, Asservaten-Transport (Items 730–731, crash_site, evidence_pool/state)
  ...CRASH_MIGRATIONS,
  // V104 15.12.2026: LKW-Punkte je Behörde + Humane-Labs-Abgabe
  ...EVIDENCE_POINT_MIGRATIONS,
  // V105 15.12.2026: Seerouten auf offene See, Seeweg-Radarzonen
  ...SEA_ROUTE_MIGRATIONS,
  ...RANK_NAME_MIGRATIONS,
  // V107 16.12.2026: Anzeigenamen LSMD/LSPD/DOJ → SAMD/SAPD/GOV in Bestandsdaten
  ...FRACTION_NAME_MIGRATIONS,
  // V108 16.12.2026: Islapic-Fraktionskonten (display_name) wie V107
  ...SOCIAL_FRACTION_NAME_MIGRATIONS,
  ...SOCIAL_FRACTION_HANDLE_MIGRATIONS,
  // V110 16.12.2026: alte (nur ausgelöste) Checklisten-Erkennungen sichern und entfernen
  ...CHECKLIST_AUTO_RESET_MIGRATIONS,
  // V111 16.12.2026: vehicles.modelClass für eigene Motorräder/Fahrräder (/addvehicle)
  ...VEHICLE_MODEL_CLASS_MIGRATIONS,
  ...CLOTHING_PACKS_MIGRATIONS,
  // V113 16.12.2026 FRAKRECHTE: Rangschwellen je Fraktion
  ...RANK_RIGHTS_MIGRATIONS,
  ...PHONE_PRIVACY_MIGRATIONS,
  ...QUICK_ROW2_MIGRATIONS,
  ...DISCORD_RULES_MIGRATIONS,
  ...STARTER_MIGRATIONS,
  ...DISCORD_SYNC_MIGRATIONS,
  ...FRACTION_ARCHIVE_MIGRATIONS,
  ...ADMIN_RANK_MIGRATIONS,
  ...ADMIN_LADDER_MIGRATIONS,
  ...WEB_SESSION_MIGRATIONS,
  ...REFERRAL_MIGRATIONS,
  ...ALPHA_REWARD_MIGRATIONS,
  ...PRIVACY_MIGRATIONS,
  // V126 19.12.2026: Aufzüge aus gekoppelten Jumppoints
  ...ELEVATOR_MIGRATIONS,
  // V127 19.12.2026: Jumppoints mit Fahrzeug (jumppoint.vehicle, Ankunftsrichtung je Ende) und aufbrechbar (break_item, break_seconds)
  ...JUMPPOINT_VEHICLE_MIGRATIONS,
  ...TRAINING_MIGRATIONS,
  // V129 19.12.2026: CHIPTUNE – Items Chip Tuning/OBD Scanner, character_vehicles.chip_tuning, Händler-Standorte
  ...CHIPTUNE_MIGRATIONS,
  // V130 19.12.2026: WAFFEN2 – alle Waffen + Munition als Zivil- und Beamten-Items
  ...WEAPON_ITEM_MIGRATIONS,
  // V131 19.12.2026: WAFFEN2 – Ausrüstungsschrank nur noch Items (Sicherung, id, wf_check, alte Funktionen umgestellt)
  ...FRACTION_LOCKER_MIGRATIONS,
  // V132 19.12.2026: WAFFEN2 – Aufsätze (Items, weapon_variant, character_weapons.attachments)
  ...WEAPON_ATTACHMENT_MIGRATIONS,
];
