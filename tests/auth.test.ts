import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { characterBelongsToAccount, evaluateBan, loadCharacterList, recordIdentifiers } from '../src/server/auth/accounts';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { checkPassword, legacySha1 } from '../src/server/core/password';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../src/shared/datetime';
import { md5 } from '../src/shared/md5';
import { recordSql } from './support/sql-record';

class ScriptedDb implements Queryable {
  calls: { sql: string; params: readonly SqlParam[] }[] = [];
  constructor(private readonly answer: (sql: string, p: readonly SqlParam[]) => Row[]) {}
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    this.calls.push({ sql, params });
    recordSql(sql, params);
    return this.answer(sql, params) as T[];
  }
  async execute(sql: string, params: readonly SqlParam[] = []) {
    this.calls.push({ sql, params });
    recordSql(sql, params);
    return { affectedRows: 1, insertId: 0 };
  }
}

describe('md5 (Port der Client-Funktion)', () => {
  it.each(['', 'a', 'passwort123', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(200), 'Ümläüt!§$']) ('stimmt für %j mit node:crypto überein (latin1)', (s) => {
    expect(md5(s)).toBe(createHash('md5').update(Buffer.from(s, 'latin1')).digest('hex'));
  });
  it('Bestandskette SHA1(md5(pw)) wird akzeptiert und zum Upgrade markiert', async () => {
    const stored = legacySha1(md5('geheim'));
    await expect(checkPassword(md5('geheim'), stored, null)).resolves.toEqual({ ok: true, needsUpgrade: true });
    await expect(checkPassword(md5('falsch'), stored, null)).resolves.toEqual({ ok: false, needsUpgrade: false });
  });
  it('SEC-09: mit scrypt-Hash zählt nur scrypt; ein noch vorhandener Althash wird zum Leeren markiert', async () => {
    const { hashPassword } = await import('../src/server/core/password');
    const v2 = await hashPassword(md5('geheim'));
    await expect(checkPassword(md5('geheim'), legacySha1(md5('geheim')), v2)).resolves.toEqual({ ok: true, needsUpgrade: true });
    await expect(checkPassword(md5('geheim'), '', v2)).resolves.toEqual({ ok: true, needsUpgrade: false });
    // Althash allein reicht nicht mehr, sobald scrypt existiert
    await expect(checkPassword(md5('falsch'), legacySha1(md5('falsch')), v2)).resolves.toMatchObject({ ok: false });
  });
});

describe('Datumswerte', () => {
  it('liest MySQL-Strings und Nullwerte', () => {
    expect(parseDbDate(null)).toBeNull();
    expect(parseDbDate('0000-00-00 00:00:00')).toBeNull();
    expect(parseDbDate('kaputt')).toBeNull();
    const d = parseDbDate('2026-12-24 18:30:05')!;
    expect(formatGermanDateTime(d)).toBe('24.12.2026 18:30:05');
    expect(toDbDateTime(d)).toBe('2026-12-24 18:30:05');
  });
});

describe('evaluateBan (PlayerConnected.checkBanned/checkTimeBanned)', () => {
  const now = new Date(2026, 11, 11, 12, 0, 0);
  it('Permabann hat Vorrang', () => {
    expect(evaluateBan({ banned: 1, timeban: '2030-01-01 00:00:00' }, now)).toEqual({ banned: true, reason: 'Du bist gebannt!' });
  });
  it('laufender Zeitbann mit Ablaufdatum', () => {
    expect(evaluateBan({ banned: 0, timeban: '2026-12-12 08:00:00' }, now)).toEqual({ banned: true, reason: 'Du hast noch einen Bann! Ablauf: 12.12.2026 08:00:00' });
  });
  it('abgelaufener oder leerer Zeitbann', () => {
    expect(evaluateBan({ banned: 0, timeban: '2026-12-10 08:00:00' }, now).banned).toBe(false);
    expect(evaluateBan({ banned: null, timeban: null }, now).banned).toBe(false);
    expect(evaluateBan({ banned: 0, timeban: '0000-00-00 00:00:00' }, now).banned).toBe(false);
  });
});

describe('Charakterliste (login_sendInformation)', () => {
  it('liefert das Bestandsformat inkl. Kleidung und Skin (letzte Zeile gewinnt)', async () => {
    const q = new ScriptedDb((sql, p) => {
      if (sql.includes('FROM `characters`')) {
        expect(p).toEqual([7]);
        return [{ id: 3, firstname: 'Max', lastname: 'Muster', moneyHand: 10.5, moneyBank: 200, level: 2, exp: 5, gender: 1 }];
      }
      if (sql.includes('character_cloth')) return [{ cloth_slot: 11, cloth_drawable: 4, cloth_texture: 0 }];
      if (sql.includes('character_skin'))
        return [
          { mother: 1, father: 2, shape: 0.5, skin: 0.5, hairPrimary: 1, hairSecondary: 1, eyeColor: 1 },
          { mother: 21, father: 0, shape: 0.3, skin: 0.7, hairPrimary: 3, hairSecondary: 4, eyeColor: 5 },
        ];
      return [];
    });
    const list = await loadCharacterList(q, 7);
    expect(list).toEqual([
      {
        id: 3,
        name: 'Max Muster',
        money: 10.5,
        moneyBank: 200,
        level: 2,
        exp: 5,
        cloth: [{ component: 11, drawable: 4, texture: 0 }],
        gender: true,
        skin: { mother: 21, father: 0, shape: 0.3, skin: 0.7, hairPrimary: 3, hairSecondary: 4, eyeColor: 5 },
      },
    ]);
  });

  it('Besitzprüfung fragt Charakter und Account gemeinsam ab', async () => {
    const q = new ScriptedDb(() => []);
    await expect(characterBelongsToAccount(q, 99, 7)).resolves.toBe(false);
    expect(q.calls[0]!.params).toEqual([99, 7]);
  });

  it('speichert Identifier ohne IP-Adresse', async () => {
    const q = new ScriptedDb(() => []);
    await recordIdentifiers(q, 7, ['license:abc', 'ip:1.2.3.4', 'discord:42', 'kaputt'], ['3:tok']);
    const params = q.calls.map((c) => c.params);
    expect(params).toEqual([
      [7, 'license', 'abc'],
      [7, 'discord', '42'],
      [7, '3:tok'],
    ]);
  });
});
