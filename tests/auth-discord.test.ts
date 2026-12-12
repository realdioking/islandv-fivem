import { describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { bindDiscord, findAccountByDiscord, isDiscordId } from '../src/server/auth/accounts';

/** Login-Name über die Discord-ID vorbelegen (Betreiberwunsch 12.12.2026) */
function fakeDb(accounts: { id: number; username: string; discordID: string }[]): Queryable & { executed: { sql: string; params: readonly SqlParam[] }[] } {
  const executed: { sql: string; params: readonly SqlParam[] }[] = [];
  return {
    executed,
    async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
      if (sql.includes('WHERE `discordID` = ? AND `id` <> ?')) return accounts.filter((a) => a.discordID === p[0] && a.id !== p[1]).map((a) => ({ id: a.id }) as unknown as T);
      if (sql.includes('WHERE `discordID` = ?')) return accounts.filter((a) => a.discordID === p[0]).map((a) => ({ ...a }) as unknown as T);
      return [];
    },
    async execute(sql: string, params: readonly SqlParam[] = []) {
      executed.push({ sql, params });
      const a = accounts.find((x) => x.id === params[1]);
      if (a && a.discordID === '0') {
        a.discordID = String(params[0]);
        return { affectedRows: 1, insertId: 0 };
      }
      return { affectedRows: 0, insertId: 0 };
    },
  };
}
const ID = '123456789012345678';

describe('Discord-Abgleich beim Verbinden', () => {
  it('nur gültige Snowflakes', () => {
    expect(isDiscordId(ID)).toBe(true);
    expect(isDiscordId('0')).toBe(false);
    expect(isDiscordId("1 OR 1=1")).toBe(false);
  });
  it('findet das Konto nur bei genau einem Treffer', async () => {
    expect((await findAccountByDiscord(fakeDb([{ id: 46, username: 'realdioji', discordID: ID }]), ID))?.username).toBe('realdioji');
    expect(await findAccountByDiscord(fakeDb([{ id: 1, username: 'a', discordID: ID }, { id: 2, username: 'b', discordID: ID }]), ID)).toBeNull();
    expect(await findAccountByDiscord(fakeDb([]), ID)).toBeNull();
  });
  it('übernimmt die ID nach dem Login nur für Konten ohne ID und wenn kein anderes Konto sie trägt', async () => {
    const db1 = fakeDb([{ id: 5, username: 'neu', discordID: '0' }]);
    expect(await bindDiscord(db1, 5, ID)).toBe(true);
    const db2 = fakeDb([{ id: 5, username: 'neu', discordID: '0' }, { id: 46, username: 'realdioji', discordID: ID }]);
    expect(await bindDiscord(db2, 5, ID)).toBe(false);
    expect(db2.executed).toHaveLength(0);
    const db3 = fakeDb([{ id: 5, username: 'alt', discordID: '999999999999999999' }]);
    expect(await bindDiscord(db3, 5, ID)).toBe(false);
  });
});
