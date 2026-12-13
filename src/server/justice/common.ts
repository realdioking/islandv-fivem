import { characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { insertMail } from '../records/index';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { Fraction } from '../../shared/fractions';

/** Gemeinsame Hilfen des DOJ-Pakets (justice/*) */
export const DOJ = Fraction.DOJ;
export const POLICE_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB];
export const DOJ_SENDER = 'Department of Justice';
export const DENIED = 'Du bist dazu nicht berechtigt!';

export const isPoliceOnDuty = (c: Character | undefined): c is Character => !!c && c.duty && POLICE_FRACTIONS.includes(c.fractionId);
export const isDojOnDuty = (c: Character | undefined): c is Character => !!c && c.duty && c.fractionId === DOJ;

export const onlineByCharacterId = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === characterId && c.online) return c;
  return undefined;
};

/** 12345 → "12.345 $" (ohne Intl – die FiveM-Laufzeit hat nicht immer volle Locale-Daten) */
export const formatMoney = (n: number): string => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} $`;
export const fmtDate = (v: unknown): string => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d).slice(0, 16) : '';
};

export function notifyPlayer(p: IvPlayer, color: string, text: string, seconds?: number): void {
  notify(p, color, DOJ_SENDER, text, seconds);
}

/** Name eines Charakters aus der DB (online bevorzugt aus dem Speicher); null = unbekannt */
export async function characterName(characterId: number, q: Queryable = db()): Promise<string | null> {
  const on = onlineByCharacterId(characterId);
  if (on) return on.fullName;
  const [r] = await q.query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  return r ? `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` : null;
}

/**
 * Aktenvermerk: eine Zeile an die Notiz der Akte (character_lspd_information.note) anhängen – dieselbe Notiz, die
 * SAPD/FIB/DOJ in der Personenabfrage sehen. Online wird das Abbild im Speicher mitgeführt.
 */
export async function appendAkteNote(characterId: number, line: string, now = new Date()): Promise<void> {
  const entry = `[${formatGermanDateTime(now).slice(0, 16)}] ${line}`;
  await db().execute(
    "INSERT INTO `character_lspd_information` (`character_id`, `house`, `belong`, `note`) VALUES (?, '', '', ?) ON DUPLICATE KEY UPDATE `note` = CONCAT(IF(`note` IS NULL OR `note` = '', '', CONCAT(`note`, '\\n')), ?)",
    [characterId, entry, entry],
  );
  const on = onlineByCharacterId(characterId);
  if (on) on.pdInformation.note = on.pdInformation.note ? `${on.pdInformation.note}\n${entry}` : entry;
}

/** Mail des DOJ an einen Charakter (ohne Bußgeld); Texte des Spielers werden HTML-maskiert */
export async function dojMail(characterId: number, subject: string, paragraphs: readonly string[]): Promise<void> {
  const body = paragraphs.map((x) => `<p>${x}</p>`).join('\n') + `\n<p>Mit freundlichen Grüßen<br>${DOJ_SENDER}</p>`;
  await insertMail(characterId, DOJ_SENDER, subject, body, 0, 0, 0);
}
/** Die E-Mail-App zeigt HTML (v-html) – Eingaben maskieren (wie fraction/suspension.ts escapeHtml) */
export const esc = (s: string): string => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** Charaktersuche nach Name (online und offline) – für DOJ-Formulare */
export async function searchCharacters(term: string, limit = 20): Promise<{ id: number; name: string }[]> {
  const t = term.trim();
  if (t.length < 3) return [];
  const like = `%${t.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
  const rows = await db().query("SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE CONCAT(`firstname`, ' ', `lastname`) LIKE ? ORDER BY `id` DESC LIMIT " + Math.max(1, Math.min(50, limit)), [like]);
  return rows.map((r) => ({ id: Number(r.id), name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` }));
}
