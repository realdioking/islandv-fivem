import type { Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { logAdmin } from '../admin/log';
import { memberRight } from '../fraction/member-rights';
import { APP_RIGHTS } from '../laptop/app-rights';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

/**
 * 13.12.2026 (Betreiberwunsch) – Zugangsprotokoll für Fraktionstüren (world/doors.ts) und Fraktions-Jumppoints
 * (world/places.ts): wer hat wann welche Tür auf-/abgeschlossen. Aufbrechen (Dietrich/Schweißbrenner) wird bewusst nicht
 * protokolliert: die Leitung erführe sonst den Namen der Einbrecher (Metagaming). Tabelle `log_door_access` (V054),
 * Aufbewahrung 30 Tage (core/log-retention.ts, Kategorie „support“).
 *
 * Einsicht mit /tuerlog [Anzahl]: die Fraktionsleitung (Rang ≥ 10, `isLeader` – derselbe Rang, der im Laptop
 * Mitglieder einstellt/entlässt) sieht nur die eigene Fraktion; Admins mit dem Recht `tueren.protokoll` jede Fraktion
 * (/tuerlog [Anzahl] [Fraktions-ID]). Jede Einsicht durch Admins landet im Admin-Log.
 * Die Ausgabe nutzt das vorhandene NativeUI-Listenfenster (nur Anzeige, jeder Eintrag schließt das Fenster).
 */
const log = createLogger('door-access');

const R = defineRights('Türen', {
  accessLog: { key: 'tueren.protokoll', label: '/tuerlog – Zugangsprotokoll der Fraktionstüren jeder Fraktion einsehen', minRank: 5 },
});

export type DoorAccessAction = 'lock' | 'unlock';
export interface DoorAccessTarget {
  kind: 'door' | 'jumppoint';
  targetId: number;
  name: string;
  /** Fraktion, der die Tür gehört (nicht die des Handelnden) */
  fractionId: number;
}

export const DEFAULT_ENTRIES = 20;
export const MAX_ENTRIES = 50;
const NAME_MAX = 64;

const ACTION_TEXT: Record<DoorAccessAction, string> = { lock: 'abgeschlossen', unlock: 'aufgeschlossen' };

/**
 * Protokolliert die Handlung (ein Eintrag je Tür). Nur Fraktionstüren (Fraktion > 0); Haustüren und freie Türen nicht.
 * Fehler beim Schreiben werden nur geloggt – das Auf-/Abschließen selbst ist bereits geschehen.
 */
export function logDoorAccess(c: Character, targets: readonly DoorAccessTarget[], action: DoorAccessAction): void {
  const rows = targets.filter((t) => t.fractionId > 0);
  if (rows.length === 0) return;
  const actor = `${c.firstname} ${c.lastname}`.slice(0, NAME_MAX);
  const params: (string | number)[] = [];
  for (const t of rows) params.push(t.fractionId, t.kind, t.targetId, t.name.slice(0, NAME_MAX), action, c.characterId, actor, c.accountId, c.aduty ? 1 : 0);
  const values = rows.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
  db()
    .execute(
      `INSERT INTO \`log_door_access\` (\`fraction_id\`, \`kind\`, \`target_id\`, \`target_name\`, \`action\`, \`character_id\`, \`character_name\`, \`account_id\`, \`admin_duty\`) VALUES ${values}`,
      params,
    )
    .catch((e) => log.error('Eintrag ins Türprotokoll fehlgeschlagen', e));
}

export interface DoorAccessEntry {
  createdAt: string;
  kind: string;
  targetId: number;
  targetName: string;
  action: string;
  characterName: string;
  adminDuty: boolean;
}

export async function readDoorAccess(fractionId: number, limit: number): Promise<DoorAccessEntry[]> {
  const rows = await db().query(
    'SELECT `created_at`, `kind`, `target_id`, `target_name`, `action`, `character_name`, `admin_duty` FROM `log_door_access` WHERE `fraction_id` = ? ORDER BY `created_at` DESC, `id` DESC LIMIT ?',
    [fractionId, limit],
  );
  return rows.map((r) => {
    const d = parseDbDate(r.created_at);
    return {
      createdAt: d ? formatGermanDateTime(d) : String(r.created_at ?? ''),
      kind: String(r.kind ?? ''),
      targetId: Number(r.target_id ?? 0),
      targetName: String(r.target_name ?? ''),
      action: String(r.action ?? ''),
      characterName: String(r.character_name ?? ''),
      adminDuty: Number(r.admin_duty) === 1,
    };
  });
}

/** NativeUI-Liste (gleiches Format wie die übrigen NativeUI-Menüs) */
export function doorAccessMenu(fractionId: number, entries: readonly DoorAccessEntry[]) {
  const options = [{ id: 0, title: 'Schließen', description: 'Fenster schließen', function: 'nativeUI_close' }];
  if (entries.length === 0) options.push({ id: 1, title: 'Keine Einträge', description: 'Es sind keine Zugänge protokolliert.', function: 'nativeUI_close' });
  entries.forEach((e, i) => {
    const what = e.kind === 'jumppoint' ? e.targetName : `Tür ${e.targetName} (ID ${e.targetId})`;
    const action = ACTION_TEXT[e.action as DoorAccessAction] ?? e.action;
    options.push({
      id: i + 1,
      title: `${e.createdAt} – ${e.characterName}`,
      description: `${what} ${action}${e.adminDuty ? ' (Admindienst)' : ''}`,
      function: 'nativeUI_close',
    });
  });
  return { windowTitle: `Türprotokoll Fraktion ${fractionId}`, options };
}

export function registerDoorAccessLog(): void {
  command('/tuerlog', async ({ p, c, words }) => {
    const admin = can(p, R.accessLog);
    const leader = memberRight(c, APP_RIGHTS.doorLog); // FRAKRECHTE 16.12.2026: Vorgabe Leitung (Rang 10)
    if (!admin && !leader) return notify(p, 'red', 'Türprotokoll', 'Nur die Fraktionsleitung kann das Türprotokoll einsehen.');
    const rawCount = words[1];
    const count = rawCount === undefined ? DEFAULT_ENTRIES : tryInt(rawCount);
    if (count === null || count < 1) return notify(p, 'red', 'Syntax', `Benutzung: /tuerlog [Anzahl 1–${MAX_ENTRIES}]${admin ? ' [Fraktions-ID]' : ''}`);
    let fractionId = c.fractionId;
    if (words[2] !== undefined) {
      const f = tryInt(words[2]);
      if (!admin || f === null || f < 1) return notify(p, 'red', 'Syntax', admin ? 'Benutzung: /tuerlog [Anzahl] [Fraktions-ID]' : 'Du kannst nur das Protokoll deiner Fraktion einsehen.');
      fractionId = f;
    }
    // Leitung nur für die eigene Fraktion; ohne Fraktion braucht der Admin die Fraktions-ID
    if (fractionId < 1) return notify(p, 'red', 'Syntax', 'Benutzung: /tuerlog [Anzahl] [Fraktions-ID]');
    if (!admin && fractionId !== c.fractionId) return notify(p, 'red', 'Türprotokoll', 'Du kannst nur das Protokoll deiner Fraktion einsehen.');
    const entries = await readDoorAccess(fractionId, Math.min(count, MAX_ENTRIES));
    if (!(leader && fractionId === c.fractionId)) logAdmin(p, 'Türprotokoll', `${c.firstname} ${c.lastname} hat das Türprotokoll der Fraktion ${fractionId} eingesehen (${entries.length} Einträge).`);
    p.triggerEvent('window_show', 'NativeUI', JSON.stringify(doorAccessMenu(fractionId, entries)));
  });
}

export const _internal = { R };
