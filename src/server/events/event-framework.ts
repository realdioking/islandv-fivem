import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel, takeTargetOrSelf } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { loadConfig } from '../core/config';
import { sendWebhook } from '../core/discord';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';

/**
 * Phase 3 – allgemeines Admin-Event-Framework (ROADMAP „Feiertage & Events“): für Events ohne eigenes Skript
 * (Rennen, Versteckspiel, Quiz …). Ein Event zur Zeit, nur im Speicher; Ergebnis geht an Admin-Log und Event-Webhook.
 *
 * Admin (/ev, Rang 6 oder Rolle eventver):
 *   create <Name>  – Event am eigenen Standort (Treffpunkt + Dimension) anlegen, Anmeldung offen, alle erfahren es
 *   close / open   – Anmeldung schließen / wieder öffnen
 *   tp             – alle Angemeldeten (online) zum Treffpunkt holen; ihr Standort wird gemerkt
 *   back           – alle Geholten an ihren gemerkten Standort zurück
 *   points <Vorname> <Nachname> <±Zahl> – Punkte vergeben/abziehen
 *   reward <Platz> <Betrag> – Geldpreis aufs Konto des Platzierten (Rang 7 oder eventver, höchstens 50.000 $, je Platz einmal)
 *   end            – Rangliste an Teilnehmer, Log und Webhook; Geholte zurück; Event beendet
 * Spieler: /eventjoin, /eventleave, /eventtop.
 * Grenze: Wer sich im Event ausloggt, erscheint beim nächsten Login am Eventort (Admin nutzt dann /ev back nicht mehr
 * für ihn – Standort beim Ausloggen wird wie überall gespeichert).
 */
const R = defineRights('Events', {
  manage: { label: '/ev – Admin-Event anlegen, Teilnehmer holen, Punkte, beenden', minRank: 6, roles: ['eventver'] },
  reward: { label: '/ev reward – Geldpreis an Platzierte auszahlen', minRank: 7, roles: ['eventver'] },
});

export const MAX_REWARD = 50_000;
/** 13.12.2026: Höchstbetrag einer Eventbelohnung live über /settings (Standard MAX_REWARD) */
const S_MAX_REWARD = defineSetting({ key: 'events.maxReward', label: 'Eventbelohnung: Höchstbetrag je Auszahlung ($)', category: 'Events', type: 'int', default: MAX_REWARD, min: 1, max: 10_000_000 });
const NAME_MAX = 40;

interface Participant {
  characterId: number;
  name: string;
  points: number;
  /** gemerkter Standort vor /ev tp */
  back?: { pos: Vec3; dimension: number };
}
export interface AdminEvent {
  name: string;
  host: string;
  meet: Vec3;
  dimension: number;
  open: boolean;
  participants: Map<number, Participant>;
  rewarded: Set<number>;
}
let current: AdminEvent | null = null;

const online = (characterId: number): Character | undefined => [...characters.values()].find((c) => c.characterId === characterId && c.loaded && isConnected(c.player));
const nameOf = (c: Character) => `${c.firstname} ${c.lastname}`;

export function ranking(ev: AdminEvent): Participant[] {
  return [...ev.participants.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

export function createEvent(host: Character, name: string): string | null {
  if (current) return `Es läuft bereits das Event „${current.name}“.`;
  const clean = name.replace(/[<>]/g, '').trim().slice(0, NAME_MAX);
  if (!clean) return 'Bitte einen Namen angeben.';
  current = { name: clean, host: nameOf(host), meet: host.player.position, dimension: host.player.dimension, open: true, participants: new Map(), rewarded: new Set() };
  for (const c of characters.values()) if (c.loaded && isConnected(c.player)) notify(c.player, 'yellow', 'Event', `Event „${clean}“: Anmeldung mit /eventjoin!`, 15);
  return null;
}

/** Audit 12.12.2026: Gewahrsam/Tod – solche Spieler holt ein Event-Teleport nicht heraus */
const restrained = (c: Character) => c.dead || c.cuffed || c.policeCuffed || c.inPrison || c.adminJail || c.cpjail;

export function join(c: Character): string | null {
  if (!current) return 'Gerade läuft kein Event.';
  if (restrained(c)) return 'Du kannst dich gerade nicht anmelden.';
  if (current.participants.has(c.characterId)) return 'Du bist bereits angemeldet.';
  if (!current.open) return 'Die Anmeldung ist geschlossen.';
  current.participants.set(c.characterId, { characterId: c.characterId, name: nameOf(c), points: 0 });
  return null;
}

export function leave(c: Character): string | null {
  const part = current?.participants.get(c.characterId);
  if (!current || !part) return 'Du bist bei keinem Event angemeldet.';
  if (part.back) sendBack(part);
  current.participants.delete(c.characterId);
  return null;
}

function sendBack(part: Participant): void {
  const c = online(part.characterId);
  if (!c || !part.back) return;
  c.player.dimension = part.back.dimension;
  c.player.position = part.back.pos;
  part.back = undefined;
}

/** Alle Angemeldeten zum Treffpunkt; liefert die Anzahl */
export function teleportAll(): number {
  if (!current) return 0;
  let n = 0;
  for (const part of current.participants.values()) {
    const c = online(part.characterId);
    if (!c || restrained(c)) continue;
    if (!part.back) part.back = { pos: c.player.position, dimension: c.player.dimension };
    c.player.dimension = current.dimension;
    c.player.position = current.meet;
    notify(c.player, 'yellow', 'Event', `Du wurdest zum Event „${current.name}“ gebracht.`);
    n++;
  }
  return n;
}

export function backAll(): number {
  if (!current) return 0;
  let n = 0;
  for (const part of current.participants.values()) {
    if (!part.back) continue;
    sendBack(part);
    n++;
  }
  return n;
}

export function addPoints(target: Character, delta: number): string | null {
  const part = current?.participants.get(target.characterId);
  if (!part) return 'Diese Person ist nicht angemeldet.';
  part.points += delta;
  return null;
}

export function reward(place: number, amount: number): { error: string } | { winner: Participant } {
  if (!current) return { error: 'Gerade läuft kein Event.' };
  const maxReward = S_MAX_REWARD.get();
  if (!Number.isInteger(amount) || amount <= 0 || amount > maxReward) return { error: `Betrag 1 bis ${maxReward} $.` };
  if (current.rewarded.has(place)) return { error: `Platz ${place} wurde schon belohnt.` };
  const winner = ranking(current)[place - 1];
  if (!winner) return { error: `Es gibt keinen Platz ${place}.` };
  const c = online(winner.characterId);
  if (!c) return { error: `${winner.name} ist nicht online.` };
  c.bankTransaction(`Event-Preis „${current.name}“ (Platz ${place})`, amount);
  current.rewarded.add(place);
  notify(c.player, 'green', 'Event', `Du hast für Platz ${place} $ ${amount} gewonnen!`);
  return { winner };
}

export function rankingText(ev: AdminEvent, top = 10): string {
  const list = ranking(ev).slice(0, top);
  return list.length ? list.map((p, i) => `${i + 1}. ${p.name} (${p.points})`).join(' · ') : 'Noch keine Teilnehmer.';
}

/** Event beenden: Rangliste melden, Geholte zurück; liefert die Rangliste als Text */
export function endEvent(): string | null {
  if (!current) return null;
  const ev = current;
  backAll();
  const text = rankingText(ev);
  for (const part of ev.participants.values()) {
    const c = online(part.characterId);
    if (c) notify(c.player, 'yellow', `Event „${ev.name}“ beendet`, text, 20);
  }
  sendWebhook(loadConfig().webhooks.events, 'Event', { title: ev.name, description: `Leitung: ${ev.host}\n${text.replace(/ · /g, '\n')}`, color: '11922714' });
  current = null;
  return text;
}

export const currentEvent = (): AdminEvent | null => current;

export function registerEventFramework(): void {
  command('/ev', ({ p, c, check, words }) => {
    if (!c || !can(p, R.manage)) return;
    const say = (ok: boolean, text: string) => notify(p, ok ? 'green' : 'red', 'Event', text);
    const action = check[1] ?? '';
    if (action === 'create') {
      const name = words.slice(2).join(' ');
      const error = createEvent(c, name);
      if (error) return say(false, error);
      logAdmin(p, 'Event', `${rpLabel(c)} hat das Event „${current!.name}“ angelegt`);
      return say(true, `Event „${current!.name}“ angelegt. Treffpunkt ist dein Standort.`);
    }
    if (!current) return say(false, 'Gerade läuft kein Event. /ev create <Name>');
    if (action === 'close' || action === 'open') {
      current.open = action === 'open';
      return say(true, current.open ? 'Anmeldung geöffnet.' : 'Anmeldung geschlossen.');
    }
    if (action === 'tp') return say(true, `${teleportAll()} Teilnehmer geholt.`);
    if (action === 'back') return say(true, `${backAll()} Teilnehmer zurückgebracht.`);
    if (action === 'points') {
      // PLAYERARG 16.12.2026: Vor- und Nachname oder Accountname
      const { target: t, used } = takeTargetOrSelf(check, c, 2, 1); // SELFTARGET: /ev points <±Zahl> = man selbst
      const delta = tryInt(check[2 + used]);
      if (!t || delta === null) return say(false, '/ev points [Vorname Nachname|Accountname] <±Zahl>');
      const error = addPoints(t, delta);
      return say(!error, error ?? `${nameOf(t)}: ${delta > 0 ? '+' : ''}${delta} Punkte`);
    }
    if (action === 'reward') {
      if (!can(p, R.reward)) return say(false, 'Keine Berechtigung für Geldpreise.');
      const place = tryInt(check[2]);
      const amount = tryInt(check[3]);
      if (place === null || amount === null) return say(false, '/ev reward <Platz> <Betrag>');
      const r = reward(place, amount);
      if ('error' in r) return say(false, r.error);
      logAdmin(p, 'Event', `${rpLabel(c)} hat ${r.winner.name} $ ${amount} für Platz ${place} im Event „${current.name}“ gegeben`, true);
      return say(true, `${r.winner.name} hat $ ${amount} erhalten.`);
    }
    if (action === 'end') {
      const name = current.name;
      const text = endEvent();
      logAdmin(p, 'Event', `${rpLabel(c)} hat das Event „${name}“ beendet: ${text ?? ''}`);
      return say(true, 'Event beendet.');
    }
    say(false, '/ev create|open|close|tp|back|points|reward|end');
  });
  command('/eventjoin', ({ p }) => {
    const c = characterOf(p);
    if (!c) return;
    const error = join(c);
    notify(p, error ? 'red' : 'green', 'Event', error ?? `Du bist für „${current!.name}“ angemeldet.`);
  });
  command('/eventleave', ({ p }) => {
    const c = characterOf(p);
    if (!c) return;
    const error = leave(c);
    notify(p, error ? 'red' : 'yellow', 'Event', error ?? 'Du hast dich abgemeldet.');
  });
  command('/eventtop', ({ p }) => {
    notify(p, 'yellow', current ? `Rangliste „${current.name}“` : 'Event', current ? rankingText(current) : 'Gerade läuft kein Event.', 15);
  });
}

/** Für Tests */
export function resetEventFramework(): void {
  current = null;
}
