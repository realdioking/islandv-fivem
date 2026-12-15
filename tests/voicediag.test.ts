import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb, GetConvarInt: (_n: string, fb: number) => fb, on: () => undefined, onNet: () => undefined });

/** VOICEDIAG 15.12.2026: /voicediag – Bericht prüfen und auswerten */
describe('/voicediag', () => {
  it('Client-Bericht wird auf bekannte Felder begrenzt', async () => {
    const { sanitizeVoiceDiag } = await import('../src/server/admin/commands/voicediag');
    expect(sanitizeVoiceDiag(null)).toBeNull();
    const r = sanitizeVoiceDiag({ pma: true, call: [1, 2, 'x', -3, 4.5], radio: 'nein', mumble: true, nativeAudio: 'true'.repeat(30), evil: 1 })!;
    expect(r.call).toEqual([1, 2]);
    expect(r.radio).toEqual([]);
    expect(r.nativeAudio.length).toBe(40);
    expect('evil' in r).toBe(false);
  });
  it('wertet Gespräch ohne pma-Partner und sendingRangeOnly aus', async () => {
    const { sanitizeVoiceDiag, assessVoiceDiag } = await import('../src/server/admin/commands/voicediag');
    const c = sanitizeVoiceDiag({ pma: true, call: [], radio: [], targets: [], mumble: true, sendingRangeOnly: 'true', voiceEnabled: 1, micEnabled: 1 })!;
    const hints = assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0 }, c);
    expect(hints.some((h) => h.includes('kennt keinen Gesprächspartner'))).toBe(true);
    expect(hints.some((h) => h.includes('voice_useSendingRangeOnly'))).toBe(true);
    const ok = sanitizeVoiceDiag({ pma: true, call: [1, 2], targets: [2], mumble: true, sendingRangeOnly: 'false', voiceEnabled: 1, micEnabled: 1 })!;
    expect(assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0 }, ok, 1)).toEqual([]);
    expect(assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0 }, { ...ok, targets: [] }, 1)).toContain('Gesprächspartner stehen nicht im Sprachziel.');
  });
  it('pma-Patch 10: Export islandvDiag liest nur', () => {
    const lua = readFileSync('resources/[islandv]/pma-voice/client/init/proximity.lua', 'utf8');
    const body = lua.slice(lua.indexOf("exports('islandvDiag'"), lua.indexOf('function addNearbyPlayers()'));
    expect(body).toContain('json.encode');
    expect(body).not.toMatch(/Mumble|TriggerServerEvent/);
  });
});
