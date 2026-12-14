import { arg } from '../../shared/validation';
import { roundMoney } from '../../shared/math';
import { formatGermanDateTime } from '../../shared/datetime';
import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { command, joinFrom, tryInt } from '../chat/registry';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { quickTest, tunedSetting } from '../core/tuning';
import { houseById, houseForPurchase, housePurchased, resetHouseOccupancy, setHouseLoanHooks, type House } from '../housing/houses';
import { hasPhone } from '../phone/data';
import { impoundVehicle, setImpoundHold } from '../vehicles/garage';
import { vehicleById } from '../vehicles/vehicle';
import { requestPayment, type PaymentType } from './payment';

/**
 * Finanzierung/Kredite für Autohaus und Immobilien (Betreiberwunsch 13.12.2026, neue Funktion – kein Bestand im
 * RageMP-Original). Tabellen `loans` und `loan_log` (Migration V050).
 *
 * Ablauf:
 * - Kauf: Beim Autohaus (vehicles/dealer.ts buyPrivate mit Finanzierung) und beim Hauskauf (buyHouseFinanced) wählt
 *   der Spieler Anzahlung (≥ Mindestanzahlung) und Laufzeit. Die Anzahlung läuft über die Zahlungsauswahl (Bar/Karte);
 *   Fahrzeug bzw. Hausbesitz, Kredit, Protokoll und die Anzahlung in `characters` werden in EINER DB-Transaktion
 *   geschrieben.
 * - Kreditbetrag = Kaufpreis − Anzahlung, Zinsen = Kreditbetrag × Zinssatz (gesamt, nicht je Payday),
 *   Rate = (Kreditbetrag + Zinsen) / Laufzeit (kaufmännisch gerundet; die letzte Rate ist der Rest).
 * - Höchstkredit = Visum (Charakter-Level) × Einstellung „Höchstkredit je Visumstufe“. Je Charakter höchstens ein
 *   offener Kredit je Art (Fahrzeug/Haus) – zusätzlich per UNIQUE-Schlüssel in der DB erzwungen.
 * - 13.12.2026 (Betreiberwunsch „nicht unendlich viele Kredite, nur ein aktiver“): je Charakter höchstens
 *   `loans.maxActivePerCharacter` laufende Kredite INSGESAMT (Standard 1; offen oder in Pfändung/Hypothek). Geprüft
 *   beim Angebot (checkFinance) und race-sicher in der Kauf-Transaktion (createLoan: Charakterzeile FOR UPDATE, dann
 *   Zählung in der DB) – so können parallele Käufe (Autohaus + Haus) die Grenze nicht unterlaufen. Kein zusätzlicher
 *   DB-Schlüssel: Die Grenze ist eine Einstellung; die bestehenden UNIQUE-Schlüssel je Art bleiben (daher höchstens 2).
 * - Payday (economy/payday.ts): Rate wird vom Bankkonto abgebucht, wenn gedeckt (Abrechnungszeile „Kreditrate …“);
 *   sonst Mahnung (Abrechnungszeile mit 0 $). Nach N ausgefallenen Raten IN FOLGE (Einstellung, Standard 3) folgt der
 *   Zahlungsausfall. Eine bezahlte Rate setzt den Zähler zurück. Ausgefallene Raten verlängern die Laufzeit.
 * - Vorzeitige Tilgung: /kredit (Übersicht, Restschuld, vollständig tilgen) bzw. /kredit tilgen fahrzeug|haus [Betrag]
 *   für Teilbeträge. Die Restschuld enthält die vereinbarten Zinsen (kein Zinserlass bei vorzeitiger Tilgung).
 * - Während der Kredit offen ist, sind Fahrzeug/Haus nicht verkauf- oder übertragbar (Makler, Export-Händler,
 *   Verkauf an den Staat – Sperren in housing/broker.ts über hasOpenLoan).
 *
 * Zahlungsausfall Fahrzeug (Festlegung): Pfändung – das Fahrzeug kommt in die Verwahrstelle (garage.ts
 * impoundVehicle) und ist dort gesperrt, bis die gesamte Restschuld beglichen ist. Keine Rückgabe an den Händler, so
 * bleiben Tuning, Kofferraum, Kennzeichen und Schlüssel erhalten. Danach gilt die normale Abholgebühr.
 *
 * Zahlungsausfall Haus – HYPOTHEK (Betreiberwunsch 13.12.2026, ersetzt die frühere Versiegelung):
 * - Das Haus kommt in die Hypothek (Status `defaulted`, Frist in `forfeit_at`, Standard 30 Tage, Einstellung; über
 *   Neustarts hinweg aus der DB). Der Besitzer darf das Haus weiter nutzen (wohnen, Lager, Garage, Mieter) – Verkauf
 *   und Übertragung bleiben gesperrt. Begründung: Die Hypothek ist eine Sicherheit für die Bank, keine Strafe; wer
 *   sein Haus nicht betreten kann, merkt die Frist eher nicht, und Mieter/Lager Dritter wären unbeteiligt betroffen.
 * - Auslösen: Restschuld vollständig tilgen (/kredit) → Hypothek aufgehoben. Keine Zusatzgebühr (die Zinsen sind
 *   bereits vereinbart; eine Gebühr würde nur das Auslösen erschweren). Teilzahlungen sind erlaubt und senken die
 *   Restschuld (und damit, was bei Verstaatlichung verrechnet wird).
 * - Sichtbarkeit gegen Vergessen: Meldung beim Login und bei jedem Payday (Resttage, Datum, Betrag, /kredit);
 *   Erinnerungen 14, 7, 3, 1 Tag(e) und 3 Stunden vor Ablauf (Stand in `reminder_level`, offline verpasste werden beim
 *   nächsten Login nachgeholt) jeweils auch als Handy-Nachricht; roter Hinweis im Hausfenster; Eintrag in /kredit.
 *   Reicht das Bankguthaben, steht in jeder Meldung „Du kannst jetzt auslösen“.
 * - Automatisches Auslösen nur per Opt-in (/kredit automatisch an): Ohne Zustimmung wird nie die Restschuld
 *   abgebucht (es kann eine große Summe sein, die der Spieler anders verplant hat). Mit Zustimmung löst der Server die
 *   Hypothek aus, sobald das Bankguthaben reicht – online sofort, offline spätestens bei Fristende (direkt in der DB).
 *   Das verhindert den Verlust bei Spielern, die das Geld haben, aber die Frist vergessen.
 * - Verstaatlichung frühestens nach Fristende: Haus an den Staat wie beim bestehenden „Verkauf an den Staat“ (Mieter
 *   und Schlüssel entfernt, Hauslager bleibt am Haus). Auszahlung an den Besitzer: Staatswert (Einstellung, Standard
 *   50 % des Hauspreises wie broker.stateSharePercent) abzüglich Restschuld (Fehlbetrag wird erlassen) plus angesparte
 *   Mieteinnahmen. Protokoll (loan_log), Admin-Log (log_admin, System), Benachrichtigung – offline beim nächsten Login.
 * - Admins: /hypotheken (Einsicht) und /hypothekverlaengern <Kredit-ID> <Tage> <Grund> (Recht, Grund, Admin-Log).
 */
const log = createLogger('loans');
const CATEGORY = 'Kredite';

export type LoanKind = 'vehicle' | 'house';
export type LoanStatus = 'active' | 'defaulted' | 'paid' | 'forfeited';

const R = defineRights('Kredite', {
  hypotheken: { label: '/hypotheken – laufende Hypotheken einsehen', minRank: 1 },
  hypothekverlaengern: { label: '/hypothekverlaengern – Frist einer Hypothek verlängern (mit Grund)', minRank: 4 },
});

/** wählbare Laufzeiten (Paydays) */
export const LOAN_TERMS: readonly number[] = [10, 20, 40];
/** höchste Anzahlung in Prozent (darüber lohnt kein Kredit) */
export const MAX_DOWN_PERCENT = 90;
/** Admin-Verlängerung je Vorgang höchstens (Tage) */
export const MAX_EXTEND_DAYS = 30;
const KIND_LABEL: Record<LoanKind, string> = { vehicle: 'Fahrzeugkredit', house: 'Hauskredit' };

/* ---------- Einstellungen (/settings, Kategorie „Kredite“) ---------- */
export const S = {
  enabled: defineSetting({ key: 'loans.enabled', label: 'Finanzierung im Autohaus und beim Hauskauf anbieten', category: CATEGORY, type: 'bool', default: true }),
  minDownPercent: defineSetting({ key: 'loans.minDownPercent', label: 'Mindestanzahlung (%)', category: CATEGORY, type: 'int', default: 20, min: 1, max: MAX_DOWN_PERCENT }),
  interestPercent: defineSetting({ key: 'loans.interestPercent', label: 'Zinssatz gesamt auf den Kreditbetrag (%)', category: CATEGORY, type: 'number', default: 8, min: 0, max: 100, hint: 'einmalig über die ganze Laufzeit, nicht je Payday' }),
  maxPerLevel: defineSetting({ key: 'loans.maxPerLevel', label: 'Höchstkredit je Visumstufe ($)', category: CATEGORY, type: 'int', default: 25_000, min: 0, max: 100_000_000, hint: 'Höchstkredit = Visum × Wert' }),
  maxMissed: defineSetting({ key: 'loans.maxMissed', label: 'Pfändung/Hypothek nach ausgefallenen Raten in Folge', category: CATEGORY, type: 'int', default: 3, min: 1, max: 50 }),
  forfeitPayoutPercent: defineSetting({ key: 'loans.forfeitPayoutPercent', label: 'Verstaatlichung: Staatswert in % des Hauspreises', category: CATEGORY, type: 'int', default: 50, min: 0, max: 100, hint: 'abzüglich Restschuld an den Besitzer' }),
  // 13.12.2026: höchstens 2, weil die DB je Art (Fahrzeug/Haus) ohnehin nur einen offenen Kredit zulässt (V050)
  maxActivePerCharacter: defineSetting({ key: 'loans.maxActivePerCharacter', label: 'Laufende Kredite je Charakter insgesamt (max.)', category: CATEGORY, type: 'int', default: 1, min: 1, max: 2, hint: 'offen oder in Pfändung/Hypothek; je Art (Fahrzeug/Haus) immer höchstens einer' }),
  maxExtendDays: defineSetting({ key: 'loans.maxExtendDays', label: 'Admin-Verlängerung einer Hypothek je Vorgang (max. Tage)', category: CATEGORY, type: 'int', default: MAX_EXTEND_DAYS, min: 1, max: 365 }),
};
/** Hypothek: Frist bis zur Verstaatlichung (Einstellung in Tagen; Schnellmodus 20 Minuten) */
const DAYS_S = { name: 'Tage', scale: 86_400 };
const MORTGAGE_S = tunedSetting('loans.mortgageDays', 'Kredite: Hypothek bis zur Verstaatlichung (s)', CATEGORY, DAYS_S, 30 * 86_400, 20 * 60, { min: 1, max: 180 });
export const MORTGAGE_MS = (): number => MORTGAGE_S() * 1000;
/** Zeiteinheit der Erinnerungen und Anzeigen: Tag (Schnellmodus: Minute) */
const unitMs = (): number => (quickTest() ? 60_000 : 86_400_000);
/** Erinnerungen vor Ablauf in Einheiten (14, 7, 3, 1 Tag(e), 3 Stunden) */
export const REMINDER_POINTS: readonly number[] = [14, 7, 3, 1, 0.125];

/* ---------- Berechnung ---------- */
export interface LoanQuote {
  price: number;
  downPercent: number;
  downPayment: number;
  principal: number;
  interestPercent: number;
  interest: number;
  totalDue: number;
  installment: number;
  term: number;
}

/** Konditionen für Kaufpreis, Anzahlung (%) und Laufzeit – reine Rechnung, keine Prüfung */
export function quote(price: number, downPercent: number, term: number, interestPercent: number): LoanQuote {
  const p = roundMoney(price);
  const downPayment = roundMoney((p * downPercent) / 100);
  const principal = roundMoney(p - downPayment);
  const interest = roundMoney((principal * interestPercent) / 100);
  const totalDue = roundMoney(principal + interest);
  const installment = term > 0 ? Math.max(1, roundMoney(totalDue / term)) : totalDue;
  return { price: p, downPercent, downPayment, principal, interestPercent, interest, totalDue, installment, term };
}

export const maxLoanFor = (level: number): number => roundMoney(Math.max(1, level) * S.maxPerLevel.get());

/** Prüft eine gewünschte Finanzierung serverseitig; liefert die Konditionen oder eine Meldung für den Spieler */
export function checkFinance(c: Character, kind: LoanKind, price: number, downPercent: number, term: number): { quote: LoanQuote } | { error: string } {
  if (!S.enabled.get()) return { error: 'Finanzierungen werden derzeit nicht angeboten.' };
  if (!Number.isFinite(price) || price <= 0) return { error: 'Ungültiger Kaufpreis.' };
  if (!LOAN_TERMS.includes(term)) return { error: 'Ungültige Laufzeit.' };
  const min = S.minDownPercent.get();
  if (!Number.isInteger(downPercent) || downPercent < min || downPercent > MAX_DOWN_PERCENT) return { error: `Die Anzahlung muss zwischen ${min} % und ${MAX_DOWN_PERCENT} % liegen.` };
  const limit = activeLimitError(c.characterId);
  if (limit) return { error: limit };
  if (openLoanOf(c.characterId, kind)) return { error: `Du hast bereits einen offenen ${KIND_LABEL[kind]}.` };
  const q = quote(price, downPercent, term, S.interestPercent.get());
  if (q.principal <= 0) return { error: 'Für diesen Kauf ist kein Kredit nötig.' };
  const max = maxLoanFor(c.level);
  if (q.principal > max) return { error: `Dein Höchstkredit (Visum ${c.level}) beträgt ${max}$ – erhöhe die Anzahlung.` };
  return { quote: q };
}

/** Angaben fürs Kauffenster (Vorschau im UI; der Server rechnet beim Abschluss selbst) */
export function financeInfo(c: Character, kind: LoanKind): Record<string, unknown> {
  return {
    enabled: S.enabled.get(),
    minDownPercent: S.minDownPercent.get(),
    maxDownPercent: MAX_DOWN_PERCENT,
    interestPercent: S.interestPercent.get(),
    terms: [...LOAN_TERMS],
    maxLoan: maxLoanFor(c.level),
    hasOpenLoan: !!openLoanOf(c.characterId, kind),
    // 13.12.2026: Grenze „laufende Kredite insgesamt“ – das Fenster zeigt den Hinweis und sperrt die Finanzierung
    activeLoans: openLoansOf(c.characterId).map((l) => ({ kind: l.kind, label: l.label, remaining: l.remaining, status: l.status })),
    maxActiveLoans: S.maxActivePerCharacter.get(),
    limitReached: activeLimitError(c.characterId) !== null,
  };
}

/** Meldung, wenn der Charakter die Grenze laufender Kredite erreicht hat (Speicherstand), sonst null */
export function activeLimitError(characterId: number): string | null {
  const list = openLoansOf(characterId);
  const max = S.maxActivePerCharacter.get();
  if (list.length < max) return null;
  const which = list.map((l) => `${KIND_LABEL[l.kind]} für ${l.label}`).join(', ');
  return max === 1
    ? `Du hast bereits einen laufenden Kredit (${which}). Es ist nur ein aktiver Kredit je Person erlaubt – tilge ihn zuerst (/kredit).`
    : `Du hast bereits ${list.length} laufende Kredite (${which}). Erlaubt sind höchstens ${max} – tilge zuerst einen (/kredit).`;
}

/** Fehler „Kreditgrenze erreicht“ aus der Kauf-Transaktion (createLoan); die Meldung ist für den Spieler bestimmt */
export class LoanLimitError extends Error {}

/* ---------- Offene Kredite (Speicher, beim Start aus der DB) ---------- */
export interface Loan {
  id: number;
  characterId: number;
  kind: LoanKind;
  assetId: number;
  label: string;
  principal: number;
  totalDue: number;
  installment: number;
  remaining: number;
  termPaydays: number;
  paidCount: number;
  missedInRow: number;
  status: 'active' | 'defaulted';
  seized: boolean;
  /** Haus: Ende der Hypothek (Verstaatlichung frühestens dann) */
  forfeitAt: Date | null;
  /** Opt-in: Hypothek automatisch auslösen, sobald das Bankguthaben reicht */
  autoRedeem: boolean;
  /** Anzahl bereits gesendeter Erinnerungen (Index in REMINDER_POINTS) */
  reminderLevel: number;
}
const open = new Map<number, Loan>();
/** laufende Buchungen je Kredit (Payday, Tilgung, Pfändung, Verstaatlichung schließen sich aus) */
const busy = new Set<number>();

const n = (v: unknown) => Number(v ?? 0);
const toDate = (v: unknown): Date | null => (v ? new Date(String(v).replace(' ', 'T')) : null);
function loanOfRow(r: Row): Loan {
  return {
    id: n(r.id),
    characterId: n(r.character_id),
    kind: String(r.kind) === 'house' ? 'house' : 'vehicle',
    assetId: n(r.asset_id),
    label: String(r.label ?? ''),
    principal: n(r.principal),
    totalDue: n(r.total_due),
    installment: n(r.installment),
    remaining: n(r.remaining),
    termPaydays: n(r.term_paydays),
    paidCount: n(r.paid_count),
    missedInRow: n(r.missed_in_row),
    status: String(r.status) === 'defaulted' ? 'defaulted' : 'active',
    seized: r.seized_at !== null && r.seized_at !== undefined,
    forfeitAt: toDate(r.forfeit_at),
    autoRedeem: n(r.auto_redeem) === 1,
    reminderLevel: n(r.reminder_level),
  };
}

export async function loadLoans(q: Queryable): Promise<number> {
  open.clear();
  try {
    for (const r of await q.query("SELECT * FROM `loans` WHERE `status` IN ('active', 'defaulted')")) {
      const l = loanOfRow(r);
      open.set(l.id, l);
    }
  } catch (e) {
    log.error('Kredite nicht geladen (Tabelle loans vorhanden? Migration V050)', e);
  }
  return open.size;
}

export const openLoans = (): IterableIterator<Loan> => open.values();
export const openLoansOf = (characterId: number): Loan[] => [...open.values()].filter((l) => l.characterId === characterId);
export const openLoanOf = (characterId: number, kind: LoanKind): Loan | undefined => [...open.values()].find((l) => l.characterId === characterId && l.kind === kind);
const loanForAsset = (kind: LoanKind, assetId: number) => [...open.values()].find((l) => l.kind === kind && l.assetId === assetId);
/** Läuft auf diesem Fahrzeug/Haus ein Kredit? Dann nicht verkauf-/übertragbar. */
export const hasOpenLoan = (kind: LoanKind, assetId: number): boolean => !!loanForAsset(kind, assetId);
/** Ist dieses Fahrzeug gepfändet bzw. dieses Haus in der Hypothek? */
export const isSeized = (kind: LoanKind, assetId: number): boolean => loanForAsset(kind, assetId)?.status === 'defaulted';
const inMortgage = (l: Loan) => l.kind === 'house' && l.status === 'defaulted';
export const LOAN_LOCK_TEXT = 'Darauf läuft noch ein Kredit – Verkauf und Übertragung sind erst nach der Tilgung möglich (/kredit).';

/** Für Tests */
export function clearLoans(): void {
  open.clear();
  busy.clear();
}
export function rememberLoan(l: Loan): void {
  open.set(l.id, l);
}

async function withLoanLock<T>(id: number, fn: () => Promise<T>): Promise<T | undefined> {
  if (busy.has(id)) return undefined;
  busy.add(id);
  try {
    return await fn();
  } finally {
    busy.delete(id);
  }
}

async function logLoan(q: Queryable, l: { id: number; characterId: number }, action: string, amount: number, remaining: number, text: string): Promise<void> {
  await q.execute('INSERT INTO `loan_log` (`loan_id`, `character_id`, `action`, `amount`, `remaining`, `text`) VALUES (?, ?, ?, ?, ?, ?)', [
    l.id,
    l.characterId,
    action,
    roundMoney(amount),
    roundMoney(remaining),
    text.slice(0, 255),
  ]);
}

/** Geldspalte des Charakters in der DB relativ anpassen (gleiche Transaktion wie die Kreditbuchung) */
async function persistMoney(q: Queryable, characterId: number, column: 'moneyHand' | 'moneyBank', delta: number): Promise<void> {
  const col = column === 'moneyHand' ? '`moneyHand`' : '`moneyBank`';
  await q.execute(`UPDATE \`characters\` SET ${col} = ${col} + ? WHERE \`id\` = ?`, [roundMoney(delta), characterId]);
}

const onlineChar = (characterId: number): Character | undefined =>
  [...characters.values()].find((x) => x.characterId === characterId && x.loaded && isConnected(x.player));

/**
 * Legt den Kredit innerhalb der Kauf-Transaktion an und schreibt die (bereits im Speicher abgezogene) Anzahlung in
 * `characters`. Wirft bei Verstoß gegen die UNIQUE-Schlüssel (bereits offener Kredit) → Rollback, Erstattung.
 */
export async function createLoan(tx: Queryable, c: Character, kind: LoanKind, assetId: number, label: string, q: LoanQuote, paidWith: PaymentType): Promise<Loan> {
  // 13.12.2026: Grenze laufender Kredite race-sicher in derselben Transaktion prüfen. Die Charakterzeile wird
  // gesperrt, damit parallele Finanzierungen desselben Charakters (Autohaus + Haus) nacheinander zählen.
  await tx.query('SELECT `id` FROM `characters` WHERE `id` = ? FOR UPDATE', [c.characterId]);
  const [cnt] = await tx.query("SELECT COUNT(*) AS `n` FROM `loans` WHERE `character_id` = ? AND `status` IN ('active', 'defaulted')", [c.characterId]);
  const active = n(cnt?.n);
  const max = S.maxActivePerCharacter.get();
  if (active >= max) {
    throw new LoanLimitError(
      max === 1
        ? 'Du hast bereits einen laufenden Kredit. Es ist nur ein aktiver Kredit je Person erlaubt – tilge ihn zuerst (/kredit).'
        : `Du hast bereits ${active} laufende Kredite (erlaubt: ${max}) – tilge zuerst einen (/kredit).`,
    );
  }
  const res = await tx.execute(
    'INSERT INTO `loans` (`character_id`, `kind`, `asset_id`, `label`, `price`, `down_payment`, `principal`, `interest_percent`, `total_due`, `installment`, `remaining`, `term_paydays`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [c.characterId, kind, assetId, label.slice(0, 128), q.price, q.downPayment, q.principal, q.interestPercent, q.totalDue, q.installment, q.totalDue, q.term],
  );
  const l: Loan = {
    id: res.insertId,
    characterId: c.characterId,
    kind,
    assetId,
    label,
    principal: q.principal,
    totalDue: q.totalDue,
    installment: q.installment,
    remaining: q.totalDue,
    termPaydays: q.term,
    paidCount: 0,
    missedInRow: 0,
    status: 'active',
    seized: false,
    forfeitAt: null,
    autoRedeem: false,
    reminderLevel: 0,
  };
  await logLoan(tx, l, 'open', q.downPayment, l.remaining, `${KIND_LABEL[kind]} ${label}: Preis ${q.price}$, Anzahlung ${q.downPayment}$ (${paidWith === 'cash' ? 'bar' : 'Karte'}), Kredit ${q.principal}$, Zinsen ${q.interest}$, ${q.term} Raten à ${q.installment}$`);
  await persistMoney(tx, c.characterId, paidWith === 'cash' ? 'moneyHand' : 'moneyBank', -q.downPayment);
  return l;
}

export const financeDescription = (what: string, q: LoanQuote) =>
  `Anzahlung ${what} – Kredit ${q.principal}$ + ${q.interest}$ Zinsen, ${q.term} Raten à ${q.installment}$ je Payday`;

/* ---------- Hypothek: Anzeige und Erinnerungen ---------- */
let nowFn: () => Date = () => new Date();
/** Für Tests */
export function setLoanClock(fn: () => Date): void {
  nowFn = fn;
}

/** Restzeit lesbar („13 Tage“, „5 Stunden“; Schnellmodus „4 Minuten“) */
export function timeLeftText(ms: number): string {
  const left = Math.max(0, ms);
  if (quickTest()) {
    const m = Math.ceil(left / 60_000);
    return `${m} ${m === 1 ? 'Minute' : 'Minuten'}`;
  }
  if (left >= 86_400_000) {
    const d = Math.ceil(left / 86_400_000);
    return `${d} ${d === 1 ? 'Tag' : 'Tage'}`;
  }
  const h = Math.max(1, Math.ceil(left / 3_600_000));
  return `${h} ${h === 1 ? 'Stunde' : 'Stunden'}`;
}

/** Wie viele Erinnerungspunkte sind bei dieser Restzeit erreicht? */
export function reminderStage(msLeft: number): number {
  const u = unitMs();
  return REMINDER_POINTS.filter((p) => msLeft <= p * u).length;
}

const msLeft = (l: Loan, now = nowFn()) => (l.forfeitAt ? l.forfeitAt.getTime() - now.getTime() : 0);

/** Statustext einer Hypothek – für Login, Payday, Erinnerung, /kredit */
export function mortgageText(l: Loan, c: Character | undefined, now = nowFn()): string {
  const until = l.forfeitAt ? formatGermanDateTime(l.forfeitAt) : '?';
  let text = `Hypothek auf ${l.label}: Restschuld ${l.remaining}$. Ohne Auslösen wird das Haus am ${until} verstaatlicht (noch ${timeLeftText(msLeft(l, now))}). Auslösen: /kredit (vom Bankkonto).`;
  if (c && c.moneyBank >= l.remaining) text += ' Du hast genug Geld auf der Bank – du kannst jetzt auslösen!';
  if (l.autoRedeem) text += ' Automatisches Auslösen ist aktiv.';
  else text += ' Tipp: /kredit automatisch an löst automatisch aus, sobald dein Bankguthaben reicht.';
  return text;
}

/** Handy-Nachricht (Dynamic Island + SMS-Ton), wenn der Charakter ein Handy dabei hat und nicht im Flugmodus ist */
function phoneNotice(c: Character, text: string): void {
  if (!hasPhone(c) || c.flightMode) return;
  c.player.triggerEvent('smartphone_insertNewText', 'Bank · Hypothek', text, -1);
  c.player.triggerEvent('sound_play', 'sms', 30, false);
}

/** Hinweis im Hausfenster (houses.ts): Restbetrag nur für den Besitzer */
export function mortgageWindowInfo(houseId: number, viewer: Character): Record<string, unknown> | null {
  const l = loanForAsset('house', houseId);
  if (!l || !inMortgage(l)) return null;
  const owner = l.characterId === viewer.characterId;
  return {
    until: l.forfeitAt ? formatGermanDateTime(l.forfeitAt) : '',
    left: timeLeftText(msLeft(l)),
    remaining: owner ? l.remaining : null,
    canRedeem: owner && viewer.moneyBank >= l.remaining,
    autoRedeem: owner && l.autoRedeem,
  };
}

/** Erreichte, noch nicht gesendete Erinnerung senden (online). Stand wird in der DB gespeichert (offline nachholen). */
async function sendDueReminder(l: Loan, c: Character, now = nowFn()): Promise<void> {
  const stage = reminderStage(msLeft(l, now));
  if (stage <= l.reminderLevel) return;
  await db().execute('UPDATE `loans` SET `reminder_level` = ? WHERE `id` = ?', [stage, l.id]);
  l.reminderLevel = stage;
  const text = `ERINNERUNG – ${mortgageText(l, c, now)}`;
  notify(c.player, 'red', 'Hypothek – Erinnerung', text, 30);
  phoneNotice(c, text);
}

/* ---------- Payday ---------- */
/** Payday: Raten aktiver Kredite, Hinweis bzw. automatisches Auslösen bei Hypothek (economy/payday.ts) */
export async function chargeLoanInstallments(c: Character): Promise<void> {
  for (const l of openLoansOf(c.characterId)) {
    if (l.status === 'active') {
      await withLoanLock(l.id, () => chargeOne(c, l)).catch((e) => log.error(`Kreditrate ${l.id} fehlgeschlagen`, e));
    } else if (inMortgage(l)) {
      if (l.autoRedeem && c.moneyBank >= l.remaining) {
        await withLoanLock(l.id, () => repayLocked(c, l, null, true)).catch((e) => log.error(`Auslösen Hypothek ${l.id}`, e));
        if (!open.has(l.id)) continue;
      }
      // Abrechnungszeile und Meldung bei jedem Payday, solange die Hypothek läuft
      c.bankTransaction(`Hypothek ${l.label}: Restschuld ${l.remaining}$, noch ${timeLeftText(msLeft(l))} – /kredit`, 0);
      notify(c.player, 'red', 'Hypothek', mortgageText(l, c), 30);
    }
  }
}

async function chargeOne(c: Character, l: Loan): Promise<void> {
  if (open.get(l.id) !== l || l.status !== 'active') return;
  const amount = roundMoney(Math.min(l.installment, l.remaining));
  const title = `Kreditrate ${l.label}`;
  if (c.moneyBank >= amount) {
    const remaining = roundMoney(l.remaining - amount);
    const done = remaining <= 0;
    // Geld vor dem await abziehen (gleichzeitige Ausgaben können das Konto sonst ins Minus ziehen); Fehler → zurück
    c.bankTransaction(title, -amount);
    try {
      await db().transaction(async (tx) => {
        const res = await tx.execute(
          "UPDATE `loans` SET `remaining` = ?, `paid_count` = `paid_count` + 1, `missed_in_row` = 0, `last_payment_at` = NOW(), `status` = ?, `open_slot` = ?, `closed_at` = IF(? = 1, NOW(), NULL) WHERE `id` = ? AND `status` = 'active' AND `remaining` = ?",
          [Math.max(0, remaining), done ? 'paid' : 'active', done ? null : 1, done ? 1 : 0, l.id, l.remaining],
        );
        if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: Stand hat sich geändert`);
        await logLoan(tx, l, done ? 'paid' : 'installment', amount, Math.max(0, remaining), `Payday-Rate ${l.paidCount + 1}`);
        await persistMoney(tx, c.characterId, 'moneyBank', -amount);
      });
    } catch (e) {
      c.bankTransaction(`Erstattung: ${title}`, amount);
      throw e;
    }
    l.remaining = Math.max(0, remaining);
    l.paidCount += 1;
    l.missedInRow = 0;
    if (done) {
      open.delete(l.id);
      notify(c.player, 'green', 'Kredit', `Dein ${KIND_LABEL[l.kind]} für ${l.label} ist vollständig abbezahlt!`);
    }
    return;
  }
  // nicht gedeckt → Mahnung
  const max = S.maxMissed.get();
  const missed = l.missedInRow + 1;
  await db().transaction(async (tx) => {
    const res = await tx.execute("UPDATE `loans` SET `missed_in_row` = `missed_in_row` + 1, `missed_total` = `missed_total` + 1 WHERE `id` = ? AND `status` = 'active'", [l.id]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr aktiv`);
    await logLoan(tx, l, 'missed', amount, l.remaining, `Rate nicht gedeckt (Kontostand ${roundMoney(c.moneyBank)}$) – Mahnung ${missed}/${max}`);
  });
  l.missedInRow = missed;
  c.bankTransaction(`${title} nicht gedeckt – Mahnung ${missed}/${max}`, 0);
  if (missed >= max) {
    await defaultLoan(l, c);
    return;
  }
  const consequence = l.kind === 'house' ? 'kommt dein Haus in die Hypothek' : 'wird dein Fahrzeug gepfändet';
  const text = `Deine Rate von ${amount}$ für ${l.label} konnte nicht abgebucht werden (Mahnung ${missed}/${max}). Nach ${max} ausgefallenen Raten ${consequence}!`;
  notify(c.player, 'red', 'Kredit – Mahnung', text, 20);
  phoneNotice(c, text);
}

/* ---------- Zahlungsausfall ---------- */
async function defaultLoan(l: Loan, c: Character | undefined): Promise<void> {
  const now = nowFn();
  const forfeitAt = l.kind === 'house' ? new Date(now.getTime() + MORTGAGE_MS()) : null;
  // Erinnerungspunkte, die bei Beginn schon erreicht sind (kurze Frist), gelten mit der Startmeldung als gesendet
  const stage = forfeitAt ? reminderStage(forfeitAt.getTime() - now.getTime()) : 0;
  await db().transaction(async (tx) => {
    const res = await tx.execute("UPDATE `loans` SET `status` = 'defaulted', `defaulted_at` = NOW(), `forfeit_at` = ?, `reminder_level` = ? WHERE `id` = ? AND `status` = 'active'", [forfeitAt, stage, l.id]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr aktiv`);
    await logLoan(tx, l, l.kind === 'house' ? 'mortgage' : 'default', 0, l.remaining, l.kind === 'house' ? `Hypothek nach ${l.missedInRow} ausgefallenen Raten bis ${forfeitAt!.toISOString()}` : `Pfändung nach ${l.missedInRow} ausgefallenen Raten`);
  });
  l.status = 'defaulted';
  l.forfeitAt = forfeitAt;
  l.reminderLevel = stage;
  log.info(`Kredit ${l.id} (${l.kind} ${l.assetId}, Charakter ${l.characterId}) ${l.kind === 'house' ? 'in Hypothek' : 'gepfändet'}, Restschuld ${l.remaining}`);
  if (l.kind === 'vehicle') {
    await seizeVehicle(l);
    if (c) {
      const text = `Dein Fahrzeug ${l.label} wurde gepfändet und steht gesperrt in der Verwahrstelle. Begleiche die Restschuld von ${l.remaining}$ mit /kredit.`;
      notify(c.player, 'red', 'Kredit – Pfändung', text, 30);
      phoneNotice(c, text);
    }
  } else if (c) {
    const text = `Dein Haus ist in die Hypothek gefallen. Du kannst es weiter nutzen, aber nicht verkaufen. ${mortgageText(l, c)}`;
    notify(c.player, 'red', 'Hypothek', text, 45);
    phoneNotice(c, text);
  }
}

/** Fahrzeug in die Verwahrstelle (ausgeparkt: Abschlepplogik; eingeparkt: nur Markierung). true = erledigt */
async function seizeVehicle(l: Loan): Promise<boolean> {
  const v = vehicleById(l.assetId);
  let done: boolean;
  if (v) done = await impoundVehicle(v);
  else {
    const res = await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1, `towed` = 1 WHERE `id` = ?', [l.assetId]);
    if (res.affectedRows !== 1) log.warn(`Kredit ${l.id}: Fahrzeug ${l.assetId} nicht gefunden – Pfändung ohne Fahrzeug`);
    done = true;
  }
  if (!done) return false; // Fahrzeug gerade in Benutzung einer anderen Aktion – nächster Durchlauf versucht es erneut
  await db().transaction(async (tx) => {
    await tx.execute('UPDATE `loans` SET `seized_at` = NOW() WHERE `id` = ?', [l.id]);
    await logLoan(tx, l, 'seize', 0, l.remaining, `Fahrzeug ${l.assetId} in die Verwahrstelle`);
  });
  l.seized = true;
  return true;
}

/**
 * Opt-in-Auslösen eines offline Besitzers bei Fristende direkt in der DB (dort ist sein Kontostand maßgeblich).
 * true = ausgelöst.
 */
async function autoRedeemOffline(l: Loan): Promise<boolean> {
  const amount = l.remaining;
  const ok = await db().transaction(async (tx) => {
    const money = await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` - ? WHERE `id` = ? AND `moneyBank` >= ?', [amount, l.characterId, amount]);
    if (money.affectedRows !== 1) return false;
    const res = await tx.execute("UPDATE `loans` SET `remaining` = 0, `last_payment_at` = NOW(), `status` = 'paid', `open_slot` = NULL, `closed_at` = NOW(), `owner_notified` = 0 WHERE `id` = ? AND `status` = 'defaulted' AND `remaining` = ?", [l.id, amount]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: Stand hat sich geändert`);
    await logLoan(tx, l, 'paid', amount, 0, 'Hypothek automatisch ausgelöst (Opt-in, Besitzer offline, Fristende)');
    return true;
  });
  if (!ok) return false;
  open.delete(l.id);
  log.info(`Kredit ${l.id}: Hypothek automatisch ausgelöst (offline), ${amount}`);
  return true;
}

/** Verstaatlichung eines Hauses nach Ablauf der Hypothek (frühestens bei forfeitAt) */
export async function forfeitHouse(l: Loan, now = nowFn()): Promise<void> {
  if (open.get(l.id) !== l || !inMortgage(l) || !l.forfeitAt || l.forfeitAt.getTime() > now.getTime()) return;
  const owner = onlineChar(l.characterId);
  // letzte Chance: Opt-in-Auslösen, wenn das Geld reicht
  if (l.autoRedeem) {
    if (owner && owner.moneyBank >= l.remaining) {
      await repayLocked(owner, l, null, true);
      if (!open.has(l.id)) return;
    } else if (!owner && (await autoRedeemOffline(l))) return;
  }
  const h = houseById(l.assetId);
  const ownsIt = !!h && h.ownerCharacterId === l.characterId && h.sold;
  const value = ownsIt ? roundMoney((h!.price * S.forfeitPayoutPercent.get()) / 100) : 0;
  const income = ownsIt ? roundMoney(h!.income) : 0;
  const payout = roundMoney(Math.max(0, value - l.remaining) + income);
  const text = ownsIt
    ? `Haus ${h!.id} verstaatlicht (Hypothek abgelaufen): Staatswert ${value}$, Restschuld ${l.remaining}$ verrechnet/erlassen, Mieteinnahmen ${income}$, Auszahlung ${payout}$`
    : 'Haus nicht mehr im Besitz – Hypothek geschlossen';
  await db().transaction(async (tx) => {
    const res = await tx.execute("UPDATE `loans` SET `status` = 'forfeited', `open_slot` = NULL, `closed_at` = NOW(), `forfeit_payout` = ?, `owner_notified` = ? WHERE `id` = ? AND `status` = 'defaulted'", [payout, owner ? 1 : 0, l.id]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr in der Hypothek`);
    if (ownsIt) {
      await tx.execute('UPDATE `house` SET `ownerCharacterID` = NULL, `ownerBusinessID` = NULL, `sold` = 0, `income` = 0 WHERE `id` = ? AND `ownerCharacterID` = ?', [h!.id, l.characterId]);
      await tx.execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?', [l.characterId, h!.id]);
      if (payout > 0) await persistMoney(tx, l.characterId, 'moneyBank', payout);
    }
    await logLoan(tx, l, 'forfeit', payout, 0, text);
    // Admin-Log (System, accID -1 wie logAdmin ohne Account)
    await tx.execute('INSERT INTO `log_admin` (`accID`, `type`, `text`) VALUES (?, ?, ?)', [-1, 'Hypothek verstaatlicht', `Kredit ${l.id}, Charakter ${l.characterId}: ${text}`.slice(0, 1000)]);
  });
  open.delete(l.id);
  log.info(`Kredit ${l.id}: ${text}`);
  if (!ownsIt || !h) return;
  h.income = 0; // in der Auszahlung enthalten
  h.sold = false;
  h.ownerCharacterId = 0;
  h.ownerBusinessId = 0;
  if (owner) {
    if (owner.ownHouse === h.id) owner.ownHouse = 0;
    // Gutschrift im Speicher (DB ist in der Transaktion bereits angepasst)
    if (payout > 0) owner.bankTransaction(`Haus ${h.id} verstaatlicht (Staatswert abzgl. Restschuld)`, payout);
    const msg = `Die Hypothek auf Haus ${h.id} ist abgelaufen – das Haus wurde verstaatlicht.${payout > 0 ? ` Dir wurden ${payout}$ gutgeschrieben.` : ''}`;
    notify(owner.player, 'red', 'Hypothek', msg, 45);
    phoneNotice(owner, msg);
  }
  // Gesamtprüfung 13.12.2026: neuer Eigentümer 0 (Staat) → alle Fahrzeuge der Hausgarage in eine öffentliche Garage
  await resetHouseOccupancy(h, undefined, true, 0).catch((e) => log.error(`Haus ${h.id}: Aufräumen bei Verstaatlichung fehlgeschlagen`, e));
}

/** Minütlich: Pfändungen nachholen, Erinnerungen/Opt-in-Auslösen für Online-Besitzer, abgelaufene Hypotheken */
export async function loanMaintenance(now = nowFn()): Promise<void> {
  for (const l of [...open.values()]) {
    if (l.status !== 'defaulted') continue;
    if (l.kind === 'vehicle') {
      if (!l.seized) await withLoanLock(l.id, () => seizeVehicle(l)).catch((e) => log.error(`Pfändung Fahrzeug ${l.assetId}`, e));
      continue;
    }
    if (l.forfeitAt && l.forfeitAt.getTime() <= now.getTime()) {
      await withLoanLock(l.id, () => forfeitHouse(l, now)).catch((e) => log.error(`Verstaatlichung Haus ${l.assetId}`, e));
      continue;
    }
    const c = onlineChar(l.characterId);
    if (!c) continue;
    if (l.autoRedeem && c.moneyBank >= l.remaining) {
      await withLoanLock(l.id, () => repayLocked(c, l, null, true)).catch((e) => log.error(`Auslösen Hypothek ${l.id}`, e));
      if (!open.has(l.id)) continue;
    }
    await sendDueReminder(l, c, now).catch((e) => log.error(`Erinnerung Hypothek ${l.id}`, e));
  }
}

/* ---------- Tilgung / Auslösen ---------- */
/** Vorzeitige Tilgung vom Bankkonto; amount = null → gesamte Restschuld. Gepfändete Fahrzeuge nur vollständig. */
export async function repayLoan(c: Character, kind: LoanKind, amount: number | null): Promise<void> {
  const p = c.player;
  const l = openLoanOf(c.characterId, kind);
  if (!l) return notify(p, 'red', 'Kredit', `Du hast keinen offenen ${KIND_LABEL[kind]}.`);
  const res = await withLoanLock(l.id, () => repayLocked(c, l, amount, false));
  if (res === undefined) notify(p, 'red', 'Kredit', 'Der Kredit wird gerade gebucht – versuche es gleich erneut.');
}

async function repayLocked(c: Character, l: Loan, wanted: number | null, auto: boolean): Promise<true> {
  const p = c.player;
  if (open.get(l.id) !== l) return true;
  if (wanted !== null && (!Number.isFinite(wanted) || wanted < 1)) {
    notify(p, 'red', 'Kredit', 'Ungültiger Betrag.');
    return true;
  }
  const amount = roundMoney(Math.min(wanted ?? l.remaining, l.remaining));
  if (l.status === 'defaulted' && l.kind === 'vehicle' && amount < l.remaining) {
    notify(p, 'red', 'Kredit', `Das Fahrzeug ist gepfändet – nur die vollständige Tilgung (${l.remaining}$) hebt die Sperre auf.`);
    return true;
  }
  if (c.moneyBank < amount) {
    notify(p, 'red', 'Kredit', `Du hast nicht genug Geld auf der Bank (${amount}$ nötig).`);
    return true;
  }
  const remaining = roundMoney(l.remaining - amount);
  const done = remaining <= 0;
  const wasMortgage = inMortgage(l);
  const wasSeized = l.status === 'defaulted' && l.kind === 'vehicle';
  const title = `${done ? (wasMortgage ? 'Hypothek ausgelöst' : 'Kredit getilgt') : 'Sondertilgung'}: ${l.label}`;
  c.bankTransaction(title, -amount);
  try {
    await db().transaction(async (tx) => {
      const res = await tx.execute(
        'UPDATE `loans` SET `remaining` = ?, `last_payment_at` = NOW(), `status` = ?, `open_slot` = ?, `closed_at` = IF(? = 1, NOW(), NULL) WHERE `id` = ? AND `status` = ? AND `remaining` = ?',
        [Math.max(0, remaining), done ? 'paid' : l.status, done ? null : 1, done ? 1 : 0, l.id, l.status, l.remaining],
      );
      if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: Stand hat sich geändert`);
      const how = auto ? 'automatisch (Opt-in)' : 'vom Besitzer';
      await logLoan(tx, l, done ? 'paid' : 'repay', amount, Math.max(0, remaining), done ? (wasMortgage ? `Hypothek ausgelöst ${how}` : 'vorzeitig vollständig getilgt') : 'Sondertilgung');
      await persistMoney(tx, c.characterId, 'moneyBank', -amount);
    });
  } catch (e) {
    c.bankTransaction(`Erstattung: ${title}`, amount);
    log.error(`Tilgung Kredit ${l.id} fehlgeschlagen`, e);
    notify(p, 'red', 'Kredit', 'Die Tilgung konnte nicht gebucht werden – du hast dein Geld zurückbekommen.');
    return true;
  }
  l.remaining = Math.max(0, remaining);
  if (!done) {
    notify(p, 'green', 'Kredit', `Sondertilgung von ${amount}$ gebucht. Restschuld: ${l.remaining}$.`);
    return true;
  }
  open.delete(l.id);
  if (wasMortgage) {
    const msg = `Die Hypothek auf ${l.label} ist ${auto ? 'automatisch ' : ''}ausgelöst (${amount}$ vom Bankkonto). Das Haus gehört wieder uneingeschränkt dir.`;
    notify(p, 'green', 'Hypothek', msg, 30);
    phoneNotice(c, msg);
  } else {
    const extra = wasSeized ? ' Die Sperre in der Verwahrstelle ist aufgehoben.' : '';
    notify(p, 'green', 'Kredit', `Dein ${KIND_LABEL[l.kind]} für ${l.label} ist vollständig getilgt (${amount}$).${extra}`);
  }
  log.info(`Kredit ${l.id} ${wasMortgage ? 'Hypothek ausgelöst' : 'getilgt'} (${amount}${auto ? ', automatisch' : ''}) von Charakter ${c.characterId}`);
  return true;
}

/** Opt-in für automatisches Auslösen der (künftigen) Hypothek setzen */
export async function setAutoRedeem(c: Character, on: boolean): Promise<void> {
  const l = openLoanOf(c.characterId, 'house');
  if (!l) return notify(c.player, 'red', 'Kredit', 'Du hast keinen offenen Hauskredit.');
  await db().transaction(async (tx) => {
    await tx.execute('UPDATE `loans` SET `auto_redeem` = ? WHERE `id` = ?', [on ? 1 : 0, l.id]);
    await logLoan(tx, l, on ? 'auto_on' : 'auto_off', 0, l.remaining, on ? 'Automatisches Auslösen eingeschaltet' : 'Automatisches Auslösen ausgeschaltet');
  });
  l.autoRedeem = on;
  notify(
    c.player,
    on ? 'green' : 'yellow',
    'Kredit',
    on
      ? 'Automatisches Auslösen ist an: Fällt dein Haus in die Hypothek, wird die Restschuld vom Bankkonto abgebucht, sobald das Guthaben reicht.'
      : 'Automatisches Auslösen ist aus: Eine Hypothek musst du selbst mit /kredit auslösen.',
  );
  if (on && inMortgage(l) && c.moneyBank >= l.remaining) await withLoanLock(l.id, () => repayLocked(c, l, null, true));
}

/* ---------- Übersicht /kredit ---------- */
const REPAY_EVENT: Record<LoanKind, string> = { vehicle: 'loan_repayVehicle', house: 'loan_repayHouse' };

export function showLoans(p: IvPlayer, c: Character): void {
  const list = openLoansOf(c.characterId);
  if (list.length === 0) return notify(p, 'yellow', 'Kredit', 'Du hast keine offenen Kredite.');
  const options: { id: number; title: string; description: string; function: string }[] = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  for (const l of list) {
    const left = l.installment > 0 ? Math.ceil(l.remaining / l.installment) : 0;
    if (inMortgage(l)) {
      options.push({ id: l.id, title: `HYPOTHEK: ${l.label} – noch ${timeLeftText(msLeft(l))}`, description: mortgageText(l, c), function: 'nativeUI_close' });
      options.push({ id: l.id, title: 'Hypothek jetzt auslösen', description: `${l.remaining}$ vom Bankkonto abbuchen – das Haus gehört danach wieder uneingeschränkt dir`, function: REPAY_EVENT.house });
    } else {
      const status = l.status === 'defaulted' ? 'GEPFÄNDET (Verwahrstelle)' : `Mahnungen ${l.missedInRow}/${S.maxMissed.get()}`;
      options.push({ id: l.id, title: `${KIND_LABEL[l.kind]}: ${l.label}`, description: `Restschuld ${l.remaining}$ von ${l.totalDue}$ · Rate ${l.installment}$ je Payday · noch ${left} Raten · ${status}`, function: 'nativeUI_close' });
      options.push({ id: l.id, title: `${KIND_LABEL[l.kind]} vollständig tilgen`, description: `${l.remaining}$ vom Bankkonto abbuchen`, function: REPAY_EVENT[l.kind] });
    }
    expectCallback(p, REPAY_EVENT[l.kind], 10 * 60_000);
    if (l.kind === 'house') {
      options.push({
        id: l.id,
        title: `Automatisch auslösen: ${l.autoRedeem ? 'AN' : 'AUS'} (umschalten)`,
        description: 'Mit deiner Zustimmung löst der Server eine Hypothek aus, sobald dein Bankguthaben reicht – ohne Zustimmung wird nie automatisch abgebucht.',
        function: 'loan_toggleAutoRedeem',
      });
      expectCallback(p, 'loan_toggleAutoRedeem', 10 * 60_000);
    }
  }
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({ windowTitle: 'Kredite', options }));
  p.triggerEvent('mouse_set', true);
}

function kindOfWord(w: string | undefined): LoanKind | null {
  const s = (w ?? '').toLowerCase();
  if (['fahrzeug', 'auto', 'vehicle', 'fz'].includes(s)) return 'vehicle';
  if (['haus', 'house', 'immobilie', 'hypothek'].includes(s)) return 'house';
  return null;
}

/* ---------- Login ---------- */
/** Login: Hypotheken-Status, verpasste Erinnerung nachholen, Meldung über Verstaatlichung/Auto-Auslösen im Offline */
export async function loginNotices(c: Character, now = nowFn()): Promise<void> {
  const p = c.player;
  for (const l of openLoansOf(c.characterId)) {
    if (inMortgage(l)) {
      if (l.autoRedeem && c.moneyBank >= l.remaining) {
        await withLoanLock(l.id, () => repayLocked(c, l, null, true));
        if (!open.has(l.id)) continue;
      }
      notify(p, 'red', 'Hypothek', mortgageText(l, c, now), 45);
      await sendDueReminder(l, c, now);
    } else if (l.status === 'defaulted') notify(p, 'red', 'Kredit – Pfändung', `${KIND_LABEL[l.kind]} ${l.label} ist gepfändet. Restschuld ${l.remaining}$ – siehe /kredit.`, 20);
    else if (l.missedInRow > 0) notify(p, 'yellow', 'Kredit – Mahnung', `${KIND_LABEL[l.kind]} ${l.label}: ${l.missedInRow} ausgefallene Rate(n). Sorge für Deckung auf dem Bankkonto.`, 20);
  }
  const rows = await db().query("SELECT `id`, `label`, `status`, `forfeit_payout`, `total_due` FROM `loans` WHERE `character_id` = ? AND `owner_notified` = 0 AND `status` IN ('forfeited', 'paid')", [c.characterId]);
  if (rows.length === 0) return;
  await db().execute('UPDATE `loans` SET `owner_notified` = 1 WHERE `id` IN (' + rows.map(() => '?').join(', ') + ')', rows.map((r) => n(r.id)));
  for (const r of rows) {
    const msg =
      String(r.status) === 'forfeited'
        ? `Während du weg warst, ist die Hypothek auf ${String(r.label)} abgelaufen – das Haus wurde verstaatlicht.${n(r.forfeit_payout) > 0 ? ` Dir wurden ${n(r.forfeit_payout)}$ gutgeschrieben.` : ''}`
        : `Während du weg warst, wurde die Hypothek auf ${String(r.label)} automatisch von deinem Bankkonto ausgelöst.`;
    notify(p, 'red', 'Hypothek', msg, 45);
    phoneNotice(c, msg);
  }
}

/* ---------- Admin ---------- */
function showMortgagesAdmin(p: IvPlayer, characterId: number | null): void {
  const list = [...open.values()].filter((l) => inMortgage(l) && (characterId === null || l.characterId === characterId));
  if (list.length === 0) return notify(p, 'yellow', 'Hypotheken', 'Keine laufenden Hypotheken.');
  const options = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  for (const l of list.sort((a, b) => (a.forfeitAt?.getTime() ?? 0) - (b.forfeitAt?.getTime() ?? 0))) {
    const owner = onlineChar(l.characterId);
    options.push({
      id: l.id,
      title: `#${l.id} ${l.label} – noch ${timeLeftText(msLeft(l))}`,
      description: `Charakter ${l.characterId}${owner ? ` (${owner.fullName}, online)` : ''} · Restschuld ${l.remaining}$ · Frist ${l.forfeitAt ? formatGermanDateTime(l.forfeitAt) : '?'} · Erinnerungen ${l.reminderLevel}/${REMINDER_POINTS.length} · Auto-Auslösen ${l.autoRedeem ? 'an' : 'aus'} · verlängern: /hypothekverlaengern ${l.id} <Tage> <Grund>`,
      function: 'nativeUI_close',
    });
  }
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({ windowTitle: 'Hypotheken', options }));
  p.triggerEvent('mouse_set', true);
}

/** Admin: Frist einer Hypothek verlängern (Supportfälle) – mit Recht, Grund, loan_log und Admin-Log */
export async function extendMortgage(p: IvPlayer, loanId: number, days: number, reason: string): Promise<void> {
  const l = open.get(loanId);
  if (!l || !inMortgage(l) || !l.forfeitAt) return notify(p, 'red', 'Hypothek', `Keine laufende Hypothek mit der Kredit-ID ${loanId}.`);
  const maxDays = S.maxExtendDays.get();
  if (!Number.isInteger(days) || days < 1 || days > maxDays) return notify(p, 'red', 'Hypothek', `Verlängerung: 1–${maxDays} Tage.`);
  if (reason.trim().length < 3) return notify(p, 'red', 'Hypothek', 'Bitte einen Grund angeben.');
  const res = await withLoanLock(l.id, async () => {
    const before = l.forfeitAt!;
    const now = nowFn();
    const after = new Date(Math.max(before.getTime(), now.getTime()) + days * unitMs());
    const stage = Math.min(l.reminderLevel, reminderStage(after.getTime() - now.getTime()));
    const adminName = p.accountName ?? `Acc ${p.accountId ?? '?'}`;
    await db().transaction(async (tx) => {
      const upd = await tx.execute("UPDATE `loans` SET `forfeit_at` = ?, `reminder_level` = ?, `extended_days` = `extended_days` + ? WHERE `id` = ? AND `status` = 'defaulted'", [after, stage, days, l.id]);
      if (upd.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr in der Hypothek`);
      await logLoan(tx, l, 'extend', 0, l.remaining, `+${days} Tage durch ${adminName}: ${reason.trim()}`);
    });
    l.forfeitAt = after;
    l.reminderLevel = stage;
    logAdmin(p, 'Hypothek verlängert', `Hypothek #${l.id} (${l.label}, Charakter ${l.characterId}) um ${days} Tage verlängert. Grund: ${reason.trim()}`, true, {
      before: formatGermanDateTime(before),
      after: formatGermanDateTime(after),
    });
    notify(p, 'green', 'Hypothek', `Hypothek #${l.id} verlängert bis ${formatGermanDateTime(after)}.`);
    const owner = onlineChar(l.characterId);
    if (owner) {
      const msg = `Die Frist deiner Hypothek wurde vom Support um ${days} Tage verlängert. ${mortgageText(l, owner)}`;
      notify(owner.player, 'yellow', 'Hypothek', msg, 30);
      phoneNotice(owner, msg);
    }
    return true;
  });
  if (res === undefined) notify(p, 'red', 'Hypothek', 'Die Hypothek wird gerade gebucht – versuche es gleich erneut.');
}

/* ---------- Hauskauf mit Finanzierung ---------- */
/** laufende Hauskäufe je Haus (zwischen Zahlung und Transaktion) */
const houseBuying = new Set<number>();

export function buyHouseFinanced(p: IvPlayer, c: Character, houseId: number, downPercent: number, term: number): void {
  const h = houseForPurchase(p, c, houseId); // HOME2 14.12.2026: an der Tür oder aus der Hausbesichtigung
  if (!h) return;
  if (h.sold) return notify(p, 'red', 'Haus', 'Das Haus ist schon Verkauft!');
  if (c.ownHouse > 0) return notify(p, 'red', 'Haus', 'Du hast bereits ein Haus!');
  const check = checkFinance(c, 'house', h.price, downPercent, term);
  if ('error' in check) return notify(p, 'red', 'Finanzierung', check.error);
  const q = check.quote;
  requestPayment(c, 'Hausfinanzierung', financeDescription(`Haus ${h.id}`, q), q.downPayment, (cc, type) => completeHousePurchase(cc, h, q, type));
}

async function completeHousePurchase(c: Character, h: House, q: LoanQuote, type: PaymentType): Promise<void> {
  if (houseBuying.has(h.id)) throw new Error('Hauskauf läuft bereits');
  // erneut prüfen: das Zahlungsfenster kann lange offen gewesen sein
  if (h.sold) throw new Error('Haus bereits verkauft');
  if (c.ownHouse > 0) throw new Error('bereits ein Haus');
  const again = checkFinance(c, 'house', h.price, q.downPercent, q.term);
  if ('error' in again) {
    notify(c.player, 'red', 'Finanzierung', again.error);
    throw new Error(`Finanzierung nicht mehr möglich: ${again.error}`);
  }
  if (again.quote.downPayment !== q.downPayment || again.quote.totalDue !== q.totalDue) throw new Error('Konditionen haben sich geändert');
  houseBuying.add(h.id);
  // im Speicher sofort belegen (gleichzeitiger Barkauf prüft h.sold), bei Fehler zurück
  h.sold = true;
  h.ownerCharacterId = c.characterId;
  c.ownHouse = h.id;
  try {
    const loan = await db().transaction(async (tx) => {
      const res = await tx.execute('UPDATE `house` SET `ownerCharacterID` = ?, `ownerBusinessID` = NULL, `sold` = 1 WHERE `id` = ? AND `sold` = 0', [c.characterId, h.id]);
      if (res.affectedRows !== 1) throw new Error(`Haus ${h.id} in der DB bereits verkauft`);
      await tx.execute('UPDATE `characters` SET `ownHouse` = ? WHERE `id` = ?', [h.id, c.characterId]);
      return createLoan(tx, c, 'house', h.id, `Haus ${h.id}`, q, type);
    });
    open.set(loan.id, loan);
  } catch (e) {
    if (e instanceof LoanLimitError) notify(c.player, 'red', 'Finanzierung', e.message);
    h.sold = false;
    h.ownerCharacterId = 0;
    if (c.ownHouse === h.id) c.ownHouse = 0;
    throw e;
  } finally {
    houseBuying.delete(h.id);
  }
  housePurchased(c, h); // HOME2 14.12.2026: läuft eine Besichtigung dieses Hauses → Aufenthalt im eigenen Haus
  log.info(`Haus ${h.id} finanziert gekauft von Charakter ${c.characterId}: Anzahlung ${q.downPayment}, Kredit ${q.principal}, ${q.term} Raten à ${q.installment}`);
  notify(c.player, 'green', 'Haus', `Du hast das Haus finanziert gekauft! ${q.term} Raten à ${q.installment}$ werden im Payday abgebucht. Tipp: /kredit automatisch an schützt dich vor dem Verlust bei einer Hypothek.`);
}

/* ---------- Registrierung ---------- */
export function registerLoans(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  setImpoundHold((vehId) => isSeized('vehicle', vehId));
  setHouseLoanHooks({ mortgage: (houseId, c) => mortgageWindowInfo(houseId, c), windowInfo: (c) => financeInfo(c, 'house') });

  onClient('house_buyHouseFinanced', [arg.int(0, 1_000_000), arg.int(1, 100), arg.int(1, 1000)] as const, withChar(buyHouseFinanced));
  onClient('loan_repayVehicle', [], withChar((_p, c) => repayLoan(c, 'vehicle', null)), { requireExpectation: true });
  onClient('loan_repayHouse', [], withChar((_p, c) => repayLoan(c, 'house', null)), { requireExpectation: true });
  onClient('loan_toggleAutoRedeem', [], withChar(async (p, c) => {
    const l = openLoanOf(c.characterId, 'house');
    if (l) await setAutoRedeem(c, !l.autoRedeem);
    showLoans(p, c);
  }), { requireExpectation: true });

  const usage = 'Benutzung: /kredit · /kredit tilgen fahrzeug|haus [Betrag] · /kredit automatisch an|aus';
  command('/kredit', async ({ p, c, words }) => {
    const sub = (words[1] ?? '').toLowerCase();
    if (sub === '') return showLoans(p, c);
    if (sub === 'automatisch' || sub === 'auto') {
      const v = (words[2] ?? '').toLowerCase();
      if (v !== 'an' && v !== 'aus') return notify(p, 'yellow', 'Kredit', usage);
      return setAutoRedeem(c, v === 'an');
    }
    if (sub !== 'tilgen' && sub !== 'auslösen' && sub !== 'ausloesen') return notify(p, 'yellow', 'Kredit', usage);
    const kind = sub === 'tilgen' ? kindOfWord(words[2]) : 'house';
    if (!kind) return notify(p, 'yellow', 'Kredit', usage);
    let amount: number | null = null;
    const amountWord = sub === 'tilgen' ? words[3] : undefined;
    if (amountWord !== undefined) {
      amount = tryInt(amountWord);
      if (amount === null || amount < 1) return notify(p, 'red', 'Kredit', 'Ungültiger Betrag (ganze Dollar).');
    }
    await repayLoan(c, kind, amount);
  });

  command('/hypotheken', ({ p, words }) => {
    if (!can(p, R.hypotheken)) return;
    const id = words[1] !== undefined ? tryInt(words[1]) : null;
    showMortgagesAdmin(p, id);
  });
  command('/hypothekverlaengern', async ({ p, words }) => {
    if (!can(p, R.hypothekverlaengern)) return;
    const loanId = tryInt(words[1]);
    const days = tryInt(words[2]);
    if (loanId === null || days === null) return notify(p, 'yellow', 'Hypothek', 'Benutzung: /hypothekverlaengern <Kredit-ID> <Tage> <Grund>');
    await extendMortgage(p, loanId, days, joinFrom(words, 3));
  });

  every('loans', 60_000, () => loanMaintenance());

  hooks.characterLoaded.add('loans', async (p) => {
    const c = characterOf(p);
    if (c && isConnected(p)) await loginNotices(c);
  });
}
