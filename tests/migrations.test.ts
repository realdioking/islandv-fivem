import { describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { ident, runMigrations } from '../src/server/core/migrations';
import { MIGRATIONS } from '../src/server/migrations';

/** Minimale In-Memory-Nachbildung der benötigten information_schema-Abfragen. */
class FakeDb implements Queryable {
  tables = new Map<string, { cols: Set<string>; rows: number }>();
  executed: string[] = [];
  applied = new Set<number>();
  walkClips = new Set<string>(['move_m@business@a']);
  /** table.column → Spalteninfo für V019 (Geld) */
  types = new Map<string, { t: string; n: string; d: string | null }>();
  constructor(init: Record<string, { cols: string[]; rows?: number }>) {
    for (const [t, v] of Object.entries(init)) this.tables.set(t, { cols: new Set(v.cols), rows: v.rows ?? 0 });
  }
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('information_schema.TABLES')) return (this.tables.has(String(p[0])) ? [{}] : []) as T[];
    if (sql.includes('information_schema.COLUMNS') && sql.includes('DATA_TYPE AS t, IS_NULLABLE')) {
      const info = this.types.get(`${String(p[0])}.${String(p[1])}`);
      return (info ? [info] : []) as unknown as T[];
    }
    if (sql.includes('information_schema.COLUMNS')) return (this.tables.get(String(p[0]))?.cols.has(String(p[1])) ? [{}] : []) as T[];
    if (sql.includes('information_schema.STATISTICS')) return [] as T[];
    if (sql.includes('GROUP BY `dienstnummer`')) return [] as T[];
    if (sql.includes('GROUP BY `discordID`') || sql.includes('GROUP BY `username`')) return [] as T[]; // V064 keine Dubletten
    if (sql.startsWith('SELECT COUNT(*)')) {
      const t = /`(\w+)`/.exec(sql)![1]!;
      return [{ c: this.tables.get(t)?.rows ?? 0 }] as unknown as T[];
    }
    if (sql.startsWith('SELECT 1 FROM `walkingstylelist`')) return (this.walkClips.has(String(p[0])) ? [{}] : []) as T[];
    if (sql.includes('FROM `admin_rank_rights`')) return [] as T[]; // V085: keine Alt-Häkchen im Test
    if (sql.startsWith('SELECT `id` FROM `smuggle_route` WHERE `name`')) return [] as T[]; // V102: Route noch nicht vorhanden
    if (sql.startsWith('SELECT `character_id`, `handle` FROM `social_profiles`')) return [] as T[]; // V109: keine Fraktionskonten im Test
    if (sql.startsWith('SELECT version')) return [...this.applied].map((version) => ({ version })) as unknown as T[];
    throw new Error('unerwartete Abfrage: ' + sql);
  }
  async execute(sql: string, p: readonly SqlParam[] = []) {
    this.executed.push(sql);
    let m: RegExpExecArray | null;
    if ((m = /^ALTER TABLE `(\w+)` ADD COLUMN `(\w+)`/.exec(sql))) this.tables.get(m[1]!)!.cols.add(m[2]!);
    if ((m = /^RENAME TABLE `(\w+)` TO `(\w+)`/.exec(sql))) {
      this.tables.set(m[2]!, this.tables.get(m[1]!)!);
      this.tables.delete(m[1]!);
    }
    if ((m = /^CREATE TABLE IF NOT EXISTS `(\w+)`/.exec(sql)) && !this.tables.has(m[1]!)) this.tables.set(m[1]!, { cols: new Set(['id', 'inv_x']), rows: 0 });
    if (sql.startsWith('INSERT INTO `walkingstylelist`')) this.walkClips.add(String(p[1]));
    if (sql.startsWith('INSERT INTO `islandv_schema_migrations`')) this.applied.add(Number(p[0]));
    return { affectedRows: 1, insertId: 0 };
  }
}

const dumpLike = () =>
  new FakeDb({
    account: { cols: ['id', 'username', 'password'] },
    character_weapons: { cols: ['character_id', 'weaponHash', 'amount'] },
    fraction_laboratory: { cols: ['fraction_id', 'item_ID', 'character_id', 'amount'], rows: 0 },
    characters: { cols: ['id', 'anim1'] },
    walkingstylelist: { cols: ['id', 'displayName', 'movementClipset'] },
    log_admin: { cols: ['id', 'accID', 'type', 'text', 'time'] },
  });

/** alle registrierten Versionen aufsteigend – neue Migrationen brauchen keine Testanpassung mehr (14.12.2026) */
const ALL_VERSIONS = MIGRATIONS.map((m) => m.version).sort((a, b) => a - b);

describe('Migrationen', () => {
  it('Versionen sind eindeutig und beginnen bei 1', () => {
    expect(new Set(ALL_VERSIONS).size).toBe(ALL_VERSIONS.length);
    expect(ALL_VERSIONS[0]).toBe(1);
  });

  it('bricht ohne Freigabe für strukturelle Änderungen ab und löscht nichts', async () => {
    const db = dumpLike();
    await expect(runMigrations(db, MIGRATIONS, false)).rejects.toThrow(/Backup/);
    expect(db.executed.some((s) => /DROP|DELETE|TRUNCATE/i.test(s))).toBe(false);
    expect(db.tables.has('fraction_laboratory')).toBe(true);
  });

  it('läuft mit Freigabe vollständig und ist danach idempotent', async () => {
    const db = dumpLike();
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual(ALL_VERSIONS);
    expect(db.executed.some((s) => s.includes("CREATE TABLE IF NOT EXISTS `character_easter_progress`"))).toBe(true);
    expect(db.executed.some((s) => s.includes("CREATE TABLE IF NOT EXISTS `test_checklist`") && s.includes("PRIMARY KEY (`item_id`)"))).toBe(true); // V063 Ingame-Testcheckliste
    expect(db.executed.some((s) => s.includes('ADD UNIQUE INDEX `uq_account_discord` (`discord_unique`)'))).toBe(true); // V064 Discord-ID eindeutig
    expect(db.executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS `szenario_result`') && s.includes('KEY `idx_szenario_result_fraction_created` (`fraction_id`, `created_at`)'))).toBe(true); // V065 Szenario-Ergebnisse
    expect(db.executed.some((s) => s.includes("CREATE TABLE IF NOT EXISTS `character_christmas`"))).toBe(true);
    expect(db.tables.get('account')!.cols.has('password_v2')).toBe(true);
    expect(db.tables.get('character_weapons')!.cols.has('isDuty')).toBe(true);
    expect(db.tables.has('fraction_laboratory_legacy')).toBe(true);
    expect(db.tables.get('characters')!.cols.has('walkingStyle')).toBe(true);
    expect(db.executed.filter((s) => s.startsWith('INSERT INTO `walkingstylelist`')).length).toBe(54);
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual([]);
    // Einzige erlaubte Löschung: V110 leert test_checklist_auto (Betreiber 16.12.2026) – nach Backup und Tabellenkopie
    const v110Delete = 'DELETE FROM `test_checklist_auto`';
    expect(db.executed.some((s) => s !== v110Delete && /\b(DROP|DELETE|TRUNCATE)\b/i.test(s))).toBe(false);
    const copyAt = db.executed.findIndex((s) => s.startsWith('CREATE TABLE `test_checklist_auto_bak_v110` AS SELECT'));
    expect(copyAt).toBeGreaterThanOrEqual(0);
    expect(copyAt).toBeLessThan(db.executed.indexOf(v110Delete));
  });

  it('benennt eine befüllte Alt-Tabelle niemals um', async () => {
    const db = dumpLike();
    db.tables.get('fraction_laboratory')!.rows = 3;
    await expect(runMigrations(db, MIGRATIONS, true)).rejects.toThrow(/3 Zeilen/);
    expect(db.tables.has('fraction_laboratory_legacy')).toBe(false);
  });

  it('lässt nur sichere Bezeichner zu', () => {
    expect(ident('account')).toBe('`account`');
    expect(() => ident('a`; DROP TABLE x')).toThrow();
  });
});

describe('V003 Knast-Gründe als Text', () => {
  const v003 = MIGRATIONS.find((m) => m.version === 3)!;
  const ctxFor = (types: Record<string, string>) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(_sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
        const t = types[String(p[1])];
        return (t ? [{ t }] : []) as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    const ctx = { db, allowStructural: false, log: () => undefined, tableExists: async () => true, columnExists: async () => false, rowCount: async () => 0, addColumnIfMissing: async (t: string, c: string) => (executed.push(`ADD ${t}.${c}`), true) };
    return { ctx, executed };
  };

  it('erweitert FLOAT-Spalten verlustfrei auf TEXT', async () => {
    const { ctx, executed } = ctxFor({ adminJailReason: 'float', cpjailReason: 'float' });
    await v003.up(ctx);
    expect(executed).toEqual([
      'ALTER TABLE `account` MODIFY COLUMN `adminJailReason` TEXT NULL DEFAULT NULL',
      'ALTER TABLE `account` MODIFY COLUMN `cpjailReason` TEXT NULL DEFAULT NULL',
    ]);
  });

  it('lässt Textspalten in Ruhe und legt fehlende an', async () => {
    const { ctx, executed } = ctxFor({ adminJailReason: 'text' });
    await v003.up(ctx);
    expect(executed).toEqual(['ADD account.cpjailReason']);
  });
});

describe('V004 Fingerabdruck-Spalten', () => {
  const v004 = MIGRATIONS.find((m) => m.version === 4)!;
  const run = async (filled: number, allow: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
        if (sql.includes('information_schema')) return (p[1] === 'fingerprint_expires_at' ? [{ t: 'datetime' }] : [{ t: 'float' }]) as unknown as T[];
        return [{ n: filled }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v004.up({ db, allowStructural: allow, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('stellt leere FLOAT-Spalten um, richtige bleiben', async () => {
    expect(await run(0, false)).toEqual([
      'ALTER TABLE `character_ammo_evidence` MODIFY COLUMN `fingerprint` VARCHAR(16) NULL DEFAULT NULL',
      'ALTER TABLE `character_lspd_information` MODIFY COLUMN `fingerprint` VARCHAR(16) NULL DEFAULT NULL',
    ]);
  });
  it('bricht bei vorhandenen Werten ohne Freigabe ab', async () => {
    await expect(run(2, false)).rejects.toThrow(/2 Werte/);
    expect(await run(2, true)).toHaveLength(2);
  });
});

describe('V005 Waffen-Schlüssel', () => {
  const v005 = MIGRATIONS.find((m) => m.version === 5)!;
  const run = async (cols: string[]) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return cols.map((c) => ({ c })) as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v005.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };

  it('erweitert den alten Schlüssel um isDuty/isSpecialDuty, ohne Daten anzufassen', async () => {
    const executed = await run(['character_id', 'weaponHash']);
    expect(executed).toEqual(['ALTER TABLE `character_weapons` DROP INDEX `character_id`, ADD UNIQUE KEY `character_id` (`character_id`, `weaponHash`, `isDuty`, `isSpecialDuty`)']);
  });

  it('ist idempotent', async () => {
    expect(await run(['character_id', 'weaponHash', 'isDuty', 'isSpecialDuty'])).toEqual([]);
  });
});

describe('V006 Mail-Spalten (DB-12)', () => {
  const v006 = MIGRATIONS.find((m) => m.version === 6)!;
  const run = async (filled: number, allow: boolean, type = 'float') => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('information_schema')) return [{ t: type }] as unknown as T[];
        return [{ n: filled }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v006.up({ db, allowStructural: allow, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('stellt leere FLOAT-Spalten sender/body auf Text um', async () => {
    expect(await run(0, false)).toEqual([
      'ALTER TABLE `character_emails` MODIFY COLUMN `sender` VARCHAR(255) NULL DEFAULT NULL',
      'ALTER TABLE `character_emails` MODIFY COLUMN `body` TEXT NULL DEFAULT NULL',
    ]);
    expect(await run(0, false, 'varchar')).toEqual([]);
  });
  it('bricht bei vorhandenen Werten ohne Freigabe ab', async () => {
    await expect(run(3, false)).rejects.toThrow(/3 Werte/);
    expect(await run(3, true)).toHaveLength(2);
  });
});

describe('V007 Materiallager-Schlüssel (DB-13)', () => {
  const v007 = MIGRATIONS.find((m) => m.version === 7)!;
  const run = async (hasIndex: boolean, dups: number, allow: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('STATISTICS')) return (hasIndex ? [{ x: 1 }] : []) as unknown as T[];
        return [{ n: dups }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v007.up({ db, allowStructural: allow, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('ergänzt den Schlüssel ohne Daten anzufassen; vorhanden → nichts', async () => {
    expect(await run(false, 0, false)).toEqual(['ALTER TABLE `house_expansion_inventory` ADD UNIQUE KEY `house_item` (`houseid`, `itemid`)']);
    expect(await run(true, 0, false)).toEqual([]);
  });
  it('doppelte Zeilen: ohne Freigabe Abbruch, mit Freigabe zusammenführen und Original behalten', async () => {
    await expect(run(false, 2, false)).rejects.toThrow(/2 doppelte/);
    const ex = await run(false, 2, true);
    // erlaubt: nur der abgeleitete _merged-Rest eines abgebrochenen Laufs (Audit 12.12.2026)
    expect(ex.some((s) => /DROP|DELETE|TRUNCATE/i.test(s) && !/^DROP TABLE IF EXISTS `\w+_merged`$/.test(s))).toBe(false);
    expect(ex[0]).toBe('DROP TABLE IF EXISTS `house_expansion_inventory_merged`');
    expect(ex[3]).toContain('`house_expansion_inventory_legacy`');
    expect(ex.at(-1)).toContain('ADD UNIQUE KEY');
  });
});

describe('V008 Spind-Schlüssel (DB-14)', () => {
  const v008 = MIGRATIONS.find((m) => m.version === 8)!;
  const run = async (indexed: string[], dups: number, allow: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
        if (sql.includes('STATISTICS')) return (indexed.includes(String(p[0])) ? [{ x: 1 }] : []) as unknown as T[];
        return [{ n: dups }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v008.up({ db, allowStructural: allow, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('ergänzt die Schlüssel beider Spinde; vorhandene bleiben', async () => {
    expect(await run([], 0, false)).toEqual([
      'ALTER TABLE `character_spind` ADD UNIQUE KEY `character_item` (`characterid`, `itemid`)',
      'ALTER TABLE `fraction_spind` ADD UNIQUE KEY `character_item` (`characterid`, `itemid`)',
    ]);
    expect(await run(['character_spind'], 0, false)).toHaveLength(1);
  });
  it('doppelte Zeilen nur mit Freigabe, nichts wird gelöscht', async () => {
    await expect(run([], 1, false)).rejects.toThrow(/1 doppelte/);
    const ex = await run([], 1, true);
    // erlaubt: nur der abgeleitete _merged-Rest eines abgebrochenen Laufs (Audit 12.12.2026)
    expect(ex.some((s) => /DROP|DELETE|TRUNCATE/i.test(s) && !/^DROP TABLE IF EXISTS `\w+_merged`$/.test(s))).toBe(false);
  });
});

describe('V009 Gift-Codes und Sonder-Caps (DB-16)', () => {
  const v009 = MIGRATIONS.find((m) => m.version === 9)!;
  const run = async (type: string, filled: number, allow: boolean) => {
    const executed: string[] = [];
    const added: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('DATA_TYPE')) return [{ t: type }] as unknown as T[];
        return [{ n: filled }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v009.up({
      db,
      allowStructural: allow,
      log: () => undefined,
      tableExists: async () => true,
      columnExists: async () => true,
      rowCount: async () => 0,
      addColumnIfMissing: async (t: string, c: string) => {
        added.push(`${t}.${c}`);
        return true;
      },
    });
    return { executed, added };
  };
  it('stellt die leere DATETIME-Spalte um und ergänzt die Cap-Spalten', async () => {
    const r = await run('datetime', 0, false);
    expect(r.executed).toEqual(['ALTER TABLE `redeem_codes` MODIFY COLUMN `created_by_name` VARCHAR(255) NULL DEFAULT NULL']);
    expect(r.added).toEqual(['fraction_special_cap.fractionID', 'fraction_special_cap.gtfCap', 'fraction_special_cap.fmedicCap']);
  });
  it('bereits VARCHAR: nichts umstellen; gefüllt nur mit Freigabe', async () => {
    expect((await run('varchar', 0, false)).executed).toEqual([]);
    await expect(run('datetime', 3, false)).rejects.toThrow(/3 Werte/);
    expect((await run('datetime', 3, true)).executed).toHaveLength(1);
  });
});

describe('V010 Schlüssel für Labor-Lager (BUG-95)', () => {
  const v010 = MIGRATIONS.find((m) => m.version === 10)!;
  const run = async (hasIndex: boolean, dups: number) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('STATISTICS')) return (hasIndex ? [{ x: 1 }] : []) as unknown as T[];
        if (sql.includes('information_schema.TABLES')) return [{ x: 1 }] as unknown as T[];
        return [{ n: dups }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v010.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => undefined } as never);
    return executed;
  };
  it('ergänzt den Schlüssel, wenn keine Dubletten da sind', async () => {
    expect(await run(false, 0)).toEqual(['ALTER TABLE `fraction_laboratory_inventory` ADD UNIQUE KEY `uniq_character_item` (`characterid`, `itemid`)']);
  });
  it('stoppt bei Dubletten, ändert nichts', async () => {
    await expect(run(false, 2)).rejects.toThrow(/2 doppelte/);
  });
  it('ist idempotent', async () => {
    expect(await run(true, 0)).toEqual([]);
  });

  it('V019 Geld: ohne erfolgreiches Backup ausgelassen, mit Backup kaufmännisch gerundet und auf BIGINT', async () => {
    const db = dumpLike();
    db.types.set('characters.moneyHand', { t: 'double', n: 'NO', d: '2500.00' });
    db.types.set('jobs.money', { t: 'double', n: 'NO', d: '13.53' });
    db.types.set('vehicles.price', { t: 'bigint', n: 'NO', d: null });
    let calls = 0;
    const failing = async () => (calls++, null);
    expect(await runMigrations(db, MIGRATIONS, true, failing)).not.toContain(19);
    expect(calls).toBe(1);
    expect(db.applied.has(19)).toBe(false);
    expect(db.executed.some((s) => s.includes('BIGINT'))).toBe(false);
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual(ALL_VERSIONS.filter((v) => v >= 19));
    const money = db.executed.filter((s) => s.includes('moneyHand'));
    expect(money[0]).toBe('UPDATE `characters` SET `moneyHand` = ROUND(CAST(`moneyHand` AS DECIMAL(20,2))) WHERE `moneyHand` <> ROUND(`moneyHand`)');
    expect(money[1]).toBe('ALTER TABLE `characters` MODIFY COLUMN `moneyHand` BIGINT NOT NULL DEFAULT 2500');
    expect(db.executed.some((s) => s.endsWith('MODIFY COLUMN `money` BIGINT NOT NULL DEFAULT 14'))).toBe(true);
    expect(db.executed.some((s) => s.includes('`vehicles` MODIFY'))).toBe(false); // schon BIGINT
    expect(db.executed.some((s) => /(vehiclePayment|farming_sell).*(BIGINT|ROUND)/.test(s))).toBe(false); // Sätze bleiben mit Cent
    // V021: Dreck-Preis nur vom alten Wert 5,40 auf 3,60 (Phase 3 Wirtschaft)
    expect(db.executed).toContain('UPDATE `farming_sell` SET `price` = 3.6 WHERE `itemID` = 104 AND `price` = 5.4');
  });
});

/* ---------- V032–V040 (Runde 12.12.2026) ---------- */

/** Kontext mit frei steuerbaren Abfrageantworten; protokolliert alle Änderungen */
function scriptedCtx(answer: (sql: string, p: readonly SqlParam[]) => Row[], opts: { tables?: string[]; columns?: string[]; affected?: (sql: string) => number; failOn?: RegExp } = {}) {
  const executed: { sql: string; p: readonly SqlParam[] }[] = [];
  const logs: string[] = [];
  const db: Queryable = {
    async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
      return answer(sql, p) as T[];
    },
    async execute(sql: string, p: readonly SqlParam[] = []) {
      if (opts.failOn?.test(sql)) throw new Error('simulierter Fehler');
      executed.push({ sql, p });
      return { affectedRows: opts.affected?.(sql) ?? 1, insertId: 0 };
    },
  };
  const ctx = {
    db,
    allowStructural: false,
    log: (m: string) => void logs.push(m),
    tableExists: async (t: string) => (opts.tables ? opts.tables.includes(t) : true),
    columnExists: async (t: string, c: string) => (opts.columns ? opts.columns.includes(`${t}.${c}`) : true),
    rowCount: async () => 0,
    addColumnIfMissing: async (t: string, c: string, d: string) => {
      if (opts.columns?.includes(`${t}.${c}`)) return false;
      executed.push({ sql: `ADD ${t}.${c} ${d}`, p: [] });
      return true;
    },
  };
  return { ctx, executed, logs };
}
const mig = (v: number) => MIGRATIONS.find((m) => m.version === v)!;

describe('V032 Weed-Erntemenge (OPEN-D3)', () => {
  it('legt die Spalte nur an, wenn sie fehlt', async () => {
    const a = scriptedCtx(() => [], { columns: [] });
    await mig(32).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([expect.stringMatching(/^ADD weed_plant\.giveAmountMax TINYINT UNSIGNED NULL DEFAULT NULL/)]);
    const b = scriptedCtx(() => [], { columns: ['weed_plant.giveAmountMax'] });
    await mig(32).up(b.ctx);
    expect(b.executed).toEqual([]);
  });
});

describe('V033 Items 322–376 (DB-11)', async () => {
  const { MISSING_ITEMS, ITEM_INSERT_SQL } = await import('../src/server/migrations/v032-gameplay-data');
  const { WEAPON_NAMES } = await import('../src/server/weapons/hashes');
  const { PACK_STATE } = await import('../src/server/weapons/pack');
  it('fügt nur per INSERT IGNORE ein (überschreibt nie), IDs im Bereich und eindeutig', async () => {
    const a = scriptedCtx(() => []);
    await mig(33).up(a.ctx);
    expect(a.executed).toHaveLength(MISSING_ITEMS.length);
    expect(a.executed.every((e) => e.sql === ITEM_INSERT_SQL && e.sql.startsWith('INSERT IGNORE'))).toBe(true);
    const ids = MISSING_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id >= 322 && id <= 376)).toBe(true);
    for (const unused of [353, 358, 359, 360, 361, 364, 367, 369, 370]) expect(ids).not.toContain(unused);
    expect(MISSING_ITEMS.every((i) => i.name.length <= 64 && i.image.length <= 128)).toBe(true);
  });
  it('jede Staatswaffe/-munition aus pack.ts existiert, mit „Beamten“ (Dienst-Sperre), gültigem Waffennamen und Magazingröße', () => {
    const byId = new Map(MISSING_ITEMS.map((i) => [i.id, i]));
    for (const [weapon, e] of Object.entries(PACK_STATE)) {
      const w = byId.get(e.item)!;
      expect(w, `Waffe ${weapon}`).toBeDefined();
      expect(w.type).toBe(3);
      expect(w.v1).toBe(weapon);
      expect(w.name).toContain('Beamten');
      if (e.mag) {
        const a = byId.get(e.mag.item)!;
        expect(a.type).toBe(4);
        expect(a.v1).toBe(weapon);
        expect(Number(a.v2)).toBe(e.mag.size);
        expect(a.name).toContain('Beamten');
      }
    }
    for (const i of MISSING_ITEMS.filter((x) => x.type === 3 || x.type === 4)) expect(WEAPON_NAMES).toContain(i.v1);
    expect(byId.get(365)!.name).toBe('Beamten Verbandskasten');
    expect(byId.get(366)!.name).toBe('Beamten Reparaturkasten');
    expect(byId.get(337)!.name).not.toContain('Beamten'); // zivil (Ankauf Waffenhändler)
  });
  it('ohne Tabelle nichts', async () => {
    const a = scriptedCtx(() => [], { tables: [] });
    await mig(33).up(a.ctx);
    expect(a.executed).toEqual([]);
  });
});

describe('V034 Szenarien (OPEN-D7)', async () => {
  const { SZENARIO_DATA, SZENARIO_UPDATE_SQL, SZENARIO_FLAGS_SQL } = await import('../src/server/migrations/v032-gameplay-data');
  it('füllt nur leere Felder und setzt Freigaben nur, solange beide 0 sind', async () => {
    const a = scriptedCtx(() => []);
    await mig(34).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual(SZENARIO_DATA.flatMap(() => [SZENARIO_UPDATE_SQL, SZENARIO_FLAGS_SQL]));
    expect(SZENARIO_UPDATE_SQL).toMatch(/COALESCE\(NULLIF\(TRIM\(`locations_json`\), ''\), \?\)/);
    expect(SZENARIO_FLAGS_SQL).toContain('`isBadfrak` = 0 AND `isZivi` = 0');
    expect(mig(34).backupFirst).toBe(true);
  });
  it('Daten passen zum Lader (parseSzenario) und zu den Lager-Regeln', async () => {
    const g = globalThis as Record<string, unknown>;
    g.GetConvar ??= (_n: string, fb: string) => fb;
    g.on ??= () => undefined;
    g.onNet ??= () => undefined;
    const sz = await import('../src/server/fraction/szenario');
    const a = scriptedCtx(() => []);
    await mig(34).up(a.ctx);
    const used = new Set<number>([1, 7, 71, 72, 119, 120, 128, 129, 208, 228, 233, 315]); // live in item_list vorhanden
    for (let i = 0; i < SZENARIO_DATA.length; i++) {
      const d = SZENARIO_DATA[i]!;
      const p = a.executed[i * 2]!.p;
      const parsed = sz.parseSzenario({ id: d.id, name: p[0], min_online_json: p[1], storage_items_json: p[2], notify_fraction_ids: p[3], notify_message: p[4], locations_json: p[5], isBadfrak: d.isBadfrak, isZivi: d.isZivi });
      expect(parsed.locations.filter((l) => l.type === 'trigger')).toHaveLength(parsed.storageConfig.length);
      for (const l of parsed.locations) expect(l.storageIndex).toBeLessThan(parsed.storageConfig.length);
      for (const list of parsed.storageConfig) for (const e of list) {
        expect(used.has(e.itemId)).toBe(true);
        expect(e.min).toBeLessThanOrEqual(e.max);
      }
      expect(parsed.notifyFractionIds).toEqual(expect.arrayContaining([2, 3]));
      // Wer starten darf, muss das Lager auch öffnen können (szenario.ts RULES)
      const starter = d.id === sz.SZ_HUMANLABS ? 31 : d.id === sz.SZ_STATEBANK ? 12 : 0;
      expect(sz.fractionAllowed(parsed, starter)).toBe(true);
      expect(sz.fractionAllowed(parsed, 2)).toBe(false);
    }
    expect(sz.fractionAllowed(sz.parseSzenario({ id: 3, isBadfrak: 0, isZivi: 1 }), 12)).toBe(false); // Flecca: nur Zivilisten (Lager ≤ 0)
  });
});

describe('V035 Händler (OPEN-D5)', async () => {
  const { DEALER_ORPHAN_SQL } = await import('../src/server/migrations/v032-gameplay-data');
  const dealers = [
    { id: 1, x: 10, y: 10, z: 1 },
    { id: 3, x: 20, y: 20, z: 1 },
    { id: 6, x: 20, y: 20, z: 1 },
    { id: 7, x: 10, y: 10, z: 1 },
  ];
  const spots = [
    { x: 10, y: 10, z: 1, r: 0 },
    { x: 20, y: 20, z: 1, r: 0 },
    { x: 30, y: 30, z: 1, r: 90 },
    { x: 40, y: 40, z: 1, r: 180 },
  ];
  const answer = (sql: string) => (sql.includes('FROM `dealer_position`') ? spots : sql.includes('FROM `dealer`') ? dealers.map((d) => ({ ...d })) : []);
  it('neutralisiert Händler ohne existierende Fraktion und trennt doppelte Plätze auf freie dealer_position', async () => {
    const a = scriptedCtx(answer);
    await mig(35).up(a.ctx);
    expect(a.executed[0]!.sql).toBe(DEALER_ORPHAN_SQL);
    const moves = a.executed.slice(1);
    expect(moves.map((m) => m.p)).toEqual([
      [30, 30, 1, 90, 6],
      [40, 40, 1, 180, 7],
    ]);
    expect(a.executed.some((e) => /DELETE|DROP/i.test(e.sql))).toBe(false);
  });
  it('getrennte Händler bleiben unverändert (idempotent)', async () => {
    const a = scriptedCtx((sql) => (sql.includes('FROM `dealer_position`') ? spots : sql.includes('FROM `dealer`') ? [dealers[0], dealers[1]] : []));
    await mig(35).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([DEALER_ORPHAN_SQL]);
  });
});

describe('V036–V038 DB-05', async () => {
  const db05 = await import('../src/server/migrations/v036-db05');
  it('Primärschlüssel: eindeutiger NOT-NULL-Index → PK, id ohne Duplikate → PK, sonst neue id; Archivtabellen bleiben', async () => {
    const answer = (sql: string, p: readonly SqlParam[]): Row[] => {
      if (sql === db05.NO_PK_TABLES_SQL) return ['inv', 'logs', 'withid', 'dupid', 'backup_x', 'old_legacy', 'nullable_uk'].map((t) => ({ t }));
      if (sql === db05.UNIQUE_INDEX_SQL) {
        if (p[0] === 'inv') return [{ i: 'character_id', c: 'character_id', n: '' }, { i: 'character_id', c: 'item_ID', n: '' }];
        if (p[0] === 'nullable_uk') return [{ i: 'character_item', c: 'characterid', n: 'YES' }];
        return [];
      }
      if (sql === db05.ID_COLUMN_SQL) return p[0] === 'withid' || p[0] === 'dupid' ? [{ n: 'NO' }] : [];
      if (sql.includes('COUNT(DISTINCT')) return [{ n: sql.includes('`dupid`') ? 3 : 0 }];
      throw new Error('unerwartet ' + sql);
    };
    const a = scriptedCtx(answer);
    await mig(36).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([
      'ALTER TABLE `inv` DROP INDEX `character_id`, ADD PRIMARY KEY (`character_id`, `item_ID`)',
      'ALTER TABLE `logs` ADD COLUMN `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY',
      'ALTER TABLE `withid` ADD PRIMARY KEY (`id`)',
      'ALTER TABLE `nullable_uk` ADD COLUMN `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY',
    ]);
    expect(a.logs.some((l) => l.startsWith('dupid:'))).toBe(true);
    expect(mig(36).backupFirst).toBe(true);
  });
  it('Primärschlüssel: braucht ein Fremdschlüssel den Index, bleibt er und der PK kommt dazu', async () => {
    const a = scriptedCtx(
      (sql, p) => (sql === db05.NO_PK_TABLES_SQL ? [{ t: 'inv' }] : sql === db05.UNIQUE_INDEX_SQL && p[0] === 'inv' ? [{ i: 'k', c: 'a', n: '' }] : []),
      { failOn: /DROP INDEX/ },
    );
    await mig(36).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual(['ALTER TABLE `inv` ADD PRIMARY KEY (`a`)']);
  });
  it('Zeichensatz: alle abweichenden Tabellen auf utf8mb4_general_ci, Fehler einer Tabelle stoppt die anderen nicht', async () => {
    const a = scriptedCtx((sql) => (sql === db05.CHARSET_TABLES_SQL ? ['a', 'b', 'backup_20261211_x', 'c'].map((t) => ({ t })) : []), { failOn: /`b` CONVERT/ });
    await mig(37).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([
      'ALTER TABLE `a` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci',
      'ALTER TABLE `c` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci',
    ]);
    expect(a.logs.some((l) => l.startsWith('FEHLER') && l.includes('b ('))).toBe(true);
  });
  it('0000-00-00: Spalte nullable (Standard NULL), Nullwerte → NULL; saubere Spalten unverändert', async () => {
    const cols = [
      { t: 'account', c: 'timeban', ty: 'datetime', nl: 'NO', d: "'0000-00-00 00:00:00'", x: '', cm: '' },
      { t: 'account', c: 'created', ty: 'datetime', nl: 'NO', d: 'current_timestamp()', x: '', cm: '' },
      { t: 'szenario', c: 'lastDone', ty: 'datetime', nl: 'NO', d: 'current_timestamp()', x: 'on update current_timestamp()', cm: "Ende 'Cooldown'" },
    ];
    const a = scriptedCtx((sql) => (sql === db05.DATE_COLUMNS_SQL ? cols : sql.includes('`timeban`') ? [{ n: 4 }] : sql.includes('`lastDone`') ? [{ n: 1 }] : [{ n: 0 }]));
    await mig(38).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([
      'ALTER TABLE `account` MODIFY COLUMN `timeban` datetime NULL DEFAULT NULL',
      "UPDATE `account` SET `timeban` = NULL WHERE CAST(`timeban` AS CHAR) LIKE '0000-00-00%'",
      "ALTER TABLE `szenario` MODIFY COLUMN `lastDone` datetime NULL DEFAULT current_timestamp() ON UPDATE CURRENT_TIMESTAMP COMMENT 'Ende ''Cooldown'''",
      "UPDATE `szenario` SET `lastDone` = NULL WHERE CAST(`lastDone` AS CHAR) LIKE '0000-00-00%'",
    ]);
  });
});

describe('V039 Fort Zancudo → Army, V040 Index Fraktionskasse', () => {
  it('stellt nur DOJ-Zancudo-Garagen um, Standardgarage nur vom Standard aus, DOJ-Fahrzeuge werden nur gemeldet', async () => {
    const a = scriptedCtx((sql) => (sql.includes('FROM `fraction`') ? [{ x: 1 }] : sql.includes('character_vehicles') ? [{ n: 2 }] : []));
    await mig(39).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([
      'UPDATE `garages` SET `fractionID` = 7 WHERE `garageName` LIKE ? AND `fractionID` = 6',
      'UPDATE `fraction` f JOIN `garages` g ON g.`garageName` = ? AND g.`fractionID` = 7 SET f.`fractionGarage` = g.`id` WHERE f.`id` = 7 AND (f.`fractionGarage` IS NULL OR f.`fractionGarage` = 6)',
    ]);
    expect(a.executed.some((e) => e.sql.includes('character_vehicles'))).toBe(false);
    expect(a.logs.some((l) => l.includes('2 DOJ-Fahrzeuge'))).toBe(true);
  });
  it('ohne Army nichts', async () => {
    const a = scriptedCtx(() => []);
    await mig(39).up(a.ctx);
    expect(a.executed).toEqual([]);
  });
  it('Index nur, wenn die Spalten existieren (CREATE INDEX IF NOT EXISTS)', async () => {
    const a = scriptedCtx(() => []);
    await mig(40).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual(['CREATE INDEX IF NOT EXISTS `idx_lfm_char_frac_date` ON `log_fraction_money` (`characterID`, `fractionID`, `date`)']);
    const b = scriptedCtx(() => [], { columns: ['log_fraction_money.characterID'] });
    await mig(40).up(b.ctx);
    expect(b.executed).toEqual([]);
  });
});

/* ---------- V041–V043 (Betreiber-Entscheidungen 12.12.2026) ---------- */
describe('V041 Fort Zancudo → Army (Türen, Umkleide, Equip, Jumppoint)', async () => {
  const fx = await import('../src/server/migrations/v041-data-fixes');
  it('stellt nur Zancudo-Einträge mit DOJ (6) um, Einträge mit „DOJ“ im Namen bleiben', async () => {
    const a = scriptedCtx((sql) => (sql.includes('FROM `fraction`') ? [{ x: 1 }] : sql.startsWith('SELECT `id`') ? [{ id: 700 }, { id: 701 }] : []));
    await mig(41).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([
      "UPDATE `doors` SET `fraction_id` = 7 WHERE `name` LIKE '%Zancudo%' AND `name` NOT LIKE '%DOJ%' AND `fraction_id` = 6",
      "UPDATE `cloth_change` SET `fracID` = 7 WHERE `Name` LIKE '%Zancudo%' AND `Name` NOT LIKE '%DOJ%' AND `fracID` = 6",
      "UPDATE `fraction_interaction` SET `fractionID` = 7 WHERE `name` LIKE '%Zancudo%' AND `name` NOT LIKE '%DOJ%' AND `fractionID` = 6",
      "UPDATE `jumppoint` SET `fractionID` = 7 WHERE `description` LIKE '%Zancudo%' AND `description` NOT LIKE '%DOJ%' AND `fractionID` = 6",
    ]);
    expect(fx.ZANCUDO_TARGETS).toHaveLength(4);
    expect(mig(41).backupFirst).toBe(true);
  });
  it('schon umgestellt (keine Treffer) oder ohne Army: nichts; Fehler einer Tabelle stoppt die anderen nicht', async () => {
    const a = scriptedCtx((sql) => (sql.includes('FROM `fraction`') ? [{ x: 1 }] : []));
    await mig(41).up(a.ctx);
    expect(a.executed).toEqual([]);
    const b = scriptedCtx(() => []);
    await mig(41).up(b.ctx);
    expect(b.executed).toEqual([]);
    const c = scriptedCtx((sql) => (sql.includes('FROM `fraction`') ? [{ x: 1 }] : sql.startsWith('SELECT `id`') ? [{ id: 69 }] : []), { failOn: /`cloth_change`/ });
    await mig(41).up(c.ctx);
    expect(c.executed).toHaveLength(3);
    expect(c.logs.some((l) => l.startsWith('FEHLER cloth_change'))).toBe(true);
  });
});

describe('V042 Primärschlüssel acp_questions / server_informations', async () => {
  const fx = await import('../src/server/migrations/v041-data-fixes');
  const answer = (acp: Row, si: Row) => (sql: string) => (sql.includes('TABLE_CONSTRAINTS') ? [] : sql === fx.ACP_STATE_SQL ? [acp] : sql === fx.SI_STATE_SQL ? [si] : []);
  it('Live-Stand: PK (id, qid), server_informations leer → nur NOT NULL + PK', async () => {
    const a = scriptedCtx(answer({ nq: '0', dup: 0 }, { nn: null, dup: 0, top: 25 }));
    await mig(42).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([fx.ACP_PK_SQL, fx.SI_PK_SQL]);
    expect(mig(42).backupFirst).toBe(true);
  });
  it('NULL-IDs bekommen neue IDs oberhalb von 25, (id, qid) nicht eindeutig → rowId; nichts wird gelöscht', async () => {
    const a = scriptedCtx(answer({ nq: '1', dup: 0 }, { nn: '2', dup: 0, top: 25 }));
    await mig(42).up(a.ctx);
    expect(a.executed).toEqual([
      { sql: fx.ACP_ROWID_SQL, p: [] },
      { sql: fx.SI_FILL_SQL, p: [26] },
      { sql: fx.SI_FILL_SQL, p: [27] },
      { sql: fx.SI_PK_SQL, p: [] },
    ]);
    expect(a.executed.some((e) => /DELETE|DROP/i.test(e.sql))).toBe(false);
  });
  it('doppelte server_informations-IDs → ausgelassen; vorhandener PK → nichts', async () => {
    const a = scriptedCtx(answer({ nq: 0, dup: 0 }, { nn: 0, dup: 1, top: 25 }));
    await mig(42).up(a.ctx);
    expect(a.executed.map((e) => e.sql)).toEqual([fx.ACP_PK_SQL]);
    expect(a.logs.some((l) => l.includes('doppelte IDs'))).toBe(true);
    const b = scriptedCtx((sql) => (sql.includes('TABLE_CONSTRAINTS') ? [{ x: 1 }] : []));
    await mig(42).up(b.ctx);
    expect(b.executed).toEqual([]);
  });
});

describe('V043 Kaputte Umlaute (Mojibake)', async () => {
  const fx = await import('../src/server/migrations/v041-data-fixes');
  it('repariert einfache und doppelte Mojibake (Live-Beispiele), cp1252-Zeichen und Emojis', () => {
    expect(fx.repairMojibake('GÃ¤rtner')).toBe('Gärtner');
    expect(fx.repairMojibake('MÃ¼llmann')).toBe('Müllmann');
    expect(fx.repairMojibake('Ãœbermacht Oracle')).toBe('Übermacht Oracle');
    expect(fx.repairMojibake('MermaidÂ´s Curse')).toBe('Mermaid´s Curse');
    expect(fx.repairMojibake('wÃƒÂ¤hrend erschieÃƒÅ¸t')).toBe('während erschießt');
    expect(fx.repairMojibake('StraÃŸe â€“ â€žHalloâ€œ 5 â‚¬')).toBe('Straße – „Hallo“ 5 €');
    expect(fx.repairMojibake('ðŸ˜€')).toBe('😀');
  });
  it('lässt korrekte Texte unverändert, auch gemischt mit Mojibake', () => {
    for (const ok of ['Gärtner', 'Größe – „Test“ 5 € 😀', 'São Paulo', 'Ä Ö Ü ß', 'Ã', 'Â ', '?? kaputt ??', 'Café']) expect(fx.repairMojibake(ok)).toBe(ok);
    expect(fx.repairMojibake('Größe und GrÃ¶ÃŸe')).toBe('Größe und Größe');
  });
  it('schreibt je Zeile über den Primärschlüssel mit altem Wert als Bedingung, Archivtabellen bleiben', async () => {
    const a = scriptedCtx((sql, p) => {
      if (sql === fx.TEXT_COLUMNS_SQL) return [{ t: 'jobs', c: 'name' }, { t: 'backup_jobs', c: 'name' }, { t: 'nopk', c: 'txt' }, { t: 'islandv_schema_migrations', c: 'name' }];
      if (sql === fx.PK_COLUMNS_SQL) return p[0] === 'jobs' ? [{ c: 'jobID' }] : [];
      if (sql.includes('FROM `jobs`')) return [{ k0: 1, v: 'GÃ¤rtner' }, { k0: 2, v: 'Gärtner' }];
      if (sql.includes('FROM `nopk`')) return [{ v: 'HÃ¤ndler' }, { v: 'HÃ¤ndler' }];
      throw new Error('unerwartet ' + sql);
    });
    await mig(43).up(a.ctx);
    expect(a.executed).toEqual([
      { sql: 'UPDATE `jobs` SET `name` = ? WHERE `jobID` = ? AND `name` = ? COLLATE utf8mb4_bin', p: ['Gärtner', 1, 'GÃ¤rtner'] },
      { sql: 'UPDATE `nopk` SET `txt` = ? WHERE `txt` = ? COLLATE utf8mb4_bin', p: ['Händler', 'HÃ¤ndler'] },
    ]);
    expect(fx.mojibakeCandidatesSql('jobs', 'name', ['jobID'])).toBe('SELECT `jobID` AS `k0`, `name` AS `v` FROM `jobs` WHERE CONVERT(`name` USING utf8mb4) COLLATE utf8mb4_bin REGEXP ?');
    expect(mig(43).backupFirst).toBe(true);
  });
  it('Fehler je Zeile werden gezählt und gemeldet, die übrigen laufen weiter', async () => {
    const a = scriptedCtx(
      (sql) => (sql === fx.TEXT_COLUMNS_SQL ? [{ t: 'a', c: 'x' }] : sql === fx.PK_COLUMNS_SQL ? [{ c: 'id' }] : [{ k0: 1, v: 'Ã¤' }, { k0: 2, v: 'Ã¶' }]),
      { failOn: /`a`/ },
    );
    await mig(43).up(a.ctx);
    expect(a.logs.some((l) => l.includes('2 fehlgeschlagen'))).toBe(true);
    expect(a.logs.some((l) => l.includes('FEHLER: 2'))).toBe(true);
  });
  it('SQL-Vorauswahl erfasst die Startzeichen (MariaDB-PCRE-Syntax)', () => {
    expect(fx.MOJIBAKE_SQL_PATTERN.startsWith('[\\x{C2}-\\x{F4}][\\x{80}-\\x{BF}')).toBe(true);
    expect(fx.MOJIBAKE_SQL_PATTERN).toContain('\\x{20AC}');
  });
});

describe('V077 Index character_emails (Gesamtprüfung 13.12.2026, Performance)', () => {
  const v077 = MIGRATIONS.find((m) => m.version === 77)!;
  const run = async (exists: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [] as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v077.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => exists, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('legt (character_id, read) rein additiv und wiederholbar an', async () => {
    expect(v077.name).toBe('email_index');
    expect(await run(true)).toEqual(['CREATE INDEX IF NOT EXISTS `idx_emails_char_read` ON `character_emails` (`character_id`, `read`)']);
  });
  it('überspringt ohne Tabelle', async () => {
    expect(await run(false)).toEqual([]);
  });
});

describe('V084 Index social_posts (Gesamtprüfung 13.12.2026, Performance Runde 2)', () => {
  const v084 = MIGRATIONS.find((m) => m.version === 84)!;
  const run = async (exists: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [] as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v084.up({ db, allowStructural: false, log: () => undefined, tableExists: async (t) => exists && t === 'social_posts', columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('legt (character_id, deleted_at, id) rein additiv und wiederholbar an', async () => {
    expect(v084.name).toBe('social_feed_index');
    expect(await run(true)).toEqual(['CREATE INDEX IF NOT EXISTS `idx_social_posts_author_feed` ON `social_posts` (`character_id`, `deleted_at`, `id`)']);
  });
  it('überspringt ohne Tabelle', async () => {
    expect(await run(false)).toEqual([]);
  });
});

describe('V079 log_smuggling.result „invalid“ (Gesamtprüfung 13.12.2026, Schmuggel)', () => {
  const v079 = MIGRATIONS.find((m) => m.version === 79)!;
  const run = async (exists: boolean, columnType: string) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [{ t: columnType }] as unknown as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v079.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => exists, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  const OLD = "enum('started','delivered','dead','left','timeout','lost','cancelled')";
  it('hängt „invalid“ additiv ans ENUM an (bestehende Werte bleiben in derselben Reihenfolge)', async () => {
    expect(v079.name).toBe('smuggling_invalid_result');
    expect(await run(true, OLD)).toEqual([
      "ALTER TABLE `log_smuggling` MODIFY COLUMN `result` ENUM('started','delivered','dead','left','timeout','lost','cancelled','invalid') NOT NULL",
    ]);
  });
  it('wiederholbar: schon vorhanden oder ohne Tabelle → nichts', async () => {
    expect(await run(true, OLD.replace(")", ",'invalid')"))).toEqual([]);
    expect(await run(false, OLD)).toEqual([]);
  });
});

describe('V081 Saison-Wertung (SEASON, 14.12.2026)', () => {
  const v081 = MIGRATIONS.find((m) => m.version === 81)!;
  const run = async (raceTimes: boolean) => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [] as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v081.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => raceTimes, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    return executed;
  };
  it('legt season_settlements (PK season_id) und season_results additiv an, dazu den Saison-Index auf race_times', async () => {
    expect(v081.name).toBe('season_scoring');
    const sql = await run(true);
    expect(sql).toHaveLength(3);
    expect(sql[0]).toMatch(/^CREATE TABLE IF NOT EXISTS `season_settlements`[\s\S]*PRIMARY KEY \(`season_id`\)/);
    expect(sql[1]).toMatch(/^CREATE TABLE IF NOT EXISTS `season_results`[\s\S]*PRIMARY KEY \(`season_id`, `board`, `place`\)[\s\S]*KEY `idx_season_results_pending` \(`character_id`, `notified`\)/);
    expect(sql[2]).toBe('CREATE INDEX IF NOT EXISTS `idx_race_times_season` ON `race_times` (`created_at`, `track_id`, `character_id`, `time_ms`, `invalidated_at`)');
    for (const s of sql.slice(0, 2)) expect(s).toContain('utf8mb4_general_ci');
  });
  it('ohne race_times nur die beiden Tabellen (wiederholbar)', async () => {
    expect(await run(false)).toHaveLength(2);
  });
});

describe('V082 Szenario-Begegnung (SZCAP, 14.12.2026)', () => {
  const v082 = MIGRATIONS.find((m) => m.version === 82)!;
  const run = async (exists: boolean, present: readonly string[] = []) => {
    const added: { table: string; column: string; definition: string }[] = [];
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [] as T[];
      },
      async execute(sql: string) {
        executed.push(sql);
        return { affectedRows: 0, insertId: 0 };
      },
    };
    await v082.up({
      db,
      allowStructural: false,
      log: () => undefined,
      tableExists: async (t) => exists && t === 'szenario_result',
      columnExists: async (_t, c) => present.includes(c),
      rowCount: async () => 0,
      addColumnIfMissing: async (table, column, definition) => {
        if (present.includes(column)) return false;
        added.push({ table, column, definition });
        return true;
      },
    });
    return { added, executed };
  };
  it('ergänzt szenario_result rein additiv um Spitzen, Gefecht, Lebende, Ausgang und Wertungsgrund', async () => {
    expect(v082.name).toBe('szenario_encounter');
    const { added, executed } = await run(true);
    expect(executed).toEqual([]); // nur über addColumnIfMissing, nichts gelöscht/geändert
    expect(added.map((a) => a.column)).toEqual([
      'state_members_peak',
      'bad_members_peak',
      'state_vehicles_peak',
      'bad_vehicles_peak',
      'fight',
      'state_alive',
      'bad_alive',
      'outcome',
      'reason',
    ]);
    expect(added.every((a) => a.table === 'szenario_result' && /DEFAULT (0|NULL)/.test(a.definition))).toBe(true);
  });
  it('wiederholbar: vorhandene Spalten bleiben, ohne Tabelle nichts', async () => {
    expect((await run(true, ['state_members_peak', 'fight'])).added).toHaveLength(7);
    expect((await run(false)).added).toEqual([]);
  });
});

describe('V083 Szenario-Beteiligte (SZCAP, Betreiber-Entscheidung 14.12.2026)', () => {
  const v083 = MIGRATIONS.find((m) => m.version === 83)!;
  const run = async (exists: boolean, present: readonly string[] = []) => {
    const added: { table: string; column: string; definition: string }[] = [];
    const executed: string[] = [];
    await v083.up({
      db: {
        async query<T extends Row = Row>(): Promise<T[]> {
          return [] as T[];
        },
        async execute(sql: string) {
          executed.push(sql);
          return { affectedRows: 0, insertId: 0 };
        },
      },
      allowStructural: false,
      log: () => undefined,
      tableExists: async (t) => exists && t === 'szenario_result',
      columnExists: async (_t, c) => present.includes(c),
      rowCount: async () => 0,
      addColumnIfMissing: async (table, column, definition) => {
        if (present.includes(column)) return false;
        added.push({ table, column, definition });
        return true;
      },
    });
    return { added, executed };
  };
  it('ergänzt szenario_result rein additiv um die Beteiligten je Seite', async () => {
    expect(v083.name).toBe('szenario_involved');
    const { added, executed } = await run(true);
    expect(executed).toEqual([]);
    expect(added.map((a) => a.column)).toEqual(['state_involved', 'bad_involved']);
    expect(added.every((a) => a.table === 'szenario_result' && /NOT NULL DEFAULT 0/.test(a.definition))).toBe(true);
  });
  it('wiederholbar: vorhandene Spalten bleiben, ohne Tabelle nichts', async () => {
    expect((await run(true, ['state_involved'])).added.map((a) => a.column)).toEqual(['bad_involved']);
    expect((await run(false)).added).toEqual([]);
  });
});

describe('V080 CRIMEX Wertsachen + Hehler „für alle“ (13.12.2026)', () => {
  const v080 = MIGRATIONS.find((m) => m.version === 80)!;
  it('rein additiv: nur INSERT IGNORE und CREATE TABLE IF NOT EXISTS (Details: tests/crimex-fence.test.ts)', async () => {
    const executed: string[] = [];
    const db: Queryable = {
      async query<T extends Row = Row>(): Promise<T[]> {
        return [];
      },
      async execute(sql: string) {
        executed.push(sql.trim());
        return { affectedRows: 1, insertId: 0 };
      },
    };
    await v080.up({ db, allowStructural: false, log: () => undefined, tableExists: async () => true, columnExists: async () => true, rowCount: async () => 0, addColumnIfMissing: async () => false });
    expect(v080.name).toBe('crimex-valuables-fence');
    expect(executed.length).toBe(10);
    expect(executed.every((s) => /^(INSERT IGNORE|CREATE TABLE IF NOT EXISTS)/.test(s))).toBe(true);
  });
});
