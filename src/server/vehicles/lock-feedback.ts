import { LOCK_FEEDBACK_COOLDOWN_MS, LOCK_FEEDBACK_RANGE_M } from '../../shared/lock-feedback';
import { players, type IvPlayer } from '../core/player';

/**
 * Hupe und Lichtsignal beim Auf-/Abschließen (Betreiberwunsch 13.12.2026, Ablauf in shared/lock-feedback.ts).
 *
 * Der Server entscheidet nur, OB und für WEN: Er schickt allen Spielern im Umkreis (gleicher Routing-Bucket) die
 * Netz-ID; jeder Client spielt Hupe und Lichter an seiner gestreamten Kopie ab (nicht gestreamt → nichts). So hören
 * und sehen es alle in der Nähe gleichzeitig, auch wenn das Fahrzeug leer ist und niemandem „gehört“.
 *
 * Hupe: bei Bedienung von außen (L/Interaktionsmenü in Reichweite) immer; sitzt der Schließende selbst im Fahrzeug,
 * nur die Lichter – innen ist die Hupe als Bestätigung überflüssig und würde beim Losfahren/Anhalten stören.
 *
 * Abstand je Fahrzeug (LOCK_FEEDBACK_COOLDOWN_MS): Das Schloss selbst schaltet weiterhin bei jedem Druck um. LOCKSIG
 * 19.12.2026: Eine Änderung innerhalb der Sperrzeit wurde früher verworfen (schnell auf- und wieder zugeschlossen →
 * kein Abschließsignal). Jetzt wird die letzte Änderung am Ende der Sperrzeit nachgeholt – höchstens ein Signal je
 * Sperrzeit, das letzte zeigt immer den tatsächlichen Zustand.
 * Systemseitige Schlossänderungen (Diebstahl, Verleih-Rückgabe, Szenario) lösen bewusst keine Rückmeldung aus.
 */
const lastFeedback = new Map<number, number>();
/** Nachzuholende Rückmeldung je Fahrzeug (nur die jeweils letzte Änderung) */
const pending = new Map<number, { timer: ReturnType<typeof setTimeout>; locked: boolean; horn: boolean }>();

function prune(now: number): void {
  for (const [ent, at] of lastFeedback) if (now - at >= LOCK_FEEDBACK_COOLDOWN_MS && !pending.has(ent)) lastFeedback.delete(ent);
}

function send(entity: number, locked: boolean, horn: boolean): void {
  if (!DoesEntityExist(entity)) return;
  const [x = 0, y = 0, z = 0] = GetEntityCoords(entity);
  const netId = NetworkGetNetworkIdFromEntity(entity);
  for (const p of players.inRange({ x, y, z }, LOCK_FEEDBACK_RANGE_M, GetEntityRoutingBucket(entity))) {
    p.triggerEvent('veh_lockFeedback', netId, locked, horn);
  }
}

/**
 * Rückmeldung für eine vom Spieler `actor` ausgelöste Schlossänderung. `locked` ist der NEUE Zustand.
 * 'sent' = sofort verschickt, 'queued' = wird am Ende der Sperrzeit nachgeholt, false = Fahrzeug existiert nicht.
 */
export function lockFeedback(entity: number, locked: boolean, actor: IvPlayer, now = Date.now()): 'sent' | 'queued' | false {
  if (!entity || !DoesEntityExist(entity)) return false;
  prune(now);
  const horn = GetVehiclePedIsIn(actor.ped, false) !== entity;
  const last = lastFeedback.get(entity);
  if (last === undefined) {
    lastFeedback.set(entity, now);
    send(entity, locked, horn);
    return 'sent';
  }
  const old = pending.get(entity);
  if (old) clearTimeout(old.timer);
  const timer = setTimeout(() => {
    const job = pending.get(entity);
    pending.delete(entity);
    if (!job) return;
    lastFeedback.set(entity, Date.now());
    send(entity, job.locked, job.horn);
  }, Math.max(0, last + LOCK_FEEDBACK_COOLDOWN_MS - now));
  pending.set(entity, { timer, locked, horn });
  return 'queued';
}

/** Für Tests */
export function clearLockFeedback(): void {
  for (const job of pending.values()) clearTimeout(job.timer);
  pending.clear();
  lastFeedback.clear();
}
