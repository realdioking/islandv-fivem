import { createLogger } from './logger';
import { players } from './player';

/**
 * Schutz der Spieler-State-Bags (Ersatz für SetSharedData, das in RAGE nur der Server schreiben konnte).
 * FiveM übernimmt Schreibzugriffe eines Clients auf seinen eigenen Player-State-Bag und verteilt sie an alle.
 * Ein manipulierter Client könnte sich so z. B. mit `invisible` für alle unsichtbar machen.
 * Jede Änderung an einem Schlüssel, den der Server führt (oder der hier als geschützt steht), wird deshalb
 * auf den letzten Serverwert zurückgesetzt. Der Port selbst schreibt aus dem Client keinen Player-State-Bag.
 */
const log = createLogger('statebag');

/** Schlüssel, die schon vor dem ersten Serverwert geschützt sind (alle bekannten SharedData-Namen). */
export const PROTECTED_KEYS = new Set([
  'aShowName', 'accID', 'adminRank', 'aduty', 'anim', 'beingCarried', 'charID', 'dead', 'decorations', 'drunk',
  'faceFeature', 'fingerpoint', 'frakVer', 'funkKanal', 'funkPressPushToTalk', 'funkPushToTalk', 'funkStayOnline',
  'id', 'invisible', 'isCarrying', 'isPlayer', 'name', 'spy', 'teamVer', 'voiceRange', 'walkingStyle',
  // Phase 3: Lautsprecher (1:1, Gruppe) und Haaransatz
  'speakerPartner', 'speakerGroup', 'hairStyle',
  // VOICE 14.12.2026: eigener Mute (server/voice/mute.ts)
  'voiceMuted',
]);

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Prüft eine Änderung; gibt den wiederherzustellenden Wert zurück oder `undefined`, wenn sie in Ordnung ist. */
export function checkStateBagChange(bagName: string, key: string, value: unknown): { src: string; restore: unknown } | undefined {
  if (!bagName.startsWith('player:')) return undefined;
  const src = bagName.slice('player:'.length);
  const p = players.find(src);
  if (!p) return undefined;
  if (!p.ownsShared(key) && !PROTECTED_KEYS.has(key)) return undefined;
  const expected = p.serverShared(key);
  if (same(value, expected)) return undefined;
  return { src, restore: expected ?? null };
}

export function registerStateBagGuard(): void {
  AddStateBagChangeHandler('', '', (bagName: string, key: string, value: unknown) => {
    const bad = checkStateBagChange(bagName, key, value);
    if (!bad) return;
    log.warn(`Client-Änderung an State Bag verworfen: Spieler ${bad.src}, Schlüssel "${key}"`);
    // Erst nach dem Handler zurücksetzen, sonst überschreibt die laufende Änderung den Wert wieder.
    setTimeout(() => {
      if (players.find(bad.src)) Player(bad.src).state.set(key, bad.restore, true);
    }, 0);
  });
}
