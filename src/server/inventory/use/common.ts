import { playAnimation } from '../../character/animation';
import type { Character } from '../../character/character';
import { logItemUse } from '../../core/gamelog';
import { notify } from '../../core/notify';
import { isConnected } from '../../core/player';

/**
 * Gemeinsamer Ablauf „Item mit Fortschrittsbalken benutzen“, der im Bestand in jeder ItemXxx.use kopiert ist:
 * Sperre prüfen, loggen, Animation + Balken, nach Ablauf nur weitermachen, wenn nichts dazwischenkam
 * (Task-Zähler), der Charakter lebt und noch online ist.
 */
export interface TimedUse {
  dict: string;
  anim: string;
  flag?: number;
  ms: number;
  /** Bestand: 5. Argument von playAnimation */
  freeze?: boolean;
  /** Waffe bleibt in der Hand (Munition nachladen) */
  keepWeapon?: boolean;
  /** Fortschrittsbalken (Standard ja; Zigarette ohne) */
  progress?: boolean;
  /** Läuft nach Ablauf, wenn die Benutzung nicht abgebrochen wurde */
  done: () => void | Promise<void>;
  /**
   * Abbruch (E, Tod, Verbindung weg) wird jede Sekunde geprüft und sofort gemeldet – Bestand bemerkte ihn erst
   * nach Ablauf der Dauer. Ohne onCancel bleibt es beim Bestandsverhalten.
   */
  onCancel?: () => void;
}

/** Bestand: „if (!character.itemUse) … else Notification: Du kannst derzeit nichts benutzen!“ */
export function canStartUse(c: Character): boolean {
  if (!c.itemUse) return true;
  notify(c.player, 'red', 'Inventar', 'Du kannst derzeit nichts benutzen!');
  return false;
}

export function startTimedUse(c: Character, itemId: number, use: TimedUse): void {
  const p = c.player;
  // 13.12.2026 (MAINT): itemId 0 = Tätigkeit ohne Gegenstand (Fahrzeugwartung) – kein Eintrag in log_itemuse
  if (itemId > 0) logItemUse(c.characterId, itemId);
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  playAnimation(c, use.dict, use.anim, { flag: use.flag ?? 49, duration: use.ms, freeze: use.freeze ?? false, keepWeapon: use.keepWeapon ?? false });
  if (use.progress !== false) {
    p.triggerEvent('progress_visible', true);
    p.triggerEvent('progress_value', use.ms / 1000);
  }
  const broken = () => !isConnected(p) || c.task !== task || c.dead || p.health <= 0;
  let watch: ReturnType<typeof setInterval> | undefined;
  if (use.onCancel) {
    watch = setInterval(() => {
      if (!broken()) return;
      clearInterval(watch);
      watch = undefined;
      clearTimeout(timer);
      use.onCancel!();
    }, 1000);
  }
  const timer = setTimeout(() => {
    if (watch) clearInterval(watch);
    if (broken()) {
      use.onCancel?.();
      return;
    }
    void use.done();
  }, use.ms);
}
