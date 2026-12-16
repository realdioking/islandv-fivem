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
import { gangLeadMinRank, isActivityGang } from './org-activity';
import { defineFractionRight, effectiveMinRank, memberRight } from './member-rights';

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
  // ORGACT 14.12.2026: wichtige Aktionen der Gangs/Unternehmen (Kasse/Lager auch bei Staatsfraktionen)
  kasse: 'Kasse & Bank',
  lager: 'Lager',
  gangwar: 'Kämpfe',
  gebiet: 'Gebiete & Schutzgeld',
  firma: 'Firma (Preise, Käufe, Einstellungen)',
  geldwaesche: 'Geldwäsche',
  // SPECIAL-Verwaltung 15.12.2026: Ernennungen, Aufnahme/Entfernen und Codenamen der Special Units (nur Special-Protokoll)
  special: 'Special Units (Ernennungen, Mitglieder, Codenamen)',
} as const;
export type ServiceCategory = keyof typeof SERVICE_CATEGORIES;

/**
 * ORGACT 14.12.2026: Filterauswahl je Laptop – Staatsfraktionen wie bisher (+ Kasse/Lager), Gangs und Unternehmen nur
 * ihre wichtigen Aktionen (Betreiber: „Protokoll falls nur irgendwas wichtiges“).
 */
export type ServiceLogScope = 'state' | 'gang' | 'business' | 'special';
const ORG_ONLY: readonly string[] = ['gangwar', 'gebiet', 'firma', 'geldwaesche'];
/** SPECIAL-Verwaltung 15.12.2026: Filtergruppe nur im Special-Duty-Protokoll (Staatsfraktionen-Auswahl unverändert) */
const SPECIAL_ONLY: readonly string[] = ['special'];
export const SCOPE_CATEGORIES: Readonly<Record<ServiceLogScope, readonly ServiceCategory[]>> = {
  state: (Object.keys(SERVICE_CATEGORIES) as ServiceCategory[]).filter((k) => !ORG_ONLY.includes(k) && !SPECIAL_ONLY.includes(k)),
  gang: ['verwaltung', 'kasse', 'lager', 'gangwar', 'gebiet'],
  business: ['verwaltung', 'kasse', 'firma', 'geldwaesche'],
  // SPECIAL-Verwaltung 15.12.2026: nur Aktionen innerhalb des Special Duty (Betreiberwunsch)
  special: ['dienst', 'streife', 'einsatz', 'special'],
};
/** Fraktion → Anzeige-Bereich (Gang = wie die Darknet-App ab ID 11) */
export const scopeOfFraction = (fractionId: number): ServiceLogScope => (isActivityGang(fractionId) ? 'gang' : 'state');

const a = (label: string, category: ServiceCategory) => ({ label, category });
/** Aktionsschlüssel (Spalte `action`, max. 32 Zeichen) → Anzeigetext und Filtergruppe */
export const SERVICE_ACTIONS = {
  // Akten (Suchen/Öffnen wird bewusst NICHT protokolliert – Betreibervorgabe)
  akte_crime_add: a('Akteneintrag angelegt', 'akte'),
  akte_crime_remove: a('Akteneintrag gelöscht', 'akte'),
  akte_edit: a('Akte bearbeitet', 'akte'),
  akte_case_create: a('Fall angelegt', 'akte'),
  akte_case_edit: a('Fall bearbeitet', 'akte'),
  akte_case_delete: a('Fall gelöscht', 'akte'),
  // AKTEKLAERUNG 15.12.2026: Anzeige „Akte in Klärung“ (Schlüssel bleiben – bereits gespeicherte Einträge behalten ihren Text)
  akte_case_review_on: a('Akte in Klärung gesetzt', 'akte'),
  akte_case_review_off: a('Akte in Klärung aufgehoben', 'akte'),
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
  rank_right: a('Rangrecht geändert', 'verwaltung'), // FRAKRECHTE 16.12.2026
  member_service_number: a('Dienstnummer geändert', 'verwaltung'),
  member_civilduty: a('Zivildienst-Berechtigung geändert', 'verwaltung'),
  // ISLAACC 14.12.2026: Zugriff auf das IslaPic-Konto der Fraktion erteilt/entzogen (laptop/social-accounts.ts)
  member_islapic: a('IslaPic-Zugriff geändert', 'verwaltung'),
  // Medizin (SAMD) / Führerscheinstelle
  medic_ehk: a('Erste-Hilfe-Kurs eingetragen', 'medizin'),
  driving_license: a('Führerschein ausgestellt', 'lizenz'),
  // ORGACT 14.12.2026: wichtige Aktionen der Gangs und Unternehmen (Verwaltung oben: member_invite/kick/rank_*)
  member_fmedic: a('Feldmedic geändert', 'verwaltung'),
  bank_deposit: a('Geld eingezahlt', 'kasse'),
  bank_withdraw: a('Geld abgehoben', 'kasse'),
  storage_take: a('Aus dem Lager entnommen', 'lager'),
  gangwar_start: a('Kampf gestartet', 'gangwar'),
  territory_dealer: a('Dealer übernommen', 'gebiet'),
  protection_collect: a('Schutzgeld kassiert', 'gebiet'),
  business_price: a('Preise geändert', 'firma'),
  business_setting: a('Einstellung geändert', 'firma'),
  business_purchase: a('Kauf aus der Firmenkasse', 'firma'),
  laundering: a('Geld über die Firma gewaschen', 'geldwaesche'),
  // SPECIAL-Verwaltung 15.12.2026: Special Units (fraction/special-unit.ts logUnitChange, nur owner_type 2)
  special_member_add: a('In die Special Unit aufgenommen', 'special'),
  special_member_remove: a('Aus der Special Unit entfernt', 'special'),
  special_chief_set: a('Zum Chief ernannt', 'special'),
  special_chief_remove: a('Chief entzogen', 'special'),
  special_commander_set: a('Zum Commander ernannt', 'special'),
  special_commander_remove: a('Commander entzogen', 'special'),
  special_codename: a('Codename geändert', 'special'),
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
  if (!actor) return;
  writeLog(OWNER_FRACTION, actor.fractionId, actor.characterId, action, detail, target);
}

/** ORGACT 14.12.2026: Spalte owner_type (V098) – 0 = Fraktion (faction_id = fraction.id), 1 = Unternehmen (business.id) */
export const OWNER_FRACTION = 0;
export const OWNER_BUSINESS = 1;
/**
 * SPECIAL-Verwaltung 15.12.2026: 2 = Special-Duty-Protokoll der Special Unit (faction_id = Fraktion der Unit). Spalte ist
 * TINYINT UNSIGNED (V098) – keine Migration nötig. Bestandszeilen (0/1) bleiben unverändert.
 */
export const OWNER_SPECIAL = 2;
export type OwnerType = typeof OWNER_FRACTION | typeof OWNER_BUSINESS | typeof OWNER_SPECIAL;
/** Dienst-Aktionen aus dem Fraktionsprotokoll, die zusätzlich im Special-Duty-Protokoll erscheinen (ohne Doppel-Schreiben) */
export const SPECIAL_DUTY_FRACTION_ACTIONS: readonly ServiceAction[] = ['special_on', 'special_off'];

/**
 * SPECIAL-Verwaltung 15.12.2026: Aktion innerhalb des Special Duty bzw. der Special-Unit-Verwaltung protokollieren
 * (owner_type 2, faction_id = Fraktion des Handelnden). Fire-and-forget wie logService. Die Bedingung „im Special Duty“
 * prüft der Aufrufer (Streifen/Einsätze), Ernennungen/Aufnahme/Codenamen werden immer erfasst.
 */
export function logSpecialAction(actor: ServiceActor | null | undefined, action: ServiceAction, detail: unknown = '', target: unknown = ''): void {
  if (!actor) return;
  writeLog(OWNER_SPECIAL, actor.fractionId, actor.characterId, action, detail, target);
}

/** ORGACT 14.12.2026: wichtige Aktion eines Unternehmensmitglieds protokollieren (Unternehmen = `businessId` des Handelnden) */
export type BusinessActor = Pick<Character, 'characterId' | 'businessId'>;
export function logBusinessAction(actor: BusinessActor | null | undefined, action: ServiceAction, detail: unknown = '', target: unknown = ''): void {
  if (!actor) return;
  writeLog(OWNER_BUSINESS, actor.businessId, actor.characterId, action, detail, target);
}

/** Gemeinsamer Schreibweg (fire-and-forget) für Fraktionen und Unternehmen – ORGACT 14.12.2026 aus logService herausgelöst */
function writeLog(ownerType: OwnerType, ownerId: number, characterId: number, action: ServiceAction, detail: unknown, target: unknown): void {
  try {
    if (!(ownerId > 0) || !(characterId > 0)) return;
    if (!(action in SERVICE_ACTIONS)) return;
    const job = db()
      .execute('INSERT INTO `faction_service_log` (`faction_id`, `character_id`, `action`, `detail`, `target`, `owner_type`) VALUES (?, ?, ?, ?, ?, ?)', [
        ownerId,
        characterId,
        action,
        clip(detail, DETAIL_MAX),
        clip(target, TARGET_MAX),
        ownerType,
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

/**
 * FRAKRECHTE 16.12.2026: Einsicht in Protokoll und Dienstzeiten/Aktivität aller Mitglieder als delegierbare Rechte.
 * Vorgaben unverändert: Staatsfraktionen serviceLog.minRank bzw. dutyTime.viewOthersMinRank, Gangs (ab ID 11)
 * orgActivity.gangLeadMinRank. fraction/org-activity.ts prüft dieselben Rechte über den Schlüssel (kein Import-Zyklus).
 */
export const STAFF_RIGHTS = {
  serviceLog: defineFractionRight({
    key: 'serviceLog',
    label: 'Dienstprotokoll bzw. Protokoll der Mitglieder einsehen',
    group: 'Verwaltung',
    fractions: (fid) => fid > 0,
    minRankFor: (fid) => (isActivityGang(fid) ? gangLeadMinRank() : undefined),
    minRankSetting: SERVICE_LOG_SETTINGS.minRank,
  }),
  dutyTimesAll: defineFractionRight({
    key: 'dutyTimesAll',
    label: 'Dienstzeiten bzw. Aktivität aller Mitglieder einsehen',
    group: 'Verwaltung',
    fractions: (fid) => isDutyTracked(fid) || isActivityGang(fid),
    minRankFor: (fid) => (isActivityGang(fid) ? gangLeadMinRank() : undefined),
    minRankSetting: DUTY_SETTINGS.viewOthersMinRank,
  }),
};

/** Wirksame Schwelle des Protokolls der Fraktion (Anzeige; ORGACT 14.12.2026: Gangs orgActivity.gangLeadMinRank) */
export const serviceLogMinRankFor = (fractionId: number): number => effectiveMinRank(fractionId, STAFF_RIGHTS.serviceLog);
/** Wirksame Schwelle „Dienstzeiten aller Mitglieder“ der Fraktion (Anzeige) */
export const dutyOthersMinRankFor = (fractionId: number): number => effectiveMinRank(fractionId, STAFF_RIGHTS.dutyTimesAll);

type StaffViewer = Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'suspend'>;
/** Leitung: Protokolle der eigenen Fraktion ansehen (Recht serviceLog, nicht suspendiert) */
export const canViewServiceLog = (c: StaffViewer): boolean => c.fractionId > 0 && memberRight(c, STAFF_RIGHTS.serviceLog) && !isSuspended(c);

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
export function staffTools(c: StaffViewer, listFractionId: number): StaffTools {
  const own = c.fractionId > 0 && c.fractionId === listFractionId;
  const tracked = own && isDutyTracked(c.fractionId);
  return { dutyTime: tracked, dutyTimeAll: tracked && memberRight(c, STAFF_RIGHTS.dutyTimesAll), serviceLog: own && canViewServiceLog(c) }; // FRAKRECHTE 16.12.2026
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
  opts: { category?: ServiceCategory | ''; beforeId?: number; limit?: number; now?: number; ownerType?: OwnerType } = {},
  q: Queryable = db(),
): Promise<{ entries: ServiceLogEntry[]; more: boolean }> {
  const limit = Math.max(1, Math.min(PAGE_SIZE, Math.trunc(opts.limit ?? PAGE_SIZE)));
  const since = toDbDateTime(new Date((opts.now ?? Date.now()) - SERVICE_LOG_SETTINGS.retentionDays.get() * DAY_MS));
  // ORGACT 14.12.2026: owner_type (V098): 0 = Fraktion, 1 = Unternehmen (`fractionId` ist dann die business.id)
  const where = ['`owner_type` = ?', '`faction_id` = ?', '`character_id` = ?', '`created_at` >= ?'];
  const params: (string | number)[] = [opts.ownerType ?? OWNER_FRACTION, fractionId, characterId, since];
  if (opts.ownerType === OWNER_SPECIAL) {
    // SPECIAL-Verwaltung 15.12.2026: Special-Protokoll + Special-Duty an/aus aus dem Fraktionsprotokoll (dort einmal geschrieben)
    where[0] = `(\`owner_type\` = ? OR (\`owner_type\` = ? AND \`action\` IN (${SPECIAL_DUTY_FRACTION_ACTIONS.map(() => '?').join(', ')})))`;
    params.splice(1, 0, OWNER_FRACTION, ...SPECIAL_DUTY_FRACTION_ACTIONS);
  }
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
