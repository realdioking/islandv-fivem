import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';
import { verifyScrypt } from '../src/server/core/password';
import { md5 } from '../src/shared/md5';

/**
 * PLY-07 Chat & Befehle – Ablauftests mit nachgebildeten FiveM-Globals und DB.
 * Ersetzt keinen Test auf einem echten FXServer (siehe docs/STATUS.md).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const buckets = new Map<string, number>();
const dropped: { src: string; reason: string }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetEntityHealth: () => 200,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(src, b),
  GetPlayerRoutingBucket: (src: string) => buckets.get(src) ?? 0,
  Player: () => ({ state: { set: () => undefined } }),
  DropPlayer: (src: string, reason: string) => dropped.push({ src, reason }),
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetHashKey: (s: string) => s.length,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let executeResult = 1;
const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `characters` WHERE `firstname`') && p[0] === 'off') return [{ id: 99 }];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: executeResult, insertId: 0 };
  },
};

let chars: typeof import('../src/server/character/character');
let playerMod: typeof import('../src/server/core/player');
let registry: typeof import('../src/server/chat/registry');

type Ch = import('../src/server/character/character').Character;
const made: Record<string, Ch> = {};

function addPlayer(src: number, account: string, first: string, last: string, level: number, pos: number[]): Ch {
  const p = playerMod.players.get(src);
  p.accountId = src * 10;
  p.accountName = account;
  p.data.set('adminlevel', level);
  coords.set(String(src), pos);
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = first;
  c.lastname = last;
  chars.characters.set(p.accountId, c);
  return c;
}

async function say(src: number, message: string): Promise<void> {
  g.source = src;
  for (const h of handlers.get('chat_send') ?? []) await h(message);
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  playerMod = await import('../src/server/core/player');
  registry = await import('../src/server/chat/registry');
  (await import('../src/server/chat')).registerChatSystem();
  (await import('../src/server/admin/commands')).registerAdminCommands();
  made.admin = addPlayer(1, 'Chef', 'Anna', 'Admin', 7, [0, 0, 0]);
  made.sup = addPlayer(2, 'Helfer', 'Sam', 'Support', 2, [5, 0, 0]); // ADMINLEITER: niedrigster Rang (Einreisebeamter)
  made.user = addPlayer(3, 'Spieler', 'Max', 'Muster', 0, [100, 100, 0]);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
});

describe('Chat-Kern (PLY-07)', () => {
  it('registriert alle portierten Befehle', () => {
    const list = registry.registeredCommands();
    for (const c of ['/a', '/t', '/sa', '/goto', '/gethere', '/heal', '/kick', '/ban', '/unban', '/changepw', '/support', '/ooc', '/restart', '/weather', '/aduty', '/defcon'])
      expect(list).toContain(c);
  });

  it('ignoriert unbekannte Befehle und Text ohne Support-Chat', async () => {
    await say(3, '/gibtsnicht 1 2');
    await say(3, 'Hallo Welt');
    expect(emitted).toHaveLength(0);
  });

  it('Teamchat erreicht nur Teammitglieder (SEC-20) und nur ab Level 1', async () => {
    await say(3, '/t hallo');
    expect(emitted).toHaveLength(0);
    await say(2, '/t Hallo Team');
    expect(notes(1).at(-1)).toMatchObject({ header: 'Team Chat', text: 'Sam Support(Helfer): Hallo Team ' });
    expect(notes(2)).toHaveLength(1);
    expect(notes(3)).toHaveLength(0);
    expect(executed.some((e) => e.sql.includes('`log_admin`'))).toBe(true);
  });

  it('Teleport-Befehle verlangen Admindienst; /back kehrt zurück', async () => {
    await say(1, '/goto max muster');
    expect(coords.get('1')).toEqual([0, 0, 0]);
    await say(1, '/aduty');
    expect(made.admin!.aduty).toBe(true);
    expect(to(1, 'player_aduty').at(-1)!.args).toEqual([true, 7]);
    // ADMINTAG 15.12.2026: im Dienst kommt die Nametag-Liste (nicht leer: Max Muster ist online, Rang darunter)
    expect(JSON.parse(String(to(1, 'iv:admintag:set').at(-1)!.args[0])).length).toBeGreaterThan(0);
    expect(to(1, 'iv:skin:component').length).toBeGreaterThan(0);
    await say(1, '/goto Max Muster');
    expect(coords.get('1')).toEqual([101, 100, 0]);
    expect(notes(3).at(-1)!.text).toBe('Chef hat sich zu dir teleportiert!');
    await say(1, '/back');
    expect(coords.get('1')).toEqual([0, 0, 0]);
  });

  it('/setdim meldet ungültige Dimension', async () => {
    await say(1, '/setdim max muster abc');
    expect(notes(1).at(-1)!.text).toBe('Ungültige Dimension!');
    await say(1, '/setdim max muster 5');
    expect(buckets.get('3')).toBe(5);
  });

  it('/heal setzt Leben (RAGE-Skala), Hunger und Durst', async () => {
    made.user!.foodLevel = 10;
    await say(1, '/heal max muster');
    expect(to(3, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    expect(made.user!.foodLevel).toBe(100);
  });

  it('/sa ändert Rang online und offline, aber nie über das eigene Level', async () => {
    // ADMINLEITER 17.12.2026: Zahl = Stufe der Leiter (Stufe 2 = Supporter, Vergleichs-Level 3)
    await say(1, '/sa max muster 2');
    expect(playerMod.players.find(3)!.data.get('adminlevel')).toBe(3);
    // PLAYERARG 16.12.2026: Update über die Account-ID des gefundenen Ziels (Name oder Accountname)
    expect(executed.at(-2)!.params).toEqual([3, 1, null, made.user!.accountId, 7]); // ADMINRANG: adminRankId NULL = Grundrang
    await say(1, '/sa max muster 6');
    expect(notes(1).at(-1)!.text).toBe('Nur die Projektleitung kann Manager und höher vergeben.');
    playerMod.players.find(3)!.data.set('adminlevel', 0);
  });

  it('Gesamtprüfung 13.12.2026: /sa begrenzt das Level nach oben und meldet Fehlschlag ohne Treffer', async () => {
    const admin = playerMod.players.find(1)!;
    admin.data.set('adminlevel', 8); // Projektleitung: bisher ohne Obergrenze
    executeResult = 0;
    try {
      await say(1, '/sa max muster 99');
      expect(notes(1).at(-1)!.text).toBe('Ungültige Stufe (0–7, siehe /adminrang liste).');
      expect(executed.some((e) => e.sql.startsWith('UPDATE `account`'))).toBe(false);
      await say(1, '/sa niemand 2');
    } finally {
      executeResult = 1;
      admin.data.set('adminlevel', 7);
    }
    expect(notes(1).at(-1)!.text).toContain('Spieler nicht gefunden'); // PLAYERARG: gemeinsame Zielsuche
    expect(executed.some((e) => e.sql.includes('`log_admin`') && e.params[1] === 'SetAdmin')).toBe(false);
  });

  it('Gesamtprüfung 13.12.2026: /settv, /setfs, /remfs, /dienst, /specialdienst schreiben ins Admin-Log (SEC-19)', async () => {
    const adminLog = (type: string) => executed.filter((e) => e.sql.includes('`log_admin`') && e.params[1] === type);
    await say(1, '/settv max muster 1');
    expect(adminLog('SetTeamVer')[0]!.params[4]).toBe(30);
    await say(1, '/setfs max muster 3');
    await say(1, '/remfs max muster');
    expect(adminLog('FrakSperre')).toHaveLength(2);
    expect(adminLog('FrakSperre')[1]!.params[10]).toBeNull();
    const u = made.user!;
    u.weapons.active = new Map([['weapon_pistol', { ammo: 5 } as never]]);
    await say(1, '/dienst max muster');
    expect(u.duty).toBe(true);
    expect([...u.weapons.sets.normal.keys()]).toEqual(['weapon_pistol']); // Zivilsatz gesichert, nicht in den Dienstsatz kopiert
    expect(u.weapons.active.size).toBe(0);
    expect(adminLog('Dienst')[0]!.params[4]).toBe(30);
    await say(1, '/specialdienst max muster');
    expect(u.specialduty).toBe(true);
    expect(adminLog('Spezialdienst')).toHaveLength(1);
    expect(to(3, 'switch_weapon_specialduty').at(-1)!.args).toEqual([true]);
    u.duty = false;
    u.specialduty = false;
    u.weapons.sets.normal.clear();
    u.weapons.active = new Map();
  });

  it('Gesamtprüfung 13.12.2026: /unsuspend ohne aktive Suspendierung schreibt nichts', async () => {
    made.user!.suspend = null;
    await say(1, '/unsuspend max muster');
    expect(notes(1).at(-1)!.text).toContain('ist nicht suspendiert');
    expect(executed).toHaveLength(0);
  });

  it('/kick sagt einmal an und kickt den Spieler', async () => {
    const before = dropped.length;
    await say(2, '/kick max muster test'); // Level 1 – keine Rechte
    expect(dropped.length).toBe(before);
    await say(1, '/kick Max Muster Spam');
    expect(dropped.at(-1)).toEqual({ src: '3', reason: 'Du wurdest gekickt!' });
    expect(to(1, 'announce_send')).toHaveLength(1);
  });

  it('/changepw speichert das Passwort mit Groß-/Kleinschreibung (BUG-19)', async () => {
    await say(3, '/changepw GeHeim12 GeHeim12');
    const upd = executed.find((e) => e.sql.startsWith('UPDATE `account` SET `password`'))!;
    expect(upd.params[0]).toBe(''); // SEC-09/ADR-018: kein SHA1-Althash mehr
    expect(await verifyScrypt(md5('GeHeim12'), String(upd.params[1]))).toBe(true);
    expect(upd.params[2]).toBe(30);
  });

  it('Support-Chat leitet Text weiter und sperrt andere Befehle', async () => {
    made.user!.supportChat = true;
    made.user!.supportAccountName = 'Chef';
    made.admin!.supportChat = true;
    made.admin!.supportAccountName = 'Spieler';
    await say(3, 'Ich brauche Hilfe');
    expect(notes(1).at(-1)).toMatchObject({ header: 'Support Chat', text: 'Spieler: Ich brauche Hilfe' });
    await say(3, '/ooc test');
    expect(notes(3).filter((n) => n.header === 'OOC')).toHaveLength(0);
    await say(3, '/close');
    expect(made.user!.supportChat).toBe(false);
    expect(made.admin!.supportChat).toBe(false);
  });

  it('/ooc erreicht nur Spieler im Umkreis von 10 m', async () => {
    await say(1, '/ooc moin');
    expect(notes(2).at(-1)).toMatchObject({ header: 'OOC', text: 'Chef: moin ' });
    expect(notes(3)).toHaveLength(0);
  });

  it('/weather prüft Rechte und Format', async () => {
    await say(2, '/weather rain');
    await say(1, '/weather rain;drop');
    expect(emitted.filter((e) => e.name === 'player_weather')).toHaveLength(0);
    await say(1, '/weather rain');
    expect(emitted.find((e) => e.name === 'player_weather')).toMatchObject({ target: -1, args: ['RAIN'] });
  });

  it('/dropmoney zieht nur vorhandenes Bargeld ab', async () => {
    made.user!.moneyHand = 50;
    await say(3, '/dropmoney 80');
    expect(made.user!.moneyHand).toBe(50);
    await say(3, '/dropmoney 12,5');
    expect(made.user!.moneyHand).toBe(37); // Phase 3: 12,5 → 13 $
  });

  it('repariert doppelt kodierte Umlaute (/fixdb)', async () => {
    const { stringIsWrong, replaceWrongString } = await import('../src/server/admin/commands/database');
    expect(stringIsWrong('GrÃ¼n')).toBe(true);
    expect(replaceWrongString('GrÃ¼ÃŸe')).toBe('Grüße');
  });
});
