import { allowSelfTarget } from '../core/self-target';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { tune } from '../core/tuning';
import { mirrorFractionMoney } from '../fraction/core';
import { hasMemberRight } from '../fraction/member-rights';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { arg } from '../../shared/validation';
import { crimeCategories, crimeParagraphs, executorName, findParagraph, likeContains } from './akte';
import { logService } from '../fraction/service-log';

/**
 * Haftbefehle mit Kopfgeld (Betreiberwunsch 13.12.2026) – eigene Funktion, getrennt von Fahndungsliste und Akte
 * (beide bleiben unverändert, Betreiberentscheidung „ist richtig so“).
 *
 * - Ausstellen/Aufheben: DOJ (Fraktion 6) im Dienst mit Einzelrecht `issueWarrant` (fraction/member-rights.ts;
 *   automatisch ab Einstellung `warrants.minRank`, darunter nur durch Vergabe der Leitung).
 * - Inhalt: Zielperson (Charakter), Tatvorwurf (Paragraphen aus dem Straftatenkatalog der Akte, laptop/akte.ts),
 *   Begründung, optional Kopfgeld, Gültigkeit in Tagen (Standard `warrants.defaultDays`).
 * - Kopfgeld wird bei Ausstellung aus der DOJ-Kasse abgebucht (reserviert) – in derselben Transaktion wie der
 *   Haftbefehl, nur bei Deckung, mit Eintrag in log_fraction_money.
 * - Einsicht: SAPD, FIB und DOJ im Dienst (eigener Reiter „Haftbefehle“ im Laptop, Hinweis in der Personenabfrage).
 * - Vollstreckung: Inhaftierung über den Zellen-Ablauf (fraction/prison.ts putInCell → hooks.prisonerJailed). Das
 *   Kopfgeld geht auf das Bankkonto des inhaftierenden Beamten (log_money) – nicht, wenn Beamter = Zielperson oder
 *   Beamter = Aussteller des Haftbefehls (Absprache-Schutz); dann zurück an die DOJ-Kasse.
 * - Aufheben durch das DOJ und Ablauf (Timer) buchen das Kopfgeld zurück an die DOJ-Kasse (log_fraction_money).
 * - Statuswechsel immer über `WHERE status = 'active'` in einer Transaktion → keine Doppelauszahlung/-rückbuchung,
 *   auch wenn Vollstreckung, Aufheben und Ablauf gleichzeitig eintreffen.
 * - Festlegung: höchstens ein aktiver Haftbefehl je Person (sonst Kopfgelder doppelt reserviert).
 */
const log = createLogger('warrants');

const CATEGORY = 'Haftbefehle';
export const S_MAX_BOUNTY = defineSetting({
  key: 'warrants.maxBounty',
  label: 'Haftbefehle: höchstes Kopfgeld ($)',
  category: CATEGORY,
  hint: '0 = Kopfgeld abgeschaltet; wird bei Ausstellung aus der DOJ-Kasse abgebucht',
  type: 'int',
  default: 50_000,
  min: 0,
  max: 10_000_000,
});
export const S_DEFAULT_DAYS = defineSetting({
  key: 'warrants.defaultDays',
  label: 'Haftbefehle: Standard-Gültigkeit (Tage)',
  category: CATEGORY,
  type: 'int',
  default: 7,
  min: 1,
  max: 90,
});
export const S_MAX_DAYS = defineSetting({
  key: 'warrants.maxDays',
  label: 'Haftbefehle: höchste Gültigkeit (Tage)',
  category: CATEGORY,
  type: 'int',
  default: 30,
  min: 1,
  max: 90,
});

const DOJ = Fraction.DOJ;
/** Dürfen Haftbefehle sehen (im Dienst) */
export const WARRANT_VIEW_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB, Fraction.DOJ];
export const MAX_CRIMES = 25;
export const REASON_MIN = 3;
export const REASON_MAX = 1000;
const SEARCH_MIN = 3;
const LIST_LIMIT = 200;
const HISTORY_LIMIT = 30;
const DENIED = 'Du bist dazu nicht berechtigt!';
const TITLE = 'Haftbefehl';

/** Länge eines Gültigkeitstags; im Schnellmodus 1 Minute, damit der Ablauf testbar ist */
const dayMs = () => tune('Haftbefehle: Länge eines Gültigkeitstags (ms)', 86_400_000, 60_000);
const expiryIntervalMs = () => tune('Haftbefehle: Ablaufprüfung (ms)', 5 * 60_000, 15_000);

export type WarrantStatus = 'active' | 'executed' | 'revoked' | 'expired';
export interface WarrantCrime {
  category: number;
  paragraph: number;
  text: string;
}
export interface WarrantView {
  id: number;
  targetId: number;
  targetName: string;
  crimes: WarrantCrime[];
  reason: string;
  bounty: number;
  status: WarrantStatus;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string;
  closedBy: string | null;
  closedAt: string | null;
}

const COLUMNS =
  '`id`, `target_character_id`, `target_name`, `crimes`, `reason`, `bounty`, `status`, `issued_by_character_id`, `issued_by_name`, `issued_at`, `expires_at`, `closed_at`, `closed_by_name`';

const fmtDate = (v: unknown): string => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d).slice(0, 16) : '';
};
/** 12345 → "12.345 $" (ohne Intl – die FiveM-Laufzeit hat nicht immer volle Locale-Daten) */
export const formatMoney = (n: number): string => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} $`;

function parseStoredCrimes(raw: unknown): WarrantCrime[] {
  try {
    const list = JSON.parse(String(raw ?? '[]')) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({ category: Number(x.category), paragraph: Number(x.paragraph), text: String(x.text ?? '') }));
  } catch {
    return [];
  }
}

export function toView(r: Row): WarrantView {
  return {
    id: Number(r.id),
    targetId: Number(r.target_character_id),
    targetName: String(r.target_name ?? ''),
    crimes: parseStoredCrimes(r.crimes),
    reason: String(r.reason ?? ''),
    bounty: Number(r.bounty ?? 0),
    status: String(r.status ?? 'active') as WarrantStatus,
    issuedBy: String(r.issued_by_name ?? ''),
    issuedAt: fmtDate(r.issued_at),
    expiresAt: fmtDate(r.expires_at),
    closedBy: r.closed_by_name != null ? String(r.closed_by_name) : null,
    closedAt: r.closed_at != null ? fmtDate(r.closed_at) : null,
  };
}

/* ---------- Rechte ---------- */

export const canView = (c: Character | undefined): c is Character => !!c && c.duty && WARRANT_VIEW_FRACTIONS.includes(c.fractionId);
export async function canIssue(c: Character | undefined): Promise<boolean> {
  return !!c && c.fractionId === DOJ && c.duty && (await hasMemberRight(c, 'issueWarrant'));
}

/* ---------- Eingaben ---------- */

/** Paragraphenliste aus dem Client: nur Paare aus dem Katalog, ohne Doppelte, 1..MAX_CRIMES; Text aus dem Katalog */
export function parseCrimeSelection(json: string): WarrantCrime[] | null {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_CRIMES) return null;
  const out: WarrantCrime[] = [];
  for (const x of list) {
    if (!x || typeof x !== 'object') return null;
    const category = Number((x as Record<string, unknown>).category);
    const paragraph = Number((x as Record<string, unknown>).paragraph);
    if (!Number.isInteger(category) || !Number.isInteger(paragraph)) return null;
    const para = findParagraph(category, paragraph);
    if (!para) return null;
    if (out.some((o) => o.category === category && o.paragraph === paragraph)) continue;
    out.push({ category, paragraph, text: para.paragraphText });
  }
  return out;
}

/* ---------- Daten ---------- */

export async function activeWarrants(q: Queryable = db()): Promise<WarrantView[]> {
  const rows = await q.query(`SELECT ${COLUMNS} FROM \`warrants\` WHERE \`status\` = 'active' AND \`expires_at\` > NOW() ORDER BY \`issued_at\` DESC, \`id\` DESC LIMIT ${LIST_LIMIT}`);
  return rows.map(toView);
}
export async function activeWarrantsFor(characterId: number, q: Queryable = db()): Promise<WarrantView[]> {
  const rows = await q.query(`SELECT ${COLUMNS} FROM \`warrants\` WHERE \`target_character_id\` = ? AND \`status\` = 'active' AND \`expires_at\` > NOW() ORDER BY \`id\``, [characterId]);
  return rows.map(toView);
}
async function recentClosed(): Promise<WarrantView[]> {
  const rows = await db().query(`SELECT ${COLUMNS} FROM \`warrants\` WHERE \`status\` <> 'active' ORDER BY \`closed_at\` DESC, \`id\` DESC LIMIT ${HISTORY_LIMIT}`);
  return rows.map(toView);
}

const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_warrants_setData', win, JSON.stringify(data));

/** Meldung an alle Beamten im Dienst (SAPD/FIB/DOJ, einschließlich Leitstellen) */
function notifyAuthorities(text: string, except?: Character): void {
  for (const o of characters.values()) {
    if (o === except || !o.duty || !WARRANT_VIEW_FRACTIONS.includes(o.fractionId)) continue;
    notify(o.player, 'darkred', 'Department of Justice', text, 20);
  }
}

/** Rückbuchung an die DOJ-Kasse innerhalb einer Transaktion (mit log_fraction_money) */
async function refundInTx(tx: Queryable, amount: number, title: string, characterId: number): Promise<void> {
  const res = await tx.execute('UPDATE `fraction` SET `money` = ROUND(`money` + ?) WHERE `id` = ?', [amount, DOJ]);
  if (res.affectedRows === 0) log.warn(`DOJ-Fraktion nicht gefunden – Rückbuchung ${amount}$ („${title}“) verworfen`);
  await tx.execute(
    'INSERT INTO `log_fraction_money` (`characterID`, `total`, `amount`, `text`, `fractionID`) VALUES (?, (SELECT `money` FROM `fraction` WHERE `id` = ?), ?, ?, ?)',
    [characterId, DOJ, amount, title, DOJ],
  );
}

/* ---------- Aktionen ---------- */

/** Reiter öffnen: aktive Haftbefehle (+ für das DOJ die zuletzt erledigten) */
export async function openWarrants(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!canView(c)) return;
  const issue = await canIssue(c);
  send(p, 'list', {
    canIssue: issue,
    isDoj: c.fractionId === DOJ,
    warrants: await activeWarrants(),
    history: c.fractionId === DOJ ? await recentClosed() : [],
  });
}

/** Formular „Neuer Haftbefehl“: Straftatenkatalog und Grenzen */
export async function sendCatalog(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!(await canIssue(c))) return;
  send(p, 'catalog', {
    categories: crimeCategories().map((x) => ({ category: x.category, text: x.text })),
    paragraphs: crimeParagraphs().map((x) => ({ category: x.category, paragraph: x.paragraph, text: x.paragraphText, he: x.time, price: x.price })),
    maxBounty: S_MAX_BOUNTY.get(),
    defaultDays: Math.min(S_DEFAULT_DAYS.get(), S_MAX_DAYS.get()),
    maxDays: S_MAX_DAYS.get(),
  });
}

/** Zielperson suchen (Name, online und offline) */
export async function searchTarget(p: IvPlayer, text: string): Promise<void> {
  const c = characterOf(p);
  if (!(await canIssue(c))) return;
  const term = text.trim();
  if (term.length < SEARCH_MIN) return send(p, 'search', []);
  const rows = await db().query("SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE CONCAT(`firstname`, ' ', `lastname`) LIKE ? ORDER BY `id` DESC LIMIT 20", [
    likeContains(term),
  ]);
  send(
    p,
    'search',
    rows.map((r) => ({ id: Number(r.id), name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` })),
  );
}

const issuing = new Set<number>();

/** Haftbefehl ausstellen; liefert Fehlertext oder null */
export async function issueWarrant(p: IvPlayer, targetId: number, crimesJson: string, reasonRaw: string, bountyRaw: number, daysRaw: number, now = new Date()): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canIssue(c))) return fail(p, DENIED);
  const reason = reasonRaw.trim();
  if (reason.length < REASON_MIN) return fail(p, 'Bitte eine Begründung angeben!');
  if (reason.length > REASON_MAX) return fail(p, `Die Begründung darf höchstens ${REASON_MAX} Zeichen lang sein!`);
  const crimes = parseCrimeSelection(crimesJson);
  if (!crimes) return fail(p, `Bitte 1 bis ${MAX_CRIMES} Paragraphen aus dem Katalog auswählen!`);
  const bounty = roundMoney(bountyRaw);
  const maxBounty = S_MAX_BOUNTY.get();
  if (!Number.isFinite(bounty) || bounty < 0 || bounty > maxBounty) return fail(p, `Das Kopfgeld muss zwischen 0 und ${formatMoney(maxBounty)} liegen!`);
  const maxDays = S_MAX_DAYS.get();
  if (!Number.isInteger(daysRaw) || daysRaw < 1 || daysRaw > maxDays) return fail(p, `Die Gültigkeit muss zwischen 1 und ${maxDays} Tagen liegen!`);
  // Testserver: gegen sich selbst erlaubt; Kopfgeld an sich selbst schließt bountyEligible weiterhin aus
  if (targetId === c.characterId && !allowSelfTarget()) return fail(p, 'Du kannst keinen Haftbefehl gegen dich selbst ausstellen!');
  if (issuing.has(targetId)) return fail(p, 'Für diese Person wird gerade ein Haftbefehl ausgestellt!');
  issuing.add(targetId);
  try {
    const [target] = await db().query('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [targetId]);
    if (!target) return fail(p, 'Person nicht gefunden!');
    const targetName = `${String(target.firstname ?? '')} ${String(target.lastname ?? '')}`;
    if ((await activeWarrantsFor(targetId)).length > 0) return fail(p, `Gegen ${targetName} besteht bereits ein aktiver Haftbefehl!`);
    const expires = new Date(now.getTime() + daysRaw * dayMs());
    const issuer = executorName(c);
    const id = await db()
      .transaction(async (tx) => {
        if (bounty > 0) {
          const res = await tx.execute('UPDATE `fraction` SET `money` = ROUND(`money` - ?) WHERE `id` = ? AND `money` >= ?', [bounty, DOJ, bounty]);
          if (res.affectedRows === 0) return null;
        }
        const ins = await tx.execute(
          'INSERT INTO `warrants` (`target_character_id`, `target_name`, `crimes`, `reason`, `bounty`, `status`, `issued_by_character_id`, `issued_by_name`, `issued_at`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [targetId, targetName, JSON.stringify(crimes), reason, bounty, 'active', c.characterId, issuer, toDbDateTime(now), toDbDateTime(expires)],
        );
        if (bounty > 0) {
          await tx.execute(
            'INSERT INTO `log_fraction_money` (`characterID`, `total`, `amount`, `text`, `fractionID`) VALUES (?, (SELECT `money` FROM `fraction` WHERE `id` = ?), ?, ?, ?)',
            [c.characterId, DOJ, -bounty, `Kopfgeld Haftbefehl #${ins.insertId} gegen ${targetName} reserviert (${c.fullName})`, DOJ],
          );
        }
        return ins.insertId;
      });
    if (id === null) return fail(p, 'Die DOJ-Kasse deckt das Kopfgeld nicht!');
    if (bounty > 0) mirrorFractionMoney(DOJ, -bounty);
    log.info(`Haftbefehl #${id} gegen ${targetName} (${targetId}) von ${c.fullName} (${c.characterId}), Kopfgeld ${bounty}$, gültig bis ${toDbDateTime(expires)}`);
    logService(c, 'warrant_create', `#${id}${bounty > 0 ? `, Kopfgeld ${formatMoney(bounty)}` : ''}`, targetName); // LAPSTAFF 14.12.2026
    notify(p, 'green', TITLE, `Haftbefehl #${id} gegen ${targetName} ausgestellt${bounty > 0 ? ` (Kopfgeld ${formatMoney(bounty)} aus der DOJ-Kasse reserviert)` : ''}.`);
    notifyAuthorities(`Neuer Haftbefehl #${id} gegen ${targetName}${bounty > 0 ? ` – Kopfgeld ${formatMoney(bounty)}` : ''}. Details im Laptop unter „Haftbefehle“.`, c);
    await openWarrants(p);
    return null;
  } finally {
    issuing.delete(targetId);
  }
}

function fail(p: IvPlayer, text: string): string {
  notify(p, 'red', TITLE, text);
  return text;
}

/**
 * Haftbefehl beenden (aufheben/ablaufen) mit Rückbuchung des Kopfgelds. null = war nicht (mehr) aktiv.
 * Gemeinsam für Aufheben und Ablauf; die Vollstreckung hat eigene Logik (Auszahlung an den Beamten).
 */
async function closeWithRefund(id: number, status: 'revoked' | 'expired', actor: Character | null): Promise<{ bounty: number; targetName: string } | null> {
  const result = await db().transaction(async (tx) => {
    const [row] = await tx.query("SELECT `bounty`, `target_name` FROM `warrants` WHERE `id` = ? AND `status` = 'active' FOR UPDATE", [id]);
    if (!row) return null;
    const res = await tx.execute(
      "UPDATE `warrants` SET `status` = ?, `closed_at` = NOW(), `closed_by_character_id` = ?, `closed_by_name` = ? WHERE `id` = ? AND `status` = 'active'",
      [status, actor ? actor.characterId : null, actor ? executorName(actor) : 'System (abgelaufen)', id],
    );
    if (res.affectedRows === 0) return null;
    const bounty = Number(row.bounty ?? 0);
    const targetName = String(row.target_name ?? '');
    if (bounty > 0) {
      const why = status === 'revoked' ? `aufgehoben von ${actor?.fullName ?? ''}` : 'abgelaufen';
      await refundInTx(tx, bounty, `Kopfgeld Haftbefehl #${id} gegen ${targetName} zurück (${why})`, actor ? actor.characterId : -99);
    }
    return { bounty, targetName };
  });
  if (result && result.bounty > 0) mirrorFractionMoney(DOJ, result.bounty);
  return result;
}

/** DOJ hebt einen Haftbefehl auf */
export async function revokeWarrant(p: IvPlayer, id: number): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canIssue(c))) return fail(p, DENIED);
  const r = await closeWithRefund(id, 'revoked', c);
  if (!r) return fail(p, 'Dieser Haftbefehl ist nicht mehr aktiv!');
  log.info(`Haftbefehl #${id} gegen ${r.targetName} aufgehoben von ${c.fullName} (${c.characterId}), Rückbuchung ${r.bounty}$`);
  logService(c, 'warrant_revoke', `#${id}`, r.targetName); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', TITLE, `Haftbefehl #${id} gegen ${r.targetName} aufgehoben${r.bounty > 0 ? ` – ${formatMoney(r.bounty)} zurück an die DOJ-Kasse` : ''}.`);
  notifyAuthorities(`Haftbefehl #${id} gegen ${r.targetName} wurde vom DOJ aufgehoben.`, c);
  await openWarrants(p);
  return null;
}

/** Abgelaufene Haftbefehle schließen und Kopfgeld zurückbuchen; liefert die Anzahl */
export async function expireDueWarrants(): Promise<number> {
  const rows = await db().query("SELECT `id` FROM `warrants` WHERE `status` = 'active' AND `expires_at` <= NOW() ORDER BY `id` LIMIT 200");
  let count = 0;
  for (const r of rows) {
    const id = Number(r.id);
    try {
      const res = await closeWithRefund(id, 'expired', null);
      if (!res) continue;
      count++;
      log.info(`Haftbefehl #${id} gegen ${res.targetName} abgelaufen, Rückbuchung ${res.bounty}$`);
    } catch (e) {
      log.error(`Ablauf Haftbefehl #${id} fehlgeschlagen`, e);
    }
  }
  return count;
}

/** Bekommt der Beamte das Kopfgeld? (nicht an sich selbst / den Aussteller) */
export const bountyEligible = (officer: { characterId: number; fractionId: number }, targetId: number, issuerId: number): boolean =>
  officer.characterId !== targetId && officer.characterId !== issuerId && STATE_FRACTIONS.includes(officer.fractionId);

/** hooks.prisonerJailed: aktive Haftbefehle der eingesperrten Person gelten als vollstreckt */
export async function executeWarrants(officerPlayer: IvPlayer, prisonerPlayer: IvPlayer): Promise<number> {
  const officer = characterOf(officerPlayer);
  const prisoner = characterOf(prisonerPlayer);
  if (!officer || !prisoner) return 0;
  const rows = await db().query("SELECT `id`, `bounty`, `issued_by_character_id`, `target_name` FROM `warrants` WHERE `target_character_id` = ? AND `status` = 'active' AND `expires_at` > NOW()", [
    prisoner.characterId,
  ]);
  let executed = 0;
  for (const r of rows) {
    const id = Number(r.id);
    const bounty = Number(r.bounty ?? 0);
    const pay = bounty > 0 && bountyEligible(officer, prisoner.characterId, Number(r.issued_by_character_id));
    const targetName = String(r.target_name ?? prisoner.fullName);
    const done = await db().transaction(async (tx) => {
      const res = await tx.execute(
        "UPDATE `warrants` SET `status` = 'executed', `closed_at` = NOW(), `closed_by_character_id` = ?, `closed_by_name` = ?, `bounty_paid_to_character_id` = ? WHERE `id` = ? AND `status` = 'active'",
        [officer.characterId, executorName(officer), pay ? officer.characterId : null, id],
      );
      if (res.affectedRows === 0) return false;
      if (bounty > 0 && !pay) await refundInTx(tx, bounty, `Kopfgeld Haftbefehl #${id} gegen ${targetName} zurück (vollstreckt ohne Auszahlung)`, officer.characterId);
      return true;
    });
    if (!done) continue;
    executed++;
    logService(officer, 'warrant_execute', `#${id}${pay ? `, Kopfgeld ${formatMoney(bounty)} erhalten` : ''}`, targetName); // LAPSTAFF 14.12.2026
    if (bounty > 0 && !pay) mirrorFractionMoney(DOJ, bounty);
    if (pay) {
      officer.bankTransaction(`Kopfgeld Haftbefehl #${id} (${targetName})`, bounty);
      notify(officerPlayer, 'green', TITLE, `Haftbefehl #${id} vollstreckt – ${formatMoney(bounty)} Kopfgeld wurden auf dein Konto überwiesen.`);
    } else {
      notify(officerPlayer, 'green', TITLE, `Haftbefehl #${id} gegen ${targetName} vollstreckt.${bounty > 0 ? ' Das Kopfgeld geht zurück an die DOJ-Kasse.' : ''}`);
    }
    log.info(`Haftbefehl #${id} gegen ${targetName} vollstreckt von ${officer.fullName} (${officer.characterId}), Kopfgeld ${bounty}$ ${pay ? 'ausgezahlt' : 'zurück an die DOJ-Kasse'}`);
    notifyAuthorities(`Haftbefehl #${id} gegen ${targetName} wurde vollstreckt.`, officer);
  }
  return executed;
}

/** Hinweis „Haftbefehl aktiv“ in der Personenabfrage (AKTE.vue) */
export async function sendStatus(p: IvPlayer, characterId: number): Promise<void> {
  const c = characterOf(p);
  if (!canView(c)) return;
  send(p, 'status', { characterId, warrants: await activeWarrantsFor(characterId) });
}

const ID = arg.int(1, 2_147_483_647);

export function registerLaptopWarrants(): void {
  onClient('laptop_warrants_open', [], (p) => openWarrants(p));
  onClient('laptop_warrants_catalog', [], (p) => sendCatalog(p));
  onClient('laptop_warrants_search', [arg.str(64)] as const, (p, text) => searchTarget(p, text));
  onClient(
    'laptop_warrants_issue',
    [ID, arg.str(4096), arg.str(REASON_MAX * 2), arg.money(0, 1_000_000_000), arg.int(1, 365)] as const,
    async (p, targetId, crimes, reason, bounty, days) => {
      await issueWarrant(p, targetId, crimes, reason, bounty, days);
    },
    { cost: 3 },
  );
  onClient('laptop_warrants_revoke', [ID] as const, async (p, id) => {
    await revokeWarrant(p, id);
  });
  onClient('laptop_warrants_status', [ID] as const, (p, id) => sendStatus(p, id));
  hooks.prisonerJailed.add('warrants', async (officer, prisoner) => {
    await executeWarrants(officer, prisoner);
  });
  every('warrants-expiry', expiryIntervalMs(), async () => {
    await expireDueWarrants();
  });
}
