import { characterOf } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { type IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';

/**
 * VOICE 14.12.2026 – Funk- und Telefon-Effekt im Handy einstellbar (Einstellungen-App, Betreiberwunsch):
 * je Funk und Telefon: Effekt an/aus, Stärke (leicht/normal/stark), Lautstärke.
 *
 * Gespeichert je Account wie die übrigen Handy-Einstellungen (`account_setting`, Schlüssel `voice.fx`, Wert z. B.
 * „1,2,80,1,1,100“ – passt in VARCHAR(64), keine Migration nötig). Der Server prüft jeden Wert (Typ, Bereich) und
 * schickt den gültigen Stand an den Client (voice_fx), der ihn über pma-voice anwendet (client/modules/voice-fx.ts:
 * eigener Submix je Art über den pma-Export setEffectSubmix, Lautstärke über setRadioVolume/setCallVolume).
 * Die Einstellung wirkt nur beim Hören (eigener Client) – sie verändert nicht, wie andere einen selbst hören.
 */
const log = createLogger('voice');

export const FX_KEY = 'voice.fx';
/** Stärke: 1 = leicht, 2 = normal, 3 = stark */
export const FX_LEVEL_MIN = 1;
export const FX_LEVEL_MAX = 3;
/** Lautstärke in Prozent; unter 5 % wäre Funk/Telefon praktisch stumm („geht nicht“-Meldungen) */
export const FX_VOLUME_MIN = 5;
export const FX_VOLUME_MAX = 100;

export interface VoiceFxPart {
  fx: boolean;
  level: number;
  volume: number;
}
export interface VoiceFx {
  radio: VoiceFxPart;
  call: VoiceFxPart;
}

/** Standard (Festlegung 14.12.2026): Funk mit normalem Effekt, Telefon mit leichtem Effekt; laut wie bisher */
export const VOICE_FX_DEFAULT: Readonly<VoiceFx> = Object.freeze({
  radio: Object.freeze({ fx: true, level: 2, volume: 80 }),
  call: Object.freeze({ fx: true, level: 1, volume: 100 }),
});

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

function part(fx: unknown, level: unknown, volume: unknown, def: VoiceFxPart): VoiceFxPart {
  return {
    fx: fx === true || fx === 1 || fx === '1' ? true : fx === false || fx === 0 || fx === '0' ? false : def.fx,
    level: clampInt(level, FX_LEVEL_MIN, FX_LEVEL_MAX, def.level),
    volume: clampInt(volume, FX_VOLUME_MIN, FX_VOLUME_MAX, def.volume),
  };
}

/** Gespeicherten Wert lesen; fehlende/kaputte Teile fallen einzeln auf den Standard zurück */
export function decodeFx(value: string | null | undefined): VoiceFx {
  const v = String(value ?? '').split(',');
  return {
    radio: part(v[0], v[1], v[2], VOICE_FX_DEFAULT.radio),
    call: part(v[3], v[4], v[5], VOICE_FX_DEFAULT.call),
  };
}

export function encodeFx(s: VoiceFx): string {
  const p = (x: VoiceFxPart) => `${x.fx ? 1 : 0},${x.level},${x.volume}`;
  return `${p(s.radio)},${p(s.call)}`;
}

/** Werte des Clients prüfen (arg-Schema prüft Typ/Bereich schon; hier nochmals für direkte Aufrufe) */
export function normalizeFx(input: VoiceFx): VoiceFx {
  return {
    radio: part(input.radio.fx, input.radio.level, input.radio.volume, VOICE_FX_DEFAULT.radio),
    call: part(input.call.fx, input.call.level, input.call.volume, VOICE_FX_DEFAULT.call),
  };
}

/** geladene Einstellungen je Account (nur online) */
const cache = new Map<number, VoiceFx>();

export const fxOf = (accountId: number | null): VoiceFx => (accountId ? cache.get(accountId) : undefined) ?? decodeFx('');

function send(p: IvPlayer): void {
  p.triggerEvent('voice_fx', JSON.stringify(fxOf(p.accountId)));
}

export async function loadFx(accountId: number): Promise<VoiceFx> {
  const rows = await db()
    .query<{ value: string }>('SELECT `value` FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [accountId, FX_KEY])
    .catch((e) => {
      log.error('Voice-Einstellungen nicht geladen', e);
      return [];
    });
  const fx = decodeFx(rows[0]?.value);
  cache.set(accountId, fx);
  return fx;
}

export async function saveFx(p: IvPlayer, input: VoiceFx): Promise<VoiceFx> {
  const fx = normalizeFx(input);
  if (!p.accountId) return fx;
  cache.set(p.accountId, fx);
  send(p);
  await db()
    .execute('INSERT INTO `account_setting` (`account_id`, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [
      p.accountId,
      FX_KEY,
      encodeFx(fx),
    ])
    .catch((e) => log.error('Voice-Einstellungen nicht gespeichert', e));
  return fx;
}

export function registerVoiceFx(): void {
  hooks.characterLoaded.add('voiceFx', (p) => {
    if (!p.accountId) return;
    void loadFx(p.accountId).then(() => send(p));
  });
  hooks.playerLeaving.add('voiceFx', (p) => {
    if (p.accountId) cache.delete(p.accountId);
  });
  onClient('voice_requestFx', [], (p) => {
    if (characterOf(p)) send(p);
  });
  const level = arg.int(FX_LEVEL_MIN, FX_LEVEL_MAX);
  const volume = arg.int(FX_VOLUME_MIN, FX_VOLUME_MAX);
  onClient('voice_setFx', [arg.bool(), level, volume, arg.bool(), level, volume] as const, async (p, rFx, rLevel, rVol, cFx, cLevel, cVol) => {
    if (!characterOf(p)) return;
    await saveFx(p, { radio: { fx: rFx, level: rLevel, volume: rVol }, call: { fx: cFx, level: cLevel, volume: cVol } });
  });
}

/** Für Tests */
export function resetVoiceFx(): void {
  cache.clear();
}
