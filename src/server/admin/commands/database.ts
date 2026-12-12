import { db } from '../../core/db';
import { command } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';

const R = defineRights('Server', {
  fixdb: { label: '/fixdb – Datenbank-Reparaturbefehle ausführen', minRank: 7 },
});

/** ADM-01 / PLY-07 – Datenbankpflege (/fixdb). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerDatabaseCommands(): void {
  // /fixdb Tabelle Feld Schlüssel (Level 7+) – repariert doppelt kodierte Umlaute
  command('/fixdb', async ({ p, check }) => {
    if (!can(p, R.fixdb)) return;
    const [, table, field, unique] = check;
    const ident = /^[a-z0-9_]{1,64}$/;
    if (!table || !field || !unique || !ident.test(table) || !ident.test(field) || !ident.test(unique)) return;
    const rows = await db().query<Record<string, unknown>>(`SELECT \`${unique}\` AS k, \`${field}\` AS v FROM \`${table}\``);
    for (const r of rows) {
      if (typeof r.v !== 'string' || !stringIsWrong(r.v)) continue;
      await db().execute(`UPDATE \`${table}\` SET \`${field}\` = ? WHERE \`${unique}\` = ?`, [replaceWrongString(r.v), Number(r.k)]);
    }
  });
}

const MOJIBAKE: [string, string][] = [
  ['Ã¼', 'ü'],
  ['ÃŸ', 'ß'],
  ['Ã¶', 'ö'],
  ['Ã¤', 'ä'],
  ['Ãœ', 'Ü'],
  ['Ã–', 'Ö'],
  ['Ã„', 'Ä'],
  ['Â§', '§'],
];
export function stringIsWrong(s: string): boolean {
  return MOJIBAKE.some(([bad]) => s.includes(bad));
}
export function replaceWrongString(s: string): string {
  let out = s;
  for (const [bad, good] of MOJIBAKE) out = out.split(bad).join(good);
  return out;
}
