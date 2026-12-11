import type { IvPlayer } from '../core/player';

/**
 * SharedData "voiceRange". Der Server hält eine eigene Kopie, damit ein Client sich nicht selbst
 * „Megafon“ (nur Fraktion 1–10 im Dienst) setzen kann.
 */
export type VoiceRange = 'Flüstern' | 'Normal' | 'Schreien' | 'Megafon';

export function setVoiceRange(p: IvPlayer, range: VoiceRange): void {
  p.data.set('voiceRange', range);
  p.setShared('voiceRange', range);
}
export function voiceRangeOf(p: IvPlayer): VoiceRange | undefined {
  return p.data.get('voiceRange') as VoiceRange | undefined;
}
