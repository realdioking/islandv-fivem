import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

/** PLAYERARG 16.12.2026: Befehlsziel als „Vorname Nachname“ ODER „Accountname“. Ingame nicht getestet. */
Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb, on: () => undefined, onNet: () => undefined, emitNet: () => undefined });

let L: typeof import('../src/server/character/lookup');
let chars: Map<number, unknown>;
const sql: { q: string; p: unknown[] }[] = [];
let dbRows: (q: string, p: unknown[]) => unknown[] = () => [];

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ query: async (q: string, p: unknown[] = []) => (sql.push({ q, p }), dbRows(q, p)), execute: async () => ({ affectedRows: 0, insertId: 0 }) } as never);
  chars = (await import('../src/server/character/character')).characters as never;
  L = await import('../src/server/character/lookup');
  const mk = (accountId: number, firstname: string, lastname: string, accountName: string) =>
    chars.set(accountId, { accountId, characterId: accountId * 10, firstname, lastname, player: { accountName } });
  mk(1, 'Max', 'Mustermann', 'maxi');
  mk(2, 'Erika', 'Muster', 'eri');
});

describe('takeOnlineTarget', () => {
  it('findet per Vor- und Nachname (2 Wörter) und per Accountname (1 Wort), Groß-/Kleinschreibung egal', () => {
    const a = L.takeOnlineTarget(['/sf', 'max', 'mustermann', '2', '5']);
    expect(a.used).toBe(2);
    expect((a.target as { accountId: number }).accountId).toBe(1);
    const b = L.takeOnlineTarget(['/sf', 'ERI', '2', '5']);
    expect(b.used).toBe(1);
    expect((b.target as { accountId: number }).accountId).toBe(2);
    expect(L.takeOnlineTarget(['/x', 'nix', 'da']).target).toBeUndefined();
  });

  it('Start-Index für Unterbefehle (/ev points, /setped)', () => {
    const t = L.takeOnlineTarget(['/ev', 'points', 'maxi', '5'], 2);
    expect(t.used).toBe(1);
    expect(t.target).toBeDefined();
  });
});

describe('SELFTARGET – ohne Ziel = man selbst', () => {
  it('genau die übrigen Argumente → Ausführender, sonst normale Suche', () => {
    const self = chars.get(2) as never;
    expect(L.takeTargetOrSelf(['/sf', '2', '13'], self, 1, 2)).toMatchObject({ target: self, used: 0 });
    expect(L.takeTargetOrSelf(['/heal'], self, 1, 0)).toMatchObject({ target: self, used: 0 });
    const other = L.takeTargetOrSelf(['/heal', 'maxi'], self, 1, 0);
    expect(other.used).toBe(1);
    expect((other.target as { accountId: number }).accountId).toBe(1);
    expect(L.selfTarget(self)).toMatchObject({ accountId: 2, characterId: 20, used: 0 });
  });

  it('Befehle nutzen das Selbst-Ziel', () => {
    const rights = readFileSync('src/server/admin/commands/rights.ts', 'utf8');
    expect(rights).toContain("check.length === 3 ? { player: p, used: 0 as const }"); // /sf 2 13
    expect(rights.match(/selfTarget\(c\)/g)).toHaveLength(3); // /setfs, /remfs, /unsuspend
    for (const f of ['admin/commands/player.ts', 'admin/commands/recovery.ts', 'admin/commands/items.ts', 'admin/commands/teleport.ts', 'admin/commands/fraction-ranks.ts', 'admin/commands/world.ts', 'events/halloween.ts', 'events/event-framework.ts']) {
      expect(readFileSync(`src/server/${f}`, 'utf8'), f).toContain('takeTargetOrSelf(check, c,');
    }
  });
});

describe('resolveTargetArgs (online oder Datenbank)', () => {
  it('online zuerst, ohne Datenbank', async () => {
    sql.length = 0;
    const r = await L.resolveTargetArgs(['/remfs', 'erika', 'muster']);
    expect(r.ok && r.target.online && r.target.used).toBe(2);
    expect(sql).toHaveLength(0);
  });

  it('offline: erst Name, dann Accountname; mehrere Charaktere je nach requireCharacter', async () => {
    dbRows = (q, p) => (q.includes('c.`firstname` = ?') ? [] : p[0] === 'offacc' ? [{ account_id: 7, character_id: 70, firstname: 'A', lastname: 'B', username: 'offacc' }, { account_id: 7, character_id: 71, firstname: 'C', lastname: 'D', username: 'offacc' }] : []);
    const strict = await L.resolveTargetArgs(['/setfs', 'offacc', '3'], 1, { requireCharacter: true });
    expect(strict).toEqual({ ok: false, error: L.TARGET_AMBIGUOUS, used: 1 });
    const loose = await L.resolveTargetArgs(['/unban', 'offacc']);
    expect(loose.ok && loose.target).toMatchObject({ accountId: 7, characterId: null, displayName: 'offacc', used: 1 });
    dbRows = (q) => (q.includes('c.`firstname` = ?') ? [{ account_id: 8, character_id: 80, firstname: 'Off', lastname: 'Line', username: 'ol' }] : []);
    const byName = await L.resolveTargetArgs(['/unsuspend', 'off', 'line']);
    expect(byName.ok && byName.target).toMatchObject({ accountId: 8, characterId: 80, used: 2 });
    dbRows = () => [];
    expect(await L.resolveTargetArgs(['/x', 'weg'])).toEqual({ ok: false, error: L.TARGET_NOT_FOUND, used: 1 });
  });
});

describe('Befehle nutzen die gemeinsame Zielsuche', () => {
  it('keine reine Namenssuche mehr in Befehlen', () => {
    const files = ['admin/commands/rights.ts', 'admin/commands/player.ts', 'admin/commands/teleport.ts', 'admin/commands/moderation.ts', 'admin/commands/items.ts', 'admin/commands/recovery.ts', 'admin/commands/teamchat.ts', 'admin/commands/world.ts', 'admin/commands/fraction-ranks.ts', 'admin/tools.ts', 'events/event-framework.ts', 'events/halloween.ts', 'world/wedding.ts'];
    for (const f of files) expect(readFileSync(`src/server/${f}`, 'utf8'), f).not.toContain('findCharacterByName(');
    const sf = readFileSync('src/server/admin/commands/rights.ts', 'utf8');
    expect(sf).toContain('takeOnlinePlayer(check)');
    const warn = readFileSync('src/server/admin/commands/warn.ts', 'utf8');
    expect(warn.match(/takeJailTarget\(words\)/g)).toHaveLength(2);
  });
});
