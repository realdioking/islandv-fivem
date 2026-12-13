/**
 * Mitgliederobergrenze (Cap) je Fraktion – Betreiberwunsch 13.12.2026:
 * „fraktions caps können auch in /settings rein, bei gangs und mafien also badfraks reicht es wenn sie den selben cap
 * nutzen, nur bei staatsfraktionen soll jede fraktion eigene cap haben und da als auswahl 0 ist unlimited und dann
 * gehts los ab 1.“
 *
 * - Staatsfraktionen (IDs 1–7 laut Tabelle `fraction`, src/shared/fractions.ts): je Fraktion eine eigene Einstellung
 *   `fraction.memberCap.<kürzel>`. Die IDs 8–10 gehören zum Staatsbereich, sind aber nicht vergeben – ohne Einstellung
 *   gilt dort „unbegrenzt“.
 * - Bad-Fraktionen (Gangs/Mafien/Darknet, ID ≥ 11): eine gemeinsame Einstellung `fraction.memberCapBad`, die für JEDE
 *   Bad-Fraktion einzeln gilt (jede Gang darf höchstens so viele Mitglieder haben).
 * - 0 = unbegrenzt, sonst ab 1. Standard überall 0: Der Bestand (IslandV-Backend) kannte keine Mitgliederobergrenze
 *   (nur das GTF-/FMEDIC-Cap in fraction_special_cap, siehe fraction/core.ts), es ändert sich also nichts, bis im
 *   Panel ein Wert gesetzt wird.
 *
 * Gezählt werden alle Charaktere mit `characters.fractionID = <id>` (alle Ränge) – zusätzlich online Charaktere, die
 * nur im Speicher in der Fraktion sind (/sf setzt die Fraktion vorübergehend ohne DB). Die Prüfung beim Beitritt läuft
 * mit dem Schreiben in EINER Transaktion: `SELECT … FOR UPDATE` sperrt die Mitgliederzeilen samt Indexlücke
 * (Index `fractionID`), ein zweiter gleichzeitiger Beitritt wartet und zählt danach den ersten mit. Zusätzlich laufen
 * Beitritte je Fraktion im Prozess nacheinander. Eine nachträglich gesenkte Obergrenze entfernt niemanden, sie
 * verhindert nur weitere Beitritte.
 */
import { characters } from '../character/character';
import { db, type Queryable } from '../core/db';
import { defineSetting, type ServerSetting } from '../core/server-settings';
import { BAD_FRACTION_MIN, Fraction } from '../../shared/fractions';

const CATEGORY = 'Fraktionen';
const MAX_CAP = 1000;
const HINT = '0 = unbegrenzt, sonst höchstens so viele Mitglieder (alle Ränge); bestehende Mitglieder bleiben bei Senkung';

const stateCap = (id: number, short: string, name: string): [number, ServerSetting<number>] => [
  id,
  defineSetting({ key: `fraction.memberCap.${short}`, label: `Mitglieder-Cap ${name}`, category: CATEGORY, hint: HINT, type: 'int', default: 0, min: 0, max: MAX_CAP }),
];

/** Je Staatsfraktion eine eigene Obergrenze (Namen wie Tabelle `fraction`) */
export const STATE_MEMBER_CAPS: ReadonlyMap<number, ServerSetting<number>> = new Map([
  stateCap(Fraction.SAMD, 'samd', 'SAMD (San Andreas Medic Department)'),
  stateCap(Fraction.SAPD, 'sapd', 'SAPD (San Andreas Police Department)'),
  stateCap(Fraction.FIB, 'fib', 'FIB (Federal Investigation Bureau)'),
  stateCap(Fraction.DMV, 'dmv', 'DMV (Department of Motor Vehicles)'),
  stateCap(Fraction.NEWS, 'news', 'Newsreporter'),
  stateCap(Fraction.DOJ, 'doj', 'DOJ (Department of Justice)'),
  stateCap(Fraction.ARMY, 'army', 'Army (United States Army)'),
]);
/** Gemeinsame Obergrenze, gilt für jede Bad-Fraktion einzeln */
export const BAD_MEMBER_CAP = defineSetting({
  key: 'fraction.memberCapBad',
  label: 'Mitglieder-Cap je Bad-Fraktion (Gangs/Mafien)',
  category: CATEGORY,
  hint: `${HINT}; gilt für jede Fraktion ab ID ${BAD_FRACTION_MIN} einzeln`,
  type: 'int',
  default: 0,
  min: 0,
  max: MAX_CAP,
});

/** Obergrenze der Fraktion; 0 = unbegrenzt (auch für Fraktions-IDs ohne Einstellung) */
export function memberCap(fractionId: number): number {
  if (fractionId < 1) return 0;
  if (fractionId >= BAD_FRACTION_MIN) return BAD_MEMBER_CAP.get();
  return STATE_MEMBER_CAPS.get(fractionId)?.get() ?? 0;
}

/** Mitglieder zählen: DB-Zeilen (optional gesperrt) ∪ online Charaktere, die im Speicher in der Fraktion sind */
async function countMembers(q: Queryable, fractionId: number, lock: boolean): Promise<number> {
  const rows = await q.query<{ id: number }>(`SELECT \`id\` FROM \`characters\` WHERE \`fractionID\` = ?${lock ? ' FOR UPDATE' : ''}`, [fractionId]);
  const ids = new Set(rows.map((r) => Number(r.id)));
  for (const c of characters.values()) if (c.fractionId === fractionId) ids.add(c.characterId);
  return ids.size;
}

export interface MemberCapState {
  count: number;
  /** 0 = unbegrenzt */
  cap: number;
  full: boolean;
}
/** Aktueller Stand ohne Sperre (Anzeige, Vorprüfung beim Einladen, Hinweis bei /sf) */
export async function memberCapState(fractionId: number): Promise<MemberCapState> {
  const cap = memberCap(fractionId);
  const count = await countMembers(db(), fractionId, false);
  return { count, cap, full: cap > 0 && count >= cap };
}

export const memberCapText = (s: Pick<MemberCapState, 'count' | 'cap'>): string => `${s.count}/${s.cap}`;

/** Meldung an den Einladenden, wenn die Fraktion voll ist; null = Einladung möglich */
export async function inviteCapError(fractionId: number): Promise<string | null> {
  if (memberCap(fractionId) === 0) return null;
  const s = await memberCapState(fractionId);
  return s.full ? `Die Fraktion hat ihre Mitgliederobergrenze erreicht (${memberCapText(s)}). Es kann niemand mehr eingeladen werden.` : null;
}

/* Beitritte je Fraktion im Prozess nacheinander (zusätzlich zur Zeilensperre der Transaktion) */
const queues = new Map<number, Promise<unknown>>();
function inOrder<T>(fractionId: number, fn: () => Promise<T>): Promise<T> {
  const next = (queues.get(fractionId) ?? Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => undefined);
  queues.set(fractionId, tail);
  void tail.then(() => {
    if (queues.get(fractionId) === tail) queues.delete(fractionId);
  });
  return next;
}

export type CapJoinResult = { ok: true } | { ok: false; count: number; cap: number };
/**
 * Beitritt atomar gegen die Obergrenze prüfen und schreiben: `write` läuft in derselben Transaktion nach dem gesperrten
 * Zählen und nur, wenn noch Platz ist. Ohne Obergrenze (0) wird ohne Sperre direkt geschrieben.
 */
export function joinWithinCap(fractionId: number, write: (q: Queryable) => Promise<void>): Promise<CapJoinResult> {
  if (memberCap(fractionId) === 0) return write(db()).then(() => ({ ok: true }) as const);
  return inOrder(fractionId, () =>
    db().transaction(async (tx): Promise<CapJoinResult> => {
      const cap = memberCap(fractionId);
      const count = await countMembers(tx, fractionId, true);
      if (cap > 0 && count >= cap) return { ok: false, count, cap };
      await write(tx);
      return { ok: true };
    }),
  );
}

/** Für Tests */
export function clearMemberCapQueues(): void {
  queues.clear();
}
