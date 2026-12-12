import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';
import { localPlayer } from '../core/player-state';

/**
 * Port von IslandV-Client/module/hud/* (ohne vehicleGui → Fahrzeugwelle).
 * Statt browser.execute(...) mit zusammengesetztem JavaScript werden die Werte als Argumente
 * übergeben; damit entfallen die Escaping-Probleme des Bestands (z. B. Apostrophe in Texten).
 */
let voiceMarker: { x: number; y: number; z: number; size: number; until: number } | null = null;

/** HUD_COLOUR_WAYPOINT – Wegpunkt und Route in der IslandV-Akzentfarbe #4f8cff (ui tokens --iv-accent; Betreiberwunsch 12.12.2026) */
export const HUD_COLOUR_WAYPOINT = 142;
export const SERVER_ACCENT_RGB = [79, 140, 255] as const;

export function initHud(): void {
  ReplaceHudColourWithRgba(HUD_COLOUR_WAYPOINT, SERVER_ACCENT_RGB[0], SERVER_ACCENT_RGB[1], SERVER_ACCENT_RGB[2], 255);
  onEvent('notification_send', (value: string) => {
    PlaySoundFrontend(-1, 'ATM_WINDOW', 'HUD_FRONTEND_DEFAULT_SOUNDSET', true);
    callComponent('Notification', 'addNotification', [value]);
  });
  onEvent('announce_send', (value: string) => callComponent('Announce', 'addNotification', [value]));

  onEvent('civilduty_submit', (firstname: string, lastname: string) => callRemote('civilduty_enter', firstname, lastname));

  onEvent('gangwar_setpoints', (value: string) => callComponent('Gangwar', 'setData', [value]));
  onEvent('gangwar_invisible', () => callComponent('Gangwar', 'setInvisible'));

  onEvent('giveMoney_sendMoney', (money: unknown) => callRemote('giveMoney_sendMoney', money, localPlayer.interactionID));

  // hud/licenses: Bestand schickte hudExtras an ein Server-Event, das es nie gab (kein Empfänger) – nicht weitergeleitet
  onEvent('license_getInformation', () => undefined);
  // Bestand: huds.hud["licenses"] war nirgends definiert – der Aufruf lief ins Leere. Ziel bleibt optional.
  onEvent('license_sendInformation', (value: string) => callComponent('license', 'returnData', [value], true));

  onEvent('paintball_update', (value: string) => callComponent('Paintball', 'setData', [value]));
  onEvent('progress_visible', () => callComponent('Progressbar', 'setInvisible'));
  onEvent('progress_value', (value: number) => callComponent('Progressbar', 'setProgress', [value]));
  onEvent('sound_play', (sound: string, volume: number, loop: boolean) => callComponent('Sound', 'playsound', [sound, volume, loop]));
  onEvent('sound_stop', () => callComponent('Sound', 'stopSound'));

  onEvent('szenario_cap_update', (payload: string) => callComponent('SzenarioCap', 'setData', [payload || '{}']));
  onEvent('szenario_cap_hide', () => callComponent('SzenarioCap', 'setInvisible'));

  // yesno: das Zielevent kommt vom Server; der Server nimmt es nur nach expectCallback() an.
  onEvent('yesno_function', (trigger: string, id: unknown, state: unknown) => callRemote(String(trigger), id, state));

  // window/amount: Zielevent vom Server, nur nach expectCallback() angenommen (wie yesno)
  onEvent('amount_triggerEvent', (trigger: string, amount: unknown) => callRemote(String(trigger), amount));

  // --- stats ---
  onEvent('stats_setFunk', (value: unknown) => callComponent('Stats', 'setFunk', [value]));
  onEvent('stats_voiceRange', (volume: number) => {
    callComponent('Stats', 'setVoice', [volume]);
    let size = 2;
    if (volume == 1) size = 3; // Flüstern
    if (volume == 2) size = 8; // Normal
    if (volume == 3) size = 20; // Schreien
    if (volume == 4) size = 40; // Megafon
    // Bestand meldete die Reichweite an YaCA (server:yaca:changeVoiceRange); mit Mumble regelt sie modules/voice.ts
    const [x, y, z] = GetEntityCoords(PlayerPedId(), true);
    const [, groundZ] = GetGroundZFor_3dCoord(x, y, z, false);
    voiceMarker = { x, y, z: groundZ + 0.15, size, until: GetGameTimer() + 500 };
  });
  onEvent('stats_setHealthLevel', (food: number, drink: number) => callComponent('Stats', 'setHealthLevel', [food, drink]));
  onEvent('stats_setVisible', (state: boolean) => callComponent('Stats', 'setVisible', [state]));
  onEvent('stats_setDailyTime', (time: number) => {
    callComponent('Stats', 'setRemainingTime', [time]);
    callComponent('Stats', 'startTimer');
  });
  onEvent('stats_setTrainingLevel', (level: number) => callComponent('Stats', 'setTraining', [level]));
  onEvent('stats_setMoney', (money: number) => callComponent('Stats', 'setMoney', [money]));

  // RAGE-Marker waren Objekte; in FiveM wird der Marker 500 ms lang pro Frame gezeichnet.
  setTick(() => {
    if (!voiceMarker) return;
    if (GetGameTimer() > voiceMarker.until) {
      voiceMarker = null;
      return;
    }
    const m = voiceMarker;
    DrawMarker(1, m.x, m.y, m.z, 0, 0, 0, 180, 0, 0, m.size, m.size, m.size, 21, 140, 153, 110, false, false, 2, false, '', '', false);
  });
}
