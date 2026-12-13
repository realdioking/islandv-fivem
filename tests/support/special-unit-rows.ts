import type { Row, SqlParam } from '../../src/server/core/db';

/**
 * 13.12.2026: Antworten einer Test-DB für die Sperrabfragen des Special-Unit-Kerns (src/server/fraction/special-unit.ts)
 * aus den Online-Testcharakteren – damit bestehende Fake-DBs (laptop-lspd/-fib/-gov …) die Unit-Mitgliedschaft
 * weiter durchspielen können. `offline` liefert Zeilen für Charaktere, die nur in der DB stehen.
 * Gibt undefined zurück, wenn die Abfrage nicht dazugehört (dann antwortet die Fake-DB wie bisher).
 */
type CharLike = {
  characterId: number;
  accountId: number;
  firstname: string;
  lastname: string;
  fractionId: number;
  fracRank: number;
  gtf: boolean;
  unitCommander: boolean;
  swatchief: boolean;
  hrtchief: boolean;
  secrservchief: boolean;
  sfchief: boolean;
  swatcn: string;
  hrtcn: string;
  sfcn: string;
  secrservcn: string;
};
const CHIEF: Record<number, 'swatchief' | 'hrtchief' | 'secrservchief' | 'sfchief'> = { 2: 'swatchief', 3: 'hrtchief', 6: 'secrservchief', 7: 'sfchief' };
const CN: Record<number, 'swatcn' | 'hrtcn' | 'secrservcn' | 'sfcn'> = { 2: 'swatcn', 3: 'hrtcn', 6: 'secrservcn', 7: 'sfcn' };

export function specialUnitRows(sql: string, params: readonly SqlParam[], online: Iterable<CharLike>, offline: Row[] = []): Row[] | undefined {
  if (sql.includes('AS `chief`') && sql.includes('FOR UPDATE')) {
    const id = Number(params[0]);
    for (const c of online) {
      if (c.characterId !== id) continue;
      return [
        {
          id: c.characterId,
          account_id: c.accountId,
          firstname: c.firstname,
          lastname: c.lastname,
          fractionID: c.fractionId,
          fracRank: c.fracRank,
          gtf: c.gtf ? 1 : 0,
          chief: CHIEF[c.fractionId] && c[CHIEF[c.fractionId]!] ? 1 : 0,
          unit_commander: c.unitCommander ? 1 : 0,
          codename: CN[c.fractionId] ? c[CN[c.fractionId]!] : '',
        },
      ];
    }
    return offline.filter((r) => Number(r.id) === id);
  }
  if (sql.includes('FROM `characters` WHERE `fractionID` = ?') && sql.includes('FOR UPDATE')) return [];
  if (sql.includes('INSERT INTO `log_special_unit`')) return [];
  return undefined;
}
