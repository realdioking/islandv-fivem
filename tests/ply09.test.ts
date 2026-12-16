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
let now = 1_000_000;
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  Vo.resetVoiceSync();
  now = 1_000_000;
  Vo.setVoiceClock(() => now);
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
    const fib = { characterId: 1, duty: true, fractionId: 3, fracRank: 0, specialduty: false };
    expect(Vo.channelAllowed(fib, 7004)).toBe(true);
    expect(Vo.channelAllowed({ ...fib, duty: false }, 7004)).toBe(false);
    expect(Vo.channelAllowed({ characterId: 1, duty: false, fractionId: 6, fracRank: 10, specialduty: false }, 1002)).toBe(true);
  });
});

describe('Funk', () => {
  it('Funk-HUD: höchstens 5 Sprecher, Leitungssymbol ab Rang 10, freie Kanäle ohne Namen (FUNKNAMEN 15.12.2026)', async () => {
    expect(Vo.HUD_MAX_SPEAKERS).toBe(5);
    const st = await import('../src/server/core/server-settings');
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
  it('Funk-HUD: Name im gesicherten Kanal sofort bei Start/Stopp ohne Sekundentakt; öffentliche Kanäle anonym (FUNKNAMEN)', async () => {
    expect(Vo.hudShowsNames(200)).toBe(false);
    expect(Vo.hudShowsNames(-1)).toBe(false);
    expect(Vo.hudShowsNames(1001)).toBe(true);
    expect(Vo.hudShowsNames(101)).toBe(true);
    expect(Vo.hudShowsNames(911)).toBe(true);
    await fire('funk_setFunkKanal', 1, 1001, true);
    await fire('funk_setFunkKanal', 2, 1001, true);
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
    // 13.12.2026: bleibt als „aufgehört“ (grau) in der Liste, bis Halte- + Ausblendzeit vorbei sind
    expect(last(2).speakers.map((x) => [x.id, (x as { talking?: boolean }).talking])).toEqual([[1, false]]);
    expect(last(2).talking).toEqual([]);
    const n = to(2, 'voice_radio').length;
    now += 1500 + 600 - 1;
    Vo.syncVoice();
    expect(to(2, 'voice_radio').length).toBe(n);
    now += 1;
    Vo.syncVoice();
    expect(to(2, 'voice_radio').length).toBe(n + 1);
    expect(last(2).speakers).toEqual([]);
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

  it('FUNKWECHSEL 15.12.2026: „On“ im Kanal wechselt direkt, Rechte des neuen Kanals bleiben geprüft', async () => {
    a.duty = true; // Staatskanäle 100–110 nur im Dienst (SEC-79)
    b.duty = true;
    await fire('funk_setFunkKanal', 1, 100, true);
    await fire('funk_setFunkKanal', 2, 100, true);
    expect(to(1, 'funk_setdata').at(-1)!.args).toEqual([100, true]);
    await fire('funk_activateFunk', 1); // PTT gedrückt, dann ohne Loslassen umschalten
    emitted.length = 0;
    executed.length = 0;
    await fire('funk_setFunkKanal', 1, 101, true);
    expect(a.player.serverShared('funkKanal')).toBe(101);
    expect(a.player.serverShared('funkPushToTalk')).toBe(true);
    expect(a.player.serverShared('funkStayOnline')).toBe(false);
    expect(a.player.serverShared('funkPressPushToTalk')).toBe(false); // hängendes PTT zurückgesetzt
    expect(to(1, 'funk_setdata').at(-1)!.args).toEqual([101, true]);
    expect(notes(1)).toEqual(['Du hast in Funkkanal 101 gewechselt!']);
    expect(executed.filter((e) => e.sql.includes('log_funk')).map((e) => e.params)).toEqual([[100, 101]]);
    // alter Kanal bekommt sofort die neue Mitgliederliste, neuer Kanal ebenso
    const last = (src: number) => JSON.parse(String(to(src, 'voice_radio').at(-1)!.args[0])) as { members: number[]; channel: number };
    expect(last(2).members).toEqual([2]);
    expect(last(1)).toMatchObject({ members: [1], channel: 101 });
    expect(Vo.talkTimeMs(1)).toBe(0);

    // gleicher Kanal: nichts ändert sich (kein Log, keine Meldung, Modus bleibt), nur Fensterdaten
    emitted.length = 0;
    executed.length = 0;
    await fire('funk_setFunkKanal', 1, 101, false);
    expect(a.player.serverShared('funkKanal')).toBe(101);
    expect(a.player.serverShared('funkPushToTalk')).toBe(true);
    expect(notes(1)).toEqual([]);
    expect(executed).toHaveLength(0);
    expect(to(1, 'stats_setFunk')).toHaveLength(0);
    expect(to(1, 'funk_setdata').at(-1)!.args).toEqual([101, true]);

    // Wechsel mit Modus aus dem Fenster (D)
    await fire('funk_setFunkKanal', 1, 4242, false);
    expect(a.player.serverShared('funkKanal')).toBe(4242);
    expect(a.player.serverShared('funkStayOnline')).toBe(true);
    expect(to(1, 'funk_setdata').at(-1)!.args).toEqual([4242, false]);

    // gesperrter Kanal (fremde Fraktion 20, kein Admin-Recht): bleibt im alten Kanal, Fenster zeigt ihn wieder
    emitted.length = 0;
    executed.length = 0;
    await fire('funk_setFunkKanal', 1, 20003, true);
    await fire('funk_setFunkKanal', 1, 1337, true);
    expect(a.player.serverShared('funkKanal')).toBe(4242);
    expect(a.player.serverShared('funkStayOnline')).toBe(true);
    expect(notes(1)).toEqual(['Du konntest den Funk nicht betreten!', 'Du konntest den Funk nicht betreten!']);
    expect(to(1, 'funk_setdata').map((e) => e.args)).toEqual([[4242, false], [4242, false]]);
    expect(executed).toHaveLength(0);
    a.duty = false;
    await fire('funk_setFunkOffline', 1);
    await fire('funk_setFunkOffline', 2);
    expect(to(1, 'funk_setdata').at(-1)!.args).toEqual([-1]);
  });

  it('fremder Fraktionskanal, Adminfunk, ohne Funkgerät, Kanalwechsel, Senden ohne Kanal (SEC-80)', async () => {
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
    // FUNKWECHSEL 15.12.2026: vorher blieb man in 55 (erst „Off“ nötig), jetzt direkter Wechsel
    expect(a.player.serverShared('funkKanal')).toBe(56);
    // ohne Funkgerät auch kein Wechsel
    a.inv.removeItems();
    await fire('funk_setFunkKanal', 1, 57, true);
    expect(a.player.serverShared('funkKanal')).toBe(56);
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

describe('Funk-HUD Betreiberwunsch 13.12.2026 (Farbe, Codename, Ausgrauen, höchstens N nach Sprechzeit)', () => {
  type Sp = { id: number; name: string; talking: boolean; color: string; special: boolean; stay: boolean };
  const radio = (src: number) => JSON.parse(String(to(src, 'voice_radio').at(-1)!.args[0])) as { speakers: Sp[]; hud: { hold: number; fade: number } };
  const offAll = async () => {
    for (const s of [1, 2, 3]) await fire('funk_setFunkOffline', s);
  };

  it('Namensfarbe = Fraktionsfarbe; ohne Fraktion weiß, unbekannte Fraktion feste helle Farbe', async () => {
    expect(Vo.fractionHudColor(0)).toBe('#ffffff');
    expect(Vo.fractionHudColor(2)).toBe(Vo.FRACTION_HUD_COLORS[2]);
    expect(Vo.fractionHudColor(20)).toMatch(/^#[0-9a-f]{6}$/);
    expect(Vo.fractionHudColor(20)).toBe(Vo.fractionHudColor(20));
    expect(Vo.fractionHudColor(20)).not.toBe('#ffffff');
    // FUNKNAMEN 15.12.2026: Namen nur im gesicherten Kanal – Fraktionskanal 1001
    await fire('funk_setFunkKanal', 1, 1001, false); // Dauerfunk
    await fire('funk_setFunkKanal', 2, 1001, false);
    const sp = radio(1).speakers;
    expect(sp.find((x) => x.id === 1)).toMatchObject({ color: Vo.FRACTION_HUD_COLORS[1], special: false, talking: true, stay: true });
    expect(sp.find((x) => x.id === 2)!.color).toBe(Vo.FRACTION_HUD_COLORS[1]);
    await offAll();
  });

  it('Special-Duty: Codename statt Name, schwarz – der Klarname geht an keinen Client', async () => {
    const keep = { f: a.fractionId, fn: a.firstname, ln: a.lastname };
    a.firstname = 'Geheim';
    a.lastname = 'Agentin';
    a.fractionId = 2;
    a.swatcn = 'SWAT_FALKE';
    a.specialduty = true;
    b.specialduty = true; // FUNKNAMEN: gesicherter Spezialkanal 995
    await fire('funk_setFunkKanal', 1, 995, true);
    await fire('funk_setFunkKanal', 2, 995, true);
    await fire('funk_activateFunk', 1);
    expect(radio(2).speakers[0]).toMatchObject({ id: 1, name: 'SWAT_FALKE', color: '#000000', special: true });
    a.swatcn = '';
    await fire('funk_deactivateFunk', 1);
    expect(radio(2).speakers[0]).toMatchObject({ id: 1, name: 'SWAT Officer', special: true, talking: false });
    a.fractionId = 1; // Fraktion ohne Sondereinheit
    await fire('funk_activateFunk', 1);
    expect(radio(2).speakers[0]!.name).toBe('Sondereinheit');
    expect(emitted.filter((e) => e.name === 'voice_radio').some((e) => String(e.args[0]).includes('Geheim'))).toBe(false);
    await offAll();
    Object.assign(a, { fractionId: keep.f, firstname: keep.fn, lastname: keep.ln, swatcn: '' });
  });

  it('höchstens funk.hudMaxNames; Sendende vor Ausblendenden, dann nach Sprechzeit', async () => {
    const st = await import('../src/server/core/server-settings');
    await st.setSetting(fakeDb, 'funk.hudMaxNames', 2, 1);
    c3.fractionId = 1; // FUNKNAMEN: alle drei im gesicherten Fraktionskanal
    for (const s of [1, 2, 3]) await fire('funk_setFunkKanal', s, 1001, true);
    // c3 spricht 10 s, b 3 s
    await fire('funk_activateFunk', 3);
    now += 10_000;
    await fire('funk_deactivateFunk', 3);
    now += 5_000;
    await fire('funk_activateFunk', 2);
    now += 3_000;
    await fire('funk_deactivateFunk', 2);
    now += 5_000;
    expect([Vo.talkTimeMs(3, now), Vo.talkTimeMs(2, now), Vo.talkTimeMs(1, now)]).toEqual([10_000, 3_000, 0]);
    // alle drei senden: die zwei mit der meisten Sprechzeit
    await fire('funk_activateFunk', 1);
    await fire('funk_activateFunk', 2);
    await fire('funk_activateFunk', 3);
    expect(radio(1).speakers.map((x) => x.id)).toEqual([3, 2]);
    // c3 hört auf: Sendende (b, a) haben Vorrang vor dem ausblendenden c3
    await fire('funk_deactivateFunk', 3);
    expect(radio(1).speakers.map((x) => [x.id, x.talking])).toEqual([[2, true], [1, true]]);
    await st.setSetting(fakeDb, 'funk.hudMaxNames', 5, 1);
    Vo.syncVoice();
    expect(radio(1).speakers.map((x) => [x.id, x.talking])).toEqual([[2, true], [1, true], [3, false]]);
    await offAll();
    c3.fractionId = 20;
    st.resetSettingValues();
  });

  it('Sprechzeit gleitend (funk.hudTalkWindowSec), Kanal verlassen setzt sie zurück', async () => {
    await fire('funk_setFunkKanal', 1, 4242, true);
    await fire('funk_activateFunk', 1);
    now += 30_000;
    await fire('funk_deactivateFunk', 1);
    expect(Vo.talkTimeMs(1, now)).toBe(30_000);
    expect(Vo.talkTimeMs(1, now + 50_000)).toBe(10_000); // Fenster 60 s
    expect(Vo.talkTimeMs(1, now + 60_000)).toBe(0);
    await fire('funk_setFunkOffline', 1);
    expect(Vo.talkTimeMs(1, now)).toBe(0);
  });

  it('Halte-/Ausblendzeit als Einstellung live im Paket; Dauerfunk-Ende graut aus', async () => {
    const st = await import('../src/server/core/server-settings');
    await fire('funk_setFunkKanal', 1, 1001, false);
    await fire('funk_setFunkKanal', 2, 1001, true);
    expect(radio(2).hud).toEqual({ hold: 1500, fade: 600 });
    expect(radio(2).speakers[0]).toMatchObject({ id: 1, stay: true, talking: true });
    await fire('funk_changePushToTalk', 1); // Dauerfunk → PTT
    expect(radio(2).speakers[0]).toMatchObject({ id: 1, stay: false, talking: false });
    await st.setSetting(fakeDb, 'funk.hudReleaseHoldMs', 800, 1);
    await st.setSetting(fakeDb, 'funk.hudReleaseFadeMs', 300, 1);
    Vo.syncVoice();
    expect(radio(2).hud).toEqual({ hold: 800, fade: 300 });
    now += 1100;
    Vo.syncVoice();
    expect(radio(2).speakers).toEqual([]);
    await offAll();
    st.resetSettingValues();
  });
});
