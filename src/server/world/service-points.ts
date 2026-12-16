import { arg } from '../../shared/validation';
import { surgeryPrice } from '../../shared/appearance';
import { characterOf, type Character } from '../character/character';
import { openSurgery } from '../character/creator';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { requestPayment, type PaymentType } from '../economy/payment';
import { fractionById, fractionTransaction } from '../fraction/core';
import { onPressE } from '../keypress/press-e';
import { findParagraph } from '../laptop/akte';
import { archivePayableEntry } from '../laptop/akte-archive';
import { notInReviewSql } from '../laptop/akte-cases';
import { roundMoney } from '../../shared/math';
import { defineSetting } from '../core/server-settings';

/**
 * Ja/Nein-Schalter an festen Orten – PressEEvent.cs (Schönheitsklinik 650, Strafzettel 2146, Krankenkasse 2173,
 * Waffenschein 2178), Objects/YesNo.getData und RemoteEvent/YesNo/YesNoEvent.cs (yesNo_payPolieTicket,
 * yesNo_payPolieTicket_paid, yesNo_acceptHealthInsurance, yesNo_cancleHealthInsurance, yesNo_buyWeaponPass,
 * yesNo_enterClinical). Orte, Preise und Texte 1:1.
 *
 * Abweichungen (SEC-95):
 * - Alle yesNo_*-Antworten nur nach einem vom Server geöffneten Dialog (expectCallback) – im Bestand jederzeit
 *   aufrufbar (z. B. Waffenschein von überall, Krankenversicherung ohne Schalter).
 * - yesNo_enterClinical: Preis kam als `id` vom Client zurück – jetzt serverseitig (openSurgery).
 * - Strafzettel: Bezahlt werden genau die Akteneinträge, die beim Öffnen offen waren (Bestand: neu gelesen, sodass ein
 *   inzwischen hinzugekommener Eintrag ohne Zahlung gelöscht werden konnte); Fortsetzung ist eine Server-Funktion
 *   statt yesNo_payPolieTicket_paid (SEC-39).
 * - Waffenschein: nicht während einer Lizenzsperre (Bestand prüfte licenseSperreWeapon hier nicht und hob die
 *   Sperre so aus); bei zu wenig Bargeld eine Meldung (Bestand: still).
 */
export const CLINIC: Vec3 = { x: -463.47964, y: -294.8194, z: 34.91078 };
export const TICKET_DESK: Vec3 = { x: 442.673462, y: -981.873, z: 30.6915874 };
export const INSURANCE_DESK: Vec3 = { x: -435.76624, y: -325.96915, z: 34.91075 };
export const WEAPON_PASS_DESK: Vec3 = { x: 442.02994, y: -979.42584, z: 30.689585 };
export const WEAPON_PASS_PRICE = 15000;
const TTL = 5 * 60_000;
/** 13.12.2026 (Betreiberwunsch): Verteilung bezahlter Strafzettel live über /settings (Rest geht an den Staat) */
const S_TICKET_SAPD = defineSetting({ key: 'tickets.sapdSharePercent', label: 'Strafzettel: Anteil SAPD (%)', category: 'Strafzettel', type: 'int', default: 50, min: 0, max: 100 });
const S_TICKET_FIB = defineSetting({ key: 'tickets.fibSharePercent', label: 'Strafzettel: Anteil FIB (%)', category: 'Strafzettel', type: 'int', default: 25, min: 0, max: 100 });

const near = (p: IvPlayer, pos: Vec3, r: number) => p.distanceTo(pos) <= r;

function yesNo(p: IvPlayer, title: string, text: string, fn: string, id: number): void {
  expectCallback(p, fn, TTL);
  p.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title, text, function: fn, id }));
}

/* ---------- Strafzettel ---------- */
interface OpenFine {
  id: number;
  category: number;
  paragraph: number;
  price: number;
  time: number;
}
/**
 * character.loadCrime + Abgleich mit Var.paragraph (nur Einträge mit gültigem Paragraphen).
 * AKTEFALL 15.12.2026: Einträge einer Akte in Klärung sind nicht zahlbar und sperren den Schalter nicht (auch Haft-
 * Einträge in Klärung nicht) – Blitzer, Strafzettel und andere Fälle bleiben zahlbar.
 */
export async function openFines(characterId: number): Promise<OpenFine[]> {
  const rows = await db().query(`SELECT \`id\`, \`category\`, \`paragraph\` FROM \`character_crime\` WHERE \`character_id\` = ? AND ${notInReviewSql()}`, [characterId]);
  const out: OpenFine[] = [];
  for (const r of rows) {
    const para = findParagraph(Number(r.category), Number(r.paragraph));
    if (para) out.push({ id: Number(r.id), category: para.category, paragraph: para.paragraph, price: para.price, time: para.time });
  }
  return out;
}
const formatPay = (n: number) => Math.trunc(n).toLocaleString('en-US').replace(/,/g, '.');

export async function pressTicketDesk(p: IvPlayer, c: Character): Promise<boolean> {
  if (!near(p, TICKET_DESK, 2.5)) return false;
  const fines = await openFines(c.characterId);
  const pay = fines.filter((f) => f.time === 0).reduce((s, f) => s + f.price, 0);
  if (pay > 0) yesNo(p, 'Ticket bezahlen', `Du hast noch offene Tickets. Preis: $${formatPay(pay)}`, 'yesNo_payPolieTicket', -1);
  else notify(p, 'green', 'Strafzettel', 'Du hast kein offenes Bußgeld!');
  return true;
}

/** yesNo_payPolieTicket: nur ohne Haftstrafen (Bestand: jailtime == 0), dann Zahlungsauswahl */
export async function acceptTicket(c: Character, state: number): Promise<boolean> {
  if (state !== 1) return false;
  const fines = await openFines(c.characterId);
  if (fines.some((f) => f.time !== 0)) return false;
  const pay = fines.reduce((s, f) => s + f.price, 0);
  if (pay <= 0) return false;
  requestPayment(c, 'Ticket bezahlen', 'Ticket bezahlen', pay, (pc, type) => ticketPaid(pc, fines, pay, type));
  return true;
}

/**
 * yesNo_payPolieTicket_paid. AKTEKLAERUNG 15.12.2026 (Betreiberentscheidung „nur die Bußgelder, die nicht zur Akte in
 * Klärung gehören, sollen bezahlbar sein“) – Randfall behoben: Bisher wurden je Kategorie/Paragraph ALLE offenen
 * Bußgeldmails als bezahlt markiert – auch die eines Falls in Klärung oder weitere gleiche Bußgelder anderer Fälle,
 * die gar nicht bezahlt wurden. Jetzt je bezahltem Eintrag:
 * - der Eintrag wird nur archiviert (Grund „Strafzettel bezahlt“, vorher ohne Archiv gelöscht), wenn er noch existiert
 *   und nicht inzwischen in Klärung gesetzt wurde (archivePayableEntry); sonst wird sein Betrag erstattet;
 * - genau EINE Mail wird erledigt: die mit diesem Eintrag verknüpfte (crime_id, V100), sonst – nur bei alten bzw.
 *   unverknüpften Mails (Blitzer) – die älteste unverknüpfte Mail gleicher Kategorie/Paragraph.
 * Fraktionsanteile nur vom tatsächlich bezahlten Betrag.
 */
export async function ticketPaid(c: Character, fines: readonly OpenFine[], pay: number, method: PaymentType = 'card'): Promise<void> {
  let paid = 0;
  for (const f of fines) {
    if (f.time !== 0) continue;
    const r = await archivePayableEntry(c.characterId, f.id, 'Strafzettel bezahlt', `${c.firstname} ${c.lastname}`);
    if (r !== 'ok') continue;
    paid += f.price;
    await db().execute(
      'UPDATE `character_emails` SET `paid` = 1 WHERE `character_id` = ? AND `paid` = 0 AND (`crime_id` = ? OR (`crime_id` IS NULL AND `crime_category` = ? AND `crime_paragraph` = ?)) ' +
        'ORDER BY (`crime_id` IS NULL), `id` LIMIT 1',
      [c.characterId, f.id, f.category, f.paragraph],
    );
  }
  const refund = roundMoney(pay - paid);
  if (refund > 0) {
    if (method === 'cash') c.handTransaction('Erstattung: Ticket (nicht mehr offen)', refund);
    else c.bankTransaction('Erstattung: Ticket (nicht mehr offen)', refund);
    notify(c.player, 'yellow', 'Strafzettel', `$${formatPay(refund)} erstattet – ein Bußgeld war nicht mehr offen oder gehört inzwischen zu einer Akte in Klärung.`);
  }
  const settled = pay - Math.max(0, refund);
  const lspd = fractionById(2);
  const fib = fractionById(3);
  const sapdShare = (settled * S_TICKET_SAPD.get()) / 100;
  const fibShare = (settled * S_TICKET_FIB.get()) / 100;
  if (lspd && sapdShare > 0) await fractionTransaction(lspd, 'Ticket bezahlt!', sapdShare, c.characterId);
  if (fib && fibShare > 0) await fractionTransaction(fib, 'Ticket bezahlt!', fibShare, c.characterId);
  if (paid > 0) notify(c.player, 'green', 'Information', 'Du hast deine Tickets bezahlt!');
  // Gesamtprüfung 13.12.2026: kein mouse_enable mehr – das Zahlungsfenster ist hier schon zu (PaymentSelection gibt die
  // Maus selbst frei); mouse_enable schaltete Maus/NUI-Fokus ohne offenes Fenster wieder an und blockierte den Spieler.
  // Im Original hatte mouse_enable keinen Empfänger. Jetzt: evtl. offenes Fenster schließen und Maus sicher freigeben.
  c.player.triggerEvent('window_close');
  c.player.triggerEvent('mouse_set', false);
}

/* ---------- Krankenkasse ---------- */
export function pressInsuranceDesk(p: IvPlayer, c: Character): boolean {
  if (!near(p, INSURANCE_DESK, 2)) return false;
  if (!c.healthInsurance) yesNo(p, 'Krankenversicherung', 'Möchtest du eine Krankenversicherung abschließen? Preis: 250$ pro Gehaltsabrechnung', 'yesNo_acceptHealthInsurance', -1);
  else yesNo(p, 'Krankenversicherung', 'Möchtest du eine Krankenversicherung kündigen?', 'yesNo_cancleHealthInsurance', -1);
  return true;
}
export async function setInsurance(c: Character, want: boolean, state: number): Promise<void> {
  const p = c.player;
  if (state !== 1) {
    notify(p, 'red', 'Krankenversicherung', 'Du hast das Angebot abgelehnt!');
    return;
  }
  if (c.healthInsurance === want) return;
  c.healthInsurance = want;
  await db().execute('UPDATE `characters` SET `healthInsurance` = ? WHERE `id` = ?', [want ? 1 : 0, c.characterId]);
  if (want) notify(p, 'green', 'Krankenversicherung', 'Du hast die Krankenversicherung abgeschlossen!');
  else notify(p, 'green', 'Krankenversicherung', 'Du hast deine Krankenversicherung gekündigt!');
}

/* ---------- Waffenschein ---------- */
const banned = (d: Date | null, now = new Date()) => !!d && d.getTime() > now.getTime();

export function pressWeaponPassDesk(p: IvPlayer, c: Character): boolean {
  if (!near(p, WEAPON_PASS_DESK, 2)) return false;
  // Phase 3 (Betreiberwunsch 12.12.2026): nicht mehr kaufbar – Ausstellung durch SAPD/FIB/DOJ/Army im Laptop (Akte)
  if (c.weapon) notify(p, 'red', 'Waffenschein', 'Du hast bereits einen Waffenschein!');
  else notify(p, 'red', 'Waffenschein', 'Waffenscheine werden nicht mehr verkauft. Wende dich an das SAPD, FIB, GOV oder die Army – dort wird er nach Prüfung ausgestellt.', 15);
  return true;
}
/** Bisheriger Kauf (15.000 $) – seit Phase 3 abgeschaltet; die Antwort eines alten Ja/Nein-Fensters wird ignoriert. */
export const WEAPON_PASS_FOR_SALE = false;
export async function buyWeaponPass(c: Character, state: number): Promise<boolean> {
  if (!WEAPON_PASS_FOR_SALE) return false;
  if (state !== 1 || c.weapon) return false;
  const p = c.player;
  if (banned(c.licenseSperreWeapon)) {
    notify(p, 'red', 'Waffenschein', 'Du hast eine Sperre für den Waffenschein!');
    return false;
  }
  if (c.moneyHand - WEAPON_PASS_PRICE < 0) {
    notify(p, 'red', 'Waffenschein', 'Du hast nicht genug Geld dabei!');
    return false;
  }
  c.handTransaction('Waffenschein', -WEAPON_PASS_PRICE);
  const lspd = fractionById(2);
  const fib = fractionById(3);
  if (lspd) await fractionTransaction(lspd, 'Waffenschein', WEAPON_PASS_PRICE * 0.25, c.characterId);
  if (fib) await fractionTransaction(fib, 'Waffenschein', WEAPON_PASS_PRICE * 0.25, c.characterId);
  c.weapon = true;
  await db().execute('UPDATE `characters` SET `weapon` = 1 WHERE `id` = ?', [c.characterId]);
  notify(p, 'green', 'Waffenschein', 'Du hast den Waffenschein bekommen!');
  return true;
}

/* ---------- Schönheitsklinik ---------- */
export function pressClinic(p: IvPlayer, c: Character): boolean {
  if (!near(p, CLINIC, 4)) return false;
  const price = surgeryPrice(c.level);
  if (price === 0) return true;
  yesNo(p, 'Schönheitsklinik', `Möchtest du eine Schönheitsoperation in Anspruch nehmen? Preis: ${price}$`, 'yesNo_enterClinical', price);
  return true;
}

export function registerServicePoints(): void {
  onPressE('clinic', pressClinic);
  onPressE('ticketDesk', pressTicketDesk);
  onPressE('insuranceDesk', pressInsuranceDesk);
  onPressE('weaponPassDesk', pressWeaponPassDesk);
  const answer = (name: string, fn: (p: IvPlayer, c: Character, state: number) => unknown) =>
    onClient(
      name,
      [arg.int(), arg.int()] as const,
      async (p, _id, state) => {
        const c = characterOf(p);
        if (c) await fn(p, c, state);
      },
      { requireExpectation: true },
    );
  answer('yesNo_payPolieTicket', (_p, c, s) => acceptTicket(c, s));
  answer('yesNo_acceptHealthInsurance', (_p, c, s) => setInsurance(c, true, s));
  answer('yesNo_cancleHealthInsurance', (_p, c, s) => setInsurance(c, false, s));
  answer('yesNo_buyWeaponPass', (_p, c, s) => buyWeaponPass(c, s));
  answer('yesNo_enterClinical', (p, _c, s) => s === 1 && openSurgery(p));
}
