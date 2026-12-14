import { callRemote, onEvent, reportClientError } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * VOICE 14.12.2026 – Funk-/Telefon-Effekt und Lautstärke (Handy → Einstellungen; Server: server/voice/fx.ts).
 *
 * Umsetzung über pma-voice ohne Änderung an pma: pma erlaubt eigene Submixe (Export setEffectSubmix('radio'|'call', id))
 * und eigene Lautstärken (setRadioVolume/setCallVolume). Dieser Client legt je Art einen eigenen Submix mit dem
 * GTA-Funkfilter (RadioFx) an und stellt dessen Parameter nach der gewählten Stärke ein; „Effekt aus“ setzt den Submix
 * auf -1 (pma ruft dann MumbleSetSubmixForServerId(id, -1) = ohne Filter). Submixe lassen sich nicht löschen – deshalb
 * genau zwei, angelegt beim ersten Bedarf und danach nur umparametriert. pmas eigene Submixe bleiben unbenutzt.
 */
export interface FxPart {
  fx: boolean;
  level: number;
  volume: number;
}
export interface VoiceFx {
  radio: FxPart;
  call: FxPart;
}

/**
 * RadioFx-Parameter je Stärke (Festlegung 14.12.2026). Grundlage sind die von pma-voice dokumentierten Standardwerte
 * (freq_low 389, freq_hi 3248, rm_mix 0.16, o_freq_lo 348, o_freq_hi 4900 = „normal“ beim Funk). Leicht: breiteres
 * Band, kaum Verzerrung; stark: schmales Band, mehr Ringmodulation/Verzerrung. Telefon klingt sauberer als Funk.
 */
export const FX_PARAMS: Record<'radio' | 'call', Record<number, Record<string, number>>> = {
  radio: {
    1: { freq_low: 250, freq_hi: 4500, fudge: 0, rm_mod_freq: 0, rm_mix: 0.05, o_freq_lo: 200, o_freq_hi: 6000 },
    2: { freq_low: 389, freq_hi: 3248, fudge: 0, rm_mod_freq: 0, rm_mix: 0.16, o_freq_lo: 348, o_freq_hi: 4900 },
    3: { freq_low: 550, freq_hi: 2600, fudge: 0.5, rm_mod_freq: 0, rm_mix: 0.3, o_freq_lo: 500, o_freq_hi: 3300 },
  },
  call: {
    1: { freq_low: 200, freq_hi: 6000, fudge: 0, rm_mod_freq: 0, rm_mix: 0, o_freq_lo: 150, o_freq_hi: 8000 },
    2: { freq_low: 300, freq_hi: 3400, fudge: 0, rm_mod_freq: 0, rm_mix: 0.04, o_freq_lo: 280, o_freq_hi: 4200 },
    3: { freq_low: 450, freq_hi: 2800, fudge: 0.25, rm_mod_freq: 0, rm_mix: 0.12, o_freq_lo: 400, o_freq_hi: 3400 },
  },
};

const DEFAULT_FX: VoiceFx = { radio: { fx: true, level: 2, volume: 80 }, call: { fx: true, level: 1, volume: 100 } };

/** Paket des Servers lesen (der Server hat schon geprüft; hier nur gegen Fehlformen absichern) */
export function parseFx(json: unknown): VoiceFx {
  try {
    const d = JSON.parse(String(json)) as Partial<Record<'radio' | 'call', Partial<FxPart>>>;
    const part = (x: Partial<FxPart> | undefined, def: FxPart): FxPart => ({
      fx: typeof x?.fx === 'boolean' ? x.fx : def.fx,
      level: [1, 2, 3].includes(Number(x?.level)) ? Number(x!.level) : def.level,
      volume: Number.isFinite(Number(x?.volume)) ? Math.min(100, Math.max(0, Math.round(Number(x!.volume)))) : def.volume,
    });
    return { radio: part(d.radio, DEFAULT_FX.radio), call: part(d.call, DEFAULT_FX.call) };
  } catch {
    return { radio: { ...DEFAULT_FX.radio }, call: { ...DEFAULT_FX.call } };
  }
}

let current: VoiceFx | null = null;
const submix: Partial<Record<'radio' | 'call', number>> = {};

function ensureSubmix(kind: 'radio' | 'call'): number {
  const known = submix[kind];
  if (known !== undefined) return known;
  const id = CreateAudioSubmix(kind === 'radio' ? 'IslandV_Funk' : 'IslandV_Telefon');
  SetAudioSubmixEffectRadioFx(id, 0);
  SetAudioSubmixEffectParamInt(id, 0, GetHashKey('default'), 1);
  // beidseitig gleich laut (pma-Standard ist links betont)
  SetAudioSubmixOutputVolumes(id, 0, 1.0, 1.0, 0.0, 0.0, 1.0, 1.0);
  AddAudioSubmixOutput(id, 0);
  submix[kind] = id;
  return id;
}

function applyPart(api: Record<string, (...a: unknown[]) => unknown>, kind: 'radio' | 'call', part: FxPart): void {
  if (part.fx) {
    const id = ensureSubmix(kind);
    for (const [name, value] of Object.entries(FX_PARAMS[kind][part.level] ?? FX_PARAMS[kind][2]!)) {
      SetAudioSubmixEffectParamFloat(id, 0, GetHashKey(name), value);
    }
    api.setEffectSubmix!(kind, id);
  } else {
    api.setEffectSubmix!(kind, -1);
  }
  if (kind === 'radio') api.setRadioVolume!(part.volume);
  else api.setCallVolume!(part.volume);
}

/** Aktuelle Einstellung auf pma-voice anwenden (auch nach einem Neustart von pma-voice) */
export function configureVoiceFx(): void {
  if (!current || GetResourceState('pma-voice') !== 'started') return;
  const api = (globalThis as unknown as { exports?: Record<string, Record<string, (...a: unknown[]) => unknown> | undefined> }).exports?.['pma-voice'];
  if (!api) return;
  try {
    applyPart(api, 'radio', current.radio);
    applyPart(api, 'call', current.call);
  } catch (e) {
    reportClientError('voice fx', e);
  }
}

export function initVoiceFx(): void {
  onEvent('voice_fx', (json: string) => {
    current = parseFx(json);
    configureVoiceFx();
    callComponent('settings', 'setVoiceFx', [JSON.stringify(current)], true);
  });
  // Handy → Einstellungen
  onEvent('voice_requestFx', () => callRemote('voice_requestFx'));
  onEvent('voice_setFx', (rFx: unknown, rLevel: unknown, rVol: unknown, cFx: unknown, cLevel: unknown, cVol: unknown) =>
    callRemote('voice_setFx', Boolean(rFx), Math.trunc(Number(rLevel)), Math.trunc(Number(rVol)), Boolean(cFx), Math.trunc(Number(cLevel)), Math.trunc(Number(cVol))),
  );
}
