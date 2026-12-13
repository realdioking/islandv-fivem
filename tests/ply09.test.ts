import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-09 Funk & Sprachchat (FiveM-Mumble). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const muted = new Map<number, boolean>();
const inVeh = new Map<number, number>();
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
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  MumbleSetPlayerMuted: (src: number, m: boolean) => muted.set(src, m),
  ClearPedTasks: () => undefined,
  FreezeEntityPosition: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let Vo: typeof import('../src/server/voice/index');
let perm: typeof import('../src/server/core/permissions');
let calls: typeof import('../src/server/phone/calls');
let a: Ch;
let b: Ch;
let c3: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await Promise.resolve();
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 22, name: 'Funkgerät', weight: 0.2 }, { itemID: 4, name: 'Handy', weight: 0.2 }]);
  Vo = await import('../src/server/voice/index');
  perm = await import('../src/server/core/permissions');
  calls = await import('../src/server/phone/calls');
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
    p.setShared('funkKanal', -1);
    return c;
  };
  a = mk(1, 1);
  b = mk(2, 1);
  c3 = mk(3, 20);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  Vo.resetVoiceSync();
  for (const c of [a, b, c3]) {
    c.inv.removeItems();
    c.inv.addItem(22);
    c.duty = false;
    c.specialduty = false;
    c.fracRank = 0;
    c.player.setShared('funkKanal', -1);
    c.player.setShared('funkPushToTalk', false);
    c.player.setShared('funkStayOnline', false);
    c.player.setShared('funkPressPushToTalk', false);
    c.player.setShared('dead', false);
  }
});

describe('Kanalrechte (SEC-79)', () => {
  it('eigene Fraktion, Staatskanäle nur im Dienst, fremde Fraktion gesperrt, freie Kanäle offen', () => {
    expect(Vo.channelAllowed(a, 1005)).toBe(true);
    expect(Vo.channelAllowed(a, 911)).toBe(false);
    a.duty = true;
    expect(Vo.channelAllowed(a, 911)).toBe(true);
    expect(Vo.channelAllowed(c3, 1005)).toBe(false);
    expect(Vo.channelAllowed(c3, 20003)).toBe(true);
    expect(Vo.channelAllowed(c3, 995)).toBe(false);
    c3.specialduty = true;
    expect(Vo.channelAllowed(c3, 995)).toBe(true);
    expect(Vo.channelAllowed(c3, 55)).toBe(true);
    expect(Vo.channelAllowed(c3, 4321)).toBe(true);
    const fib = { duty: true, fractionId: 3, fracRank: 0, specialduty: false };
    expect(Vo.channelAllowed(fib, 7004)).toBe(true);
    expect(Vo.channelAllowed({ ...fib, duty: false }, 7004)).toBe(false);
    expect(Vo.channelAllowed({ duty: false, fractionId: 6, fracRank: 10, specialduty: false }, 1002)).toBe(true);
  });
});

describe('Funk', () => {
  it('Funk-HUD: höchstens 5 Sprecher, Leitungssymbol ab Rang 10, freie Kanäle ohne Namen (Einstellung aus)', async () => {
    expect(Vo.HUD_MAX_SPEAKERS).toBe(5);
    const st = await import('../src/server/core/server-settings');
    await st.setSetting(fakeDb, 'funk.hudNamesOpenChannels', false, 1);
    a.fracRank = 10;
    await fire('funk_setFunkKanal', 1, 4242, false);
    await fire('funk_setFunkKanal', 2, 4242, false);
    Vo.syncVoice();
    const free = JSON.parse(String(to(1, 'voice_radio').at(-1)!.args[0])) as { talking: number[]; speakers: unknown[] };
    expect(free.talking.sort()).toEqual([1, 2]);
    expect(free.speakers).toEqual([]);
    await fire('funk_setFunkOffline', 1);
    await fire('funk_setFunkOffline', 2);
    await fire('funk_setFunkKanal', 1, 1001, false);
    Vo.syncVoice();
    const own = JSON.parse(String(to(1, 'voice_radio').at(-1)!.args[0])) as { speakers: { leader: boolean }[] };
    expect(own.speakers[0]!.leader).toBe(true);
    await fire('funk_setFunkOffline', 1);
    a.fracRank = 0;
    Vo.syncVoice();
    st.resetSettingValues();
  });
  it('Funk-HUD (13.12.2026): Name auch im öffentlichen Kanal (Standard), sofort bei Start/Stopp ohne Sekundentakt', async () => {
    expect(Vo.hudShowsNames(200)).toBe(true);
    expect(Vo.hudShowsNames(-1)).toBe(false);
    await fire('funk_setFunkKanal', 1, 200, true);
    await fire('funk_setFunkKanal', 2, 200, true);
    const last = (src: number) => JSON.parse(String(to(src, 'voice_radio').at(-1)!.args[0])) as { members: number[]; talking: number[]; speakers: { id: number; name: string }[] };
    // Betreten meldet die Mitglieder sofort
    expect(last(1).members.sort()).toEqual([1, 2]);
    expect(last(1).speakers).toEqual([]);
    const before = to(2, 'voice_radio').length;
    await fire('funk_activateFunk', 1); // PTT gedrückt – kein syncVoice()
    expect(to(2, 'voice_radio').length).toBe(before + 1);
    expect(last(2).talking).toEqual([1]);
    expect(last(2).speakers.map((x) => [x.id, x.name])).toEqual([[1, `${a.firstname} ${a.lastname}`]]);
    expect(last(1).speakers.map((x) => x.id)).toEqual([1]);
    // erneutes Drücken / Sekundentakt ohne Änderung: kein weiteres Paket
    await fire('funk_activateFunk', 1);
    Vo.syncVoice();
    expect(to(2, 'voice_radio').length).toBe(before + 1);
    await fire('funk_deactivateFunk', 1); // losgelassen
    expect(last(2).speakers).toEqual([]);
    expect(last(2).talking).toEqual([]);
    // Verlassen: Verlassender bekommt leeren Stand, der Kanal sofort die neue Mitgliederliste
    await fire('funk_setFunkOffline', 1);
    expect(last(1).members).toEqual([]);
    expect(last(2).members).toEqual([2]);
    await fire('funk_setFunkOffline', 2);
    Vo.syncVoice();
  });
  it('betreten mit Log, PTT senden mit Piepton, Wechsel Dauerbetrieb, ausschalten', async () => {
    await fire('funk_setFunkKanal', 1, 1003, true);
    expect(notes(1)).toContain('Du hast den Funk betreten!');
    expect(a.player.serverShared('funkKanal')).toBe(1003);
    expect(to(1, 'stats_setFunk').at(-1)!.args).toEqual([3]);
    const lf = executed.filter((e) => e.sql.includes('log_funk'));
    expect(lf).toHaveLength(1);
    expect(lf[0]!.params).toEqual([100, 1003]);
    await fire('funk_setFunkKanal', 2, 1003, false);
    expect(to(2, 'stats_setFunk').at(-1)!.args).toEqual([1]);
    emitted.length = 0;
    await fire('funk_activateFunk', 1);
    expect(to(1, 'stats_setFunk').at(-1)!.args).toEqual([2]);
    expect(to(2, 'sound_play')).toHaveLength(1);
    expect(to(3, 'sound_play')).toHaveLength(0);
    Vo.syncVoice();
    const r = JSON.parse(String(to(3, 'voice_radio').at(-1)?.args[0] ?? '{"members":[]}')) as { members: number[] };
    expect(r.members).toEqual([]);
    const ra = JSON.parse(String(to(1, 'voice_radio').at(-1)!.args[0])) as { members: number[]; talking: number[] };
    expect(ra.members.sort()).toEqual([1, 2]);
    expect(ra.talking.sort()).toEqual([1, 2]);
    // Phase 3 Funk-HUD: Fraktionskanal 1003 → Sprecher mit Name, Leitung (Rang 10+), Dauerfunk
    const hud = (JSON.parse(String(to(1, 'voice_radio').at(-1)!.args[0])) as { speakers: { id: number; name: string; leader: boolean; stay: boolean }[] }).speakers;
    expect(hud.map((x) => [x.id, x.stay]).sort()).toEqual([[1, false], [2, true]]);
    expect(hud.find((x) => x.id === 1)!.name).toBe(`${a.firstname} ${a.lastname}`);
    expect(Vo.isFractionChannel(1003)).toBe(true);
    expect([Vo.isFractionChannel(1011), Vo.isFractionChannel(911), Vo.isFractionChannel(105), Vo.isFractionChannel(995)]).toEqual([false, false, false, false]);
    await fire('funk_deactivateFunk', 1);
    expect(to(1, 'stats_setFunk').at(-1)!.args).toEqual([3]);
    await fire('funk_changePushToTalk', 1);
    expect(a.player.serverShared('funkStayOnline')).toBe(true);
    expect(to(1, 'stats_setFunk').at(-1)!.args).toEqual([1]);
    await fire('funk_setFunkOffline', 1);
    expect(a.player.serverShared('funkKanal')).toBe(-1);
    expect(notes(1)).toContain('Du hast das Funkgerät ausgeschaltet!');
  });

  it('fremder Fraktionskanal, Adminfunk, ohne Funkgerät, schon im Kanal, Senden ohne Kanal (SEC-80)', async () => {
    await fire('funk_setFunkKanal', 3, 1003, true);
    expect(notes(3)).toContain('Du konntest den Funk nicht betreten!');
    await fire('funk_setFunkKanal', 3, 1337, true);
    expect(c3.player.serverShared('funkKanal')).toBe(-1);
    perm.setAdminLevel(c3.player, 3);
    await fire('funk_setFunkKanal', 3, 1337, false);
    expect(c3.player.serverShared('funkKanal')).toBe(1337);
    perm.setAdminLevel(c3.player, 0);
    b.inv.removeItems();
    await fire('funk_setFunkKanal', 2, 55, true);
    expect(b.player.serverShared('funkKanal')).toBe(-1);
    await fire('funk_activateFunk', 2);
    expect(b.player.serverShared('funkPressPushToTalk')).toBe(false);
    await fire('funk_setFunkKanal', 1, 55, true);
    await fire('funk_setFunkKanal', 1, 56, true);
    expect(a.player.serverShared('funkKanal')).toBe(55);
  });

  it('F4 öffnet das Funkfenster nur mit Funkgerät und nicht beim Angeln', async () => {
    await fire('press_f4', 1);
    expect(to(1, 'window_show')[0]!.args).toEqual(['Funk']);
    a.isFishing = true;
    emitted.length = 0;
    await fire('press_f4', 1);
    expect(to(1, 'window_show')).toHaveLength(0);
    a.isFishing = false;
    b.inv.removeItems();
    await fire('press_f4', 2);
    expect(to(2, 'window_show')).toHaveLength(0);
  });
});

describe('Sprachchat', () => {
  it('Tote werden stummgeschaltet, Wiederbelebung hebt es auf', () => {
    b.player.setShared('dead', true);
    Vo.syncVoice();
    expect(muted.get(2)).toBe(true);
    expect(muted.get(1)).toBe(false);
    b.player.setShared('dead', false);
    Vo.syncVoice();
    expect(muted.get(2)).toBe(false);
  });

  it('Toter sendet nicht über Funk', async () => {
    await fire('funk_setFunkKanal', 1, 77, false);
    await fire('funk_setFunkKanal', 2, 77, false);
    a.player.setShared('dead', true);
    Vo.syncVoice();
    const r = JSON.parse(String(to(2, 'voice_radio').at(-1)!.args[0])) as { talking: number[] };
    expect(r.talking).toEqual([2]);
  });

  it('Telefon: angenommener Anruf verbindet beide über voice_call, Auflegen trennt', () => {
    calls.resetCalls();
    a.inv.addItem(4);
    b.inv.addItem(4);
    a.phoneNumber = 11111;
    b.phoneNumber = 22222;
    calls.startCall(a.player, a, 22222);
    expect(to(1, 'voice_call')).toHaveLength(0);
    calls.acceptCall(b);
    expect(to(1, 'voice_call').at(-1)!.args).toEqual([2]);
    expect(to(2, 'voice_call').at(-1)!.args).toEqual([1]);
    calls.endCall(a);
    expect(to(1, 'voice_call').at(-1)!.args).toEqual([-1]);
    expect(to(2, 'voice_call').at(-1)!.args).toEqual([-1]);
  });

  it('Phase 3 Lautsprecher: nur im angenommenen Gespräch; Umstehende gehen an den Partner, Auflegen schaltet ab', () => {
    calls.resetCalls();
    a.inv.addItem(4);
    b.inv.addItem(4);
    a.phoneNumber = 11111;
    b.phoneNumber = 22222;
    calls.startCall(a.player, a, 22222);
    expect(calls.toggleSpeaker(a)).toBeNull();
    calls.acceptCall(b);
    expect(calls.toggleSpeaker(a)).toBe(true);
    expect(a.player.serverShared('speakerPartner')).toBe(2);
    expect(to(1, 'smartphone_speaker').at(-1)!.args).toEqual([true]);
    calls.syncSpeakers();
    calls.syncSpeakers();
    expect(to(2, 'voice_speakerListeners').map((e) => e.args[0])).toEqual(['[3]']); // nur bei Änderung
    calls.endCall(b);
    expect(a.player.serverShared('speakerPartner')).toBe(-1);
    expect(to(2, 'voice_speakerListeners').at(-1)!.args).toEqual(['[]']);
    expect(to(1, 'smartphone_speaker').at(-1)!.args).toEqual([false]);
  });
});
