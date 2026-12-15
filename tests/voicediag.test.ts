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
    const hints = assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0, bridge: 'event=1 bag=1 rejected=0 ' }, c);
    expect(hints.some((h) => h.includes('kennt keinen Gesprächspartner'))).toBe(true);
    expect(hints.some((h) => h.includes('voice_useSendingRangeOnly'))).toBe(false); // Verdacht widerlegt (15.12.2026)
    const ok = sanitizeVoiceDiag({ pma: true, call: [1, 2], targets: [2], mumble: true, sendingRangeOnly: 'false', voiceEnabled: 1, micEnabled: 1 })!;
    expect(assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0, bridge: 'event=1 bag=1 rejected=0 ' }, ok, 1)).toEqual([]);
    expect(assessVoiceDiag({ pma: true, callSoll: 77, callPma: 77, radioSoll: 0, radioPma: 0, bridge: "x" }, { ...ok, targets: [] }, 1)).toContain('Gesprächspartner stehen nicht im Sprachziel.');
  });
  it('VOICEBRIDGE: Mumble 1 zählt als verbunden; Brücke ohne Empfang wird gemeldet', async () => {
    const { sanitizeVoiceDiag, assessVoiceDiag } = await import('../src/server/admin/commands/voicediag');
    const c = sanitizeVoiceDiag({ pma: true, mumble: 1, voiceEnabled: 1, micEnabled: 1 })!;
    expect(c.mumble).toBe(true);
    const h = assessVoiceDiag({ pma: true, callSoll: 0, callPma: 0, radioSoll: 0, radioPma: 0, bridge: '' }, c, 1);
    expect(h.some((x) => x.startsWith('Brücke:'))).toBe(true);
  });
  it('pma-Patch 10: Export islandvDiag liest nur', () => {
    const lua = readFileSync('resources/[islandv]/pma-voice/client/init/proximity.lua', 'utf8');
    const body = lua.slice(lua.indexOf("exports('islandvDiag'"), lua.indexOf('function addNearbyPlayers()'));
    expect(body).toContain('json.encode');
    expect(body).not.toMatch(/Mumble|TriggerServerEvent/);
  });
});

describe('VOICEBRIDGE 15.12.2026: Kanal zusätzlich über serverseitigen GlobalState', () => {
  it('setPlayerCall/-Radio setzen islandv:call:/radio:<Spieler> (nicht repliziert) und senden weiter das Event', async () => {
    const sets: unknown[][] = [];
    const events: unknown[][] = [];
    const g = globalThis as Record<string, unknown>;
    g.GetResourceState = () => 'started';
    g.GlobalState = { set: (...a: unknown[]) => sets.push(a), 'islandv:pmaBridge': 'event=0 bag=2 rejected=0 ' };
    g.emit = (...a: unknown[]) => events.push(a);
    const pma = await import('../src/server/voice/pma');
    pma.setPmaApi(undefined);
    pma.pmaApi()!.setPlayerCall(3, 77);
    pma.pmaApi()!.setPlayerRadio(3, 5);
    expect(sets[0]![0]).toBe('islandv:call:3');
    expect(String(sets[0]![1])).toMatch(/^77:\d+$/);
    expect(sets[0]![2]).toBe(false);
    expect(sets[1]![0]).toBe('islandv:radio:3');
    expect(events).toEqual([['islandv:pma:setPlayerCall', 3, 77], ['islandv:pma:setPlayerRadio', 3, 5]]);
    expect(pma.pmaBridgeStats()).toBe('event=0 bag=2 rejected=0 ');
    pma.setPmaApi(null);
  });
  it('pma-Patch 11: beide Wege führen in dieselbe Anwendung, Clients können GlobalState nicht schreiben', () => {
    const phone = readFileSync('resources/[islandv]/pma-voice/server/module/phone.lua', 'utf8');
    const radio = readFileSync('resources/[islandv]/pma-voice/server/module/radio.lua', 'utf8');
    expect(phone).toContain(`islandvApplyCall(tonumber(target), tonumber(channel), 'event')`);
    expect(phone).toContain(`key:match('^islandv:call:(%d+)$')`);
    expect(radio).toContain(`islandvApplyRadio(tonumber(target), tonumber(channel), 'event')`);
    expect(radio).toContain(`key:match('^islandv:radio:(%d+)$')`);
    expect(phone + radio).not.toMatch(/RegisterNetEvent\('islandv:/);
  });
});
