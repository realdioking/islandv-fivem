import { randomInt } from 'node:crypto';
import { arg } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { characterOf, characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { logMoney } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { every } from '../core/timers';
import { quickTest, tune } from '../core/tuning';
import { reachable } from '../phone/data';
import { announceColor } from '../admin/commands/shared';
import { requestPayment } from './payment';
import { trackAchievement } from '../character/achievements';

/**
 * Staatslotterie als Geldsenke (neu 13.12.2026, Betreiberfreigabe).
 *
 * - Lose kaufen: im Rathaus (Menü „Staatslotterie“, world/cityhall.ts; Bar oder Karte über die Zahlungsauswahl) und in
 *   der Handy-App „Lotto“ (nur vom Bankkonto, Handy nötig, kein Flugmodus). Stand per /lotto.
 * - Lospreis, Höchstzahl je Charakter und Ziehung, Jackpot-Anteil, Gewinnchance und Ziehungstermin sind Einstellungen
 *   (/settings, Kategorie „Staatslotterie“). Schnellmodus (islandv_quicktest): Ziehung alle 10 Minuten.
 *
 * Betreiberwunsch 13.12.2026 („Lotto ziehung einmal am tag um 20 Uhr … ein los für 50k … ab 19 uhr im 15 minuten takt
 * erinnern … ohne veröffentlichen vom namen“):
 * - Ziehung täglich 20:00 Serverzeit (Einstellung „Ziehung: Tag“ = Täglich; die Wochentage bleiben wählbar).
 * - Lospreis 50.000 $, höchstens 1 Los je Charakter und Ziehung („ein los“; ein Los = eine Gewinnchance je Person,
 *   kein Aufkaufen der Gewinnwahrscheinlichkeit durch reiche Charaktere). Beides bleibt über /settings änderbar.
 * - Erinnerungen: ab 60 Minuten vor der Ziehung alle 15 Minuten (19:00, 19:15, 19:30, 19:45) eine gelbe Ankündigung
 *   (announceAll mit der /announce-Farbe „yellow“) an alle Spieler mit Jackpot und Kaufort. Vorlauf, Takt und An/Aus
 *   sind Einstellungen. Geprüft im vorhandenen 30-s-Takt (kein Dauer-Tick); nach einem Neustart wird nur eine gerade
 *   fällige Erinnerung (höchstens 90 s alt) gesendet, verpasste werden nicht nachgeholt.
 * - Ziehung: gelbe Ankündigung OHNE Gewinnernamen (auch in „Zuletzt“ der App und bei /lotto). Der Gewinner bekommt
 *   eine persönliche Meldung und – mit Handy ohne Flugmodus – eine Handy-Nachricht; war er offline, beim nächsten
 *   Einloggen (Spalte `winner_notified`, Migration V061).
 * - Umstellung: Eine beim Start noch offene Ziehung mit späterem Termin (bisher Sonntag) wird auf den nächsten
 *   Tagestermin vorgezogen; ihre Lose bleiben gültig und werden dort mitgezogen (bezahlt, Jackpot-Anteil bereits im
 *   Topf – Erstatten hieße, den Jackpot wieder zu kürzen). Ein überfälliger Termin wird wie bisher nachgeholt.
 * - Geldsenke: Vom Lospreis geht der Jackpot-Anteil (Standard 50 %) in den Jackpot, der Rest verschwindet.
 * - Ziehung: Mit der Gewinnchance (Standard 25 %) wird unter allen Losen der Ziehung eines gleichverteilt gezogen
 *   (node:crypto randomInt); sein Besitzer gewinnt den ganzen Jackpot. Sonst wird der Jackpot übertragen.
 *
 * Konsistenz:
 * - Kauf: Das Geld wird zuerst abgebucht, dann werden die Lose in einer Transaktion gespeichert (Ziehungszeile mit
 *   FOR UPDATE gesperrt, Höchstzahl in der Transaktion geprüft). Scheitert das Speichern, wird das Geld zurückgebucht
 *   (Rathaus: payment.ts erstattet bei Fehler der Fortsetzung; Handy: hier).
 * - Ziehung: Status open → drawn, Gutschrift auf das Bankkonto (`characters.moneyBank`, auch offline) und Anlegen der
 *   Folgeziehung mit Übertrag laufen in EINER Transaktion. Jeder Termin hat einen eindeutigen `draw_key`; eine gezogene
 *   Ziehung wird nach einem Neustart nicht erneut gezogen. Ein beim Start überfälliger Termin wird nachgeholt.
 * - Online-Gewinner: Zusätzlich zur DB-Gutschrift wird das geladene Konto erhöht (das Charakter-Speichern schreibt den
 *   Kontostand absolut, sonst ginge der Gewinn beim nächsten Speichern verloren).
 *   Bekannte Grenze: Loggt sich der Gewinner genau während der Ziehungstransaktion ein oder aus (Millisekunden), ist nicht
 *   feststellbar, ob sein geladener Stand die Gutschrift enthält – das wird als Warnung mit Betrag protokolliert.
 */
const log = createLogger('lottery');
const CATEGORY = 'Staatslotterie';
const HEADER = 'Staatslotterie';

// Betreiberwunsch 13.12.2026: 50.000 $ je Los (bisher 500 $), ein Los je Charakter und Ziehung (bisher 10)
const S_PRICE = defineSetting({ key: 'lottery.ticketPrice', label: 'Lospreis ($)', category: CATEGORY, type: 'int', default: 50_000, min: 1, max: 10_000_000 });
const S_MAX = defineSetting({ key: 'lottery.maxTickets', label: 'Lose je Charakter und Ziehung (max.)', category: CATEGORY, type: 'int', default: 1, min: 1, max: 100 });
const S_SHARE = defineSetting({
  key: 'lottery.jackpotShare',
  label: 'Jackpot-Anteil der Loseinnahmen (%)',
  category: CATEGORY,
  hint: 'Rest verschwindet (Geldsenke)',
  type: 'int',
  default: 50,
  min: 0,
  max: 100,
});
const S_CHANCE = defineSetting({
  key: 'lottery.winChance',
  label: 'Gewinnchance je Ziehung (%)',
  category: CATEGORY,
  hint: 'Wahrscheinlichkeit, dass überhaupt ein Los gewinnt; sonst wird der Jackpot übertragen',
  type: 'int',
  default: 25,
  min: 1,
  max: 100,
});
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'] as const;
/** Wert der Einstellung „Ziehung: Tag“ für eine tägliche Ziehung (Standard seit 13.12.2026; vorher Sonntag = '0') */
export const DAILY = 'daily';
const S_WEEKDAY = defineSetting({
  key: 'lottery.drawWeekday',
  label: 'Ziehung: Tag',
  category: CATEGORY,
  hint: 'Täglich oder ein Wochentag; Serverzeit; gilt sofort für die laufende Ziehung',
  type: 'choice',
  default: DAILY,
  choices: [[DAILY, 'Täglich'] as const, ...WEEKDAYS.map((name, i) => [String(i), name] as const)],
});
const S_HOUR = defineSetting({ key: 'lottery.drawHour', label: 'Ziehung: Stunde', category: CATEGORY, hint: 'Serverzeit', type: 'int', default: 20, min: 0, max: 23 });
const S_MINUTE = defineSetting({ key: 'lottery.drawMinute', label: 'Ziehung: Minute', category: CATEGORY, type: 'int', default: 0, min: 0, max: 59 });
// Erinnerungen vor der Ziehung (Betreiberwunsch 13.12.2026: ab 19 Uhr alle 15 Minuten, gelb)
const S_REMIND = defineSetting({ key: 'lottery.reminderEnabled', label: 'Erinnerungen vor der Ziehung', category: CATEGORY, hint: 'gelbe Ankündigung an alle Spieler', type: 'bool', default: true });
const S_REMIND_LEAD = defineSetting({
  key: 'lottery.reminderLeadMinutes',
  label: 'Erinnerungen: Beginn vor der Ziehung (Minuten)',
  category: CATEGORY,
  hint: '60 = ab 19:00 bei Ziehung um 20:00',
  type: 'int',
  default: 60,
  min: 1,
  max: 720,
});
const S_REMIND_STEP = defineSetting({ key: 'lottery.reminderIntervalMinutes', label: 'Erinnerungen: Abstand (Minuten)', category: CATEGORY, type: 'int', default: 15, min: 1, max: 240 });
const S_ANNOUNCE_S = defineSetting({ key: 'lottery.announceSeconds', label: 'Anzeigedauer der Ankündigungen (Sekunden)', category: CATEGORY, type: 'int', default: 20, min: 3, max: 120 });
const YELLOW = announceColor('yellow');

/** Schnellmodus: Ziehung alle 10 Minuten (Liste beim Start: Minuten zwischen zwei Ziehungen) */
const QUICK_INTERVAL_MIN = 10;
tune('Staatslotterie: Abstand der Ziehungen (min)', 24 * 60, QUICK_INTERVAL_MIN);
/** Schnellmodus: Erinnerungen ab 6 Minuten vor der Ziehung alle 2 Minuten */
const QUICK_REMIND_LEAD_MIN = 6;
const QUICK_REMIND_STEP_MIN = 2;
tune('Staatslotterie: Erinnerungen ab … vor der Ziehung (min)', 60, QUICK_REMIND_LEAD_MIN);
tune('Staatslotterie: Abstand der Erinnerungen (min)', 15, QUICK_REMIND_STEP_MIN);
const CHECK_MS = 30_000;
/** Eine Erinnerung gilt bis 90 s nach ihrem Zeitpunkt als fällig (Prüftakt 30 s; nach Neustart kein Nachholen) */
const REMIND_GRACE_MS = 90_000;

export const ticketPrice = (): number => S_PRICE.get();
export const maxTickets = (): number => S_MAX.get();

/* ---------- Termin ---------- */

/** Nächster Ziehungstermin strikt nach `after` (Serverzeit) */
export function nextDrawTime(after: Date): Date {
  if (quickTest()) {
    const d = new Date(after.getTime());
    d.setSeconds(0, 0);
    d.setMinutes(Math.floor(d.getMinutes() / QUICK_INTERVAL_MIN) * QUICK_INTERVAL_MIN + QUICK_INTERVAL_MIN);
    return d;
  }
  const day = S_WEEKDAY.get();
  const d = new Date(after.getFullYear(), after.getMonth(), after.getDate(), S_HOUR.get(), S_MINUTE.get(), 0, 0);
  if (day === DAILY) {
    // setDate statt +24 h: bleibt bei der Sommer-/Winterzeitumstellung auf derselben Uhrzeit
    if (d.getTime() <= after.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }
  const weekday = Number(day);
  d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7));
  if (d.getTime() <= after.getTime()) d.setDate(d.getDate() + 7);
  return d;
}

/** Lesbarer Ziehungsrhythmus für App, Rathaus und /lotto */
export function scheduleText(): string {
  if (quickTest()) return `alle ${QUICK_INTERVAL_MIN} Minuten (Testmodus)`;
  const time = `${String(S_HOUR.get()).padStart(2, '0')}:${String(S_MINUTE.get()).padStart(2, '0')} Uhr`;
  const day = S_WEEKDAY.get();
  return day === DAILY ? `täglich um ${time}` : `${(WEEKDAYS[Number(day)] ?? 'Sonntag').toLowerCase()}s um ${time}`;
}
/** Eindeutiger Schlüssel eines Termins („YYYY-MM-DD HH:MM“) */
export const drawKey = (d: Date): string => toDbDateTime(d).slice(0, 16);

const dollars = (n: number): string => `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} $`;
const when = (d: Date): string => formatGermanDateTime(d).slice(0, 16);

/* ---------- Zustand ---------- */

interface OpenDraw {
  id: number;
  scheduledAt: Date;
  jackpot: number;
  ticketsSold: number;
}
let open: OpenDraw | null = null;
let drawing = false;
let lastResult = '';
/** zuletzt gesendete Erinnerung („Ziehungs-ID:Taktzeitpunkt“), damit jede höchstens einmal kommt */
let lastReminder = '';
const buying = new Set<number>();

const characterById = (id: number) => [...characters.values()].find((c) => c.characterId === id);

export class LotteryError extends Error {
  constructor(readonly reason: 'unavailable' | 'closed' | 'limit', message: string) {
    super(message);
  }
}

/** Für Tests */
export function lotteryState(): { open: OpenDraw | null; drawing: boolean; lastResult: string } {
  return { open: open && { ...open }, drawing, lastResult };
}
export function resetLottery(): void {
  open = null;
  drawing = false;
  lastResult = '';
  lastReminder = '';
  buying.clear();
}

/** Öffentliches Ergebnis – ohne Gewinnernamen (Betreiberwunsch 13.12.2026) */
function resultText(r: { payout: number; won: boolean; carried: number; ticketsSold: number; scheduledAt: Date }): string {
  if (r.won) return `Ziehung vom ${when(r.scheduledAt)}: Jackpot von ${dollars(r.payout)} gewonnen.`;
  if (r.ticketsSold === 0) return `Ziehung vom ${when(r.scheduledAt)}: keine Lose verkauft.`;
  return `Ziehung vom ${when(r.scheduledAt)}: kein Gewinner, ${dollars(r.carried)} übertragen.`;
}

/** Gelbe Ankündigung an alle Spieler */
const announceYellow = (text: string) => announceAll(HEADER, text, YELLOW, S_ANNOUNCE_S.get());
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Handy-Nachricht (Dynamic Island + SMS-Ton) wie bei der Hypothek (loans.ts), nur mit Handy ohne Flugmodus */
function phoneNotice(c: Character, text: string): void {
  if (!reachable(c)) return;
  c.player.triggerEvent('smartphone_insertNewText', HEADER, text, -1);
  c.player.triggerEvent('sound_play', 'sms', 30, false);
}

/** Persönliche Gewinnmeldung (Meldung + Handy-Nachricht) */
function tellWinner(c: Character, payout: number, scheduledAt: Date): void {
  notify(c.player, 'green', HEADER, `Glückwunsch! Du hast den Jackpot von ${dollars(payout)} gewonnen – er wurde auf dein Bankkonto überwiesen.`, 30);
  phoneNotice(c, `Glückwunsch! Ihr Los der Ziehung vom ${when(scheduledAt)} hat den Jackpot von ${dollars(payout)} gewonnen. Der Betrag wurde Ihrem Bankkonto gutgeschrieben.`);
}

/** Laufende Ziehung laden bzw. anlegen; beim Start und in Tests */
export async function loadLottery(q: Queryable = db()): Promise<void> {
  const select = () =>
    q.query<{ id: unknown; scheduled_at: unknown; jackpot: unknown; tickets_sold: unknown }>(
      "SELECT `id`, `scheduled_at`, `jackpot`, `tickets_sold` FROM `lottery_draws` WHERE `status` = 'open' ORDER BY `scheduled_at` ASC, `id` ASC LIMIT 1",
    );
  let [row] = await select();
  if (!row) {
    // Erste Ziehung überhaupt (oder die offene Zeile wurde von Hand gelöscht): Übertrag der letzten Ziehung übernehmen
    const [last] = await q.query<{ carried_over: unknown }>("SELECT `carried_over` FROM `lottery_draws` WHERE `status` = 'drawn' ORDER BY `id` DESC LIMIT 1");
    const carry = roundMoney(Number(last?.carried_over ?? 0)) || 0;
    const at = nextDrawTime(new Date());
    await q.execute('INSERT IGNORE INTO `lottery_draws` (`draw_key`, `scheduled_at`, `jackpot`, `carried_in`) VALUES (?, ?, ?, ?)', [drawKey(at), toDbDateTime(at), carry, carry]);
    [row] = await select();
  }
  if (!row) throw new Error('Staatslotterie: keine offene Ziehung anlegbar');
  open = {
    id: Number(row.id),
    scheduledAt: parseDbDate(row.scheduled_at) ?? nextDrawTime(new Date()),
    jackpot: Number(row.jackpot) || 0,
    ticketsSold: Number(row.tickets_sold) || 0,
  };
  const [last] = await q.query<{ scheduled_at: unknown; payout: unknown; winner_character_id: unknown; carried_over: unknown; tickets_sold: unknown }>(
    "SELECT `scheduled_at`, `payout`, `winner_character_id`, `carried_over`, `tickets_sold` FROM `lottery_draws` WHERE `status` = 'drawn' ORDER BY `id` DESC LIMIT 1",
  );
  if (last) {
    lastResult = resultText({
      payout: Number(last.payout) || 0,
      won: last.winner_character_id !== null && last.winner_character_id !== undefined,
      carried: Number(last.carried_over) || 0,
      ticketsSold: Number(last.tickets_sold) || 0,
      scheduledAt: parseDbDate(last.scheduled_at) ?? new Date(),
    });
  }
  // Termin an den aktuellen Rhythmus anpassen: Schnellmodus (10-Minuten-Raster) und Umstellung wöchentlich → täglich
  // (13.12.2026) bzw. bei ausgeschaltetem Server geänderte Termin-Einstellungen. Ein überfälliger Termin bleibt
  // stehen und wird vom Timer nachgeholt; die Lose der Ziehung bleiben in jedem Fall an ihr hängen.
  const now = new Date();
  const target = nextDrawTime(now);
  if (open.scheduledAt.getTime() > now.getTime() && open.scheduledAt.getTime() !== target.getTime()) await reschedule(target, q);
  log.info(`Staatslotterie: Ziehung #${open.id} am ${when(open.scheduledAt)}, Jackpot ${dollars(open.jackpot)}, ${open.ticketsSold} Lose`);
}

/** Termin der laufenden Ziehung verschieben (Einstellungsänderung, Schnellmodus) */
export async function reschedule(target: Date, q: Queryable = db()): Promise<boolean> {
  const d = open;
  if (!d || drawing || d.scheduledAt.getTime() === target.getTime()) return false;
  try {
    const res = await q.execute("UPDATE `lottery_draws` SET `scheduled_at` = ?, `draw_key` = ? WHERE `id` = ? AND `status` = 'open'", [toDbDateTime(target), drawKey(target), d.id]);
    if (res.affectedRows === 0) return false;
  } catch (e) {
    log.error(`Ziehung #${d.id} konnte nicht auf ${drawKey(target)} verschoben werden`, e);
    return false;
  }
  if (open === d) d.scheduledAt = target;
  log.info(`Staatslotterie: Ziehung #${d.id} verschoben auf ${when(target)}`);
  return true;
}

/* ---------- Kauf ---------- */

async function ownTickets(characterId: number, drawId: number, q: Queryable = db()): Promise<number> {
  const [r] = await q.query<{ n: unknown }>('SELECT COUNT(*) AS `n` FROM `lottery_tickets` WHERE `draw_id` = ? AND `character_id` = ?', [drawId, characterId]);
  return Number(r?.n ?? 0) || 0;
}

/** Vorprüfung vor der Zahlung; liefert den Fehlertext oder null */
export async function purchaseProblem(c: Character, count: number): Promise<string | null> {
  const d = open;
  if (!d) return 'Die Staatslotterie ist gerade nicht verfügbar.';
  if (drawing || Date.now() >= d.scheduledAt.getTime()) return 'Die Ziehung läuft gerade – bitte versuche es gleich noch einmal.';
  const max = maxTickets();
  const owned = await ownTickets(c.characterId, d.id);
  if (owned + count > max)
    return owned >= max
      ? `Du hast bereits ${ticketsText(owned)} für diese Ziehung (höchstens ${ticketsText(max)} je Person).`
      : `Du kannst für diese Ziehung nur noch ${ticketsText(max - owned)} kaufen.`;
  return null;
}

/**
 * Lose speichern (nach der Abbuchung). Wirft LotteryError (Ziehung geschlossen, Höchstzahl) oder DB-Fehler – der
 * Aufrufer bucht dann zurück. Liefert die Zahl eigener Lose dieser Ziehung.
 */
export async function storeTickets(c: Character, count: number, unitPrice: number, channel: 'cityhall' | 'phone'): Promise<number> {
  const d = open;
  if (!d) throw new LotteryError('unavailable', 'Die Staatslotterie ist gerade nicht verfügbar.');
  if (drawing || Date.now() >= d.scheduledAt.getTime()) throw new LotteryError('closed', 'Die Ziehung läuft gerade – bitte versuche es gleich noch einmal.');
  const max = maxTickets();
  const total = roundMoney(unitPrice * count);
  const toJackpot = roundMoney((total * S_SHARE.get()) / 100);
  const result = await db().transaction(async (tx) => {
    const [row] = await tx.query<{ status: unknown; jackpot: unknown }>('SELECT `status`, `jackpot` FROM `lottery_draws` WHERE `id` = ? FOR UPDATE', [d.id]);
    if (!row || String(row.status) !== 'open') throw new LotteryError('closed', 'Die Ziehung läuft gerade – bitte versuche es gleich noch einmal.');
    const owned = await ownTickets(c.characterId, d.id, tx);
    if (owned + count > max) throw new LotteryError('limit', `Du kannst für diese Ziehung höchstens ${max} Lose haben (du hast ${owned}).`);
    const values: (number | string)[] = [];
    for (let i = 0; i < count; i++) values.push(d.id, c.characterId, unitPrice, channel);
    await tx.execute(`INSERT INTO \`lottery_tickets\` (\`draw_id\`, \`character_id\`, \`price\`, \`channel\`) VALUES ${Array(count).fill('(?, ?, ?, ?)').join(', ')}`, values);
    await tx.execute('UPDATE `lottery_draws` SET `tickets_sold` = `tickets_sold` + ?, `revenue` = `revenue` + ?, `jackpot` = `jackpot` + ? WHERE `id` = ?', [count, total, toJackpot, d.id]);
    return { owned: owned + count, jackpot: (Number(row.jackpot) || 0) + toJackpot };
  });
  if (open === d) {
    d.jackpot = result.jackpot;
    d.ticketsSold += count;
  }
  log.info(`${c.fullName} (#${c.characterId}) kaufte ${count} Los(e) für ${dollars(total)} (${channel}), Ziehung #${d.id}, davon ${dollars(toJackpot)} in den Jackpot`);
  trackAchievement(c, 'lotteryTickets', count); // Erfolge: gekaufte Lose (13.12.2026)
  return result.owned;
}

const validCount = (count: number) => Number.isInteger(count) && count >= 1 && count <= maxTickets();
const ticketsText = (n: number) => (n === 1 ? '1 Los' : `${n} Lose`);

/** Rathaus: Zahlungsauswahl (Bar/Karte), danach Lose speichern; Fehler → payment.ts erstattet */
export async function buyAtCityhall(c: Character, count: number): Promise<void> {
  const p = c.player;
  if (!validCount(count)) return;
  const problem = await purchaseProblem(c, count);
  if (problem) {
    notify(p, 'red', HEADER, problem);
    return;
  }
  const unit = ticketPrice();
  requestPayment(c, HEADER, `${ticketsText(count)} der Staatslotterie`, roundMoney(unit * count), async (payer) => {
    try {
      const owned = await storeTickets(payer, count, unit, 'cityhall');
      notify(payer.player, 'green', HEADER, `Du hast ${ticketsText(count)} gekauft (jetzt ${owned}/${maxTickets()}). Ziehung: ${when(open!.scheduledAt)}. Viel Glück!`);
    } catch (e) {
      if (e instanceof LotteryError) notify(payer.player, 'red', HEADER, e.message);
      throw e;
    }
  });
}

/** Handy-App: Abbuchung vom Bankkonto, bei Fehler Rückbuchung */
export async function buyByPhone(c: Character, count: number): Promise<boolean> {
  const p = c.player;
  if (!reachable(c) || !validCount(count) || buying.has(c.characterId)) return false;
  buying.add(c.characterId);
  try {
    const problem = await purchaseProblem(c, count);
    if (problem) {
      notify(p, 'red', HEADER, problem);
      return false;
    }
    const unit = ticketPrice();
    const total = roundMoney(unit * count);
    if (c.moneyBank < total) {
      notify(p, 'red', HEADER, 'Du hast nicht genug Geld auf der Bank!');
      return false;
    }
    c.bankTransaction(`Staatslotterie: ${ticketsText(count)}`, -total);
    try {
      const owned = await storeTickets(c, count, unit, 'phone');
      notify(p, 'green', HEADER, `Du hast ${ticketsText(count)} für ${dollars(total)} gekauft (jetzt ${owned}/${maxTickets()}). Viel Glück!`);
      return true;
    } catch (e) {
      c.bankTransaction(`Erstattung: Staatslotterie ${ticketsText(count)}`, total);
      if (e instanceof LotteryError) notify(p, 'red', HEADER, `${e.message} Das Geld wurde zurückgebucht.`);
      else {
        log.error(`Loskauf per Handy von #${c.characterId} fehlgeschlagen – erstattet`, e);
        notify(p, 'red', HEADER, 'Der Kauf konnte nicht abgeschlossen werden – das Geld wurde zurückgebucht.');
      }
      return false;
    }
  } finally {
    buying.delete(c.characterId);
  }
}

/* ---------- Anzeige ---------- */

export interface LotteryInfo {
  jackpot: number;
  price: number;
  maxTickets: number;
  own: number;
  nextDraw: string;
  /** Ziehungsrhythmus, z. B. „täglich um 20:00 Uhr“ */
  schedule: string;
  winChance: number;
  lastResult: string;
  available: boolean;
}
export async function lotteryInfo(c: Character): Promise<LotteryInfo> {
  const d = open;
  return {
    jackpot: d?.jackpot ?? 0,
    price: ticketPrice(),
    maxTickets: maxTickets(),
    own: d ? await ownTickets(c.characterId, d.id) : 0,
    nextDraw: d ? when(d.scheduledAt) : '-',
    schedule: scheduleText(),
    winChance: S_CHANCE.get(),
    lastResult,
    available: d !== null,
  };
}

export async function showLotteryInfo(c: Character): Promise<void> {
  const i = await lotteryInfo(c);
  if (!i.available) {
    notify(c.player, 'red', HEADER, 'Die Staatslotterie ist gerade nicht verfügbar.');
    return;
  }
  const text = `Jackpot: ${dollars(i.jackpot)} · Nächste Ziehung: ${i.nextDraw} (${i.schedule}) · Deine Lose: ${i.own}/${i.maxTickets} · Lospreis: ${dollars(i.price)}`;
  notify(c.player, 'yellow', HEADER, i.lastResult ? `${text} · Zuletzt: ${i.lastResult}` : text, 20);
}

/* ---------- Rathaus-Menü (Ereignisse registriert world/cityhall.ts mit Ortsprüfung) ---------- */

const MENU_TTL = 10 * 60_000;
export const LOTTERY_MENU = {
  open: 'nativeUI_lottery',
  info: 'nativeUI_lotteryInfo',
  buy1: 'nativeUI_lotteryBuy1',
  buy5: 'nativeUI_lotteryBuy5',
} as const;
const MENU_ACTIONS = [LOTTERY_MENU.info, LOTTERY_MENU.buy1, LOTTERY_MENU.buy5] as const;

export function rearmLotteryMenu(p: IvPlayer): void {
  for (const e of MENU_ACTIONS) expectCallback(p, e, MENU_TTL);
}

export function sendLotteryMenu(p: IvPlayer): void {
  rearmLotteryMenu(p);
  const price = ticketPrice();
  const max = maxTickets();
  const jackpot = open ? dollars(open.jackpot) : '-';
  const options = [
    { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
    { id: 1, title: 'Jackpot & Ziehung', description: `Aktueller Jackpot: ${jackpot} · Ziehung ${scheduleText()}`, function: LOTTERY_MENU.info },
    { id: 2, title: '1 Los kaufen', description: `Preis: ${dollars(price)} · höchstens ${ticketsText(max)} je Ziehung`, function: LOTTERY_MENU.buy1 },
  ];
  // „5 Lose“ nur, wenn die Höchstzahl es zulässt (Standard seit 13.12.2026: 1 Los); das Ereignis bleibt registriert
  if (max >= 5) options.push({ id: 3, title: '5 Lose kaufen', description: `Preis: ${dollars(price * 5)}`, function: LOTTERY_MENU.buy5 });
  p.triggerEvent('nativeUI_sendData', JSON.stringify({ windowTitle: 'Staatslotterie', options }));
}

/* ---------- Ziehung ---------- */

export interface DrawOutcome {
  drawId: number;
  winnerCharacterId: number | null;
  payout: number;
  carried: number;
  ticketsSold: number;
  nextDrawId: number;
}

/** Fällige Ziehung durchführen (Timer; auch nach einem Neustart für einen überfälligen Termin). Idempotent je Ziehung. */
export async function runDueDraw(now = new Date()): Promise<DrawOutcome | null> {
  const d = open;
  if (!d || drawing || now.getTime() < d.scheduledAt.getTime()) return null;
  drawing = true;
  try {
    const chance = S_CHANCE.get();
    const next = nextDrawTime(new Date(Math.max(now.getTime(), d.scheduledAt.getTime())));
    let onlineBefore: Character | undefined;
    let newTotal = 0;
    const outcome = await db().transaction(async (tx): Promise<DrawOutcome | null> => {
      const [row] = await tx.query<{ status: unknown; jackpot: unknown }>('SELECT `status`, `jackpot` FROM `lottery_draws` WHERE `id` = ? FOR UPDATE', [d.id]);
      if (!row || String(row.status) !== 'open') return null;
      const jackpot = Math.max(0, roundMoney(Number(row.jackpot) || 0));
      const [cnt] = await tx.query<{ n: unknown }>('SELECT COUNT(*) AS `n` FROM `lottery_tickets` WHERE `draw_id` = ?', [d.id]);
      const sold = Number(cnt?.n ?? 0) || 0;
      let winner: { ticketId: number; characterId: number } | null = null;
      if (sold > 0 && randomInt(0, 100) < chance) {
        const [t] = await tx.query<{ id: unknown; character_id: unknown }>(
          'SELECT `id`, `character_id` FROM `lottery_tickets` WHERE `draw_id` = ? ORDER BY `id` LIMIT 1 OFFSET ?',
          [d.id, randomInt(0, sold)],
        );
        if (t) winner = { ticketId: Number(t.id), characterId: Number(t.character_id) };
      }
      let payout = 0;
      if (winner && jackpot > 0) {
        onlineBefore = characterById(winner.characterId);
        const res = await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ?', [jackpot, winner.characterId]);
        if (res.affectedRows === 0) {
          // Charakter gelöscht: niemand gewinnt, der Jackpot bleibt im Topf
          log.warn(`Gewinnerlos ${winner.ticketId} gehört zu einem nicht mehr vorhandenen Charakter #${winner.characterId} – Jackpot wird übertragen`);
          winner = null;
          onlineBefore = undefined;
        } else {
          payout = jackpot;
          const [m] = await tx.query<{ moneyBank: unknown }>('SELECT `moneyBank` FROM `characters` WHERE `id` = ?', [winner.characterId]);
          newTotal = Number(m?.moneyBank ?? 0) || 0;
        }
      }
      const carried = winner ? jackpot - payout : jackpot;
      await tx.execute(
        // winner_notified (V061): 0 = Gewinner muss noch persönlich benachrichtigt werden (online sofort, sonst beim Einloggen)
        "UPDATE `lottery_draws` SET `status` = 'drawn', `drawn_at` = NOW(), `tickets_sold` = ?, `winner_character_id` = ?, `winner_ticket_id` = ?, `payout` = ?, `carried_over` = ?, `winner_notified` = ? WHERE `id` = ?",
        [sold, winner?.characterId ?? null, winner?.ticketId ?? null, payout, carried, winner ? 0 : 1, d.id],
      );
      const ins = await tx.execute('INSERT INTO `lottery_draws` (`draw_key`, `scheduled_at`, `jackpot`, `carried_in`) VALUES (?, ?, ?, ?)', [
        drawKey(next),
        toDbDateTime(next),
        carried,
        carried,
      ]);
      return { drawId: d.id, winnerCharacterId: winner?.characterId ?? null, payout, carried, ticketsSold: sold, nextDrawId: ins.insertId };
    });
    if (!outcome) {
      // Schon gezogen (z. B. zweite Instanz/Neustart): Zustand neu laden
      await loadLottery();
      return null;
    }
    open = { id: outcome.nextDrawId, scheduledAt: next, jackpot: outcome.carried, ticketsSold: 0 };
    if (outcome.winnerCharacterId !== null) {
      const id = outcome.winnerCharacterId;
      const now2 = characterById(id);
      const text = `Staatslotterie: Jackpot-Gewinn (Ziehung #${outcome.drawId})`;
      if (now2 && now2 === onlineBefore) {
        // Geladenes Konto nachziehen (das Speichern schreibt absolut); bucht zugleich log_money
        now2.bankTransaction(text, outcome.payout);
      } else if (now2 || onlineBefore) {
        log.warn(`Gewinner #${id} hat sich während der Ziehung ein-/ausgeloggt – Gutschrift ${outcome.payout}$ ist in der DB gebucht, bitte Kontostand prüfen`);
        logMoney(id, newTotal, outcome.payout, text, true);
      } else logMoney(id, newTotal, outcome.payout, text, true);
      // Persönliche Meldung nur an den Gewinner; offline → beim nächsten Einloggen (notifyPendingWins)
      if (now2) {
        tellWinner(now2, outcome.payout, d.scheduledAt);
        await markNotified([outcome.drawId]);
      }
      // Öffentlich OHNE Namen (Betreiberwunsch 13.12.2026)
      announceYellow(`Die Staatslotterie wurde ausgelost! Ein Los hat den Jackpot von ${dollars(outcome.payout)} geknackt – herzlichen Glückwunsch an den Gewinner. Nächste Ziehung: ${when(next)}.`);
    } else if (outcome.ticketsSold > 0) {
      announceYellow(`Die Staatslotterie wurde ausgelost – kein Gewinner! Der Jackpot von ${dollars(outcome.carried)} geht in die nächste Ziehung (${when(next)}).`);
    } else {
      announceYellow(
        outcome.carried > 0
          ? `Die Staatslotterie wurde ausgelost – es wurden keine Lose verkauft. Der Jackpot von ${dollars(outcome.carried)} geht in die nächste Ziehung (${when(next)}).`
          : `Die Staatslotterie wurde ausgelost – es wurden keine Lose verkauft. Nächste Ziehung: ${when(next)}.`,
      );
    }
    lastResult = resultText({ payout: outcome.payout, won: outcome.winnerCharacterId !== null, carried: outcome.carried, ticketsSold: outcome.ticketsSold, scheduledAt: d.scheduledAt });
    log.info(
      `Ziehung #${outcome.drawId}: ${outcome.ticketsSold} Lose, ${outcome.winnerCharacterId !== null ? `Gewinner #${outcome.winnerCharacterId} (${dollars(outcome.payout)})` : `kein Gewinner, Übertrag ${dollars(outcome.carried)}`}; nächste Ziehung #${outcome.nextDrawId} am ${when(next)}`,
    );
    return outcome;
  } finally {
    drawing = false;
  }
}

/* ---------- Gewinnbenachrichtigung ---------- */

async function markNotified(drawIds: number[], q: Queryable = db()): Promise<void> {
  if (drawIds.length === 0) return;
  try {
    await q.execute(`UPDATE \`lottery_draws\` SET \`winner_notified\` = 1 WHERE \`id\` IN (${drawIds.map(() => '?').join(', ')})`, drawIds);
  } catch (e) {
    log.error(`Gewinnbenachrichtigung für Ziehung(en) ${drawIds.join(', ')} nicht vermerkt`, e);
  }
}

/** Beim Einloggen: Gewinne aus Ziehungen, die der Charakter offline gewonnen hat, persönlich melden (einmalig) */
export async function notifyPendingWins(c: Character, q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ id: unknown; payout: unknown; scheduled_at: unknown }>(
    "SELECT `id`, `payout`, `scheduled_at` FROM `lottery_draws` WHERE `winner_character_id` = ? AND `status` = 'drawn' AND `winner_notified` = 0 ORDER BY `id` ASC",
    [c.characterId],
  );
  if (rows.length === 0) return 0;
  for (const r of rows) tellWinner(c, Number(r.payout) || 0, parseDbDate(r.scheduled_at) ?? new Date());
  await markNotified(rows.map((r) => Number(r.id)), q);
  return rows.length;
}

/* ---------- Erinnerungen ---------- */

/**
 * Fällige Erinnerung vor der Ziehung senden (Prüfung im 30-s-Takt). Takte: Ziehung − Vorlauf + k × Abstand, solange vor
 * der Ziehung (Standard 19:00, 19:15, 19:30, 19:45 bei 20:00). Jeder Takt höchstens einmal; liegt er mehr als 90 s
 * zurück (z. B. nach einem Neustart), wird er nicht nachgeholt. Liefert den gesendeten Text oder null.
 */
export function runDueReminder(now = new Date()): string | null {
  const d = open;
  if (!d || drawing || !S_REMIND.get()) return null;
  const lead = (quickTest() ? QUICK_REMIND_LEAD_MIN : S_REMIND_LEAD.get()) * 60_000;
  const step = (quickTest() ? QUICK_REMIND_STEP_MIN : S_REMIND_STEP.get()) * 60_000;
  const at = d.scheduledAt.getTime();
  const start = at - lead;
  const t = now.getTime();
  if (t < start || t >= at) return null;
  const slot = Math.floor((t - start) / step);
  const slotAt = start + slot * step;
  if (slotAt >= at || t - slotAt > REMIND_GRACE_MS) return null;
  // Zeitpunkt statt Taktnummer: bleibt eindeutig, wenn Vorlauf/Abstand zwischendurch geändert werden
  const key = `${d.id}:${slotAt}`;
  if (key === lastReminder) return null;
  lastReminder = key;
  const minutes = Math.max(1, Math.round((at - slotAt) / 60_000));
  const text =
    `In ${minutes} Minuten (${hhmm(d.scheduledAt)} Uhr) wird die Staatslotterie ausgelost! Jackpot: ${dollars(d.jackpot)}. ` +
    `Lose für ${dollars(ticketPrice())} (höchstens ${ticketsText(maxTickets())} je Person) gibt es im Rathaus und in der Handy-App „Lotto“.`;
  announceYellow(text);
  return text;
}

/* ---------- Registrierung ---------- */

export function registerLottery(): void {
  every('lottery-draw', CHECK_MS, async () => {
    if (open && !drawing && Date.now() >= open.scheduledAt.getTime()) await runDueDraw();
    else runDueReminder();
  });
  hooks.characterLoaded.add('lottery', async (p) => {
    const c = characterOf(p);
    if (c) await notifyPendingWins(c);
  });
  // Termin-Einstellungen gelten sofort für die laufende Ziehung (nicht im Schnellmodus)
  for (const key of ['lottery.drawWeekday', 'lottery.drawHour', 'lottery.drawMinute']) {
    onSettingChange(key, () => {
      if (!open || quickTest()) return;
      void reschedule(nextDrawTime(new Date()));
    });
  }
  command('/lotto', async ({ c }) => {
    await showLotteryInfo(c);
  });
  // Handy-App „Lotto“
  onClient('lottery_requestData', [], async (p) => {
    const c = characterOf(p);
    if (c && reachable(c)) p.triggerEvent('smartphone_setLotteryData', JSON.stringify(await lotteryInfo(c)));
  });
  onClient(
    'lottery_buy',
    [arg.int(1, 100)] as const,
    async (p, count) => {
      const c = characterOf(p);
      if (!c) return;
      await buyByPhone(c, count);
      if (reachable(c)) p.triggerEvent('smartphone_setLotteryData', JSON.stringify(await lotteryInfo(c)));
    },
    { cost: 3 },
  );
}
