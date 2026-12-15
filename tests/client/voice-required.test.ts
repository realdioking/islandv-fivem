import { beforeEach, describe, expect, it, vi } from 'vitest';

/** VOICEREQ 15.12.2026: Voice-Chat/Mikrofon in den FiveM-Einstellungen aus → Hinweis + Steuerungssperre */
const profile: Record<number, number> = { 720: 1, 723: 1 };
const nui: unknown[] = [];
const handlers: Record<string, (...a: unknown[]) => unknown> = {};
Object.assign(globalThis, {
  GetProfileSetting: (id: number) => profile[id] ?? 1,
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
  onNet: (n: string, h: (...a: unknown[]) => unknown) => (handlers[n] = h),
  emit: () => undefined,
  GetCurrentResourceName: () => 'islandv',
});

describe('voice-required', () => {
  beforeEach(() => {
    profile[720] = 1;
    profile[723] = 1;
  });
  it('liest 720 (Voice-Chat) und 723 (Mikrofon); 0 = aus, sonst an', async () => {
    const R = await import('../../src/client/modules/voice-required');
    expect(R.readVoiceProfile(() => 1)).toEqual({ voice: true, mic: true });
    expect(R.readVoiceProfile((id) => (id === 720 ? 0 : 1))).toEqual({ voice: false, mic: true });
    expect(R.readVoiceProfile((id) => (id === 723 ? 0 : 1))).toEqual({ voice: true, mic: false });
    expect(R.readVoiceProfile(() => Number.NaN)).toEqual({ voice: true, mic: true });
  });
  it('aus → Overlay und voiceOff, Wechsel aktualisiert, an → weg', async () => {
    vi.resetModules();
    const R = await import('../../src/client/modules/voice-required');
    const { localPlayer } = await import('../../src/client/core/player-state');
    const calls = () => nui.map((m) => m as { target?: string; method?: string; args?: unknown[] });
    nui.length = 0;
    profile[720] = 0;
    R.checkVoiceProfile();
    expect(localPlayer.voiceOff).toBe(true);
    expect(calls().at(-1)).toMatchObject({ target: 'Hud', method: 'show', args: ['VoiceRequired', JSON.stringify({ voice: false, mic: true })] });
    R.checkVoiceProfile();
    expect(nui).toHaveLength(1); // unverändert: nichts senden
    profile[723] = 0;
    R.checkVoiceProfile();
    expect(calls().at(-1)).toMatchObject({ target: 'VoiceRequired', method: 'setState', args: [false, false] });
    profile[720] = 1;
    profile[723] = 1;
    R.checkVoiceProfile();
    expect(localPlayer.voiceOff).toBe(false);
    expect(calls().at(-1)).toMatchObject({ target: 'Hud', method: 'remove', args: ['VoiceRequired'] });
  });
  it('Steuerungssperre und HUD-Registrierung', async () => {
    const { readFileSync } = await import('node:fs');
    const ctl = readFileSync('src/client/modules/controls.ts', 'utf8');
    expect(ctl).toContain('p.training || p.voiceOff || blockingWindow) {');
    expect(ctl).toContain('if (p.voiceOff) off(0, 24, 140, 141, 142, 257, 263);');
    expect(readFileSync('ui/src/components/hud/Hud.vue', 'utf8')).toMatch(/\n {8}VoiceRequired,\n/);
    expect(readFileSync('src/client/main.ts', 'utf8')).toContain('initVoiceRequired();');
  });
});
