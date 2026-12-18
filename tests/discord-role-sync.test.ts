import { describe, expect, it } from 'vitest';
import { describePlan, entitled, kicksAllowed, removalsAllowed, mergeAccounts, planGuild, type AccountState, type GuildMember, type GuildRole } from '../src/server/discord-bot/role-sync';

/** DISCORDSYNC 17.12.2026: Spiel → Discord-Rollen (Haupt-, Team-, Fraktions-Discord) */
const role = (id: string, name: string, extra: Partial<GuildRole> = {}): GuildRole => ({ id, name, position: 1, ...extra });
const MAIN_ROLES = [
  role('r8', 'Projektleiter'),
  role('r7', 'Manager'),
  role('r6', 'Superadministrator'),
  role('r5', 'Administrator'),
  role('r4', 'Moderator'),
  role('r3', 'Supporter'),
  role('r1', 'Gamedesigner'),
  role('rt', 'Team'),
  role('rtv', 'Teamverwaltung'),
  role('rfv', 'Fraktionsverwaltung'),
  role('rl', 'Leader'),
  role('rh', 'Ehrenmitglied'),
  role('rdev', 'Entwickler'),
  role('rb', 'Bürger'),
  role('rbot', 'IslandV', { managed: true }),
];
const acc = (over: Partial<AccountState> & { discordId: string }): AccountState => ({ accountId: Number(over.discordId.slice(-3)), adminLevel: 0, extraRoles: new Set(), factions: [], wasTeam: false, ...over });
const D = (n: number) => `1000000000000000${String(n).padStart(3, '0')}`;
const OPTS = { exemptAdminLevel: 6, ownerId: D(999) };
const accounts = (...list: AccountState[]) => new Map(list.map((a) => [a.discordId, a]));

describe('Haupt-Discord', () => {
  it('Adminrang + Team + Zusatzrollen; fremde Rollen (Entwickler, Bürger) bleiben unangetastet', () => {
    const members: GuildMember[] = [{ userId: D(1), roles: ['rb', 'rdev', 'r3'] }];
    const p = planGuild('main', MAIN_ROLES, members, accounts(acc({ discordId: D(1), adminLevel: 5, extraRoles: new Set(['frakver', 'eventver']) })), [], OPTS);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0]!.add.map((r) => r.name).sort()).toEqual(['Administrator', 'Fraktionsverwaltung', 'Team']);
    expect(p.changes[0]!.remove.map((r) => r.name)).toEqual(['Supporter']);
    expect(p.missingRoles).toEqual(['Eventverwaltung']);
    expect(p.kicks).toHaveLength(0);
  });

  it('Fraktionsrang ≥ 10 → Leader; ehemaliges Team (Historie oder Team-Rolle gesehen) → Ehrenmitglied statt Teamrollen', () => {
    const members: GuildMember[] = [
      { userId: D(2), roles: [] },
      { userId: D(3), roles: ['r4', 'rt'] }, // trägt noch Teamrollen, ingame kein Team mehr
      { userId: D(4), roles: ['rl'] }, // Leader-Rolle, aber nur Rang 9
    ];
    const p = planGuild(
      'main',
      MAIN_ROLES,
      members,
      accounts(acc({ discordId: D(2), factions: [{ id: 2, rank: 10 }] }), acc({ discordId: D(3) }), acc({ discordId: D(4), factions: [{ id: 12, rank: 9 }] })),
      [],
      OPTS,
    );
    const by = new Map(p.changes.map((c) => [c.userId, c]));
    expect(by.get(D(2))!.add.map((r) => r.name)).toEqual(['Leader']);
    expect(by.get(D(3))!.add.map((r) => r.name)).toEqual(['Ehrenmitglied']);
    expect(by.get(D(3))!.remove.map((r) => r.name).sort()).toEqual(['Moderator', 'Team']);
    expect(by.get(D(4))!.remove.map((r) => r.name)).toEqual(['Leader']);
    expect(p.seenTeam).toEqual([3]);
  });

  it('nicht verknüpfte Nutzer, Bots und Eigentümer werden nie geändert; im Haupt-Discord wird nie gekickt', () => {
    const members: GuildMember[] = [
      { userId: D(5), roles: ['r8'] },
      { userId: D(6), roles: ['r8'], bot: true },
      { userId: D(999), roles: ['r8'] },
    ];
    const p = planGuild('main', MAIN_ROLES, members, accounts(acc({ discordId: D(999) })), [], OPTS);
    expect(p.changes).toHaveLength(0);
    expect(p.kicks).toHaveLength(0);
    expect(p.unlinked).toBe(1);
    expect(p.invites).toHaveLength(0);
  });

  it('ALPHAREWARD: Alpha-Teilnahme → „Alpha-Tester“; ohne Teilnahme wird sie entzogen; fehlt die Rolle im Discord → gemeldet', () => {
    const roles = [...MAIN_ROLES, role('ra', 'Alpha-Tester')];
    const p = planGuild('main', roles, [{ userId: D(8), roles: [] }, { userId: D(9), roles: ['ra'] }], accounts(acc({ discordId: D(8), alphaTester: true }), acc({ discordId: D(9) })), [], OPTS);
    const by = new Map(p.changes.map((c) => [c.userId, c]));
    expect(by.get(D(8))!.add.map((r) => r.name)).toEqual(['Alpha-Tester']);
    expect(by.get(D(9))!.remove.map((r) => r.name)).toEqual(['Alpha-Tester']);
    const missing = planGuild('main', MAIN_ROLES, [{ userId: D(8), roles: [] }], accounts(acc({ discordId: D(8), alphaTester: true })), [], OPTS);
    expect(missing.missingRoles).toContain('Alpha-Tester');
    // mehrere Accounts je Discord-ID: einer reicht
    expect(mergeAccounts([acc({ discordId: D(8) }), acc({ discordId: D(8), alphaTester: true })]).alphaTester).toBe(true);
  });

  it('wieder Team → Ehrenmitglied fällt weg', () => {
    const p = planGuild('main', MAIN_ROLES, [{ userId: D(7), roles: ['rh'] }], accounts(acc({ discordId: D(7), adminLevel: 3, wasTeam: true })), [], OPTS);
    expect(p.changes[0]!.remove.map((r) => r.name)).toEqual(['Ehrenmitglied']);
    expect(p.changes[0]!.add.map((r) => r.name).sort()).toEqual(['Supporter', 'Team']);
  });
});

describe('Team-Discord', () => {
  it('kein Team mehr → Kick; Team, aber nicht drin → Einladung; Zusatzrolle allein zählt als Team', () => {
    const members: GuildMember[] = [{ userId: D(10), roles: ['r4', 'rt'] }];
    const p = planGuild(
      'team',
      MAIN_ROLES,
      members,
      accounts(acc({ discordId: D(10), wasTeam: true }), acc({ discordId: D(11), adminLevel: 3 }), acc({ discordId: D(12), extraRoles: new Set(['teamver']) }), acc({ discordId: D(13) })),
      [],
      OPTS,
    );
    expect(p.kicks.map((k) => k.userId)).toEqual([D(10)]);
    expect(p.invites.map((i) => i.discordId)).toEqual([D(11), D(12)]);
  });
});

describe('Fraktions-Discord', () => {
  const FACTIONS = [
    { id: 2, name: 'SAPD' },
    { id: 12, name: 'Ballas' },
  ];
  const ROLES = [role('f2', 'SAPD'), role('f2l', 'SAPD Leader'), role('f12', 'Ballas'), role('gl', 'Leader')];

  it('Rolle je Fraktion, eigene Leader-Rolle (sonst allgemeine „Leader“), Fraktionswechsel tauscht die Rolle', () => {
    const members: GuildMember[] = [
      { userId: D(20), roles: ['f12'] },
      { userId: D(21), roles: [] },
    ];
    const p = planGuild(
      'faction',
      ROLES,
      members,
      accounts(acc({ discordId: D(20), factions: [{ id: 2, rank: 11 }] }), acc({ discordId: D(21), factions: [{ id: 12, rank: 10 }] })),
      FACTIONS,
      OPTS,
    );
    const by = new Map(p.changes.map((c) => [c.userId, c]));
    expect(by.get(D(20))!.add.map((r) => r.name).sort()).toEqual(['SAPD', 'SAPD Leader']);
    expect(by.get(D(20))!.remove.map((r) => r.name)).toEqual(['Ballas']);
    expect(by.get(D(21))!.add.map((r) => r.name).sort()).toEqual(['Ballas', 'Leader']);
  });

  it('ohne Fraktion → Kick, außer Fraktionsverwaltung oder Adminrang ≥ Ausnahme (Rollen werden trotzdem entzogen)', () => {
    const members: GuildMember[] = [
      { userId: D(30), roles: ['f2'] },
      { userId: D(31), roles: ['f2'] },
      { userId: D(32), roles: [] },
      { userId: D(33), roles: [] },
    ];
    const p = planGuild(
      'faction',
      ROLES,
      members,
      accounts(acc({ discordId: D(30) }), acc({ discordId: D(31), extraRoles: new Set(['frakver']) }), acc({ discordId: D(32), adminLevel: 6 }), acc({ discordId: D(33), adminLevel: 5 })),
      FACTIONS,
      OPTS,
    );
    expect(p.kicks.map((k) => k.userId).sort()).toEqual([D(30), D(33)]);
    expect(p.changes.map((c) => [c.userId, c.remove.map((r) => r.name)])).toEqual([[D(31), ['SAPD']]]);
    expect(entitled('faction', acc({ discordId: D(34), adminLevel: 8 }), OPTS)).toBe('exempt');
  });
});

describe('Fraktions-Discord wie im IslandV-Fraktions-Discord (17.12.2026)', () => {
  const ROLES = [
    role('pl', 'Projektleiter'),
    role('sa', 'Superadministrator'),
    role('fv', 'Fraktionsverwaltung'),
    role('army', 'United States Army [NOCH NICHT!]'),
    role('pd', 'San Andreas Police Department'),
    role('vagos', 'Los Santos Vagos'),
    role('gl', 'Leader'),
    role('st', 'Staatsfraktion'),
    role('bad', 'Badfraktion'),
  ];
  const FACTIONS = [
    { id: 2, name: 'San Andreas Police Department' },
    { id: 7, name: 'United States Army' },
    { id: 13, name: 'Los Santos Vagos' },
    { id: 5, name: 'Newsreporter' },
  ];
  it('Gruppenrolle Staat/Bad, Leader allgemein, Zusatz in eckigen Klammern egal, Teamränge nur soweit vorhanden', () => {
    const members: GuildMember[] = [
      { userId: D(50), roles: [] },
      { userId: D(51), roles: [] },
      { userId: D(52), roles: [] },
    ];
    const p = planGuild(
      'faction',
      ROLES,
      members,
      accounts(acc({ discordId: D(50), factions: [{ id: 7, rank: 10 }] }), acc({ discordId: D(51), factions: [{ id: 13, rank: 3 }] }), acc({ discordId: D(52), adminLevel: 8 })),
      FACTIONS,
      OPTS,
    );
    const by = new Map(p.changes.map((c) => [c.userId, c.add.map((r) => r.name).sort()]));
    expect(by.get(D(50))).toEqual(['Leader', 'Staatsfraktion', 'United States Army [NOCH NICHT!]']);
    expect(by.get(D(51))).toEqual(['Badfraktion', 'Los Santos Vagos']);
    expect(by.get(D(52))).toEqual(['Projektleiter']);
    expect(p.kicks).toHaveLength(0);
    expect(p.missingRoles).toEqual([]);
  });
});

describe('Sicherungen', () => {
  it('Massen-Kick-Sperre, mehrere Accounts je Discord-ID zusammengefasst, Plan als Text', () => {
    const plan = { kind: 'team' as const, changes: [], kicks: Array.from({ length: 4 }, (_, i) => ({ userId: D(i), accountId: i, reason: 'x' })), invites: [], seenTeam: [], missingRoles: [], unlinked: 0 };
    expect(kicksAllowed(plan, 10)).toBe(false);
    expect(kicksAllowed(plan, 20)).toBe(true);
    const rm = { ...plan, kicks: [], changes: Array.from({ length: 6 }, (_, i) => ({ userId: D(i), accountId: i, add: [], remove: [{ id: 'r3', name: 'Supporter' }] })) };
    expect(removalsAllowed(rm, 20)).toBe(false);
    expect(removalsAllowed(rm, 24)).toBe(true);
    const m = mergeAccounts([acc({ discordId: D(40), adminLevel: 3 }), acc({ discordId: D(40), factions: [{ id: 2, rank: 10 }], wasTeam: true })]);
    expect(m.adminLevel).toBe(3);
    expect(m.factions).toHaveLength(1);
    expect(m.wasTeam).toBe(true);
    expect(describePlan({ ...plan, kicks: plan.kicks.slice(0, 1) })).toEqual([`Kick Account 0 (Discord ${D(0)}): x`]);
  });
});
