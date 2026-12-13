import { characters } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { defineSetting } from '../core/server-settings';
import { roundMoney } from '../../shared/math';
import { activeWarrants } from './warrants';

/**
 * Gesucht-Liste der Staatsfraktionen (Betreiberwunsch 13.12.2026, FIB-Laptop Reiter „Gesucht“):
 * „alle spieler … welche +HE offene akte haben und ab 30k$ offene bußgeld“.
 *
 * Bestand (LaptopFIBEvent.laptop_fib_fibMostWanted): nur ONLINE-Spieler mit > 10 HE oder ≥ $50.000 offener Akten.
 * Jetzt:
 * - Offline-Personen eingeschlossen – eine aggregierte, parametrisierte Abfrage über `character_crime` (offene
 *   Akteneinträge; Bezahltes/Verbüßtes wandert ins Archiv und zählt nicht mehr) mit den Werten aus `crime_paragraph`.
 * - Grenzen als Einstellungen: `wanted.minOpenJailUnits` (Standard 1 HE, also jede offene Haftzeit) und
 *   `wanted.minOpenFine` (Standard $30.000 Summe offener Geldstrafen). Erfüllt ist eine der beiden.
 * - Personen mit aktivem Haftbefehl (V049, laptop/warrants.ts) erscheinen immer, auch unter den Grenzen – so geht
 *   keine bestehende Fahndung verloren.
 * - Nur Paragraphen, deren Kategorie im Katalog existiert (wie im Bestand über Var.category).
 * - Höchstens LIST_LIMIT Einträge aus der Akte (sortiert nach HE, dann Geldstrafe) plus alle aktiven Haftbefehle
 *   (die sind selbst auf 200 begrenzt).
 *
 * Gemeinsame Funktion: Der SAPD-Laptop hat (Stand 13.12.2026) keinen Gesucht-Reiter; soll er einen bekommen,
 * nutzt er `wantedList()` unverändert.
 */
const CATEGORY = 'Laptop';
export const S_MIN_OPEN_JAIL_UNITS = defineSetting({
  key: 'wanted.minOpenJailUnits',
  label: 'Gesucht-Liste: ab offenen Hafteinheiten (HE)',
  category: CATEGORY,
  hint: 'Summe der Haftzeit offener Akteneinträge; 1 = jede offene Haftzeit',
  type: 'int',
  default: 1,
  min: 1,
  max: 100_000,
});
export const S_MIN_OPEN_FINE = defineSetting({
  key: 'wanted.minOpenFine',
  label: 'Gesucht-Liste: ab offenen Bußgeldern ($)',
  category: CATEGORY,
  hint: 'Summe der Geldstrafen offener Akteneinträge',
  type: 'int',
  default: 30_000,
  min: 1,
  max: 100_000_000,
});

/** Höchstzahl der Einträge aus der Akte (Haftbefehle kommen zusätzlich) */
export const WANTED_LIST_LIMIT = 200;

export interface WantedData {
  id: number;
  name: string;
  /** Summe offener Hafteinheiten */
  time: number;
  /** Summe offener Geldstrafen */
  money: number;
  /** Grund: Haftzeit über der Grenze */
  he: boolean;
  /** Grund: Bußgelder über der Grenze */
  fine: boolean;
  /** Grund: aktiver Haftbefehl */
  warrant: boolean;
  online: boolean;
}

const AGGREGATE_FROM =
  'FROM `character_crime` cc ' +
  'JOIN `crime_paragraph` cp ON cp.`category_id` = cc.`category` AND cp.`paragraph_id` = cc.`paragraph` ' +
  'JOIN `crime_category` k ON k.`id` = cp.`category_id` ';

/** Personen über den Grenzen (online und offline), absteigend nach HE und Geldstrafe */
export const WANTED_SQL =
  'SELECT t.`character_id`, t.`he`, t.`money`, ch.`firstname`, ch.`lastname` FROM (' +
  'SELECT cc.`character_id`, SUM(cp.`jailtime`) AS `he`, SUM(cp.`price`) AS `money` ' +
  AGGREGATE_FROM +
  'GROUP BY cc.`character_id` HAVING `he` >= ? OR `money` >= ?' +
  ') t JOIN `characters` ch ON ch.`id` = t.`character_id` ' +
  `ORDER BY t.\`he\` DESC, t.\`money\` DESC, t.\`character_id\` LIMIT ${WANTED_LIST_LIMIT}`;

/** Summen für bestimmte Personen (Haftbefehl-Ziele unter den Grenzen) */
const sumsSql = (n: number) =>
  'SELECT cc.`character_id`, SUM(cp.`jailtime`) AS `he`, SUM(cp.`price`) AS `money` ' +
  AGGREGATE_FROM +
  `WHERE cc.\`character_id\` IN (${Array.from({ length: n }, () => '?').join(', ')}) GROUP BY cc.\`character_id\``;

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Gesucht-Liste; Rechteprüfung beim Aufrufer */
export async function wantedList(q: Queryable = db()): Promise<WantedData[]> {
  const minHe = S_MIN_OPEN_JAIL_UNITS.get();
  const minFine = S_MIN_OPEN_FINE.get();
  const onlineIds = new Set([...characters.values()].map((c) => c.characterId));
  const byId = new Map<number, WantedData>();
  const entry = (id: number, name: string, he: number, money: number): WantedData => ({
    id,
    name,
    time: he,
    money: roundMoney(money),
    he: he >= minHe,
    fine: money >= minFine,
    warrant: false,
    online: onlineIds.has(id),
  });

  const rows: Row[] = await q.query(WANTED_SQL, [minHe, minFine]);
  for (const r of rows) {
    const id = num(r.character_id);
    byId.set(id, entry(id, `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(), num(r.he), num(r.money)));
  }

  const warrants = await activeWarrants(q);
  const missing = [...new Set(warrants.map((w) => w.targetId))].filter((id) => !byId.has(id));
  const sums = new Map<number, Row>();
  if (missing.length > 0) for (const r of await q.query(sumsSql(missing.length), missing)) sums.set(num(r.character_id), r);
  for (const w of warrants) {
    let e = byId.get(w.targetId);
    if (!e) {
      const s = sums.get(w.targetId);
      e = entry(w.targetId, w.targetName, num(s?.he), num(s?.money));
      byId.set(w.targetId, e);
    }
    e.warrant = true;
  }

  // Haftbefehle zuerst, dann HE, Geldstrafe, Name
  return [...byId.values()].sort(
    (a, b) => Number(b.warrant) - Number(a.warrant) || b.time - a.time || b.money - a.money || a.name.localeCompare(b.name, 'de'),
  );
}
