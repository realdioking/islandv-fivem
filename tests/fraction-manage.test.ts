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
