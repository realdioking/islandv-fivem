import { arg } from '../../shared/validation';
import { roundMoney } from '../../shared/math';
import { characterOf, characters, type Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { HOURS_S, tunedSetting } from '../core/tuning';
import { houseAtDoor, houseById, resetHouseOccupancy, setHouseLoanHooks, type House } from '../housing/houses';
import { impoundVehicle, setImpoundHold } from '../vehicles/garage';
import { vehicleById } from '../vehicles/vehicle';
import { requestPayment, type PaymentType } from './payment';

/**
 * Finanzierung/Kredite für Autohaus und Immobilien (Betreiberwunsch 13.12.2026, neue Funktion – kein Bestand im
 * RageMP-Original). Tabellen `loans` und `loan_log` (Migration V050).
 *
 * Ablauf:
 * - Kauf: Beim Autohaus (vehicles/dealer.ts buyFinanced) und beim Hauskauf (buyHouseFinanced) wählt der Spieler
 *   Anzahlung (≥ Mindestanzahlung) und Laufzeit. Die Anzahlung läuft über die Zahlungsauswahl (Bar/Karte); Fahrzeug
 *   bzw. Hausbesitz, Kredit, Protokoll und die Anzahlung in `characters` werden in EINER DB-Transaktion geschrieben.
 * - Kreditbetrag = Kaufpreis − Anzahlung, Zinsen = Kreditbetrag × Zinssatz (gesamt, nicht je Payday),
 *   Rate = (Kreditbetrag + Zinsen) / Laufzeit (kaufmännisch gerundet; die letzte Rate ist der Rest).
 * - Höchstkredit = Visum (Charakter-Level) × Einstellung „Höchstkredit je Visumstufe“. Je Charakter höchstens ein
 *   offener Kredit je Art (Fahrzeug/Haus) – zusätzlich per UNIQUE-Schlüssel in der DB erzwungen.
 * - Payday (economy/payday.ts): Rate wird vom Bankkonto abgebucht, wenn gedeckt (Abrechnungszeile „Kreditrate …“);
 *   sonst Mahnung (Abrechnungszeile mit 0 $). Nach N ausgefallenen Raten IN FOLGE (Einstellung, Standard 3) wird
 *   gepfändet. Eine bezahlte Rate setzt den Zähler zurück. Ausgefallene Raten verlängern die Laufzeit (kein Aufschlag).
 * - Vorzeitige Tilgung: /kredit (Übersicht, Restschuld, vollständig tilgen) bzw. /kredit tilgen fahrzeug|haus [Betrag]
 *   für Teilbeträge. Die Restschuld enthält die vereinbarten Zinsen (kein Zinserlass bei vorzeitiger Tilgung).
 * - Während der Kredit offen ist, sind Fahrzeug/Haus nicht verkauf- oder übertragbar (Makler, Export-Händler,
 *   Verkauf an den Staat – Sperren in housing/broker.ts über hasOpenLoan).
 *
 * Festlegungen zur Pfändung (Betreiber bitte bestätigen):
 * - Fahrzeug: kommt in die Verwahrstelle (vorhandene Abschlepplogik, garage.ts impoundVehicle) und ist dort gesperrt,
 *   bis die gesamte Restschuld beglichen ist. Keine Rückgabe an den Händler – so bleiben Tuning, Kofferraum,
 *   Kennzeichen und Schlüssel erhalten (kein Datenverlust), und der Spieler kann es jederzeit auslösen. Nach der
 *   Begleichung gilt die normale Abholgebühr der Verwahrstelle.
 * - Haus: wird versiegelt – Tür zu, niemand kann auf-/abschließen (Bewohner können das Haus noch verlassen), Verkauf
 *   bleibt gesperrt. Ist die Restschuld nach Ablauf der Frist (Einstellung, Standard 7 Tage) nicht beglichen, fällt
 *   das Haus an den Staat zurück – wie beim bestehenden „Verkauf an den Staat“ über den Makler: Mieter und Schlüssel
 *   werden entfernt, Hauslager bleibt am Haus. Der Eigentümer erhält den Staatswert (Einstellung, Standard 50 % des
 *   Hauspreises wie broker.STATE_SHARE) abzüglich der Restschuld – ein Überschuss wird gutgeschrieben, ein Fehlbetrag
 *   erlassen – sowie angesparte Mieteinnahmen.
 */
const log = createLogger('loans');
const CATEGORY = 'Kredite';

export type LoanKind = 'vehicle' | 'house';
export type LoanStatus = 'active' | 'defaulted' | 'paid' | 'forfeited';

/** wählbare Laufzeiten (Paydays) */
export const LOAN_TERMS: readonly number[] = [10, 20, 40];
/** höchste Anzahlung in Prozent (darüber lohnt kein Kredit) */
export const MAX_DOWN_PERCENT = 90;
const KIND_LABEL: Record<LoanKind, string> = { vehicle: 'Fahrzeugkredit', house: 'Hauskredit' };

/* ---------- Einstellungen (/settings, Kategorie „Kredite“) ---------- */
export const S = {
  enabled: defineSetting({ key: 'loans.enabled', label: 'Finanzierung im Autohaus und beim Hauskauf anbieten', category: CATEGORY, type: 'bool', default: true }),
  minDownPercent: defineSetting({ key: 'loans.minDownPercent', label: 'Mindestanzahlung (%)', category: CATEGORY, type: 'int', default: 20, min: 1, max: MAX_DOWN_PERCENT }),
  interestPercent: defineSetting({ key: 'loans.interestPercent', label: 'Zinssatz gesamt auf den Kreditbetrag (%)', category: CATEGORY, type: 'number', default: 8, min: 0, max: 100, hint: 'einmalig über die ganze Laufzeit, nicht je Payday' }),
  maxPerLevel: defineSetting({ key: 'loans.maxPerLevel', label: 'Höchstkredit je Visumstufe ($)', category: CATEGORY, type: 'int', default: 25_000, min: 0, max: 100_000_000, hint: 'Höchstkredit = Visum × Wert' }),
  maxMissed: defineSetting({ key: 'loans.maxMissed', label: 'Pfändung nach ausgefallenen Raten in Folge', category: CATEGORY, type: 'int', default: 3, min: 1, max: 50 }),
  forfeitPayoutPercent: defineSetting({ key: 'loans.forfeitPayoutPercent', label: 'Haus-Rückfall: Staatswert in % des Hauspreises', category: CATEGORY, type: 'int', default: 50, min: 0, max: 100, hint: 'abzüglich Restschuld an den Eigentümer' }),
};
/** Frist zwischen Pfändung (Versiegelung) und Rückfall des Hauses an den Staat */
export const HOUSE_FORFEIT_MS = (() => {
  const s = tunedSetting('loans.houseForfeitHours', 'Kredite: Haus-Rückfall an den Staat nach Pfändung (s)', CATEGORY, HOURS_S, 7 * 24 * 3600, 180, { min: 1, max: 90 * 24 });
  return () => s() * 1000;
})();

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
  };
}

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
  forfeitAt: Date | null;
}
const open = new Map<number, Loan>();
/** laufende Buchungen je Kredit (Payday, Tilgung, Pfändung schließen sich aus) */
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
/** Ist dieses Fahrzeug/Haus gepfändet (Verwahrstelle gesperrt bzw. Haus versiegelt)? */
export const isSeized = (kind: LoanKind, assetId: number): boolean => loanForAsset(kind, assetId)?.status === 'defaulted';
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

/**
 * Legt den Kredit innerhalb der Kauf-Transaktion an und schreibt die (bereits im Speicher abgezogene) Anzahlung in
 * `characters`. Wirft bei Verstoß gegen die UNIQUE-Schlüssel (bereits offener Kredit) → Rollback, Erstattung.
 */
export async function createLoan(tx: Queryable, c: Character, kind: LoanKind, assetId: number, label: string, q: LoanQuote, paidWith: PaymentType): Promise<Loan> {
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
  };
  await logLoan(tx, l, 'open', q.downPayment, l.remaining, `${KIND_LABEL[kind]} ${label}: Preis ${q.price}$, Anzahlung ${q.downPayment}$ (${paidWith === 'cash' ? 'bar' : 'Karte'}), Kredit ${q.principal}$, Zinsen ${q.interest}$, ${q.term} Raten à ${q.installment}$`);
  await persistMoney(tx, c.characterId, paidWith === 'cash' ? 'moneyHand' : 'moneyBank', -q.downPayment);
  return l;
}

export const financeDescription = (what: string, q: LoanQuote) =>
  `Anzahlung ${what} – Kredit ${q.principal}$ + ${q.interest}$ Zinsen, ${q.term} Raten à ${q.installment}$ je Payday`;

/* ---------- Payday ---------- */
const nowDate = () => new Date();

/** Payday-Rate aller aktiven Kredite des Charakters (economy/payday.ts). Ohne Kredite keine DB-Abfrage. */
export async function chargeLoanInstallments(c: Character): Promise<void> {
  for (const l of openLoansOf(c.characterId)) {
    if (l.status !== 'active') continue;
    await withLoanLock(l.id, () => chargeOne(c, l)).catch((e) => log.error(`Kreditrate ${l.id} fehlgeschlagen`, e));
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
  notify(c.player, 'red', 'Kredit – Mahnung', `Deine Rate von ${amount}$ für ${l.label} konnte nicht abgebucht werden (Mahnung ${missed}/${max}). Nach ${max} ausgefallenen Raten wird gepfändet!`, 20);
}

/* ---------- Pfändung ---------- */
async function defaultLoan(l: Loan, c: Character | undefined): Promise<void> {
  const forfeitAt = l.kind === 'house' ? new Date(nowDate().getTime() + HOUSE_FORFEIT_MS()) : null;
  await db().transaction(async (tx) => {
    const res = await tx.execute("UPDATE `loans` SET `status` = 'defaulted', `defaulted_at` = NOW(), `forfeit_at` = ? WHERE `id` = ? AND `status` = 'active'", [forfeitAt, l.id]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr aktiv`);
    await logLoan(tx, l, 'default', 0, l.remaining, `Pfändung nach ${l.missedInRow} ausgefallenen Raten`);
  });
  l.status = 'defaulted';
  l.forfeitAt = forfeitAt;
  log.info(`Kredit ${l.id} (${l.kind} ${l.assetId}, Charakter ${l.characterId}) gepfändet, Restschuld ${l.remaining}`);
  if (l.kind === 'vehicle') {
    await seizeVehicle(l);
    if (c) notify(c.player, 'red', 'Kredit – Pfändung', `Dein Fahrzeug ${l.label} wurde gepfändet und steht gesperrt in der Verwahrstelle. Begleiche die Restschuld von ${l.remaining}$ mit /kredit.`, 30);
  } else {
    await sealHouse(l);
    if (c) notify(c.player, 'red', 'Kredit – Pfändung', `Dein Haus wurde gepfändet und versiegelt. Begleiche die Restschuld von ${l.remaining}$ bis ${forfeitAt!.toLocaleString('de-DE')} mit /kredit, sonst fällt es an den Staat.`, 30);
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

/** Haus versiegeln: Tür zu (auf-/abschließen sperrt houses.ts über isSeized) */
async function sealHouse(l: Loan): Promise<void> {
  const h = houseById(l.assetId);
  if (!h || h.ownerCharacterId !== l.characterId) return;
  h.open = false;
  await db().execute('UPDATE `house` SET `open` = 0 WHERE `id` = ?', [h.id]);
}

/** Rückfall eines versiegelten Hauses an den Staat nach Ablauf der Frist */
export async function forfeitHouse(l: Loan): Promise<void> {
  if (open.get(l.id) !== l || l.status !== 'defaulted' || l.kind !== 'house') return;
  const h = houseById(l.assetId);
  const owner = [...characters.values()].find((x) => x.characterId === l.characterId && x.loaded);
  const ownsIt = !!h && h.ownerCharacterId === l.characterId && h.sold;
  const value = ownsIt ? roundMoney((h!.price * S.forfeitPayoutPercent.get()) / 100) : 0;
  const income = ownsIt ? roundMoney(h!.income) : 0;
  const payout = roundMoney(Math.max(0, value - l.remaining) + income);
  await db().transaction(async (tx) => {
    const res = await tx.execute("UPDATE `loans` SET `status` = 'forfeited', `open_slot` = NULL, `closed_at` = NOW() WHERE `id` = ? AND `status` = 'defaulted'", [l.id]);
    if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: nicht mehr gepfändet`);
    if (ownsIt) {
      await tx.execute('UPDATE `house` SET `ownerCharacterID` = NULL, `ownerBusinessID` = NULL, `sold` = 0, `income` = 0 WHERE `id` = ? AND `ownerCharacterID` = ?', [h!.id, l.characterId]);
      await tx.execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?', [l.characterId, h!.id]);
      if (payout > 0) await persistMoney(tx, l.characterId, 'moneyBank', payout);
    }
    await logLoan(tx, l, 'forfeit', payout, 0, ownsIt ? `Haus ${h!.id} an den Staat: Staatswert ${value}$, Restschuld ${l.remaining}$ erlassen/verrechnet, Mieteinnahmen ${income}$, Auszahlung ${payout}$` : 'Haus nicht mehr im Besitz – Kredit geschlossen');
  });
  open.delete(l.id);
  log.info(`Kredit ${l.id}: Haus ${l.assetId} an den Staat zurückgefallen (Auszahlung ${payout})`);
  if (!ownsIt || !h) return;
  h.income = 0; // in der Auszahlung enthalten
  h.sold = false;
  h.ownerCharacterId = 0;
  h.ownerBusinessId = 0;
  if (owner) {
    if (owner.ownHouse === h.id) owner.ownHouse = 0;
    // Gutschrift im Speicher (DB ist in der Transaktion bereits angepasst)
    if (payout > 0) owner.bankTransaction(`Haus ${h.id} an den Staat zurückgefallen (Staatswert abzgl. Restschuld)`, payout);
    notify(owner.player, 'red', 'Kredit', `Dein gepfändetes Haus ist an den Staat zurückgefallen.${payout > 0 ? ` Dir wurden ${payout}$ gutgeschrieben.` : ''}`, 30);
  }
  await resetHouseOccupancy(h, undefined, true).catch((e) => log.error(`Haus ${h.id}: Aufräumen beim Rückfall fehlgeschlagen`, e));
}

/** Minütlich: gepfändete Fahrzeuge nachträglich verwahren, abgelaufene Häuser zurückfallen lassen */
export async function loanMaintenance(now = nowDate()): Promise<void> {
  for (const l of [...open.values()]) {
    if (l.status !== 'defaulted') continue;
    if (l.kind === 'vehicle' && !l.seized) await withLoanLock(l.id, () => seizeVehicle(l)).catch((e) => log.error(`Pfändung Fahrzeug ${l.assetId}`, e));
    if (l.kind === 'house' && l.forfeitAt && l.forfeitAt.getTime() <= now.getTime()) {
      await withLoanLock(l.id, () => forfeitHouse(l)).catch((e) => log.error(`Rückfall Haus ${l.assetId}`, e));
    }
  }
}

/* ---------- Tilgung ---------- */
/** Vorzeitige Tilgung vom Bankkonto; amount = null → gesamte Restschuld. Gepfändete Kredite nur vollständig. */
export async function repayLoan(c: Character, kind: LoanKind, amount: number | null): Promise<void> {
  const p = c.player;
  const l = openLoanOf(c.characterId, kind);
  if (!l) return notify(p, 'red', 'Kredit', `Du hast keinen offenen ${KIND_LABEL[kind]}.`);
  const res = await withLoanLock(l.id, () => repayLocked(c, l, amount));
  if (res === undefined) notify(p, 'red', 'Kredit', 'Der Kredit wird gerade gebucht – versuche es gleich erneut.');
}

async function repayLocked(c: Character, l: Loan, wanted: number | null): Promise<true> {
  const p = c.player;
  if (open.get(l.id) !== l) return true;
  if (wanted !== null && (!Number.isFinite(wanted) || wanted < 1)) {
    notify(p, 'red', 'Kredit', 'Ungültiger Betrag.');
    return true;
  }
  const amount = roundMoney(Math.min(wanted ?? l.remaining, l.remaining));
  if (l.status === 'defaulted' && amount < l.remaining) {
    notify(p, 'red', 'Kredit', `Der Kredit ist gepfändet – nur die vollständige Tilgung (${l.remaining}$) hebt die Sperre auf.`);
    return true;
  }
  if (c.moneyBank < amount) {
    notify(p, 'red', 'Kredit', `Du hast nicht genug Geld auf der Bank (${amount}$ nötig).`);
    return true;
  }
  const remaining = roundMoney(l.remaining - amount);
  const done = remaining <= 0;
  const wasDefaulted = l.status === 'defaulted';
  const title = `${done ? 'Kredit getilgt' : 'Sondertilgung'}: ${l.label}`;
  c.bankTransaction(title, -amount);
  try {
    await db().transaction(async (tx) => {
      const res = await tx.execute(
        'UPDATE `loans` SET `remaining` = ?, `last_payment_at` = NOW(), `status` = ?, `open_slot` = ?, `closed_at` = IF(? = 1, NOW(), NULL) WHERE `id` = ? AND `status` = ? AND `remaining` = ?',
        [Math.max(0, remaining), done ? 'paid' : l.status, done ? null : 1, done ? 1 : 0, l.id, l.status, l.remaining],
      );
      if (res.affectedRows !== 1) throw new Error(`Kredit ${l.id}: Stand hat sich geändert`);
      await logLoan(tx, l, done ? 'paid' : 'repay', amount, Math.max(0, remaining), done ? 'vorzeitig vollständig getilgt' : 'Sondertilgung');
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
  let extra = '';
  if (wasDefaulted && l.kind === 'vehicle') extra = ' Die Sperre in der Verwahrstelle ist aufgehoben.';
  if (wasDefaulted && l.kind === 'house') extra = ' Das Siegel ist entfernt – du kannst dein Haus wieder aufschließen.';
  notify(p, 'green', 'Kredit', `Dein ${KIND_LABEL[l.kind]} für ${l.label} ist vollständig getilgt (${amount}$).${extra}`);
  log.info(`Kredit ${l.id} vorzeitig getilgt (${amount}) von Charakter ${c.characterId}`);
  return true;
}

/* ---------- Übersicht /kredit ---------- */
const statusText = (l: Loan) => (l.status === 'defaulted' ? 'GEPFÄNDET' : `Mahnungen ${l.missedInRow}/${S.maxMissed.get()}`);
const REPAY_EVENT: Record<LoanKind, string> = { vehicle: 'loan_repayVehicle', house: 'loan_repayHouse' };

export function showLoans(p: IvPlayer, c: Character): void {
  const list = openLoansOf(c.characterId);
  if (list.length === 0) return notify(p, 'yellow', 'Kredit', 'Du hast keine offenen Kredite.');
  const options: { id: number; title: string; description: string; function: string }[] = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  for (const l of list) {
    const left = l.installment > 0 ? Math.ceil(l.remaining / l.installment) : 0;
    let description = `Restschuld ${l.remaining}$ von ${l.totalDue}$ · Rate ${l.installment}$ je Payday · noch ${left} Raten · ${statusText(l)}`;
    if (l.status === 'defaulted' && l.kind === 'house' && l.forfeitAt) description += ` · Rückfall an den Staat ab ${l.forfeitAt.toLocaleString('de-DE')}`;
    options.push({ id: l.id, title: `${KIND_LABEL[l.kind]}: ${l.label}`, description, function: 'nativeUI_close' });
    options.push({ id: l.id, title: `${KIND_LABEL[l.kind]} vollständig tilgen`, description: `${l.remaining}$ vom Bankkonto abbuchen`, function: REPAY_EVENT[l.kind] });
    expectCallback(p, REPAY_EVENT[l.kind], 10 * 60_000);
  }
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({ windowTitle: 'Kredite', options }));
  p.triggerEvent('mouse_set', true);
}

function kindOfWord(w: string | undefined): LoanKind | null {
  const s = (w ?? '').toLowerCase();
  if (['fahrzeug', 'auto', 'vehicle', 'fz'].includes(s)) return 'vehicle';
  if (['haus', 'house', 'immobilie'].includes(s)) return 'house';
  return null;
}

/* ---------- Hauskauf mit Finanzierung ---------- */
/** laufende Hauskäufe je Haus (zwischen Zahlung und Transaktion) */
const houseBuying = new Set<number>();

export function buyHouseFinanced(p: IvPlayer, c: Character, houseId: number, downPercent: number, term: number): void {
  const h = houseAtDoor(p, houseId);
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
  if ('error' in again || again.quote.downPayment !== q.downPayment || again.quote.totalDue !== q.totalDue) throw new Error('Konditionen haben sich geändert');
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
    h.sold = false;
    h.ownerCharacterId = 0;
    if (c.ownHouse === h.id) c.ownHouse = 0;
    throw e;
  } finally {
    houseBuying.delete(h.id);
  }
  log.info(`Haus ${h.id} finanziert gekauft von Charakter ${c.characterId}: Anzahlung ${q.downPayment}, Kredit ${q.principal}, ${q.term} Raten à ${q.installment}`);
  notify(c.player, 'green', 'Haus', `Du hast das Haus finanziert gekauft! ${q.term} Raten à ${q.installment}$ werden im Payday abgebucht.`);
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
  setHouseLoanHooks({ sealed: (houseId) => isSeized('house', houseId), windowInfo: (c) => financeInfo(c, 'house') });

  onClient('house_buyHouseFinanced', [arg.int(0, 1_000_000), arg.int(1, 100), arg.int(1, 1000)] as const, withChar(buyHouseFinanced));
  onClient('loan_repayVehicle', [], withChar((_p, c) => repayLoan(c, 'vehicle', null)), { requireExpectation: true });
  onClient('loan_repayHouse', [], withChar((_p, c) => repayLoan(c, 'house', null)), { requireExpectation: true });

  command('/kredit', async ({ p, c, words }) => {
    const sub = (words[1] ?? '').toLowerCase();
    if (sub === '') return showLoans(p, c);
    if (sub !== 'tilgen') return notify(p, 'yellow', 'Kredit', 'Benutzung: /kredit · /kredit tilgen fahrzeug|haus [Betrag]');
    const kind = kindOfWord(words[2]);
    if (!kind) return notify(p, 'yellow', 'Kredit', 'Benutzung: /kredit tilgen fahrzeug|haus [Betrag]');
    let amount: number | null = null;
    if (words[3] !== undefined) {
      amount = tryInt(words[3]);
      if (amount === null || amount < 1) return notify(p, 'red', 'Kredit', 'Ungültiger Betrag (ganze Dollar).');
    }
    await repayLoan(c, kind, amount);
  });

  every('loans', 60_000, () => loanMaintenance());

  hooks.characterLoaded.add('loans', (p) => {
    const c = characterOf(p);
    if (!c || !isConnected(p)) return;
    for (const l of openLoansOf(c.characterId)) {
      if (l.status === 'defaulted') notify(p, 'red', 'Kredit – Pfändung', `${KIND_LABEL[l.kind]} ${l.label} ist gepfändet. Restschuld ${l.remaining}$ – siehe /kredit.`, 20);
      else if (l.missedInRow > 0) notify(p, 'yellow', 'Kredit – Mahnung', `${KIND_LABEL[l.kind]} ${l.label}: ${l.missedInRow} ausgefallene Rate(n). Sorge für Deckung auf dem Bankkonto.`, 20);
    }
  });
}
