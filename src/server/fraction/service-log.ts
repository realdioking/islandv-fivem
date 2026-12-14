import type { Character } from '../character/character';
import { lastBackupTime } from '../core/backup';
import { db, type Queryable, type Row } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { isSuspended } from '../../shared/suspension';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { DUTY_SETTINGS, isDutyTracked } from './duty-time';

/**
 * LAPSTAFF (Betreiberauftrag 14.12.2026, docs/specs/LAPSTAFF-dienstzeiten-protokoll.md) – Dienstprotokoll je Mitglied.
 *
 * Betreiberwunsch: Im Verwaltungs-Tab der Fraktions-Laptops gibt es bei jedem Mitglied den Knopf „Protokoll“ (nur ab
 * Rang 10, Einstellung `serviceLog.minRank`). Er zeigt alle dienstbezogenen Aktionen dieses Mitglieds der letzten
 * 30 Tage (Einstellung `serviceLog.retentionDays`): Akten anlegen/bearbeiten/löschen (nicht suchen/öffnen), Notrufe,
 * Rundmeldungen, Streifen, Einsätze, Fahndung, Haftbefehle, Suspendierungen, Kennzeichen, Häftlinge, Strafen,
 * Lizenzen, Durchsuchungsbeschlüsse, Dienst an/aus, Army-Streifenfreigabe, Leitstelle und Fraktionsverwaltung.
 *
 * Grundsätze:
 * - `logService(...)` ist fire-and-forget: Es wartet nie, wirft nie und blockiert die eigentliche Aktion nicht; ein
 *   Schreibfehler wird nur im Konsolen-Log gemeldet (wie logLspdAkten / logLicenseAction).
 * - Gespeichert werden nur kurze Texte (Aktionsschlüssel, Kurzbeschreibung ≤ 255 Zeichen, Ziel ≤ 128 Zeichen) – keine
 *   Notiztexte, Nachrichteninhalte oder sonstigen Geheimnisse (Betreibervorgabe „keine Geheimnisse“).
 * - `faction_id` ist die Fraktion des Handelnden zum Zeitpunkt der Aktion. Die Leitung sieht nur Einträge ihrer eigenen
 *   Fraktion – auch wenn das Mitglied früher in einer anderen Fraktion war.
 * - Aufräumen: stündlich geprüft, einmal je Kalendertag; gelöscht wird nur mit Sicherung < 24 h (wie core/log-retention.ts
 *   und fraction/duty-time.ts). Die Anzeige zeigt unabhängig davon nie mehr als `serviceLog.retentionDays` Tage.
 */
const log = createLogger('service-log');

const CATEGORY = 'Dienstprotokoll';
export const SERVICE_LOG_SETTINGS = {
  minRank: defineSetting({
    key: 'serviceLog.minRank',
    label: 'Dienstprotokoll: Mindestrang zum Ansehen',
    category: CATEGORY,
    hint: 'Ab diesem Rang sieht die Leitung im Laptop (Verwaltung → Protokoll) die Dienstaktionen der Mitglieder',
    type: 'int',
    default: 10,
    min: 0,
    max: 12,
  }),
  retentionDays: defineSetting({
    key: 'serviceLog.retentionDays',
    label: 'Dienstprotokoll aufbewahren (Tage)',
    category: CATEGORY,
    hint: 'ältere Einträge werden täglich gelöscht (nur mit Sicherung < 24 h) und nie angezeigt',
    type: 'int',
    default: 30,
    min: 7,
    max: 365,
  }),
};

/** Filtergruppen der Anzeige (Reihenfolge = Auswahlliste im Laptop) */
export const SERVICE_CATEGORIES = {
  akte: 'Akten',
  strafe: 'Strafen & Bußgelder',
  lizenz: 'Lizenzen',
  notruf: 'Notrufe',
  rundmeldung: 'Rundmeldungen',
  streife: 'Streifen',
  einsatz: 'Einsätze',
  fahndung: 'Fahndung & Ortung',
  haftbefehl: 'Haftbefehle & Beschlüsse',
  beschlagnahme: 'Beschlagnahmen',
  kennzeichen: 'Kennzeichen',
  haft: 'Häftlinge',
  suspendierung: 'Suspendierungen',
  dienst: 'Dienst',
  leitstelle: 'Leitstelle',
  army: 'Army-Streifendienst',
  defcon: 'DEFCON', // DEFCON per Laptop 14.12.2026
  zone: 'Sperrzonen',
  verwaltung: 'Fraktionsverwaltung',
  medizin: 'Medizin',
} as const;
export type ServiceCategory = keyof typeof SERVICE_CATEGORIES;

const a = (label: string, category: ServiceCategory) => ({ label, category });
/** Aktionsschlüssel (Spalte `action`, max. 32 Zeichen) → Anzeigetext und Filtergruppe */
export const SERVICE_ACTIONS = {
  // Akten (Suchen/Öffnen wird bewusst NICHT protokolliert – Betreibervorgabe)
  akte_crime_add: a('Akteneintrag angelegt', 'akte'),
  akte_crime_remove: a('Akteneintrag gelöscht', 'akte'),
  akte_edit: a('Akte bearbeitet', 'akte'),
  // Strafen / Bußgelder
  fine_issue: a('Bußgeld/Strafe vergeben', 'strafe'),
  // Lizenzen
  license_remove: a('Lizenz entzogen', 'lizenz'),
  license_ban: a('Lizenzsperre verhängt', 'lizenz'),
  license_extend: a('Lizenzsperre verlängert', 'lizenz'),
  license_lift: a('Lizenzsperre aufgehoben', 'lizenz'),
  license_issue: a('Lizenz ausgestellt', 'lizenz'),
  // Notrufe
  call_accept: a('Notruf angenommen', 'notruf'),
  call_close: a('Notruf abgeschlossen', 'notruf'),
  // Rundmeldungen
  broadcast_send: a('Rundmeldung gesendet', 'rundmeldung'),
  broadcast_scenario: a('Lagemeldung gesendet', 'rundmeldung'),
  // Streifen
  patrol_create: a('Streife erstellt', 'streife'),
  patrol_edit: a('Streife bearbeitet', 'streife'),
  patrol_delete: a('Streife gelöscht', 'streife'),
  patrol_member_add: a('Streifenmitglied hinzugefügt', 'streife'),
  patrol_member_remove: a('Streifenmitglied entfernt', 'streife'),
  patrol_status: a('Streifenstatus geändert', 'streife'),
  // Einsätze
  mission_create: a('Einsatz erstellt', 'einsatz'),
  mission_edit: a('Einsatz bearbeitet', 'einsatz'),
  mission_delete: a('Einsatz gelöscht', 'einsatz'),
  mission_join: a('Für Einsatz angemeldet', 'einsatz'),
  mission_leave: a('Von Einsatz abgemeldet', 'einsatz'),
  // Fahndung / Ortung (die Gesucht-Liste selbst ist nur eine Ansicht)
  locate: a('Person geortet', 'fahndung'),
  // Haftbefehle / Durchsuchungsbeschlüsse
  warrant_create: a('Haftbefehl ausgestellt', 'haftbefehl'),
  warrant_execute: a('Haftbefehl vollstreckt', 'haftbefehl'),
  warrant_revoke: a('Haftbefehl aufgehoben', 'haftbefehl'),
  search_warrant_request: a('Durchsuchungsbeschluss beantragt', 'haftbefehl'),
  search_warrant_decide: a('Durchsuchungsbeschluss entschieden', 'haftbefehl'),
  // Beschlagnahmen (Entnahme mit Durchsuchungsbeschluss)
  seize_item: a('Gegenstand beschlagnahmt', 'beschlagnahme'),
  // Kennzeichen (DMV)
  plate_change: a('Kennzeichen vergeben', 'kennzeichen'),
  plate_remove: a('Fahrzeug abgemeldet', 'kennzeichen'),
  // Häftlinge / Kaution (eine manuelle Entlassung durch Beamte gibt es nicht – Haftende automatisch oder per Kaution)
  prison_jail: a('Person inhaftiert', 'haft'),
  bail_set: a('Kaution festgesetzt', 'haft'),
  bail_cancel: a('Kaution aufgehoben', 'haft'),
  // Suspendierung
  suspend_set: a('Suspendierung verhängt', 'suspendierung'),
  suspend_lift: a('Suspendierung aufgehoben', 'suspendierung'),
  // Dienst
  duty_on: a('Dienst angetreten', 'dienst'),
  duty_off: a('Dienst beendet', 'dienst'),
  special_on: a('Spezialdienst angetreten', 'dienst'),
  special_off: a('Spezialdienst beendet', 'dienst'),
  civilduty_on: a('Zivildienst angetreten', 'dienst'),
  civilduty_off: a('Zivildienst beendet', 'dienst'),
  // Leitstelle
  dispatch_take: a('Leitstelle übernommen', 'leitstelle'),
  dispatch_release: a('Leitstelle abgegeben', 'leitstelle'),
  // Army-Streifendienst
  army_patrol_grant: a('Army-Streifendienst freigegeben', 'army'),
  army_patrol_revoke: a('Army-Streifendienst entzogen', 'army'),
  // DEFCON (Laptop-Übersicht und /defcon; DEFCON per Laptop 14.12.2026)
  defcon_set: a('DEFCON-Stufe ausgerufen', 'defcon'),
  // Sperrzonen
  zone_announce: a('Sperrzone ausgerufen', 'zone'),
  zone_cancel: a('Sperrzone aufgehoben', 'zone'),
  // Fraktionsverwaltung
  member_invite: a('Mitglied eingeladen', 'verwaltung'),
  member_kick: a('Mitglied entlassen', 'verwaltung'),
  member_rank_up: a('Mitglied befördert', 'verwaltung'),
  member_rank_down: a('Mitglied degradiert', 'verwaltung'),
  member_unit: a('Unit-Zugehörigkeit geändert', 'verwaltung'),
  member_right: a('Einzelrecht geändert', 'verwaltung'),
  member_service_number: a('Dienstnummer geändert', 'verwaltung'),
  member_civilduty: a('Zivildienst-Berechtigung geändert', 'verwaltung'),
  // ISLAACC 14.12.2026: Zugriff auf das IslaPic-Konto der Fraktion erteilt/entzogen (laptop/social-accounts.ts)
  member_islapic: a('IslaPic-Zugriff geändert', 'verwaltung'),
  // Medizin (SAMD) / Führerscheinstelle
  medic_ehk: a('Erste-Hilfe-Kurs eingetragen', 'medizin'),
  driving_license: a('Führerschein ausgestellt', 'lizenz'),
} as const;
export type ServiceAction = keyof typeof SERVICE_ACTIONS;

export const DETAIL_MAX = 255;
export const TARGET_MAX = 128;
/** Seitengröße der Anzeige (Seitenweise Laden) */
export const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
const BATCH_SIZE = 5000;
const MAX_BATCHES = 100;

/** Handelnder: Fraktion und Charakter zum Zeitpunkt der Aktion */
export type ServiceActor = Pick<Character, 'characterId' | 'fractionId'>;

/** Steuerzeichen raus, Leerraum zusammenfassen, kürzen */
export const clip = (text: unknown, max: number): string =>
  String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Für Tests: zuletzt angestoßene Schreibvorgänge abwartbar machen */
const pending = new Set<Promise<void>>();
export const flushServiceLog = async (): Promise<void> => {
  await Promise.all([...pending]);
};

/**
 * Dienstaktion protokollieren – fire-and-forget. Ohne Fraktion (0) oder ohne Charakter wird nichts geschrieben.
 * `detail`: kurze, spielerverständliche Zusatzinfo ohne Geheimnisse (z. B. Paragraph, Status, Rang alt → neu).
 * `target`: Ziel der Aktion (Name, Akte-ID, Kennzeichen …).
 */
export function logService(actor: ServiceActor | null | undefined, action: ServiceAction, detail: unknown = '', target: unknown = ''): void {
  try {
    if (!actor || !(actor.fractionId > 0) || !(actor.characterId > 0)) return;
    if (!(action in SERVICE_ACTIONS)) return;
    const job = db()
      .execute('INSERT INTO `faction_service_log` (`faction_id`, `character_id`, `action`, `detail`, `target`) VALUES (?, ?, ?, ?, ?)', [
        actor.fractionId,
        actor.characterId,
        action,
        clip(detail, DETAIL_MAX),
        clip(target, TARGET_MAX),
      ])
      .then(
        () => undefined,
        (e) => log.error(`Dienstprotokoll (${action}) fehlgeschlagen`, e),
      );
    pending.add(job);
    void job.finally(() => pending.delete(job));
  } catch (e) {
    // z. B. Datenbank noch nicht verbunden – die eigentliche Aktion darf daran nie scheitern
    log.error(`Dienstprotokoll (${action}) fehlgeschlagen`, e);
  }
}

/* ---------- Rechte ---------- */

export const serviceLogMinRank = (): number => SERVICE_LOG_SETTINGS.minRank.get();
/** Darf die Dienstzeiten ANDERER Mitglieder sehen (eigene immer) – Einstellung dutyTime.viewOthersMinRank, Standard 10 */
export const dutyOthersMinRank = (): number => DUTY_SETTINGS.viewOthersMinRank.get();

/** Leitung: Protokolle der eigenen Fraktion ansehen (ab serviceLog.minRank, nicht suspendiert) */
export const canViewServiceLog = (c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'>): boolean =>
  c.fractionId > 0 && c.fracRank >= serviceLogMinRank() && !isSuspended(c);

/**
 * Knöpfe im Verwaltungs-Tab (nur Anzeige – jede Aktion prüft der Server erneut). `listFractionId` ist die Fraktion der
 * angezeigten Mitgliederliste: Das FIB sieht für Suspendierungen auch Listen anderer Fraktionen – dort gibt es weder
 * Dienstzeiten noch Protokolle.
 */
export interface StaffTools {
  /** eigener Knopf „Dienstzeiten“ */
  dutyTime: boolean;
  /** Knopf „Dienstzeiten“ auch bei anderen Mitgliedern */
  dutyTimeAll: boolean;
  /** Knopf „Protokoll“ bei jedem Mitglied */
  serviceLog: boolean;
}
export function staffTools(c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'>, listFractionId: number): StaffTools {
  const own = c.fractionId > 0 && c.fractionId === listFractionId;
  const tracked = own && isDutyTracked(c.fractionId);
  return { dutyTime: tracked, dutyTimeAll: tracked && c.fracRank >= dutyOthersMinRank(), serviceLog: own && canViewServiceLog(c) };
}

/* ---------- Abfrage ---------- */

export interface ServiceLogEntry {
  id: number;
  action: string;
  label: string;
  category: string;
  detail: string;
  target: string;
  /** „14.12.2026 18:12“ */
  time: string;
}

const two = (v: number) => String(v).padStart(2, '0');
const timeText = (d: Date | null) => (d ? `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}` : '');

export const isServiceCategory = (v: string): v is ServiceCategory => Object.prototype.hasOwnProperty.call(SERVICE_CATEGORIES, v);
export const actionsOf = (category: ServiceCategory): ServiceAction[] =>
  (Object.keys(SERVICE_ACTIONS) as ServiceAction[]).filter((k) => SERVICE_ACTIONS[k].category === category);

export function entryOf(r: Row): ServiceLogEntry {
  const action = String(r.action ?? '');
  const def = (SERVICE_ACTIONS as Record<string, { label: string; category: string } | undefined>)[action];
  return {
    id: n(r.id),
    action,
    label: def?.label ?? action,
    category: def?.category ?? '',
    detail: String(r.detail ?? ''),
    target: String(r.target ?? ''),
    time: timeText(parseDbDate(r.created_at)),
  };
}

/**
 * Eine Seite des Protokolls (neueste zuerst). `beforeId` = 0 für die erste Seite, sonst die kleinste bisher geladene ID
 * (Schlüsselblättern – stabil, auch wenn währenddessen neue Einträge dazukommen). `more`: es gibt ältere Einträge.
 */
export async function serviceLogPage(
  fractionId: number,
  characterId: number,
  opts: { category?: ServiceCategory | ''; beforeId?: number; limit?: number; now?: number } = {},
  q: Queryable = db(),
): Promise<{ entries: ServiceLogEntry[]; more: boolean }> {
  const limit = Math.max(1, Math.min(PAGE_SIZE, Math.trunc(opts.limit ?? PAGE_SIZE)));
  const since = toDbDateTime(new Date((opts.now ?? Date.now()) - SERVICE_LOG_SETTINGS.retentionDays.get() * DAY_MS));
  const where = ['`faction_id` = ?', '`character_id` = ?', '`created_at` >= ?'];
  const params: (string | number)[] = [fractionId, characterId, since];
  if (opts.category) {
    const actions = actionsOf(opts.category);
    where.push(`\`action\` IN (${actions.map(() => '?').join(', ')})`);
    params.push(...actions);
  }
  if (opts.beforeId && opts.beforeId > 0) {
    where.push('`id` < ?');
    params.push(Math.trunc(opts.beforeId));
  }
  const rows = await q.query(
    `SELECT \`id\`, \`action\`, \`detail\`, \`target\`, \`created_at\` FROM \`faction_service_log\` WHERE ${where.join(' AND ')} ORDER BY \`id\` DESC LIMIT ${limit + 1}`,
    params,
  );
  return { entries: rows.slice(0, limit).map(entryOf), more: rows.length > limit };
}

/* ---------- Aufbewahrung ---------- */

export interface ServiceLogRetentionResult {
  skipped?: string;
  deleted: number;
}

/** Einträge älter als serviceLog.retentionDays löschen – nur mit Sicherung < 24 h (wie core/log-retention.ts) */
export async function runServiceLogRetention(
  opts: { now?: number; backupAt?: () => Promise<Date | null>; q?: Queryable } = {},
): Promise<ServiceLogRetentionResult> {
  const now = opts.now ?? Date.now();
  const q = opts.q ?? db();
  const backupAt = await (opts.backupAt ?? lastBackupTime)().catch(() => null);
  if (!backupAt || now - backupAt.getTime() > DAY_MS) {
    const skipped = backupAt ? 'letzte Sicherung älter als 24 h' : 'keine Sicherung gefunden';
    log.warn(`Dienstprotokoll-Aufbewahrung übersprungen: ${skipped}`);
    return { skipped, deleted: 0 };
  }
  const today = new Date(now);
  const cutoff = toDbDateTime(new Date(today.getFullYear(), today.getMonth(), today.getDate() - SERVICE_LOG_SETTINGS.retentionDays.get()));
  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await q.execute(`DELETE FROM \`faction_service_log\` WHERE \`created_at\` < ? LIMIT ${BATCH_SIZE}`, [cutoff]);
    deleted += r.affectedRows;
    if (r.affectedRows < BATCH_SIZE) break;
  }
  if (deleted) log.info(`Dienstprotokoll-Aufbewahrung: ${deleted} Einträge vor ${cutoff} gelöscht`);
  return { deleted };
}

let lastRetentionDay = -1;
const startOfDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** Aufräumjob: stündlich prüfen, einmal je Kalendertag löschen (wie fraction/duty-time.ts) */
export function registerServiceLog(): void {
  every('serviceLogRetention', 3_600_000, async () => {
    const day = startOfDay(Date.now());
    if (day === lastRetentionDay) return;
    const r = await runServiceLogRetention();
    if (!r.skipped) lastRetentionDay = day;
  });
}

/** Für Tests */
export function resetServiceLog(): void {
  lastRetentionDay = -1;
  pending.clear();
}
