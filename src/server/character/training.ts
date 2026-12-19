import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { SECONDS_MS, scaledSetting } from '../core/tuning';
import { isConnected, type Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { playAnimation, stopAnimation } from './animation';
import type { Character } from './character';

/**
 * EVT-02 Fitness/Training (Load/LoadTraining.cs, PressEEvent:414-455 und :108-136). Der stündliche Abbau läuft in
 * character/states.ts. `training_positions` ist im Bestand leer (OPEN-E8) – das System ist vollständig, wirkt aber erst
 * mit Daten.
 *
 * Abweichungen (BUG-129): nur ein Trainingspunkt pro E (T-03), Abbruch bei Tod/Fesseln/Verbindungsende räumt den
 * Trainingszustand auf (T-05), Speichern WHERE id statt account_id (T-04), Volltrainiert-Prüfung mit >= (T-08).
 *
 * TRAIN2 (Betreiber 19.12.2026), alle Werte über /settings:
 * - Stand 90–125 in 5er-Schritten; 100 = GTA-Standard-Sprint, darüber schneller, darunter langsamer (Client player-state).
 * - Je 3 erfolgreiche Übungen +5, höchstens 3 Erhöhungen je Tag; danach läuft die Übung weiter, bringt aber nichts.
 * - Übungsbeginn kostet 1 % Essen und 1 % Trinken.
 * - −5 je Kalendertag, an dem man online ist (Serverzeitzone; Offline-Tage zählen nicht – Betreiber 19.12.2026), nie unter 90.
 * - Fallen Essen oder Trinken unter 10 %: −10 (je Bedürfnis und Unterschreitung einmal).
 */
const log = createLogger('training');
export const TRAINING_MS = 180_000;
export const TRAINING_MAX = 125;
const RANGE = 1.5;
/** 13.12.2026: Trainingsdauer, Zuwachs und Höchststand live über /settings (Standard = Bestand) */
const trainingMs = scaledSetting('training.duration', 'Training: Dauer je Übung', 'Charakter', SECONDS_MS, TRAINING_MS, { min: 10, max: 1800 });
const S_GAIN = defineSetting({ key: 'training.gainPerSession', label: 'Training: Zuwachs je Übung (Punkte)', category: 'Charakter', type: 'int', default: 5, min: 1, max: 50 });
const S_MAX = defineSetting({ key: 'training.maxLevel', label: 'Training: Höchststand (%)', category: 'Charakter', type: 'int', default: TRAINING_MAX, min: 100, max: 149, hint: '100 = GTA-Standard-Sprint, 149 = technische Obergrenze' });
export const TRAINING_MIN = 90;
const S_MIN = defineSetting({ key: 'training.minLevel', label: 'Training: Tiefststand (%)', category: 'Charakter', type: 'int', default: TRAINING_MIN, min: 50, max: 100, hint: 'unter 100 % sprintet man langsamer' });
const S_SESSIONS = defineSetting({ key: 'training.sessionsPerGain', label: 'Training: erfolgreiche Übungen je Erhöhung', category: 'Charakter', type: 'int', default: 3, min: 1, max: 20 });
const S_DAILY_GAINS = defineSetting({ key: 'training.maxGainsPerDay', label: 'Training: Erhöhungen höchstens je Tag', category: 'Charakter', type: 'int', default: 3, min: 0, max: 20, hint: 'danach bringt Training am selben Tag nichts mehr' });
const S_NEED_COST = defineSetting({ key: 'training.needCost', label: 'Training: Essen/Trinken-Verbrauch je Übungsbeginn (%)', category: 'Charakter', type: 'int', default: 1, min: 0, max: 20 });
const S_DECAY_DAY = defineSetting({ key: 'training.decayPerDay', label: 'Training: Abbau je Tag (Punkte)', category: 'Charakter', type: 'int', default: 5, min: 0, max: 50, hint: '0 = kein Abbau; nur Tage, an denen man online ist' });
const S_HUNGER_PENALTY = defineSetting({ key: 'training.hungerPenalty', label: 'Training: Abzug bei Essen/Trinken unter Schwelle (Punkte)', category: 'Charakter', type: 'int', default: 10, min: 0, max: 50, hint: '0 = aus' });
const S_HUNGER_THRESHOLD = defineSetting({ key: 'training.hungerThreshold', label: 'Training: Schwelle Essen/Trinken (%)', category: 'Charakter', type: 'int', default: 10, min: 1, max: 50 });

const pad = (n: number) => String(n).padStart(2, '0');
/** Kalendertag „JJJJ-MM-TT“ in der Serverzeitzone (core/timezone.ts setzt TZ) */
export const dayKey = (d: Date = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function daysBetween(from: string, to: string): number {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(from);
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(to);
  if (!a || !b) return 0;
  const ms = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((ms(b) - ms(a)) / 86_400_000);
}
const clampLevel = (v: number) => Math.max(S_MIN.get(), Math.min(S_MAX.get(), v));

/** Speichert Stand und Zähler (eine Abfrage) */
export function saveTraining(c: Character): Promise<void> {
  return db()
    .execute(
      'UPDATE `characters` SET `trainingLevel` = ?, `training_progress` = ?, `training_gains` = ?, `training_day` = ?, `training_decay_day` = ? WHERE `id` = ?',
      [c.trainingLevel, c.trainingProgress, c.trainingGains, c.trainingDay || null, c.trainingDecayDay || null, c.characterId],
    )
    .then(() => undefined)
    .catch((e) => log.error('Trainingsstand speichern', e));
}

function sendTraining(c: Character): void {
  if (!isConnected(c.player)) return;
  c.player.triggerEvent('updatePlayerTraining', c.trainingLevel);
  c.player.triggerEvent('stats_setTrainingLevel', c.trainingLevel);
}

/**
 * Tagesabbau: −5 einmal je Kalendertag, an dem man online ist (Login oder stündliche Prüfung); offline verbrachte Tage
 * zählen nicht, egal wie lange die Pause war. Nie unter den Tiefststand. Beim ersten
 * Aufruf wird nur der Tag gemerkt. Altbestände außerhalb 90–125 werden in den Bereich gesetzt. Liefert true bei Änderung.
 */
export function applyDailyDecay(c: Character, today: string = dayKey()): boolean {
  const before = c.trainingLevel;
  const beforeDay = c.trainingDecayDay;
  if (!c.trainingDecayDay) c.trainingDecayDay = today;
  const days = daysBetween(c.trainingDecayDay, today);
  if (days > 0) {
    c.trainingLevel -= S_DECAY_DAY.get();
    c.trainingDecayDay = today;
  }
  c.trainingLevel = clampLevel(c.trainingLevel);
  if (c.trainingLevel === before && c.trainingDecayDay === beforeDay) return false;
  void saveTraining(c);
  if (c.trainingLevel !== before) sendTraining(c);
  return true;
}

/**
 * Abzug, wenn Essen oder Trinken durch diesen Schritt unter die Schwelle fallen (je Bedürfnis einmal je Unterschreitung).
 * Aufruf nach dem Senken mit den Werten davor. Liefert die abgezogenen Punkte.
 */
export function applyNeedPenalty(c: Character, foodBefore: number, thirstBefore: number): number {
  const penalty = S_HUNGER_PENALTY.get();
  if (penalty <= 0) return 0;
  const t = S_HUNGER_THRESHOLD.get();
  const crossed = (before: number, after: number) => before >= t && after < t;
  const hits = (crossed(foodBefore, c.foodLevel) ? 1 : 0) + (crossed(thirstBefore, c.thirstLevel) ? 1 : 0);
  if (hits === 0) return 0;
  const before = c.trainingLevel;
  c.trainingLevel = Math.max(S_MIN.get(), c.trainingLevel - penalty * hits);
  const lost = before - c.trainingLevel;
  if (lost <= 0) return 0;
  void saveTraining(c);
  sendTraining(c);
  if (isConnected(c.player)) notify(c.player, 'red', 'Training', `Du bist unterversorgt – dein Trainings Level sinkt auf ${c.trainingLevel}%`);
  return lost;
}

interface TrainingPoint { id: number; pos: Vec3; r: number; anim: string; dict: string }
const points = new Map<number, TrainingPoint>();
const training = new Map<number, { task: number; watch: ReturnType<typeof setInterval>; timer: ReturnType<typeof setTimeout> }>();

export async function loadTraining(q: Queryable = db()): Promise<number> {
  points.clear();
  for (const r of await q.query('SELECT `id`, `x`, `y`, `z`, `r`, `animation`, `animation_dict` FROM `training_positions`')) {
    points.set(Number(r.id), {
      id: Number(r.id),
      pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) },
      r: Number(r.r ?? 0),
      anim: String(r.animation ?? ''),
      dict: String(r.animation_dict ?? ''),
    });
  }
  log.info(`${points.size} Trainingspunkte geladen`);
  return points.size;
}

export const isTraining = (c: Character) => training.has(c.characterId);

function clear(c: Character): void {
  const t = training.get(c.characterId);
  if (!t) return;
  clearInterval(t.watch);
  clearTimeout(t.timer);
  training.delete(c.characterId);
  if (isConnected(c.player)) c.player.triggerEvent('player_training', false);
}

function finish(c: Character): void {
  clear(c);
  const p = c.player;
  stopAnimation(c);
  p.triggerEvent('player_freeze', false);
  p.setShared('player_freeze', false);
  p.triggerEvent('player_itemUse', false);
  p.triggerEvent('progress_visible', false);
  const today = dayKey();
  if (c.trainingDay !== today) {
    c.trainingDay = today;
    c.trainingGains = 0;
  }
  const maxGains = S_DAILY_GAINS.get();
  if (c.trainingGains >= maxGains) {
    void saveTraining(c);
    notify(p, 'orange', 'Training', 'Training abgeschlossen – heute bringt dir weiteres Training keine Punkte mehr.');
    return;
  }
  const need = S_SESSIONS.get();
  c.trainingProgress += 1;
  if (c.trainingProgress < need) {
    void saveTraining(c);
    notify(p, 'green', 'Training', `Training abgeschlossen (${c.trainingProgress}/${need}) – Trainings Level: ${c.trainingLevel}%`);
    return;
  }
  c.trainingProgress = 0;
  c.trainingGains += 1;
  c.trainingLevel = Math.min(S_MAX.get(), c.trainingLevel + S_GAIN.get());
  sendTraining(c);
  void saveTraining(c);
  notify(p, 'green', 'Training', `Dein neues Trainings Level: ${c.trainingLevel}%`);
}

export function pressETraining(c: Character): boolean {
  const p = c.player;
  const pt = [...points.values()].find((x) => p.distanceTo(x.pos) <= RANGE);
  if (!pt) return false;
  if (c.dead || c.animation || c.cuffed) return true;
  if (c.trainingLevel >= S_MAX.get()) {
    notify(p, 'red', 'Training', 'Du bist bereits voll Trainiert!');
    return true;
  }
  c.task += 1;
  const task = c.task;
  // TRAIN2: Übungsbeginn kostet Essen und Trinken
  const cost = S_NEED_COST.get();
  if (cost > 0) {
    const food = c.foodLevel;
    const thirst = c.thirstLevel;
    c.foodLevel = Math.max(0, c.foodLevel - cost);
    c.thirstLevel = Math.max(0, c.thirstLevel - cost);
    p.triggerEvent('stats_setHealthLevel', c.foodLevel, c.thirstLevel);
    applyNeedPenalty(c, food, thirst);
  }
  p.position = pt.pos;
  SetEntityHeading(p.ped, pt.r);
  const duration = trainingMs();
  playAnimation(c, pt.dict, pt.anim, { flag: 1, duration, freeze: true });
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', duration / 1000);
  p.triggerEvent('player_training', true);
  const broken = () => !isConnected(p) || c.dead || c.cuffed || c.task !== task;
  const watch = setInterval(() => {
    if (broken()) clear(c);
  }, 1000);
  const timer = setTimeout(() => {
    if (broken()) return clear(c);
    finish(c);
  }, duration);
  training.set(c.characterId, { task, watch, timer });
  return true;
}

/** E während des Trainings (PressEEvent:108-136): abbrechen */
export function cancelTrainingByKey(c: Character): boolean {
  if (!isTraining(c)) return false;
  c.task += 1;
  ClearPedTasks(c.player.ped);
  clear(c);
  c.itemUse = false;
  stopAnimation(c);
  c.player.triggerEvent('progress_visible', false);
  notify(c.player, 'red', 'Training', 'Du hast das Training abgebrochen!');
  return true;
}

export function registerTraining(): void {
  onPressE('trainingStop', (_p, c) => cancelTrainingByKey(c), true);
  onPressE('training', (_p, c) => pressETraining(c));
}

/** Für Tests */
export function setTrainingPoints(list: TrainingPoint[]): void {
  points.clear();
  for (const x of list) points.set(x.id, x);
}
export function cancelTraining(c: Character): void {
  clear(c);
}
