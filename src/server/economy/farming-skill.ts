import { characterOf, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { itemDef } from '../inventory/catalog';
import { defineSetting } from '../core/server-settings';

/**
 * Phase 3 – Farming-Skill (Betreiberwunsch 12.12.2026).
 * - Gezählt wird jede Ernte (ein Ernte-Durchlauf am Feld = 1). Stufe 1 ab 0, Stufe 2 ab 2.000 (+10 % Ertrag),
 *   Stufe 3 ab 6.000 (+20 % Ertrag). Der Bonus gilt nur auf dem Feld des eigenen Skills.
 * - Nur ein Farm-Skill. Wer woanders farmt:
 *   1. Der alte Skill fällt auf den Anfang seiner Stufe zurück (Stufe 2 mit 4.000 → 2.000), bleibt aber erhalten.
 *   2. Der Fortschritt der neuen Farm wird getrennt gezählt. Erst wenn sie Stufe 2 erreicht, ersetzt sie den alten
 *      Skill. Ist der alte Skill nur Stufe 1, ersetzt die neue Farm ihn sofort (es gibt nichts zu verlieren).
 * - Dreck (Item 104) zählt nicht: kein Fortschritt, kein Bonus, verändert keinen bestehenden Skill
 *   (Betreiberwunsch 12.12.2026: „für Dreck farmen soll das Skill-System nicht gelten“).
 * - Gespeichert in `character_farming_skill` (V021), gesammelt alle 30 s und beim Verlassen.
 */
const log = createLogger('farming-skill');

/** Ab so vielen Ernten gilt Stufe 1, 2, 3 (Betreiberwunsch 12.12.2026: Stufe 2 nach 1.000, Stufe 3 nach weiteren 1.000) */
export const SKILL_THRESHOLDS = [0, 1000, 2000] as const;
/** Ertragsbonus je Stufe */
export const SKILL_BONUS = [0, 0.1, 0.2] as const;
const SAVE_MS = 30_000;
/* 13.12.2026 Einstellungen (/settings, Kategorie „Farming“) – Standard = SKILL_THRESHOLDS / SKILL_BONUS */
const S_LEVEL2 = defineSetting({ key: 'farming.skillLevel2Harvests', label: 'Farming-Skill: Stufe 2 ab Ernten', category: 'Farming', type: 'int', default: SKILL_THRESHOLDS[1], min: 1, max: 1_000_000 });
const S_LEVEL3 = defineSetting({ key: 'farming.skillLevel3Harvests', label: 'Farming-Skill: Stufe 3 ab Ernten', category: 'Farming', type: 'int', default: SKILL_THRESHOLDS[2], min: 1, max: 1_000_000, hint: 'kleiner als Stufe 2 → wie Stufe 2' });
const S_BONUS2 = defineSetting({ key: 'farming.skillLevel2BonusPercent', label: 'Farming-Skill: Ertragsbonus Stufe 2 (%)', category: 'Farming', type: 'int', default: Math.round(SKILL_BONUS[1] * 100), min: 0, max: 500 });
const S_BONUS3 = defineSetting({ key: 'farming.skillLevel3BonusPercent', label: 'Farming-Skill: Ertragsbonus Stufe 3 (%)', category: 'Farming', type: 'int', default: Math.round(SKILL_BONUS[2] * 100), min: 0, max: 500 });
/** aktuelle Stufengrenzen (live) */
const thresholds = (): readonly number[] => {
  const l2 = S_LEVEL2.get();
  return [0, l2, Math.max(l2, S_LEVEL3.get())];
};
/** aktueller Ertragsbonus je Stufe (live) */
const bonus = (): readonly number[] => [0, S_BONUS2.get() / 100, S_BONUS3.get() / 100];
/** Farmen ohne Skill-System (Dreck) */
export const SKILL_EXCLUDED_ITEMS: ReadonlySet<number> = new Set([104]);
export const skillApplies = (job: number): boolean => !SKILL_EXCLUDED_ITEMS.has(job);

export interface FarmSkill {
  /** Item-ID des Feldes (0 = noch keiner) */
  job: number;
  count: number;
  /** Fortschritt auf einer anderen Farm, der den Skill noch nicht ersetzt hat */
  pendingJob: number;
  pendingCount: number;
}
export const emptySkill = (): FarmSkill => ({ job: 0, count: 0, pendingJob: 0, pendingCount: 0 });

export function skillLevel(count: number): number {
  let level = 1;
  const t = thresholds();
  for (let i = 0; i < t.length; i++) if (count >= t[i]!) level = i + 1;
  return level;
}
const levelBase = (level: number) => thresholds()[level - 1]!;

/** Eine Ernte auf Feld `job` verbuchen (reine Regel, verändert `s`) */
export function recordHarvest(s: FarmSkill, job: number): void {
  if (!skillApplies(job)) return;
  // Altbestand: ein vor der Ausnahme gesammelter Dreck-Skill gilt als „kein Skill“
  if (s.job !== 0 && !skillApplies(s.job)) Object.assign(s, emptySkill());
  if (s.job === job || s.job === 0) {
    s.job = job;
    s.count++;
    return;
  }
  // Woanders farmen: alter Skill nur bis zum Anfang seiner Stufe zurück
  s.count = levelBase(skillLevel(s.count));
  if (skillLevel(s.count) === 1) {
    Object.assign(s, { job, count: 1, pendingJob: 0, pendingCount: 0 });
    return;
  }
  if (s.pendingJob !== job) {
    s.pendingJob = job;
    s.pendingCount = 0;
  }
  s.pendingCount++;
  if (s.pendingCount >= thresholds()[1]!) Object.assign(s, { job, count: s.pendingCount, pendingJob: 0, pendingCount: 0 });
}

/** Ertrag mit Skill-Bonus (nur auf der eigenen Farm); Bruchteile per Zufall, damit der Bonus im Mittel genau stimmt */
export function withSkillBonus(s: FarmSkill, job: number, amount: number, random: () => number = Math.random): number {
  if (s.job !== job || !skillApplies(job)) return amount;
  const extra = amount * bonus()[skillLevel(s.count) - 1]!;
  if (extra === 0) return amount;
  return amount + Math.floor(extra) + (random() < extra - Math.floor(extra) ? 1 : 0);
}

const skills = new Map<number, FarmSkill>(); // Charakter-ID
const dirty = new Set<number>();

export const skillOf = (c: Character): FarmSkill => skills.get(c.characterId) ?? emptySkill();

/** Ertrag mit Skill-Bonus des Charakters */
export const skillAmount = (c: Character, job: number, amount: number, random: () => number = Math.random): number => withSkillBonus(skillOf(c), job, amount, random);

/** Erfolgreiche Ernte zählen (volle Tasche zählt nicht); meldet Stufenaufstieg/-wechsel */
export function countHarvest(c: Character, job: number): void {
  if (!skillApplies(job)) return;
  let s = skills.get(c.characterId);
  if (!s) skills.set(c.characterId, (s = emptySkill()));
  const before = { job: s.job, level: skillLevel(s.count) };
  recordHarvest(s, job);
  dirty.add(c.characterId);
  const level = skillLevel(s.count);
  if (s.job !== before.job && before.job !== 0) notify(c.player, 'yellow', 'Farming-Skill', `Dein neuer Skill: ${jobName(s.job)} (Stufe ${level}). Der alte Skill ist weg.`);
  else if (level > before.level) notify(c.player, 'green', 'Farming-Skill', `${jobName(s.job)}: Stufe ${level} erreicht (+${Math.round(bonus()[level - 1]! * 100)} % Ertrag)!`);
}

export const jobName = (job: number): string => itemDef(job)?.name ?? `Farm ${job}`;
const fmt = (n: number) => n.toLocaleString('de-DE');

/** Text für die Profil-App */
export function skillText(s: FarmSkill): string {
  if (s.job === 0) return 'Kein Skill';
  const level = skillLevel(s.count);
  const nextAt = thresholds()[level];
  let t = `${jobName(s.job)} – Stufe ${level} (${fmt(s.count)}${nextAt !== undefined ? ` / ${fmt(nextAt)}` : ''} Ernten)`;
  if (s.pendingJob) t += ` · ${jobName(s.pendingJob)}: ${fmt(s.pendingCount)} / ${fmt(thresholds()[1]!)}`;
  return t;
}

async function load(c: Character, q: Queryable = db()): Promise<void> {
  const [r] = await q.query<{ job_item: number; count: number; pending_item: number; pending_count: number }>(
    'SELECT `job_item`, `count`, `pending_item`, `pending_count` FROM `character_farming_skill` WHERE `character_id` = ? LIMIT 1',
    [c.characterId],
  );
  skills.set(c.characterId, r ? { job: Number(r.job_item), count: Number(r.count), pendingJob: Number(r.pending_item), pendingCount: Number(r.pending_count) } : emptySkill());
}

async function save(characterId: number, q: Queryable = db()): Promise<void> {
  const s = skills.get(characterId);
  if (!s || !dirty.delete(characterId)) return;
  await q.execute(
    'INSERT INTO `character_farming_skill` (`character_id`, `job_item`, `count`, `pending_item`, `pending_count`) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `job_item` = VALUES(`job_item`), `count` = VALUES(`count`), `pending_item` = VALUES(`pending_item`), `pending_count` = VALUES(`pending_count`)',
    [characterId, s.job, s.count, s.pendingJob, s.pendingCount],
  );
}

export async function saveAllSkills(q: Queryable = db()): Promise<void> {
  for (const id of [...dirty]) await save(id, q).catch((e) => log.error(`Skill ${id} speichern`, e));
}

export function registerFarmingSkill(): void {
  hooks.characterLoaded.add('farmingSkill', async (p) => {
    const c = characterOf(p);
    if (c) await load(c);
  });
  hooks.playerLeaving.add('farmingSkill', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    await save(c.characterId).catch((e) => log.error('Skill speichern', e));
    skills.delete(c.characterId);
  });
  every('farmingSkillSave', SAVE_MS, () => void saveAllSkills());
}

/** Für Tests */
export function setSkill(characterId: number, s: FarmSkill): void {
  skills.set(characterId, s);
}
export async function loadSkillForTests(c: Character, q: Queryable): Promise<void> {
  await load(c, q);
}
