import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { acceptCall, callOf, endCall } from './calls';
import { hasPhone } from './data';
import { acceptGroupCall, declineGroupCall, groupCallOf, hangupGroupCall } from './group-calls';

/**
 * Eingehenden Anruf per Taste annehmen (J) oder ablehnen (N), ohne das Handy zu öffnen (Betreiberwunsch 12.12.2026).
 * Der Client sendet nur „annehmen ja/nein“; welcher Anruf klingelt, weiß der Server (1:1 vor Gruppenanruf).
 * Annehmen nur mit Handy und ohne Flugmodus – ablehnen geht immer.
 */
export function answerByKey(c: Character, accept: boolean): void {
  const call = callOf(c);
  if (call && !call.accepted && call.callee === c) {
    if (accept && hasPhone(c) && !c.flightMode && !c.dead) acceptCall(c); // Audit 12.12.2026: nicht als Toter
    else if (!accept) endCall(c);
    return;
  }
  if (call) return; // eigener Anruf läuft oder klingelt beim Gegenüber
  const k = groupCallOf(c.characterId);
  if (!k?.ringing.has(c.characterId)) return;
  if (accept) {
    if (c.dead) return; // Audit 12.12.2026
    const error = acceptGroupCall(c, k.groupId);
    if (error) c.player.triggerEvent('groups_error', error);
  } else declineGroupCall(c, k.groupId);
}

/** Flugmodus an: laufende und klingelnde Anrufe enden (wie ohne Handy; BUG-142 deckt Tod und Handy-Verlust ab) */
export function dropCallsForFlightMode(c: Character): void {
  hangupAllCalls(c);
}

/**
 * Audit 12.12.2026: alle Anrufe (1:1 und Gruppe) beenden – z.B. beim Tod. Der Tod beendet bisher nur den 1:1-Anruf
 * (death/index.ts endCall); der Gruppenanruf endet über hooks.characterDied (registerCallKeys).
 */
export function hangupAllCalls(c: Character): void {
  if (callOf(c)) endCall(c);
  if (groupCallOf(c.characterId)) hangupGroupCall(c);
}

export function registerCallKeys(): void {
  // Audit 12.12.2026: Gruppenanruf (und ggf. 1:1) beim Tod beenden – wie ResetFunkAndCalls im Bestand
  hooks.characterDied.add('phoneCallsDeath', (p, kind) => {
    if (kind !== 'standard') return;
    const c = characterOf(p);
    if (c) hangupAllCalls(c);
  });
  onClient('smartphone_keyAnswer', [arg.bool()] as const, (p, accept) => {
    const c = characterOf(p);
    if (c) answerByKey(c, accept);
  });
}
