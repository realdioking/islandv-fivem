import { arg } from '../../shared/validation';
import { HAND_PROPS, isHandPropKind, type HandPropKind } from '../../shared/hand-props';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';

/**
 * Handy/Tablet in der Hand beim Öffnen (Betreiberwunsch 13.12.2026; Tabelle shared/hand-props.ts, Client
 * modules/hand-props.ts).
 *
 * Der Server entscheidet, wann ein Objekt in die Hand kommt (nur zusammen mit der Öffnungsanimation, siehe
 * phone/apps.ts openPhone und laptop/core.ts openLaptop) und wann es weg muss (Schließen). Erzeugt wird das Objekt
 * vom Client (vernetzt, wie attachment.ts), weil nur der Client es an einen Ped-Knochen hängen kann.
 *
 * Aufräumen beim Verlassen: Ein vom Client erzeugtes vernetztes Objekt bleibt nach dem Disconnect in OneSync liegen,
 * bis es für niemanden mehr relevant ist. Der Client meldet darum die Netz-ID; der Server prüft sie (Objekt existiert,
 * Modell passt zur gemeldeten Art, Ersteller ist dieser Spieler) und löscht es in playerLeaving. Ein Spieler hat
 * höchstens ein gemeldetes Objekt – eine neue Meldung löscht ein noch vorhandenes altes (kein Leak bei Fehlverhalten).
 */
const log = createLogger('hand-props');

/** Server-ID → Entity-Handle des gemeldeten Objekts */
const tracked = new Map<number, number>();

export function showHandProp(p: IvPlayer, kind: HandPropKind): void {
  p.triggerEvent('iv:handprop:show', kind);
}

export function hideHandProp(p: IvPlayer): void {
  p.triggerEvent('iv:handprop:hide');
}

function deleteTracked(src: number): void {
  const ent = tracked.get(src);
  tracked.delete(src);
  if (ent && DoesEntityExist(ent)) DeleteEntity(ent);
}

/** Für Tests */
export function trackedHandProp(src: number): number | undefined {
  return tracked.get(src);
}

const sameHash = (a: number, b: number) => a >>> 0 === b >>> 0;

/** Gemeldetes Objekt prüfen und übernehmen; false = verworfen (falsches Modell, fremdes oder fehlendes Objekt). */
export function adoptHandProp(p: IvPlayer, kind: HandPropKind, netId: number): boolean {
  const ent = NetworkGetEntityFromNetworkId(netId);
  if (!ent || !DoesEntityExist(ent)) return false;
  if (!sameHash(GetEntityModel(ent), GetHashKey(HAND_PROPS[kind].model))) {
    log.warn(`Hand-Objekt von Spieler ${p.id} verworfen: Modell passt nicht zu ${kind}`);
    return false;
  }
  if (NetworkGetFirstEntityOwner(ent) !== p.id) {
    log.warn(`Hand-Objekt von Spieler ${p.id} verworfen: nicht von ihm erzeugt`);
    return false;
  }
  const old = tracked.get(p.id);
  if (old !== undefined && old !== ent) deleteTracked(p.id);
  tracked.set(p.id, ent);
  return true;
}

export function registerHandProps(): void {
  onClient('iv:handprop:created', [arg.str(16, 1), arg.int(1, 2_147_483_647)] as const, (p, k, netId) => {
    if (isHandPropKind(k)) adoptHandProp(p, k, netId);
  });
  // Client hat das Objekt selbst gelöscht – Eintrag vergessen; ein noch vorhandenes Objekt (Löschung nicht
  // angekommen) räumt der Server weg
  onClient('iv:handprop:removed', [], (p) => deleteTracked(p.id));
  hooks.playerLeaving.add('handProps', (p) => deleteTracked(p.id));
}
