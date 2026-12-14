import { rpLabel } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { parseDbDate } from '../../shared/datetime';
import { fractionById } from './core';

/**
 * Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): „wenn Staat so oft gegen Badfrak X verliert darf Staat mehr
 * sein und andersrum genauso.“
 *
 * Jedes Szenario mit Cap (Start durch eine Badfraktion, fraction/szenario.ts) speichert sein Ergebnis in
 * `szenario_result` (V065): Badfrak gewinnt = Tresor aufgebrochen, Staat gewinnt = Fortschritt abgebrochen, während der
 * Staat im Umkreis war (Gesamtprüfung 13.12.2026: Abbruch ohne Staat – z. B. Selbstabbruch/Ausloggen – zählt nicht). Aus den
 * letzten N Ergebnissen gegen DIESE Fraktion entsteht beim Start die Obergrenze je Seite:
 *   saldo = Badfrak-Siege − Staatssiege
 *   saldo > 0 → Staat +min(saldo·step, maxBonus), saldo < 0 → Badfrak +min(|saldo|·step, maxBonus).
 * Die Grenze gilt für den ganzen Lauf (beim Start festgelegt). Überschreitung wird nur gemeldet (Team, Ergebnis,
 * Spieler der Seite) – keine automatische Strafe (Betreiberlinie: kein Auto-Bann).
 *
 * SZCAP (Betreiberwunsch 14.12.2026, docs/specs/SZCAP-begegnung-gefecht.md): Wer ein Szenario „gewinnt“, entscheidet
 * nicht mehr allein der Ausgang, sondern das Aufeinandertreffen. Während des Laufs zählt der Cap-Takt je Seite
 * Mitglieder (Staat im Dienst / Starterfraktion) und Fraktionsfahrzeuge im Umkreis (Spitzenwerte); Begegnung = beide
 * Seiten gleichzeitig präsent. Gefecht = Waffentreffer zwischen den Seiten im Umkreis (hooks.playerHit). Wertung beim
 * Ende: Begegnung + Gefecht → Seite mit mehr Lebenden im Umkreis gewinnt (Gleichstand → Ausgang: Tresor auf = Angreifer,
 * sonst Staat). Ohne Gefecht zählt das Ergebnis nicht (szenario.capCountWithoutFight an = bisherige Regel). Jedes Ende
 * wird mit Zahlen und Wertungsgrund in szenario_result gespeichert (V082), nicht gewertete mit winner 'none'.
 *
 * Betreiber-Entscheidungen 14.12.2026: Staat-Seite = 2/3/7 im Dienst + andere Fraktionen nur im Spezialdienst; als
 * „Lebende“ zählen nur Gefechtsbeteiligte (Treffer an der Gegenseite gesetzt oder von ihr erhalten, markInvolved; V083
 * speichert ihre Zahl je Seite); Gewichtung nach Deutlichkeit in /settings (Standard aus).
 */
const log = createLogger('szenario-cap');

const CATEGORY = 'Szenarien';
/** Höchstwert von szenario.capHistory – so viele Ergebnisse je Fraktion werden im Speicher gehalten */
export const HISTORY_KEEP = 20;
export const CAP_SETTINGS = {
  dynamic: defineSetting({ key: 'szenario.capDynamic', label: 'Cap dynamisch nach Bilanz (aus = immer Grundwert)', category: CATEGORY, type: 'bool', default: true }),
  baseState: defineSetting({ key: 'szenario.capBaseState', label: 'Cap: Grundwert Staat (Personen im Umkreis)', category: CATEGORY, type: 'int', default: 10, min: 1, max: 100 }),
  baseBad: defineSetting({ key: 'szenario.capBaseBad', label: 'Cap: Grundwert Angreifer (Personen im Umkreis)', category: CATEGORY, type: 'int', default: 10, min: 1, max: 100 }),
  history: defineSetting({ key: 'szenario.capHistory', label: 'Cap: Bilanz aus den letzten N Szenarien dieser Fraktion', category: CATEGORY, type: 'int', default: 5, min: 1, max: HISTORY_KEEP }),
  step: defineSetting({ key: 'szenario.capStep', label: 'Cap: Zusatzplätze je Sieg Überhang', category: CATEGORY, type: 'int', default: 1, min: 0, max: 10 }),
  maxBonus: defineSetting({ key: 'szenario.capMaxBonus', label: 'Cap: höchstens so viele Zusatzplätze', category: CATEGORY, type: 'int', default: 5, min: 0, max: 50 }),
  overGraceSeconds: defineSetting({
    key: 'szenario.capOverGraceSeconds',
    label: 'Cap: Meldung an das Team, wenn eine Seite so lange über der Grenze liegt (s)',
    category: CATEGORY,
    type: 'int',
    default: 30,
    min: 5,
    max: 600,
  }),
  countWithoutFight: defineSetting({
    key: 'szenario.capCountWithoutFight',
    label: 'Cap: Szenarien ohne Schusswechsel trotzdem werten (bisherige Regel)',
    category: CATEGORY,
    type: 'bool',
    default: false,
    hint: 'Aus: nur Szenarien mit Begegnung und Gefecht zählen. An: ohne Gefecht gilt die alte Regel (Tresor auf = Angreifer, Abbruch mit Staat im Umkreis = Staat).',
  }),
  /* Betreiber-Entscheidung 14.12.2026 („Lass es anpassbar ist /settings rein machen“): Gewichtung nach Deutlichkeit,
     Standard aus (100 %). Wirkt sofort – die Bilanz wird bei jedem Start und bei /szenariocap neu gerechnet. */
  closeWinPercent: defineSetting({
    key: 'szenario.capCloseWinPercent',
    label: 'Cap-Bilanz: knapper Gefechtssieg zählt so viel % eines Sieges (100 = jeder Sieg zählt gleich)',
    category: CATEGORY,
    type: 'int',
    default: 100,
    min: 0,
    max: 100,
    hint:
      'Gewichtung nach Deutlichkeit. 100 = aus (Standard). Beispiel 50: ein knapper Sieg zählt als halber Sieg, ein deutlicher Sieg ' +
      'immer voll. Gilt sofort für neue Szenarien und /szenariocap, auch für die gespeicherte Bilanz. Szenarien ohne Gefecht zählen immer voll.',
  }),
  clearWinRatioPercent: defineSetting({
    key: 'szenario.capClearWinRatioPercent',
    label: 'Cap-Bilanz: Sieg ist deutlich ab so viel % der lebenden Beteiligten des Verlierers (200 = doppelt so viele)',
    category: CATEGORY,
    type: 'int',
    default: 200,
    min: 100,
    max: 1000,
    hint:
      'Nur wirksam, wenn „knapper Gefechtssieg“ unter 100 % steht. Beispiel 200: 4 gegen 2 lebende Beteiligte ist deutlich, 3 gegen 2 knapp. ' +
      'Gleichstand ist immer knapp; 1 gegen 0 ist immer deutlich.',
  }),
  /* Betreiber-Entscheidung 14.12.2026 („mitglieder nur gezählt … wenn sie … mit machen bei der schießerei“): Zeitfenster
     der Beteiligung, Standard 0 = einmal beteiligt bleibt beteiligt bis zum Ende des Szenarios. */
  involvedMinutes: defineSetting({
    key: 'szenario.capInvolvedMinutes',
    label: 'Cap-Wertung: Beteiligung verfällt, wenn der letzte Treffer länger als so viele Minuten vor dem Ende war (0 = nie)',
    category: CATEGORY,
    type: 'int',
    default: 0,
    min: 0,
    max: 60,
    hint:
      'Beteiligt = im Umkreis einen Spieler der Gegenseite getroffen oder von ihm getroffen worden. 0 (Standard): einmal beteiligt zählt bis zum Ende. ' +
      'Beispiel 3: wer in den letzten 3 Minuten vor dem Ende weder getroffen hat noch getroffen wurde, zählt nicht mehr.',
  }),
  showFractionName: defineSetting({
    key: 'szenario.capShowFractionName',
    label: 'Cap-Anzeige: Name der angreifenden Fraktion auch dem Staat zeigen',
    category: CATEGORY,
    type: 'bool',
    default: false,
    hint: 'Aus: Staat sieht „Angreifer“, die angreifende Fraktion sieht ihren Namen.',
  }),
};

const R = defineRights('Szenarien', {
  capInfo: { key: 'szenarien.capInfo', label: '/szenariocap – Bilanz und aktuelle Caps je Badfraktion ansehen', minRank: 3 },
  capReset: { key: 'szenarien.capReset', label: '/szenariocap reset – Bilanz einer Fraktion zurücksetzen (Ergebnisse bleiben gespeichert)', minRank: 8 },
});

export type CapWinner = 'state' | 'bad';
export type CapSide = 'state' | 'bad';
export interface CapSettings {
  dynamic: boolean;
  baseState: number;
  baseBad: number;
  history: number;
  step: number;
  maxBonus: number;
  /** SZCAP: knapper Gefechtssieg zählt so viel Prozent (Standard 100 = keine Gewichtung) */
  closeWinPercent?: number;
  /** SZCAP: deutlicher Sieg ab Lebende Sieger ≥ Lebende Verlierer · x % (Standard 200) */
  clearWinRatioPercent?: number;
}

/** Text der aktiven Gewichtung für /szenariocap (leer, wenn aus) */
export function weightText(s: CapSettings): string {
  const close = s.closeWinPercent ?? 100;
  return close >= 100 ? '' : `, knapper Gefechtssieg zählt ${close} % (deutlich ab ${s.clearWinRatioPercent ?? 200} %)`;
}
export interface Caps {
  stateMax: number;
  badMax: number;
  /** in der betrachteten Bilanz */
  badWins: number;
  stateWins: number;
  /** Badfrak-Siege − Staatssiege (mit Gewichtung ggf. gebrochen) */
  saldo: number;
}

/** SZCAP: Ausgang des Laufs (Tresor aufgebrochen / abgebrochen) */
export type CapOutcome = 'done' | 'abort';
/**
 * SZCAP: Wertungsgrund (szenario_result.reason)
 * fight = Gefecht, mehr Lebende; fight_tie = Gefecht, Gleichstand → Ausgang; no_fight / no_encounter = nicht gewertet;
 * old_rule = ohne Gefecht nach bisheriger Regel gewertet (capCountWithoutFight); no_state = bisherige Regel, Abbruch ohne Staat.
 */
export type CapReason = 'fight' | 'fight_tie' | 'no_fight' | 'no_encounter' | 'old_rule' | 'no_state';
/** Ein gewertetes Ergebnis der Bilanz (fight/Lebende für die optionale Gewichtung) */
export interface CapEntry {
  winner: CapWinner;
  fight: boolean;
  aliveState: number;
  aliveBad: number;
}

export function capSettings(): CapSettings {
  return {
    dynamic: CAP_SETTINGS.dynamic.get(),
    baseState: CAP_SETTINGS.baseState.get(),
    baseBad: CAP_SETTINGS.baseBad.get(),
    history: CAP_SETTINGS.history.get(),
    step: CAP_SETTINGS.step.get(),
    maxBonus: CAP_SETTINGS.maxBonus.get(),
    closeWinPercent: CAP_SETTINGS.closeWinPercent.get(),
    clearWinRatioPercent: CAP_SETTINGS.clearWinRatioPercent.get(),
  };
}

const toEntry = (e: CapWinner | CapEntry): CapEntry => (typeof e === 'string' ? { winner: e, fight: false, aliveState: 0, aliveBad: 0 } : e);

/** SZCAP: Gefechtssieg mit deutlichem Vorsprung (Lebende Sieger ≥ Verlierer · ratio %, mindestens einer mehr) */
export function isClearWin(e: CapEntry, ratioPercent = 200): boolean {
  if (!e.fight) return false;
  const win = e.winner === 'state' ? e.aliveState : e.aliveBad;
  const lose = e.winner === 'state' ? e.aliveBad : e.aliveState;
  return win > lose && win * 100 >= lose * ratioPercent;
}

/**
 * SZCAP: Gewicht eines Ergebnisses in Prozent. Nur Gefechtsergebnisse werden nach Deutlichkeit gewichtet (nur dort
 * sind die Lebenden bekannt); Ergebnisse ohne Gefecht (bisherige Regel, Altbestand vor V082) zählen voll.
 */
export function entryWeightPercent(e: CapEntry, s: CapSettings): number {
  if (!e.fight || isClearWin(e, s.clearWinRatioPercent ?? 200)) return 100;
  return Math.max(0, Math.min(100, Math.round(s.closeWinPercent ?? 100)));
}

/**
 * Reine Rechnung: history = gewertete Ergebnisse gegen diese Fraktion, neuestes zuerst. Mit Gewichtung zählt der Saldo
 * in Prozent; Zusatzplätze werden abgerundet (ein halber Sieg Überhang gibt noch keinen Platz).
 */
export function computeCaps(history: readonly (CapWinner | CapEntry)[], s: CapSettings): Caps {
  const recent = history.slice(0, Math.max(0, Math.floor(s.history))).map(toEntry);
  const badWins = recent.filter((e) => e.winner === 'bad').length;
  const stateWins = recent.length - badWins;
  // ganzzahlig in Prozent rechnen (keine Gleitkomma-Reste wie 0,3 + 0,3 + 0,3)
  const saldoPct = recent.reduce((sum, e) => sum + (e.winner === 'bad' ? 1 : -1) * entryWeightPercent(e, s), 0);
  const saldo = saldoPct / 100;
  const bonus = s.dynamic ? Math.min(Math.floor((Math.abs(saldoPct) * Math.max(0, s.step)) / 100), Math.max(0, s.maxBonus)) : 0;
  return {
    stateMax: s.baseState + (saldo > 0 ? bonus : 0),
    badMax: s.baseBad + (saldo < 0 ? bonus : 0),
    badWins,
    stateWins,
    saldo,
  };
}

/* ---------- Ergebnisse (szenario_result) ---------- */

/** fractionId → gewertete Ergebnisse (nicht ignoriert), neuestes zuerst, höchstens HISTORY_KEEP */
const results = new Map<number, CapEntry[]>();
/** SZCAP: so viele letzte Ergebnisse (auch nicht gewertete) zeigt /szenariocap */
export const RECENT_SHOWN = 5;
/** SZCAP: Zeile von szenario_result für /szenariocap */
export interface CapResultRow {
  szenarioId: number;
  fractionId: number;
  winner: CapWinner | null;
  reason: CapReason;
  outcome: CapOutcome;
  fight: boolean;
  stateMembersPeak: number;
  badMembersPeak: number;
  stateVehiclesPeak: number;
  badVehiclesPeak: number;
  aliveState: number;
  aliveBad: number;
  /** SZCAP 14.12.2026 (V083): Gefechtsbeteiligte je Seite (0 = vor V083 oder ohne Gefecht) */
  stateInvolved: number;
  badInvolved: number;
  at: Date;
}
/** neuestes zuerst, höchstens RECENT_SHOWN, ohne ignorierte */
const recent: CapResultRow[] = [];

export const capHistoryOf = (fractionId: number): readonly CapWinner[] => (results.get(fractionId) ?? []).map((e) => e.winner);
export const capEntriesOf = (fractionId: number): readonly CapEntry[] => results.get(fractionId) ?? [];
export const recentCapResults = (): readonly CapResultRow[] => recent;
export const capsForFraction = (fractionId: number, s: CapSettings = capSettings()): Caps => computeCaps(capEntriesOf(fractionId), s);

function remember(fractionId: number, entry: CapEntry, front: boolean): void {
  const list = results.get(fractionId) ?? [];
  if (front) list.unshift(entry);
  else list.push(entry);
  if (list.length > HISTORY_KEEP) list.length = HISTORY_KEEP;
  results.set(fractionId, list);
}
function rememberRecent(row: CapResultRow): void {
  recent.unshift(row);
  if (recent.length > RECENT_SHOWN) recent.length = RECENT_SHOWN;
}

const REASONS: readonly CapReason[] = ['fight', 'fight_tie', 'no_fight', 'no_encounter', 'old_rule', 'no_state'];
const n0 = (v: unknown): number => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : 0);
const winnerOf = (v: unknown): CapWinner | null => (v === 'state' || v === 'bad' ? v : null);

/** Serverstart: je Fraktion die letzten HISTORY_KEEP gewerteten, nicht ignorierten Ergebnisse; dazu die letzten Ergebnisse für /szenariocap */
export async function loadSzenarioResults(q: Queryable): Promise<void> {
  results.clear();
  recent.length = 0;
  try {
    // SZCAP: nicht gewertete Läufe (winner 'none') zählen nicht zur Bilanz und verdrängen keine gewerteten
    const rows = await q.query<{ fraction_id: number; winner: string; fight?: number; state_alive?: number; bad_alive?: number }>(
      'SELECT `fraction_id`, `winner`, `fight`, `state_alive`, `bad_alive` FROM (SELECT `fraction_id`, `winner`, `fight`, `state_alive`, `bad_alive`, `id`, ' +
        'ROW_NUMBER() OVER (PARTITION BY `fraction_id` ORDER BY `id` DESC) AS `rn` ' +
        "FROM `szenario_result` WHERE `ignored` = 0 AND `winner` IN ('state', 'bad')) AS `t` WHERE `rn` <= ? ORDER BY `fraction_id`, `id` DESC",
      [HISTORY_KEEP],
    );
    for (const r of rows) {
      const w = winnerOf(String(r.winner));
      if (w) remember(Number(r.fraction_id), { winner: w, fight: n0(r.fight) === 1, aliveState: n0(r.state_alive), aliveBad: n0(r.bad_alive) }, false);
    }
    log.info(`Szenario-Ergebnisse geladen (${rows.length} für ${results.size} Fraktionen)`);
  } catch (e) {
    // ohne Bilanz gelten die Grundwerte – Szenarien bleiben nutzbar
    log.error('Szenario-Ergebnisse laden fehlgeschlagen – Cap nutzt die Grundwerte', e);
    return;
  }
  try {
    const rows = await q.query(
      'SELECT `szenario_id`, `fraction_id`, `winner`, `reason`, `outcome`, `fight`, `state_members_peak`, `bad_members_peak`, `state_vehicles_peak`, ' +
        '`bad_vehicles_peak`, `state_alive`, `bad_alive`, `state_involved`, `bad_involved`, `created_at` FROM `szenario_result` WHERE `ignored` = 0 ORDER BY `id` DESC LIMIT ?',
      [RECENT_SHOWN],
    );
    for (const r of rows) {
      const w = winnerOf(r.winner);
      recent.push({
        szenarioId: n0(r.szenario_id),
        fractionId: n0(r.fraction_id),
        winner: w,
        // Altbestand vor V082 (reason NULL): bisherige Regel
        reason: REASONS.find((x) => x === r.reason) ?? 'old_rule',
        outcome: r.outcome === 'done' || ((r.outcome === null || r.outcome === undefined) && w === 'bad') ? 'done' : 'abort',
        fight: n0(r.fight) === 1,
        stateMembersPeak: n0(r.state_members_peak),
        badMembersPeak: n0(r.bad_members_peak),
        stateVehiclesPeak: n0(r.state_vehicles_peak),
        badVehiclesPeak: n0(r.bad_vehicles_peak),
        aliveState: n0(r.state_alive),
        aliveBad: n0(r.bad_alive),
        stateInvolved: n0(r.state_involved),
        badInvolved: n0(r.bad_involved),
        at: parseDbDate(r.created_at) ?? new Date(NaN),
      });
    }
  } catch (e) {
    log.error('Letzte Szenario-Ergebnisse für /szenariocap laden fehlgeschlagen', e);
  }
}

/** Laufender Cap-Zustand eines Szenarios (in Running gespeichert) */
export interface CapRun {
  stateMax: number;
  badMax: number;
  statePeak: number;
  badPeak: number;
  /** seit wann (ms) die Seite ununterbrochen über der Grenze liegt */
  overSince: Record<CapSide, number | null>;
  /** einmal je Lauf und Seite gemeldet */
  overReported: Record<CapSide, boolean>;
  /** Ergebnis bereits gespeichert */
  recorded: boolean;
  /** SZCAP: Spitzenwerte Mitglieder (Staat im Dienst / Starterfraktion) und Fraktionsfahrzeuge je Seite im Umkreis */
  stateMembersPeak: number;
  badMembersPeak: number;
  stateVehiclesPeak: number;
  badVehiclesPeak: number;
  /** SZCAP: beide Seiten waren gleichzeitig im Umkreis präsent */
  encounter: boolean;
  /** SZCAP: Waffentreffer zwischen den Seiten im Umkreis */
  fight: boolean;
  /**
   * SZCAP 14.12.2026: Gefechtsbeteiligte – characterId → Seite und Zeitpunkt (ms) des letzten Treffers (gesetzt oder
   * erhalten). Nur Beteiligte zählen für die Lebenden am Ende.
   */
  involved: Map<number, { side: CapSide; lastAt: number }>;
}

export function newCapRun(caps: Pick<Caps, 'stateMax' | 'badMax'>): CapRun {
  return {
    stateMax: caps.stateMax,
    badMax: caps.badMax,
    statePeak: 0,
    badPeak: 0,
    overSince: { state: null, bad: null },
    overReported: { state: false, bad: false },
    recorded: false,
    stateMembersPeak: 0,
    badMembersPeak: 0,
    stateVehiclesPeak: 0,
    badVehiclesPeak: 0,
    encounter: false,
    fight: false,
    involved: new Map(),
  };
}

/** SZCAP 14.12.2026: Spieler ist am Gefecht beteiligt (traf die Gegenseite oder wurde von ihr getroffen) */
export function markInvolved(cap: CapRun, characterId: number, side: CapSide, nowMs: number): void {
  const e = cap.involved.get(characterId);
  if (e && e.side === side) e.lastAt = nowMs;
  else cap.involved.set(characterId, { side, lastAt: nowMs });
}

/**
 * SZCAP 14.12.2026: zählt der Spieler zum Ende als Beteiligter dieser Seite? windowMs 0 = einmal beteiligt bis zum Ende,
 * sonst nur mit Treffer in den letzten windowMs. Seitenwechsel (z. B. Dienst beendet) = nicht mehr beteiligt.
 */
export function isInvolved(cap: CapRun, characterId: number, side: CapSide, nowMs: number, windowMs: number): boolean {
  const e = cap.involved.get(characterId);
  if (!e || e.side !== side) return false;
  return windowMs <= 0 || nowMs - e.lastAt <= windowMs;
}

/** SZCAP 14.12.2026: Zahl der Beteiligten je Seite (ohne Zeitfenster – alle, die im Lauf beteiligt waren) */
export function involvedCounts(cap: CapRun): { state: number; bad: number } {
  const n = { state: 0, bad: 0 };
  for (const e of cap.involved.values()) n[e.side]++;
  return n;
}

/** SZCAP: Zählung eines Takts je Seite im Umkreis */
export interface SideCounts {
  stateMembers: number;
  badMembers: number;
  stateVehicles: number;
  badVehicles: number;
}

/** SZCAP: Spitzenwerte übernehmen; true = Begegnung beginnt jetzt (erstmals beide Seiten gleichzeitig präsent) */
export function trackEncounter(cap: CapRun, n: SideCounts): boolean {
  cap.stateMembersPeak = Math.max(cap.stateMembersPeak, n.stateMembers);
  cap.badMembersPeak = Math.max(cap.badMembersPeak, n.badMembers);
  cap.stateVehiclesPeak = Math.max(cap.stateVehiclesPeak, n.stateVehicles);
  cap.badVehiclesPeak = Math.max(cap.badVehiclesPeak, n.badVehicles);
  const both = (n.stateMembers > 0 || n.stateVehicles > 0) && (n.badMembers > 0 || n.badVehicles > 0);
  if (!both || cap.encounter) return false;
  cap.encounter = true;
  return true;
}

/** SZCAP: Treffer zwischen den Seiten im Umkreis – zugleich Begegnung; true = erstes Gefecht dieses Laufs */
export function markFight(cap: CapRun): boolean {
  cap.encounter = true;
  if (cap.fight) return false;
  cap.fight = true;
  return true;
}

/** SZCAP: Ergebnis eines Laufs (szenario_result); winner null = nicht gewertet */
export interface CapResult {
  winner: CapWinner | null;
  reason: CapReason;
  outcome: CapOutcome;
  aliveState: number;
  aliveBad: number;
}

/**
 * SZCAP: Wertung beim Ende.
 * - Begegnung + Gefecht: mehr lebende Beteiligte im Umkreis gewinnt (alive = nur Gefechtsbeteiligte, 14.12.2026);
 *   Gleichstand → Ausgang (Tresor auf = Angreifer, sonst Staat).

 * - sonst nicht gewertet – außer szenario.capCountWithoutFight: bisherige Regel (Tresor auf = Angreifer, Abbruch nur
 *   mit Staat im Umkreis = Staat, Gesamtprüfung 13.12.2026).
 */
export function decideResult(cap: CapRun, outcome: CapOutcome, alive: { state: number; bad: number }, countWithoutFight: boolean): CapResult {
  const base = { outcome, aliveState: alive.state, aliveBad: alive.bad };
  const byOutcome: CapWinner = outcome === 'done' ? 'bad' : 'state';
  if (cap.encounter && cap.fight) {
    if (alive.state === alive.bad) return { ...base, winner: byOutcome, reason: 'fight_tie' };
    return { ...base, winner: alive.state > alive.bad ? 'state' : 'bad', reason: 'fight' };
  }
  if (!countWithoutFight) return { ...base, winner: null, reason: cap.encounter ? 'no_fight' : 'no_encounter' };
  if (outcome === 'abort' && cap.statePeak <= 0) return { ...base, winner: null, reason: 'no_state' };
  return { ...base, winner: byOutcome, reason: 'old_rule' };
}

/** Zählung übernehmen (Spitzenwert); true = jetzt einmalig die Überschreitung melden */
export function trackCount(cap: CapRun, side: CapSide, count: number, nowMs: number, graceMs: number): boolean {
  if (side === 'state') cap.statePeak = Math.max(cap.statePeak, count);
  else cap.badPeak = Math.max(cap.badPeak, count);
  const max = side === 'state' ? cap.stateMax : cap.badMax;
  if (count <= max) {
    cap.overSince[side] = null;
    return false;
  }
  const since = (cap.overSince[side] ??= nowMs);
  if (cap.overReported[side] || nowMs - since < graceMs) return false;
  cap.overReported[side] = true;
  return true;
}

/**
 * Ergebnis speichern (einmal je Lauf); gewertete sofort in die Bilanz übernehmen. SZCAP: auch nicht gewertete Läufe
 * werden mit winner 'none' und Wertungsgrund gespeichert (Nachvollziehbarkeit, /szenariocap). Ein bloßer Sieger
 * (CapWinner) gilt als bisherige Regel.
 */
export async function recordSzenarioResult(szenarioId: number, fractionId: number, result: CapWinner | CapResult, cap: CapRun): Promise<void> {
  if (cap.recorded) return;
  cap.recorded = true;
  const r: CapResult =
    typeof result === 'string' ? { winner: result, reason: 'old_rule', outcome: result === 'bad' ? 'done' : 'abort', aliveState: 0, aliveBad: 0 } : result;
  const inv = involvedCounts(cap);
  if (r.winner) remember(fractionId, { winner: r.winner, fight: cap.fight, aliveState: r.aliveState, aliveBad: r.aliveBad }, true);
  rememberRecent({
    szenarioId,
    fractionId,
    winner: r.winner,
    reason: r.reason,
    outcome: r.outcome,
    fight: cap.fight,
    stateMembersPeak: cap.stateMembersPeak,
    badMembersPeak: cap.badMembersPeak,
    stateVehiclesPeak: cap.stateVehiclesPeak,
    badVehiclesPeak: cap.badVehiclesPeak,
    aliveState: r.aliveState,
    aliveBad: r.aliveBad,
    stateInvolved: inv.state,
    badInvolved: inv.bad,
    at: new Date(),
  });
  try {
    await db().execute(
      'INSERT INTO `szenario_result` (`szenario_id`, `fraction_id`, `winner`, `state_peak`, `bad_peak`, `state_max`, `bad_max`, `over_state`, `over_bad`, ' +
        '`state_members_peak`, `bad_members_peak`, `state_vehicles_peak`, `bad_vehicles_peak`, `fight`, `state_alive`, `bad_alive`, `outcome`, `reason`, ' +
        '`state_involved`, `bad_involved`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        szenarioId,
        fractionId,
        r.winner ?? 'none',
        cap.statePeak,
        cap.badPeak,
        cap.stateMax,
        cap.badMax,
        cap.overReported.state ? 1 : 0,
        cap.overReported.bad ? 1 : 0,
        cap.stateMembersPeak,
        cap.badMembersPeak,
        cap.stateVehiclesPeak,
        cap.badVehiclesPeak,
        cap.fight ? 1 : 0,
        r.aliveState,
        r.aliveBad,
        r.outcome,
        r.reason,
        inv.state,
        inv.bad,
      ],
    );
  } catch (e) {
    log.error(`Szenario ${szenarioId}: Ergebnis (${r.winner ?? 'none'}/${r.reason}, Fraktion ${fractionId}) speichern fehlgeschlagen`, e);
  }
}

const REASON_TEXT: Record<CapReason, string> = {
  fight: 'Gefecht – mehr lebende Beteiligte',
  fight_tie: 'Gefecht – Gleichstand, Ausgang entscheidet',
  no_fight: 'Begegnung ohne Gefecht – nicht gewertet',
  no_encounter: 'keine Begegnung – nicht gewertet',
  old_rule: 'ohne Gefecht nach bisheriger Regel',
  no_state: 'Abbruch ohne Staat – nicht gewertet',
};
const pad2 = (n: number) => String(n).padStart(2, '0');

/** SZCAP: eine Zeile je Ergebnis für /szenariocap (Zahlen jeweils Staat/Angreifer) */
export function resultLine(r: CapResultRow): string {
  const when = Number.isNaN(r.at.getTime()) ? '?' : `${pad2(r.at.getDate())}.${pad2(r.at.getMonth() + 1)}. ${pad2(r.at.getHours())}:${pad2(r.at.getMinutes())}`;
  const who = r.winner === 'state' ? 'Sieg Staat' : r.winner === 'bad' ? `Sieg ${fractionLabel(r.fractionId)}` : 'ohne Wertung';
  return (
    `${when} Szenario ${r.szenarioId} gegen ${fractionLabel(r.fractionId)}: ${who} (${REASON_TEXT[r.reason]}; ${r.outcome === 'done' ? 'Tresor auf' : 'abgebrochen'}) – ` +
    `Beteiligte ${r.stateInvolved}/${r.badInvolved}, lebende Beteiligte am Ende ${r.aliveState}/${r.aliveBad}, Gefecht ${r.fight ? 'ja' : 'nein'}, ` +
    `anwesend max. ${r.stateMembersPeak}/${r.badMembersPeak}, Fahrzeuge ${r.stateVehiclesPeak}/${r.badVehiclesPeak}`
  );
}

export const fractionLabel = (fractionId: number): string => fractionById(fractionId)?.name || `Fraktion ${fractionId}`;
const winsText = (caps: Caps): string => `${caps.badWins} Siege Angreifer / ${caps.stateWins} Siege Staat`;

/** Zeilen für /szenariocap (je Badfraktion mit Ergebnissen) */
export function capInfoLines(s: CapSettings = capSettings()): string[] {
  const ids = [...results.keys()].filter((id) => (results.get(id)?.length ?? 0) > 0).sort((a, b) => a - b);
  const head = `Grundwert Staat ${s.baseState} / Angreifer ${s.baseBad}, Bilanz der letzten ${s.history}, ${s.step} Platz je Sieg Überhang, max. +${s.maxBonus}${weightText(s)}${s.dynamic ? '' : ' (dynamisch AUS)'}`;
  // SZCAP: letzte Läufe mit Zahlen (auch nicht gewertete)
  const last = recent.length ? [`Letzte ${recent.length} Szenarien (Zahlen Staat/Angreifer):`, ...recent.map(resultLine)] : [];
  if (ids.length === 0) return [head, 'Noch keine Szenario-Ergebnisse gespeichert.', ...last];
  return [
    head,
    ...ids.map((id) => {
      const caps = computeCaps(results.get(id)!, s);
      return `${fractionLabel(id)} (${id}): ${winsText(caps)} → Cap Staat ${caps.stateMax} / ${fractionLabel(id)} ${caps.badMax}`;
    }),
    ...last,
  ];
}

/** /szenariocap reset: Ergebnisse der Fraktion als ignoriert markieren (nicht löschen) */
export async function resetCapBalance(q: Queryable, fractionId: number): Promise<number> {
  const res = await q.execute('UPDATE `szenario_result` SET `ignored` = 1 WHERE `fraction_id` = ? AND `ignored` = 0', [fractionId]);
  results.delete(fractionId);
  for (let i = recent.length - 1; i >= 0; i--) if (recent[i]!.fractionId === fractionId) recent.splice(i, 1);
  return res.affectedRows;
}

export function registerSzenarioCapCommand(): void {
  // /szenariocap | /szenariocap reset <Fraktions-ID>
  command('/szenariocap', async ({ p, c, check }) => {
    if (!can(p, R.capInfo)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check[1] === 'reset') {
      if (!can(p, R.capReset)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
      const fid = tryInt(check[2]);
      if (fid === null || fid <= 0) return notify(p, 'red', 'Syntax', 'Benutzung: /szenariocap reset [Fraktions-ID]');
      const before = computeCaps(capHistoryOf(fid), capSettings());
      try {
        const n = await resetCapBalance(db(), fid);
        logAdmin(p, 'Szenario-Cap', `${rpLabel(c)} hat die Szenario-Bilanz von ${fractionLabel(fid)} (${fid}) zurückgesetzt (${n} Ergebnisse ignoriert)`, false, {
          before: winsText(before),
          after: '0 Siege Angreifer / 0 Siege Staat',
        });
        return notify(p, 'green', 'Szenario-Cap', `Bilanz von ${fractionLabel(fid)} zurückgesetzt (${n} Ergebnisse werden ignoriert).`, 15);
      } catch (e) {
        log.error(`Szenario-Bilanz ${fid} zurücksetzen fehlgeschlagen`, e);
        return notify(p, 'red', 'Szenario-Cap', 'Zurücksetzen fehlgeschlagen.');
      }
    }
    if (check[1] !== undefined && check[1] !== '') return notify(p, 'red', 'Syntax', 'Benutzung: /szenariocap ODER /szenariocap reset [Fraktions-ID]');
    for (const line of capInfoLines()) notify(p, 'white', 'Szenario-Cap', line, 30);
  });
}

/** Für Tests */
export function resetSzenarioCapState(): void {
  results.clear();
  recent.length = 0;
}
