import { db } from '../core/db';
import { players, type IvPlayer } from '../core/player';
import { characterOf, characters, type Character } from './character';

/**
 * Suche nach Online-Spielern – ein Ort für alle Befehle und Events.
 * Vergleiche ohne Groß-/Kleinschreibung wie im Bestand (ToLower bzw. OrdinalIgnoreCase).
 */
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Online-Charakter per Vor- und Nachname. */
export function findCharacterByName(firstname: string, lastname: string): Character | undefined {
  for (const c of characters.values()) if (eq(c.firstname, firstname) && eq(c.lastname, lastname)) return c;
  return undefined;
}

/** Online-Charakter per Accountname (RAGE: player.Name). */
export function findCharacterByAccountName(accountName: string): Character | undefined {
  for (const c of characters.values()) if (eq(c.player.accountName ?? '', accountName)) return c;
  return undefined;
}

/** Accountmodus (ein Wort) oder Namensmodus (Vor- und Nachname). */
export function findCharacter(accountMode: boolean, first: string, last = ''): Character | undefined {
  return accountMode ? findCharacterByAccountName(first) : findCharacterByName(first, last);
}

/**
 * Spieler per Accountname oder RP-Name. Im Accountmodus auch ohne geladenen Charakter
 * (Muster aus /sa, /settv, /setfv).
 */
export function findPlayer(accountMode: boolean, accountName: string, firstname: string, lastname: string): IvPlayer | undefined {
  for (const p of players.all()) {
    if (accountMode) {
      if (eq(p.accountName ?? '', accountName)) return p;
    } else {
      const c = characterOf(p);
      if (c && eq(c.firstname, firstname) && eq(c.lastname, lastname)) return p;
    }
  }
  return undefined;
}

/* ---------- PLAYERARG 16.12.2026: Ziel als „Vorname Nachname“ ODER „Accountname“ ---------- */

/*
 * Betreiber 16.12.2026: „befehle die accountname oder charactername (vor und nachnamen) verlangen – immer beides“.
 * Vorher entschied jeder Befehl selbst – meist nur Vor- und Nachname, /sf nur Accountname/ID, andere über die Wortzahl
 * (fehleranfällig, sobald weitere Argumente folgen). Jetzt einheitlich ab Wort `start`:
 *   1. zwei Wörter = Vor- und Nachname eines Online-Charakters
 *   2. ein Wort = Accountname eines Online-Spielers (dessen geladener Charakter)
 *   3. (nur resolveTargetArgs) Datenbank: erst Vor- und Nachname, dann Accountname
 * `used` sagt, wie viele Wörter das Ziel belegt (1 oder 2); die weiteren Argumente folgen danach.
 */

export interface OnlineTargetArg {
  target: Character | undefined;
  /** belegte Wörter (bei nicht gefunden: 2, wenn ein zweites Wort da war – nur für die Fehlermeldung) */
  used: 1 | 2;
  /** Eingabe für Meldungen („Vorname Nachname“ bzw. Accountname) */
  label: string;
}

/** Online-Ziel aus args[start] (+ args[start+1]) – Name vor Accountname */
export function takeOnlineTarget(args: readonly string[], start = 1): OnlineTargetArg {
  const a = args[start] ?? '';
  const b = args[start + 1];
  if (a && b) {
    const byName = findCharacterByName(a, b);
    if (byName) return { target: byName, used: 2, label: `${a} ${b}` };
  }
  const byAccount = a ? findCharacterByAccountName(a) : undefined;
  if (byAccount) return { target: byAccount, used: 1, label: a };
  return { target: undefined, used: b ? 2 : 1, label: b ? `${a} ${b}` : a };
}

/**
 * SELFTARGET 16.12.2026 (Betreiber: „wenn ich <Vorname Nachname|Accountname> auslasse, wird man selbst ausgewählt“, z. B.
 * /sf 2 13): Folgen ab `start` genau `restCount` Wörter (nur die übrigen Argumente), ist das Ziel der Ausführende
 * (`used` 0). Sonst wie takeOnlineTarget. Nur für Befehle mit fester Argumentzahl nach dem Ziel.
 */
export function takeTargetOrSelf(args: readonly string[], self: Character, start: number, restCount: number): { target: Character | undefined; used: 0 | 1 | 2; label: string } {
  if (args.length - start === restCount) return { target: self, used: 0, label: `${self.firstname} ${self.lastname}` };
  return takeOnlineTarget(args, start);
}

/** Online-Spieler (auch ohne geladenen Charakter, z. B. in der Charakterauswahl) – für Account-Befehle */
export function takeOnlinePlayer(args: readonly string[], start = 1): { player: IvPlayer | undefined; used: 1 | 2; label: string } {
  const t = takeOnlineTarget(args, start);
  if (t.target) return { player: t.target.player, used: t.used, label: t.label };
  const a = args[start] ?? '';
  const p = a ? findPlayer(true, a, '', '') : undefined;
  if (p) return { player: p, used: 1, label: a };
  return { player: undefined, used: t.used, label: t.label };
}

/** Ziel online oder in der Datenbank */
export interface TargetRef {
  online?: Character;
  accountId: number;
  /** null: Account ohne Charakter bzw. mehrere Charaktere bei Accountname (siehe requireCharacter) */
  characterId: number | null;
  firstname: string;
  lastname: string;
  accountName: string;
  /** „Vorname Nachname“, sonst Accountname */
  displayName: string;
  /** belegte Wörter; 0 = man selbst (SELFTARGET) */
  used: 0 | 1 | 2;
}
export type TargetResult = { ok: true; target: TargetRef } | { ok: false; error: string; used: 1 | 2 };

export const TARGET_NOT_FOUND = 'Spieler nicht gefunden (Vor- und Nachname oder Accountname).';
export const TARGET_AMBIGUOUS = 'Dieser Account hat mehrere Charaktere – bitte Vor- und Nachname angeben.';

type TargetRow = {
  account_id: number;
  character_id: number | null;
  firstname: string | null;
  lastname: string | null;
  username: string | null;
};

function refOf(r: TargetRow, used: 1 | 2): TargetRef {
  const firstname = r.firstname ?? '';
  const lastname = r.lastname ?? '';
  const accountName = r.username ?? '';
  return { accountId: Number(r.account_id), characterId: r.character_id === null ? null : Number(r.character_id), firstname, lastname, accountName, displayName: firstname || lastname ? `${firstname} ${lastname}`.trim() : accountName, used };
}

/** SELFTARGET: der Ausführende als Ziel (Ergebnis wie resolveTargetArgs, `used` 0) */
export function selfTarget(c: Character): TargetRef {
  return { online: c, accountId: c.accountId, characterId: c.characterId, firstname: c.firstname, lastname: c.lastname, accountName: c.player.accountName ?? '', displayName: `${c.firstname} ${c.lastname}`, used: 0 };
}

/**
 * Ziel online oder offline (Datenbank). `requireCharacter`: Befehle, die einen bestimmten Charakter ändern, lehnen einen
 * Accountnamen mit mehreren Charakteren ab (TARGET_AMBIGUOUS); sonst genügt der Account (characterId dann null).
 */
export async function resolveTargetArgs(args: readonly string[], start = 1, opts: { requireCharacter?: boolean } = {}): Promise<TargetResult> {
  const t = takeOnlineTarget(args, start);
  if (t.target) {
    const c = t.target;
    return { ok: true, target: { online: c, accountId: c.accountId, characterId: c.characterId, firstname: c.firstname, lastname: c.lastname, accountName: c.player.accountName ?? '', displayName: `${c.firstname} ${c.lastname}`, used: t.used } };
  }
  const a = args[start] ?? '';
  const b = args[start + 1];
  if (!a) return { ok: false, error: TARGET_NOT_FOUND, used: 1 };
  if (b) {
    const rows = await db().query<TargetRow>(
      'SELECT c.`account_id`, c.`id` AS `character_id`, c.`firstname`, c.`lastname`, a.`username` FROM `characters` c LEFT JOIN `account` a ON a.`id` = c.`account_id` WHERE c.`firstname` = ? AND c.`lastname` = ? LIMIT 1',
      [a, b],
    );
    if (rows[0]) return { ok: true, target: refOf(rows[0], 2) };
  }
  const rows = await db().query<TargetRow>(
    'SELECT a.`id` AS `account_id`, c.`id` AS `character_id`, c.`firstname`, c.`lastname`, a.`username` FROM `account` a LEFT JOIN `characters` c ON c.`account_id` = a.`id` WHERE a.`username` = ? ORDER BY c.`id` LIMIT 2',
    [a],
  );
  if (!rows[0]) return { ok: false, error: TARGET_NOT_FOUND, used: b ? 2 : 1 };
  if (rows.length > 1) {
    if (opts.requireCharacter) return { ok: false, error: TARGET_AMBIGUOUS, used: 1 };
    return { ok: true, target: { ...refOf(rows[0], 1), characterId: null, displayName: rows[0].username ?? a } };
  }
  return { ok: true, target: refOf(rows[0], 1) };
}

/* ---------- Anzeigenamen ---------- */

/** Character.getRoleplayName(player) – im aktiven Zivildienst der Tarnname. */
export function rpName(c: Character): string {
  if (c.civildutyActive && c.civildutyFirstName && c.civildutyLastName) return `${c.civildutyFirstName} ${c.civildutyLastName}`;
  return `${c.firstname} ${c.lastname}`;
}
/** "Vorname Nachname(Accountname)" – häufiges Logformat im Bestand */
export function rpLabel(c: Character): string {
  return `${rpName(c)}(${c.player.accountName ?? ''})`;
}
