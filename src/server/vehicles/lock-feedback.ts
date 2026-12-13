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
 * Abkühlung je Fahrzeug (LOCK_FEEDBACK_COOLDOWN_MS): Das Schloss selbst schaltet weiterhin bei jedem Druck um, nur die
 * Rückmeldung entfällt innerhalb der Sperrzeit – so lässt sich mit schnellem L kein Hupkonzert erzeugen.
 * Systemseitige Schlossänderungen (Diebstahl, Verleih-Rückgabe, Szenario) lösen bewusst keine Rückmeldung aus.
 */
const lastFeedback = new Map<number, number>();

function prune(now: number): void {
  for (const [ent, at] of lastFeedback) if (now - at >= LOCK_FEEDBACK_COOLDOWN_MS) lastFeedback.delete(ent);
}

/**
 * Rückmeldung für eine vom Spieler `actor` ausgelöste Schlossänderung. `locked` ist der NEUE Zustand.
 * Liefert true, wenn die Rückmeldung verschickt wurde (false: Fahrzeug weg oder Abkühlung läuft).
 */
export function lockFeedback(entity: number, locked: boolean, actor: IvPlayer, now = Date.now()): boolean {
  if (!entity || !DoesEntityExist(entity)) return false;
  prune(now);
  if (lastFeedback.has(entity)) return false;
  lastFeedback.set(entity, now);
  const horn = GetVehiclePedIsIn(actor.ped, false) !== entity;
  const [x = 0, y = 0, z = 0] = GetEntityCoords(entity);
  const netId = NetworkGetNetworkIdFromEntity(entity);
  for (const p of players.inRange({ x, y, z }, LOCK_FEEDBACK_RANGE_M, GetEntityRoutingBucket(entity))) {
    p.triggerEvent('veh_lockFeedback', netId, locked, horn);
  }
  return true;
}

/** Für Tests */
export function clearLockFeedback(): void {
  lastFeedback.clear();
}
