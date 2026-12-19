/**
 * Rückmeldung beim Auf-/Abschließen von Fahrzeugen (Betreiberwunsch 13.12.2026; im RageMP-Bestand gab es nichts
 * Vergleichbares – PressLEvent/MenuVehicleEvent schalteten nur das Schloss und schickten eine Benachrichtigung).
 *
 * LOCKSIG 19.12.2026 (Betreiber: „beim aufschließen 2x schnell hupen und lichter an und beim abschließen 1x“):
 * Aufschließen: Hupe zweimal kurz, alle Leuchten (Scheinwerfer, Rück-/Bremsleuchten, beide Blinker) leuchten dazu.
 * Abschließen: Hupe einmal kurz, die Leuchten blitzen kurz auf. (Bis dahin war es umgekehrt.)
 * Sitzt der Schließende selbst im Fahrzeug, bleibt die Hupe aus (nur Lichter).
 *
 * Gemeinsame Werte für Server (Reichweite, Abkühlung) und Client (Ablauf), damit beide Seiten und die Tests dieselbe
 * Quelle nutzen.
 */

/*
 * Client-Event 'veh_lockFeedback' (netId: number, locked: boolean, horn: boolean) – als Literal an Sender und
 * Empfänger, damit die Abdeckungsprüfung Server → Client (tests/client/server-client-events.test.ts) es auflöst.
 */
/**
 * Mindestabstand zweier Rückmeldungen je Fahrzeug (Schutz vor Hupen-Spam durch schnelles L-Drücken). LOCKSIG: Fällt
 * eine Schlossänderung in die Sperrzeit, wird sie nicht verworfen, sondern am Ende der Sperrzeit mit dem dann
 * aktuellen Zustand nachgeholt – schnelles Auf- und gleich wieder Zuschließen zeigt also immer das Zuschließen.
 */
export const LOCK_FEEDBACK_COOLDOWN_MS = 300;
/** Spieler in diesem Umkreis (gleicher Routing-Bucket) bekommen die Rückmeldung; weiter entfernt ist sie kaum wahrnehmbar */
export const LOCK_FEEDBACK_RANGE_M = 60;

/** Zeitfenster in ms relativ zum Start: [Beginn, Ende) */
export type TimeWindow = readonly [start: number, end: number];

export interface LockFeedbackPattern {
  /** Zeitfenster, in denen alle Leuchten an sind */
  lights: readonly TimeWindow[];
  /** Hupstöße: [Beginn, Dauer] in ms */
  horns: readonly (readonly [at: number, durationMs: number])[];
  /** Gesamtdauer – danach ist der Ursprungszustand wiederhergestellt */
  durationMs: number;
}

const UNLOCK: LockFeedbackPattern = {
  lights: [[0, 700]],
  horns: [
    [0, 120],
    [250, 120],
  ],
  durationMs: 700,
};
const LOCK: LockFeedbackPattern = {
  lights: [[0, 350]],
  horns: [[0, 150]],
  durationMs: 350,
};

/** Ablauf für Auf- (locked = false) bzw. Abschließen (locked = true); ohne Hupe, wenn horn = false */
export function lockFeedbackPattern(locked: boolean, horn: boolean): LockFeedbackPattern {
  const p = locked ? LOCK : UNLOCK;
  return horn ? p : { ...p, horns: [] };
}

/**
 * GetVehicleIndicatorLights liefert eine Bitmaske (1 = links, 2 = rechts); SetVehicleIndicatorLights zählt
 * Index 0 = rechts, 1 = links. Liefert [rechts an, links an] für die Wiederherstellung.
 */
export function indicatorStates(mask: number): [right: boolean, left: boolean] {
  const m = Number.isFinite(mask) ? Math.trunc(mask) : 0;
  return [(m & 2) !== 0, (m & 1) !== 0];
}
