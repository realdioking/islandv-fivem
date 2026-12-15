import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 15.12.2026 (VPS: „Table 'islandv_fivem.log_vehicleEnterExit' doesn't exist“): Unter Linux unterscheidet MariaDB
 * Groß-/Kleinschreibung bei Tabellennamen, unter Windows nicht. Jede im Servercode benutzte Tabelle muss exakt so
 * heißen wie im Bestandsschema bzw. in der anlegenden Migration.
 */
const SCHEMA = join(__dirname, '..', '..', 'islandv_rageNEW.sql');
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

describe('SQL-Tabellennamen: Schreibweise wie im Schema', () => {
  it.skipIf(!existsSync(SCHEMA))('keine Tabelle nur in abweichender Groß-/Kleinschreibung', () => {
    const known = new Set<string>();
    for (const m of readFileSync(SCHEMA, 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS `([^`]+)`/g)) known.add(m[1]!);
    const files = walk(join(__dirname, '..', 'src', 'server')).filter((f) => f.endsWith('.ts'));
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/CREATE TABLE(?: IF NOT EXISTS)? `([^`]+)`/g)) known.add(m[1]!);
    const lower = new Map([...known].map((n) => [n.toLowerCase(), n]));
    const wrong: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/(?:FROM|INTO|UPDATE|JOIN)\s+`([^`]+)`/gi)) {
        const n = m[1]!;
        const real = lower.get(n.toLowerCase());
        if (real && real !== n) wrong.push(`${f}: ${n} → ${real}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
