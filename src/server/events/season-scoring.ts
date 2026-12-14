import { CATEGORY_KEYS, COMPETITION_CATEGORIES, type CompetitionCategory } from '../../shared/competitions';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { announceColor } from '../admin/commands/shared';
import { characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable, type Row } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { applyBankCredits, creditBankInTx, loadedCharacterById, type BankCredit } from '../economy/bank-credit';
import { dollars, formatValue, prizePlan } from '../economy/competitions-core';
import { reachable } from '../phone/data';
import { formatTime } from '../races/races-core';
import type { SeasonInfo } from './calendar-core';
import {
  boardKind,
  boardOrder,
  compBoardKey,
  pointsLabel,
  pointsText,
  RACE_TOTAL_BOARD,
  raceStandings,
  trackBoardKey,
  trackBoards,
  windowOf,
  windowOfInfo,
  type SeasonWindow,
  type Standing,
  type TrackBoard,
  type TrackTimeRow,
} from './season-core';

/**
 * SEASON – Saison-Wertung für Rennen und Wettbewerbe (14.12.2026, Betreiberwunsch; Spezifikation
 * docs/specs/SEASON-wertung.md).
 *
 * - Einheitliche Saison-Quelle: die laufende Kalender-Saison (events/calendar.ts `currentSeason()`, Name, erster und
 *   letzter Tag). main.ts übergibt sie wie bisher an registerCompetitions; die Wettbewerbe reichen sie hierher weiter
 *   (`registerSeasonScoring`) und lesen sie selbst nur noch über `activeSeasonWindow()` – keine zweite Definition.
 * - Rennen: Saison-Rangliste je Strecke (beste gültige Zeit, `invalidated_at IS NULL`, im Saisonfenster) und
 *   Gesamtwertung über Punkte je Platz (Einstellungen season.racePoints1–10). Anzeige in der Handy-App „Rennen“.
 * - Wettbewerbe: Saison-Ranglisten je Kategorie (economy/competitions.ts `ranking`, Zeitraum = Saisonfenster).
 * - Saisonende: Takt prüft beendete, noch nicht ausgewertete Saisons (calendar_seasons). Auswertung in EINER
 *   Transaktion: Vermerk season_settlements (Primärschlüssel season_id → genau einmal, auch nach Neustart oder bei
 *   zwei Instanzen), Ergebnisse season_results (Top 25 je Tafel, Namen als Schnappschuss), Preise Platz 1–3
 *   (Einstellungen, Standard 0 = nur Ehre) per Bankgutschrift (economy/bank-credit.ts, online wie offline).
 *   Danach: Ankündigung an alle (Einstellung), Gewinner benachrichtigen (offline beim nächsten Einloggen).
 * - Ohne laufende Saison wird nichts live gewertet; die Apps zeigen einen Hinweis und das Ergebnis der letzten Saison.
 */
const log = createLogger('season');
const HEADER = 'Saison';
const CAT = 'Saison';
const COLOR = announceColor('blue');
/** Takt der Saisonende-Prüfung */
const TICK_MS = 60_000;
/** Auswertung erst so lange nach Saisonende (eine gerade gespeicherte Zeit soll noch mitzählen) */
const GRACE_MS = 120_000;
/** DB-Prüfung höchstens so oft, solange der Tag gleich bleibt (z. B. nachträglich angelegte, schon beendete Saison) */
const RECHECK_MS = 5 * 60_000;
/** Ranglisten-Zwischenspeicher (wie races.ts/competitions.ts) */
const CACHE_MS = 30_000;
/** gespeicherte Plätze je Ergebnistafel (≥ höchster Wert von season.topCount) */
export const STORE_TOP = 25;

/* ---------- Einstellungen (/settings, Kategorie „Saison“) ---------- */
export const SEASON_SETTINGS = {
  settle: defineSetting({ key: 'season.settle', label: 'Saison: Saisonende automatisch auswerten (Ergebnis, Preise, Ankündigung)', category: CAT, type: 'bool', default: true }),
  settleMaxAgeDays: defineSetting({ key: 'season.settleMaxAgeDays', label: 'Saison: beendete Saisons höchstens so viele Tage nachträglich auswerten', category: CAT, type: 'int', default: 30, min: 1, max: 366, hint: 'z. B. nach längerer Serverpause' }),
  racePoints1: defineSetting({ key: 'season.racePoints1', label: 'Saison: Rennpunkte Platz 1 je Strecke', category: CAT, type: 'int', default: 25, min: 0, max: 1000 }),
  racePoints2: defineSetting({ key: 'season.racePoints2', label: 'Saison: Rennpunkte Platz 2 je Strecke', category: CAT, type: 'int', default: 18, min: 0, max: 1000 }),
  racePoints3: defineSetting({ key: 'season.racePoints3', label: 'Saison: Rennpunkte Platz 3 je Strecke', category: CAT, type: 'int', default: 15, min: 0, max: 1000 }),
  racePoints4: defineSetting({ key: 'season.racePoints4', label: 'Saison: Rennpunkte Platz 4 je Strecke', category: CAT, type: 'int', default: 12, min: 0, max: 1000 }),
  racePoints5: defineSetting({ key: 'season.racePoints5', label: 'Saison: Rennpunkte Platz 5 je Strecke', category: CAT, type: 'int', default: 10, min: 0, max: 1000 }),
  racePoints6: defineSetting({ key: 'season.racePoints6', label: 'Saison: Rennpunkte Platz 6 je Strecke', category: CAT, type: 'int', default: 8, min: 0, max: 1000 }),
  racePoints7: defineSetting({ key: 'season.racePoints7', label: 'Saison: Rennpunkte Platz 7 je Strecke', category: CAT, type: 'int', default: 6, min: 0, max: 1000 }),
  racePoints8: defineSetting({ key: 'season.racePoints8', label: 'Saison: Rennpunkte Platz 8 je Strecke', category: CAT, type: 'int', default: 4, min: 0, max: 1000 }),
  racePoints9: defineSetting({ key: 'season.racePoints9', label: 'Saison: Rennpunkte Platz 9 je Strecke', category: CAT, type: 'int', default: 2, min: 0, max: 1000 }),
  racePoints10: defineSetting({ key: 'season.racePoints10', label: 'Saison: Rennpunkte Platz 10 je Strecke', category: CAT, type: 'int', default: 1, min: 0, max: 1000 }),
  racePrize1: defineSetting({ key: 'season.racePrize1', label: 'Saison: Preis Rennen-Gesamtwertung Platz 1 ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  racePrize2: defineSetting({ key: 'season.racePrize2', label: 'Saison: Preis Rennen-Gesamtwertung Platz 2 ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  racePrize3: defineSetting({ key: 'season.racePrize3', label: 'Saison: Preis Rennen-Gesamtwertung Platz 3 ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  compPrize1: defineSetting({ key: 'season.compPrize1', label: 'Saison: Preis Wettbewerbe Platz 1 je Kategorie ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  compPrize2: defineSetting({ key: 'season.compPrize2', label: 'Saison: Preis Wettbewerbe Platz 2 je Kategorie ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  compPrize3: defineSetting({ key: 'season.compPrize3', label: 'Saison: Preis Wettbewerbe Platz 3 je Kategorie ($)', category: CAT, type: 'int', default: 0, min: 0, max: 1_000_000, hint: '0 = nur Ehre' }),
  minParticipants: defineSetting({ key: 'season.minParticipants', label: 'Saison: Preise erst ab so vielen Teilnehmern je Wertung', category: CAT, type: 'int', default: 2, min: 1, max: STORE_TOP }),
  topCount: defineSetting({ key: 'season.topCount', label: 'Saison: Plätze je Rangliste in den Apps', category: CAT, type: 'int', default: 10, min: 3, max: STORE_TOP }),
  announce: defineSetting({ key: 'season.announce', label: 'Saison: Saisonsieger an alle ankündigen', category: CAT, type: 'bool', default: true }),
  announceSeconds: defineSetting({ key: 'season.announceSeconds', label: 'Saison: Anzeigedauer der Ankündigung (Sekunden)', category: CAT, type: 'int', default: 25, min: 3, max: 120 }),
};
const S = SEASON_SETTINGS;
export const racePoints = (): number[] =>
  [S.racePoints1, S.racePoints2, S.racePoints3, S.racePoints4, S.racePoints5, S.racePoints6, S.racePoints7, S.racePoints8, S.racePoints9, S.racePoints10].map((s) => s.get());
export const racePrizes = (): number[] => [S.racePrize1.get(), S.racePrize2.get(), S.racePrize3.get()];
export const compPrizes = (): number[] => [S.compPrize1.get(), S.compPrize2.get(), S.compPrize3.get()];

/* ---------- Abhängigkeiten (von registerCompetitions übergeben) ---------- */
export type CompRanking = (
  category: CompetitionCategory,
  scope: { type: 'range'; from: Date; to: Date },
  limit: number,
  q: Queryable,
) => Promise<readonly { characterId: number; name: string; value: number }[]>;
type TxDb = Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> };

let seasonProvider: () => SeasonInfo | null = () => null;
let compRanking: CompRanking | null = null;
let clock: () => Date = () => new Date();
let registered = false;
let settling = false;
let lastCheckedDay = '';
let lastQueryAt = 0;

/** Laufende Kalender-Saison (Info inkl. Resttage) oder null */
export const activeSeason = (): SeasonInfo | null => seasonProvider();
/** Wertungsfenster der laufenden Kalender-Saison oder null */
export const activeSeasonWindow = (): SeasonWindow | null => windowOfInfo(seasonProvider());

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nameOf = (r: Row) => {
  const n = `${String(r.firstname ?? '').trim()} ${String(r.lastname ?? '').trim()}`.trim();
  return n || 'Unbekannt';
};

/* ---------- Rennen: Saison-Ranglisten ---------- */
/**
 * Beste gültige Zeit je Strecke und Fahrer im Fenster. Gelöschte Strecken zählen nicht; ungültig erklärte Zeiten
 * (`invalidated_at`) nie. Index idx_race_times_season (V081) deckt die Abfrage ab.
 */
export async function raceSeasonRows(w: Pick<SeasonWindow, 'from' | 'to'>, q: Queryable = db()): Promise<TrackTimeRow[]> {
  const rows = await q.query(
    'SELECT t.`track_id`, r.`name` AS `track_name`, t.`character_id`, MIN(t.`time_ms`) AS `best`, c.`firstname`, c.`lastname` ' +
      'FROM `race_times` t JOIN `race_tracks` r ON r.`id` = t.`track_id` AND r.`deleted_at` IS NULL LEFT JOIN `characters` c ON c.`id` = t.`character_id` ' +
      'WHERE t.`created_at` >= ? AND t.`created_at` < ? AND t.`invalidated_at` IS NULL ' +
      'GROUP BY t.`track_id`, r.`name`, t.`character_id`, c.`firstname`, c.`lastname`',
    [toDbDateTime(w.from), toDbDateTime(w.to)],
  );
  return rows.map((r) => ({ trackId: Number(r.track_id), trackName: String(r.track_name ?? ''), characterId: Number(r.character_id), name: nameOf(r), best: Number(r.best) }));
}

export interface LiveRaceSeason {
  info: SeasonInfo;
  window: SeasonWindow;
  boards: TrackBoard[];
  standings: Standing[];
}
let raceCache: { key: string; at: number; data: LiveRaceSeason } | null = null;

/** Neue/ungültige Zeit, Strecke gelöscht (races.ts): Saison-Ranglisten neu berechnen */
export function invalidateRaceSeasonCache(): void {
  raceCache = null;
  raceFlight = null;
  raceGen++;
}
/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 12): laufende Berechnung im Zwischenspeicher (Single-Flight). Bei abgelaufenem
 * Speicher lösten gleichzeitige App-Aufrufe sonst je eine eigene Aggregation aus. Eine Invalidierung während der
 * Berechnung (raceGen) verhindert, dass ein veralteter Stand gespeichert oder weitergereicht wird.
 */
let raceFlight: { key: string; gen: number; promise: Promise<LiveRaceSeason> } | null = null;
let raceGen = 0;

/** Laufende Saison der Rennen (30 s zwischengespeichert); ohne Saison null */
export async function liveRaceSeason(q: Queryable = db()): Promise<LiveRaceSeason | null> {
  const info = activeSeason();
  const w = windowOfInfo(info);
  if (!info || !w) return null;
  const points = racePoints();
  const key = `${w.id}|${w.from.getTime()}|${w.to.getTime()}|${points.join(',')}`;
  const t = clock().getTime();
  if (raceCache && raceCache.key === key && t - raceCache.at < CACHE_MS) return { ...raceCache.data, info };
  if (raceFlight && raceFlight.key === key && raceFlight.gen === raceGen) return { ...(await raceFlight.promise), info };
  const gen = raceGen;
  const promise = (async (): Promise<LiveRaceSeason> => {
    const boards = trackBoards(await raceSeasonRows(w, q));
    return { info, window: w, boards, standings: raceStandings(boards, points) };
  })();
  const flight = { key, gen, promise };
  raceFlight = flight;
  try {
    const data = await promise;
    if (raceGen === gen) raceCache = { key, at: t, data };
    return data;
  } finally {
    if (raceFlight === flight) raceFlight = null;
  }
}

/** Saison-Rangliste einer Strecke für die App (Reiter „Saison“ in der Streckenansicht) */
export async function seasonTrackView(trackId: number, characterId: number, q: Queryable = db()) {
  const live = await liveRaceSeason(q);
  if (!live) return null;
  const b = live.boards.find((x) => x.trackId === trackId);
  const rows = b?.rows ?? [];
  const mine = rows.find((r) => r.characterId === characterId);
  return {
    name: live.window.name,
    label: live.window.label,
    top: rows.slice(0, S.topCount.get()).map((r, i) => ({ place: i + 1, name: r.name, time: formatTime(r.ms), me: r.characterId === characterId })),
    mine: mine ? formatTime(mine.ms) : '',
    myPlace: mine ? rows.indexOf(mine) + 1 : 0,
  };
}

/** Daten des Reiters „Saison“ der Handy-App „Rennen“ */
export async function raceSeasonView(characterId: number, q: Queryable = db()) {
  const live = await liveRaceSeason(q);
  const top = S.topCount.get();
  let active = null;
  if (live) {
    const own = live.standings.findIndex((s) => s.characterId === characterId);
    active = {
      name: live.window.name,
      label: live.window.label,
      daysLeft: live.info.daysLeft,
      points: pointsText(racePoints()),
      prizes: racePrizes(),
      minParticipants: S.minParticipants.get(),
      participants: live.standings.length,
      standings: live.standings.slice(0, top).map((s, i) => ({ place: i + 1, name: s.name, points: s.points, wins: s.wins, me: s.characterId === characterId })),
      own: own >= 0 ? { place: own + 1, points: live.standings[own]!.points, wins: live.standings[own]!.wins } : null,
      tracks: live.boards.map((b) => {
        const mine = b.rows.findIndex((r) => r.characterId === characterId);
        return {
          id: b.trackId,
          name: b.trackName,
          leader: b.rows[0] ? `${b.rows[0].name} ${formatTime(b.rows[0].ms)}` : '',
          drivers: b.rows.length,
          mine: mine >= 0 ? formatTime(b.rows[mine]!.ms) : '',
          myPlace: mine >= 0 ? mine + 1 : 0,
        };
      }),
    };
  }
  return { active, last: await lastSeasonView('race', characterId, q) };
}

/* ---------- Gespeicherte Ergebnisse („Letzte Saison“) ---------- */
interface StoredRow {
  place: number;
  characterId: number;
  name: string;
  display: string;
  amount: number;
}
interface StoredBoard {
  key: string;
  label: string;
  rows: StoredRow[];
}
interface LastSeason {
  id: number;
  name: string;
  label: string;
  boards: StoredBoard[];
}
let lastCache: { at: number; data: LastSeason | null } | null = null;
/** Gesamtprüfung 13.12.2026 (Perf., Fund 12): laufendes Laden teilen (Single-Flight), Invalidierung über lastGen */
let lastFlight: { gen: number; promise: Promise<LastSeason | null> } | null = null;
let lastGen = 0;
function invalidateLastSeasonCache(): void {
  lastCache = null;
  lastFlight = null;
  lastGen++;
}

async function loadLastSeason(q: Queryable): Promise<LastSeason | null> {
  const t = clock().getTime();
  if (lastCache && t - lastCache.at < CACHE_MS) return lastCache.data;
  if (lastFlight && lastFlight.gen === lastGen) return lastFlight.promise;
  const gen = lastGen;
  const flight = { gen, promise: readLastSeason(q) };
  lastFlight = flight;
  try {
    const data = await flight.promise;
    if (lastGen === gen) lastCache = { at: t, data };
    return data;
  } finally {
    if (lastFlight === flight) lastFlight = null;
  }
}

async function readLastSeason(q: Queryable): Promise<LastSeason | null> {
  const [s] = await q.query('SELECT `season_id`, `name`, `starts_at`, `ends_at` FROM `season_settlements` ORDER BY `ends_at` DESC, `season_id` DESC LIMIT 1');
  let data: LastSeason | null = null;
  if (s) {
    const first = parseDbDate(s.starts_at);
    const last = parseDbDate(s.ends_at);
    const w = first && last ? windowOf(Number(s.season_id), String(s.name ?? ''), first, last) : null;
    const rows = await q.query(
      'SELECT `board`, `label`, `place`, `character_id`, `name`, `display`, `amount` FROM `season_results` WHERE `season_id` = ? ORDER BY `board` ASC, `place` ASC',
      [Number(s.season_id)],
    );
    const boards = new Map<string, StoredBoard>();
    for (const r of rows) {
      const key = String(r.board);
      let b = boards.get(key);
      if (!b) boards.set(key, (b = { key, label: String(r.label ?? ''), rows: [] }));
      b.rows.push({ place: Number(r.place), characterId: Number(r.character_id), name: String(r.name ?? ''), display: String(r.display ?? ''), amount: Number(r.amount) || 0 });
    }
    data = { id: Number(s.season_id), name: String(s.name ?? ''), label: w?.label ?? '', boards: [...boards.values()].sort(boardOrder) };
  }
  return data;
}

/** „Letzte Saison“ für die App Rennen (Gesamtwertung + Strecken) bzw. Wettbewerbe (Kategorien) */
export async function lastSeasonView(kind: 'race' | 'comp', characterId: number, q: Queryable = db()) {
  const last = await loadLastSeason(q);
  if (!last) return null;
  const top = S.topCount.get();
  return {
    name: last.name,
    label: last.label,
    boards: last.boards
      .filter((b) => boardKind(b.key) === kind)
      .map((b) => {
        const own = b.rows.find((r) => r.characterId === characterId);
        return {
          key: b.key,
          category: b.key.startsWith('comp:') ? b.key.slice(5) : '',
          label: b.label,
          top: b.rows.slice(0, top).map((r) => ({ place: r.place, name: r.name, value: r.display, amount: r.amount, me: r.characterId === characterId })),
          own: own ? { place: own.place, value: own.display } : null,
        };
      }),
  };
}

/* ---------- Saisonende ---------- */
interface BoardResult {
  key: string;
  label: string;
  rows: { characterId: number; name: string; value: number; display: string }[];
  participants: number;
  prizes: readonly number[];
}
export interface SeasonPaid {
  characterId: number;
  board: string;
  label: string;
  place: number;
  amount: number;
}
export interface SeasonSettlement {
  seasonId: number;
  name: string;
  label: string;
  boards: { key: string; label: string; leader: string | null; participants: number }[];
  paid: SeasonPaid[];
}
export interface EndedSeason {
  id: number;
  name: string;
  /** erster Tag */
  first: Date;
  /** letzter Tag (einschließlich) */
  last: Date;
}

const prizeText = (seasonName: string, label: string, place: number) => `Saison „${seasonName}“: Platz ${place} ${label}`;

/** Ergebnistafeln der Saison im Fenster berechnen (innerhalb der Auswertungs-Transaktion) */
async function computeBoards(w: SeasonWindow, tx: Queryable): Promise<BoardResult[]> {
  const out: BoardResult[] = [];
  const minP = S.minParticipants.get();
  const tracks = trackBoards(await raceSeasonRows(w, tx));
  const standings = raceStandings(tracks, racePoints());
  out.push({
    key: RACE_TOTAL_BOARD,
    label: 'Rennen – Gesamtwertung',
    rows: standings.map((s) => ({ characterId: s.characterId, name: s.name, value: s.points, display: pointsLabel(s.points) })),
    participants: standings.length,
    prizes: racePrizes(),
  });
  for (const b of tracks) {
    out.push({
      key: trackBoardKey(b.trackId),
      label: b.trackName.slice(0, 64),
      rows: b.rows.map((r) => ({ characterId: r.characterId, name: r.name, value: r.ms, display: formatTime(r.ms) })),
      participants: b.rows.length,
      prizes: [], // je Strecke nur Ehre (Punkte fließen in die Gesamtwertung)
    });
  }
  if (compRanking) {
    for (const cat of CATEGORY_KEYS) {
      const rows = await compRanking(cat, { type: 'range', from: w.from, to: w.to }, Math.max(STORE_TOP, minP), tx);
      out.push({
        key: compBoardKey(cat),
        label: COMPETITION_CATEGORIES[cat].label,
        rows: rows.map((r) => ({ characterId: r.characterId, name: r.name, value: r.value, display: formatValue(cat, r.value) })),
        participants: rows.length,
        prizes: compPrizes(),
      });
    }
  }
  return out;
}

/**
 * Eine beendete Saison auswerten: Vermerk, Ergebnisse, Gutschriften in EINER Transaktion. Schon ausgewertet → null.
 * Nach dem Commit: geladene Konten nachziehen (bank-credit.ts), Gewinner benachrichtigen, Ankündigung.
 */
export async function settleSeason(season: EndedSeason, q: TxDb = db()): Promise<SeasonSettlement | null> {
  const w = windowOf(season.id, season.name, season.first, season.last);
  if (!w) return null;
  const minP = S.minParticipants.get();
  const res = await q.transaction(async (tx) => {
    const ins = await tx.execute('INSERT IGNORE INTO `season_settlements` (`season_id`, `name`, `starts_at`, `ends_at`) VALUES (?, ?, ?, ?)', [
      season.id,
      season.name.slice(0, 48),
      ymd(w.from),
      ymd(season.last),
    ]);
    if (ins.affectedRows === 0) return null; // schon ausgewertet
    const boards = await computeBoards(w, tx);
    const credits: (BankCredit | null)[] = [];
    const paid: SeasonPaid[] = [];
    for (const b of boards) {
      const plan = new Map(prizePlan(b.prizes, b.participants, minP));
      const rows = b.rows.slice(0, STORE_TOP);
      if (rows.length === 0) continue;
      const params: (string | number)[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        let amount = Math.max(0, roundMoney(plan.get(i + 1) ?? 0));
        if (amount > 0) {
          const credit = await creditBankInTx(tx, r.characterId, amount, prizeText(season.name, b.label, i + 1));
          if (credit) {
            credits.push(credit);
            paid.push({ characterId: r.characterId, board: b.key, label: b.label, place: i + 1, amount });
          } else amount = 0;
        }
        params.push(season.id, b.key, i + 1, r.characterId, r.name.slice(0, 64), b.label, Math.round(r.value), r.display.slice(0, 32), amount, amount > 0 ? 0 : 1);
      }
      await tx.execute(
        `INSERT INTO \`season_results\` (\`season_id\`, \`board\`, \`place\`, \`character_id\`, \`name\`, \`label\`, \`value\`, \`display\`, \`amount\`, \`notified\`) VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        params,
      );
    }
    return { boards, credits, paid };
  });
  if (!res) return null;
  applyBankCredits(res.credits);
  invalidateLastSeasonCache();
  invalidateRaceSeasonCache();
  const out: SeasonSettlement = {
    seasonId: season.id,
    name: season.name,
    label: w.label,
    boards: res.boards.map((b) => ({ key: b.key, label: b.label, leader: b.rows[0] ? `${b.rows[0].name} (${b.rows[0].display})` : null, participants: b.participants })),
    paid: res.paid,
  };
  // Gewinner online: sofort benachrichtigen; offline: beim nächsten Einloggen (notified = 0)
  const told: { characterId: number; board: string; place: number }[] = [];
  for (const p of res.paid) {
    const c = loadedCharacterById(p.characterId);
    if (!c) continue;
    tellWinner(c, season.name, p.label, p.place, p.amount);
    told.push(p);
  }
  await markNotified(season.id, told, q);
  log.info(`Saison #${season.id} „${season.name}“ ausgewertet: ${res.paid.length} Preise, ${res.paid.reduce((s, p) => s + p.amount, 0)} $`);
  if (S.announce.get()) {
    const leaders = out.boards.filter((b) => b.leader && (b.key === RACE_TOTAL_BOARD || b.key.startsWith('comp:'))).map((b) => `${b.label}: ${b.leader}`);
    announceAll(
      HEADER,
      leaders.length
        ? `Saison „${season.name}“ ist beendet! ${leaders.join(' · ')}.${res.paid.length ? ' Die Preise wurden überwiesen.' : ''} Alle Ergebnisse in den Handy-Apps „Rennen“ und „Wettbewerbe“.`
        : `Saison „${season.name}“ ist beendet – ohne Wertungen.`,
      COLOR,
      S.announceSeconds.get(),
    );
  }
  return out;
}

function tellWinner(c: Character, seasonName: string, label: string, place: number, amount: number): void {
  const text = `Glückwunsch! Saison „${seasonName}“: Platz ${place} in „${label}“ – ${dollars(amount)} wurden auf dein Bankkonto überwiesen.`;
  notify(c.player, 'green', HEADER, text, 30);
  if (reachable(c)) {
    c.player.triggerEvent('smartphone_insertNewText', HEADER, text, -1);
    c.player.triggerEvent('sound_play', 'sms', 30, false);
  }
}

async function markNotified(seasonId: number, list: readonly { characterId: number; board: string; place: number }[], q: Queryable): Promise<void> {
  for (const x of list) {
    try {
      await q.execute('UPDATE `season_results` SET `notified` = 1 WHERE `season_id` = ? AND `board` = ? AND `place` = ? AND `character_id` = ?', [seasonId, x.board, x.place, x.characterId]);
    } catch (e) {
      log.error(`Saisonpreis-Benachrichtigung (Saison #${seasonId}, ${x.board}, Platz ${x.place}) nicht vermerkt`, e);
    }
  }
}

/** Beim Einloggen: offline gewonnene Saisonpreise einmalig melden */
export async function notifyPendingSeasonPrizes(c: Character, q: Queryable = db()): Promise<number> {
  const rows = await q.query(
    'SELECT r.`season_id`, r.`board`, r.`place`, r.`label`, r.`amount`, s.`name` AS `season_name` FROM `season_results` r JOIN `season_settlements` s ON s.`season_id` = r.`season_id` ' +
      'WHERE r.`character_id` = ? AND r.`notified` = 0 ORDER BY r.`season_id` ASC, r.`board` ASC LIMIT 20',
    [c.characterId],
  );
  for (const r of rows) tellWinner(c, String(r.season_name ?? ''), String(r.label ?? ''), Number(r.place) || 0, Number(r.amount) || 0);
  for (const r of rows) {
    await q.execute('UPDATE `season_results` SET `notified` = 1 WHERE `season_id` = ? AND `board` = ? AND `place` = ? AND `character_id` = ?', [
      Number(r.season_id),
      String(r.board),
      Number(r.place),
      c.characterId,
    ]);
  }
  return rows.length;
}

/**
 * Takt: beendete Saisons (letzter Tag vor dem heutigen, abzüglich Karenz) ohne Auswertungsvermerk auswerten. Abfrage
 * nur nach einem Tageswechsel oder alle RECHECK_MS (nachträglich angelegte Saison); nach einem Fehler im nächsten Takt.
 */
export async function checkSeasonEnd(t: Date = clock(), q: TxDb = db()): Promise<SeasonSettlement[]> {
  if (settling || !S.settle.get()) return [];
  const cutoff = new Date(t.getTime() - GRACE_MS);
  const cutoffDay = ymd(cutoff);
  if (cutoffDay === lastCheckedDay && t.getTime() - lastQueryAt < RECHECK_MS) return [];
  settling = true; // Sperre vor dem ersten await
  const done: SeasonSettlement[] = [];
  try {
    const oldest = ymd(new Date(cutoff.getFullYear(), cutoff.getMonth(), cutoff.getDate() - S.settleMaxAgeDays.get()));
    const rows = await q.query(
      'SELECT s.`id`, s.`name`, s.`starts_at`, s.`ends_at` FROM `calendar_seasons` s LEFT JOIN `season_settlements` x ON x.`season_id` = s.`id` ' +
        'WHERE s.`deleted_at` IS NULL AND s.`ends_at` < ? AND s.`ends_at` >= ? AND x.`season_id` IS NULL ORDER BY s.`ends_at` ASC, s.`id` ASC LIMIT 5',
      [cutoffDay, oldest],
    );
    for (const r of rows) {
      const first = parseDbDate(r.starts_at);
      const last = parseDbDate(r.ends_at);
      if (!first || !last) {
        log.warn(`Saison #${String(r.id)} hat ungültige Daten – nicht ausgewertet`);
        continue;
      }
      const s = await settleSeason({ id: Number(r.id), name: String(r.name ?? ''), first, last }, q);
      if (s) done.push(s);
    }
    lastQueryAt = t.getTime();
    // Bei 5 Treffern könnten weitere offen sein → nächster Takt prüft erneut
    lastCheckedDay = rows.length < 5 ? cutoffDay : '';
  } catch (e) {
    log.error('Saisonende nicht ausgewertet – neuer Versuch im nächsten Takt', e);
  } finally {
    settling = false;
  }
  return done;
}

/* ---------- /saison ---------- */
async function statusText(c: Character): Promise<string> {
  const live = await liveRaceSeason();
  if (!live) return 'Gerade läuft keine Saison. Die Ergebnisse der letzten Saison findest du in den Handy-Apps „Rennen“ und „Wettbewerbe“.';
  const i = live.standings.findIndex((s) => s.characterId === c.characterId);
  const lead = live.standings[0];
  const parts = [`Saison „${live.window.name}“ (${live.window.label}, noch ${live.info.daysLeft} ${live.info.daysLeft === 1 ? 'Tag' : 'Tage'})`];
  parts.push(`Rennen: ${lead ? `1. ${lead.name} (${pointsLabel(lead.points)})` : 'noch keine Punkte'}${i >= 0 ? `, du: Platz ${i + 1} (${pointsLabel(live.standings[i]!.points)})` : ''}`);
  return `${parts.join(' – ')}. Mehr in den Handy-Apps „Rennen“ und „Wettbewerbe“.`;
}

/* ---------- Registrierung ---------- */
/**
 * Von economy/competitions.ts registerCompetitions aufgerufen (main.ts übergibt dort die Kalender-Saison) – so bleibt
 * main.ts unverändert und es gibt genau eine Saison-Quelle. Mehrfacher Aufruf aktualisiert nur die Abhängigkeiten.
 */
export function registerSeasonScoring(deps: { season: () => SeasonInfo | null; compRanking: CompRanking }): void {
  seasonProvider = deps.season;
  compRanking = deps.compRanking;
  if (registered) return;
  registered = true;
  hooks.characterLoaded.add('season-scoring', async (p) => {
    const c = characterOf(p);
    if (c) await notifyPendingSeasonPrizes(c).catch((e) => log.error('Saisonpreise melden', e));
  });
  command('/saison', async ({ p, c }) => {
    notify(p, 'yellow', HEADER, await statusText(c).catch(() => 'Die Saison-Wertung ist gerade nicht erreichbar.'), 25);
  });
  every('season-scoring', TICK_MS, () => checkSeasonEnd().then(() => undefined));
}

/* ---------- Tests ---------- */
export function setSeasonClock(fn: (() => Date) | null): void {
  clock = fn ?? (() => new Date());
}
export function resetSeasonScoring(): void {
  settling = false;
  lastCheckedDay = '';
  lastQueryAt = 0;
  invalidateRaceSeasonCache();
  invalidateLastSeasonCache();
}
