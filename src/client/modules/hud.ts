import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';
import { localPlayer } from '../core/player-state';

/**
 * Port von IslandV-Client/module/hud/* (ohne vehicleGui → Fahrzeugwelle).
 * Statt browser.execute(...) mit zusammengesetztem JavaScript werden die Werte als Argumente
 * übergeben; damit entfallen die Escaping-Probleme des Bestands (z. B. Apostrophe in Texten).
 */

/** HUD_COLOUR_WAYPOINT – Wegpunkt und Route im IslandV-Blau #4f6c82 (ui tokens --iv-accent; Betreiberwunsch 12.12.2026, 16.12.2026 auf das Blau des alten Designs statt #4f8cff) */
export const HUD_COLOUR_WAYPOINT = 142;
export const SERVER_ACCENT_RGB = [79, 108, 130] as const;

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
  // license_sendInformation entfernt 13.12.2026 (tot): weder Bestand-Backend noch Port-Server senden es, und
  // huds.hud["licenses"] bzw. eine UI-Komponente „license“ gab es nie – der Aufruf lief ins Leere.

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
  // 12.12.2026: Server meldet „Funk aus“ nach dem Verschieben des Funkgeräts (inventory/item-effects radioOffAfterMove)
  // als hud_setFunk – im Bestand ohne Empfänger, die Funk-Anzeige blieb an. Gleiche Anzeige wie stats_setFunk.
  onEvent('hud_setFunk', (value: unknown) => callComponent('Stats', 'setFunk', [Boolean(value)]));
  onEvent('stats_voiceRange', (volume: number) => {
    callComponent('Stats', 'setVoice', [volume]);
    // Bestand meldete die Reichweite an YaCA (server:yaca:changeVoiceRange); mit Mumble regelt sie modules/voice.ts.
    // Audit 12.12.2026: alter Bodenmarker (3/8/20/40 m) entfernt – den Reichweitenring zeichnet modules/voice.ts
  });
  // VOICE 14.12.2026: eigener Mute (server/voice/mute.ts) – HUD zeigt durchgestrichenes Mikrofon + „Stumm“
  // RIGHTS/Team-Mute 14.12.2026: zweites Argument = Restsekunden eines Team-Mutes (/vmute), fehlt sonst → 0
  onEvent('stats_voiceMuted', (muted: unknown, teamSeconds?: unknown) => {
    const secs = Number(teamSeconds);
    callComponent('Stats', 'setMuted', [muted === true, Number.isFinite(secs) && secs > 0 ? Math.floor(secs) : 0]);
  });
  onEvent('stats_setHealthLevel', (food: number, drink: number) => callComponent('Stats', 'setHealthLevel', [food, drink]));
  onEvent('stats_setVisible', (state: boolean) => callComponent('Stats', 'setVisible', [state]));
  onEvent('stats_setDailyTime', (time: number) => {
    callComponent('Stats', 'setRemainingTime', [time]);
    callComponent('Stats', 'startTimer');
  });
  onEvent('stats_setTrainingLevel', (level: number) => callComponent('Stats', 'setTraining', [level]));
  onEvent('stats_setMoney', (money: number) => callComponent('Stats', 'setMoney', [money]));
}
