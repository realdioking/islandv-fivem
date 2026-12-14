import { rpLabel } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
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
}
export interface Caps {
  stateMax: number;
  badMax: number;
  /** in der betrachteten Bilanz */
  badWins: number;
  stateWins: number;
  /** Badfrak-Siege − Staatssiege */
  saldo: number;
}

export function capSettings(): CapSettings {
  return {
    dynamic: CAP_SETTINGS.dynamic.get(),
    baseState: CAP_SETTINGS.baseState.get(),
    baseBad: CAP_SETTINGS.baseBad.get(),
    history: CAP_SETTINGS.history.get(),
    step: CAP_SETTINGS.step.get(),
    maxBonus: CAP_SETTINGS.maxBonus.get(),
  };
}

/** Reine Rechnung: history = Ergebnisse gegen diese Fraktion, neuestes zuerst */
export function computeCaps(history: readonly CapWinner[], s: CapSettings): Caps {
  const recent = history.slice(0, Math.max(0, Math.floor(s.history)));
  const badWins = recent.filter((w) => w === 'bad').length;
  const stateWins = recent.length - badWins;
  const saldo = badWins - stateWins;
  const bonus = s.dynamic ? Math.min(Math.abs(saldo) * Math.max(0, s.step), Math.max(0, s.maxBonus)) : 0;
  return {
    stateMax: s.baseState + (saldo > 0 ? bonus : 0),
    badMax: s.baseBad + (saldo < 0 ? bonus : 0),
    badWins,
    stateWins,
    saldo,
  };
}

/* ---------- Ergebnisse (szenario_result) ---------- */

/** fractionId → Ergebnisse (nicht ignoriert), neuestes zuerst, höchstens HISTORY_KEEP */
const results = new Map<number, CapWinner[]>();

export const capHistoryOf = (fractionId: number): readonly CapWinner[] => results.get(fractionId) ?? [];
export const capsForFraction = (fractionId: number, s: CapSettings = capSettings()): Caps => computeCaps(capHistoryOf(fractionId), s);

function remember(fractionId: number, winner: CapWinner, front: boolean): void {
  const list = results.get(fractionId) ?? [];
  if (front) list.unshift(winner);
  else list.push(winner);
  if (list.length > HISTORY_KEEP) list.length = HISTORY_KEEP;
  results.set(fractionId, list);
}

/** Serverstart: je Fraktion die letzten HISTORY_KEEP nicht ignorierten Ergebnisse */
export async function loadSzenarioResults(q: Queryable): Promise<void> {
  results.clear();
  try {
    const rows = await q.query<{ fraction_id: number; winner: string }>(
      'SELECT `fraction_id`, `winner` FROM (SELECT `fraction_id`, `winner`, `id`, ROW_NUMBER() OVER (PARTITION BY `fraction_id` ORDER BY `id` DESC) AS `rn` ' +
        'FROM `szenario_result` WHERE `ignored` = 0) AS `t` WHERE `rn` <= ? ORDER BY `fraction_id`, `id` DESC',
      [HISTORY_KEEP],
    );
    for (const r of rows) {
      const w = String(r.winner);
      if (w === 'state' || w === 'bad') remember(Number(r.fraction_id), w, false);
    }
    log.info(`Szenario-Ergebnisse geladen (${rows.length} für ${results.size} Fraktionen)`);
  } catch (e) {
    // ohne Bilanz gelten die Grundwerte – Szenarien bleiben nutzbar
    log.error('Szenario-Ergebnisse laden fehlgeschlagen – Cap nutzt die Grundwerte', e);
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
  };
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

/** Ergebnis speichern (einmal je Lauf) und sofort in die Bilanz übernehmen */
export async function recordSzenarioResult(szenarioId: number, fractionId: number, winner: CapWinner, cap: CapRun): Promise<void> {
  if (cap.recorded) return;
  cap.recorded = true;
  remember(fractionId, winner, true);
  try {
    await db().execute(
      'INSERT INTO `szenario_result` (`szenario_id`, `fraction_id`, `winner`, `state_peak`, `bad_peak`, `state_max`, `bad_max`, `over_state`, `over_bad`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [szenarioId, fractionId, winner, cap.statePeak, cap.badPeak, cap.stateMax, cap.badMax, cap.overReported.state ? 1 : 0, cap.overReported.bad ? 1 : 0],
    );
  } catch (e) {
    log.error(`Szenario ${szenarioId}: Ergebnis (${winner}, Fraktion ${fractionId}) speichern fehlgeschlagen`, e);
  }
}

export const fractionLabel = (fractionId: number): string => fractionById(fractionId)?.name || `Fraktion ${fractionId}`;
const winsText = (caps: Caps): string => `${caps.badWins} Siege Angreifer / ${caps.stateWins} Siege Staat`;

/** Zeilen für /szenariocap (je Badfraktion mit Ergebnissen) */
export function capInfoLines(s: CapSettings = capSettings()): string[] {
  const ids = [...results.keys()].filter((id) => (results.get(id)?.length ?? 0) > 0).sort((a, b) => a - b);
  const head = `Grundwert Staat ${s.baseState} / Angreifer ${s.baseBad}, Bilanz der letzten ${s.history}, ${s.step} Platz je Sieg Überhang, max. +${s.maxBonus}${s.dynamic ? '' : ' (dynamisch AUS)'}`;
  if (ids.length === 0) return [head, 'Noch keine Szenario-Ergebnisse gespeichert.'];
  return [
    head,
    ...ids.map((id) => {
      const caps = computeCaps(results.get(id)!, s);
      return `${fractionLabel(id)} (${id}): ${winsText(caps)} → Cap Staat ${caps.stateMax} / ${fractionLabel(id)} ${caps.badMax}`;
    }),
  ];
}

/** /szenariocap reset: Ergebnisse der Fraktion als ignoriert markieren (nicht löschen) */
export async function resetCapBalance(q: Queryable, fractionId: number): Promise<number> {
  const res = await q.execute('UPDATE `szenario_result` SET `ignored` = 1 WHERE `fraction_id` = ? AND `ignored` = 0', [fractionId]);
  results.delete(fractionId);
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
}
