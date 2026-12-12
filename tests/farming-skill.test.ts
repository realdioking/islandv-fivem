import { describe, expect, it } from 'vitest';
import { emptySkill, skillApplies, recordHarvest, skillLevel, skillText, withSkillBonus, SKILL_THRESHOLDS, type FarmSkill } from '../src/server/economy/farming-skill';

/** Phase 3 Farming-Skill: 3 Stufen, Bonus nur auf eigener Farm, Rücksetzregel des Betreibers. */
const ORANGE = 43;
const WEIN = 41;
const DRECK = 104;
const EISEN = 45;
const harvest = (s: FarmSkill, job: number, times: number) => {
  for (let i = 0; i < times; i++) recordHarvest(s, job);
};

describe('Stufen und Bonus', () => {
  it('Stufe 1 ab 0, 2 ab 2.000, 3 ab 6.000; +10 % / +20 % nur auf der eigenen Farm', () => {
    expect([skillLevel(0), skillLevel(1999), skillLevel(2000), skillLevel(5999), skillLevel(6000)]).toEqual([1, 1, 2, 2, 3]);
    const s: FarmSkill = { job: ORANGE, count: 6000, pendingJob: 0, pendingCount: 0 };
    expect(withSkillBonus(s, ORANGE, 10, () => 0.99)).toBe(12);
    expect(withSkillBonus(s, WEIN, 10, () => 0)).toBe(10);
    // 5 × 10 % = 0,5 → im Mittel +0,5: Zufall entscheidet über das halbe Stück
    s.count = 2000;
    expect(withSkillBonus(s, ORANGE, 5, () => 0.4)).toBe(6);
    expect(withSkillBonus(s, ORANGE, 5, () => 0.6)).toBe(5);
    let calls = 0;
    withSkillBonus({ ...s, count: 10 }, ORANGE, 5, () => (calls++, 0));
    expect(calls).toBe(0); // Stufe 1: kein Zufallswurf
  });
});

describe('Wirkung auf Verarbeitung', () => {
  it('Ausgabe des Verarbeiters bekommt den Bonus, wenn sein Rohstoff die Skill-Farm ist', () => {
    const s: FarmSkill = { job: ORANGE, count: 6000, pendingJob: 0, pendingCount: 0 };
    expect(withSkillBonus(s, ORANGE, 2, () => 0.5)).toBe(2); // 2 × 20 % = 0,4 → Wurf 0,5 verfehlt
    expect(withSkillBonus(s, ORANGE, 2, () => 0.3)).toBe(3);
  });
});

describe('Rücksetzregel (Betreiber 12.12.2026)', () => {
  it('Stufe 2 mit 4.000 Ernten, woanders farmen → zurück auf 2.000, Stufe 2 bleibt', () => {
    const s: FarmSkill = { job: ORANGE, count: 4000, pendingJob: 0, pendingCount: 0 };
    recordHarvest(s, WEIN);
    expect(s).toEqual({ job: ORANGE, count: 2000, pendingJob: WEIN, pendingCount: 1 });
    expect(skillLevel(s.count)).toBe(2);
    harvest(s, ORANGE, 5); // zurück auf Orange: zählt von 2.000 weiter, Wein-Fortschritt bleibt stehen
    expect(s).toEqual({ job: ORANGE, count: 2005, pendingJob: WEIN, pendingCount: 1 });
  });
  it('Orange Stufe 3: alter Skill bleibt, bis die neue Farm Stufe 2 erreicht – dann ersetzt sie ihn', () => {
    const s: FarmSkill = { job: ORANGE, count: 7000, pendingJob: 0, pendingCount: 0 };
    harvest(s, WEIN, SKILL_THRESHOLDS[1] - 1);
    expect(s.job).toBe(ORANGE);
    expect(s.count).toBe(6000);
    expect(skillLevel(s.count)).toBe(3);
    recordHarvest(s, WEIN);
    expect(s).toEqual({ job: WEIN, count: 2000, pendingJob: 0, pendingCount: 0 });
  });
  it('dritte Farm dazwischen startet den Zwischenstand neu; Stufe 1 wird sofort ersetzt', () => {
    const s: FarmSkill = { job: ORANGE, count: 2500, pendingJob: 0, pendingCount: 0 };
    harvest(s, WEIN, 100);
    harvest(s, EISEN, 3);
    expect(s).toEqual({ job: ORANGE, count: 2000, pendingJob: EISEN, pendingCount: 3 });
    const fresh = emptySkill();
    harvest(fresh, ORANGE, 500);
    recordHarvest(fresh, WEIN);
    expect(fresh).toEqual({ job: WEIN, count: 1, pendingJob: 0, pendingCount: 0 });
  });
  it('Profil-Text', () => {
    expect(skillText(emptySkill())).toBe('Kein Skill');
    expect(skillText({ job: ORANGE, count: 2000, pendingJob: WEIN, pendingCount: 12 })).toMatch(/Stufe 2 \(2\.000 \/ 6\.000 Ernten\) · .*12 \/ 2\.000/);
  });
});

describe('Dreck ohne Skill-System (Betreiber 12.12.2026)', () => {
  it('Dreck zählt nicht, gibt keinen Bonus und verändert keinen bestehenden Skill', () => {
    expect(skillApplies(DRECK)).toBe(false);
    expect(skillApplies(ORANGE)).toBe(true);
    const fresh = emptySkill();
    harvest(fresh, DRECK, 5000);
    expect(fresh).toEqual(emptySkill());
    const s: FarmSkill = { job: ORANGE, count: 4000, pendingJob: WEIN, pendingCount: 7 };
    harvest(s, DRECK, 100);
    expect(s).toEqual({ job: ORANGE, count: 4000, pendingJob: WEIN, pendingCount: 7 }); // kein Rückfall auf 2.000
    expect(withSkillBonus({ job: DRECK, count: 9000, pendingJob: 0, pendingCount: 0 }, DRECK, 10, () => 0)).toBe(10);
  });
  it('Altbestand: ein gespeicherter Dreck-Skill gilt als kein Skill – neue Farm ersetzt ihn sofort', () => {
    const s: FarmSkill = { job: DRECK, count: 6500, pendingJob: 0, pendingCount: 0 };
    recordHarvest(s, ORANGE);
    expect(s).toEqual({ job: ORANGE, count: 1, pendingJob: 0, pendingCount: 0 });
  });
});
