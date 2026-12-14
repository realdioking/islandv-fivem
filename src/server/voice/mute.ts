import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { type IvPlayer } from '../core/player';

/**
 * VOICE 14.12.2026 – Mikrofon stummschalten (Betreiberwunsch): Taste (Standard F1, unter Einstellungen →
 * Tastenbelegung → FiveM änderbar) und /mute schalten um.
 *
 * Serverseitig erzwungen: Der Server hält den Zustand und setzt den Mumble-Mute des Spielers (MumbleSetPlayerMuted –
 * der Mumble-Server nimmt dann keine Sprache mehr von ihm an: weder Nähe noch Funk noch Telefon). Ein Client kann das
 * nicht umgehen; ein selbst gesendetes Event ändert nur den Serverzustand, den der Server ohnehin kennt.
 * Stumm sind außerdem Tote und unsichtbare Admins (/spy) – alle drei Gründe zusammen ergeben den Mumble-Mute.
 * Der eigene Mute übersteht Reichweitenwechsel und wird beim Einloggen eines Charakters (Relog) zurückgesetzt.
 */
const selfMuted = new Set<number>();
/** zuletzt an Mumble gemeldeter Zustand je Spieler (nur bei Änderung setzen) */
const lastMuted = new Map<number, boolean>();
const lastToggle = new Map<number, number>();
/** Mindestabstand zwischen zwei Umschaltungen (Tastenprellen, Spam) */
export const MUTE_TOGGLE_COOLDOWN_MS = 300;
let clock = (): number => Date.now();

export const isSelfMuted = (p: IvPlayer): boolean => selfMuted.has(p.id);

/** Soll der Spieler stumm sein? tot, /spy oder selbst stummgeschaltet */
export function desiredMute(p: IvPlayer): boolean {
  return p.serverShared('dead') === true || p.serverShared('spy') === true || selfMuted.has(p.id);
}

/**
 * Mumble-Mute angleichen. Gesetzt wird bei jeder Änderung; ein gewünschter Mute wird zusätzlich erneut gesetzt, falls
 * Mumble ihn verloren hat (z. B. nach einem Voice-Reconnect). Ein fremder Mute (pma /muteply) wird nicht aufgehoben,
 * solange sich an unseren Gründen nichts ändert.
 */
export function applyMute(p: IvPlayer): void {
  const muted = desiredMute(p);
  if (typeof MumbleSetPlayerMuted !== 'function') return;
  if (lastMuted.get(p.id) !== muted) {
    lastMuted.set(p.id, muted);
    MumbleSetPlayerMuted(p.id, muted);
    return;
  }
  if (muted && typeof MumbleIsPlayerMuted === 'function' && !MumbleIsPlayerMuted(p.id)) MumbleSetPlayerMuted(p.id, true);
}

function show(p: IvPlayer): void {
  const on = selfMuted.has(p.id);
  p.setShared('voiceMuted', on);
  p.triggerEvent('stats_voiceMuted', on);
}

/** Eigenen Mute setzen (true/false) und sofort anwenden */
export function setSelfMuted(p: IvPlayer, on: boolean): void {
  if (on) selfMuted.add(p.id);
  else selfMuted.delete(p.id);
  show(p);
  applyMute(p);
}

/** Umschalten; liefert den neuen Zustand oder null (zu schnell hintereinander) */
export function toggleSelfMute(p: IvPlayer): boolean | null {
  const now = clock();
  const last = lastToggle.get(p.id);
  if (last !== undefined && now - last < MUTE_TOGGLE_COOLDOWN_MS) return null;
  lastToggle.set(p.id, now);
  const on = !selfMuted.has(p.id);
  setSelfMuted(p, on);
  return on;
}

export function registerVoiceMute(): void {
  const toggle = (p: IvPlayer): void => {
    if (!characterOf(p)) return;
    const on = toggleSelfMute(p);
    if (on === null) return;
    notify(p, on ? 'red' : 'green', 'Mikrofon', on ? 'Du bist stummgeschaltet.' : 'Dein Mikrofon ist wieder an.', 3);
  };
  onClient('voice_toggleMute', [], toggle);
  command('/mute', ({ p }) => toggle(p), { group: 'Allgemein', desc: 'eigenes Mikrofon stumm/an (Nähe, Funk und Telefon)' });
  // Relog: neuer Charakter startet nicht stumm
  hooks.characterLoaded.add('voiceMute', (p) => {
    selfMuted.delete(p.id);
    show(p);
    applyMute(p);
  });
  hooks.playerLeaving.add('voiceMute', (p) => {
    selfMuted.delete(p.id);
    lastMuted.delete(p.id);
    lastToggle.delete(p.id);
  });
}

/** Für Tests */
export function resetVoiceMute(): void {
  selfMuted.clear();
  lastMuted.clear();
  lastToggle.clear();
}
/** Für Tests */
export function setMuteClock(fn?: () => number): void {
  clock = fn ?? (() => Date.now());
}
