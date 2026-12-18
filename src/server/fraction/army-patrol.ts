import { characters, type Character } from '../character/character';
import { db, type Database, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { world } from '../core/world';
import { rankName } from '../interaction/documents';
import { Fraction } from '../../shared/fractions';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { isSuspended } from '../../shared/suspension';
import { logService } from './service-log';
import { defineFractionRight, effectiveMinRank, memberRight } from './member-rights';

/**
 * ARMYPAT (Betreiberauftrag 14.12.2026, docs/specs/ARMYPAT-streifenfreigabe.md) – Streifendienst-Freigabe der Army.
 *
 * Betreiberwunsch: Die Army sieht in ihrer App, ob Streifendienst freigegeben ist und von wem. DEFCON 1–3 erteilen die
 * Freigabe automatisch, DEFCON 4 und 5 entziehen sie. SAPD und FIB ab Rang 8 können sie im Laptop manuell erteilen.
 * Mit Freigabe erhält die Army im Dienst die Notrufe und Meldungen des PD (fraction/state-alerts.ts).
 *
 * Regeln (Festlegungen, in der Spec begründet):
 * - Jede DEFCON-Ausrufung (/defcon und die Uhrzeit-Automatik world/clock.ts) läuft über setDefconLevel:
 *   1–3 → Freigabe aktiv mit Quelle „DEFCON N“ (eine bestehende manuelle Freigabe wird zur DEFCON-Freigabe, „seit“ bleibt);
 *   4–5 → Freigabe entzogen – auch eine manuelle (so wörtlich vom Betreiber). Ist sie schon entzogen, ändert sich nichts.
 * - Manuell: nur SAPD/FIB ab Rang `armyPatrol.manualMinRank` (Standard 8), im Dienst und nicht suspendiert
 *   (amtliche Entscheidung wie die Fraktionsverwaltung, staff.ts manageBlockError). Erteilen und Entziehen.
 * - Bei DEFCON 1–3 kann nicht manuell entzogen werden: die DEFCON-Stufe hat Vorrang, sonst widerspräche die Anzeige
 *   „DEFCON 2“ einer entzogenen Freigabe. Entzug dann nur über DEFCON 4/5.
 * - Jede Änderung: Meldung an die Army im Dienst und den Handelnden, Verlauf in army_patrol_clearance_log (V093),
 *   Serverprotokoll. Zustand und zuletzt ausgerufene DEFCON-Stufe überstehen einen Neustart (army_patrol_clearance).
 */
const log = createLogger('army-patrol');

const S_MIN_RANK = defineSetting({
  key: 'armyPatrol.manualMinRank',
  label: 'Army-Streifendienst: Mindestrang SAPD/FIB für manuelle Freigabe',
  category: 'Fraktionen',
  type: 'int',
  default: 8,
  min: 1,
  max: 12,
  hint: 'Ab diesem Rang können SAPD und FIB (im Dienst) die Freigabe im Laptop erteilen/entziehen. Betreiberwunsch: 8',
});
export const manualMinRank = (): number => S_MIN_RANK.get();

/** Fraktionen, die manuell erteilen/entziehen dürfen */
export const MANUAL_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB];
const ACRONYM: Readonly<Record<number, string>> = { [Fraction.SAPD]: 'SAPD', [Fraction.FIB]: 'FIB' };
/** FRAKRECHTE 16.12.2026: manuelle Freigabe als delegierbares Recht von SAPD/FIB (Vorgabe armyPatrol.manualMinRank) */
export const ARMY_PATROL_RIGHT = defineFractionRight({
  key: 'armyPatrolClear',
  label: 'Army-Streifendienst freigeben/entziehen',
  group: 'Einsatz & Leitstelle',
  fractions: MANUAL_FRACTIONS,
  minRankSetting: S_MIN_RANK,
});

export type ClearanceSource = 'defcon' | 'manual';
export interface ClearanceActor {
  characterId: number;
  name: string;
  fractionId: number;
  rank: number;
}
export interface PatrolClearance {
  active: boolean;
  /** Quelle der letzten Änderung */
  source: ClearanceSource;
  /** DEFCON-Stufe bei source = defcon */
  sourceDefcon: number | null;
  /** Handelnder bei source = manual */
  actor: ClearanceActor | null;
  /** seit wann der Zustand gilt */
  since: Date;
}

/** DEFCON-Stufen, die den Streifendienst automatisch freigeben */
export const defconGrants = (level: number): boolean => level >= 1 && level <= 3;

const initial = (): PatrolClearance => ({ active: defconGrants(world.defconLevel), source: 'defcon', sourceDefcon: world.defconLevel, actor: null, since: new Date() });
let state: PatrolClearance = initial();

export const patrolClearance = (): Readonly<PatrolClearance> => state;
export const isArmyPatrolActive = (): boolean => state.active;

/**
 * Gemeinsame Streifenansicht SAPD ↔ Army (ARMYPAT-Ergänzung 15.12.2026; seit ARMYPAT-Karte 18.12.2026 hier, damit
 * Laptop-Streifenliste und Leitstellen-Fahrzeugmarker dieselbe Zuordnung nutzen). FIB ist bewusst nicht Partner.
 */
export const PATROL_PARTNER: Readonly<Record<number, number>> = { [Fraction.SAPD]: Fraction.ARMY, [Fraction.ARMY]: Fraction.SAPD };
/** Kurzname der Partnerfraktion für Kartenmarker */
export const PATROL_PARTNER_LABEL: Readonly<Record<number, string>> = { [Fraction.SAPD]: 'SAPD', [Fraction.ARMY]: 'Army' };

/** Partnerfraktion, deren Streifen fraction mit sehen darf – null ohne Freigabe/Partner */
export function patrolPartnerFor(fraction: number): number | null {
  if (!state.active || !Object.hasOwn(PATROL_PARTNER, fraction)) return null;
  return PATROL_PARTNER[fraction]!;
}
/** Army im Dienst mit aktiver Freigabe – erhält PD-Meldungen und Leitstellen-Notrufe (state-alerts.ts) */
export const isArmyPatrolResponder = (c: Pick<Character, 'fractionId' | 'duty'>): boolean => state.active && c.fractionId === Fraction.ARMY && c.duty;

/** „DEFCON 2“ bzw. „Max Muster (SAPD, Rang 9 Captain)“ */
export function sourceLabel(s: Readonly<PatrolClearance> = state): string {
  if (s.source === 'defcon' || !s.actor) return `DEFCON ${s.sourceDefcon ?? world.defconLevel}`;
  const rn = rankName(s.actor.fractionId, s.actor.rank);
  return `${s.actor.name} (${ACRONYM[s.actor.fractionId] ?? 'Fraktion ' + s.actor.fractionId}, Rang ${s.actor.rank}${rn ? ' ' + rn : ''})`;
}

/** Anzeige für die Laptops (Army: nur Zustand; SAPD/FIB: zusätzlich, ob der Betrachter erteilen/entziehen darf) */
export interface PatrolClearanceView {
  active: boolean;
  by: string;
  since: string;
  source: ClearanceSource;
  defconLevel: number;
  /** Betrachter darf grundsätzlich erteilen/entziehen (Fraktion + Rang) */
  canManage: boolean;
  /** Entzug gesperrt, weil DEFCON 1–3 gilt */
  locked: boolean;
  minRank: number;
}
export function clearanceView(c?: Pick<Character, 'characterId' | 'fractionId' | 'fracRank'>): PatrolClearanceView {
  return {
    active: state.active,
    by: sourceLabel(),
    since: formatGermanDateTime(state.since).slice(0, 16),
    source: state.source,
    defconLevel: world.defconLevel,
    canManage: !!c && MANUAL_FRACTIONS.includes(c.fractionId) && memberRight(c, ARMY_PATROL_RIGHT), // FRAKRECHTE 16.12.2026
    locked: defconGrants(world.defconLevel),
    minRank: c && MANUAL_FRACTIONS.includes(c.fractionId) ? effectiveMinRank(c.fractionId, ARMY_PATROL_RIGHT) : manualMinRank(), // FRAKRECHTE 16.12.2026: Schwelle der eigenen Fraktion
  };
}

/* ---------- Beobachter (Laptop-Pushes) ---------- */
type Listener = (s: Readonly<PatrolClearance>) => void;
const listeners: Listener[] = [];
export function onPatrolClearanceChanged(fn: Listener): void {
  listeners.push(fn);
}

/* ---------- Speichern (Reihenfolge über eine Kette, Transaktion je Änderung) ---------- */
let writes: Promise<void> = Promise.resolve();
function queueWrite(fn: (d: Database) => Promise<void>, what: string): void {
  let database: Database;
  try {
    database = db();
  } catch {
    return; // ohne Datenbank (Tests ohne DB) nur im Speicher
  }
  writes = writes.then(() => fn(database)).catch((e) => log.error(`${what} nicht gespeichert`, e));
}

const STATE_SQL =
  'INSERT INTO `army_patrol_clearance` (`id`, `active`, `source`, `source_defcon`, `actor_char_id`, `actor_name`, `actor_fraction`, `actor_rank`, `changed_at`, `current_defcon`) ' +
  'VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `active` = VALUES(`active`), `source` = VALUES(`source`), `source_defcon` = VALUES(`source_defcon`), ' +
  '`actor_char_id` = VALUES(`actor_char_id`), `actor_name` = VALUES(`actor_name`), `actor_fraction` = VALUES(`actor_fraction`), `actor_rank` = VALUES(`actor_rank`), ' +
  '`changed_at` = VALUES(`changed_at`), `current_defcon` = VALUES(`current_defcon`)';
const LOG_SQL =
  'INSERT INTO `army_patrol_clearance_log` (`active`, `source`, `source_defcon`, `actor_char_id`, `actor_name`, `actor_fraction`, `actor_rank`) VALUES (?, ?, ?, ?, ?, ?, ?)';

function stateParams(s: PatrolClearance, defcon: number) {
  return [s.active ? 1 : 0, s.source, s.sourceDefcon, s.actor?.characterId ?? null, s.actor?.name ?? null, s.actor?.fractionId ?? null, s.actor?.rank ?? null, toDbDateTime(s.since), defcon];
}

function persist(s: PatrolClearance, withLog: boolean): void {
  const defcon = world.defconLevel;
  const params = stateParams(s, defcon);
  const logParams = [s.active ? 1 : 0, s.source, s.sourceDefcon, s.actor?.characterId ?? null, s.actor?.name ?? null, s.actor?.fractionId ?? null, s.actor?.rank ?? null];
  queueWrite(async (d) => {
    await d.transaction(async (tx) => {
      await tx.execute(STATE_SQL, params);
      if (withLog) await tx.execute(LOG_SQL, logParams);
    });
  }, 'Streifendienst-Freigabe');
}

/** Nur die DEFCON-Stufe speichern (Freigabe unverändert) */
function persistDefcon(): void {
  const params = stateParams(state, world.defconLevel);
  queueWrite(async (d) => {
    await d.execute(STATE_SQL, params);
  }, 'DEFCON-Stufe');
}

/* ---------- Änderung anwenden ---------- */
const armyOnDuty = (): Character[] => [...characters.values()].filter((o) => o.loaded && o.fractionId === Fraction.ARMY && o.duty && isConnected(o.player));

function announce(next: PatrolClearance, kind: 'granted' | 'revoked' | 'source'): void {
  const by = sourceLabel(next);
  const text =
    kind === 'granted'
      ? `Der Streifendienst wurde freigegeben – durch ${by}. Ihr erhaltet jetzt die Notrufe und Meldungen des PD.`
      : kind === 'revoked'
        ? `Die Streifendienst-Freigabe wurde entzogen – durch ${by}. Keine PD-Notrufe und -Meldungen mehr.`
        : `Die Streifendienst-Freigabe bleibt bestehen – jetzt durch ${by}.`;
  for (const o of armyOnDuty()) notify(o.player, kind === 'revoked' ? 'red' : 'green', 'Streifendienst', text, 20);
}

function commit(next: PatrolClearance, kind: 'granted' | 'revoked' | 'source'): void {
  state = next;
  persist(next, true);
  log.info(`Streifendienst-Freigabe ${next.active ? 'aktiv' : 'entzogen'} durch ${sourceLabel(next)} (DEFCON ${world.defconLevel})`);
  announce(next, kind);
  for (const fn of listeners) {
    try {
      fn(next);
    } catch (e) {
      log.error('Listener Streifendienst-Freigabe fehlgeschlagen', e);
    }
  }
}

/* ---------- Beobachter DEFCON-Stufe (DEFCON per Laptop 14.12.2026: offene Laptop-Kacheln aktualisieren) ---------- */
type DefconListener = (level: number, previous: number) => void;
const defconListeners: DefconListener[] = [];
/** Wird nach jeder tatsächlichen Änderung von world.defconLevel über setDefconLevel aufgerufen (Laptop, /defcon, Uhrzeit) */
export function onDefconChanged(fn: DefconListener): void {
  defconListeners.push(fn);
}

/**
 * Neue DEFCON-Stufe ausrufen (einziger Schreibweg für world.defconLevel: /defcon, Laptop und Uhrzeit-Automatik).
 * Die Durchsage bleibt beim Aufrufer (unverändert wie im Bestand). Liefert, was mit der Freigabe passiert ist.
 * DEFCON per Laptop 14.12.2026: danach werden die DEFCON-Beobachter benachrichtigt, wenn sich die Stufe geändert hat.
 */
export function setDefconLevel(level: number, now = new Date()): 'granted' | 'revoked' | 'source' | 'unchanged' {
  const previous = world.defconLevel;
  const result = applyDefconLevel(level, now);
  if (previous !== level) {
    for (const fn of defconListeners) {
      try {
        fn(level, previous);
      } catch (e) {
        log.error('Listener DEFCON-Stufe fehlgeschlagen', e);
      }
    }
  }
  return result;
}

function applyDefconLevel(level: number, now: Date): 'granted' | 'revoked' | 'source' | 'unchanged' {
  world.defconLevel = level;
  if (defconGrants(level)) {
    if (state.active && state.source === 'defcon' && state.sourceDefcon === level) {
      persistDefcon();
      return 'unchanged';
    }
    const kind = state.active ? 'source' : 'granted';
    commit({ active: true, source: 'defcon', sourceDefcon: level, actor: null, since: state.active ? state.since : now }, kind);
    return kind;
  }
  if (!state.active) {
    persistDefcon();
    return 'unchanged';
  }
  commit({ active: false, source: 'defcon', sourceDefcon: level, actor: null, since: now }, 'revoked');
  return 'revoked';
}

/** Prüfung der manuellen Freigabe; null = erlaubt, sonst Meldung für den Spieler */
export function manualClearanceError(c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'duty' | 'suspend'>, on: boolean): string | null {
  if (!MANUAL_FRACTIONS.includes(c.fractionId)) return 'Nur SAPD und FIB können den Streifendienst der Army freigeben.';
  // FRAKRECHTE 16.12.2026: Einzelrecht oder Rangschwelle der Fraktion
  if (!memberRight(c, ARMY_PATROL_RIGHT))
    return `Du brauchst mindestens Rang ${effectiveMinRank(c.fractionId, ARMY_PATROL_RIGHT)}, um den Streifendienst der Army freizugeben oder zu entziehen.`;
  if (!c.duty) return 'Du musst im Dienst sein!';
  if (isSuspended(c)) return 'Du bist suspendiert und kannst den Streifendienst nicht freigeben oder entziehen.';
  if (on && state.active) return `Der Streifendienst der Army ist bereits freigegeben (durch ${sourceLabel()}).`;
  if (!on && defconGrants(world.defconLevel))
    return `Bei DEFCON ${world.defconLevel} ist der Streifendienst automatisch freigegeben – entziehen geht erst mit DEFCON 4 oder 5.`;
  if (!on && !state.active) return 'Der Streifendienst der Army ist nicht freigegeben.';
  return null;
}

/** Manuell erteilen (on) oder entziehen; liefert die Fehlermeldung oder null bei Erfolg (Meldungen gehen selbst raus) */
export function setManualClearance(c: Character, on: boolean, now = new Date()): string | null {
  const err = manualClearanceError(c, on);
  if (err) {
    notify(c.player, 'red', 'Streifendienst', err);
    return err;
  }
  const actor: ClearanceActor = { characterId: c.characterId, name: `${c.firstname} ${c.lastname}`, fractionId: c.fractionId, rank: c.fracRank };
  commit({ active: on, source: 'manual', sourceDefcon: null, actor, since: now }, on ? 'granted' : 'revoked');
  logService(c, on ? 'army_patrol_grant' : 'army_patrol_revoke', `DEFCON ${world.defconLevel}`); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(c.player, 'green', 'Streifendienst', on ? 'Du hast den Streifendienst der Army freigegeben.' : 'Du hast die Streifendienst-Freigabe der Army entzogen.');
  return null;
}

/* ---------- Laden ---------- */
const validDefcon = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5;

/**
 * Zustand und zuletzt ausgerufene DEFCON-Stufe laden (Ladephase, vor den Verbindungen). Passt die geladene Freigabe nicht
 * zur DEFCON-Regel (z. B. Zeile per Hand geändert), wird sie nach der Regel korrigiert und protokolliert.
 */
export async function loadArmyPatrol(q: Queryable = db()): Promise<string> {
  const [r] = await q.query<Record<string, unknown>>('SELECT * FROM `army_patrol_clearance` WHERE `id` = 1 LIMIT 1');
  if (!r) {
    state = initial();
    persist(state, true);
    return `keine gespeicherte Freigabe – DEFCON ${world.defconLevel}, Freigabe ${state.active ? 'aktiv' : 'entzogen'}`;
  }
  const defcon = Number(r.current_defcon);
  if (validDefcon(defcon)) world.defconLevel = defcon;
  const source: ClearanceSource = r.source === 'manual' ? 'manual' : 'defcon';
  const actorId = r.actor_char_id === null || r.actor_char_id === undefined ? null : Number(r.actor_char_id);
  state = {
    active: Number(r.active) === 1,
    source,
    sourceDefcon: r.source_defcon === null || r.source_defcon === undefined ? null : Number(r.source_defcon),
    actor:
      source === 'manual' && actorId !== null
        ? { characterId: actorId, name: String(r.actor_name ?? ''), fractionId: Number(r.actor_fraction ?? 0), rank: Number(r.actor_rank ?? 0) }
        : null,
    since: parseDbDate(r.changed_at) ?? new Date(),
  };
  // Regel durchsetzen: DEFCON 1–3 → aktiv; DEFCON 4/5 und Quelle DEFCON → nicht aktiv
  if (defconGrants(world.defconLevel) && !state.active) {
    state = { active: true, source: 'defcon', sourceDefcon: world.defconLevel, actor: null, since: new Date() };
    persist(state, true);
  } else if (!defconGrants(world.defconLevel) && state.active && state.source === 'defcon') {
    state = { active: false, source: 'defcon', sourceDefcon: world.defconLevel, actor: null, since: new Date() };
    persist(state, true);
  }
  return `DEFCON ${world.defconLevel}, Freigabe ${state.active ? 'aktiv' : 'entzogen'} durch ${sourceLabel()}`;
}

/** Nur für Tests: Speicherzustand zurücksetzen und auf ausstehende Schreibvorgänge warten */
export async function resetArmyPatrolForTests(s?: Partial<PatrolClearance>): Promise<void> {
  await writes;
  state = { ...initial(), ...s };
}
export const flushArmyPatrolWrites = (): Promise<void> => writes;
