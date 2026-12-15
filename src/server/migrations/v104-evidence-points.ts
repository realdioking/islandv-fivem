import type { Migration } from '../core/migrations';

/**
 * V104 CRASH2 (Betreiber 15.12.2026, docs/specs/CRASH-absturz-asservaten.md) – rein additiv.
 * - evidence_point: LKW-Punkte der Asservatenkammern je Behörde (sapd/fib/army) und Abgabe Humane Labs (humane);
 *   Startwerte aus Bestands-Datenpunkten, in /settings → Absturz an die eigene Position verschiebbar.
 * - evidence_humane: abgegebene Beweismittel im Humane-Labs-Lager (kommen beim nächsten Humane-Labs-Szenario dazu).
 */
export const EVIDENCE_POINTS: readonly (readonly [key: string, x: number, y: number, z: number])[] = [
  ['sapd', 413.59155, -1024.1332, 29.50323], // garages 69 „LSPD Transport“
  ['fib', 135.2774, -718.7704, 33.1334], // garages 36 „FIB Garage“
  ['army', -2388.5757, 3305.9482, 32.9778], // garages 55 „Fort Zancudo Garage Fraktion“
  ['humane', 3540.5488, 3675.2446, 28.12113], // jumppoint 13 „Humane Labs“ (oben)
];
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v104: Migration = {
  version: 104,
  name: 'evidence_points',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`evidence_point\` (
      \`key\` VARCHAR(16) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`z\` DOUBLE NOT NULL,
      PRIMARY KEY (\`key\`)
    ) ${TABLE} COMMENT='CRASH2: LKW-Punkte Asservatenkammern + Humane Labs'`);
    for (const [key, x, y, z] of EVIDENCE_POINTS) await ctx.db.execute('INSERT IGNORE INTO `evidence_point` (`key`, `x`, `y`, `z`) VALUES (?, ?, ?, ?)', [key, x, y, z]);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`evidence_humane\` (
      \`item_id\` INT NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL,
      PRIMARY KEY (\`item_id\`)
    ) ${TABLE} COMMENT='CRASH2: abgegebene Beweismittel im Humane-Labs-Lager'`);
  },
};

export const EVIDENCE_POINT_MIGRATIONS: readonly Migration[] = [v104];
