import { characters } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { defineSetting } from '../core/server-settings';
import { roundMoney } from '../../shared/math';
import { notInReviewSql } from './akte-cases';

/**
 * Gesucht-Liste der Staatsfraktionen (FIB-Laptop Reiter „Gesucht“).
 *
 * Betreiberwünsche 13.12.2026: „alle spieler … welche +HE offene akte haben und ab 30k$ offene bußgeld“ und
 * „bei Gesucht sollen nicht offline spieler angezeigt werden nur online“.
 *
 * Bestand (LaptopFIBEvent.laptop_fib_fibMostWanted): nur Online-Spieler mit > 10 HE oder ≥ $50.000 offener Akten.
 * Jetzt:
 * - Weiterhin nur eingeloggte Spieler. Eine aggregierte, parametrisierte Abfrage über `character_crime` (offene
 *   Akteneinträge; Bezahltes/Verbüßtes wandert ins Archiv und zählt nicht mehr) mit den Werten aus `crime_paragraph`,
 *   beschränkt auf die Charakter-IDs der Online-Spieler (`IN (?)`, Index V059). Ohne Online-Spieler keine Abfrage.
 *   Die Ergebnismenge ist durch die Spielerzahl begrenzt.
 * - Grenzen als Einstellungen: `wanted.minOpenJailUnits` (Standard 1 HE, also jede offene Haftzeit) und
 *   `wanted.minOpenFine` (Standard $30.000 Summe offener Geldstrafen). Erfüllt ist eine der beiden.
 * - Online-Personen mit aktivem Haftbefehl (V049, laptop/warrants.ts) erscheinen immer, auch unter den Grenzen – so
 *   geht keine bestehende Fahndung verloren.
 * - Nur Paragraphen, deren Kategorie im Katalog existiert (wie im Bestand über Var.category).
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
  /**
   * AKTEKLAERUNG 15.12.2026: Anteil der Summen aus einer Akte „in Klärung“ (in time/money enthalten) und ob es ihn gibt –
   * zur Kennzeichnung „in Klärung“ in der Liste.
   */
  clarify: boolean;
  clarifyTime: number;
  clarifyMoney: number;
  /** Immer true (nur Online-Spieler); bleibt für die Anzeige im Laptop */
  online: boolean;
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/**
 * Summen offener Akteneinträge je Person. AKTEKLAERUNG 15.12.2026 (Betreiberentscheidung „die person soll dennoch bei
 * Gesucht angezeigt werden“): Einträge einer Akte in Klärung zählen für die Anzeige und die Grenzen mit; ihr Anteil
 * steht getrennt in `clarify_he`/`clarify_money` (Kennzeichnung „in Klärung“).
 */
export const wantedSumsSql = (n: number) =>
  'SELECT cc.`character_id`, SUM(cp.`jailtime`) AS `he`, SUM(cp.`price`) AS `money`, ' +
  `SUM(CASE WHEN ${notInReviewSql('cc')} THEN 0 ELSE cp.\`jailtime\` END) AS \`clarify_he\`, ` +
  `SUM(CASE WHEN ${notInReviewSql('cc')} THEN 0 ELSE cp.\`price\` END) AS \`clarify_money\`, ` +
  `SUM(CASE WHEN ${notInReviewSql('cc')} THEN 0 ELSE 1 END) AS \`clarify_count\` FROM \`character_crime\` cc ` +
  'JOIN `crime_paragraph` cp ON cp.`category_id` = cc.`category` AND cp.`paragraph_id` = cc.`paragraph` ' +
  'JOIN `crime_category` k ON k.`id` = cp.`category_id` ' +
  `WHERE cc.\`character_id\` IN (${marks(n)}) GROUP BY cc.\`character_id\``;

/** Personen mit aktivem Haftbefehl (Bedingung wie warrants.ts activeWarrants; Index idx_warrants_target_status) */
export const wantedWarrantSql = (n: number) =>
  `SELECT DISTINCT \`target_character_id\` FROM \`warrants\` WHERE \`target_character_id\` IN (${marks(n)}) AND \`status\` = 'active' AND \`expires_at\` > NOW()`;

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Gesucht-Liste (nur Online-Spieler); Rechteprüfung beim Aufrufer */
export async function wantedList(q: Queryable = db()): Promise<WantedData[]> {
  const online = new Map<number, string>();
  for (const c of characters.values()) online.set(c.characterId, `${c.firstname} ${c.lastname}`);
  if (online.size === 0) return [];
  const ids = [...online.keys()];
  const minHe = S_MIN_OPEN_JAIL_UNITS.get();
  const minFine = S_MIN_OPEN_FINE.get();

  const sums = new Map<number, Row>();
  for (const r of await q.query(wantedSumsSql(ids.length), ids)) sums.set(num(r.character_id), r);
  const warrants = new Set((await q.query(wantedWarrantSql(ids.length), ids)).map((r) => num(r.target_character_id)));

  const list: WantedData[] = [];
  for (const [id, name] of online) {
    const s = sums.get(id);
    const he = num(s?.he);
    const money = num(s?.money);
    const e: WantedData = {
      id,
      name,
      time: he,
      money: roundMoney(money),
      he: he >= minHe,
      fine: money >= minFine,
      warrant: warrants.has(id),
      online: true,
      clarify: num(s?.clarify_count) > 0,
      clarifyTime: num(s?.clarify_he),
      clarifyMoney: roundMoney(num(s?.clarify_money)),
    };
    if (e.he || e.fine || e.warrant) list.push(e);
  }
  // Betreiberwunsch 13.12.2026: höchste offene HE zuerst, bei gleicher HE höheres Bußgeld; danach Haftbefehl, Name, ID (stabil)
  return list.sort((a, b) => b.time - a.time || b.money - a.money || Number(b.warrant) - Number(a.warrant) || a.name.localeCompare(b.name, 'de') || a.id - b.id);
}
