import { describe, expect, it } from 'vitest';
import { FRACTION_TYPES, freeFractionId, nameFormatError as nameError, PROTECTED_FRACTION_MAX } from '../src/shared/fraction-manage-rules';
import { colorByKey, FRACTION_COLORS, rgbOfBlip } from '../src/shared/fraction-colors';
import { planGuild, type GuildMember, type GuildRole } from '../src/server/discord-bot/role-sync';

describe('FRAKVERW: Fraktionen anlegen/archivieren (17.12.2026)', () => {
  it('ID nach Typ-Bereich, archivierte/belegte IDs zählen', () => {
    const gang = FRACTION_TYPES.find((t) => t.key === 'gang')!;
    expect(freeFractionId(gang, [11, 12, 13, 14])).toBe(15);
    expect(freeFractionId(gang, Array.from({ length: 20 }, (_, i) => 11 + i))).toBeNull();
    const staat = FRACTION_TYPES.find((t) => t.key === 'staat')!;
    expect(freeFractionId(staat, [1, 2, 3, 4, 5, 6, 7])).toBe(8);
    expect(PROTECTED_FRACTION_MAX).toBe(7);
  });
  it('Namen: Länge und Zeichen', () => {
    expect(nameError('ab')).toMatch(/3–40/);
    expect(nameError('Los Santos <script>')).toMatch(/nur Buchstaben/);
    expect(nameError('Marabunta Grande 13')).toBeNull();
  });
  it('Farben: Blip ↔ Discord eindeutig', () => {
    expect(new Set(FRACTION_COLORS.map((c) => c.blip)).size).toBe(FRACTION_COLORS.length);
    expect(rgbOfBlip(colorByKey('rot')!.blip)).toBe(0xe03232);
    expect(rgbOfBlip(999)).toBe(0);
  });
  it('archivierte Fraktion: Rolle wird entzogen, niemandem gegeben', () => {
    const roles: GuildRole[] = [{ id: 'g', name: 'The Gentlemans', position: 2 }, { id: 'bad', name: 'Badfraktion', position: 1 }];
    const members: GuildMember[] = [{ userId: '100000000000000001', roles: ['g', 'bad'] }];
    const acc = { accountId: 1, discordId: '100000000000000001', adminLevel: 0, extraRoles: new Set<string>(), factions: [{ id: 11, rank: 3 }], wasTeam: false };
    const p = planGuild('faction', roles, members, new Map([[acc.discordId, acc]]), [{ id: 11, name: 'The Gentlemans', archived: true }], { exemptAdminLevel: 6, ownerId: '1', botId: '2' });
    expect(p.changes[0]?.remove.map((r) => r.name).sort()).toEqual(['Badfraktion', 'The Gentlemans']);
  });
});

describe('ADMINRANG: eigene Ränge auf dem Discord (17.12.2026)', () => {
  const ranks = [
    { id: 3, name: 'Supporter', level: 3, builtin: true },
    { id: 8, name: 'Projektleiter', level: 8, builtin: true },
    { id: 9, name: 'Senior Supporter', level: 3, color: 0x72cc72 },
    { id: 10, name: 'Alter Rang', level: 3, archived: true },
  ];
  const roles: GuildRole[] = [
    { id: 'sup', name: 'Supporter', position: 3 },
    { id: 'ssup', name: 'Senior Supporter', position: 4 },
    { id: 'old', name: 'Alter Rang', position: 2 },
    { id: 'team', name: 'Team', position: 1 },
  ];
  const acc = (rankId: number | null) => ({ accountId: 1, discordId: '100000000000000001', adminLevel: 3, extraRoles: new Set<string>(), factions: [], wasTeam: true, rankId });
  const plan = (rankId: number | null, have: string[]) =>
    planGuild('main', roles, [{ userId: '100000000000000001', roles: have }], new Map([['100000000000000001', acc(rankId)]]), [], { exemptAdminLevel: 6, ranks, ownerId: '1', botId: '2' });
  it('eigener Rang statt Grundrang, archivierter Rang wird entzogen', () => {
    const p = plan(9, ['sup', 'old']);
    expect(p.changes[0]?.add.map((r) => r.name).sort()).toEqual(['Senior Supporter', 'Team']);
    expect(p.changes[0]?.remove.map((r) => r.name).sort()).toEqual(['Alter Rang', 'Supporter']);
  });
  it('archivierter eigener Rang → Grundrang der Stufe', () => {
    const p = plan(10, []);
    expect(p.changes[0]?.add.map((r) => r.name).sort()).toEqual(['Supporter', 'Team']);
  });
});
