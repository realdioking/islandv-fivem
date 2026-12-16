import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRACTION_NAME_MIGRATIONS, NAME_COLUMNS, RENAMES } from '../src/server/migrations/v107-fraction-names';

/** RENAME 16.12.2026: LSMD/LSPD/DOJ → SAMD/SAPD/GOV (sichtbare Namen; Kennungen bleiben). */
const apply = (s: string) => RENAMES.reduce((v, [p, r]) => v.replace(new RegExp(p.replace('(?-i)', ''), 'g'), r), s);

describe('V107 Anzeigenamen der Fraktionen', () => {
  it('ersetzt ganzwortig und nur in Großschreibung', () => {
    expect(apply('LSPD Eingangstür Doppeltür links')).toBe('SAPD Eingangstür Doppeltür links');
    expect(apply('LSMD 1.OG/Links HELI')).toBe('SAMD 1.OG/Links HELI');
    expect(apply('DOJ IAA OFFICE Equip')).toBe('GOV IAA OFFICE Equip');
    expect(apply('LSPD-Heli')).toBe('SAPD-Heli');
    expect(apply('Department of Justice')).toBe('Government');
    expect(apply('Waffenkammer LSPD')).toBe('Waffenkammer SAPD');
    for (const keep of ['LSPDX', 'Doj', 'lspd', 'SAPD Garage', 'Los Santos Customs']) expect(apply(keep)).toBe(keep);
  });

  it('Muster beachten Groß-/Kleinschreibung in MariaDB und decken alle belegten Spalten ab', () => {
    for (const [p] of RENAMES) expect(p.startsWith('(?-i)')).toBe(true);
    expect(NAME_COLUMNS.map(([t]) => t)).toEqual(expect.arrayContaining(['doors', 'clothitem', 'jumppoint', 'vehicles_dumb', 'garages', 'fraction', 'blips', 'shop']));
    expect(FRACTION_NAME_MIGRATIONS.map((m) => [m.version, m.backupFirst])).toEqual([[107, true]]);
  });

  it('läuft mit Backup und nur über die Namensspalten (Fake-DB)', async () => {
    const sql: string[] = [];
    const ctx = {
      tableExists: async () => true,
      columnExists: async () => true,
      log: () => undefined,
      db: { execute: async (q: string) => (sql.push(q), { affectedRows: 0 }) },
    };
    await FRACTION_NAME_MIGRATIONS[0]!.up(ctx as never);
    expect(sql).toHaveLength(NAME_COLUMNS.length * RENAMES.length);
    for (const q of sql) expect(q).toMatch(/^UPDATE `\w+` SET `\w+` = REGEXP_REPLACE\(`\w+`, \?, \?\) WHERE `\w+` REGEXP \?$/);
  });

  it('sichtbare Texte im Port nutzen die neuen Namen', () => {
    const files: Record<string, RegExp> = {
      'src/server/justice/common.ts': /DOJ_SENDER = 'Government'/,
      'src/server/interaction/documents.ts': /6: 'Government'/,
      'src/server/fraction/suspension.ts': /6: 'GOV'/,
      'ui/src/components/window/laptopApps/LSMC.vue': /San Andreas Medical Department/,
      'ui/src/components/window/smartphoneApps/service.vue': /Notruf - SAPD[\s\S]*Notruf - SAMD/,
    };
    for (const [f, re] of Object.entries(files)) expect(readFileSync(f, 'utf8')).toMatch(re);
  });
});

describe('V108 Islapic-Fraktionskonten', () => {
  it('benennt nur display_name von Fraktionskonten um, Handle bleibt, mit Backup und Längengrenze', async () => {
    const { SOCIAL_FRACTION_NAME_MIGRATIONS, SOCIAL_NAME_MAX } = await import('../src/server/migrations/v108-social-fraction-names');
    const calls: { q: string; p: unknown[] }[] = [];
    const ctx = {
      tableExists: async () => true,
      columnExists: async () => true,
      log: () => undefined,
      db: { execute: async (q: string, p: unknown[]) => (calls.push({ q, p }), { affectedRows: 1 }) },
    };
    const m = SOCIAL_FRACTION_NAME_MIGRATIONS[0]!;
    expect([m.version, m.backupFirst]).toEqual([108, true]);
    await m.up(ctx as never);
    expect(calls).toHaveLength(RENAMES.length);
    for (const c of calls) {
      expect(c.q).toContain("WHERE `owner_type` = 'faction'");
      expect(c.q).toContain('SET `display_name` = LEFT(REGEXP_REPLACE(');
      expect(c.q).not.toContain('`handle`');
      expect(c.p[2]).toBe(SOCIAL_NAME_MAX);
    }
    expect(apply('Department of Justice')).toBe('Government');
    expect(apply('Los Santos Medical Department').length).toBeLessThanOrEqual(SOCIAL_NAME_MAX);
  });
});

describe('V109 Islapic-Fraktions-Handles', () => {
  it('ersetzt nur ganze Handle-Teile, eigene Zusätze bleiben', async () => {
    const { renamedFractionHandle, fractionHandleCandidates } = await import('../src/server/migrations/v109-social-fraction-handles');
    expect(renamedFractionHandle('lspd')).toBe('sapd');
    expect(renamedFractionHandle('lsmd')).toBe('samd');
    expect(renamedFractionHandle('doj')).toBe('gov');
    expect(renamedFractionHandle('lspd_2')).toBe('sapd_2');
    expect(renamedFractionHandle('lspd2')).toBe('sapd2');
    expect(renamedFractionHandle('lspd_academy')).toBe('sapd_academy');
    expect(renamedFractionHandle('swat.lspd')).toBe('swat.sapd');
    for (const keep of ['sapd', 'lspdx', 'xlspd', 'dojo', 'fib', 'fraktion_6']) expect(renamedFractionHandle(keep)).toBeNull();
    expect(fractionHandleCandidates('doj')).toEqual(['gov', 'gov_2', 'gov_3', 'gov_4', 'gov_5', 'gov_6', 'gov_7', 'gov_8', 'gov_9']);
    expect(fractionHandleCandidates('fib')).toEqual([]);
    for (const h of fractionHandleCandidates('lspd_abcdefghijklmno')) expect(h.length).toBeLessThanOrEqual(20);
  });

  it('stellt nur Fraktionskonten um, weicht bei Belegung aus, Backup vorher (Fake-DB)', async () => {
    const { SOCIAL_FRACTION_HANDLE_MIGRATIONS } = await import('../src/server/migrations/v109-social-fraction-handles');
    const taken = new Set(['sapd', 'lspd', 'doj', 'fib']);
    const updates: unknown[][] = [];
    const logs: string[] = [];
    const ctx = {
      tableExists: async () => true,
      columnExists: async () => true,
      log: (m: string) => logs.push(m),
      db: {
        query: async (q: string, p: unknown[] = []) => {
          if (q.startsWith('SELECT `character_id`')) {
            expect(q).toContain("`owner_type` = 'faction' AND `deleted_at` IS NULL");
            return [{ character_id: -1, handle: 'lspd' }, { character_id: -2, handle: 'doj' }, { character_id: -3, handle: 'fib' }];
          }
          return taken.has(String(p[0])) ? [{ x: 1 }] : [];
        },
        execute: async (_q: string, p: unknown[]) => (updates.push(p), { affectedRows: 1 }),
      },
    };
    const m = SOCIAL_FRACTION_HANDLE_MIGRATIONS[0]!;
    expect([m.version, m.backupFirst]).toEqual([109, true]);
    await m.up(ctx as never);
    expect(updates).toEqual([
      ['sapd_2', -1, 'lspd'],
      ['gov', -2, 'doj'],
    ]);
    expect(logs.at(-1)).toContain('2 Fraktions-Handle(s)');
  });
});
