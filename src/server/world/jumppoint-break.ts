import { db } from '../core/db';
import { createLogger } from '../core/logger';
import type { IvPlayer, Vec3 } from '../core/player';
import { MINUTES_MS, scaledSetting } from '../core/tuning';
import { registerBreakTarget, type BreakTarget } from './doors';
import { floorAt, floorLocked } from './elevator';
import { isCoupled, jumpPointList, type JumpPoint } from './places';

/**
 * JUMPBREAK 19.12.2026 (Betreiber: „jumppoints sollen auch aufgebrochen werden können sowie die türen“): Abgeschlossene
 * Jumppoints und Aufzug-Stockwerke lassen sich wie Türen mit Dietrich (65) oder Schweißbrenner (66) öffnen. Werkzeug und
 * Dauer stehen je Jumppoint in `jumppoint.break_item` / `break_seconds` (V127, /jumppoint aufbrechen); Ablauf, Verschleiß
 * und Sicherheitsalarm sind dieselben wie bei Türen (world/doors.ts).
 *
 * Wie bei Türen bleibt ein aufgebrochener Jumppoint offen (auch über einen Neustart), bis ihn jemand mit L abschließt.
 * Gehört er keiner Fraktion, könnte das niemand: Dann schließt er von selbst wieder und der offene Zustand wird nicht
 * gespeichert.
 */
const log = createLogger('jumppoint_break');
const RELOCK_MS = scaledSetting('doors.jumpRelockMinutes', 'Aufgebrochener Jumppoint ohne Fraktion schließt wieder nach', 'Türen', MINUTES_MS, 60 * 60_000, { min: 1, max: 1440 });

function unlockBroken(list: readonly JumpPoint[]): void {
  for (const j of list) {
    j.locked = false;
    if (j.fractionId >= 1) {
      db().execute('UPDATE `jumppoint` SET `locked` = 0 WHERE `id` = ?', [j.id]).catch((e) => log.error(`Jumppoint ${j.id} speichern`, e));
    } else {
      setTimeout(() => {
        j.locked = true;
      }, RELOCK_MS());
    }
  }
}

const target = (list: readonly JumpPoint[], name: string, at: Vec3, isLocked: () => boolean): BreakTarget => ({
  name,
  at,
  seconds: Math.max(...list.map((j) => j.breakSeconds)),
  isLocked,
  open: () => {
    unlockBroken(list);
    return undefined;
  },
});

export function jumpBreakTarget(p: IvPlayer, itemId: number, range: number): BreakTarget | null {
  for (const j of jumpPointList()) {
    if (isCoupled(j) || !j.locked || j.breakItem !== itemId) continue;
    const at = p.distanceTo(j.a) <= range ? j.a : p.distanceTo(j.b) <= range ? j.b : null;
    if (at) return target([j], j.description || `Zugang ${j.id}`, at, () => j.locked);
  }
  const here = floorAt(p, range)?.here;
  if (!here || !floorLocked(here)) return null;
  const list = [...new Set(here.ends.map((e) => e.j))].filter((j) => j.breakItem === itemId);
  return list.length ? target(list, `Aufzug ${here.name}`, here.pos, () => floorLocked(here)) : null;
}

export function registerJumppointBreak(): void {
  registerBreakTarget(jumpBreakTarget);
}
