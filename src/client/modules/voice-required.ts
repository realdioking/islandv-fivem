import { onEvent } from '../core/events';
import { callComponent } from '../core/nui';
import { localPlayer } from '../core/player-state';

/**
 * VOICEREQ 15.12.2026 (Betreibermeldung: „voice kann in den einstellungen aus und eingeschaltet werden das darf nicht so
 * sein“). Das FiveM-/GTA-Einstellungsmenü (ESC → Einstellungen → Voice-Chat) kann kein Server sperren. Stattdessen:
 * Ist „Voice-Chat aktiviert“ (Profileinstellung 720) oder „Mikrofon aktiviert“ (723) aus, liegt der Hinweis
 * VoiceRequired über dem Spiel und die Steuerung ist gesperrt (controls.ts über localPlayer.voiceOff), bis beides
 * wieder an ist. IDs laut https://docs.fivem.net/docs/game-references/profile-settings/ (GET_PROFILE_SETTING).
 * Geprüft wird erst nach dem Spawn (player_characterReady) – Login/Charakterauswahl bleiben frei.
 */
export const PROFILE_VOICE_ENABLED = 720;
export const PROFILE_MIC_ENABLED = 723;
export const CHECK_MS = 2000;

export interface VoiceProfile {
  voice: boolean;
  mic: boolean;
}

/** Profilwert 0 = aus; alles andere (1 = an, unbekannt) gilt als an – lieber nicht fälschlich sperren */
export function readVoiceProfile(get: (id: number) => number): VoiceProfile {
  const on = (id: number) => {
    const v = Number(get(id));
    return !(Number.isFinite(v) && v === 0);
  };
  return { voice: on(PROFILE_VOICE_ENABLED), mic: on(PROFILE_MIC_ENABLED) };
}

let shown = false;
let last = '';

export function checkVoiceProfile(): void {
  const p = readVoiceProfile((id) => GetProfileSetting(id));
  const off = !p.voice || !p.mic;
  localPlayer.voiceOff = off;
  const key = `${p.voice}|${p.mic}`;
  if (off && !shown) {
    shown = true;
    last = key;
    callComponent('Hud', 'show', ['VoiceRequired', JSON.stringify(p)]);
  } else if (off && key !== last) {
    last = key;
    callComponent('VoiceRequired', 'setState', [p.voice, p.mic], true);
  } else if (!off && shown) {
    shown = false;
    last = '';
    callComponent('Hud', 'remove', ['VoiceRequired']);
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function initVoiceRequired(): void {
  onEvent('player_characterReady', () => {
    if (timer) return;
    checkVoiceProfile();
    timer = setInterval(checkVoiceProfile, CHECK_MS);
  });
}
