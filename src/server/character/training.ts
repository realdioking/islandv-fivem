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
 */
const log = createLogger('training');
export const TRAINING_MS = 180_000;
export const TRAINING_MAX = 125;
const RANGE = 1.5;
/** 13.12.2026: Trainingsdauer, Zuwachs und Höchststand live über /settings (Standard = Bestand) */
const trainingMs = scaledSetting('training.duration', 'Training: Dauer je Übung', 'Charakter', SECONDS_MS, TRAINING_MS, { min: 10, max: 1800 });
const S_GAIN = defineSetting({ key: 'training.gainPerSession', label: 'Training: Zuwachs je Übung (Punkte)', category: 'Charakter', type: 'int', default: 5, min: 1, max: 50 });
const S_MAX = defineSetting({ key: 'training.maxLevel', label: 'Training: Höchststand (%)', category: 'Charakter', type: 'int', default: TRAINING_MAX, min: 100, max: 200, hint: 'über 100 % sinkt der Stand stündlich' });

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
  c.trainingLevel = Math.min(S_MAX.get(), c.trainingLevel + S_GAIN.get());
  p.triggerEvent('updatePlayerTraining', c.trainingLevel);
  p.triggerEvent('stats_setTrainingLevel', c.trainingLevel);
  void db()
    .execute('UPDATE `characters` SET `trainingLevel` = ? WHERE `id` = ?', [c.trainingLevel, c.characterId])
    .catch((e) => log.error('Trainingslevel speichern', e));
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
