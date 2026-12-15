import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** VOICE 14.12.2026 – Unterbau pma-voice: Funk/Telefon über Export-Mocks, Mute serverseitig, Spy, Effekt-Einstellungen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const mumbleMuted = new Map<number, boolean>();
/** State-Bags je Spieler (pma setzt radioChannel/callChannel serverseitig) */
const bags = new Map<string, Record<string, unknown>>();
const bag = (src: unknown) => {
  const k = String(src);
  if (!bags.has(k)) bags.set(k, {});
  return bags.get(k)!;
};
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  MumbleSetPlayerMuted: (src: number, m: boolean) => mumbleMuted.set(src, m),
  MumbleIsPlayerMuted: (src: number) => mumbleMuted.get(src) === true,
  ClearPedTasks: () => undefined,
  FreezeEntityPosition: () => undefined,
  CancelEvent: () => undefined,
  Player: (src: unknown) => {
    const b = bag(src);
    return {
      state: new Proxy(b, {
        get: (t, k) => (k === 'set' ? (key: string, v: unknown) => (t[key] = v) : t[k as string]),
      }),
    };
  },
  source: 0,
});
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let stored: string | null = null;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('account_setting') && stored !== null) return [{ value: stored } as unknown as T];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

/** pma-voice-Exporte als Mock */
const pmaCalls: { fn: string; args: unknown[] }[] = [];
const checks = new Map<number, (src: number) => boolean>();
const pmaMock = {
  setPlayerRadio: (src: number, ch: number) => {
    pmaCalls.push({ fn: 'setPlayerRadio', args: [src, ch] });
    const check = checks.get(ch);
    bag(src).radioChannel = ch !== 0 && check && !check(src) ? 0 : ch;
  },
  setPlayerCall: (src: number, ch: number) => {
    pmaCalls.push({ fn: 'setPlayerCall', args: [src, ch] });
    bag(src).callChannel = ch;
  },
  addChannelCheck: (ch: number, cb: (src: number) => boolean) => {
    pmaCalls.push({ fn: 'addChannelCheck', args: [ch] });
    checks.set(ch, cb);
  },
};
const callsOf = (fn: string) => pmaCalls.filter((c) => c.fn === fn).map((c) => c.args);

type Ch = import('../src/server/character/character').Character;
let Vo: typeof import('../src/server/voice/index');
let Pma: typeof import('../src/server/voice/pma');
let Mute: typeof import('../src/server/voice/mute');
let Fx: typeof import('../src/server/voice/fx');
let phone: typeof import('../src/server/phone/calls');
let hooks: typeof import('../src/server/core/hooks').hooks;
let guard: typeof import('../src/server/core/statebag-guard');
let registry: typeof import('../src/server/chat/registry');
let a: Ch;
let b: Ch;
let c3: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 22, name: 'Funkgerät', weight: 0.2 }, { itemID: 4, name: 'Handy', weight: 0.2 }]);
  Vo = await import('../src/server/voice/index');
  Pma = await import('../src/server/voice/pma');
  Mute = await import('../src/server/voice/mute');
  Fx = await import('../src/server/voice/fx');
  phone = await import('../src/server/phone/calls');
  hooks = (await import('../src/server/core/hooks')).hooks;
  guard = await import('../src/server/core/statebag-guard');
  registry = await import('../src/server/chat/registry');
  Vo.registerVoice();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 1);
  b = mk(2, 1);
  c3 = mk(3, 20);
});

let now = 1_000_000;
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  pmaCalls.length = 0;
  checks.clear();
  mumbleMuted.clear();
  bags.clear();
  stored = null;
  Vo.resetVoiceSync();
  Pma.setPmaApi(pmaMock);
  let n = 0;
  Pma.setCallChannelRandom(() => 1000 + ++n * 7);
  now = 1_000_000;
  Mute.setMuteClock(() => now);
  phone.resetCalls();
  for (const c of [a, b, c3]) {
    c.inv.removeItems();
    c.inv.addItem(22);
    c.duty = false;
    c.player.setShared('funkKanal', -1);
    c.player.setShared('funkPushToTalk', false);
    c.player.setShared('funkStayOnline', false);
    c.player.setShared('funkPressPushToTalk', false);
    c.player.setShared('dead', false);
    c.player.setShared('spy', false);
  }
});

describe('Funk über pma-voice (setPlayerRadio, addChannelCheck)', () => {
  it('Beitritt setzt den pma-Kanal (Kanal + 1), Kanal 0 bleibt nutzbar, Verlassen setzt 0', async () => {
    await fire('funk_setFunkKanal', 1, 77, true);
    expect(callsOf('setPlayerRadio')).toEqual([[1, 78]]);
    expect(callsOf('addChannelCheck')).toEqual([[78]]);
    await fire('funk_setFunkKanal', 2, 77, false);
    expect(callsOf('addChannelCheck')).toEqual([[78]]); // je Kanal nur einmal
    await fire('funk_setFunkOffline', 1);
    expect(callsOf('setPlayerRadio').at(-1)).toEqual([1, 0]);
    await fire('funk_setFunkKanal', 3, 0, true);
    expect(callsOf('setPlayerRadio').at(-1)).toEqual([3, 1]);
  });

  it('Kanalprüfung: nur wem der Server genau diesen Kanal zugewiesen hat (Fremdbeitritt per pma-Event abgelehnt)', async () => {
    await fire('funk_setFunkKanal', 1, 1005, true); // Fraktionskanal SAMD
    const check = checks.get(1006)!;
    expect(check(1)).toBe(true);
    expect(check(3)).toBe(false); // Fraktion 20 – vom Server nie zugewiesen
    expect(check(99)).toBe(false); // unbekannter Spieler
  });

  it('Abgleich: wählt ein Client selbst einen pma-Kanal, setzt der Server ihn zurück (Net-Event und Sekundentakt)', async () => {
    await fire('funk_setFunkKanal', 1, 200, true);
    pmaCalls.length = 0;
    bag(3).radioChannel = 201; // c3 hat sich per pma-voice:setPlayerRadio eingeschlichen (ohne Prüfung)
    await fire('pma-voice:setPlayerRadio', 3, 201);
    vi.advanceTimersByTime(1);
    expect(callsOf('setPlayerRadio')).toContainEqual([3, 0]);
    expect(bag(3).radioChannel).toBe(0);
    // Takt: Abweichung ohne Event (z. B. pma-Neustart) wird ebenfalls behoben
    bag(1).radioChannel = 0;
    pmaCalls.length = 0;
    Vo.syncVoice();
    expect(callsOf('setPlayerRadio')).toContainEqual([1, 201]);
  });

  it('Wechsel PTT ↔ Dauerfunk löst ein hängendes PTT (pma würde sonst dauerhaft funken)', async () => {
    await fire('funk_setFunkKanal', 1, 200, false); // Dauerfunk
    await fire('funk_activateFunk', 1); // im Dauerfunk gedrückt, nie losgelassen
    expect(a.player.serverShared('funkPressPushToTalk')).toBe(true);
    await fire('funk_changePushToTalk', 1);
    expect(a.player.serverShared('funkPushToTalk')).toBe(true);
    expect(a.player.serverShared('funkPressPushToTalk')).toBe(false);
  });

  it('Gesamtprüfung 13.12.2026 (Perf.): syncVoice holt die pma-Exporte einmal je Takt, Mitgliederliste vollständig', async () => {
    await fire('funk_setFunkKanal', 1, 300, true);
    await fire('funk_setFunkKanal', 2, 300, true);
    let stateCalls = 0;
    Object.assign(g, {
      GetResourceState: (r: string) => (stateCalls++, r === 'pma-voice' ? 'started' : 'missing'),
      exports: { 'pma-voice': pmaMock },
    });
    try {
      Pma.setPmaApi(undefined); // echter Weg über GetResourceState/exports
      Vo.syncVoice();
      expect(stateCalls).toBe(1); // vorher einmal je Spieler (3)
      const radio = to(1, 'voice_radio').at(-1)!;
      expect((JSON.parse(String(radio.args[0])) as { members: number[] }).members).toEqual([1, 2]);
    } finally {
      delete g.GetResourceState;
      delete g.exports;
      Pma.setPmaApi(pmaMock);
    }
  });

  it('ohne pma-voice (nicht gestartet) passiert nichts', async () => {
    Pma.setPmaApi(null);
    await fire('funk_setFunkKanal', 1, 77, true);
    Vo.syncVoice();
    expect(pmaCalls).toEqual([]);
  });
});

describe('Telefon über pma-voice (setPlayerCall)', () => {
  it('1:1: beide in denselben zufälligen Call-Channel, Auflegen setzt beide auf 0', () => {
    a.inv.addItem(4);
    b.inv.addItem(4);
    a.phoneNumber = 11111;
    b.phoneNumber = 22222;
    phone.startCall(a.player, a, 22222);
    expect(callsOf('setPlayerCall')).toEqual([]);
    phone.acceptCall(b);
    const set = callsOf('setPlayerCall');
    expect(set).toHaveLength(2);
    expect(new Set(set.map((x) => x[0]))).toEqual(new Set([1, 2]));
    expect(set[0]![1]).toBe(set[1]![1]);
    expect(Number(set[0]![1])).toBeGreaterThan(0);
    phone.endCall(a);
    expect(callsOf('setPlayerCall').slice(2)).toEqual(expect.arrayContaining([[1, 0], [2, 0]]));
  });

  it('Gruppe: gemeinsamer Kanal, Ausscheidende verlassen ihn, leere Liste beendet', () => {
    Pma.setCallGroup('g:5', [1, 2, 3]);
    const ch = Pma.callChannelOf('g:5')!;
    expect(callsOf('setPlayerCall')).toEqual([[1, ch], [2, ch], [3, ch]]);
    pmaCalls.length = 0;
    Pma.setCallGroup('g:5', [1, 2]);
    expect(callsOf('setPlayerCall')).toEqual([[3, 0]]);
    pmaCalls.length = 0;
    Pma.setCallGroup('g:5', []);
    expect(callsOf('setPlayerCall')).toEqual([[1, 0], [2, 0]]);
    expect(Pma.callChannelOf('g:5')).toBeUndefined();
  });

  it('Mithören verhindert: fremder Call-Channel per pma-Event wird sofort zurückgesetzt', async () => {
    Pma.setCallGroup('c:1-2', [1, 2]);
    const ch = Pma.callChannelOf('c:1-2')!;
    pmaCalls.length = 0;
    bag(3).callChannel = ch; // c3 tritt per pma-voice:setPlayerCall bei
    await fire('pma-voice:setPlayerCall', 3, ch);
    vi.advanceTimersByTime(1);
    expect(callsOf('setPlayerCall')).toEqual([[3, 0]]);
    expect(Pma.expectedCallOf(1)).toBe(ch);
  });
});

describe('Mute (serverseitig erzwungen)', () => {
  it('Taste/Event schaltet um: Mumble-Mute, State-Bag, HUD-Event; Sperre gegen Prellen', async () => {
    await fire('voice_toggleMute', 1);
    expect(mumbleMuted.get(1)).toBe(true);
    expect(a.player.serverShared('voiceMuted')).toBe(true);
    expect(to(1, 'stats_voiceMuted').at(-1)!.args).toEqual([true]);
    await fire('voice_toggleMute', 1); // sofort erneut → ignoriert
    expect(mumbleMuted.get(1)).toBe(true);
    now += Mute.MUTE_TOGGLE_COOLDOWN_MS;
    await fire('voice_toggleMute', 1);
    expect(mumbleMuted.get(1)).toBe(false);
    expect(to(1, 'stats_voiceMuted').at(-1)!.args).toEqual([false]);
  });

  it('/mute schaltet ebenfalls um und steht in /befehle (Allgemein)', async () => {
    const h = registry.commandHandler('/mute')!;
    await h({ p: b.player, c: b, message: '/mute', words: ['/mute'], check: ['/mute'] } as never);
    expect(mumbleMuted.get(2)).toBe(true);
    expect(registry.commandMeta('/mute')?.group).toBe('Allgemein');
  });

  it('Client kann sich nicht selbst entstummen: State-Bag-Änderung wird verworfen, Mumble-Mute bleibt', () => {
    Mute.setSelfMuted(a.player, true);
    expect(guard.checkStateBagChange('player:1', 'voiceMuted', false)).toEqual({ src: '1', restore: true });
    // auch ohne Server-Zustand (nie gesetzt) ist der Schlüssel geschützt
    expect(guard.PROTECTED_KEYS.has('voiceMuted')).toBe(true);
    mumbleMuted.set(1, false); // z. B. nach Voice-Reconnect verloren
    Vo.syncVoice();
    expect(mumbleMuted.get(1)).toBe(true);
  });

  it('übersteht Reichweitenwechsel, Funk-HUD zeigt Stumme nicht als sendend, Relog setzt zurück', async () => {
    Mute.setSelfMuted(a.player, true);
    const { setVoiceRange } = await import('../src/server/keypress/voice');
    setVoiceRange(a.player, 'Schreien');
    Vo.syncVoice();
    expect(mumbleMuted.get(1)).toBe(true);
    await fire('funk_setFunkKanal', 1, 300, false); // Dauerfunk
    await fire('funk_setFunkKanal', 2, 300, false);
    Vo.syncVoice();
    const r = JSON.parse(String(to(2, 'voice_radio').at(-1)!.args[0])) as { talking: number[] };
    expect(r.talking).toEqual([2]);
    await hooks.characterLoaded.run(a.player);
    expect(Mute.isSelfMuted(a.player)).toBe(false);
    expect(mumbleMuted.get(1)).toBe(false);
    expect(to(1, 'stats_voiceMuted').at(-1)!.args).toEqual([false]);
  });

  it('/spy: unsichtbare Admins sind serverseitig stumm, sichtbar wieder frei', () => {
    c3.player.setShared('spy', true);
    Vo.syncVoice();
    expect(mumbleMuted.get(3)).toBe(true);
    c3.player.setShared('spy', false);
    Vo.syncVoice();
    expect(mumbleMuted.get(3)).toBe(false);
  });

  it('Tote bleiben stumm, auch wenn der eigene Mute aufgehoben wird', () => {
    b.player.setShared('dead', true);
    Mute.setSelfMuted(b.player, true);
    Mute.setSelfMuted(b.player, false);
    expect(mumbleMuted.get(2)).toBe(true);
  });
});

describe('Effekt-Einstellungen (Handy)', () => {
  it('Standard, Kodierung und Rückfall je Feld', () => {
    expect(Fx.decodeFx(null)).toEqual(Fx.VOICE_FX_DEFAULT);
    const s = { radio: { fx: false, level: 3, volume: 55 }, call: { fx: true, level: 2, volume: 70 } };
    expect(Fx.encodeFx(s)).toBe('0,3,55,1,2,70');
    expect(Fx.decodeFx('0,3,55,1,2,70')).toEqual(s);
    expect(Fx.encodeFx(s).length).toBeLessThanOrEqual(64); // account_setting.value VARCHAR(64)
    expect(Fx.decodeFx('x,9,-5,1,0,500')).toEqual({ radio: { fx: true, level: 3, volume: Fx.FX_VOLUME_MIN }, call: { fx: true, level: 1, volume: 100 } });
    expect(Fx.FX_KEY.length).toBeLessThanOrEqual(32);
  });

  it('voice_setFx: gültige Werte werden gespeichert (parametrisiert) und an den Client geschickt', async () => {
    await fire('voice_setFx', 1, false, 3, 40, true, 1, 90);
    const ins = executed.find((e) => e.sql.includes('INSERT INTO `account_setting`'))!;
    expect(ins.params).toEqual([10, 'voice.fx', '0,3,40,1,1,90']);
    const sent = JSON.parse(String(to(1, 'voice_fx').at(-1)!.args[0])) as unknown;
    expect(sent).toEqual({ radio: { fx: false, level: 3, volume: 40 }, call: { fx: true, level: 1, volume: 90 } });
  });

  it('ungültige Werte (Stärke 4, Lautstärke 0/101, kein Bool) werden verworfen', async () => {
    await fire('voice_setFx', 1, true, 4, 50, true, 1, 50);
    await fire('voice_setFx', 1, true, 2, 0, true, 1, 50);
    await fire('voice_setFx', 1, true, 2, 50, true, 1, 101);
    await fire('voice_setFx', 1, 'ja', 2, 50, true, 1, 50);
    expect(executed.filter((e) => e.sql.includes('account_setting'))).toEqual([]);
    expect(to(1, 'voice_fx')).toEqual([]);
  });

  it('beim Einloggen geladen und angewandt (voice_fx), kaputter Wert → Standard', async () => {
    stored = '1,1,30,0,3,60';
    await hooks.characterLoaded.run(b.player);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(JSON.parse(String(to(2, 'voice_fx').at(-1)!.args[0]))).toEqual({ radio: { fx: true, level: 1, volume: 30 }, call: { fx: false, level: 3, volume: 60 } });
    stored = 'kaputt';
    await hooks.characterLoaded.run(b.player);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(JSON.parse(String(to(2, 'voice_fx').at(-1)!.args[0]))).toEqual(Fx.VOICE_FX_DEFAULT);
  });
});

describe('VOICESEC 14.12.2026: pma-Kanal-Events vom Client, Neustart von pma, Lua-Patches', () => {
  const acRows = () => executed.filter((e) => e.sql.includes('INSERT INTO `ac_detection`'));
  // AC-Drossel (admitClientReport, 30 s je Account/Art) nutzt Date.now – je Test 2 min weiter, damit frühere Tests
  // (die ebenfalls pma-Events senden) nicht hineinwirken
  let wall = Date.now();
  let nowSpy: ReturnType<typeof vi.spyOn> | null = null;
  beforeEach(() => {
    wall += 120_000;
    nowSpy?.mockRestore();
    nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => wall);
  });
  afterAll(() => nowSpy?.mockRestore());

  it('Abweichung: setPlayerCall in ein fremdes Gespräch → Anti-Cheat „voice“ (leicht), Abgleich setzt zurück', async () => {
    Pma.setCallGroup('c:1-2', [1, 2]);
    const ch = Pma.callChannelOf('c:1-2')!;
    pmaCalls.length = 0;
    await fire('pma-voice:setPlayerCall', 3, ch);
    await Promise.resolve();
    const rows = acRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.params.slice(0, 4)).toEqual([30, 300, Pma.AC_DETECTOR_VOICE, 'soft']);
    expect(String(rows[0]!.params[4])).toContain(`pma-voice:setPlayerCall(${ch})`);
    // pma (gepatcht) übernimmt den Kanal nicht; wäre er ungepatcht, setzt der Abgleich zurück
    bag(3).callChannel = ch;
    vi.advanceTimersByTime(1);
    expect(callsOf('setPlayerCall')).toEqual([[3, 0]]);
  });

  it('Abweichung beim Funk; Meldungen je Account und Art gedrosselt (30 s), gleicher Wert wie Server keine Meldung', async () => {
    await fire('funk_setFunkKanal', 1, 200, true);
    await fire('pma-voice:setPlayerRadio', 1, 201); // = Serverzustand (Kanal 200 → pma 201)
    await fire('pma-voice:setPlayerRadio', 1, '201');
    expect(acRows()).toEqual([]);
    await fire('pma-voice:setPlayerRadio', 3, 201);
    await fire('pma-voice:setPlayerRadio', 3, 202);
    await fire('pma-voice:setPlayerRadio', 3, { x: 1 });
    expect(acRows()).toHaveLength(1);
    expect(String(acRows()[0]!.params[4])).toContain('pma-voice:setPlayerRadio(201)');
  });

  it('pmaEventDeviates: Zahl/Ziffernfolge = Kanal, alles andere immer Abweichung', () => {
    a.player.setShared('funkKanal', 4);
    expect(Pma.pmaEventDeviates('radio', a.player, 5)).toBe(false);
    expect(Pma.pmaEventDeviates('radio', a.player, '5')).toBe(false);
    expect(Pma.pmaEventDeviates('radio', a.player, 6)).toBe(true);
    for (const raw of [null, undefined, true, '', ' ', {}, [], NaN, Infinity]) expect(Pma.pmaEventDeviates('radio', a.player, raw)).toBe(true);
    expect(Pma.pmaEventDeviates('call', a.player, 0)).toBe(false); // kein Gespräch
    expect(Pma.pmaEventDeviates('call', a.player, 0.5)).toBe(true);
  });

  it('kein Ratenlimit: auch nach 100 gespammten Events greift der sofortige Abgleich (vorher onClient 40er-Burst)', async () => {
    Pma.setCallGroup('c:1-2', [1, 2]);
    const ch = Pma.callChannelOf('c:1-2')!;
    for (let i = 0; i < 100; i++) await fire('pma-voice:setPlayerCall', 3, ch);
    vi.advanceTimersByTime(1);
    pmaCalls.length = 0;
    bag(3).callChannel = ch;
    await fire('pma-voice:setPlayerCall', 3, ch);
    vi.advanceTimersByTime(1);
    expect(callsOf('setPlayerCall')).toEqual([[3, 0]]);
    expect(acRows()).toHaveLength(1); // AC trotzdem gedrosselt
    const ev = await import('../src/server/core/events');
    expect(ev.registeredEventNames()).not.toContain('pma-voice:setPlayerCall'); // bewusst eigenes onNet
    expect(ev.registeredEventNames()).toContain('pma-voice:setTalkingOnRadio');
  });

  it('Neustart von pma-voice: Kanalprüfungen, Funk- und Call-Channels werden nach PMA_RESYNC_DELAY_MS neu gesetzt', async () => {
    await fire('funk_setFunkKanal', 1, 77, true);
    Pma.setCallGroup('c:1-2', [1, 2]);
    const ch = Pma.callChannelOf('c:1-2')!;
    pmaCalls.length = 0;
    checks.clear(); // pma hat seine Prüfungen verloren
    await fire('onServerResourceStart', 0, 'islandv');
    vi.advanceTimersByTime(Pma.PMA_RESYNC_DELAY_MS);
    // fremde Ressource: nichts (der Sekundentakt gleicht nur Abweichungen ab – hier keine)
    expect([...callsOf('addChannelCheck'), ...callsOf('setPlayerCall')]).toEqual([]);
    await fire('onServerResourceStart', 0, 'pma-voice');
    vi.advanceTimersByTime(Pma.PMA_RESYNC_DELAY_MS - 1);
    expect([...callsOf('addChannelCheck'), ...callsOf('setPlayerCall')]).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(callsOf('addChannelCheck')).toEqual([[78]]);
    expect(callsOf('setPlayerRadio')).toContainEqual([1, 78]);
    expect(callsOf('setPlayerCall')).toEqual(expect.arrayContaining([[1, ch], [2, ch]]));
    expect(callsOf('setPlayerCall').some(([id]) => id === 3)).toBe(false);
    expect(checks.get(78)!(1)).toBe(true);
  });

  it('Lua-Patches: keine Kanalziele/kein eigener Kanal-Listen mehr, Client-Kanalwahl abgelehnt, Patches dokumentiert', async () => {
    const { readFileSync } = await import('node:fs');
    const pma = 'resources/[islandv]/pma-voice/';
    const read = (f: string) => readFileSync(pma + f, 'utf8');
    const code = (f: string) => read(f).replace(/--\[\[[\s\S]*?\]\]/g, '').replace(/--.*$/gm, '');
    const prox = code('client/init/proximity.lua');
    const nearby = prox.slice(prox.indexOf('function addNearbyPlayers'), prox.indexOf('function addChannelListener'));
    expect(nearby).not.toMatch(/MumbleAddVoiceTargetChannel|MumbleAddVoiceChannelListen/);
    expect(nearby).toMatch(/nearby\[serverId\] = true/);
    expect(nearby).toMatch(/refreshVoiceTargets\(\)/);
    const refresh = prox.slice(prox.indexOf('function refreshVoiceTargets'), prox.indexOf("exports('setExtraVoiceTargets'"));
    expect(refresh).toMatch(/MumbleAddVoiceTargetPlayerByServerId\(voiceTarget, id\)/);
    expect(refresh).not.toMatch(/Channel/);
    expect(refresh).toMatch(/if radioPressed and isRadioEnabled and isRadioEnabled\(\) then/);
    expect(code('client/events.lua')).not.toMatch(/MumbleAddVoiceTargetChannel/);
    for (const f of ['client/module/radio.lua', 'client/module/phone.lua', 'client/init/main.lua', 'client/init/init.lua']) {
      const src = code(f);
      expect(src, f).not.toMatch(/MumbleAddVoiceTargetChannel|MumbleAddVoiceChannelListen|MumbleClearVoiceTargetPlayers|MumbleAddVoiceTargetPlayerByServerId/);
      expect(src, f).not.toMatch(/TriggerServerEvent\('pma-voice:setPlayer(Radio|Call)'/);
    }
    for (const [f, ev, fn] of [['server/module/radio.lua', 'setPlayerRadio', 'setPlayerRadio(source'], ['server/module/phone.lua', 'setPlayerCall', 'setPlayerCall(source']] as const) {
      const src = code(f);
      const at = src.indexOf(`RegisterNetEvent('pma-voice:${ev}'`);
      expect(at, f).toBeGreaterThan(-1);
      expect(src.slice(at, src.indexOf('end)', at)), f).not.toContain(fn);
    }
    const doc = read('ISLANDV-PATCHES.md');
    const herkunft = read('HERKUNFT.txt');
    for (const f of ['client/commands.lua', 'client/init/proximity.lua', 'client/events.lua', 'client/init/main.lua', 'client/init/init.lua', 'client/module/radio.lua', 'client/module/phone.lua', 'server/module/radio.lua', 'server/module/phone.lua']) {
      expect(read(f), f).toContain('IslandV-Patch');
      expect(doc, f).toContain('`' + f + '`');
      expect(herkunft, f).toContain(f);
    }
  });
});

describe('pma-voice Patch 9 (15.12.2026)', () => {
  it('onResourceStop indiziert nur Funktionsreferenzen (Tabellen), Brücken-Prüfungen sind Lua-Funktionen', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('resources/[islandv]/pma-voice/server/module/radio.lua', 'utf8').replace(/--.*$/gm, '');
    const at = src.indexOf('AddEventHandler("onResourceStop"');
    const body = src.slice(at, src.indexOf('if type(radioNameGetter)', at));
    expect(body).toContain("local functionRef = type(cfxFunctionRef) == 'table' and cfxFunctionRef.__cfx_functionReference or nil");
    expect(body).toContain('local functionResource = functionRef and string.match(functionRef, resource)');
    expect(readFileSync('resources/[islandv]/pma-voice/ISLANDV-PATCHES.md', 'utf8')).toContain('## Patch 9 (15.12.2026)');
  });
});
