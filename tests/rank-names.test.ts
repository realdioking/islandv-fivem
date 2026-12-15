import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RANKNAMES 15.12.2026 (fraction/rank-name-store.ts, fraction/rank-names.ts): eigene Rangbezeichnungen (Vorrang vor den
 * eingebauten), Speichern mit Prüfung, Meldung von Rangänderungen an Ausführenden, Betroffenen und Fraktion.
 */
const notes: { to: string; color: string; header: string; text: string }[] = [];
vi.mock('../src/server/core/notify', () => ({ notify: (p: { name: string }, color: string, header: string, text: string) => notes.push({ to: p.name, color, header, text }) }));
const chars: Record<string, unknown>[] = [];
vi.mock('../src/server/character/character', () => ({ characters: { values: () => chars.values() } }));
vi.mock('../src/server/fraction/core', () => ({ allFractions: () => [{ id: 0, name: 'Zivil' }, { id: 2, name: 'SAPD' }, { id: 13, name: 'Ballas' }].values() }));

const executed: { sql: string; params: readonly unknown[] }[] = [];
let rows: Record<string, unknown>[] = [];
const fakeDb = {
  async query() {
    return rows;
  },
  async execute(sql: string, params: readonly unknown[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};
const dbm = await import('../src/server/core/db');
dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
const S = await import('../src/server/fraction/rank-name-store');
const N = await import('../src/server/fraction/rank-names');
const settings = await import('../src/server/core/server-settings');
const { rankName } = await import('../src/server/interaction/documents');

const member = (name: string, characterId: number, fractionId: number) => ({ characterId, fractionId, firstname: name, lastname: 'X', player: { name } });

beforeEach(() => {
  S.clearCustomRankNames();
  settings.resetSettingValues();
  notes.length = 0;
  executed.length = 0;
  chars.length = 0;
  rows = [];
});

describe('Rangbezeichnungen', () => {
  it('eingebaute Bezeichnungen, eigene gehen vor (auch über documents.rankName)', () => {
    expect(rankName(2, 7)).toBe('Sergeant');
    expect(rankName(2, 0)).toBe('Rekrut');
    expect(rankName(13, 3)).toBe('');
    S.setCustomRankNames(13, new Map([[3, 'Soldier']]));
    expect(rankName(13, 3)).toBe('Soldier');
    expect(S.rankLabel(13, 3)).toBe('Rang 3 · Soldier');
    expect(S.rankLabel(13, 4)).toBe('Rang 4');
  });

  it('laden aus fraction_rank_name, ungültige Ränge verworfen', async () => {
    rows = [{ fraction_id: 2, rank: 5, name: 'Streifenführer' }, { fraction_id: 2, rank: 40, name: 'x' }, { fraction_id: 13, rank: 1, name: ' ' }];
    await N.loadRankNames(fakeDb as never);
    expect(rankName(2, 5)).toBe('Streifenführer');
    expect(rankName(2, 4)).toBe('Senior Officer');
  });

  it('Tabelle 0–12 mit aktueller und eingebauter Bezeichnung; Fraktionsauswahl ohne 0', () => {
    S.setCustomRankNames(2, new Map([[5, 'Streifenführer']]));
    const t = N.rankTable(2);
    expect(t).toHaveLength(13);
    expect(t[5]).toEqual({ rank: 5, name: 'Streifenführer', default: 'Corporal', custom: true });
    expect(t[4]).toEqual({ rank: 4, name: 'Senior Officer', default: 'Senior Officer', custom: false });
    expect(N.rankEditorFractions()).toEqual([[2, 'SAPD'], [13, 'Ballas']]);
  });

  it('speichern: geändert, leer/gleich eingebaut = entfernt, in einer Transaktion', async () => {
    S.setCustomRankNames(2, new Map([[5, 'Alt']]));
    expect(await N.saveRankNames(2, { 3: '  Streifen   Beamter ', 5: '', 7: 'Sergeant' }, 9)).toBe(2);
    expect(rankName(2, 3)).toBe('Streifen Beamter');
    expect(rankName(2, 5)).toBe('Corporal');
    expect(S.customRankNames(2).has(7)).toBe(false);
    expect(executed[0]!.sql).toContain('DELETE FROM `fraction_rank_name`');
    expect(executed.slice(1).map((e) => e.params)).toEqual([[2, 3, 'Streifen Beamter', 9]]);
    expect(await N.saveRankNames(2, { 3: 'Streifen Beamter' }, 9)).toBe(0);
  });

  it('speichern lehnt Unsinn ab', async () => {
    expect(await N.saveRankNames(99, { 1: 'A' }, 1)).toBe('Unbekannte Fraktion.');
    expect(await N.saveRankNames(2, { 13: 'A' }, 1)).toMatch(/Ungültiger Rang/);
    expect(await N.saveRankNames(2, { 1: 'x'.repeat(41) }, 1)).toMatch(/höchstens 40/);
    expect(await N.saveRankNames(2, { 1: '<b>' }, 1)).toMatch(/nur Buchstaben/);
    expect(await N.saveRankNames(2, { 1: 5 }, 1)).toMatch(/ungültige Eingabe/);
    expect(executed).toHaveLength(0);
  });

  it('Rangänderung: Ausführender, Betroffener und Fraktion mit Bezeichnung; andere Fraktion nicht', async () => {
    const boss = member('Boss', 1, 2);
    chars.push(boss, member('Tom', 2, 2), member('Ann', 3, 2), member('Fremd', 4, 3));
    N.announceRankChange({ fractionId: 2, characterId: 2, name: 'Tom X', oldRank: 6, newRank: 7, by: boss as never });
    expect(notes).toEqual([
      { to: 'Boss', color: 'green', header: 'Rangänderung', text: 'Du hast Tom X zu Rang 7 · Sergeant befördert.' },
      { to: 'Tom', color: 'green', header: 'Rangänderung', text: 'Du wurdest von Boss X zu Rang 7 · Sergeant befördert!' },
      { to: 'Ann', color: 'green', header: 'Fraktion', text: 'Tom X wurde zu Rang 7 · Sergeant befördert.' },
    ]);
    notes.length = 0;
    await settings.setSetting(fakeDb as never, 'fraction.rankChangeNotifyMembers', false, 1);
    N.announceRankChange({ fractionId: 2, characterId: 2, name: 'Tom X', oldRank: 7, newRank: 6, by: boss as never });
    expect(notes.map((n) => [n.to, n.color, n.text])).toEqual([
      ['Boss', 'red', 'Du hast Tom X zu Rang 6 · Senior Corporal herabgestuft.'],
      ['Tom', 'red', 'Du wurdest von Boss X zu Rang 6 · Senior Corporal herabgestuft!'],
    ]);
  });
});
