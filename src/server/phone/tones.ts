import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';

/**
 * PHONE2 16.12.2026 (Betreiberwunsch): Klingelton und SMS-Ton je Charakter wählbar (Handy → Einstellungen, mit
 * Vorhören in der Oberfläche). Gespeichert in `character_phone_settings` (V114), abgespielt über das bestehende
 * Sound-System (`sound_play` → hud/Sound.vue, Howler). Nur Kennungen aus den Listen unten sind erlaubt – der Client
 * schickt eine Kennung, nie einen Dateipfad.
 *
 * Töne: die vorhandenen Projektklänge (ui/public/sounds/*.mp3) und eigene, per scripts/gen-phone-tones.mjs
 * synthetisch erzeugte Töne (ui/public/sounds/tones/*.wav, keine fremden Aufnahmen).
 */
const log = createLogger('phone:tones');

export interface Tone {
  id: string;
  label: string;
  /** Sound-Name für sound_play (ohne Endung = .mp3 unter sounds/) */
  sound: string;
}
export const RINGTONES: readonly Tone[] = [
  { id: 'call', label: 'Standard', sound: 'call' },
  { id: 'classic', label: 'Klassisch', sound: 'tones/ring_classic.wav' },
  { id: 'marimba', label: 'Marimba', sound: 'tones/ring_marimba.wav' },
  { id: 'digital', label: 'Digital', sound: 'tones/ring_digital.wav' },
  { id: 'pulse', label: 'Puls', sound: 'tones/ring_pulse.wav' },
  { id: 'request', label: 'Anfrage', sound: 'requestCall' },
];
export const SMS_TONES: readonly Tone[] = [
  { id: 'sms', label: 'Standard', sound: 'sms' },
  { id: 'chime', label: 'Glocke', sound: 'tones/sms_chime.wav' },
  { id: 'bubble', label: 'Blase', sound: 'tones/sms_bubble.wav' },
  { id: 'beep', label: 'Piep', sound: 'tones/sms_beep.wav' },
  { id: 'ping', label: 'Ping', sound: 'ping' },
  { id: 'service', label: 'Hinweis', sound: 'service' },
];
const DEFAULT_RINGTONE = 'call';
const DEFAULT_SMS_TONE = 'sms';

interface ToneChoice {
  ringtone: string;
  smsTone: string;
}
const choices = new Map<number, ToneChoice>();

const find = (list: readonly Tone[], id: string) => list.find((t) => t.id === id);
export const isRingtone = (id: string) => find(RINGTONES, id) !== undefined;
export const isSmsTone = (id: string) => find(SMS_TONES, id) !== undefined;

export function toneChoice(c: Character): ToneChoice {
  return choices.get(c.characterId) ?? { ringtone: DEFAULT_RINGTONE, smsTone: DEFAULT_SMS_TONE };
}
/** Sound-Name des Klingeltons dieses Charakters (für sound_play) */
export const ringtoneSound = (c: Character) => (find(RINGTONES, toneChoice(c).ringtone) ?? RINGTONES[0]!).sound;
/** Sound-Name des SMS-Tons dieses Charakters (für sound_play) */
export const smsToneSound = (c: Character) => (find(SMS_TONES, toneChoice(c).smsTone) ?? SMS_TONES[0]!).sound;

/** Eingehender Anruf: gewählter Klingelton (Schleife wie bisher, Lautstärke 20) */
export function playRingtone(c: Character): void {
  c.player.triggerEvent('sound_play', ringtoneSound(c), 20, true);
}
/** Eingehende SMS: gewählter SMS-Ton (Lautstärke 30 wie bisher) */
export function playSmsTone(c: Character): void {
  c.player.triggerEvent('sound_play', smsToneSound(c), 30, false);
}

export async function loadTones(c: Character): Promise<void> {
  const rows = await db().query('SELECT `ringtone`, `sms_tone` FROM `character_phone_settings` WHERE `characterID` = ? LIMIT 1', [c.characterId]);
  const r = rows[0];
  if (!r) return void choices.delete(c.characterId);
  const ringtone = String(r.ringtone ?? '');
  const smsTone = String(r.sms_tone ?? '');
  choices.set(c.characterId, { ringtone: isRingtone(ringtone) ? ringtone : DEFAULT_RINGTONE, smsTone: isSmsTone(smsTone) ? smsTone : DEFAULT_SMS_TONE });
}

/** Paket für die Einstellungen: Auswahl + Listen mit Sound-Namen zum Vorhören */
export function tonesPayload(c: Character): string {
  const pick = (t: Tone) => ({ id: t.id, label: t.label, sound: t.sound });
  return JSON.stringify({ ...toneChoice(c), ringtones: RINGTONES.map(pick), smsTones: SMS_TONES.map(pick) });
}

export async function setTone(c: Character, kind: 'ringtone' | 'sms', id: string): Promise<boolean> {
  if (kind === 'ringtone' ? !isRingtone(id) : !isSmsTone(id)) return false;
  const next = { ...toneChoice(c) };
  if (kind === 'ringtone') next.ringtone = id;
  else next.smsTone = id;
  choices.set(c.characterId, next);
  await db().execute(
    'INSERT INTO `character_phone_settings` (`characterID`, `ringtone`, `sms_tone`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `ringtone` = VALUES(`ringtone`), `sms_tone` = VALUES(`sms_tone`)',
    [c.characterId, next.ringtone, next.smsTone],
  );
  return true;
}

export function registerPhoneTones(): void {
  hooks.characterLoaded.add('phone-tones', async (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) await loadTones(c).catch((e) => log.error(`Handy-Töne von Charakter ${c.characterId}`, e));
  });
  hooks.playerLeaving.add('phone-tones', (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) choices.delete(c.characterId);
  });
  onClient('smartphone_requestTones', [], (p) => {
    const c = characterOf(p);
    if (c) p.triggerEvent('smartphone_setTones', tonesPayload(c));
  });
  onClient(
    'smartphone_setTone',
    [arg.str(16, 1), arg.str(32, 1)] as const,
    async (p, kind, id) => {
      const c = characterOf(p);
      if (!c || (kind !== 'ringtone' && kind !== 'sms')) return;
      await setTone(c, kind, id).catch((e) => log.error('Handy-Ton nicht gespeichert', e));
      p.triggerEvent('smartphone_setTones', tonesPayload(c));
    },
    { cost: 2 },
  );
}

/** Für Tests */
export const resetTones = () => choices.clear();
