import { roundMoney } from '../../shared/math';
import { cleanText } from '../../shared/validation';

/**
 * CRIME1 Auftragsbrett – reine Regeln ohne Datenbank/FiveM (testbar): Eingabeprüfung, Aufteilung der Belohnung,
 * Pseudonym-Erzeugung. Spezifikation: docs/specs/CRIME1-auftraege-einbruch.md.
 */

export const CONTRACT_TEXT = {
  titleMin: 3,
  titleMax: 60,
  descMin: 10,
  descMax: 600,
  messageMax: 300,
  reasonMin: 3,
  reasonMax: 255,
} as const;

export type ContractStatus = 'open' | 'disputed' | 'completed' | 'cancelled' | 'expired' | 'paid' | 'refunded' | 'removed';
export const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = {
  open: 'offen',
  disputed: 'Streitfall (Team entscheidet)',
  completed: 'erledigt – ausgezahlt',
  cancelled: 'zurückgezogen – erstattet',
  expired: 'abgelaufen – erstattet',
  paid: 'vom Team ausgezahlt',
  refunded: 'vom Team erstattet',
  removed: 'vom Team entfernt – erstattet',
};
export const isContractStatus = (v: string): v is ContractStatus => Object.prototype.hasOwnProperty.call(CONTRACT_STATUS_LABEL, v);

export type PaySource = 'bank' | 'cash';

export interface ContractLimits {
  minReward: number;
  maxReward: number;
  minHours: number;
  maxHours: number;
  maxTakers: number;
}

export interface ContractInput {
  title: string;
  description: string;
  reward: number;
  hours: number;
  maxTakers: number;
  source: PaySource;
}

/** Prüft die Eingaben des Auftraggebers; liefert bereinigte Werte oder einen Fehlertext */
export function validateContract(
  raw: { title: unknown; description: unknown; reward: unknown; hours: unknown; maxTakers: unknown; source: unknown },
  l: ContractLimits,
): ContractInput | string {
  const title = cleanText(raw.title, CONTRACT_TEXT.titleMax);
  if (title.length < CONTRACT_TEXT.titleMin) return `Titel: ${CONTRACT_TEXT.titleMin}–${CONTRACT_TEXT.titleMax} Zeichen.`;
  const description = cleanText(raw.description, CONTRACT_TEXT.descMax);
  if (description.length < CONTRACT_TEXT.descMin) return `Beschreibung: ${CONTRACT_TEXT.descMin}–${CONTRACT_TEXT.descMax} Zeichen.`;
  const rewardNum = Number(raw.reward);
  if (!Number.isFinite(rewardNum)) return 'Ungültige Belohnung.';
  const reward = roundMoney(rewardNum);
  const minR = Math.max(1, l.minReward);
  const maxR = Math.max(minR, l.maxReward);
  if (reward < minR || reward > maxR) return `Belohnung: ${minR.toLocaleString('de-DE')} – ${maxR.toLocaleString('de-DE')} $.`;
  const hours = Number(raw.hours);
  const minH = Math.max(1, l.minHours);
  const maxH = Math.max(minH, l.maxHours);
  if (!Number.isInteger(hours) || hours < minH || hours > maxH) return `Laufzeit: ${minH}–${maxH} Stunden.`;
  const maxTakers = Number(raw.maxTakers);
  const capT = Math.max(1, l.maxTakers);
  if (!Number.isInteger(maxTakers) || maxTakers < 1 || maxTakers > capT) return `Auftragnehmer: 1–${capT}.`;
  if (raw.source !== 'bank' && raw.source !== 'cash') return 'Bitte Zahlungsweg wählen (Konto oder bar).';
  return { title, description, reward, hours, maxTakers, source: raw.source };
}

/** Gebühr des Auftrags (kaufmännisch gerundet, nie mehr als die Belohnung) */
export function contractFee(reward: number, feePercent: number): number {
  const pct = Math.min(100, Math.max(0, feePercent));
  return Math.min(reward, Math.max(0, roundMoney((reward * pct) / 100)));
}

/**
 * Aufteilung bei Erledigung: Belohnung abzüglich Gebühr gleichmäßig auf die aktiven Auftragnehmer, je Person auf ganze
 * Dollar abgerundet – es entsteht nie mehr Geld, als treuhänderisch gehalten wird. Der Rundungsrest verfällt mit der
 * Gebühr (höchstens n−1 $).
 */
export function splitPayout(reward: number, feePercent: number, takers: number): { fee: number; each: number; rest: number } {
  if (takers < 1) return { fee: 0, each: 0, rest: reward };
  const fee = contractFee(reward, feePercent);
  const net = reward - fee;
  const each = Math.floor(net / takers);
  return { fee, each, rest: net - each * takers };
}

/** Netto je Auftragnehmer bei voller Besetzung (Anzeige im Brett) */
export function netPerTaker(reward: number, feePercent: number, maxTakers: number): number {
  return splitPayout(reward, feePercent, Math.max(1, maxTakers)).each;
}

/* ---------- Pseudonyme ---------- */
const ALIAS_FIRST = [
  'Stiller', 'Grauer', 'Schneller', 'Kalter', 'Dunkler', 'Leiser', 'Roter', 'Blauer', 'Schwarzer', 'Goldener', 'Alter', 'Junger',
  'Wilder', 'Müder', 'Kluger', 'Heller', 'Nächtlicher', 'Rostiger', 'Eiserner', 'Gläserner',
] as const;
const ALIAS_SECOND = [
  'Fuchs', 'Rabe', 'Wolf', 'Falke', 'Kater', 'Hai', 'Luchs', 'Dachs', 'Marder', 'Geier', 'Skorpion', 'Kojote', 'Mungo', 'Uhu',
  'Schakal', 'Hecht', 'Panther', 'Igel', 'Gecko', 'Waran',
] as const;

/** Zufälliges Pseudonym „Stiller Fuchs 42“ (Zufallsquelle injizierbar für Tests) */
export function randomAlias(random: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
  const num = 10 + Math.min(89, Math.floor(random() * 90));
  return `${pick(ALIAS_FIRST)} ${pick(ALIAS_SECOND)} ${num}`;
}
