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
    if (sql.startsWith('SELECT COUNT(*)')) {
      const t = /`(\w+)`/.exec(sql)![1]!;
      return [{ c: this.tables.get(t)?.rows ?? 0 }] as unknown as T[];
    }
    if (sql.startsWith('SELECT 1 FROM `walkingstylelist`')) return (this.walkClips.has(String(p[0])) ? [{}] : []) as T[];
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

describe('Migrationen', () => {
  it('bricht ohne Freigabe für strukturelle Änderungen ab und löscht nichts', async () => {
    const db = dumpLike();
    await expect(runMigrations(db, MIGRATIONS, false)).rejects.toThrow(/Backup/);
    expect(db.executed.some((s) => /DROP|DELETE|TRUNCATE/i.test(s))).toBe(false);
    expect(db.tables.has('fraction_laboratory')).toBe(true);
  });

  it('läuft mit Freigabe vollständig und ist danach idempotent', async () => {
    const db = dumpLike();
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
    expect(db.executed.some((s) => s.includes("CREATE TABLE IF NOT EXISTS `character_easter_progress`"))).toBe(true);
    expect(db.executed.some((s) => s.includes("CREATE TABLE IF NOT EXISTS `character_christmas`"))).toBe(true);
    expect(db.tables.get('account')!.cols.has('password_v2')).toBe(true);
    expect(db.tables.get('character_weapons')!.cols.has('isDuty')).toBe(true);
    expect(db.tables.has('fraction_laboratory_legacy')).toBe(true);
    expect(db.tables.get('characters')!.cols.has('walkingStyle')).toBe(true);
    expect(db.executed.filter((s) => s.startsWith('INSERT INTO `walkingstylelist`')).length).toBe(54);
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual([]);
    expect(db.executed.some((s) => /DROP|DELETE|TRUNCATE/i.test(s))).toBe(false);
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
    expect(await runMigrations(db, MIGRATIONS, true, async () => 'backup.sql')).toEqual([19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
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
