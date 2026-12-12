import { arg } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';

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

const d3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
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
}
