import { characters, type Character } from '../character/character';
import type { Queryable } from '../core/db';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { allFractions } from './core';
import { customRankNames, defaultRankName, MAX_RANK_NUMBER, MIN_RANK, RANK_NAME_MAX, rankLabel, setCustomRankNames } from './rank-name-store';

/**
 * RANKNAMES 15.12.2026 (Betreiber): eigene Rangbezeichnungen je Fraktion (/settings → Rangbezeichnungen: Fraktion wählen,
 * alle Ränge 0–12 mit aktueller Bezeichnung laden, bearbeiten, speichern) und Meldung an die Fraktion bei Rangänderungen.
 * Anzeige: rankName/rankLabel (rank-name-store.ts) – Dienstmeldungen, Ausweis, Fraktions-Apps (Übersicht/Verwaltung).
 */
const log = createLogger('rank-names');

const NOTIFY_MEMBERS = defineSetting({
  key: 'fraction.rankChangeNotifyMembers',
  label: 'Rangänderung: alle Fraktionsmitglieder benachrichtigen',
  category: 'Fraktionen',
  type: 'bool',
  default: true,
  hint: 'aus = nur der Betroffene und wer den Rang geändert hat',
});

/** Erlaubte Zeichen einer Bezeichnung (Buchstaben, Ziffern, übliche Satzzeichen) */
const NAME_RE = /^[\p{L}\p{N} .,'()\-–_/&]+$/u;

export async function loadRankNames(q: Queryable = db()): Promise<number> {
  const rows = await q.query('SELECT `fraction_id`, `rank`, `name` FROM `fraction_rank_name`');
  const by = new Map<number, Map<number, string>>();
  for (const r of rows) {
    const fid = Number(r.fraction_id);
    const rank = Number(r.rank);
    const name = String(r.name ?? '').trim();
    if (!name || rank < MIN_RANK || rank > MAX_RANK_NUMBER) continue;
    if (!by.has(fid)) by.set(fid, new Map());
    by.get(fid)!.set(rank, name);
  }
  for (const [fid, names] of by) setCustomRankNames(fid, names);
  return rows.length;
}

/** Auswahl im Editor: alle Fraktionen (ohne 0) */
export function rankEditorFractions(): [number, string][] {
  return [...allFractions()].filter((f) => f.id > 0).map((f): [number, string] => [f.id, f.name]).sort((a, b) => a[0] - b[0]);
}

export interface RankRow {
  rank: number;
  name: string;
  default: string;
  custom: boolean;
}

/** Alle Ränge einer Fraktion mit aktueller und eingebauter Bezeichnung */
export function rankTable(fractionId: number): RankRow[] {
  const custom = customRankNames(fractionId);
  const rows: RankRow[] = [];
  for (let rank = MIN_RANK; rank <= MAX_RANK_NUMBER; rank++) {
    const def = defaultRankName(fractionId, rank);
    rows.push({ rank, name: custom.get(rank) ?? def, default: def, custom: custom.has(rank) });
  }
  return rows;
}

/**
 * Bezeichnungen speichern. `names[rank]`: leer oder gleich der eingebauten = eigene entfernen. Prüft Fraktion, Rangbereich,
 * Länge und Zeichen; speichert in einer Transaktion. Liefert Fehlertext oder die Zahl geänderter Ränge.
 */
export async function saveRankNames(fractionId: number, names: Record<string, unknown>, accountId: number): Promise<string | number> {
  if (!rankEditorFractions().some(([id]) => id === fractionId)) return 'Unbekannte Fraktion.';
  const next = new Map(customRankNames(fractionId));
  let changed = 0;
  for (const [key, raw] of Object.entries(names)) {
    const rank = Number(key);
    if (!Number.isInteger(rank) || rank < MIN_RANK || rank > MAX_RANK_NUMBER) return `Ungültiger Rang ${key}.`;
    if (typeof raw !== 'string') return `Rang ${rank}: ungültige Eingabe.`;
    const name = raw.trim().replace(/\s+/g, ' ');
    if (name.length > RANK_NAME_MAX) return `Rang ${rank}: höchstens ${RANK_NAME_MAX} Zeichen.`;
    if (name && !NAME_RE.test(name)) return `Rang ${rank}: nur Buchstaben, Ziffern und . , ' ( ) - / & erlaubt.`;
    const custom = name && name !== defaultRankName(fractionId, rank) ? name : null;
    if ((next.get(rank) ?? null) === custom) continue;
    if (custom) next.set(rank, custom);
    else next.delete(rank);
    changed++;
  }
  if (changed === 0) return 0;
  await db().transaction(async (tx) => {
    await tx.execute('DELETE FROM `fraction_rank_name` WHERE `fraction_id` = ?', [fractionId]);
    for (const [rank, name] of next) {
      await tx.execute('INSERT INTO `fraction_rank_name` (`fraction_id`, `rank`, `name`, `updated_by`) VALUES (?, ?, ?, ?)', [fractionId, rank, name, accountId]);
    }
  });
  setCustomRankNames(fractionId, next);
  log.info(`Fraktion ${fractionId}: ${changed} Rangbezeichnung(en) geändert von Account ${accountId}`);
  return changed;
}

export interface RankChange {
  fractionId: number;
  /** Charakter-ID des Betroffenen */
  characterId: number;
  name: string;
  oldRank: number;
  newRank: number;
  /** wer geändert hat */
  by: Character;
}

/**
 * Rangänderung melden: Ausführender, Betroffener (online) und – per fraction.rankChangeNotifyMembers – alle anderen
 * Mitglieder der Fraktion online, jeweils mit Rangbezeichnung.
 */
export function announceRankChange(ch: RankChange): void {
  if (ch.oldRank === ch.newRank) return;
  const up = ch.newRank > ch.oldRank;
  const label = rankLabel(ch.fractionId, ch.newRank);
  const verb = up ? 'befördert' : 'herabgestuft';
  const color = up ? 'green' : 'red';
  const byName = `${ch.by.firstname} ${ch.by.lastname}`;
  notify(ch.by.player, color, 'Rangänderung', `Du hast ${ch.name} zu ${label} ${verb}.`);
  for (const m of characters.values()) {
    if (m.fractionId !== ch.fractionId || m === ch.by) continue;
    if (m.characterId === ch.characterId) notify(m.player, color, 'Rangänderung', `Du wurdest von ${byName} zu ${label} ${verb}!`);
    else if (NOTIFY_MEMBERS.get()) notify(m.player, color, 'Fraktion', `${ch.name} wurde zu ${label} ${verb}.`);
  }
}
