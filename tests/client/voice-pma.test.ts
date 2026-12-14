import { beforeAll, describe, expect, it, vi } from 'vitest';

/** VOICE 14.12.2026 – Client-Seite des pma-voice-Unterbaus (Funk-Absicht, Effekt-Submix über pma-Exporte). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const pmaCalls: { fn: string; args: unknown[] }[] = [];
const params: { id: number; name: string; value: number }[] = [];
const nui: { target: string; method: string; args: unknown[] }[] = [];
let submixes = 0;
const pmaExports = new Proxy(
  {},
  { get: (_t, fn: string) => (...args: unknown[]) => pmaCalls.push({ fn, args }) },
);
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  on: () => undefined,
  emitNet: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  AddStateBagChangeHandler: () => undefined,
  LocalPlayer: { state: {} },
  SendNuiMessage: (json: string) => {
    const m = JSON.parse(json) as { type: string; target: string; method: string; args: unknown[] };
    if (m.type === 'call') nui.push(m);
  },
  GetResourceState: (r: string) => (r === 'pma-voice' ? 'started' : 'missing'),
  exports: { 'pma-voice': pmaExports },
  GetHashKey: (s: string) => s.length,
  CreateAudioSubmix: () => ++submixes + 10,
  SetAudioSubmixEffectRadioFx: () => undefined,
  SetAudioSubmixEffectParamInt: () => undefined,
  SetAudioSubmixEffectParamFloat: (id: number, _slot: number, name: number, value: number) => params.push({ id, name: String(name), value }),
  SetAudioSubmixOutputVolumes: () => undefined,
  AddAudioSubmixOutput: () => undefined,
});
let V: typeof import('../../src/client/modules/voice');
let F: typeof import('../../src/client/modules/voice-fx');
beforeAll(async () => {
  V = await import('../../src/client/modules/voice');
  F = await import('../../src/client/modules/voice-fx');
  F.initVoiceFx();
});
const fire = async (name: string, ...args: unknown[]) => {
  for (const h of handlers.get(name) ?? []) await h(...args);
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

describe('Funk-Absicht für pma-voice', () => {
  it('PTT nur im PTT-Modus mit gedrückter Taste; Dauerfunk nur im Dauerbetrieb', () => {
    expect(V.radioIntent({ funkKanal: 5, funkPushToTalk: true, funkPressPushToTalk: true })).toEqual({ ptt: true, stay: false });
    expect(V.radioIntent({ funkKanal: 5, funkPushToTalk: true, funkPressPushToTalk: false })).toEqual({ ptt: false, stay: false });
    // im Dauerfunk gedrückt: kein pma-PTT (sonst Mikrofon dauerhaft offen)
    expect(V.radioIntent({ funkKanal: 5, funkStayOnline: true, funkPressPushToTalk: true })).toEqual({ ptt: false, stay: true });
    expect(V.radioIntent({ funkKanal: 0, funkStayOnline: true })).toEqual({ ptt: false, stay: true });
  });
  it('ohne Kanal, tot, stumm oder /spy: weder PTT noch Dauerfunk', () => {
    const on = { funkPushToTalk: true, funkPressPushToTalk: true, funkStayOnline: true };
    for (const extra of [{ funkKanal: -1 }, {}, { funkKanal: 5, dead: true }, { funkKanal: 5, voiceMuted: true }, { funkKanal: 5, spy: true }]) {
      expect(V.radioIntent({ ...on, ...extra })).toEqual({ ptt: false, stay: false });
    }
  });
  it('Gesamtprüfung 13.12.2026 (Perf.): Dauerfunk nur bei Wechsel, nach pma-Rücksetzung oder als 60-s-Sicherheitsnetz melden', () => {
    expect(V.STAY_REFRESH_MS).toBe(60_000);
    expect(V.shouldSendStay(true, false, 0, 1000, false)).toBe(true); // Einschalten
    expect(V.shouldSendStay(false, true, 0, 1000, false)).toBe(true); // Ausschalten
    expect(V.shouldSendStay(true, true, 1000, 6000, false)).toBe(false); // früher alle 5 s erneut
    expect(V.shouldSendStay(true, true, 1000, 59_000, false)).toBe(false);
    expect(V.shouldSendStay(true, true, 1000, 61_000, false)).toBe(true); // Sicherheitsnetz
    expect(V.shouldSendStay(true, true, 1000, 2000, true)).toBe(true); // eigener Kanalbeitritt / mumbleConnected
    expect(V.shouldSendStay(false, false, 0, 99_999, true)).toBe(false); // ohne Dauerfunk nichts zu melden
  });
  it('Gesamtprüfung 13.12.2026: hört auf pma-voice:syncRadioData (eigener Kanalbeitritt) und mumbleConnected', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/client/modules/voice.ts', 'utf8');
    expect(src).toMatch(/onEvent\('pma-voice:syncRadioData', \(\) => \{\s*stayResend = true;/);
    expect(src).toMatch(/on\('mumbleConnected', \(\) => \{\s*stayResend = true;/);
  });
  it('HUD-Stufen der Reichweiten wie stats_voiceRange', () => {
    expect(V.RANGE_LEVEL).toEqual({ Flüstern: 1, Normal: 2, Schreien: 3, Megafon: 4 });
  });
});

describe('Effekt und Lautstärke über pma-voice-Exporte', () => {
  it('voice_fx: eigener Submix je Art, Parameter nach Stärke, Lautstärke über setRadioVolume/setCallVolume', async () => {
    await fire('voice_fx', JSON.stringify({ radio: { fx: true, level: 3, volume: 40 }, call: { fx: false, level: 1, volume: 90 } }));
    const fx = pmaCalls.filter((c) => c.fn === 'setEffectSubmix').map((c) => c.args);
    expect(fx).toEqual([['radio', 11], ['call', -1]]);
    expect(pmaCalls.find((c) => c.fn === 'setRadioVolume')!.args).toEqual([40]);
    expect(pmaCalls.find((c) => c.fn === 'setCallVolume')!.args).toEqual([90]);
    const freq = params.filter((p) => p.id === 11 && p.name === String('freq_low'.length)).map((p) => p.value);
    expect(freq).toContain(F.FX_PARAMS.radio[3]!.freq_low);
    // Handy-Einstellungen bekommen den Stand
    expect(nui.some((m) => m.target === 'settings' && m.method === 'setVoiceFx')).toBe(true);
  });
  it('Submix wird nur einmal angelegt und danach nur umparametriert', async () => {
    pmaCalls.length = 0;
    await fire('voice_fx', JSON.stringify({ radio: { fx: true, level: 1, volume: 80 }, call: { fx: true, level: 2, volume: 100 } }));
    await fire('voice_fx', JSON.stringify({ radio: { fx: true, level: 2, volume: 80 }, call: { fx: true, level: 3, volume: 100 } }));
    expect(submixes).toBe(2);
    expect(pmaCalls.filter((c) => c.fn === 'setEffectSubmix').map((c) => c.args)).toEqual([['radio', 11], ['call', 12], ['radio', 11], ['call', 12]]);
  });
  it('kaputtes Paket → Standard statt Fehler', () => {
    expect(F.parseFx('{kaputt')).toEqual({ radio: { fx: true, level: 2, volume: 80 }, call: { fx: true, level: 1, volume: 100 } });
    expect(F.parseFx(JSON.stringify({ radio: { fx: 'ja', level: 9, volume: 500 } })).radio).toEqual({ fx: true, level: 2, volume: 100 });
  });
});

describe('VOICESEC 14.12.2026: Dauerfunk-/Lautsprecher-Ziele über pma-Export statt eigener Mumble-Sprachziele', () => {
  it('extraVoiceTargets: Dauerfunk nimmt die Kanalmitglieder, Lautsprecher Umstehende und Partner, nie sich selbst', () => {
    expect([...V.extraVoiceTargets(1, true, [1, 2, 3], [4], [5])].sort()).toEqual([2, 3, 4, 5]);
    expect([...V.extraVoiceTargets(1, false, [1, 2, 3], [4], [])]).toEqual([4]); // ohne Dauerfunk keine Mitglieder (PTT führt pma)
    expect([...V.extraVoiceTargets(1, false, [], [], [1])]).toEqual([]);
  });

  it('voice.ts setzt keine Mumble-Sprachziele mehr selbst (nur pma, gepatcht: Spieler-Ziele, keine Kanäle)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/client/modules/voice.ts', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/MumbleAddVoiceTarget|MumbleClearVoiceTarget|MumbleAddVoiceChannelListen|MumbleSetVoiceTarget/);
    expect(src).toMatch(/pmaCall\('setExtraVoiceTargets', \[\.\.\.targets\]\)/);
  });

  it('Lautsprecher-Liste vom Server → setExtraVoiceTargets nur bei Änderung', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    Object.assign(globalThis, {
      PlayerId: () => 0,
      GetPlayerServerId: (pl: number) => (pl === 0 ? 1 : pl),
      PlayerPedId: () => 1,
      GetPlayerPed: (pl: number) => pl,
      GetEntityCoords: () => [0, 0, 0],
      GetActivePlayers: () => [0],
      Player: () => ({ state: {} }),
      MumbleSetVolumeOverrideByServerId: () => undefined,
      MumbleGetTalkerProximity: () => 9,
      MumbleSetAudioOutputDistance: () => undefined,
      GetGameTimer: () => 0,
      ExecuteCommand: () => undefined,
      TriggerServerEvent: () => undefined,
      IsPauseMenuActive: () => false,
    });
    try {
      V.initVoice();
      pmaCalls.length = 0;
      const extra = () => pmaCalls.filter((c) => c.fn === 'setExtraVoiceTargets').map((c) => c.args[0]);
      await fire('voice_speakerListeners', JSON.stringify([5, 6, 1]));
      expect(extra()).toEqual([[5, 6]]);
      await fire('voice_speakerListeners', JSON.stringify([6, 5]));
      expect(extra()).toHaveLength(1); // unverändert → kein erneuter Export-Aufruf
      await fire('voice_speakerListeners', JSON.stringify([]));
      expect(extra()).toEqual([[5, 6], []]);
      // keine direkten Mumble-Ziele mehr: die Natives sind hier gar nicht definiert (würde werfen)
      expect((globalThis as Record<string, unknown>).MumbleAddVoiceTargetPlayerByServerId).toBeUndefined();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
