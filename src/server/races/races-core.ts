import { cleanText } from '../../shared/validation';
import { spawnType } from '../vehicles/model-type';

/**
 * RACE – reine Logik der Rennstrecken (13.12.2026, Betreiberwunsch; Spezifikation docs/specs/RACE-rennstrecken.md).
 * Ohne FiveM-Natives und ohne Datenbank, damit Durchfahrt, Mindestzeiten, Klassen und Zeiten vollständig testbar sind.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export type TrackKind = 'sprint' | 'circuit';
export const VEHICLE_CLASSES = {
  any: 'alle Fahrzeuge',
  car: 'Auto',
  bike: 'Motorrad/Fahrrad',
  truck: 'LKW',
  boat: 'Boot',
  air: 'Luftfahrzeug',
} as const;
export type VehicleClass = keyof typeof VEHICLE_CLASSES;
export const isVehicleClass = (v: string): v is VehicleClass => Object.prototype.hasOwnProperty.call(VEHICLE_CLASSES, v);
/** Eingabe im Befehl (deutsch) → Klasse */
export const CLASS_INPUT: Readonly<Record<string, VehicleClass>> = {
  alle: 'any',
  any: 'any',
  auto: 'car',
  car: 'car',
  motorrad: 'bike',
  fahrrad: 'bike',
  bike: 'bike',
  lkw: 'truck',
  truck: 'truck',
  boot: 'boat',
  boat: 'boat',
  luft: 'air',
  flug: 'air',
  air: 'air',
};

export interface Checkpoint extends Vec3 {
  radius: number;
}
export interface Track {
  id: number;
  name: string;
  start: Vec3;
  heading: number;
  kind: TrackKind;
  laps: number;
  vehicleClass: VehicleClass;
  lengthM: number;
  enabled: boolean;
  checkpoints: Checkpoint[];
}
/** Ein zu durchfahrendes Tor der Fahrt (Checkpoint oder bei Rundkursen die Start-/Ziellinie) */
export interface Gate extends Checkpoint {
  /** Runde (1-basiert) */
  lap: number;
  /** true = Ziel */
  finish: boolean;
}

export const LIMITS = { nameMin: 3, nameMax: 48, lapsMax: 20 } as const;

/* ---------- Geometrie ---------- */
export const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const lerp = (a: Vec3, b: Vec3, u: number): Vec3 => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });

/**
 * Erster Punkt des Segments a→b innerhalb der Kugel (c, r): Parameter u ∈ [0, 1] oder null.
 * Liegt a schon in der Kugel, ist u = 0. So zählt die Durchfahrt auch, wenn beide Proben außerhalb liegen.
 */
export function sphereEntry(a: Vec3, b: Vec3, c: Vec3, r: number): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const fx = a.x - c.x;
  const fy = a.y - c.y;
  const fz = a.z - c.z;
  const cc = fx * fx + fy * fy + fz * fz - r * r;
  if (cc <= 0) return 0;
  const aa = dx * dx + dy * dy + dz * dz;
  if (aa === 0) return null;
  const bb = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = bb * bb - 4 * aa * cc;
  if (disc < 0) return null;
  const u = (-bb - Math.sqrt(disc)) / (2 * aa);
  return u >= 0 && u <= 1 ? u : null;
}

/* ---------- Strecke ---------- */

/** Reihenfolge der Tore: Sprint = Checkpoints (letzter = Ziel); Rundkurs = je Runde alle Checkpoints + Startlinie */
export function buildRoute(t: Pick<Track, 'kind' | 'laps' | 'checkpoints' | 'start'>, startRadius: number): Gate[] {
  if (t.kind === 'sprint') return t.checkpoints.map((c, i) => ({ ...c, lap: 1, finish: i === t.checkpoints.length - 1 }));
  const out: Gate[] = [];
  const laps = Math.max(1, t.laps);
  for (let lap = 1; lap <= laps; lap++) {
    for (const c of t.checkpoints) out.push({ ...c, lap, finish: false });
    out.push({ x: t.start.x, y: t.start.y, z: t.start.z, radius: startRadius, lap, finish: lap === laps });
  }
  return out;
}

/** Länge einer Runde (Sprint: Start → … → Ziel; Rundkurs: Start → … → Start) in Metern */
export function lapLength(t: Pick<Track, 'kind' | 'checkpoints' | 'start'>): number {
  let len = 0;
  let prev: Vec3 = t.start;
  for (const c of t.checkpoints) {
    len += dist(prev, c);
    prev = c;
  }
  if (t.kind === 'circuit') len += dist(prev, t.start);
  return Math.round(len);
}

export interface DraftRules {
  maxCheckpoints: number;
  minGap: number;
  radiusMin: number;
  radiusMax: number;
  tolerance: number;
}
export interface Draft {
  name: string;
  start: Vec3;
  heading: number;
  laps: number;
  vehicleClass: VehicleClass;
  checkpoints: Checkpoint[];
}

/**
 * Entwurf prüfen. Benachbarte Punkte (inkl. Start, beim Rundkurs auch letzter → Start) brauchen Abstand
 * ≥ max(minGap, rA + rB + 2 × Toleranz) – sonst lägen zwei Tore ineinander und die Durchfahrt wäre nicht eindeutig.
 */
export function validateDraft(d: Draft, rules: DraftRules, startRadius: number): { ok: { name: string; kind: TrackKind; lengthM: number } } | { error: string } {
  const name = cleanText(d.name, LIMITS.nameMax);
  if (name.length < LIMITS.nameMin) return { error: `Der Name braucht ${LIMITS.nameMin}–${LIMITS.nameMax} Zeichen.` };
  if (d.checkpoints.length < 2) return { error: 'Eine Strecke braucht mindestens 2 Checkpoints.' };
  if (d.checkpoints.length > rules.maxCheckpoints) return { error: `Höchstens ${rules.maxCheckpoints} Checkpoints.` };
  if (!Number.isInteger(d.laps) || d.laps < 1 || d.laps > LIMITS.lapsMax) return { error: `Runden: 1–${LIMITS.lapsMax}.` };
  for (const c of d.checkpoints) if (!(c.radius >= rules.radiusMin && c.radius <= rules.radiusMax)) return { error: `Radius je Checkpoint ${rules.radiusMin}–${rules.radiusMax} m.` };
  const kind: TrackKind = d.laps > 1 ? 'circuit' : 'sprint';
  const pts: Checkpoint[] = [{ ...d.start, radius: kind === 'circuit' ? startRadius : 0 }, ...d.checkpoints];
  if (kind === 'circuit') pts.push(pts[0]!);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const need = Math.max(rules.minGap, a.radius + b.radius + 2 * rules.tolerance);
    if (dist(a, b) < need) {
      const what = i === 1 ? 'Start und Checkpoint 1' : i === pts.length - 1 && kind === 'circuit' ? `Checkpoint ${i - 1} und Start/Ziel` : `Checkpoint ${i - 1} und ${i}`;
      return { error: `${what} liegen zu dicht beieinander (${Math.round(dist(a, b))} m, nötig ${Math.ceil(need)} m).` };
    }
  }
  return { ok: { name, kind, lengthM: lapLength({ kind, checkpoints: d.checkpoints, start: d.start }) } };
}

/* ---------- Fahrt: Durchfahrt und Plausibilität ---------- */
export interface Sample {
  pos: Vec3;
  /** Serverzeit in ms */
  t: number;
}
export interface Progress {
  /** Index des nächsten Tors */
  next: number;
  /** Zeitpunkt der letzten Durchfahrt (anfangs Startsignal) */
  lastT: number;
  /** Ort und Radius des letzten Tors (anfangs Start, Radius 0) */
  lastGate: Checkpoint;
}
export interface StepRules {
  /** m/s */
  maxSpeed: number;
  /** zusätzlicher Radius in m (Probenabstand, Latenz) */
  tolerance: number;
  /** absolute Mindestzeit je Abschnitt in ms */
  minSectionMs: number;
}
export type StepResult =
  | { kind: 'ok'; crossed: { gate: number; t: number }[] }
  | { kind: 'teleport'; meters: number; allowed: number }
  | { kind: 'tooFast'; gate: number; ms: number; minMs: number };

/** Erlaubter Weg zwischen zwei Proben (m) */
export const allowedTravel = (dtMs: number, maxSpeed: number) => (maxSpeed * Math.max(0, dtMs)) / 1000 * 1.25 + 15;

/** Mindestzeit eines Abschnitts: Luftlinie zwischen den Toren abzüglich beider Radien bei Höchstgeschwindigkeit */
export function minSectionMs(from: Checkpoint, to: Checkpoint, rules: StepRules): number {
  const straight = Math.max(0, dist(from, to) - from.radius - to.radius - 2 * rules.tolerance);
  return Math.max(rules.minSectionMs, (straight / rules.maxSpeed) * 1000);
}

/**
 * Eine Positionsprobe auswerten (verändert `prog`). Teleport = mehr Weg als bei Höchstgeschwindigkeit möglich.
 * Durchfahrt = Segment prev→cur berührt das nächste Tor (Radius + Toleranz); die Zeit wird auf dem Segment
 * interpoliert. Mehrere Tore in einer Probe werden nacheinander erkannt.
 */
export function step(route: readonly Gate[], prog: Progress, prev: Sample, cur: Sample, rules: StepRules): StepResult {
  const moved = dist(prev.pos, cur.pos);
  const allowed = allowedTravel(cur.t - prev.t, rules.maxSpeed);
  if (moved > allowed) return { kind: 'teleport', meters: Math.round(moved), allowed: Math.round(allowed) };
  const crossed: { gate: number; t: number }[] = [];
  let from = prev.pos;
  let tFrom = prev.t;
  while (prog.next < route.length) {
    const gate = route[prog.next]!;
    const u = sphereEntry(from, cur.pos, gate, gate.radius + rules.tolerance);
    if (u === null) break;
    const t = Math.round(tFrom + u * (cur.t - tFrom));
    const ms = t - prog.lastT;
    const minMs = minSectionMs(prog.lastGate, gate, rules);
    if (ms < minMs) return { kind: 'tooFast', gate: prog.next, ms, minMs: Math.round(minMs) };
    crossed.push({ gate: prog.next, t });
    prog.next++;
    prog.lastT = t;
    prog.lastGate = gate;
    from = lerp(from, cur.pos, u);
    tFrom = t;
  }
  return { kind: 'ok', crossed };
}

/* ---------- Fahrzeugklasse ---------- */
/** Klasse eines Fahrzeugs aus Modellname und `vehicles.vehicleType` (0 Auto, 1 LKW, 2 Boot, 3 Heli, 4 Flugzeug) */
export function vehicleClassOf(modelName: string, vehicleType: number): VehicleClass | null {
  const t = spawnType(modelName, vehicleType);
  if (t === 'bike') return 'bike';
  if (t === 'boat' || t === 'submarine') return 'boat';
  if (t === 'heli' || t === 'plane') return 'air';
  if (t === 'trailer' || t === 'train') return null;
  return vehicleType === 1 ? 'truck' : 'car';
}
export const classAllowed = (track: VehicleClass, vehicle: VehicleClass | null) => vehicle !== null && (track === 'any' || track === vehicle);

/* ---------- Anzeige ---------- */
/** 83456 → „1:23.456“ */
export function formatTime(ms: number): string {
  const v = Math.max(0, Math.round(ms));
  const m = Math.floor(v / 60_000);
  const s = Math.floor((v % 60_000) / 1000);
  const r = v % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
}
export const lengthText = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`);
export function trackSummary(t: Track): string {
  const kind = t.kind === 'circuit' ? `Rundkurs, ${t.laps} Runden` : 'Sprint';
  return `${kind} · ${t.checkpoints.length} Checkpoints · ${lengthText(t.lengthM)}${t.kind === 'circuit' ? ' je Runde' : ''} · ${VEHICLE_CLASSES[t.vehicleClass]}`;
}

/* ---------- Woche ---------- */
/** ISO-Woche in Serverzeit: „2026-W50“ (Montag beginnt die Woche) */
export function weekKey(d: Date): string {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (day.getDay() + 6) % 7; // Mo = 0
  day.setDate(day.getDate() - dow + 3); // Donnerstag derselben Woche bestimmt das Jahr
  const year = day.getFullYear();
  const jan4 = new Date(year, 0, 4);
  const jan4dow = (jan4.getDay() + 6) % 7;
  const week1Thu = new Date(year, 0, 4 - jan4dow + 3);
  const week = 1 + Math.round((day.getTime() - week1Thu.getTime()) / (7 * 86_400_000));
  return `${year}-W${String(week).padStart(2, '0')}`;
}
/** Woche davor (über die Kalenderwoche, unabhängig von der Zeitumstellung) */
export function previousWeekKey(d: Date): string {
  return weekKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7, 12));
}
