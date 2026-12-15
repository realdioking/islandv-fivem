import { characterOf, type Character } from '../character/character';
import { allowSelfTarget } from '../core/self-target';
import { db, type Row } from '../core/db';
import { expectCallback } from '../core/events';
import { createLogger } from '../core/logger';
import { players, type IvPlayer } from '../core/player';
import { hasMemberRight } from '../fraction/member-rights';
import { buildDetail, executorName } from '../laptop/akte';
import { activeWarrantsFor } from '../laptop/warrants';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { forgetLawyerLicense, licenseNumber, rememberLawyerLicense } from './lawyer-registry';
import { S_LAWYER_MAX_DAYS, S_MANDATE_DAYS } from './settings';
import { characterName, DENIED, dojMail, esc, fmtDate, isDojOnDuty, notifyPlayer, onlineByCharacterId } from './common';

/**
 * DOJ-Paket – Anwaltszulassung und Mandate (V068, 13.12.2026, Betreiberwunsch).
 *
 * - Erteilen/Entziehen: DOJ im Dienst mit Einzelrecht `lawyerLicense` (Standard Leitung, `doj.lawyerLicenseMinRank`).
 *   Auch an Zivilisten; Befristung optional (0 = unbefristet, sonst 1 … `doj.lawyerLicenseMaxDays` Tage). Höchstens
 *   eine gültige Zulassung je Charakter. Entziehen beendet alle laufenden Mandate. Betroffene erhalten eine Mail.
 * - Anwaltsausweis zeigen: über das vorhandene Ausweis-Fenster (hud „DutyID“ mit eigenen Beschriftungen) an sich und
 *   alle Personen in 2 m (gleiche Dimension) – wie „Ausweis zeigen“ im X-Menü.
 * - Mandat: Anwalt fragt einen Online-Spieler an (Ja/Nein-Fenster, 5 Minuten gültig, serverseitig gemerkt). Nach
 *   Zustimmung darf der Anwalt `doj.mandateDays` Tage lang die Akte des Mandanten einsehen (offene Straftaten,
 *   Haftzeit/Bußgeldsumme, Lizenzen und Sperren, aktive Haftbefehle, offene Kaution). Interne Polizeinotiz,
 *   Fingerabdruck, Haus/Zugehörigkeit bleiben verborgen (Festlegung). Beide Seiten können das Mandat jederzeit beenden.
 * - Liste zugelassener Anwälte: für alle Spieler in der App „Justiz“ (Name, Zulassungsnr., Telefonnummer, online).
 * - 14.12.2026 (Betreiberwunsch): Die Zulassung erscheint zusätzlich wie eine Lizenz – im Lizenzen-Dokument
 *   („Lizenzen zeigen“, interaction/documents.ts) und in Akte/Mandantenakte (laptop/akte.ts, ID 10, mit Gültigkeit).
 *   Grundlage ist der Speicher in lawyer-registry.ts, den Erteilen/Entziehen/activeLicenseOf aktuell halten.
 * - Gefängnisbesuch: keine vorhandene Besuchsmechanik im Bestand → nicht gebaut (offener Punkt).
 */
const log = createLogger('justice-lawyers');
const TITLE_YESNO = 'Anwalt';
const MANDATE_REQUEST_TTL = 5 * 60_000;
const SHOW_RANGE = 2;
export const REVOKE_REASON_MAX = 255;

export interface LicenseView {
  id: number;
  number: string;
  characterId: number;
  name: string;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  active: boolean;
}
export interface LawyerListEntry {
  licenseId: number;
  number: string;
  characterId: number;
  name: string;
  phone: number;
  online: boolean;
  expiresAt: string | null;
}
export interface MandateView {
  id: number;
  lawyerId: number;
  lawyerName: string;
  clientId: number;
  clientName: string;
  createdAt: string;
  expiresAt: string;
}

// 14.12.2026: licenseNumber liegt im Zulassungsspeicher (lawyer-registry.ts, ohne DB-/Akte-Abhängigkeiten für documents.ts)
export { licenseNumber };
const ACTIVE_SQL = '`revoked_at` IS NULL AND (`expires_at` IS NULL OR `expires_at` > NOW())';
const LICENSE_COLUMNS = '`id`, `character_id`, `character_name`, `issued_by_name`, `issued_at`, `expires_at`, `revoked_at`, `revoked_by_name`';

export function toLicenseView(r: Row, now = new Date()): LicenseView {
  const exp = r.expires_at != null ? new Date(r.expires_at as string | Date) : null;
  return {
    id: Number(r.id),
    number: licenseNumber(Number(r.id)),
    characterId: Number(r.character_id),
    name: String(r.character_name ?? ''),
    issuedBy: String(r.issued_by_name ?? ''),
    issuedAt: fmtDate(r.issued_at),
    expiresAt: r.expires_at != null ? fmtDate(r.expires_at) : null,
    revokedAt: r.revoked_at != null ? fmtDate(r.revoked_at) : null,
    revokedBy: r.revoked_by_name != null ? String(r.revoked_by_name) : null,
    active: r.revoked_at == null && (exp === null || Number.isNaN(exp.getTime()) || exp > now),
  };
}
function toMandateView(r: Row): MandateView {
  return {
    id: Number(r.id),
    lawyerId: Number(r.lawyer_character_id),
    lawyerName: String(r.lawyer_name ?? ''),
    clientId: Number(r.client_character_id),
    clientName: String(r.client_name ?? ''),
    createdAt: fmtDate(r.created_at),
    expiresAt: fmtDate(r.expires_at),
  };
}

function fail(p: IvPlayer, text: string): string {
  notifyPlayer(p, 'red', text);
  return text;
}

/* ---------- Rechte / Abfragen ---------- */
export async function canLicense(c: Character | undefined): Promise<boolean> {
  return isDojOnDuty(c) && (await hasMemberRight(c, 'lawyerLicense'));
}

export async function activeLicenseOf(characterId: number): Promise<LicenseView | null> {
  const [r] = await db().query(`SELECT ${LICENSE_COLUMNS} FROM \`justice_lawyer_licenses\` WHERE \`character_id\` = ? AND ${ACTIVE_SQL} ORDER BY \`id\` DESC LIMIT 1`, [characterId]);
  const view = r ? toLicenseView(r) : null;
  // 14.12.2026 (Anwalt unter Lizenzen): Speicher für Lizenzen-Dokument/Akte mit dem DB-Stand abgleichen
  if (r && view?.active) rememberLawyerLicense(characterId, view.id, parseDbDate(r.expires_at));
  else if (!view) forgetLawyerLicense(characterId);
  return view;
}

/** Liste zugelassener Anwälte (für alle) */
export async function activeLawyers(): Promise<LawyerListEntry[]> {
  const rows = await db().query(
    'SELECT l.`id`, l.`character_id`, l.`character_name`, l.`expires_at`, c.`phoneNumber` FROM `justice_lawyer_licenses` l LEFT JOIN `characters` c ON c.`id` = l.`character_id` WHERE l.`revoked_at` IS NULL AND (l.`expires_at` IS NULL OR l.`expires_at` > NOW()) ORDER BY l.`character_name` LIMIT 200',
  );
  return rows.map((r) => {
    const characterId = Number(r.character_id);
    return {
      licenseId: Number(r.id),
      number: licenseNumber(Number(r.id)),
      characterId,
      name: String(r.character_name ?? ''),
      phone: Number(r.phoneNumber ?? 0),
      online: !!onlineByCharacterId(characterId),
      expiresAt: r.expires_at != null ? fmtDate(r.expires_at) : null,
    };
  });
}

/** DOJ-Verwaltung: gültige und zuletzt entzogene/abgelaufene Zulassungen */
export async function licenseOverview(): Promise<LicenseView[]> {
  const rows = await db().query(`SELECT ${LICENSE_COLUMNS} FROM \`justice_lawyer_licenses\` ORDER BY (\`revoked_at\` IS NULL) DESC, \`id\` DESC LIMIT 100`);
  return rows.map((r) => toLicenseView(r));
}

export async function mandatesOfLawyer(characterId: number): Promise<MandateView[]> {
  const rows = await db().query(
    'SELECT * FROM `justice_mandates` WHERE `lawyer_character_id` = ? AND `ended_at` IS NULL AND `expires_at` > NOW() ORDER BY `id` DESC LIMIT 100',
    [characterId],
  );
  return rows.map(toMandateView);
}
export async function mandatesOfClient(characterId: number): Promise<MandateView[]> {
  const rows = await db().query(
    'SELECT * FROM `justice_mandates` WHERE `client_character_id` = ? AND `ended_at` IS NULL AND `expires_at` > NOW() ORDER BY `id` DESC LIMIT 50',
    [characterId],
  );
  return rows.map(toMandateView);
}
async function activeMandate(lawyerId: number, clientId: number): Promise<Row | undefined> {
  const [r] = await db().query(
    'SELECT * FROM `justice_mandates` WHERE `lawyer_character_id` = ? AND `client_character_id` = ? AND `ended_at` IS NULL AND `expires_at` > NOW() ORDER BY `id` DESC LIMIT 1',
    [lawyerId, clientId],
  );
  return r;
}

/* ---------- Zulassung erteilen / entziehen ---------- */
const granting = new Set<number>();

/** Zulassung erteilen; days 0 = unbefristet. Liefert Fehlertext oder null */
export async function grantLicense(p: IvPlayer, targetId: number, days: number, now = new Date()): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canLicense(c))) return fail(p, DENIED);
  const maxDays = S_LAWYER_MAX_DAYS.get();
  if (!Number.isInteger(days) || days < 0 || days > maxDays) return fail(p, `Die Befristung muss zwischen 0 (unbefristet) und ${maxDays} Tagen liegen!`);
  if (targetId === c.characterId && !allowSelfTarget()) return fail(p, 'Du kannst dir nicht selbst eine Zulassung erteilen!');
  if (granting.has(targetId)) return fail(p, 'Für diese Person wird gerade eine Zulassung bearbeitet!');
  granting.add(targetId);
  try {
    const name = await characterName(targetId);
    if (!name) return fail(p, 'Person nicht gefunden!');
    if (await activeLicenseOf(targetId)) return fail(p, `${name} ist bereits als Anwalt zugelassen!`);
    const expires = days > 0 ? new Date(now.getTime() + days * 86_400_000) : null;
    const by = executorName(c);
    const ins = await db().execute(
      'INSERT INTO `justice_lawyer_licenses` (`character_id`, `character_name`, `issued_by_character_id`, `issued_by_name`, `issued_at`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?)',
      [targetId, name, c.characterId, by, toDbDateTime(now), expires ? toDbDateTime(expires) : null],
    );
    const no = licenseNumber(ins.insertId);
    rememberLawyerLicense(targetId, ins.insertId, expires); // 14.12.2026: sofort unter „Lizenzen“ und in der Akte sichtbar
    const until = expires ? `gültig bis ${fmtDate(expires)}` : 'unbefristet';
    log.info(`Anwaltszulassung ${no} für ${name} (${targetId}) von ${c.fullName} (${c.characterId}), ${until}`);
    notifyPlayer(p, 'green', `${name} ist jetzt als Anwalt zugelassen (${no}, ${until}).`);
    await dojMail(targetId, 'Anwaltszulassung erteilt', [
      `Ihnen wurde die Zulassung als Rechtsanwalt erteilt.`,
      `<strong>Zulassungsnummer:</strong> ${no}<br><strong>Gültigkeit:</strong> ${until}<br><strong>Erteilt von:</strong> ${esc(by)}`,
      'Ihren Anwaltsausweis zeigen und Mandate verwalten Sie im Laptop unter „Justiz“.',
    ]).catch((e) => log.error(`Mail Anwaltszulassung ${no}`, e));
    return null;
  } finally {
    granting.delete(targetId);
  }
}

/** Zulassung entziehen (beendet laufende Mandate) */
export async function revokeLicense(p: IvPlayer, licenseId: number, reasonRaw: string): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canLicense(c))) return fail(p, DENIED);
  const reason = reasonRaw.trim().slice(0, REVOKE_REASON_MAX);
  const by = executorName(c);
  const [row] = await db().query(`SELECT ${LICENSE_COLUMNS} FROM \`justice_lawyer_licenses\` WHERE \`id\` = ? LIMIT 1`, [licenseId]);
  if (!row) return fail(p, 'Zulassung nicht gefunden!');
  const res = await db().execute('UPDATE `justice_lawyer_licenses` SET `revoked_at` = NOW(), `revoked_by_name` = ?, `revoke_reason` = ? WHERE `id` = ? AND `revoked_at` IS NULL', [
    by,
    reason || null,
    licenseId,
  ]);
  if (res.affectedRows === 0) return fail(p, 'Diese Zulassung wurde bereits entzogen!');
  const lawyerId = Number(row.character_id);
  forgetLawyerLicense(lawyerId, licenseId); // 14.12.2026: sofort aus „Lizenzen“ und Akte entfernt
  const name = String(row.character_name ?? '');
  const ended = await db().execute("UPDATE `justice_mandates` SET `ended_at` = NOW(), `ended_by_name` = 'Zulassung entzogen' WHERE `lawyer_character_id` = ? AND `ended_at` IS NULL", [lawyerId]);
  const no = licenseNumber(licenseId);
  log.info(`Anwaltszulassung ${no} von ${name} (${lawyerId}) entzogen von ${c.fullName} (${c.characterId}); ${ended.affectedRows} Mandate beendet. Grund: ${reason || '–'}`);
  notifyPlayer(p, 'green', `Die Zulassung ${no} von ${name} wurde entzogen.`);
  const on = onlineByCharacterId(lawyerId);
  if (on) notifyPlayer(on.player, 'red', `Deine Anwaltszulassung ${no} wurde vom DOJ entzogen.`, 20);
  await dojMail(lawyerId, 'Anwaltszulassung entzogen', [
    `Ihre Zulassung als Rechtsanwalt (${no}) wurde entzogen.`,
    `<strong>Entzogen von:</strong> ${esc(by)}<br><strong>Grund:</strong> ${reason ? esc(reason) : 'ohne Angabe'}`,
    'Laufende Mandate wurden beendet.',
  ]).catch((e) => log.error(`Mail Entzug ${no}`, e));
  return null;
}

/* ---------- Anwaltsausweis ---------- */
/** Ausweisdaten im Format des vorhandenen Dienstausweis-Fensters (DutyID.vue, optionale Beschriftungen) */
export function lawyerIdJson(lic: LicenseView): string {
  return JSON.stringify({
    name: 'Zugelassener Rechtsanwalt',
    id: lic.number,
    rank: lic.name,
    clearance: lic.expiresAt ? `bis ${lic.expiresAt.slice(0, 10)}` : 'unbefristet',
    labels: { title: 'Anwaltsausweis', name: 'Zulassung', id: 'Zulassungsnr.', rank: 'Name', clearance: 'Gültigkeit', signature: 'Department of Justice' },
  });
}

/** Ausweis zeigen: an sich selbst und alle in 2 m (gleiche Dimension); liefert die Anzahl der anderen Betrachter */
export async function showLawyerId(p: IvPlayer): Promise<number> {
  const c = characterOf(p);
  if (!c) return 0;
  const lic = await activeLicenseOf(c.characterId);
  if (!lic) {
    fail(p, 'Du hast keine gültige Anwaltszulassung!');
    return 0;
  }
  const json = lawyerIdJson(lic);
  p.triggerEvent('hud_show', 'DutyID', json);
  let shown = 0;
  for (const o of players.inRange(p.position, SHOW_RANGE, p.dimension)) {
    if (o === p) continue;
    o.triggerEvent('hud_show', 'DutyID', json);
    shown++;
  }
  notifyPlayer(p, 'green', shown > 0 ? `Du hast deinen Anwaltsausweis ${shown === 1 ? 'einer Person' : `${shown} Personen`} gezeigt.` : 'Niemand ist nah genug – nur du siehst den Ausweis.');
  return shown;
}

/* ---------- Mandate ---------- */
/** Offene Anfragen: Mandant (characterId) → { Anwalt, gültig bis } */
const pendingMandates = new Map<number, { lawyerId: number; until: number }>();
const mandateBusy = new Set<number>();

/** Online-Spieler zur Mandatsanfrage suchen (mind. 3 Zeichen) */
export function searchOnline(term: string, exceptId: number): { id: number; name: string }[] {
  const t = term.trim().toLowerCase();
  if (t.length < 3) return [];
  const out: { id: number; name: string }[] = [];
  for (const p of players.all()) {
    const c = characterOf(p);
    if (!c?.loaded || (c.characterId === exceptId && !allowSelfTarget())) continue;
    if (c.fullName.toLowerCase().includes(t)) out.push({ id: c.characterId, name: c.fullName });
    if (out.length >= 20) break;
  }
  return out;
}

export async function requestMandate(p: IvPlayer, clientId: number): Promise<string | null> {
  const c = characterOf(p);
  if (!c) return DENIED;
  const lic = await activeLicenseOf(c.characterId);
  if (!lic) return fail(p, 'Du hast keine gültige Anwaltszulassung!');
  if (clientId === c.characterId && !allowSelfTarget()) return fail(p, 'Du kannst dich nicht selbst vertreten!');
  const t = onlineByCharacterId(clientId);
  if (!t) return fail(p, 'Die Person ist nicht online – Mandate brauchen ihre Zustimmung.');
  if (await activeMandate(c.characterId, clientId)) return fail(p, `Du vertrittst ${t.fullName} bereits.`);
  const pend = pendingMandates.get(clientId);
  if (pend && pend.until > Date.now()) return fail(p, `${t.fullName} hat bereits eine offene Mandatsanfrage.`);
  pendingMandates.set(clientId, { lawyerId: c.characterId, until: Date.now() + MANDATE_REQUEST_TTL });
  expectCallback(t.player, 'yesNo_lawyerMandate', MANDATE_REQUEST_TTL);
  t.player.triggerEvent(
    'hud_show',
    'YesNo',
    JSON.stringify({
      title: TITLE_YESNO,
      text: `Rechtsanwalt ${c.fullName} (${lic.number}) möchte dich vertreten und dafür deine Akte einsehen. Zustimmen?`,
      id: c.characterId,
      function: 'yesNo_lawyerMandate',
    }),
  );
  notifyPlayer(p, 'green', `Mandatsanfrage an ${t.fullName} gesendet.`);
  return null;
}

/** Antwort des Mandanten (Ja/Nein-Fenster) */
export async function answerMandate(p: IvPlayer, lawyerId: number, state: number, now = new Date()): Promise<string | null> {
  const client = characterOf(p);
  if (!client) return DENIED;
  const pend = pendingMandates.get(client.characterId);
  if (!pend || pend.lawyerId !== lawyerId) return null;
  pendingMandates.delete(client.characterId);
  const lawyer = onlineByCharacterId(lawyerId);
  if (pend.until < Date.now()) return fail(p, 'Die Mandatsanfrage ist abgelaufen.');
  if (state !== 1) {
    notifyPlayer(p, 'yellow', 'Du hast die Mandatsanfrage abgelehnt.');
    if (lawyer) notifyPlayer(lawyer.player, 'red', `${client.fullName} hat deine Mandatsanfrage abgelehnt.`);
    return null;
  }
  if (mandateBusy.has(client.characterId)) return null;
  mandateBusy.add(client.characterId);
  try {
    const lic = await activeLicenseOf(lawyerId);
    if (!lic) return fail(p, 'Der Anwalt ist nicht mehr zugelassen.');
    if (await activeMandate(lawyerId, client.characterId)) return null;
    const expires = new Date(now.getTime() + S_MANDATE_DAYS.get() * 86_400_000);
    const ins = await db().execute(
      'INSERT INTO `justice_mandates` (`lawyer_character_id`, `lawyer_name`, `client_character_id`, `client_name`, `created_at`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?)',
      [lawyerId, lic.name, client.characterId, client.fullName, toDbDateTime(now), toDbDateTime(expires)],
    );
    log.info(`Mandat #${ins.insertId}: ${lic.name} (${lawyerId}) vertritt ${client.fullName} (${client.characterId}) bis ${toDbDateTime(expires)}`);
    notifyPlayer(p, 'green', `${lic.name} vertritt dich jetzt (bis ${fmtDate(expires)}). Beenden kannst du das Mandat im Laptop unter „Justiz“.`);
    if (lawyer) notifyPlayer(lawyer.player, 'green', `${client.fullName} hat dein Mandat angenommen – die Akte findest du unter „Justiz“.`);
    return null;
  } finally {
    mandateBusy.delete(client.characterId);
  }
}

/** Mandat beenden (Anwalt oder Mandant) */
export async function endMandate(p: IvPlayer, mandateId: number): Promise<string | null> {
  const c = characterOf(p);
  if (!c) return DENIED;
  const [row] = await db().query('SELECT * FROM `justice_mandates` WHERE `id` = ? AND `ended_at` IS NULL LIMIT 1', [mandateId]);
  if (!row) return fail(p, 'Dieses Mandat besteht nicht mehr.');
  const lawyerId = Number(row.lawyer_character_id);
  const clientId = Number(row.client_character_id);
  if (c.characterId !== lawyerId && c.characterId !== clientId) return fail(p, DENIED);
  const res = await db().execute('UPDATE `justice_mandates` SET `ended_at` = NOW(), `ended_by_name` = ? WHERE `id` = ? AND `ended_at` IS NULL', [c.fullName, mandateId]);
  if (res.affectedRows === 0) return fail(p, 'Dieses Mandat besteht nicht mehr.');
  log.info(`Mandat #${mandateId} beendet von ${c.fullName} (${c.characterId})`);
  notifyPlayer(p, 'green', 'Das Mandat wurde beendet.');
  const other = onlineByCharacterId(c.characterId === lawyerId ? clientId : lawyerId);
  if (other && other !== c) notifyPlayer(other.player, 'yellow', `${c.fullName} hat das Mandat beendet.`);
  return null;
}

/** Akteneinsicht des Anwalts (gültige Zulassung + laufendes Mandat). null = verweigert */
export async function clientFile(p: IvPlayer, clientId: number): Promise<Record<string, unknown> | null> {
  const c = characterOf(p);
  if (!c) return null;
  if (!(await activeLicenseOf(c.characterId))) {
    fail(p, 'Du hast keine gültige Anwaltszulassung!');
    return null;
  }
  if (!(await activeMandate(c.characterId, clientId))) {
    fail(p, 'Ohne laufendes Mandat keine Akteneinsicht!');
    return null;
  }
  const d = await buildDetail(clientId);
  if (!d) {
    fail(p, 'Person nicht gefunden!');
    return null;
  }
  const warrants = await activeWarrantsFor(clientId);
  const [bail] = await db().query("SELECT `id`, `amount`, `reason` FROM `justice_bails` WHERE `prisoner_character_id` = ? AND `status` = 'open' ORDER BY `id` DESC LIMIT 1", [clientId]);
  log.info(`Akteneinsicht: Anwalt ${c.fullName} (${c.characterId}) → Mandant ${d.firstname} ${d.lastname} (${clientId})`);
  // Festlegung: interne Polizeinotiz, Fingerabdruck, Haus und Zugehörigkeit bleiben für Anwälte verborgen
  return {
    id: d.id,
    name: `${d.firstname} ${d.lastname}`,
    crimeTime: d.crimeTime,
    crimePay: d.crimePay,
    reviewTime: d.reviewTime, // AKTEFALL 15.12.2026: Fälle in Fallüberprüfung (zählen nicht)
    reviewPay: d.reviewPay,
    crimes: (d.crime ?? []).map((x) => ({ name: x.name, reason: x.reason, price: x.price, he: x.he, date: x.date, caseTitle: x.caseTitle, review: x.review })),
    // 14.12.2026: die Anwaltszulassung steht als Eintrag in d.license; `until` = Gültigkeit (nur bei vorhandener Zulassung)
    licenses: d.license.map((l) => ({ name: l.name, has: l.hasLicense, ban: l.licenseSperre, until: l.validUntil ?? null })),
    warrants: warrants.map((w) => ({ id: w.id, crimes: w.crimes.map((x) => x.text), reason: w.reason, issuedAt: w.issuedAt, expiresAt: w.expiresAt })),
    bail: bail ? { id: Number(bail.id), amount: Number(bail.amount), reason: String(bail.reason ?? '') } : null,
  };
}

/** Für Tests */
export function resetLawyerState(): void {
  pendingMandates.clear();
  mandateBusy.clear();
  granting.clear();
}
