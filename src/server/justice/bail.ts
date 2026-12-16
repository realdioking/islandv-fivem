import { characterOf, characters, type Character } from '../character/character';
import { allowSelfTarget } from '../core/self-target';
import { db, type Row } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';
import { isPaymentPending, requestPayment, type PaymentType } from '../economy/payment';
import { fractionById, fractionTransaction } from '../fraction/core';
import { hasMemberRight } from '../fraction/member-rights';
import { prisonTick } from '../fraction/prison';
import { bookFractionMoney } from '../fraction/bank';
import { executorName } from '../laptop/akte';
import { roundMoney } from '../../shared/math';
import { S_BAIL_MAX, S_BAIL_MIN_REMAINING, S_BAIL_SHARE } from './settings';
import { appendAkteNote, DENIED, DOJ, fmtDate, formatMoney, isDojOnDuty, notifyPlayer, onlineByCharacterId } from './common';
import { logService } from '../fraction/service-log';

/**
 * DOJ-Paket – Kaution (V068, 13.12.2026, Betreiberwunsch).
 *
 * - Festsetzen/Aufheben: DOJ im Dienst mit Einzelrecht `setBail` (automatisch ab `doj.bailMinRank`).
 * - Nur für Inhaftierte im Gefängnis (fraction/prison.ts: inPrison/prisonTime) mit mindestens `doj.bailMinRemainingMinutes`
 *   Resthaft; Betrag 1 … `doj.bailMax`; höchstens eine offene Kaution je Häftling.
 * - Bezahlen: jeder Spieler im Laptop (App „Justiz“, auch für Fremde) oder der Häftling selbst mit /kaution – über die
 *   bestehende Zahlungsauswahl (economy/payment.ts, Bar/Karte). Die Fortsetzung schließt die Kaution atomar
 *   (`WHERE status = 'open'`); schlägt das fehl (zweiter Zahler, Häftling schon frei), erstattet die Zahlungsauswahl.
 * - Danach vorzeitige Entlassung über die bestehende Entlassungslogik (prisonTick mit Resthaft 0; offline wird
 *   prisonTime in der DB auf 0 gesetzt, die Entlassung folgt beim nächsten Einloggen). Die Resthaft verfällt.
 * - Geld: Anteil `doj.bailSharePercent` an die DOJ-Kasse (fractionTransaction → log_fraction_money), Rest verfällt.
 * - Protokoll: Tabelle justice_bails (wer, wann, Betrag, Zahler, Anteil) + Aktenvermerk in der Notiz der Akte.
 * - Wird der Häftling anderweitig entlassen, verfällt die offene Kaution (Status „void“). Gesamtprüfung 13.12.2026:
 *   sofort per Hook bei Entlassung/neuer Einweisung, und jede Kaution gilt nur für die Haft (Einweisung, V078), für
 *   die sie festgesetzt wurde.
 */
const log = createLogger('justice-bail');
const TITLE = 'Kaution';
export const REASON_MIN = 3;
export const REASON_MAX = 500;
const LIST_LIMIT = 100;
const HISTORY_LIMIT = 30;

export type BailStatus = 'open' | 'paid' | 'cancelled' | 'void';
export interface BailView {
  id: number;
  prisonerId: number;
  prisonerName: string;
  amount: number;
  reason: string;
  status: BailStatus;
  setBy: string;
  createdAt: string;
  paidBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  /** Resthaft in Minuten (nur offene Kautionen, sonst null) */
  remainingMinutes: number | null;
}
const COLUMNS =
  '`id`, `prisoner_character_id`, `prisoner_name`, `amount`, `reason`, `status`, `set_by_name`, `created_at`, `paid_by_name`, `closed_at`, `closed_by_name`, `prison_stint`';

export function toBailView(r: Row, remainingMinutes: number | null = null): BailView {
  return {
    id: Number(r.id),
    prisonerId: Number(r.prisoner_character_id),
    prisonerName: String(r.prisoner_name ?? ''),
    amount: Number(r.amount ?? 0),
    reason: String(r.reason ?? ''),
    status: String(r.status ?? 'open') as BailStatus,
    setBy: String(r.set_by_name ?? ''),
    createdAt: fmtDate(r.created_at),
    paidBy: r.paid_by_name != null ? String(r.paid_by_name) : null,
    closedAt: r.closed_at != null ? fmtDate(r.closed_at) : null,
    closedBy: r.closed_by_name != null ? String(r.closed_by_name) : null,
    remainingMinutes,
  };
}

/* ---------- Rechte ---------- */
export async function canSetBail(c: Character | undefined): Promise<boolean> {
  return isDojOnDuty(c) && (await hasMemberRight(c, 'setBail'));
}

/* ---------- Häftlingsstatus ---------- */
export interface PrisonerState {
  inPrison: boolean;
  /** Resthaft in Sekunden */
  prisonTime: number;
  name: string;
  online: Character | undefined;
  /** Gesamtprüfung 13.12.2026: aktuelle Einweisung (characters.prisonStint, V078) */
  stint: number;
}
const stintOf = (v: unknown): number => (v === null || v === undefined || !Number.isFinite(Number(v)) ? 0 : Number(v));
/**
 * Online aus dem Speicher (maßgeblich), offline aus der DB; null = Charakter unbekannt.
 * Die Einweisung (prisonStint) steht nur in der DB – sie wird bei der Einweisung sofort geschrieben (prison.ts setInCell).
 */
export async function prisonerState(characterId: number): Promise<PrisonerState | null> {
  const on = onlineByCharacterId(characterId);
  if (on) {
    const [s] = await db().query('SELECT `prisonStint` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
    return { inPrison: on.inPrison, prisonTime: on.prisonTime, name: on.fullName, online: on, stint: stintOf(s?.prisonStint) };
  }
  const [r] = await db().query('SELECT `firstname`, `lastname`, `prisonStint`, `inPrison`, `prisonTime` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  if (!r) return null;
  return {
    inPrison: Number(r.inPrison ?? 0) === 1,
    prisonTime: Number(r.prisonTime ?? 0),
    name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`,
    online: undefined,
    stint: stintOf(r.prisonStint),
  };
}

/**
 * Gesamtprüfung 13.12.2026: Eine Kaution gilt nur für die Haft, für die sie festgesetzt wurde. Bisher verfiel sie nur
 * beim Abruf außerhalb der Haft – nach regulär abgesessener Haft und erneuter (längerer) Einweisung war die alte,
 * niedrige Kaution wieder bezahlbar und entließ sofort. Bestandszeilen ohne prison_stint gelten als Einweisung 0.
 */
export const bailMatchesStint = (row: Row, st: PrisonerState | null): boolean => !!st && st.inPrison && stintOf(row.prison_stint) === st.stint;

/** Häftlinge für das Formular „Kaution festsetzen“: online aus dem Speicher, offline aus der DB */
export async function listPrisoners(): Promise<{ id: number; name: string; remainingMinutes: number; online: boolean }[]> {
  const out = new Map<number, { id: number; name: string; remainingMinutes: number; online: boolean }>();
  const onlineIds = new Set<number>();
  for (const c of characters.values()) {
    if (!c.online) continue;
    onlineIds.add(c.characterId);
    if (c.inPrison) out.set(c.characterId, { id: c.characterId, name: c.fullName, remainingMinutes: Math.ceil(c.prisonTime / 60), online: true });
  }
  const rows = await db().query('SELECT `id`, `firstname`, `lastname`, `prisonTime` FROM `characters` WHERE `inPrison` = 1 ORDER BY `id` DESC LIMIT 200');
  for (const r of rows) {
    const id = Number(r.id);
    if (onlineIds.has(id)) continue;
    out.set(id, { id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, remainingMinutes: Math.ceil(Number(r.prisonTime ?? 0) / 60), online: false });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- Daten ---------- */

/** Offene Kautionen; Kautionen von inzwischen entlassenen Häftlingen werden dabei auf „void“ gesetzt */
export async function openBails(): Promise<BailView[]> {
  const rows = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`status\` = 'open' ORDER BY \`created_at\` DESC, \`id\` DESC LIMIT ${LIST_LIMIT}`);
  const out: BailView[] = [];
  for (const r of rows) {
    const st = await prisonerState(Number(r.prisoner_character_id));
    // Gesamtprüfung 13.12.2026: auch Kautionen einer früheren Haft verfallen
    if (!st || !bailMatchesStint(r, st)) {
      await voidBail(Number(r.id), voidReason(st));
      continue;
    }
    out.push(toBailView(r, Math.ceil(st.prisonTime / 60)));
  }
  return out;
}
export async function recentClosedBails(): Promise<BailView[]> {
  const rows = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`status\` <> 'open' ORDER BY \`closed_at\` DESC, \`id\` DESC LIMIT ${HISTORY_LIMIT}`);
  return rows.map((r) => toBailView(r));
}
/**
 * Offene Kaution des Häftlings für seine AKTUELLE Haft. Gesamtprüfung 13.12.2026: offene Zeilen einer früheren Haft
 * (oder nach Entlassung) werden dabei auf „void“ gesetzt – sie blockierten sonst eine neue Kaution.
 */
async function openBailOf(prisonerId: number, st: PrisonerState | null): Promise<Row | undefined> {
  const rows = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`prisoner_character_id\` = ? AND \`status\` = 'open' ORDER BY \`id\` DESC`, [prisonerId]);
  let current: Row | undefined;
  for (const r of rows) {
    if (!current && bailMatchesStint(r, st)) current = r;
    else if (!bailMatchesStint(r, st)) await voidBail(Number(r.id), voidReason(st));
  }
  return current;
}
const VOID_RELEASED = 'System (bereits entlassen)';
const VOID_OTHER_STINT = 'System (andere Haft)';
const voidReason = (st: PrisonerState | null): string => (st?.inPrison ? VOID_OTHER_STINT : VOID_RELEASED);
async function voidBail(id: number, reason: string = VOID_RELEASED): Promise<void> {
  const res = await db().execute("UPDATE `justice_bails` SET `status` = 'void', `closed_at` = NOW(), `closed_by_name` = ? WHERE `id` = ? AND `status` = 'open'", [reason, id]);
  if (res.affectedRows > 0) log.info(`Kaution #${id} verfallen (${reason})`);
}

/**
 * Gesamtprüfung 13.12.2026: Bei Entlassung (prisonTick) und bei jeder neuen Einweisung (putInCell) verfallen offene
 * Kautionen sofort – nicht erst beim nächsten Abruf. Über Hooks angemeldet (prison.ts importiert bail.ts nicht → kein
 * Importzyklus). Die Bindung an die Einweisung (bailMatchesStint) sichert zusätzlich ab, falls ein Hook ausfällt.
 */
async function voidOpenBailsOf(prisonerId: number, reason: string): Promise<void> {
  const rows = await db().query("SELECT `id` FROM `justice_bails` WHERE `prisoner_character_id` = ? AND `status` = 'open'", [prisonerId]);
  for (const r of rows) await voidBail(Number(r.id), reason);
}
export function registerBailHooks(): void {
  hooks.prisonerReleased.add('bail', (_p, characterId) => voidOpenBailsOf(characterId, VOID_RELEASED));
  hooks.prisonerJailed.add('bail', async (_officer, prisoner) => {
    const t = characterOf(prisoner);
    if (t) await voidOpenBailsOf(t.characterId, 'System (neue Haft)');
  });
}

function fail(p: IvPlayer, text: string): string {
  notifyPlayer(p, 'red', text);
  return text;
}

/* ---------- Festsetzen / Aufheben ---------- */
const busy = new Set<number>();

/** Kaution festsetzen; liefert Fehlertext oder null */
export async function setBail(p: IvPlayer, prisonerId: number, amountRaw: number, reasonRaw: string): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canSetBail(c))) return fail(p, DENIED);
  const reason = reasonRaw.trim();
  if (reason.length < REASON_MIN) return fail(p, 'Bitte einen Grund angeben!');
  if (reason.length > REASON_MAX) return fail(p, `Der Grund darf höchstens ${REASON_MAX} Zeichen lang sein!`);
  const amount = roundMoney(amountRaw);
  const max = S_BAIL_MAX.get();
  if (!Number.isFinite(amount) || amount < 1 || amount > max) return fail(p, `Die Kaution muss zwischen 1 $ und ${formatMoney(max)} liegen!`);
  if (prisonerId === c.characterId && !allowSelfTarget()) return fail(p, 'Du kannst keine Kaution für dich selbst festsetzen!');
  if (busy.has(prisonerId)) return fail(p, 'Für diese Person wird gerade eine Kaution bearbeitet!');
  busy.add(prisonerId);
  try {
    const st = await prisonerState(prisonerId);
    if (!st) return fail(p, 'Person nicht gefunden!');
    if (!st.inPrison) return fail(p, `${st.name} ist nicht in Haft!`);
    const minRemaining = S_BAIL_MIN_REMAINING.get();
    if (st.prisonTime < minRemaining * 60) return fail(p, `Die Resthaft von ${st.name} ist kürzer als ${minRemaining} Minuten – keine Kaution nötig.`);
    if (await openBailOf(prisonerId, st)) return fail(p, `Für ${st.name} besteht bereits eine offene Kaution!`);
    const by = executorName(c);
    // Gesamtprüfung 13.12.2026: Einweisung mitspeichern – die Kaution gilt nur für diese Haft
    const ins = await db().execute(
      "INSERT INTO `justice_bails` (`prisoner_character_id`, `prisoner_name`, `amount`, `reason`, `status`, `set_by_character_id`, `set_by_name`, `prison_stint`) VALUES (?, ?, ?, ?, 'open', ?, ?, ?)",
      [prisonerId, st.name, amount, reason, c.characterId, by, st.stint],
    );
    const id = ins.insertId;
    log.info(`Kaution #${id} für ${st.name} (${prisonerId}) über ${amount}$ von ${c.fullName} (${c.characterId}): ${reason}`);
    await appendAkteNote(prisonerId, `Kaution #${id} über ${formatMoney(amount)} festgesetzt von ${by}. Grund: ${reason}`).catch((e) => log.error(`Aktenvermerk Kaution #${id}`, e));
    logService(c, 'bail_set', `#${id}, ${formatMoney(amount)}`, st.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notifyPlayer(p, 'green', `Kaution #${id} über ${formatMoney(amount)} für ${st.name} festgesetzt.`);
    if (st.online) {
      notifyPlayer(
        st.online.player,
        'darkred',
        `Für dich wurde eine Kaution von ${formatMoney(amount)} festgesetzt. Bezahlen mit /kaution – oder jemand bezahlt für dich im Laptop unter „Justiz“.`,
        30,
      );
    }
    return null;
  } finally {
    busy.delete(prisonerId);
  }
}

/** DOJ hebt eine offene Kaution auf */
export async function cancelBail(p: IvPlayer, id: number): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canSetBail(c))) return fail(p, DENIED);
  const [row] = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`id\` = ? LIMIT 1`, [id]);
  const by = executorName(c);
  const res = await db().execute("UPDATE `justice_bails` SET `status` = 'cancelled', `closed_at` = NOW(), `closed_by_name` = ? WHERE `id` = ? AND `status` = 'open'", [by, id]);
  if (!row || res.affectedRows === 0) return fail(p, 'Diese Kaution ist nicht mehr offen!');
  const prisonerId = Number(row.prisoner_character_id);
  log.info(`Kaution #${id} für ${String(row.prisoner_name)} aufgehoben von ${c.fullName} (${c.characterId})`);
  await appendAkteNote(prisonerId, `Kaution #${id} aufgehoben von ${by}.`).catch((e) => log.error(`Aktenvermerk Kaution #${id}`, e));
  logService(c, 'bail_cancel', `#${id}`, String(row.prisoner_name ?? '')); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notifyPlayer(p, 'green', `Kaution #${id} aufgehoben.`);
  const t = onlineByCharacterId(prisonerId);
  if (t) notifyPlayer(t.player, 'red', `Deine Kaution #${id} wurde vom GOV aufgehoben.`);
  return null;
}

/* ---------- Bezahlen ---------- */
/**
 * Kautionen, deren Zahlungsfenster gerade offen ist (verhindert zwei Fenster gleichzeitig für dieselbe Kaution).
 * Gesamtprüfung 13.12.2026: Die Sperre war 10 min an die Kaution gebunden und wurde nur bei Bezahlen/Abbruch-Rückruf
 * gelöst. ESC schickt kein „cancel“, und eine neuere Zahlung desselben Spielers verdrängt die alte ohne Rückruf – ein
 * Störenfried konnte so eine fremde Kaution dauerhaft sperren. Jetzt: Sperre gehört zu genau einer Zahlung
 * (transactionId) und gilt nur, solange diese Zahlung noch offen ist (payment.ts isPaymentPending), höchstens
 * PAY_LOCK_MS. Der Häftling selbst wird nie ausgesperrt; eine Doppelzahlung verhindert ohnehin das atomare
 * Schließen in completeBail (der zweite Zahler bekommt sein Geld zurück).
 */
const paying = new Map<number, { transactionId: number; until: number }>();
export const PAY_LOCK_MS = 2 * 60_000;
const lockActive = (id: number, now = Date.now()): boolean => {
  const l = paying.get(id);
  if (!l) return false;
  if (l.until > now && isPaymentPending(l.transactionId, now)) return true;
  paying.delete(id);
  return false;
};
const releaseLock = (id: number, transactionId: number): void => {
  if (paying.get(id)?.transactionId === transactionId) paying.delete(id);
};

/** Zahlungsauswahl für eine offene Kaution öffnen (Zahler = beliebiger Spieler oder Häftling selbst) */
export async function payBail(payer: Character, id: number): Promise<string | null> {
  const p = payer.player;
  const [row] = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`id\` = ? AND \`status\` = 'open' LIMIT 1`, [id]);
  if (!row) return fail(p, 'Diese Kaution ist nicht mehr offen!');
  const prisonerId = Number(row.prisoner_character_id);
  const st = await prisonerState(prisonerId);
  if (!st || !bailMatchesStint(row, st)) {
    await voidBail(id, voidReason(st));
    return fail(p, st?.inPrison ? 'Diese Kaution gehörte zu einer früheren Haft – sie ist verfallen.' : 'Die Person ist nicht mehr in Haft – die Kaution ist verfallen.');
  }
  const self = payer.characterId === prisonerId;
  if (!self && lockActive(id)) return fail(p, 'Diese Kaution wird gerade von jemandem bezahlt!');
  const amount = Number(row.amount);
  const name = String(row.prisoner_name ?? st.name);
  let transactionId = 0;
  transactionId = requestPayment(
    payer,
    TITLE,
    `Kaution #${id} für ${name}`,
    amount,
    async (c, type) => {
      releaseLock(id, transactionId);
      await completeBail(c, id, type);
    },
    () => releaseLock(id, transactionId),
  );
  paying.set(id, { transactionId, until: Date.now() + PAY_LOCK_MS });
  return null;
}

/** Fortsetzung nach erfolgreicher Zahlung; wirft bei Ablehnung → die Zahlungsauswahl erstattet */
export async function completeBail(payer: Character, id: number, method: PaymentType): Promise<void> {
  const [row] = await db().query(`SELECT ${COLUMNS} FROM \`justice_bails\` WHERE \`id\` = ? AND \`status\` = 'open' LIMIT 1`, [id]);
  if (!row) {
    notifyPlayer(payer.player, 'red', 'Diese Kaution wurde inzwischen bezahlt oder aufgehoben.');
    throw new Error(`Kaution #${id} nicht mehr offen`);
  }
  const prisonerId = Number(row.prisoner_character_id);
  const st = await prisonerState(prisonerId);
  // Gesamtprüfung 13.12.2026: auch prüfen, ob noch dieselbe Haft läuft (Einweisung zwischen Fenster und Zahlung)
  if (!st || !bailMatchesStint(row, st)) {
    await voidBail(id, voidReason(st));
    notifyPlayer(payer.player, 'red', st?.inPrison ? 'Diese Kaution gehörte zu einer früheren Haft – sie ist verfallen.' : 'Die Person ist nicht mehr in Haft – die Kaution ist verfallen.');
    throw new Error(`Kaution #${id}: Häftling nicht mehr in dieser Haft`);
  }
  const amount = Number(row.amount);
  const share = roundMoney((amount * S_BAIL_SHARE.get()) / 100);
  const res = await db().execute(
    "UPDATE `justice_bails` SET `status` = 'paid', `paid_by_character_id` = ?, `paid_by_name` = ?, `paid_method` = ?, `share_amount` = ?, `closed_at` = NOW(), `closed_by_name` = ? WHERE `id` = ? AND `status` = 'open'",
    [payer.characterId, payer.fullName, method, share, payer.fullName, id],
  );
  if (res.affectedRows === 0) {
    notifyPlayer(payer.player, 'red', 'Diese Kaution wurde inzwischen bezahlt oder aufgehoben.');
    throw new Error(`Kaution #${id} gleichzeitig geschlossen`);
  }
  // Ab hier ist die Kaution bezahlt – Folgefehler werden protokolliert, aber nicht mehr geworfen (keine Erstattung)
  releaseOnBail(prisonerId, st).catch((e) => log.error(`Entlassung nach Kaution #${id} fehlgeschlagen`, e));
  if (share > 0) {
    const title = `Kaution #${id} für ${st.name} (bezahlt von ${payer.fullName})`;
    const f = fractionById(DOJ);
    const booked = f ? fractionTransaction(f, title, share, payer.characterId) : bookFractionMoney(DOJ, share).then(() => undefined);
    await booked.catch((e) => log.error(`Kaution #${id}: Anteil ${share}$ nicht an die GOV-Kasse gebucht`, e));
  }
  const self = payer.characterId === prisonerId;
  await appendAkteNote(prisonerId, `Kaution #${id} über ${formatMoney(amount)} bezahlt${self ? '' : ` von ${payer.fullName}`} – vorzeitig entlassen.`).catch((e) =>
    log.error(`Aktenvermerk Kaution #${id}`, e),
  );
  log.info(`Kaution #${id} für ${st.name} (${prisonerId}) bezahlt von ${payer.fullName} (${payer.characterId}) per ${method}, ${amount}$, davon ${share}$ an die GOV-Kasse`);
  notifyPlayer(payer.player, 'green', self ? 'Deine Kaution ist bezahlt – du wirst entlassen.' : `Die Kaution für ${st.name} ist bezahlt – die Person wird entlassen.`);
  if (st.online && !self) notifyPlayer(st.online.player, 'green', `${payer.fullName} hat deine Kaution bezahlt – du wirst entlassen.`, 20);
}

/**
 * Entlassung über die bestehende Logik: Resthaft 0, dann prisonTick (online) bzw. beim nächsten Einloggen (offline).
 * Gesamtprüfung 13.12.2026: Ist ein Charakter-Objekt geladen, das noch nicht „online“ ist (z. B. mitten im Login),
 * wird prisonTime auch im Speicher auf 0 gesetzt – sonst überschrieb das spätere Speichern des Charakters die
 * Freilassung in der DB mit der alten Resthaft. Der 1-s-prisonCheck entlässt ihn, sobald er online ist.
 */
async function releaseOnBail(prisonerId: number, st: PrisonerState): Promise<void> {
  const on = onlineByCharacterId(prisonerId) ?? st.online;
  if (on) {
    on.prisonTime = 0;
    prisonTick(on, 0);
    return;
  }
  for (const c of characters.values()) if (c.characterId === prisonerId && c.inPrison) c.prisonTime = 0;
  await db().execute('UPDATE `characters` SET `prisonTime` = 0 WHERE `id` = ? AND `inPrison` = 1', [prisonerId]);
}

/** /kaution: eigene offene Kaution bezahlen */
export async function payOwnBail(c: Character): Promise<string | null> {
  if (!c.inPrison) return fail(c.player, 'Du bist nicht in Haft!');
  const row = await openBailOf(c.characterId, await prisonerState(c.characterId));
  if (!row) return fail(c.player, 'Für dich ist keine Kaution festgesetzt.');
  return payBail(c, Number(row.id));
}

/** Für Tests */
export function resetBailState(): void {
  busy.clear();
  paying.clear();
}
