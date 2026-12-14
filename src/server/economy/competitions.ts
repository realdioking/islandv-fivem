import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { cleanText } from '../../shared/validation';
import { CATEGORY_KEYS, COMPETITION_CATEGORIES, formatKg, isCompetitionCategory, type CatchKind, type CompetitionCategory } from '../../shared/competitions';
import type { AnimalKind } from '../../shared/hunting';
import { logAdmin } from '../admin/log';
import { announceColor } from '../admin/commands/shared';
import { setAchievementSeasonProvider, trackAchievementById, type SeasonProgress } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { db, type Queryable, type SqlParam } from '../core/db';
import { onClient } from '../core/events';
import { logMoney } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { quickOverride, quickTest } from '../core/tuning';
import type { SeasonInfo } from '../events/calendar-core';
import { activeSeason, activeSeasonWindow, compPrizes, lastSeasonView, registerSeasonScoring, SEASON_SETTINGS } from '../events/season-scoring';
import { reachable } from '../phone/data';
import { dollars, formatValue, keyLabel, periodAt, periodLabel, placeOf, prizePlan, rollFish, rollHuntPoints, type Period } from './competitions-core';

/**
 * COMP – Wettbewerbe Angeln und Jagd (13.12.2026, Betreiberwunsch; Spezifikation docs/specs/COMP-angeln-jagd.md).
 *
 * - Messwert: Jeder Fang (economy/fishing.ts, nach erfolgreichem Einlagern) bekommt ein Gewicht je Art und
 *   Größenklasse, jedes ausgenommene Tier (economy/hunting.ts, nach der Ausbeute) Jagdpunkte je Art. Der Wert steht nur
 *   im Wertungseintrag (competition_catches) – Items, Verkaufspreise und Fanglogik bleiben unverändert. Es gibt KEIN
 *   Client-Event, das einen Eintrag erzeugt: gewertet wird nur, was die bestehende, serverseitig geprüfte Logik
 *   (gültiger Angelplatz/Schlepper, registriertes Jagdtier mit Jagdgewehr erlegt) bereits als Fang verbucht.
 * - Wertung je Woche (Mo 00:00 – So 24:00 Serverzeit) in drei Kategorien: größter Fisch (schwerster Einzelfang),
 *   meiste Fische (Anzahl), beste Jagd (Summe der Jagdpunkte). Dazu Saison (laufende Kalender-Saison, nur lesend über
 *   events/calendar.ts currentSeason → events/season-scoring.ts) und Bestenliste aller Zeiten. Anzeige: Handy-App „Wettbewerbe“ und /wettbewerb.
 * - Wochenpreise (Einstellungen je Platz, 0 = aus) werden nach Wochenende automatisch gutgeschrieben – wie die
 *   Staatslotterie: Gutschrift per `moneyBank = moneyBank + ?` in der DB (auch offline) innerhalb EINER Transaktion mit
 *   dem Abrechnungsvermerk (competition_settlements, Primärschlüssel → keine Doppelauszahlung); online zusätzlich das
 *   geladene Konto nachziehen (das Speichern schreibt absolut). Offline-Gewinner werden beim nächsten Einloggen
 *   benachrichtigt (competition_prizes.notified).
 * - Turnier: Team (Recht wettbewerbe.tournament) startet mit /turnier ein zeitlich begrenztes Turnier in einer
 *   Kategorie; Fänge in dieser Zeit zählen zusätzlich dafür. Am Ende Wertung, Preise (Einstellungen) und Ankündigung.
 * - Takt alle 15 s (kein Tick pro Frame); die Wochenprüfung fragt die DB nur nach einem Zeitraumwechsel ab.
 */
const log = createLogger('competitions');
const HEADER = 'Wettbewerbe';
const CAT = 'Wettbewerbe';
const TICK_MS = 15_000;
/** Abrechnung erst so lange nach Wochenende (ein gerade noch gespeicherter Fang soll mitzählen) */
const SETTLE_GRACE_MS = 120_000;
/** Höchstzahl Zeilen einer Rangliste (eigener Platz) */
const RANK_LIMIT = 5000;
const QUICK_PERIOD_MIN = 10;
const COLOR = announceColor('cyan');

const R = defineRights('Wettbewerbe', {
  tournament: { label: 'Wettbewerbe – Angel-/Jagdturnier starten, vorzeitig werten, abbrechen (/turnier)', minRank: 6, roles: ['eventver'] },
});
export const COMPETITION_RIGHTS = R;

/* ---------- Einstellungen (/settings, Kategorie „Wettbewerbe“) ---------- */
const money = (key: string, label: string, def: number) => defineSetting({ key, label, category: CAT, type: 'int', default: def, min: 0, max: 1_000_000, hint: '0 = kein Preis' });
export const COMPETITION_SETTINGS = {
  enabled: defineSetting({ key: 'competition.enabled', label: 'Wettbewerbe: Fänge werten (Angeln/Jagd)', category: CAT, type: 'bool', default: true }),
  weeklyPrize1: money('competition.weeklyPrize1', 'Wettbewerbe: Wochenpreis Platz 1 je Kategorie ($)', 5000),
  weeklyPrize2: money('competition.weeklyPrize2', 'Wettbewerbe: Wochenpreis Platz 2 je Kategorie ($)', 2500),
  weeklyPrize3: money('competition.weeklyPrize3', 'Wettbewerbe: Wochenpreis Platz 3 je Kategorie ($)', 1000),
  tournamentPrize1: money('competition.tournamentPrize1', 'Wettbewerbe: Turnierpreis Platz 1 ($)', 3000),
  tournamentPrize2: money('competition.tournamentPrize2', 'Wettbewerbe: Turnierpreis Platz 2 ($)', 1500),
  tournamentPrize3: money('competition.tournamentPrize3', 'Wettbewerbe: Turnierpreis Platz 3 ($)', 750),
  minParticipants: defineSetting({ key: 'competition.minParticipants', label: 'Wettbewerbe: Preise erst ab so vielen Teilnehmern je Kategorie', category: CAT, type: 'int', default: 2, min: 1, max: 50 }),
  topCount: defineSetting({ key: 'competition.topCount', label: 'Wettbewerbe: Plätze je Rangliste in der App', category: CAT, type: 'int', default: 10, min: 3, max: 25 }),
  tournamentMinMinutes: defineSetting({ key: 'competition.tournamentMinMinutes', label: 'Wettbewerbe: Turnier mindestens (Minuten)', category: CAT, type: 'int', default: 10, min: 1, max: 1440 }),
  tournamentMaxMinutes: defineSetting({ key: 'competition.tournamentMaxMinutes', label: 'Wettbewerbe: Turnier höchstens (Minuten)', category: CAT, type: 'int', default: 240, min: 5, max: 10_080 }),
  announce: defineSetting({ key: 'competition.announce', label: 'Wettbewerbe: Sieger und Turniere an alle ankündigen', category: CAT, type: 'bool', default: true }),
  announceSeconds: defineSetting({ key: 'competition.announceSeconds', label: 'Wettbewerbe: Anzeigedauer der Ankündigung (Sekunden)', category: CAT, type: 'int', default: 20, min: 3, max: 120 }),
  catchNotice: defineSetting({ key: 'competition.catchNotice', label: 'Wettbewerbe: Messwert nach dem Fang melden', category: CAT, type: 'bool', default: true }),
  cacheSeconds: defineSetting({ key: 'competition.cacheSeconds', label: 'Wettbewerbe: Ranglisten zwischenspeichern (Sekunden)', category: CAT, type: 'int', default: 30, min: 5, max: 600, hint: 'weniger DB-Last; eigene Plätze sind höchstens so alt' }),
};
const S = COMPETITION_SETTINGS;
// Schnellmodus (Testserver): Wertungszeitraum 10 Minuten statt einer Woche – erscheint in der Startliste
quickOverride('Wettbewerbe: Wertungszeitraum (Minuten)', '1 Woche (Mo–So)', QUICK_PERIOD_MIN);
const quickMinutes = (): number | null => (quickTest() ? QUICK_PERIOD_MIN : null);
const weeklyPrizes = () => [S.weeklyPrize1.get(), S.weeklyPrize2.get(), S.weeklyPrize3.get()];
const tournamentPrizes = () => [S.tournamentPrize1.get(), S.tournamentPrize2.get(), S.tournamentPrize3.get()];

/* ---------- Zustand ---------- */
export interface Tournament {
  id: number;
  title: string;
  category: CompetitionCategory;
  startsAt: Date;
  endsAt: Date;
}
let tournament: Tournament | null = null;
let settling = false;
/**
 * Gesamtprüfung 13.12.2026: Ende der laufenden Abrechnung (Wochenwertung oder Turnier). Beide teilen sich die Sperre
 * `settling`; /turnier ende schlug während einer Wochenabrechnung bisher mit „konnte nicht gewertet werden“ fehl und
 * wartet jetzt stattdessen darauf. Der Takt überspringt wie bisher (nächster Takt versucht es erneut).
 */
let settlingDone: Promise<void> = Promise.resolve();
let releaseSettling: () => void = () => undefined;
function beginSettling(): void {
  settling = true;
  settlingDone = new Promise<void>((resolve) => (releaseSettling = resolve));
}
function endSettling(): void {
  settling = false;
  releaseSettling();
}
let starting = false;
let lastChecked = '';
let clock: () => Date = () => new Date();
let random: () => number = Math.random;

export interface RankRow {
  characterId: number;
  name: string;
  value: number;
}
const cache = new Map<string, { at: number; rows: RankRow[] }>();
/** Gesamtprüfung 13.12.2026 (Perf., Fund 12): laufende Ranglisten-Abfragen je Schlüssel; rankingGen erkennt Invalidierung */
const inflight = new Map<string, { gen: number; promise: Promise<RankRow[]> }>();
let rankingGen = 0;
function clearRankingCache(): void {
  cache.clear();
  inflight.clear();
  rankingGen++;
}

const characterById = (id: number) => [...characters.values()].find((c) => c.characterId === id);
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const currentPeriod = (t: Date = clock()): Period => periodAt(t, quickMinutes());
const announce = (text: string) => {
  if (S.announce.get()) announceAll(HEADER, text, COLOR, S.announceSeconds.get());
};

/* ---------- Wertungseinträge ---------- */

/** Wertungseintrag speichern (nur Server-intern aus Angeln/Jagd) */
async function recordCatch(c: Character, kind: CatchKind, species: string, itemId: number | null, measure: number, q: Queryable = db()): Promise<void> {
  const t = clock();
  const tour = tournament && COMPETITION_CATEGORIES[tournament.category].kind === kind && t >= tournament.startsAt && t < tournament.endsAt ? tournament.id : null;
  await q.execute(
    'INSERT INTO `competition_catches` (`character_id`, `kind`, `species`, `item_id`, `measure`, `period_key`, `tournament_id`, `caught_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [c.characterId, kind, species, itemId, Math.max(0, Math.round(measure)), currentPeriod(t).key, tour, toDbDateTime(t)],
  );
}

/**
 * Angeln (economy/fishing.ts reelIn): nach dem Einlagern eines Fangs. Müll (Algen, Schuh, Schrott) zählt nicht.
 * Liefert den gewürfelten Messwert (Tests); Speichern läuft asynchron, ein DB-Fehler stört das Angeln nicht.
 */
export function recordFishCatch(c: Character, itemId: number): { species: string; name: string; grams: number } | null {
  if (!S.enabled.get()) return null;
  const fish = rollFish(itemId, random);
  if (!fish) return null;
  void recordCatch(c, 'fish', fish.species, itemId, fish.grams)
    .then(() => {
      if (S.catchNotice.get()) notify(c.player, 'green', HEADER, `${fish.name}: ${formatKg(fish.grams)} – zählt für die Angel-Wertung.`, 6);
    })
    .catch((e) => log.error(`Fang von Charakter ${c.characterId} nicht gewertet`, e));
  return fish;
}

/** Jagd (economy/hunting.ts): nach dem Ausnehmen (Ausbeute vergeben). Liefert die Punkte (Tests). */
export function recordHuntKill(c: Character, kind: AnimalKind, animalName: string): number {
  if (!S.enabled.get()) return 0;
  const points = rollHuntPoints(kind, random);
  if (points <= 0) return 0;
  void recordCatch(c, 'hunt', kind, null, points)
    .then(() => {
      if (S.catchNotice.get()) notify(c.player, 'green', HEADER, `${animalName}: ${points} Jagdpunkte – zählen für die Jagd-Wertung.`, 6);
    })
    .catch((e) => log.error(`Jagd von Charakter ${c.characterId} nicht gewertet`, e));
  return points;
}

/* ---------- Ranglisten ---------- */
export type Scope = { type: 'period'; key: string } | { type: 'tournament'; id: number } | { type: 'range'; from: Date; to: Date } | { type: 'all' };

/** Feste Aggregate je Kategorie (keine Eingabe fließt in den SQL-Text) */
const AGG: Record<CompetitionCategory, string> = {
  fishBiggest: 'MAX(c.`measure`)',
  fishCount: 'COUNT(*)',
  huntPoints: 'SUM(c.`measure`)',
};

function scopeSql(scope: Scope): [string, SqlParam[]] {
  switch (scope.type) {
    case 'period':
      return [' AND c.`period_key` = ?', [scope.key]];
    case 'tournament':
      return [' AND c.`tournament_id` = ?', [scope.id]];
    case 'range':
      return [' AND c.`caught_at` >= ? AND c.`caught_at` < ?', [toDbDateTime(scope.from), toDbDateTime(scope.to)]];
    default:
      return ['', []];
  }
}

/** Rangliste einer Kategorie (absteigend, bei Gleichstand zählt der frühere erste Eintrag) */
export async function ranking(category: CompetitionCategory, scope: Scope, limit: number, q: Queryable = db()): Promise<RankRow[]> {
  const [where, params] = scopeSql(scope);
  const rows = await q.query<{ cid: unknown; v: unknown; firstname: unknown; lastname: unknown }>(
    `SELECT c.\`character_id\` AS \`cid\`, ${AGG[category]} AS \`v\`, MIN(c.\`id\`) AS \`first_id\`, ch.\`firstname\`, ch.\`lastname\` ` +
      'FROM `competition_catches` c LEFT JOIN `characters` ch ON ch.`id` = c.`character_id` ' +
      `WHERE c.\`kind\` = ?${where} GROUP BY c.\`character_id\`, ch.\`firstname\`, ch.\`lastname\` ORDER BY \`v\` DESC, \`first_id\` ASC LIMIT ?`,
    [COMPETITION_CATEGORIES[category].kind, ...params, Math.max(1, Math.min(RANK_LIMIT, Math.floor(limit)))],
  );
  return rows.map((r) => ({
    characterId: Number(r.cid),
    name: r.firstname ? `${String(r.firstname)} ${String(r.lastname ?? '')}`.trim() : 'Unbekannt',
    value: Number(r.v) || 0,
  }));
}

const scopeKey = (category: CompetitionCategory, scope: Scope) =>
  `${category}|${scope.type}|${scope.type === 'period' ? scope.key : scope.type === 'tournament' ? scope.id : scope.type === 'range' ? `${scope.from.getTime()}-${scope.to.getTime()}` : ''}`;

/** Rangliste mit Zwischenspeicher (`competition.cacheSeconds`) – für Anzeige, nie für Auszahlungen */
async function cachedRanking(category: CompetitionCategory, scope: Scope): Promise<RankRow[]> {
  const key = scopeKey(category, scope);
  const hit = cache.get(key);
  const t = Date.now();
  if (hit && t - hit.at < S.cacheSeconds.get() * 1000) return hit.rows;
  // Gesamtprüfung 13.12.2026 (Perf., Fund 12): läuft die Aggregation für diesen Schlüssel schon, darauf warten
  // (Single-Flight) statt sie je gleichzeitigem App-Aufruf erneut zu starten
  const running = inflight.get(key);
  if (running && running.gen === rankingGen) return running.promise;
  const gen = rankingGen;
  const flight = { gen, promise: ranking(category, scope, RANK_LIMIT) };
  inflight.set(key, flight);
  try {
    const rows = await flight.promise;
    // nach clearRankingCache (Turnier gewertet/abgebrochen) keinen veralteten Stand speichern
    if (rankingGen === gen) cache.set(key, { at: t, rows });
    if (cache.size > 200) for (const [k, v] of cache) if (t - v.at >= S.cacheSeconds.get() * 1000) cache.delete(k);
    return rows;
  } finally {
    if (inflight.get(key) === flight) inflight.delete(key);
  }
}

export interface BoardView {
  category: CompetitionCategory;
  label: string;
  top: { place: number; name: string; value: string; own: boolean }[];
  own: { place: number; value: string } | null;
  participants: number;
}

async function board(c: Character, category: CompetitionCategory, scope: Scope): Promise<BoardView> {
  const rows = await cachedRanking(category, scope);
  const place = placeOf(rows, c.characterId);
  return {
    category,
    label: COMPETITION_CATEGORIES[category].label,
    top: rows.slice(0, S.topCount.get()).map((r, i) => ({ place: i + 1, name: r.name, value: formatValue(category, r.value), own: r.characterId === c.characterId })),
    own: place ? { place, value: formatValue(category, rows[place - 1]!.value) } : null,
    participants: rows.length,
  };
}

/**
 * Laufende Kalender-Saison als Zeitraum (nur lesend). SEASON 14.12.2026: einheitliche Saison-Quelle und Fenster aus
 * events/season-scoring.ts (dieselbe Definition wie Rennen und Saisonende-Auswertung, keine eigene Berechnung mehr).
 */
function seasonScope(): { name: string; label: string; scope: Scope } | null {
  const w = activeSeasonWindow();
  return w ? { name: w.name, label: w.label, scope: { type: 'range', from: w.from, to: w.to } } : null;
}

/**
 * Erfolge (ACH): gewertete Einträge (Fänge/Jagden) eines Charakters in der laufenden Kalender-Saison – für die
 * Saison-Ziele der Profil-App (character/achievements.ts, nur Anzeige). Ohne laufende Saison null.
 */
export async function seasonEntries(characterId: number, q: Queryable = db()): Promise<SeasonProgress | null> {
  const s = activeSeason();
  const season = seasonScope();
  if (!s || !season || season.scope.type !== 'range') return null;
  const [r] = await q.query<{ n: unknown }>('SELECT COUNT(*) AS `n` FROM `competition_catches` WHERE `character_id` = ? AND `caught_at` >= ? AND `caught_at` < ?', [
    characterId,
    toDbDateTime(season.scope.from),
    toDbDateTime(season.scope.to),
  ]);
  return { name: season.name, label: season.label, daysLeft: s.daysLeft, entries: Number(r?.n ?? 0) || 0 };
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** Wertungsschluss: "So 23:59 Uhr", am letzten Tag "heute 23:59 Uhr" */
function endText(period: Period, t: Date): string {
  const last = new Date(period.end.getTime() - 60_000);
  return `${last.toDateString() === t.toDateString() ? 'heute' : WEEKDAYS[last.getDay()]} ${hm(last)} Uhr`;
}

/** Daten der Handy-App „Wettbewerbe“ */
export async function competitionData(c: Character) {
  const t = clock();
  const period = currentPeriod(t);
  const boards = (scope: Scope, cats: readonly CompetitionCategory[] = CATEGORY_KEYS) => Promise.all(cats.map((k) => board(c, k, scope)));
  const season = seasonScope();
  const tour = tournament;
  return {
    enabled: S.enabled.get(),
    week: { label: periodLabel(period), ends: endText(period, t), boards: await boards({ type: 'period', key: period.key }) },
    season: season ? { name: season.name, label: season.label, boards: await boards(season.scope) } : null,
    // SEASON 14.12.2026: Saisonpreise (Standard 0 = nur Ehre) und Ergebnis der zuletzt ausgewerteten Saison
    seasonPrizes: compPrizes(),
    seasonMinParticipants: SEASON_SETTINGS.minParticipants.get(),
    lastSeason: await lastSeasonView('comp', c.characterId).catch((e) => (log.error('Letzte Saison laden', e), null)),
    allTime: { boards: await boards({ type: 'all' }) },
    tournament: tour
      ? {
          title: tour.title,
          categoryLabel: COMPETITION_CATEGORIES[tour.category].label,
          ends: `${hm(tour.endsAt)} Uhr`,
          prizes: tournamentPrizes(),
          board: await board(c, tour.category, { type: 'tournament', id: tour.id }),
        }
      : null,
    prizes: weeklyPrizes(),
    minParticipants: S.minParticipants.get(),
  };
}

/* ---------- Abrechnung (Woche/Turnier) ---------- */
export interface PaidPrize {
  prizeId: number;
  characterId: number;
  category: CompetitionCategory;
  place: number;
  amount: number;
  value: number;
  newTotal: number;
  onlineBefore: Character | undefined;
}
export interface Settlement {
  key: string;
  label: string;
  leaders: { category: CompetitionCategory; name: string; value: number }[];
  /** Plätze 1–3 je Kategorie (nur bei genügend Teilnehmern, unabhängig von Preisen) – für die Erfolge (ACH) */
  placed: { characterId: number; category: CompetitionCategory; place: number }[];
  paid: PaidPrize[];
}

/**
 * Zeitraum abrechnen: Vermerk (Primärschlüssel), Ranglisten, Gutschriften und Preiszeilen in EINER Transaktion.
 * Schon abgerechnet → null. Turnier: Status running → finished in derselben Transaktion.
 */
async function settle(key: string, label: string, scope: Scope, cats: readonly CompetitionCategory[], prizes: readonly number[], tournamentId: number | null): Promise<Settlement | null> {
  const minP = S.minParticipants.get();
  const result = await db().transaction(async (tx): Promise<Settlement | null> => {
    if (tournamentId !== null) {
      const res = await tx.execute("UPDATE `competition_tournaments` SET `status` = 'finished' WHERE `id` = ? AND `status` = 'running'", [tournamentId]);
      if (res.affectedRows === 0) return null;
    }
    const ins = await tx.execute('INSERT IGNORE INTO `competition_settlements` (`period_key`, `label`) VALUES (?, ?)', [key, label.slice(0, 64)]);
    if (ins.affectedRows === 0) return null;
    const out: Settlement = { key, label, leaders: [], paid: [], placed: [] };
    for (const cat of cats) {
      const rows = await ranking(cat, scope, Math.max(prizes.length, minP), tx);
      if (rows[0]) out.leaders.push({ category: cat, name: rows[0].name, value: rows[0].value });
      if (rows.length >= Math.max(1, minP)) rows.slice(0, 3).forEach((r, i) => out.placed.push({ characterId: r.characterId, category: cat, place: i + 1 }));
      for (const [place, rawAmount] of prizePlan(prizes, rows.length, minP)) {
        const row = rows[place - 1]!;
        const amount = roundMoney(rawAmount);
        const onlineBefore = characterById(row.characterId);
        const upd = await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ?', [amount, row.characterId]);
        if (upd.affectedRows === 0) {
          log.warn(`${label}: Platz ${place} (${cat}) gehört zu einem nicht mehr vorhandenen Charakter #${row.characterId} – kein Preis`);
          continue;
        }
        const [m] = await tx.query<{ moneyBank: unknown }>('SELECT `moneyBank` FROM `characters` WHERE `id` = ?', [row.characterId]);
        const p = await tx.execute('INSERT INTO `competition_prizes` (`period_key`, `category`, `place`, `character_id`, `amount`, `measure`) VALUES (?, ?, ?, ?, ?, ?)', [
          key,
          cat,
          place,
          row.characterId,
          amount,
          Math.max(0, Math.round(row.value)),
        ]);
        out.paid.push({ prizeId: p.insertId, characterId: row.characterId, category: cat, place, amount, value: row.value, newTotal: Number(m?.moneyBank ?? 0) || 0, onlineBefore });
      }
    }
    return out;
  });
  if (!result) return null;
  clearRankingCache();
  // Nach dem Commit: geladene Konten nachziehen (wie Staatslotterie), Gewinner benachrichtigen
  const notifiedIds: number[] = [];
  for (const p of result.paid) {
    const text = `Wettbewerb ${label}: Platz ${p.place} ${COMPETITION_CATEGORIES[p.category].label}`;
    const now = characterById(p.characterId);
    if (now && now === p.onlineBefore) now.bankTransaction(text, p.amount);
    else {
      if (now || p.onlineBefore) log.warn(`Gewinner #${p.characterId} hat sich während der Abrechnung ein-/ausgeloggt – Gutschrift ${p.amount}$ ist in der DB gebucht, bitte Kontostand prüfen`);
      logMoney(p.characterId, p.newTotal, p.amount, text, true);
    }
    if (now) {
      tellWinner(now, label, p.category, p.place, p.amount);
      notifiedIds.push(p.prizeId);
    }
  }
  await markNotified(notifiedIds);
  // Erfolge (ACH): Platzierungen nach dem Commit (Abrechnung genau einmal je Zeitraum; Empfänger auch offline)
  for (const x of result.placed) {
    if (tournamentId !== null) {
      if (x.place === 1) void trackAchievementById(x.characterId, 'compTournamentWins');
      continue;
    }
    void trackAchievementById(x.characterId, 'compPodiums');
    if (x.place === 1) void trackAchievementById(x.characterId, 'compWeeklyWins');
  }
  log.info(`${label} abgerechnet: ${result.paid.length} Preise, ${result.paid.reduce((s, p) => s + p.amount, 0)} $`);
  return result;
}

function tellWinner(c: Character, label: string, category: CompetitionCategory, place: number, amount: number): void {
  const text = `Glückwunsch! Platz ${place} in „${COMPETITION_CATEGORIES[category].label}“ (${label}) – ${dollars(amount)} wurden auf dein Bankkonto überwiesen.`;
  notify(c.player, 'green', HEADER, text, 30);
  if (reachable(c)) {
    c.player.triggerEvent('smartphone_insertNewText', HEADER, text, -1);
    c.player.triggerEvent('sound_play', 'sms', 30, false);
  }
}

async function markNotified(ids: number[], q: Queryable = db()): Promise<void> {
  if (ids.length === 0) return;
  try {
    await q.execute(`UPDATE \`competition_prizes\` SET \`notified\` = 1 WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`, ids);
  } catch (e) {
    log.error(`Gewinnbenachrichtigung für Preis(e) ${ids.join(', ')} nicht vermerkt`, e);
  }
}

/** Beim Einloggen: offline gewonnene Preise einmalig melden */
export async function notifyPendingPrizes(c: Character, q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ id: unknown; period_key: unknown; category: unknown; place: unknown; amount: unknown }>(
    'SELECT `id`, `period_key`, `category`, `place`, `amount` FROM `competition_prizes` WHERE `character_id` = ? AND `notified` = 0 ORDER BY `id` ASC LIMIT 20',
    [c.characterId],
  );
  if (rows.length === 0) return 0;
  for (const r of rows) {
    const cat = String(r.category);
    const key = String(r.period_key);
    if (!isCompetitionCategory(cat)) continue;
    tellWinner(c, key.startsWith('t:') ? `Turnier #${key.slice(2)}` : `Woche ${keyLabel(key)}`, cat, Number(r.place) || 0, Number(r.amount) || 0);
  }
  await markNotified(rows.map((r) => Number(r.id)), q);
  return rows.length;
}

function winnersText(s: Settlement): string {
  return s.leaders.map((l) => `${COMPETITION_CATEGORIES[l.category].label}: ${l.name} (${formatValue(l.category, l.value)})`).join(' · ');
}

/** Abgelaufene Wochen abrechnen (Takt; DB-Abfrage nur nach einem Zeitraumwechsel bzw. nach einem Fehler) */
export async function checkWeekly(t: Date = clock()): Promise<Settlement[]> {
  if (settling) return [];
  const cutoff = periodAt(new Date(t.getTime() - SETTLE_GRACE_MS), quickMinutes()).key;
  if (cutoff === lastChecked) return [];
  beginSettling();
  const done: Settlement[] = [];
  try {
    const rows = await db().query<{ period_key: unknown }>(
      'SELECT DISTINCT `period_key` FROM `competition_catches` WHERE `period_key` < ? AND `period_key` NOT IN (SELECT `period_key` FROM `competition_settlements`) ORDER BY `period_key` ASC LIMIT 5',
      [cutoff],
    );
    for (const r of rows) {
      const key = String(r.period_key);
      const label = `Woche ${keyLabel(key)}`;
      const s = await settle(key, label, { type: 'period', key }, CATEGORY_KEYS, weeklyPrizes(), null);
      if (!s) continue;
      done.push(s);
      if (s.leaders.length) announce(`Wochenwertung Angeln & Jagd (${keyLabel(key)}) – Sieger: ${winnersText(s)}.${s.paid.length ? ' Die Preise wurden überwiesen.' : ''}`);
    }
    // Bei 5 Treffern könnten weitere offen sein → nächster Takt prüft erneut
    if (rows.length < 5) lastChecked = cutoff;
  } catch (e) {
    log.error('Wochenwertung nicht abgerechnet – neuer Versuch im nächsten Takt', e);
  } finally {
    endSettling();
  }
  return done;
}

/* ---------- Turnier ---------- */
export type Result = { ok: string } | { error: string };

const CATEGORY_ALIASES: Record<string, CompetitionCategory> = {
  fisch: 'fishBiggest',
  groesster: 'fishBiggest',
  größter: 'fishBiggest',
  gewicht: 'fishBiggest',
  anzahl: 'fishCount',
  fische: 'fishCount',
  meiste: 'fishCount',
  jagd: 'huntPoints',
  punkte: 'huntPoints',
};
export const categoryFromWord = (w: string | undefined): CompetitionCategory | null => (w ? (CATEGORY_ALIASES[w.toLowerCase()] ?? null) : null);
const kindTitle = (cat: CompetitionCategory) => (COMPETITION_CATEGORIES[cat].kind === 'fish' ? 'Angelturnier' : 'Jagdturnier');

export async function startTournament(p: IvPlayer, c: Character, category: CompetitionCategory, minutes: number, rawTitle: string): Promise<Result> {
  if (!can(p, R.tournament)) return { error: 'Dazu fehlt dir das Recht.' };
  if (!S.enabled.get()) return { error: 'Die Wettbewerbe sind gerade abgeschaltet (/settings).' };
  if (tournament) return { error: 'Es läuft bereits ein Turnier.' };
  const min = S.tournamentMinMinutes.get();
  const max = Math.max(min, S.tournamentMaxMinutes.get());
  if (!Number.isInteger(minutes) || minutes < min || minutes > max) return { error: `Dauer: ${min}–${max} Minuten.` };
  const title = cleanText(rawTitle, 48) || `${kindTitle(category)}: ${COMPETITION_CATEGORIES[category].label}`;
  if (starting) return { error: 'Ein Turnier wird gerade gestartet.' };
  starting = true; // Sperre vor dem ersten await (Doppelstart)
  let res: { insertId: number };
  const startsAt = clock();
  const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
  try {
    const [running] = await db().query<{ id: unknown }>("SELECT `id` FROM `competition_tournaments` WHERE `status` = 'running' LIMIT 1");
    if (running || tournament) return { error: 'Es läuft bereits ein Turnier.' };
    res = await db().execute('INSERT INTO `competition_tournaments` (`title`, `category`, `starts_at`, `ends_at`, `created_by`) VALUES (?, ?, ?, ?, ?)', [
      title,
      category,
      toDbDateTime(startsAt),
      toDbDateTime(endsAt),
      c.characterId,
    ]);
    tournament = { id: res.insertId, title, category, startsAt, endsAt };
  } finally {
    starting = false;
  }
  logAdmin(p, 'Turnier', `Turnier #${res.insertId} „${title}“ (${COMPETITION_CATEGORIES[category].label}, ${minutes} min) gestartet`, true);
  const prizes = prizePlan(tournamentPrizes(), 3, 1).map(([pl, a]) => `${pl}. ${dollars(a)}`);
  announce(`${kindTitle(category)} „${title}“ hat begonnen! Wertung: ${COMPETITION_CATEGORIES[category].label}, bis ${hm(endsAt)} Uhr.${prizes.length ? ` Preise: ${prizes.join(', ')}.` : ''}`);
  return { ok: `Turnier #${res.insertId} gestartet (bis ${hm(endsAt)} Uhr).` };
}

/** Turnier auswerten (Ablauf im Takt oder vorzeitig per /turnier ende) */
export async function finishTournament(by: { p: IvPlayer; c: Character } | null = null): Promise<Settlement | null> {
  // Gesamtprüfung 13.12.2026: /turnier ende wartet auf eine laufende Abrechnung (Wochenwertung/Takt) statt abzulehnen
  if (by) while (settling) await settlingDone;
  const tour = tournament;
  if (!tour || settling) return null;
  beginSettling();
  try {
    if (by) {
      const t = clock();
      if (t < tour.endsAt) {
        tour.endsAt = t;
        await db().execute("UPDATE `competition_tournaments` SET `ends_at` = ?, `ended_by` = ? WHERE `id` = ? AND `status` = 'running'", [toDbDateTime(t), by.c.characterId, tour.id]);
      }
      logAdmin(by.p, 'Turnier', `Turnier #${tour.id} „${tour.title}“ vorzeitig gewertet`, true);
    }
    const s = await settle(`t:${tour.id}`, `Turnier „${tour.title}“`, { type: 'tournament', id: tour.id }, [tour.category], tournamentPrizes(), tour.id);
    tournament = null;
    if (s) {
      const lead = s.leaders[0];
      announce(
        lead
          ? `${kindTitle(tour.category)} „${tour.title}“ ist beendet! Sieger: ${lead.name} (${formatValue(lead.category, lead.value)}).${s.paid.length ? ' Die Preise wurden überwiesen.' : ''}`
          : `${kindTitle(tour.category)} „${tour.title}“ ist beendet – ohne Teilnehmer.`,
      );
    }
    return s;
  } catch (e) {
    log.error(`Turnier #${tour.id} nicht gewertet – neuer Versuch im nächsten Takt`, e);
    return null;
  } finally {
    endSettling();
  }
}

export async function cancelTournament(p: IvPlayer, c: Character): Promise<Result> {
  if (!can(p, R.tournament)) return { error: 'Dazu fehlt dir das Recht.' };
  const tour = tournament;
  if (!tour || settling) return { error: 'Es läuft kein Turnier.' };
  tournament = null; // vor dem await: keine gleichzeitige Wertung im Takt
  try {
    await db().execute("UPDATE `competition_tournaments` SET `status` = 'cancelled', `ended_by` = ? WHERE `id` = ? AND `status` = 'running'", [c.characterId, tour.id]);
  } catch (e) {
    tournament = tour;
    throw e;
  }
  clearRankingCache();
  logAdmin(p, 'Turnier', `Turnier #${tour.id} „${tour.title}“ abgebrochen (ohne Wertung)`, true);
  announce(`${kindTitle(tour.category)} „${tour.title}“ wurde abgebrochen.`);
  return { ok: `Turnier #${tour.id} abgebrochen.` };
}

/** Laufendes Turnier nach einem Neustart laden (ein überfälliges wird im ersten Takt gewertet) */
export async function loadCompetitions(q: Queryable = db()): Promise<void> {
  const [r] = await q.query<{ id: unknown; title: unknown; category: unknown; starts_at: unknown; ends_at: unknown }>(
    "SELECT `id`, `title`, `category`, `starts_at`, `ends_at` FROM `competition_tournaments` WHERE `status` = 'running' ORDER BY `id` DESC LIMIT 1",
  );
  tournament = null;
  if (!r) return;
  const category = String(r.category);
  const startsAt = parseDbDate(r.starts_at);
  const endsAt = parseDbDate(r.ends_at);
  if (!isCompetitionCategory(category) || !startsAt || !endsAt) {
    log.warn(`Turnier #${String(r.id)} hat ungültige Daten und wird ignoriert`);
    return;
  }
  tournament = { id: Number(r.id), title: String(r.title), category, startsAt, endsAt };
}

/** Takt: Turnierende und Wochenwechsel */
export async function competitionTick(t: Date = clock()): Promise<void> {
  if (tournament && t >= tournament.endsAt) await finishTournament();
  await checkWeekly(t);
}

/* ---------- Anzeige ohne Handy ---------- */
async function statusText(c: Character): Promise<string> {
  const period = currentPeriod();
  const parts: string[] = [];
  for (const cat of CATEGORY_KEYS) {
    const rows = await cachedRanking(cat, { type: 'period', key: period.key });
    const place = placeOf(rows, c.characterId);
    const lead = rows[0];
    parts.push(`${COMPETITION_CATEGORIES[cat].label}: ${lead ? `1. ${lead.name} (${formatValue(cat, lead.value)})` : 'noch niemand'}${place ? `, du: ${place}.` : ''}`);
  }
  return `Woche ${periodLabel(period)} – ${parts.join(' | ')}`;
}

async function tournamentText(c: Character): Promise<string> {
  const tour = tournament;
  if (!tour) return 'Gerade läuft kein Turnier.';
  const rows = await cachedRanking(tour.category, { type: 'tournament', id: tour.id });
  const place = placeOf(rows, c.characterId);
  const lead = rows[0];
  return `${kindTitle(tour.category)} „${tour.title}“ (${COMPETITION_CATEGORIES[tour.category].label}) bis ${hm(tour.endsAt)} Uhr – ${lead ? `Führung: ${lead.name} (${formatValue(tour.category, lead.value)})` : 'noch keine Wertung'}${place ? `, dein Platz: ${place}` : ''}.`;
}

/* ---------- Registrierung ---------- */
const withPhone =
  (fn: (p: IvPlayer, c: Character) => Promise<void>) =>
  async (p: IvPlayer): Promise<void> => {
    const c = characterOf(p);
    if (!c || !c.loaded || !reachable(c)) return;
    await fn(p, c);
  };

export function registerCompetitions(seasonProvider: () => SeasonInfo | null = () => null): void {
  // SEASON 14.12.2026: Kalender-Saison (aus main.ts) an die Saison-Wertung weiterreichen – dort einzige Saison-Quelle;
  // die Saison-Ranglisten und die Auswertung am Saisonende nutzen dieselbe Rangliste wie hier (ranking)
  registerSeasonScoring({ season: seasonProvider, compRanking: ranking });
  setAchievementSeasonProvider(seasonEntries); // Erfolge (ACH): Saison-Ziele in der Profil-App
  hooks.characterLoaded.add('competitions', async (p) => {
    const c = characterOf(p);
    if (c) await notifyPendingPrizes(c).catch((e) => log.error('Wettbewerbspreise melden', e));
  });
  onClient(
    'competition_request',
    [],
    withPhone(async (p, c) => {
      try {
        p.triggerEvent('smartphone_setCompetitionData', JSON.stringify(await competitionData(c)));
      } catch (e) {
        log.error('Wettbewerbsdaten laden', e);
        notify(p, 'red', HEADER, 'Die Wettbewerbe sind gerade nicht erreichbar.');
      }
    }),
    { cost: 2 },
  );
  // /wettbewerb – Wochenstand ohne Handy
  command('/wettbewerb', async ({ p, c }) => {
    notify(p, 'yellow', HEADER, await statusText(c).catch(() => 'Die Wettbewerbe sind gerade nicht erreichbar.'), 25);
  });
  // /turnier – Stand; Team: /turnier start <fisch|anzahl|jagd> <Minuten> [Titel], /turnier ende, /turnier abbrechen
  command('/turnier', async ({ p, c, words, check }) => {
    const action = check[1];
    const reply = (r: Result) => notify(p, 'ok' in r ? 'green' : 'red', HEADER, 'ok' in r ? r.ok : r.error);
    if (action === 'start') {
      if (!can(p, R.tournament)) return;
      const cat = categoryFromWord(check[2]);
      const minutes = tryInt(check[3]);
      if (!cat || minutes === null) return notify(p, 'red', HEADER, 'Benutzung: /turnier start <fisch|anzahl|jagd> <Minuten> [Titel]');
      return reply(await startTournament(p, c, cat, minutes, words.slice(4).join(' ')).catch((e) => (log.error('Turnier starten', e), { error: 'Turnier konnte nicht gestartet werden.' })));
    }
    if (action === 'ende') {
      if (!can(p, R.tournament)) return;
      if (!tournament) return notify(p, 'red', HEADER, 'Es läuft kein Turnier.');
      const tourId = tournament.id;
      const s = await finishTournament({ p, c });
      if (s) return notify(p, 'green', HEADER, 'Turnier gewertet.');
      // Gesamtprüfung 13.12.2026: während des Wartens im Takt gewertet bzw. abgebrochen → kein Fehler
      if (tournament?.id !== tourId) return notify(p, 'yellow', HEADER, 'Das Turnier wurde inzwischen bereits gewertet bzw. beendet.');
      return notify(p, 'red', HEADER, 'Turnier konnte nicht gewertet werden.');
    }
    if (action === 'abbrechen') {
      if (!can(p, R.tournament)) return;
      return reply(await cancelTournament(p, c).catch((e) => (log.error('Turnier abbrechen', e), { error: 'Turnier konnte nicht abgebrochen werden.' })));
    }
    notify(p, 'yellow', HEADER, await tournamentText(c).catch(() => 'Die Wettbewerbe sind gerade nicht erreichbar.'), 20);
  });
  every('competitions', TICK_MS, () => competitionTick());
}

/* ---------- Tests ---------- */
export function setCompetitionClock(fn: (() => Date) | null): void {
  clock = fn ?? (() => new Date());
}
export function setCompetitionRandom(fn: (() => number) | null): void {
  random = fn ?? Math.random;
}
export function resetCompetitions(): void {
  tournament = null;
  endSettling();
  starting = false;
  lastChecked = '';
  clearRankingCache();
}
export const competitionState = () => ({ tournament: tournament && { ...tournament }, settling, lastChecked });
