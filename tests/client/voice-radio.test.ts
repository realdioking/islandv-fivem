import { beforeAll, describe, expect, it } from 'vitest';

/** Funk-PTT ohne Warten auf die Server-Sprecherliste (13.12.2026) */
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  AddStateBagChangeHandler: () => undefined,
  LocalPlayer: { state: {} },
});
let V: typeof import('../../src/client/modules/voice');
beforeAll(async () => {
  V = await import('../../src/client/modules/voice');
});

describe('Funk senden (lokaler Zustand)', () => {
  it('PTT gedrückt oder Dauerbetrieb im Kanal → senden, sofort und ohne Serverliste', () => {
    expect(V.sendingOnRadio({ funkKanal: 5, funkPressPushToTalk: true })).toBe(true);
    expect(V.sendingOnRadio({ funkKanal: 5, funkStayOnline: true })).toBe(true);
  });
  it('losgelassen, ohne Kanal oder tot → nicht senden (auch wenn die Serverliste noch nachhinkt)', () => {
    expect(V.sendingOnRadio({ funkKanal: 5, funkPressPushToTalk: false, funkStayOnline: false })).toBe(false);
    expect(V.sendingOnRadio({ funkKanal: -1, funkPressPushToTalk: true })).toBe(false);
    expect(V.sendingOnRadio({ funkPressPushToTalk: true })).toBe(false);
    expect(V.sendingOnRadio({ funkKanal: 5, funkStayOnline: true, dead: true })).toBe(false);
  });
  it('Kanal 0 zählt wie auf dem Server als Kanal', () => {
    expect(V.sendingOnRadio({ funkKanal: 0, funkPressPushToTalk: true })).toBe(true);
  });
});

describe('Megafon (Betreiberwunsch 13.12.2026)', () => {
  it('Megafon 63 m, übrige Reichweiten unverändert', () => {
    expect(V.rangeOf('Megafon')).toBe(63);
    expect([V.rangeOf('Flüstern'), V.rangeOf('Normal'), V.rangeOf('Schreien')]).toEqual([3, 9, 27]);
  });
  it('VOICEFIX 15.12.2026: kein Client-Code überschreibt die von pma-voice verbotenen Mumble-Natives (Hördistanz brach Funk/Telefon)', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk('src/client');
    const banned = /\b(MumbleSetAudioOutputDistance|MumbleSetAudioInputDistance|MumbleSetTalkerProximity|NetworkSetTalkerProximity|NetworkSetVoiceActive)\s*\(/;
    const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const f of files) expect(code(readFileSync(f, 'utf8')), f).not.toMatch(banned);
    expect('OUTPUT_DISTANCE' in V).toBe(false);
  });
});

describe('voice_radio → Funk-HUD (13.12.2026)', () => {
  it('Mitglieder/Sendende fürs Sprachziel, Sprecher und Halte-/Ausblendzeit unverändert an die UI', () => {
    const sp = [{ id: 4, name: 'SWAT_FALKE', talking: false, color: '#000000', special: true, leader: false, stay: false }];
    const r = V.parseRadio(JSON.stringify({ members: [4, '7'], talking: [4], channel: 200, speakers: sp, hud: { hold: 800, fade: 300 } }));
    expect(r.radio).toEqual({ members: [4, 7], talking: [4] });
    expect(JSON.parse(r.hud)).toEqual({ speakers: sp, hud: { hold: 800, fade: 300 } });
  });
  it('kaputtes Paket: leerer Stand statt Fehler', () => {
    const r = V.parseRadio('{kaputt');
    expect(r.radio).toEqual({ members: [], talking: [] });
    expect(JSON.parse(r.hud)).toEqual({ speakers: [], hud: {} });
    expect(JSON.parse(V.parseRadio(JSON.stringify({ members: [1], hud: 5 })).hud)).toEqual({ speakers: [], hud: {} });
  });
});

describe('FUNKWECHSEL 15.12.2026: Funk-Fenster Standard P2T, Modus laut Server', () => {
  it('Standard ist Push-to-Talk (Bestand: Dauerfunk „D“)', async () => {
    const { localPlayer: player } = await import('../../src/client/core/player-state');
    expect(player.hasPushToTalk).toBe(true);
  });
  it('im Kanal gilt der vom Server gemeldete Modus, ohne Kanal oder ohne Angabe der eigene Merker', () => {
    expect(V.funkWindowPtt(101, false, true)).toBe(false);
    expect(V.funkWindowPtt(101, true, false)).toBe(true);
    expect(V.funkWindowPtt(0, false, true)).toBe(false); // Kanal 0 ist ein Kanal
    expect(V.funkWindowPtt(-1, false, true)).toBe(true);
    expect(V.funkWindowPtt(101, undefined, true)).toBe(true);
    expect(V.funkWindowPtt(101, 'false', true)).toBe(true);
  });
});

describe('SNAKE 15.12.2026: Funk-Pfeiltasten bei offenem Handy', () => {
  it('gesperrt bei offenem Handy (Ringle/Apps) oder NativeUI-Menü, sonst frei', () => {
    expect(V.funkArrowsBlocked('Smartphone', false)).toBe(true);
    expect(V.funkArrowsBlocked('', true)).toBe(true);
    expect(V.funkArrowsBlocked('', false)).toBe(false);
    expect(V.funkArrowsBlocked('Inventory', false)).toBe(false);
  });
});
