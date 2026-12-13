import { characters, type Character } from '../character/character';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { parseDbDate } from '../../shared/datetime';
import { BAD_FRACTION_MIN } from '../../shared/fractions';
import { SERVICE_NUMBER_INDEX, SERVICE_NUMBER_INDEX_SQL } from '../migrations/v058-service-numbers';

/**
 * Dienstnummern der Staats-/Dienstfraktionen (IDs 1–10) – gemeinsamer Weg für /dienstnummer (admin/commands/
 * fraction-ranks.ts) und den Verwaltungs-Tab der Fraktions-Laptops (laptop/service-number.ts), Betreiber 13.12.2026.
 *
 * Festlegungen:
 * - Format wie im Bestand (ChatEvent.cs /dienstnummer, Spalte varchar(4)): 1–9999, nur Ziffern, keine führende Null.
 *   Leere Eingabe oder „none“ entfernt die Nummer.
 * - Eindeutig SERVERWEIT über alle Fraktionen (Betreiber: „es darf keine dienstnummer doppelt geben“). Der Bestand
 *   prüfte nur Online-Charaktere derselben Fraktion; jetzt Online-Speicher + Datenbank, zusätzlich erzwingt der
 *   UNIQUE-Index aus V058 die Regel (auch bei gleichzeitigen Änderungen).
 * - „Keine Dienstnummer“ wird als '' gespeichert: Die Spalte ist NOT NULL – das NULL des Bestands (und des bisherigen
 *   Ports) scheitert unter STRICT_TRANS_TABLES. Jedes Verlassen der Fraktion (Kündigung/Kick, /sf-Wechsel) gibt die Nummer über
 *   fraction/service-identity.ts frei (ebenfalls '', protokolliert mit Weg 'leave'/'sf').
 * - Jede tatsächliche Änderung wird in derselben Transaktion in log_service_number protokolliert (alt → neu, wer,
 *   wem, wann, Weg); ohne Protokoll keine Änderung.
 * - Der Online-Charakter wird erst nach dem Speichern aktualisiert; alle Anzeigen (Dienstausweis, Notruf-/Leitstellen-
 *   Name, Laptop-Übersichten, Handy-Profil) lesen c.dienstnummer beim Anzeigen und zeigen damit sofort den neuen Wert.
 * Berechtigung (Rang, eigene Fraktion) prüft der Aufrufer, weil Befehl (Bestand: Rang 9) und Laptop (Rang 10) abweichen.
 */
const log = createLogger('service-number');

export const SERVICE_NUMBER_MAX_LENGTH = 4;
/** Dienstnummern gibt es in den Fraktionen 1–10 (wie /dienstnummer und der Dienstausweis) */
export const hasServiceNumbers = (fractionId: number): boolean => fractionId >= 1 && fractionId < BAD_FRACTION_MIN;

export const MSG_DIGITS = 'Die Dienstnummer darf nur aus Ziffern bestehen.';
export const MSG_RANGE = 'Die Dienstnummer muss eine Zahl zwischen 1 und 9999 sein (keine führenden Nullen).';
export const MSG_NOT_MEMBER = 'Du kannst die Dienstnummer nur für Mitglieder deiner eigenen Fraktion ändern.';
export const msgTaken = (value: string, holder: string) => `Die Dienstnummer ${value} ist bereits an ${holder} vergeben.`;

/** Eingabe prüfen: { value } ('' = entfernen) oder { error } */
export function parseServiceNumber(raw: string): { value: string } | { error: string } {
  const s = raw.trim();
  if (s === '' || s.toLowerCase() === 'none') return { value: '' };
  if (!/^\d+$/.test(s)) return { error: MSG_DIGITS };
  if (s.length > SERVICE_NUMBER_MAX_LENGTH || s.startsWith('0') || Number(s) < 1) return { error: MSG_RANGE };
  return { value: s };
}

export interface ServiceNumberTarget {
  characterId: number;
  accountId: number;
  fractionId: number;
  name: string;
  /** aktueller Wert ('' = keine) */
  current: string;
}
export interface ServiceNumberActor {
  characterId: number;
  name: string;
}
export type ServiceNumberSource = 'laptop' | 'command';
export type ServiceNumberResult = { ok: true; changed: boolean; old: string; value: string } | { ok: false; error: string };

/** Wer hat die Nummer schon (außer dem Ziel)? Name oder null. Online-Speicher zuerst, dann Datenbank. */
export async function serviceNumberHolder(value: string, exceptCharacterId: number): Promise<string | null> {
  if (!value) return null;
  const online = [...characters.values()].find((x) => x.characterId !== exceptCharacterId && x.dienstnummer === value);
  if (online) return `${online.firstname} ${online.lastname}`;
  const [r] = await db().query<{ firstname: string; lastname: string }>(
    'SELECT `firstname`, `lastname` FROM `characters` WHERE `dienstnummer` = ? AND `id` <> ? LIMIT 1',
    [value, exceptCharacterId],
  );
  return r ? `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() : null;
}

const isDuplicateKey = (e: unknown): boolean => {
  const err = e as { code?: unknown; errno?: unknown };
  return err?.code === 'ER_DUP_ENTRY' || Number(err?.errno) === 1062;
};
class TargetGone extends Error {}

/**
 * Dienstnummer setzen ('' = entfernen) – eindeutig, protokolliert, Online-Charakter danach aktuell.
 * Speichert nur, wenn das Ziel in der DB noch in `target.fractionId` ist (WHERE-Bedingung).
 */
export async function changeServiceNumber(actor: ServiceNumberActor, target: ServiceNumberTarget, value: string, source: ServiceNumberSource): Promise<ServiceNumberResult> {
  const old = target.current;
  if (value === old) return { ok: true, changed: false, old, value };
  const holder = await serviceNumberHolder(value, target.characterId);
  if (holder) return { ok: false, error: msgTaken(value, holder) };
  try {
    await db().transaction(async (tx) => {
      const r = await tx.execute('UPDATE `characters` SET `dienstnummer` = ? WHERE `id` = ? AND `fractionID` = ?', [value, target.characterId, target.fractionId]);
      if (r.affectedRows === 0) throw new TargetGone();
      await tx.execute(
        'INSERT INTO `log_service_number` (`fraction_id`, `target_character_id`, `target_name`, `old_value`, `new_value`, `actor_character_id`, `actor_name`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [target.fractionId, target.characterId, target.name.slice(0, 64), old, value, actor.characterId, actor.name.slice(0, 64), source],
      );
    });
  } catch (e) {
    if (e instanceof TargetGone) return { ok: false, error: MSG_NOT_MEMBER };
    // Gleichzeitige Vergabe derselben Nummer: der UNIQUE-Index (V058) lehnt die zweite ab
    if (isDuplicateKey(e)) return { ok: false, error: msgTaken(value, (await serviceNumberHolder(value, target.characterId).catch(() => null)) ?? 'einen anderen Beamten') };
    throw e;
  }
  // Online-Wert erst nach dem Speichern – auch wenn das Ziel sich inzwischen eingeloggt hat
  const live = characters.get(target.accountId);
  if (live && live.characterId === target.characterId) live.dienstnummer = value;
  log.info(`Fraktion ${target.fractionId}: ${actor.name} (${actor.characterId}) ändert Dienstnummer von ${target.name} (${target.characterId}) „${old || '–'}“ → „${value || '–'}“ (${source})`);
  return { ok: true, changed: true, old, value };
}

/** Ziel aus einem Online-Charakter */
export const onlineTarget = (t: Character): ServiceNumberTarget => ({
  characterId: t.characterId,
  accountId: t.accountId,
  fractionId: t.fractionId,
  name: `${t.firstname} ${t.lastname}`,
  current: t.dienstnummer,
});

export interface ServiceNumberLogEntry {
  time: Date | null;
  target: string;
  old: string;
  value: string;
  actor: string;
  source: string;
}

/** Letzte Änderungen einer Fraktion (neueste zuerst) */
export async function recentServiceNumberChanges(fractionId: number, limit = 10): Promise<ServiceNumberLogEntry[]> {
  const n = Math.max(1, Math.min(50, Math.floor(limit)));
  const rows = await db().query<{ created_at: unknown; target_name: string; old_value: string; new_value: string; actor_name: string; source: string }>(
    `SELECT \`created_at\`, \`target_name\`, \`old_value\`, \`new_value\`, \`actor_name\`, \`source\` FROM \`log_service_number\` WHERE \`fraction_id\` = ? ORDER BY \`created_at\` DESC, \`id\` DESC LIMIT ${n}`,
    [fractionId],
  );
  return rows.map((r) => ({
    time: parseDbDate(r.created_at),
    target: String(r.target_name ?? ''),
    old: String(r.old_value ?? ''),
    value: String(r.new_value ?? ''),
    actor: String(r.actor_name ?? ''),
    source: String(r.source ?? ''),
  }));
}

/** Serverstart: fehlt der eindeutige Index (V058 hat Dubletten gefunden), deutlich warnen. Liefert true, wenn vorhanden. */
export async function checkServiceNumberIndex(): Promise<boolean> {
  const r = await db().query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    ['characters', SERVICE_NUMBER_INDEX],
  );
  if (r.length > 0) return true;
  log.warn(`Eindeutiger Index ${SERVICE_NUMBER_INDEX} fehlt (doppelte Dienstnummern in der DB?) – die Serverprüfung verhindert neue Dubletten, bitte bereinigen und ausführen: ${SERVICE_NUMBER_INDEX_SQL}`);
  return false;
}
