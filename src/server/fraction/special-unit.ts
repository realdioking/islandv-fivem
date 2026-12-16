import { characters, type Character } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { defineFractionRight, memberRight } from './member-rights';
import { isSuspended } from '../../shared/suspension';
import { endDutyStatus } from './core';
import { logSpecialAction, type ServiceAction } from './service-log';
import { CODENAME_FIELD_BY_FRACTION, type CodenameField } from './service-identity';

/**
 * Sondereinheiten (Special Units) der Staatsfraktionen: SWAT (LSPD 2), HRT (FIB 3), Secret Service (GOV 6),
 * Special Forces (Army 7) – Mitgliedschaft, Chief, Commander, gemeinsame Tabelle, Sperre und Protokoll.
 *
 * Betreiberwünsche 13.12.2026 (wörtlich):
 * - „R10+ sollen über das verwalten einen und nur einen spieler als Chief ankreuzen können, Ich will das es auch
 *   Commander gibt die quasi 2. Chef sind und diese sollen auch wie der chief oder R10+ in der eigenen fraktions app
 *   bei verwaltung und verwalten des spielers spieler in die Unit rein oder raus machen können, Commander können nur
 *   3 gleichzeitig sein pro Unit, diese können vom Chief oder von R10+ angekreuzt werden.“
 * - „R10+ sollen sich nicht Chief oder Commander sein können diese sind so oder so über sie gestellt, mach das bei
 *   /settings rein wie viele spieler Chief und wie viele Commander sein können und die caps auf wie viele Mitglieder
 *   die Units gecappt sein sollen, R10+ zählen nicht ins cap rein.“
 *
 * Festlegungen:
 * - Unit-Mitglied = `gtf` = 1 in der Fraktion. Chief = Chief-Feld der Unit (swatchief/hrtchief/secrservchief/sfchief,
 *   Bestand), Commander = `unit_commander` (V062, eine Spalte – die Unit ergibt sich aus der Fraktion).
 * - „Leitung“ = Fraktionsrang ≥ `specialUnit.chiefAssignMinRank` (Standard 10). Die Leitung kreuzt Chiefs und
 *   Commander an, steht selbst darüber (kann weder Chief noch Commander werden) und zählt nicht ins Mitglieder-Cap.
 * - Chiefs je Unit höchstens `specialUnit.maxChiefs` (Standard 1). Bei 1 ersetzt ein neuer Chief den alten (atomar);
 *   bei mehr als 1 wird bei vollem Kontingent abgelehnt. Ein Chief ist nie zugleich Commander (Chief-Ernennung nimmt
 *   den Commander-Status weg, Commander-Ernennung eines Chiefs wird abgelehnt) – sonst würde er doppelt zählen.
 * - Commander je Unit höchstens `specialUnit.maxCommanders` (Standard 3); ankreuzbar von Leitung oder Chief.
 * - Mitglieder je Unit höchstens `specialUnit.maxMembers` (0 = unbegrenzt, Standard 0: Der Bestand hatte kein
 *   wirksames Cap – fraction_special_cap ist leer); Leitung zählt nicht mit und darf immer aufgenommen werden. Das
 *   Bestands-Cap fraction_special_cap.gtfCap (fraction/core.ts) gilt unverändert zusätzlich.
 * - Unit-Mitglieder aufnehmen/entfernen (Fraktions-App, laptop/lspd.ts + laptop/state-app.ts): Leitung, Chief und
 *   Commander der eigenen Unit. Chief/Commander (ohne Leitungsrang) dürfen niemanden mit Leitungsrang entfernen, ein
 *   Commander keinen Chief.
 * - Entfernen aus der Unit gibt Codename, Chief- und Commander-Status frei (eine UPDATE-Anweisung) und beendet den
 *   Spezialdienst. Verlassen der Fraktion: fraction/service-identity.ts (releaseServiceIdentity).
 * - Prüfen und Schreiben in einer Transaktion mit FOR UPDATE; zusätzlich je Unit nacheinander im Prozess (serialized).
 * - Jede Änderung in log_special_unit (V062) und im Serverlog.
 * Kein Admin-/Befehlsweg setzt `gtf` (nur die Laptop-Apps); das Kündigen setzt es zurück.
 */
const log = createLogger('special-unit');

export type ChiefField = 'swatchief' | 'hrtchief' | 'secrservchief' | 'sfchief';
export interface SpecialUnit {
  fractionId: number;
  /** Einheitsname (Meldungen) */
  unit: string;
  /** fester Codename-Präfix */
  prefix: string;
  field: CodenameField;
  /** Kopfzeile der Meldungen (Fraktion) */
  title: string;
  /** Bezeichnung des Codenamens in Meldungen */
  name: string;
  chief: ChiefField;
}
/** Fraktion → Sondereinheit (Präfixe und Texte wie im Bestand ChatEvent /codename) */
export const SPECIAL_UNITS: Readonly<Record<number, SpecialUnit>> = {
  2: { fractionId: 2, unit: 'SWAT', prefix: 'SWAT_', field: CODENAME_FIELD_BY_FRACTION[2]!, title: 'SAPD', name: 'SWAT-Codename', chief: 'swatchief' },
  3: { fractionId: 3, unit: 'HRT', prefix: 'HRT_', field: CODENAME_FIELD_BY_FRACTION[3]!, title: 'FIB', name: 'HRT-Codename', chief: 'hrtchief' },
  6: { fractionId: 6, unit: 'Secret Service', prefix: 'SECRSERV_', field: CODENAME_FIELD_BY_FRACTION[6]!, title: 'GOV', name: 'Secret Service Codename', chief: 'secrservchief' },
  7: { fractionId: 7, unit: 'Special Forces', prefix: 'SF_', field: CODENAME_FIELD_BY_FRACTION[7]!, title: 'ARMY', name: 'SF-Codename', chief: 'sfchief' },
};
export const unitOf = (fractionId: number): SpecialUnit | undefined => SPECIAL_UNITS[fractionId];

const CATEGORY = 'Fraktionen';
const S_LEAD_RANK = defineSetting({
  key: 'specialUnit.chiefAssignMinRank',
  label: 'Special Units: Leitungsrang (Chief/Commander ankreuzen)',
  category: CATEGORY,
  hint: 'Ab diesem Fraktionsrang: Chief und Commander ankreuzen, Unit-Mitglieder aufnehmen/entfernen; selbst nicht Chief/Commander, zählt nicht ins Mitglieder-Cap',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});
const S_MAX_CHIEFS = defineSetting({
  key: 'specialUnit.maxChiefs',
  label: 'Special Units: Chiefs je Unit',
  category: CATEGORY,
  hint: '1 = ein neuer Chief ersetzt den alten; mehr = Ablehnung, wenn alle Plätze belegt sind',
  type: 'int',
  default: 1,
  min: 1,
  max: 10,
});
const S_MAX_COMMANDERS = defineSetting({
  key: 'specialUnit.maxCommanders',
  label: 'Special Units: Commander je Unit',
  category: CATEGORY,
  hint: 'Commander = 2. Chef (ankreuzbar von Leitung oder Chief); 0 = keine Commander',
  type: 'int',
  default: 3,
  min: 0,
  max: 20,
});
const S_MAX_MEMBERS = defineSetting({
  key: 'specialUnit.maxMembers',
  label: 'Special Units: Mitglieder-Cap je Unit',
  category: CATEGORY,
  hint: '0 = unbegrenzt; Mitglieder ab Leitungsrang zählen nicht mit und dürfen immer aufgenommen werden',
  type: 'int',
  default: 0,
  min: 0,
  max: 500,
});
/**
 * SPECIAL-Verwaltung 15.12.2026 (Betreiberwunsch: „ich will da als R12+ die mitglieder ihrer eigenen fraktion verwalten
 * kann und darüber der R12+ jemanden zum Chief oder Commander auswählen kann und der Chief kann selber auch den button
 * sehen und andere zum Commander ernennen“): Mindestrang für „Verwalten“ (Chief/Commander ernennen und entziehen).
 * Bis 15.12.2026 galt dafür specialUnit.chiefAssignMinRank (10) – das bleibt der Leitungsrang (steht über Chief/Commander,
 * zählt nicht ins Cap, Aufnahme/Entfernen in der Fraktions-App).
 */
const S_ROLE_RANK = defineSetting({
  key: 'specialUnit.roleAssignMinRank',
  label: 'Special Units: Mindestrang Chief ernennen',
  category: CATEGORY,
  hint: 'Ab diesem Fraktionsrang: in Special Units › Verwaltung Chief (und Commander) der eigenen Unit ernennen/entziehen',
  type: 'int',
  default: 12,
  min: 1,
  max: 12,
});
/**
 * SPECIAL-Verwaltung 15.12.2026, Nachtrag (Betreiberwunsch „Mach das R12+ Chief und Commander auswählen kann und Chief
 * sowie R10 und R11 können Commander wählen“): Mindestrang Commander ernennen/entziehen (Chiefs immer).
 */
const S_COMMANDER_RANK = defineSetting({
  key: 'specialUnit.commanderAssignMinRank',
  label: 'Special Units: Mindestrang Commander ernennen',
  category: CATEGORY,
  hint: 'Ab diesem Fraktionsrang (sowie als Chief): in Special Units › Verwaltung Commander der eigenen Unit ernennen/entziehen',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});
/** SPECIAL-Verwaltung 15.12.2026: „Dienstzeiten“ und „Protokoll“ (nur Special Duty) – ab diesem Rang, Chiefs und Commander */
const S_RECORDS_RANK = defineSetting({
  key: 'specialUnit.recordsMinRank',
  label: 'Special Units: Mindestrang Dienstzeiten/Protokoll',
  category: CATEGORY,
  hint: 'Ab diesem Fraktionsrang (sowie Chief und Commander) in Special Units › Verwaltung die Special-Duty-Zeiten und das Special-Duty-Protokoll der Unit-Mitglieder der eigenen Fraktion sehen',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});
export const unitLeadRank = (): number => S_LEAD_RANK.get();
export const roleAssignMinRank = (): number => S_ROLE_RANK.get();
export const commanderAssignMinRank = (): number => S_COMMANDER_RANK.get();
export const specialRecordsMinRank = (): number => S_RECORDS_RANK.get();
export const maxChiefs = (): number => S_MAX_CHIEFS.get();
export const maxCommanders = (): number => S_MAX_COMMANDERS.get();
/** 0 = unbegrenzt */
export const maxUnitMembers = (): number => S_MAX_MEMBERS.get();

type RoleHolder = Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'unitCommander' | ChiefField>;
/**
 * Leitungsrang (über Chief und Commander). FRAKRECHTE 16.12.2026: bleibt eine reine Rangschwelle – er bestimmt, wer
 * nicht Chief/Commander werden kann, nicht ins Cap zählt und Ziele jeden Rangs bearbeiten darf (Struktur, kein Recht).
 * Das Aufnehmen/Entfernen selbst ist das Recht suManageMembers (Vorgabe ebenfalls specialUnit.chiefAssignMinRank).
 */
export const isUnitLead = (c: Pick<Character, 'fracRank'>): boolean => c.fracRank >= unitLeadRank();
/** Chief der Unit seiner Fraktion */
export const isUnitChief = (c: Pick<Character, 'fractionId' | ChiefField>): boolean => {
  const u = unitOf(c.fractionId);
  return !!u && c[u.chief] === true;
};
/** Commander der Unit seiner Fraktion */
export const isUnitCommander = (c: Pick<Character, 'fractionId' | 'unitCommander'>): boolean => !!unitOf(c.fractionId) && c.unitCommander === true;
/**
 * SUZUGRIFF 15.12.2026 (Betreiber: „Special Unit App, Streife und Einsatz darf nur, wer Special Duty ist, sehen, außer
 * PD, FIB, GOV oder Army R10+ sowie Chiefs und Commander; bei Mitgliedern gilt der Zugriff erst im Special Duty“).
 * Eine Regel für die App „Special Units“ (laptop/special.ts specialAccess) und die Ansichten „Special Units“ der
 * Streifen- und Einsatz-App. Vorher reichte dort die Unit-Mitgliedschaft (gtf) im normalen Dienst.
 */
export const SPECIAL_SUPERVISOR_FRACTIONS: readonly number[] = [2, 3, 6, 7];
export const SPECIAL_SUPERVISOR_RANK = 10;

/* ---------- FRAKRECHTE 16.12.2026: delegierbare Rechte (Vorgaben = bisherige Schwellen/Einstellungen) ---------- */
const SU_GROUP = 'Special Units';
const SU_FRACTIONS: readonly number[] = Object.keys(SPECIAL_UNITS).map(Number);
export const SU_RIGHTS = {
  access: defineFractionRight({
    key: 'suAccess',
    label: 'Special-Units-App, -Streifen und -Einsätze ohne Special Duty sehen',
    group: SU_GROUP,
    fractions: SPECIAL_SUPERVISOR_FRACTIONS,
    minRank: SPECIAL_SUPERVISOR_RANK,
  }),
  manageMembers: defineFractionRight({ key: 'suManageMembers', label: 'Special-Unit-Mitglieder aufnehmen/entfernen', group: SU_GROUP, fractions: SU_FRACTIONS, minRankSetting: S_LEAD_RANK }),
  assignChief: defineFractionRight({ key: 'suAssignChief', label: 'Chief (und Commander) der Special Unit ernennen', group: SU_GROUP, fractions: SU_FRACTIONS, minRankSetting: S_ROLE_RANK }),
  assignCommander: defineFractionRight({ key: 'suAssignCommander', label: 'Commander der Special Unit ernennen', group: SU_GROUP, fractions: SU_FRACTIONS, minRankSetting: S_COMMANDER_RANK }),
  records: defineFractionRight({ key: 'suRecords', label: 'Special-Duty-Zeiten und -Protokoll einsehen', group: SU_GROUP, fractions: SU_FRACTIONS, minRankSetting: S_RECORDS_RANK }),
};

type AccessHolder = Pick<Character, 'characterId' | 'duty' | 'specialduty' | 'fractionId' | 'fracRank' | 'unitCommander' | 'swatchief' | 'hrtchief' | 'sfchief' | 'secrservchief'>;
export const specialUnitAccess = (c: AccessHolder): boolean =>
  c.duty &&
  ((SPECIAL_SUPERVISOR_FRACTIONS.includes(c.fractionId) && memberRight(c, SU_RIGHTS.access)) ||
    c.specialduty ||
    c.swatchief || c.hrtchief || c.sfchief || c.secrservchief ||
    isUnitCommander(c));
/** SPECIAL-Verwaltung 15.12.2026: „Verwalten“ (Vorgabe specialUnit.roleAssignMinRank, Standard 12; FRAKRECHTE: Recht suAssignChief) */
export const isRoleAssigner = (c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank'>): boolean => memberRight(c, SU_RIGHTS.assignChief);
/** Chief ernennen/entziehen: ab specialUnit.roleAssignMinRank der eigenen Fraktion (mit Unit) – bis 15.12.2026 Leitungsrang */
export const canAssignChief = (c: RoleHolder): boolean => !!unitOf(c.fractionId) && isRoleAssigner(c);
/**
 * Commander ernennen/entziehen: ab specialUnit.commanderAssignMinRank (Standard 10), ab dem Chief-Rang oder als Chief –
 * bis 15.12.2026 Leitungsrang oder Chief. FRAKRECHTE 16.12.2026: Rangschwellen als Rechte suAssignCommander/suAssignChief.
 */
export const canAssignCommander = (c: RoleHolder): boolean =>
  !!unitOf(c.fractionId) && (memberRight(c, SU_RIGHTS.assignCommander) || isRoleAssigner(c) || isUnitChief(c));
/**
 * SPECIAL-Verwaltung 15.12.2026: Special-Duty-Zeiten und -Protokoll der eigenen Unit sehen – ab specialUnit.recordsMinRank
 * (Standard 10, FRAKRECHTE: Recht suRecords), Chief oder Commander; nicht suspendiert. Nur lesend.
 */
export const canViewSpecialRecords = (c: RoleHolder & Pick<Character, 'suspend'>): boolean =>
  !!unitOf(c.fractionId) && !isSuspended(c) && (memberRight(c, SU_RIGHTS.records) || isUnitChief(c) || isUnitCommander(c));
/** Unit-Mitglieder aufnehmen/entfernen: Leitung (FRAKRECHTE: Recht suManageMembers), Chief oder Commander */
export const canManageUnitMembers = (c: RoleHolder): boolean => !!unitOf(c.fractionId) && (memberRight(c, SU_RIGHTS.manageMembers) || isUnitChief(c) || isUnitCommander(c));

/* ---------- Sperre: Prüfen + Schreiben je Schlüssel nacheinander ---------- */
const locks = new Map<string, Promise<unknown>>();
export function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => undefined);
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return next;
}

/* ---------- Protokoll ---------- */
export interface UnitActor {
  characterId: number;
  name: string;
}
export type UnitAction = 'codename' | 'chief' | 'commander' | 'member';
export interface UnitLogEntry {
  fractionId: number;
  action: UnitAction;
  targetCharacterId: number;
  targetName: string;
  old: string;
  value: string;
  actor: UnitActor;
  source: string;
}
/** Eintrag in log_special_unit (in der Transaktion des Aufrufers) + Serverlog */
export async function logUnitChange(q: Queryable, e: UnitLogEntry): Promise<void> {
  await q.execute(
    'INSERT INTO `log_special_unit` (`fraction_id`, `action`, `target_character_id`, `target_name`, `old_value`, `new_value`, `actor_character_id`, `actor_name`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [e.fractionId, e.action, e.targetCharacterId, e.targetName.slice(0, 64), e.old.slice(0, 64), e.value.slice(0, 64), e.actor.characterId, e.actor.name.slice(0, 64), e.source.slice(0, 16)],
  );
  log.info(`Fraktion ${e.fractionId} ${e.action}: ${e.actor.name} (${e.actor.characterId}) → ${e.targetName} (${e.targetCharacterId}) „${e.old || '–'}“ → „${e.value || '–'}“ (${e.source})`);
  logSpecialProtocol(e);
}

/**
 * SPECIAL-Verwaltung 15.12.2026: dieselbe Änderung im Special-Duty-Protokoll des Handelnden (Verwaltung › Protokoll).
 * Fire-and-forget nach dem INSERT in log_special_unit; log_special_unit bleibt das vollständige Prüfprotokoll. Wird die
 * Transaktion danach doch zurückgerollt (nur bei einem späteren DB-Fehler derselben Anweisungskette), kann im Anzeige-
 * Protokoll ein Eintrag ohne Wirkung stehen – bewusst hingenommen, das Protokoll ist nur Anzeige.
 */
function logSpecialProtocol(e: UnitLogEntry): void {
  const actor = { characterId: e.actor.characterId, fractionId: e.fractionId };
  const on = e.value !== '';
  const detail = e.action === 'codename' ? `${e.old || '–'} → ${e.value || '–'}` : on ? e.value : e.old;
  let action: ServiceAction;
  switch (e.action) {
    case 'member':
      action = on ? 'special_member_add' : 'special_member_remove';
      break;
    case 'chief':
      action = on ? 'special_chief_set' : 'special_chief_remove';
      break;
    case 'commander':
      action = on ? 'special_commander_set' : 'special_commander_remove';
      break;
    default:
      action = 'special_codename';
  }
  logSpecialAction(actor, action, detail, e.targetName);
}

/* ---------- Meldungen ---------- */
export const MSG_NOT_MEMBER = 'Die Person ist nicht (mehr) Mitglied deiner Fraktion.';
export const MSG_NOT_UNIT_MEMBER = 'Die Person ist nicht (mehr) Mitglied der Sondereinheit.';
export const msgLeadNoRole = (rank: number) => `Ab Rang ${rank} steht man über Chief und Commander und kann beides nicht sein.`;
export const MSG_CHIEF_NOT_COMMANDER = 'Ein Chief kann nicht zugleich Commander sein.';
export const msgChiefsFull = (n: number, max: number) => `Es gibt bereits ${n} von ${max} Chiefs – nimm zuerst einem den Haken.`;
export const msgCommandersFull = (n: number, max: number) => `Es gibt bereits ${n} von ${max} Commandern – nimm zuerst einem den Haken.`;
export const msgMembersFull = (n: number, max: number) => `Die Einheit ist voll (${n} von ${max} Mitgliedern, Leitung zählt nicht mit).`;
export const MSG_TARGET_ABOVE = 'Du kannst niemanden aus der Einheit entfernen, der über dir steht.';

export type RoleResult = { ok: true; changed: boolean; name: string; accountId: number; replaced: { characterId: number; accountId: number; name: string }[] } | { ok: false; error: string };

const bool = (v: unknown) => v === true || Number(v) === 1;
const nameOf = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();
const online = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === characterId) return c;
  return undefined;
};

/** Ziel sperren (FOR UPDATE); null = nicht in der Fraktion */
async function lockTarget(q: Queryable, u: SpecialUnit, characterId: number): Promise<Row | null> {
  const [r] = await q.query(
    `SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\`, \`fractionID\`, \`fracRank\`, \`gtf\`, \`${u.chief}\` AS \`chief\`, \`unit_commander\`, \`${u.field}\` AS \`codename\` FROM \`characters\` WHERE \`id\` = ? LIMIT 1 FOR UPDATE`,
    [characterId],
  );
  return r && Number(r.fractionID) === u.fractionId ? r : null;
}

/** Zählen innerhalb der Transaktion (FOR UPDATE sperrt die gezählten Zeilen) */
async function lockedIds(q: Queryable, sql: string, params: (string | number)[]): Promise<Row[]> {
  return q.query(`${sql} FOR UPDATE`, params);
}

/** Anzahl Chiefs, Commander und zählender Mitglieder einer Unit (für die Anzeige) */
export async function unitCounts(fractionId: number): Promise<{ chiefs: number; commanders: number; members: number }> {
  const u = unitOf(fractionId);
  if (!u) return { chiefs: 0, commanders: 0, members: 0 };
  const [r] = await db().query(
    `SELECT COALESCE(SUM(\`${u.chief}\` = 1), 0) AS \`chiefs\`, COALESCE(SUM(\`unit_commander\` = 1), 0) AS \`commanders\`, COALESCE(SUM(\`gtf\` = 1 AND \`fracRank\` < ?), 0) AS \`members\` FROM \`characters\` WHERE \`fractionID\` = ?`,
    [unitLeadRank(), fractionId],
  );
  return { chiefs: Number(r?.chiefs ?? 0), commanders: Number(r?.commanders ?? 0), members: Number(r?.members ?? 0) };
}

export interface ChiefOptions {
  /** nur Unit-Mitglieder (Laptop); /chief des Bestands verlangte keine Unit-Mitgliedschaft */
  requireUnit: boolean;
}

/**
 * Chief setzen/entfernen. Berechtigung prüft der Aufrufer (canAssignChief bzw. /chief Rang 12).
 * maxChiefs = 1: ein neuer Chief ersetzt den alten (gleiche Transaktion); sonst Ablehnung bei vollem Kontingent.
 */
export function setUnitChief(actor: UnitActor, fractionId: number, characterId: number, on: boolean, source: string, opts: ChiefOptions): Promise<RoleResult> {
  const u = unitOf(fractionId);
  if (!u) return Promise.resolve({ ok: false, error: MSG_NOT_MEMBER });
  return serialized(`unit:${fractionId}`, async (): Promise<RoleResult> => {
    const result = await db().transaction(async (tx): Promise<RoleResult> => {
      const r = await lockTarget(tx, u, characterId);
      if (!r) return { ok: false, error: MSG_NOT_MEMBER };
      if (opts.requireUnit && !bool(r.gtf)) return { ok: false, error: MSG_NOT_UNIT_MEMBER };
      const name = nameOf(r);
      const accountId = Number(r.account_id);
      const base = { fractionId, action: 'chief' as const, targetCharacterId: characterId, targetName: name, actor, source };
      if (!on) {
        if (!bool(r.chief)) return { ok: true, changed: false, name, accountId, replaced: [] };
        await tx.execute(`UPDATE \`characters\` SET \`${u.chief}\` = 0 WHERE \`id\` = ?`, [characterId]);
        await logUnitChange(tx, { ...base, old: 'Chief', value: '' });
        return { ok: true, changed: true, name, accountId, replaced: [] };
      }
      if (Number(r.fracRank) >= unitLeadRank()) return { ok: false, error: msgLeadNoRole(unitLeadRank()) };
      if (bool(r.chief)) return { ok: true, changed: false, name, accountId, replaced: [] };
      const chiefs = await lockedIds(tx, `SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\` FROM \`characters\` WHERE \`fractionID\` = ? AND \`${u.chief}\` = 1`, [fractionId]);
      const max = maxChiefs();
      const replaced: { characterId: number; accountId: number; name: string }[] = [];
      if (chiefs.length >= max) {
        if (max !== 1) return { ok: false, error: msgChiefsFull(chiefs.length, max) };
        for (const c of chiefs) {
          await tx.execute(`UPDATE \`characters\` SET \`${u.chief}\` = 0 WHERE \`id\` = ?`, [Number(c.id)]);
          await logUnitChange(tx, { ...base, targetCharacterId: Number(c.id), targetName: nameOf(c), old: 'Chief', value: '' });
          replaced.push({ characterId: Number(c.id), accountId: Number(c.account_id), name: nameOf(c) });
        }
      }
      await tx.execute(`UPDATE \`characters\` SET \`${u.chief}\` = 1, \`unit_commander\` = 0 WHERE \`id\` = ?`, [characterId]);
      if (bool(r.unit_commander)) await logUnitChange(tx, { ...base, action: 'commander', old: 'Commander', value: '' });
      await logUnitChange(tx, { ...base, old: '', value: 'Chief' });
      return { ok: true, changed: true, name, accountId, replaced };
    });
    // Speicher erst nach dem Speichern
    if (result.ok && result.changed) {
      for (const x of result.replaced) {
        const o = online(x.characterId);
        if (o) o[u.chief] = false;
      }
      const t = online(characterId);
      if (t) {
        t[u.chief] = on;
        if (on) t.unitCommander = false;
      }
    }
    return result;
  });
}

/** Alle Chiefs der Unit entfernen (/chief none) – liefert die Namen */
export function clearUnitChiefs(actor: UnitActor, fractionId: number, source: string): Promise<string[]> {
  const u = unitOf(fractionId);
  if (!u) return Promise.resolve([]);
  return serialized(`unit:${fractionId}`, async () => {
    const removed = await db().transaction(async (tx) => {
      const chiefs = await lockedIds(tx, `SELECT \`id\`, \`firstname\`, \`lastname\` FROM \`characters\` WHERE \`fractionID\` = ? AND \`${u.chief}\` = 1`, [fractionId]);
      for (const c of chiefs) {
        await tx.execute(`UPDATE \`characters\` SET \`${u.chief}\` = 0 WHERE \`id\` = ?`, [Number(c.id)]);
        await logUnitChange(tx, { fractionId, action: 'chief', targetCharacterId: Number(c.id), targetName: nameOf(c), old: 'Chief', value: '', actor, source });
      }
      return chiefs.map((c) => ({ id: Number(c.id), name: nameOf(c) }));
    });
    // auch Online-Charaktere mit veraltetem Flag (z. B. vor V062 nicht freigegeben)
    for (const c of characters.values()) if (c.fractionId === fractionId) c[u.chief] = false;
    return removed.map((x) => x.name);
  });
}

/** Commander setzen/entfernen (nur Unit-Mitglieder). Berechtigung prüft der Aufrufer (canAssignCommander). */
export function setUnitCommander(actor: UnitActor, fractionId: number, characterId: number, on: boolean, source: string): Promise<RoleResult> {
  const u = unitOf(fractionId);
  if (!u) return Promise.resolve({ ok: false, error: MSG_NOT_MEMBER });
  return serialized(`unit:${fractionId}`, async (): Promise<RoleResult> => {
    const result = await db().transaction(async (tx): Promise<RoleResult> => {
      const r = await lockTarget(tx, u, characterId);
      if (!r) return { ok: false, error: MSG_NOT_MEMBER };
      const name = nameOf(r);
      const accountId = Number(r.account_id);
      const base = { fractionId, action: 'commander' as const, targetCharacterId: characterId, targetName: name, actor, source };
      if (!on) {
        if (!bool(r.unit_commander)) return { ok: true, changed: false, name, accountId, replaced: [] };
        await tx.execute('UPDATE `characters` SET `unit_commander` = 0 WHERE `id` = ?', [characterId]);
        await logUnitChange(tx, { ...base, old: 'Commander', value: '' });
        return { ok: true, changed: true, name, accountId, replaced: [] };
      }
      if (!bool(r.gtf)) return { ok: false, error: MSG_NOT_UNIT_MEMBER };
      if (Number(r.fracRank) >= unitLeadRank()) return { ok: false, error: msgLeadNoRole(unitLeadRank()) };
      if (bool(r.chief)) return { ok: false, error: MSG_CHIEF_NOT_COMMANDER };
      if (bool(r.unit_commander)) return { ok: true, changed: false, name, accountId, replaced: [] };
      const commanders = await lockedIds(tx, 'SELECT `id` FROM `characters` WHERE `fractionID` = ? AND `unit_commander` = 1', [fractionId]);
      const max = maxCommanders();
      if (commanders.length >= max) return { ok: false, error: msgCommandersFull(commanders.length, max) };
      await tx.execute('UPDATE `characters` SET `unit_commander` = 1 WHERE `id` = ?', [characterId]);
      await logUnitChange(tx, { ...base, old: '', value: 'Commander' });
      return { ok: true, changed: true, name, accountId, replaced: [] };
    });
    if (result.ok && result.changed) {
      const t = online(characterId);
      if (t) t.unitCommander = on;
    }
    return result;
  });
}

export interface MembershipOptions {
  /** Ausführender (für Rangvergleich beim Entfernen) */
  by: RoleHolder;
}

/**
 * Unit-Mitgliedschaft setzen (gtf). Aufnehmen prüft das Mitglieder-Cap (Leitung zählt nicht und darf immer);
 * Entfernen gibt Codename, Chief- und Commander-Status frei und beendet den Spezialdienst.
 * Berechtigung (canManageUnitMembers) prüft der Aufrufer; hier zusätzlich die Rangregeln beim Entfernen.
 */
export function setUnitMembership(actor: UnitActor, fractionId: number, characterId: number, on: boolean, source: string, opts: MembershipOptions): Promise<RoleResult> {
  const u = unitOf(fractionId);
  if (!u) return Promise.resolve({ ok: false, error: MSG_NOT_MEMBER });
  return serialized(`unit:${fractionId}`, async (): Promise<RoleResult> => {
    const lead = unitLeadRank();
    const result = await db().transaction(async (tx): Promise<RoleResult> => {
      const r = await lockTarget(tx, u, characterId);
      if (!r) return { ok: false, error: MSG_NOT_MEMBER };
      const name = nameOf(r);
      const accountId = Number(r.account_id);
      const unchanged: RoleResult = { ok: true, changed: false, name, accountId, replaced: [] };
      const base = { fractionId, action: 'member' as const, targetCharacterId: characterId, targetName: name, actor, source };
      if (on) {
        if (bool(r.gtf)) return unchanged;
        const max = maxUnitMembers();
        if (max > 0 && Number(r.fracRank) < lead) {
          const members = await lockedIds(tx, 'SELECT `id` FROM `characters` WHERE `fractionID` = ? AND `gtf` = 1 AND `fracRank` < ?', [fractionId, lead]);
          if (members.length >= max) return { ok: false, error: msgMembersFull(members.length, max) };
        }
        await tx.execute('UPDATE `characters` SET `gtf` = 1 WHERE `id` = ?', [characterId]);
        await logUnitChange(tx, { ...base, old: '', value: u.unit });
        return { ok: true, changed: true, name, accountId, replaced: [] };
      }
      if (!bool(r.gtf)) return unchanged;
      // Chief/Commander ohne Leitungsrang: niemanden mit Leitungsrang, ein Commander keinen Chief
      if (!isUnitLead(opts.by) && opts.by.fractionId === fractionId) {
        if (Number(r.fracRank) >= lead || (bool(r.chief) && !isUnitChief(opts.by))) return { ok: false, error: MSG_TARGET_ABOVE };
      }
      await tx.execute(
        `UPDATE \`characters\` SET \`gtf\` = 0, \`specialduty\` = 0, \`${u.field}\` = '', \`${u.chief}\` = 0, \`unit_commander\` = 0 WHERE \`id\` = ?`,
        [characterId],
      );
      const freed = [String(r.codename ?? '') && `Codename ${String(r.codename)}`, bool(r.chief) && 'Chief', bool(r.unit_commander) && 'Commander'].filter(Boolean).join(', ');
      await logUnitChange(tx, { ...base, old: freed ? `${u.unit} (${freed})` : u.unit, value: '' });
      return { ok: true, changed: true, name, accountId, replaced: [] };
    });
    if (result.ok && result.changed) {
      const t = online(characterId);
      if (t && t.fractionId === fractionId) {
        t.gtf = on;
        if (!on) {
          t[u.field] = '';
          t[u.chief] = false;
          t.unitCommander = false;
          // 12.12.2026: Spezialdienst mit Waffensatz-Wechsel beenden (vorher nur Flag → Dienstwaffen im falschen Satz)
          await endDutyStatus(t, { specialduty: true });
        }
      }
    }
    return result;
  });
}
