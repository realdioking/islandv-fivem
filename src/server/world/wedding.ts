import { arg } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { distance3 as d3 } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { takeOnlineTarget } from '../character/lookup';
import { command } from '../chat/registry';
import { defineSetting } from '../core/server-settings';
import { requestPayment } from '../economy/payment';
import { fractionBankTransaction } from '../fraction/bank';
import { fractionById, fractionTransaction } from '../fraction/core';
import { defineFractionRight, memberRight } from '../fraction/member-rights';

/**
 * WRL-06 Hochzeit (RemoteEvent/Wedding/WeddingEvent.cs, YesNoEvent.yesNo_weddingRequestFirst/Second,
 * Objects/YesNo „weddingRequestFirst/Second“, PressEEvent „Priester“).
 *
 * Ablauf wie im Bestand:
 * 1. Der Priester (Job 6) öffnet am Altar (1,8 m) mit E das Fenster und gibt die vollen Namen beider Personen ein.
 * 2. Beide müssen in 5 m Nähe des Priesters sein und einen Verlobungsring (93) haben.
 * 3. Person 1 bekommt „Möchtest du {Person 2} heiraten?“, bei Ja Person 2 „Möchtest du {Person 1} heiraten?“.
 * 4. Bei Ja: beide Ringe (93) werden zu Eheringen (94), marriedCharacterID gegenseitig gesetzt, Ansage an alle.
 *
 * Abweichungen:
 * - BUG-101: Die Nähe von Person 2 wurde mit der Position von Person 1 geprüft. Port prüft Person 2.
 * - SEC-72: wedding_send war ohne Job und Ort aufrufbar, die Ja/Nein-Antworten nahmen jede Charakter-ID an (eine Ehe
 *   ließ sich mit beliebigen Online-Charakteren erzwingen, die einen Ring hatten). Port: nur Priester am Altar,
 *   Antworten nur auf eine tatsächlich gestellte Frage mit der gespeicherten Person.
 * - BUG-102: Eine Person konnte sich selbst heiraten (gleicher Name zweimal) und Verheiratete erneut heiraten (der
 *   frühere Partner blieb verheiratet). Port lehnt beides ab.
 * - Die Ehe wird sofort gespeichert (Bestand: erst beim nächsten Charakter-Speichern, die Ringe aber sofort).
 */
const log = createLogger('wedding');

export const PRIEST_JOB = 6;
export const ALTAR: Vec3 = { x: -1667.5209, y: -290.57892, z: 52.17275 };
export const ENGAGEMENT_RING = 93;
export const WEDDING_RING = 94;
const ALTAR_RANGE = 1.8;
const WINDOW_RANGE = 6;
const NEAR = 5;
const ANSWER_MS = 5 * 60_000;

const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const online = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId);

/** Offene Fragen: Charakter-ID des Gefragten → Charakter-ID der anderen Person */
const firstPending = new Map<number, number>();
const secondPending = new Map<number, number>();

function yesNo(c: Character, fn: 'yesNo_weddingRequestFirst' | 'yesNo_weddingRequestSecond', other: Character): void {
  expectCallback(c.player, fn, ANSWER_MS);
  c.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Eheschließung', text: `Möchtest du ${fullName(other)} heiraten?`, function: fn, id: other.characterId }));
}

export function pressEPriest(p: IvPlayer, c: Character): boolean {
  if (d3(p.position, ALTAR) > ALTAR_RANGE) return false;
  if (c.jobId === PRIEST_JOB) {
    p.triggerEvent('window_show', 'Wedding');
    p.triggerEvent('mouse_set', true);
  }
  return true;
}

export function sendWedding(p: IvPlayer, priest: Character, firstName: string, secondName: string): void {
  if (priest.jobId !== PRIEST_JOB || d3(p.position, ALTAR) > WINDOW_RANGE) return;
  const byName = (n: string) => [...characters.values()].find((c) => fullName(c).toLowerCase() === n.toLowerCase());
  const one = byName(firstName);
  if (!one) return;
  if (d3(one.player.position, p.position) >= NEAR) {
    notify(p, 'red', 'Ehe', 'Die Personen ist nicht in deiner Nähe!');
    return;
  }
  if (!one.inv.hasItem(ENGAGEMENT_RING)) {
    notify(one.player, 'red', 'Ehe', 'Du hast keinen Verlobungsring!');
    return;
  }
  const two = byName(secondName);
  if (!two) return;
  if (d3(two.player.position, p.position) >= NEAR) {
    notify(p, 'red', 'Ehe', 'Die Personen ist nicht in deiner Nähe!');
    return;
  }
  if (!two.inv.hasItem(ENGAGEMENT_RING)) {
    notify(two.player, 'red', 'Ehe', 'Du hast keinen Verlobungsring!');
    return;
  }
  if (one.characterId === two.characterId || one.marriedCharacterId !== 0 || two.marriedCharacterId !== 0) {
    notify(p, 'red', 'Ehe', 'Diese Ehe kann nicht geschlossen werden!');
    return;
  }
  firstPending.set(one.characterId, two.characterId);
  yesNo(one, 'yesNo_weddingRequestFirst', two);
}

export function answerFirst(p: IvPlayer, c: Character, id: number, state: number): void {
  const expected = firstPending.get(c.characterId);
  firstPending.delete(c.characterId);
  if (state !== 1) {
    notify(p, 'red', 'Ehe', "Du hast 'Nein' gesagt!");
    return;
  }
  if (expected === undefined || expected !== id) return;
  const two = online(id);
  if (!two) return;
  c.weddingAccept = true;
  c.weddingCharacterId = two.characterId;
  secondPending.set(two.characterId, c.characterId);
  yesNo(two, 'yesNo_weddingRequestSecond', c);
}

export async function answerSecond(p: IvPlayer, c: Character, id: number, state: number): Promise<void> {
  const expected = secondPending.get(c.characterId);
  secondPending.delete(c.characterId);
  if (state !== 1) {
    notify(p, 'red', 'Ehe', "Du hast 'Nein' gesagt!");
    return;
  }
  if (expected === undefined || expected !== id) return;
  const one = online(id);
  if (!one) return;
  if (!c.inv.hasItem(ENGAGEMENT_RING) || !one.inv.hasItem(ENGAGEMENT_RING)) {
    notify(p, 'red', 'Ehe', 'Es fehlt ein Verlobungsring!');
    notify(one.player, 'red', 'Ehe', 'Es fehlt ein Verlobungsring!');
    return;
  }
  if (c.marriedCharacterId !== 0 || one.marriedCharacterId !== 0) return;
  c.weddingAccept = true;
  c.weddingCharacterId = one.characterId;
  c.marriedCharacterId = one.characterId;
  one.marriedCharacterId = c.characterId;
  c.inv.removeItem(ENGAGEMENT_RING);
  one.inv.removeItem(ENGAGEMENT_RING);
  c.inv.addItem(WEDDING_RING, 1);
  one.inv.addItem(WEDDING_RING, 1);
  try {
    await db().execute('UPDATE characters SET marriedCharacterID = ? WHERE id = ?', [one.characterId, c.characterId]);
    await db().execute('UPDATE characters SET marriedCharacterID = ? WHERE id = ?', [c.characterId, one.characterId]);
  } catch (e) {
    log.error('Ehe konnte nicht sofort gespeichert werden (folgt beim Charakter-Speichern)', e);
  }
  announceAll('Kirche', `Wir haben ein neues Paar! ${fullName(c)} und ${fullName(one)}`);
}

export function registerWedding(): void {
  onPressE('priest', pressEPriest);
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  onClient('wedding_send', [arg.str(100), arg.str(100)] as const, withChar(sendWedding));
  onClient('yesNo_weddingRequestFirst', [arg.int(), arg.int()] as const, withChar(answerFirst), { requireExpectation: true });
  onClient('yesNo_weddingRequestSecond', [arg.int(), arg.int()] as const, withChar(answerSecond), { requireExpectation: true });
  // 13.12.2026: Scheidung beim DOJ
  onClient('yesNo_divorceRequestFirst', [arg.int(), arg.int()] as const, withChar(answerDivorceFirst), { requireExpectation: true });
  onClient('yesNo_divorceRequestSecond', [arg.int(), arg.int()] as const, withChar(answerDivorceSecond), { requireExpectation: true });
  // PLAYERARG 16.12.2026: Person als Vor- und Nachname oder Accountname
  command('/scheidung', async ({ p, c, check }) => {
    const usage = 'Verwendung: /scheidung [Vorname Nachname|Accountname] [einseitig]';
    if (check.length < 2) return notify(p, 'red', 'Scheidung', usage);
    const { target, used } = takeOnlineTarget(check);
    const extra = check.slice(1 + used);
    const unilateral = extra[0] === 'einseitig';
    if (extra.length > 1 || (extra.length === 1 && !unilateral)) return notify(p, 'red', 'Scheidung', usage);
    await startDivorce(c, target, unilateral);
  });
}

/* ---------- Scheidung beim DOJ (neu 13.12.2026, Betreiberfreigabe) ---------- */

/**
 * Ein DOJ-Mitglied (Fraktion 6, im Dienst, ab Mindestrang) scheidet ein Ehepaar per `/scheidung Vorname Nachname
 * [einseitig]`. Die genannte Person ist der Antragsteller und zahlt die Gebühr (requestPayment, Bar oder Karte); die
 * Einnahme geht in die DOJ-Fraktionskasse (fractionTransaction → log_fraction_money).
 *
 * - Einvernehmlich: beide Partner online und beim Beamten (5 m). Erst der Antragsteller, dann der Partner bestätigen
 *   per Ja/Nein; danach öffnet sich beim Antragsteller die Zahlung.
 * - Einseitig: nur der Antragsteller muss anwesend sein; der Partner darf woanders oder offline sein. Die Zahlung mit
 *   der höheren Gebühr ist die Bestätigung des Antragstellers.
 *
 * Danach wird `marriedCharacterID` beider Charaktere in einer Transaktion auf NULL gesetzt (nur, wenn die Ehe noch
 * besteht – der Partner wird nur entkoppelt, wenn er auch mit dem Antragsteller verheiratet ist). Die Ehe-Vorteile
 * hängen ausschließlich an `marriedCharacterId` (economy/payday.ts: Zuschuss, Haus-/Lager-/KFZ-/Mietnachlass;
 * phone/apps.ts: Profil) und entfallen damit automatisch. Gemeinsame Schlüssel oder Konten gibt es durch die Ehe nicht.
 * Eheringe (Item 94) bleiben im Besitz (persönlicher Gegenstand, Festlegung 13.12.2026).
 * Schlägt die Speicherung fehl, erstattet die Zahlungsauswahl die Gebühr (payment.ts) und die Ehe bleibt bestehen.
 */
const DIVORCE_CATEGORY = 'Ehe & Scheidung';
const DIVORCE_FEE_MUTUAL = defineSetting({
  key: 'divorce.feeMutual',
  label: 'Scheidung einvernehmlich – Gebühr ($)',
  category: DIVORCE_CATEGORY,
  hint: 'Zahlt der Antragsteller; geht an die GOV-Fraktionskasse',
  type: 'int',
  default: 5_000,
  min: 0,
  max: 10_000_000,
});
const DIVORCE_FEE_UNILATERAL = defineSetting({
  key: 'divorce.feeUnilateral',
  label: 'Scheidung einseitig – Gebühr ($)',
  category: DIVORCE_CATEGORY,
  hint: 'Antrag eines Partners ohne Zustimmung des anderen; geht an die GOV-Fraktionskasse',
  type: 'int',
  default: 15_000,
  min: 0,
  max: 10_000_000,
});
const DIVORCE_MIN_RANK = defineSetting({
  key: 'divorce.minRank',
  label: 'Scheidung: GOV-Mindestrang',
  category: DIVORCE_CATEGORY,
  hint: 'Ab diesem Rang darf ein GOV-Mitglied im Dienst Ehen scheiden',
  type: 'int',
  default: 6,
  min: 0,
  max: 12,
});
export const divorceFee = (unilateral: boolean): number => (unilateral ? DIVORCE_FEE_UNILATERAL : DIVORCE_FEE_MUTUAL).get();

const DIVORCE_ANSWER_MS = 3 * 60_000;
interface DivorceRequest {
  officialCharacterId: number;
  requesterId: number;
  partnerId: number;
  unilateral: boolean;
  expires: number;
}
/** offene Anträge: Charakter-ID des Antragstellers → Antrag */
const divorceRequests = new Map<number, DivorceRequest>();
/** offene Ja/Nein-Fragen: Charakter-ID des Gefragten → Charakter-ID des Antragstellers */
const divorceFirst = new Map<number, number>();
const divorceSecond = new Map<number, number>();

const nearTo = (a: Character, b: Character): boolean => d3(a.player.position, b.player.position) < NEAR;

/** Darf dieser Charakter Ehen scheiden? */
/** FRAKRECHTE 16.12.2026: Scheiden als delegierbares Recht der GOV (Vorgabe divorce.minRank) */
export const DIVORCE_RIGHT = defineFractionRight({ key: 'divorce', label: 'Ehen scheiden', group: 'Justiz', fractions: [Fraction.DOJ], minRankSetting: DIVORCE_MIN_RANK });
export const canDivorce = (c: Character): boolean => c.fractionId === Fraction.DOJ && c.duty && memberRight(c, DIVORCE_RIGHT);

async function partnerName(characterId: number): Promise<string> {
  const o = online(characterId);
  if (o) return fullName(o);
  const [r] = await db().query<{ firstname: unknown; lastname: unknown }>('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  return r ? `${String(r.firstname)} ${String(r.lastname)}` : `#${characterId}`;
}

function divorceYesNo(c: Character, fn: 'yesNo_divorceRequestFirst' | 'yesNo_divorceRequestSecond', other: string, otherId: number, fee: number): void {
  expectCallback(c.player, fn, DIVORCE_ANSWER_MS);
  const text = fn === 'yesNo_divorceRequestFirst' ? `Möchtest du dich von ${other} scheiden lassen? Gebühr: ${fee} $ (zahlst du).` : `Möchtest du dich von ${other} scheiden lassen?`;
  c.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Scheidung', text, function: fn, id: otherId }));
}

/** /scheidung Vorname Nachname|Accountname [einseitig] – Ziel bereits gesucht (character/lookup takeOnlineTarget) */
export async function startDivorce(official: Character, t: Character | undefined, unilateral: boolean): Promise<void> {
  const p = official.player;
  if (!canDivorce(official)) {
    notify(p, 'red', 'Scheidung', 'Nur GOV-Mitglieder im Dienst mit ausreichendem Rang können Ehen scheiden.');
    return;
  }
  if (!t || t.characterId === official.characterId) {
    notify(p, 'red', 'Scheidung', 'Person nicht gefunden.');
    return;
  }
  if (!nearTo(official, t)) {
    notify(p, 'red', 'Scheidung', 'Die Person ist nicht in deiner Nähe!');
    return;
  }
  if (t.marriedCharacterId === 0) {
    notify(p, 'red', 'Scheidung', `${fullName(t)} ist nicht verheiratet.`);
    return;
  }
  const partnerId = t.marriedCharacterId;
  const partner = online(partnerId);
  const fee = divorceFee(unilateral);
  if (!unilateral) {
    if (!partner || !nearTo(official, partner)) {
      notify(p, 'red', 'Scheidung', 'Für eine einvernehmliche Scheidung müssen beide Partner anwesend sein. Sonst: /scheidung Vorname Nachname einseitig');
      return;
    }
    if (partner.marriedCharacterId !== t.characterId) {
      notify(p, 'red', 'Scheidung', 'Die Ehedaten sind widersprüchlich – bitte eine einseitige Scheidung durchführen.');
      return;
    }
  }
  divorceRequests.set(t.characterId, { officialCharacterId: official.characterId, requesterId: t.characterId, partnerId, unilateral, expires: Date.now() + DIVORCE_ANSWER_MS });
  if (unilateral) {
    notify(p, 'yellow', 'Scheidung', `Einseitiger Scheidungsantrag von ${fullName(t)} – Gebühr ${fee} $ wird angefordert.`);
    await requestDivorcePayment(t);
    return;
  }
  divorceFirst.set(t.characterId, partnerId);
  divorceYesNo(t, 'yesNo_divorceRequestFirst', fullName(partner!), partnerId, fee);
  notify(p, 'yellow', 'Scheidung', `Die Scheidung von ${fullName(t)} und ${fullName(partner!)} wurde angefragt.`);
}

/** Gültiger, noch nicht abgelaufener Antrag mit weiterhin bestehender Ehe */
function liveRequest(requesterId: number): DivorceRequest | undefined {
  const r = divorceRequests.get(requesterId);
  if (!r) return undefined;
  const requester = online(requesterId);
  if (r.expires < Date.now() || !requester || requester.marriedCharacterId !== r.partnerId) {
    divorceRequests.delete(requesterId);
    return undefined;
  }
  return r;
}

export function answerDivorceFirst(p: IvPlayer, c: Character, id: number, state: number): void {
  const expected = divorceFirst.get(c.characterId);
  divorceFirst.delete(c.characterId);
  const r = liveRequest(c.characterId);
  if (expected === undefined || expected !== id || !r) return;
  const official = online(r.officialCharacterId);
  if (state !== 1) {
    divorceRequests.delete(c.characterId);
    notify(p, 'red', 'Scheidung', "Du hast 'Nein' gesagt!");
    if (official) notify(official.player, 'red', 'Scheidung', `${fullName(c)} hat die Scheidung abgelehnt.`);
    return;
  }
  const partner = online(r.partnerId);
  if (!partner || !official || !nearTo(official, partner) || !nearTo(official, c)) {
    divorceRequests.delete(c.characterId);
    notify(p, 'red', 'Scheidung', 'Beide Partner müssen beim Beamten anwesend sein!');
    return;
  }
  divorceSecond.set(partner.characterId, c.characterId);
  divorceYesNo(partner, 'yesNo_divorceRequestSecond', fullName(c), c.characterId, divorceFee(false));
}

export async function answerDivorceSecond(p: IvPlayer, c: Character, id: number, state: number): Promise<void> {
  const expected = divorceSecond.get(c.characterId);
  divorceSecond.delete(c.characterId);
  if (expected === undefined || expected !== id) return;
  const r = liveRequest(id);
  const requester = online(id);
  if (!r || !requester || r.partnerId !== c.characterId || c.marriedCharacterId !== requester.characterId) return;
  if (state !== 1) {
    divorceRequests.delete(id);
    notify(p, 'red', 'Scheidung', "Du hast 'Nein' gesagt!");
    notify(requester.player, 'red', 'Scheidung', `${fullName(c)} hat der Scheidung nicht zugestimmt.`);
    const official = online(r.officialCharacterId);
    if (official) notify(official.player, 'red', 'Scheidung', `${fullName(c)} hat die Scheidung abgelehnt.`);
    return;
  }
  await requestDivorcePayment(requester);
}

async function requestDivorcePayment(requester: Character): Promise<void> {
  const r = liveRequest(requester.characterId);
  if (!r) return;
  const fee = divorceFee(r.unilateral);
  const other = await partnerName(r.partnerId);
  const kind = r.unilateral ? 'Einseitige Scheidung' : 'Scheidung';
  const finish = async (payer: Character) => {
    // Zwischen Anfrage und Zahlung kann sich etwas geändert haben → Fehler = Erstattung durch payment.ts
    const now = liveRequest(payer.characterId);
    if (!now || now !== r) throw new Error('Scheidungsantrag nicht mehr gültig');
    divorceRequests.delete(payer.characterId);
    await performDivorce(payer, r, fee);
  };
  if (fee <= 0) {
    try {
      await finish(requester);
    } catch (e) {
      log.error('Scheidung ohne Gebühr fehlgeschlagen', e);
      notify(requester.player, 'red', 'Scheidung', 'Die Scheidung konnte nicht durchgeführt werden.');
    }
    return;
  }
  requestPayment(requester, kind, `${kind} von ${other}`, fee, (payer) => finish(payer), () => {
    divorceRequests.delete(requester.characterId);
    const official = online(r.officialCharacterId);
    if (official) notify(official.player, 'red', 'Scheidung', `Die Scheidung von ${fullName(requester)} wurde nicht bezahlt.`);
  });
}

/** Ehe auflösen (DB-Transaktion), Gebühr an DOJ, beide benachrichtigen, Log */
export async function performDivorce(requester: Character, r: Pick<DivorceRequest, 'partnerId' | 'unilateral' | 'officialCharacterId'>, fee: number): Promise<void> {
  const partnerId = r.partnerId;
  await db().transaction(async (tx) => {
    const res = await tx.execute('UPDATE `characters` SET `marriedCharacterID` = NULL WHERE `id` = ? AND `marriedCharacterID` = ?', [requester.characterId, partnerId]);
    // Altbestand: im Speicher verheiratet, in der DB noch nicht (Bestand speicherte erst beim Charakter-Speichern)
    if (res.affectedRows === 0) await tx.execute('UPDATE `characters` SET `marriedCharacterID` = NULL WHERE `id` = ?', [requester.characterId]);
    await tx.execute('UPDATE `characters` SET `marriedCharacterID` = NULL WHERE `id` = ? AND `marriedCharacterID` = ?', [partnerId, requester.characterId]);
  });
  requester.marriedCharacterId = 0;
  requester.weddingAccept = false;
  requester.weddingCharacterId = 0;
  const partner = online(partnerId);
  if (partner && partner.marriedCharacterId === requester.characterId) {
    partner.marriedCharacterId = 0;
    partner.weddingAccept = false;
    partner.weddingCharacterId = 0;
  }
  const other = await partnerName(partnerId).catch(() => `#${partnerId}`);
  const official = online(r.officialCharacterId);
  if (fee > 0) {
    const text = `${r.unilateral ? 'Einseitige Scheidung' : 'Scheidung'} ${fullName(requester)} / ${other}`;
    const doj = fractionById(Fraction.DOJ);
    try {
      if (doj) await fractionTransaction(doj, text, fee, official?.characterId ?? requester.characterId);
      else await fractionBankTransaction(Fraction.DOJ, fee);
    } catch (e) {
      log.error(`Scheidungsgebühr ${fee}$ nicht an die GOV-Kasse gebucht (${text})`, e);
    }
  }
  log.info(
    `Scheidung: ${fullName(requester)} (#${requester.characterId}) von ${other} (#${partnerId}), ${r.unilateral ? 'einseitig' : 'einvernehmlich'}, Gebühr ${fee}$, GOV ${official ? `${fullName(official)} (#${official.characterId})` : `#${r.officialCharacterId}`}`,
  );
  notify(requester.player, 'green', 'Scheidung', `Du bist nun von ${other} geschieden.`);
  if (partner) notify(partner.player, r.unilateral ? 'yellow' : 'green', 'Scheidung', `${fullName(requester)} hat sich von dir scheiden lassen.`);
  if (official) notify(official.player, 'green', 'Scheidung', `Die Ehe von ${fullName(requester)} und ${other} wurde geschieden.`);
}

/** Für Tests */
export function clearDivorceState(): void {
  divorceRequests.clear();
  divorceFirst.clear();
  divorceSecond.clear();
}
