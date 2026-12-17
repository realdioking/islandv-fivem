import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** RIGHTS/Team-Mute (Welle 4, 14.12.2026): /vmute, /vunmute, /vmutes – serverseitig über voice/mute.ts. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const mumble = new Map<number, boolean>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [1, 2, 3],
  DropPlayer: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  MumbleSetPlayerMuted: (id: number, on: boolean) => mumble.set(Number(id), on),
  MumbleIsPlayerMuted: (id: number) => mumble.get(Number(id)) === true,
  source: 0,
});

/* ---------- In-Memory-DB: voice_team_mute mit DB-Uhr = Date.now() (gefälscht) ---------- */
interface MuteRow { id: number; account_id: number; admin_account: number; admin_rank: number; reason: string; expires: number; lifted_at: number | null; lifted_by: number | null }
const mutes: MuteRow[] = [];
const adminLevels: Record<number, number> = {};
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const active = (r: MuteRow) => r.lifted_at === null && r.expires > Date.now();
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `voice_team_mute` WHERE `account_id`')) {
      return mutes.filter((r) => r.account_id === p[0] && active(r)).map((r) => ({ id: r.id, reason: r.reason, admin_rank: r.admin_rank, remaining: Math.floor((r.expires - Date.now()) / 1000) })) as unknown as T[];
    }
    if (sql.includes('FROM `voice_team_mute` m')) {
      return mutes.filter(active).map((r) => ({ username: `acc${r.account_id}`, reason: r.reason, admin: `acc${r.admin_account}`, remaining: Math.floor((r.expires - Date.now()) / 1000) })) as unknown as T[];
    }
    if (sql.startsWith('SELECT `adminLevel` FROM `account`')) return [{ adminLevel: adminLevels[Number(p[0])] ?? 0 }] as unknown as T[];
    if (sql.includes('FROM account a')) return (p[0] === 'Offline' ? [{ id: 90, firstname: 'Otto', lastname: 'Off' }] : []) as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `voice_team_mute`')) {
      const id = mutes.length + 1;
      mutes.push({ id, account_id: Number(params[0]), admin_account: Number(params[1]), admin_rank: Number(params[2]), reason: String(params[3]), expires: Date.now() + Number(params[5]) * 60_000, lifted_at: null, lifted_by: null });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('UPDATE `voice_team_mute`')) for (const r of mutes) if (r.account_id === params[1] && active(r)) Object.assign(r, { lifted_at: Date.now(), lifted_by: Number(params[0]) });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let Mute: typeof import('../src/server/voice/mute');
let rights: typeof import('../src/server/core/rights');
let perm: typeof import('../src/server/core/permissions');
let registry: typeof import('../src/server/chat/registry');
let hooks: typeof import('../src/server/core/hooks').hooks;
let sup: Ch; // Rang 1
let sup2: Ch; // Rang 1
let mod: Ch; // Rang 4
let pl: Ch; // Spieler
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });
const lastNote = (src: number) => notes(src).at(-1)?.text ?? '';
const run = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await registry.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
};
const logRows = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  Mute = await import('../src/server/voice/mute');
  rights = await import('../src/server/core/rights');
  perm = await import('../src/server/core/permissions');
  registry = await import('../src/server/chat/registry');
  hooks = (await import('../src/server/core/hooks')).hooks;
  Mute.registerVoiceMute();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, last: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = first;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = first;
    c.lastname = last;
    chars.characters.set(p.accountId, c);
    perm.setAdminLevel(p, level);
    adminLevels[p.accountId] = level;
    return c;
  };
  sup = mk(1, 'Sara', 'Support', 2); // ADMINLEITER: niedrigster Rang (Einreisebeamter)
  sup2 = mk(2, 'Sven', 'Support', 2);
  mod = mk(3, 'Mona', 'Mod', 4);
  pl = mk(4, 'Paul', 'Spieler', 0);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  vi.advanceTimersByTime(60_000); // Ratenlimit-Eimer wieder voll
});

describe('Recht voice.teammute', () => {
  it('ist angemeldet: Standard ab Rang 1, im Rechte-Panel als Mindestrang einstellbar, in /befehle (Team)', () => {
    expect(rights.rightDef('voice.teammute')).toMatchObject({ minRank: 1, category: 'Voice' });
    expect([0, 2, 7].map((r) => rights.rankAllowed('voice.teammute', r))).toEqual([false, true, true]);
    for (const n of ['/vmute', '/vunmute', '/vmutes']) {
      expect(registry.commandMeta(n)).toMatchObject({ group: 'Team', right: 'voice.teammute' });
      expect(registry.canUse(pl.player, pl, n)).toBe(false);
      expect(registry.canUse(sup.player, sup, n)).toBe(true);
    }
  });

  it('Mindestrang 2 im Panel → Rang 1 darf nicht mehr (sofort)', async () => {
    // ADMINLEITER: niedrigster Rang ist Einreisebeamter (ID 2); Mindestrang Supporter (ID 3) sperrt ihn aus
    await rights.setMinRank(fakeDb, 'voice.teammute', 3);
    await run(sup, '/vmute 4 5 Test');
    expect(lastNote(1)).toMatch(/keine Berechtigung/);
    expect(mutes).toHaveLength(0);
    await rights.setMinRank(fakeDb, 'voice.teammute', 1);
  });
});

describe('/vmute', () => {
  it('per Spieler-ID: Mumble-Mute, State-Bag, HUD mit Restzeit, Nachricht mit Grund, Admin-Log', async () => {
    await run(sup, '/vmute 4 10 Störgeräusche im Funk');
    expect(mutes[0]).toMatchObject({ account_id: 40, admin_account: 10, admin_rank: 2, reason: 'Störgeräusche im Funk' });
    expect(mumble.get(4)).toBe(true);
    expect(pl.player.serverShared('voiceMuted')).toBe(true);
    expect(to(4, 'stats_voiceMuted').at(-1)!.args).toEqual([true, 600]);
    expect(lastNote(4)).toBe('Du wurdest vom Team für 10 Minuten im Voice stummgeschaltet. Grund: Störgeräusche im Funk');
    const row = logRows().at(-1)!;
    expect(row.params[1]).toBe('Voice-Mute');
    expect(String(row.params[2])).toMatch(/Paul Spieler \(Acc 40\) für 10 Minuten.*Störgeräusche im Funk/);
  });

  it('F1 bzw. /mute heben den Team-Mute nicht auf', async () => {
    vi.advanceTimersByTime(1_000);
    await fire('voice_toggleMute', 4);
    expect(mumble.get(4)).toBe(true);
    expect(Mute.isSelfMuted(pl.player)).toBe(false);
    expect(lastNote(4)).toMatch(/vom Team stummgeschaltet \(noch \d+ min\)/);
    await run(pl, '/mute');
    expect(mumble.get(4)).toBe(true);
  });

  it('zweiter /vmute auf denselben Spieler wird abgelehnt; /vmutes listet aktive', async () => {
    await run(mod, '/vmute Paul Spieler 5 Nochmal');
    expect(lastNote(3)).toMatch(/bereits .* stummgeschaltet/);
    await run(sup, '/vmutes');
    expect(notes(1).map((n) => n.header)).toContainEqual(expect.stringMatching(/^acc40 · noch \d+ min$/));
  });

  it('überdauert Reconnect (Account): characterLoaded stellt den Mute mit Restzeit aus der DB wieder her', async () => {
    await hooks.playerLeaving.run(pl.player); // Speicherzustand weg – nur noch die DB kennt den Mute
    expect(Mute.isTeamMuted(pl.player)).toBe(false);
    await hooks.characterLoaded.run(pl.player);
    await vi.waitFor(() => expect(Mute.isTeamMuted(pl.player)).toBe(true));
    expect(mumble.get(4)).toBe(true);
    const [on, secs] = to(4, 'stats_voiceMuted').at(-1)!.args as [boolean, number];
    expect(on).toBe(true);
    // ~4 min seit /vmute vergangen (beforeEach je 60 s) → Restzeit aus der DB, nicht neu 10 min
    expect(secs).toBeGreaterThan(300);
    expect(secs).toBeLessThan(600);
    expect(lastNote(4)).toMatch(/Du bist noch \d+ Minuten vom Team stummgeschaltet\. Grund: Störgeräusche im Funk/);
  });

  it('endet automatisch: Mikrofon frei, HUD ohne Restzeit, Nachricht', () => {
    vi.advanceTimersByTime(6 * 60_000);
    expect(Mute.isTeamMuted(pl.player)).toBe(false);
    expect(mumble.get(4)).toBe(false);
    expect(to(4, 'stats_voiceMuted').at(-1)!.args).toEqual([false]);
    expect(lastNote(4)).toMatch(/abgelaufen/);
  });

  it('Rangprüfung wie /kick: gleich- oder höherrangiges Teammitglied nicht; nicht sich selbst', async () => {
    await run(sup, `/vmute ${sup2.player.id} 5 Test`);
    expect(lastNote(1)).toMatch(/gleich- oder höherrangiges/);
    await run(sup, '/vmute Mona Mod 5 Test');
    expect(lastNote(1)).toMatch(/gleich- oder höherrangiges/);
    await run(sup, '/vmute 1 5 Test');
    expect(lastNote(1)).toMatch(/nicht selbst/);
    expect(mutes.filter(active)).toHaveLength(0);
  });

  it('Eingaben werden geprüft: Syntax, Dauer, Grundlänge, unbekanntes Ziel', async () => {
    await run(sup, '/vmute 4 10');
    expect(lastNote(1)).toMatch(/Benutzung/);
    await run(sup, '/vmute 4 0 Grund');
    expect(lastNote(1)).toMatch(/Dauer 1–10080/);
    await run(sup, '/vmute 4 10081 Grund');
    expect(lastNote(1)).toMatch(/Dauer/);
    await run(sup, `/vmute 4 5 ${'x'.repeat(201)}`);
    expect(lastNote(1)).toMatch(/höchstens 200/);
    await run(sup, '/vmute 99 5 Grund');
    expect(lastNote(1)).toMatch(/nicht gefunden/);
    expect(Mute.parseVmute(['/vmute', 'Max', 'Muster', '30', 'zu', 'laut'])).toEqual({ target: ['Max', 'Muster'], minutes: 30, reason: 'zu laut' });
    expect(Mute.parseVmute(['/vmute', 'Max', '30', 'laut'])).toEqual({ target: ['Max'], minutes: 30, reason: 'laut' });
  });

  it('offline per Accountname: gespeichert, gilt ab dem nächsten Login', async () => {
    await run(mod, '/vmute Offline 15 Beleidigung');
    expect(mutes.at(-1)).toMatchObject({ account_id: 90, admin_rank: 4 });
    expect(lastNote(3)).toMatch(/offline/);
  });

  it('Ratenlimit: höchstens 6 /vmute je Minute und Admin', async () => {
    for (let i = 0; i < 6; i++) await run(sup, '/vmute 99 5 Grund');
    await run(sup, '/vmute 99 5 Grund');
    expect(lastNote(1)).toMatch(/warte kurz/);
  });
});

describe('/vunmute', () => {
  it('niedrigerer Rang kann den Mute eines höheren nicht aufheben; gleicher/höherer schon – mit Nachricht und Log', async () => {
    await run(mod, '/vmute 4 30 Spam');
    expect(Mute.isTeamMuted(pl.player)).toBe(true);
    await run(sup, '/vunmute 4');
    expect(lastNote(1)).toMatch(/gleich- oder höherrangiges/);
    expect(Mute.isTeamMuted(pl.player)).toBe(true);
    await run(mod, '/vunmute Paul Spieler');
    expect(Mute.isTeamMuted(pl.player)).toBe(false);
    expect(mumble.get(4)).toBe(false);
    expect(mutes.find((r) => r.reason === 'Spam')).toMatchObject({ lifted_by: 30 });
    expect(lastNote(4)).toMatch(/aufgehoben/);
    expect(String(logRows().at(-1)!.params[2])).toMatch(/aufgehoben \(Grund war: Spam\)/);
    await run(mod, '/vunmute 4');
    expect(lastNote(3)).toMatch(/nicht vom Team stummgeschaltet/);
  });

  it('Verlassen räumt Zeitgeber und Zustand auf', async () => {
    await run(sup, '/vmute 4 5 Test');
    expect(Mute.isTeamMuted(pl.player)).toBe(true);
    await hooks.playerLeaving.run(pl.player);
    expect(Mute.isTeamMuted(pl.player)).toBe(false);
  });
});
