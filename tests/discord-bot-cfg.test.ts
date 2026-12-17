import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCfg, splitCfgLine } from '../src/server/discord-bot/cfg';

/** DISCORDBOT 17.12.2026: Bot-Dienst liest dieselben Convars wie der Spielserver (server.cfg + exec secrets.cfg) */
describe('Discord-Bot: cfg lesen', () => {
  it('zerlegt Zeilen mit Anführungszeichen und Kommentaren', () => {
    expect(splitCfgLine('set islandv_x "a b c" # Kommentar')).toEqual(['set', 'islandv_x', 'a b c']);
    expect(splitCfgLine('setr islandv_y 5 // Kommentar')).toEqual(['setr', 'islandv_y', '5']);
    expect(splitCfgLine('# nur Kommentar')).toEqual([]);
    expect(splitCfgLine('set url "mysql://u:p@h/db"')).toEqual(['set', 'url', 'mysql://u:p@h/db']);
  });

  it('folgt exec relativ zur ersten cfg, spätere Werte gewinnen, fehlende Dateien gemeldet', () => {
    const base = join('/srv', 'data');
    const files: Record<string, string> = {
      [join(base, 'server.cfg')]: 'set islandv_discord_guild_id "1"\nexec secrets.cfg\nexec fehlt.cfg\nsets sv_projectName "IslandV"\n',
      [join(base, 'secrets.cfg')]: 'set islandv_discord_bot_token "TOKEN"\nset islandv_discord_guild_id "987654321098765432"\nexec server.cfg\n',
    };
    const read = (p: string) => {
      const t = files[p];
      if (t === undefined) throw new Error('ENOENT');
      return t;
    };
    const r = readCfg(join(base, 'server.cfg'), read);
    expect(r.vars.get('islandv_discord_bot_token')).toBe('TOKEN');
    expect(r.vars.get('islandv_discord_guild_id')).toBe('987654321098765432');
    expect(r.vars.get('sv_projectName')).toBe('IslandV');
    expect(r.missing).toEqual(['fehlt.cfg']);
    expect(readCfg(join(base, 'nix.cfg'), read).missing).toEqual([join(base, 'nix.cfg')]);
  });
});
