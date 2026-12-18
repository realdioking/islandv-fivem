import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { every } from '../core/timers';
import { players, type IvPlayer } from '../core/player';
import { world } from '../core/world';
import { ITEM_PHONE, onItemLeavesPocket } from '../inventory/item-effects';
import { addHistory, contactName, hasPhone, phoneOf, type CallHistoryEntry } from './data';
import { pairKey, setCallGroup } from '../voice/pma';
import { hasBlocked } from './blocks';
import { playRingtone } from './tones';

/**
 * PLY-10 Smartphone – Anrufe (RemoteEvent/Smartphone/SmartphoneCallEvent.cs).
 *
 * Leitstellen-Nummern 910–919 (und 999 für Spezialeinheiten) erreichen den Leitstellen-Dienst der Fraktion, nur für
 * Fraktionsmitglieder; ruft die Leitstelle an, sieht der Angerufene die Leitstellen-Nummer.
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-58: Annehmen prüfte nicht, wer annimmt – der Anrufer konnte seinen eigenen Anruf annehmen und war ohne
 *   Zutun des Angerufenen verbunden (Mithören). Der Server führt den Anruf jetzt als Sitzung; annehmen kann nur der
 *   Angerufene, auflegen nur ein Beteiligter.
 * - BUG-73: Verließ ein Gesprächspartner den Server, blieb der andere „im Gespräch“ und war bis zum Relog nicht
 *   mehr erreichbar. Jetzt wird der Anruf beendet.
 * - BUG-142: Port beendete Anrufe weder beim Tod (Bestand setDeath → ResetFunkAndCalls) noch beim Wegwerfen/Weitergeben
 *   des Handys (InventoryEvent.cs:870/1123/1903). Jetzt beides; beim Verschieben nur, wenn kein Handy mehr in der
 *   Tasche ist (ohne Handy in der Tasche kann man auch nicht telefonieren).
 * Die Sprachverbindung (Bestand: YacaVoiceServer.CallPlayer, client:yaca:phone) kommt mit PLY-09 über onCallVoice.
 *
 * CONF 15.12.2026 (Betreiberwunsch „ein weiteren button … um mehrere leute dem anruf hinzuzufügen aus der kontaktliste
 * oder nummer eintippen“): Jeder Teilnehmer eines angenommenen Gesprächs kann weitere Personen anrufen (bis
 * MAX_CONFERENCE Teilnehmer inkl. Klingelnde). Beim Eingeladenen klingelt es wie ein normaler Anruf; nimmt er an, kommt
 * er in denselben pma-Call-Channel. Sobald ein Dritter dazukommt, ist das Gespräch eine Konferenz: Wer auflegt, verlässt
 * nur selbst das Gespräch; es endet, wenn weniger als zwei übrig sind und niemand mehr klingelt. Leitstellen-Nummern sind
 * nicht zuschaltbar (deren Weiterleitung hängt am 1:1-Ablauf).
 */
/** CONF: höchstens so viele Teilnehmer (inkl. Klingelnde) */
export const MAX_CONFERENCE = 6;
/** CONF: Klingeln eines Eingeladenen endet nach dieser Zeit */
export const CONF_RING_MS = 30_000;
export interface PhoneCall {
  caller: Character;
  callee: Character;
  accepted: boolean;
  /** Phase 3 Lautsprecher: Charakter-IDs mit eingeschaltetem Lautsprecher */
  speakers: Set<number>;
  /** zuletzt je Empfänger (Charakter-ID) gemeldete Umstehende der Lautsprecher der anderen */
  sentListeners: Map<number, string>;
  /** CONF: Teilnehmer im Gespräch (nach Annahme Anrufer und Angerufener, dann Zugeschaltete) */
  members: Set<Character>;
  /** CONF: Eingeladene, bei denen es klingelt */
  invites: Map<number, { c: Character; timer: ReturnType<typeof setTimeout> }>;
  /** CONF: ein Dritter wurde je zugeschaltet → Sprache/Lautsprecher über Teilnehmerlisten statt Partner-Hooks */
  conference: boolean;
  /** CONF: Schlüssel des pma-Call-Channels (wie der 1:1-Hook: pairKey der ersten beiden) */
  key: string;
  /** PHONE3 18.12.2026: Verlaufseintrag des Angerufenen – endet das Gespräch ohne Annahme, gilt er als verpasst */
  calleeHistory?: CallHistoryEntry;
}
/** Phase 3: Umkreis, in dem Umstehende ein Lautsprecher-Gespräch hören und mitreden */
export const SPEAKER_RANGE = 4;
const SPEAKER_SYNC_MS = 1000;
const partnerOf = (call: PhoneCall, c: Character) => (call.caller === c ? call.callee : call.caller);
/** CONF: übrige Teilnehmer */
const othersOf = (call: PhoneCall, c: Character) => [...call.members].filter((x) => x !== c);

/** Lautsprecher umschalten (nur im angenommenen Gespräch); liefert den neuen Zustand oder null */
export function toggleSpeaker(c: Character): boolean | null {
  const call = active.get(c.characterId);
  if (!call?.accepted || !call.members.has(c)) return null; // CONF: nicht beim Klingeln als Eingeladener
  const on = !call.speakers.has(c.characterId);
  setSpeaker(call, c, on);
  return on;
}

function setSpeaker(call: PhoneCall, c: Character, on: boolean): void {
  if (on) call.speakers.add(c.characterId);
  else call.speakers.delete(c.characterId);
  // Umstehende erkennen den Lautsprecher am State-Bag und senden/hören zum Gesprächspartner (Konferenz: zu allen übrigen)
  if (call.conference) {
    c.player.setShared('speakerPartner', -1);
    c.player.setShared('speakerGroup', on ? othersOf(call, c).map((x) => x.player.id) : []);
  } else c.player.setShared('speakerPartner', on ? partnerOf(call, c).player.id : -1);
  c.player.triggerEvent('smartphone_speaker', on);
  if (!on) syncCallSpeakers(call);
}

/** Lautsprecher-Zuhörer eines Gesprächs: jeder Teilnehmer bekommt die Umstehenden aller anderen Lautsprecher */
function syncCallSpeakers(call: PhoneCall): void {
  if (!call.accepted) return;
  const parts = [...call.members];
  const partIds = new Set(parts.map((x) => x.player.id));
  const near = new Map<number, number[]>();
  for (const h of parts) {
    if (!call.speakers.has(h.characterId)) continue;
    near.set(
      h.characterId,
      players
        .inRange(h.player.position, SPEAKER_RANGE, h.player.dimension)
        .map((x) => x.id)
        .filter((x) => !partIds.has(x)),
    );
  }
  for (const c of parts) {
    const ids = new Set<number>();
    for (const [holder, list] of near) if (holder !== c.characterId) for (const id of list) ids.add(id);
    const json = JSON.stringify([...ids].sort((a, b) => a - b));
    if ((call.sentListeners.get(c.characterId) ?? '[]') === json) continue;
    call.sentListeners.set(c.characterId, json);
    c.player.triggerEvent('voice_speakerListeners', json);
  }
}

/** Gesprächspartner bekommen die Umstehenden der Lautsprecher als Sprachziel (sie sind meist außer Reichweite) */
export function syncSpeakers(): void {
  for (const call of new Set(active.values())) syncCallSpeakers(call);
}
const active = new Map<number, PhoneCall>();
type VoiceHook = (a: IvPlayer, b: IvPlayer, connected: boolean) => void;
const voiceHooks: VoiceHook[] = [];
/** PLY-09: Sprachverbindung bei Annahme/Ende */
export function onCallVoice(fn: VoiceHook): void {
  voiceHooks.push(fn);
}
export const callOf = (c: Character) => active.get(c.characterId);
export const inCall = (c: Character) => active.get(c.characterId)?.members.has(c) === true; // CONF: Eingeladene klingeln nur
export const resetCalls = () => active.clear();

const LEITSTELLE: Record<number, number> = { 910: 6, 911: 2, 912: 3, 913: 7, 914: 1, 915: 4, 916: 5, 917: 8, 918: 9, 919: 10 };
export function leitstelleNumber(fractionId: number): number {
  for (const [nr, f] of Object.entries(LEITSTELLE)) if (f === fractionId) return Number(nr);
  return -1;
}
const isLeitstelleCall = (n: number) => (n >= 910 && n <= 919) || n === 999;

function busy(p: IvPlayer, destroy: boolean): void {
  p.triggerEvent('sound_play', 'besetzt', 30, false);
  if (destroy) p.triggerEvent('smartphone_destroycall');
  p.triggerEvent('smartphone_noCall');
}

/** Klingeln starten (beide Seiten), Verlauf eintragen */
function ring(caller: Character, callee: Character, shownToCallee: string, shownToCaller: string, historyCaller: string, historyCallee: string): void {
  const call: PhoneCall = {
    caller,
    callee,
    accepted: false,
    speakers: new Set(),
    sentListeners: new Map(),
    members: new Set(),
    invites: new Map(),
    conference: false,
    key: pairKey(caller.player.id, callee.player.id),
  };
  active.set(caller.characterId, call);
  active.set(callee.characterId, call);
  callee.player.triggerEvent('smartphone_callData', caller.phoneNumber);
  caller.player.triggerEvent('smartphone_startCallMenu');
  callee.player.triggerEvent('smartphone_setCalledPhonePerson', shownToCallee);
  caller.player.triggerEvent('smartphone_setCalledPhonePerson', shownToCaller);
  playRingtone(callee); // PHONE2 16.12.2026: gewählter Klingelton
  caller.player.triggerEvent('sound_play', 'piepton', 20, true);
  call.calleeHistory = addHistory(callee, historyCallee, true);
  addHistory(caller, historyCaller, false);
}

/** Phase 3: weitere „besetzt“-Gründe (Gruppenanruf, phone/group-calls.ts) – ohne Import-Zyklus */
const busyChecks: ((c: Character) => boolean)[] = [];
export function addBusyCheck(fn: (c: Character) => boolean): void {
  busyChecks.push(fn);
}
const busyOther = (c: Character) => busyChecks.some((f) => f(c));

export function startCall(p: IvPlayer, c: Character, number: number): void {
  if (world.eventName === 'halloween') {
    p.triggerEvent('sound_play', 'piepton', 20, true);
    return;
  }
  // Audit 12.12.2026: keine stillen Abbrüche mehr (Client blieb im „Anrufen“-Zustand); Anrufer im Flugmodus/tot → kein Netz
  if (active.has(c.characterId) || !hasPhone(c) || busyOther(c) || c.flightMode || c.dead) return busy(p, false);

  if (isLeitstelleCall(number) && c.fractionId >= 1 && c.fractionId <= 10) {
    const target = number === 999 ? 99 : LEITSTELLE[number] ?? -1;
    const l = [...characters.values()].find(
      (x) => x.duty && x.isLeitstelle && (target === 99 ? x.specialduty && x.fractionId >= 1 && x.fractionId <= 10 : x.fractionId === target),
    );
    if (!l || l === c || active.has(l.characterId) || busyOther(l)) return busy(p, false);
    if (!hasPhone(l)) return busy(p, true);
    if (l.flightMode || l.dead) return busy(p, false); // Audit 12.12.2026: Tote sind nicht erreichbar
    ring(c, l, contactName(l, c.phoneNumber), String(number), String(number), String(c.phoneNumber));
    return;
  }

  const t = [...characters.values()].find((x) => x.phoneNumber === number);
  if (!t || t === c) return busy(p, false);
  if (active.has(t.characterId) || busyOther(t)) return busy(p, true);
  if (!hasPhone(t) || t.flightMode || t.dead) return busy(p, false); // Audit 12.12.2026: Tote sind nicht erreichbar
  // PHONE2 16.12.2026: blockierte Nummer – wie „nicht erreichbar“ (der Anrufer erfährt den Grund nicht)
  if (hasBlocked(t, c.phoneNumber)) return busy(p, false);
  let shown = c.phoneNumber;
  if (c.isLeitstelle) {
    const nr = leitstelleNumber(c.fractionId);
    if (nr !== -1) shown = nr;
  }
  ring(c, t, shown === c.phoneNumber ? contactName(t, shown) : String(shown), contactName(c, t.phoneNumber), String(t.phoneNumber), String(shown));
}

/** CONF: klingelt dieses Gespräch gerade bei c (Angerufener vor Annahme oder Eingeladener)? */
export function ringingFor(call: PhoneCall, c: Character): boolean {
  return (!call.accepted && call.callee === c) || call.invites.has(c.characterId);
}

export function acceptCall(c: Character): void {
  const call = active.get(c.characterId);
  if (!call) return;
  if (call.invites.has(c.characterId)) return acceptInvite(call, c);
  if (call.accepted || call.callee !== c) return;
  if (c.dead) return; // Audit 12.12.2026: Tote nehmen nicht ab
  call.accepted = true;
  call.members.add(call.caller);
  call.members.add(call.callee);
  const { caller, callee } = call;
  callee.player.triggerEvent('smartphone_callAccepted', caller.player.id);
  caller.player.triggerEvent('smartphone_callAccepted', callee.player.id);
  callee.player.triggerEvent('sound_stop');
  caller.player.triggerEvent('sound_stop');
  for (const h of voiceHooks) h(callee.player, caller.player, true);
}

export function endCall(c: Character): void {
  const call = active.get(c.characterId);
  if (!call) {
    c.player.triggerEvent('smartphone_destroycall');
    c.player.triggerEvent('sound_stop');
    return;
  }
  // CONF: Eingeladener lehnt ab / legt beim Klingeln auf → nur er fällt heraus
  if (call.invites.has(c.characterId)) return dropInvite(call, c);
  // CONF: in einer Konferenz verlässt nur der Auflegende das Gespräch, solange danach noch zwei übrig sind oder klingeln
  if (call.accepted && call.members.has(c) && call.members.size + call.invites.size > 2) return leaveConference(call, c);
  finishCall(call);
}

/** Ganzes Gespräch beenden (alle Teilnehmer und Klingelnden) */
function finishCall(call: PhoneCall): void {
  const everyone = new Set<Character>([call.caller, call.callee, ...call.members]);
  for (const x of call.members) if (call.speakers.has(x.characterId)) setSpeaker(call, x, false);
  for (const [, inv] of call.invites) clearTimeout(inv.timer);
  for (const [, inv] of call.invites) everyone.add(inv.c);
  call.invites.clear();
  if (!call.accepted && call.calleeHistory) call.calleeHistory.missed = true;
  for (const x of everyone) {
    if (active.get(x.characterId) !== call) continue;
    active.delete(x.characterId);
    x.player.triggerEvent('smartphone_destroycall');
    x.player.triggerEvent('sound_stop');
  }
  if (!call.accepted) return;
  if (!call.conference) {
    for (const h of voiceHooks) h(call.caller.player, call.callee.player, false);
    return;
  }
  setCallGroup(call.key, []);
  for (const x of call.members) {
    x.player.triggerEvent('voice_group', '[]');
    x.player.triggerEvent('voice_speakerListeners', '[]');
  }
  call.members.clear();
}

/* ---------- CONF 15.12.2026: Teilnehmer hinzufügen ---------- */

/** Teilnehmerliste fürs Anruffenster (Namen aus Sicht des Empfängers) */
function sendMembers(call: PhoneCall): void {
  const list = (to: Character) => [
    ...othersOf(call, to).map((x) => ({ name: contactName(to, x.phoneNumber), state: 'active' })),
    ...[...call.invites.values()].filter((i) => i.c !== to).map((i) => ({ name: contactName(to, i.c.phoneNumber), state: 'ringing' })),
  ];
  for (const x of call.members) x.player.triggerEvent('smartphone_callMembers', JSON.stringify(call.conference || call.invites.size ? list(x) : []));
}

/** Sprache der Konferenz: gemeinsamer Call-Channel, alle hören sich (voice_group), Lautsprecher an alle übrigen */
function syncConferenceVoice(call: PhoneCall): void {
  const parts = [...call.members];
  setCallGroup(call.key, parts.map((x) => x.player.id));
  for (const x of parts) {
    const others = othersOf(call, x).map((o) => o.player.id);
    x.player.triggerEvent('voice_call', -1);
    x.player.triggerEvent('voice_group', JSON.stringify(others));
    if (call.speakers.has(x.characterId)) {
      x.player.setShared('speakerPartner', -1);
      x.player.setShared('speakerGroup', others);
    }
  }
  syncCallSpeakers(call);
}

/** Person per Nummer zuschalten; liefert eine Fehlermeldung oder null */
export function addToCall(c: Character, number: number): string | null {
  const call = active.get(c.characterId);
  if (!call?.accepted || !call.members.has(c)) return 'Du bist in keinem laufenden Gespräch.';
  if (call.members.size + call.invites.size >= MAX_CONFERENCE) return `Höchstens ${MAX_CONFERENCE} Teilnehmer.`;
  if (isLeitstelleCall(number)) return 'Die Leitstelle kann nicht zugeschaltet werden.';
  const t = [...characters.values()].find((x) => x.phoneNumber === number);
  if (!t || t === c) return 'Kein Anschluss unter dieser Nummer.';
  if (call.members.has(t) || call.invites.has(t.characterId)) return 'Diese Person ist schon im Gespräch.';
  if (active.has(t.characterId) || busyOther(t)) return 'Besetzt.';
  if (!hasPhone(t) || t.flightMode || t.dead) return 'Die Person ist nicht erreichbar.';
  if (hasBlocked(t, c.phoneNumber)) return 'Die Person ist nicht erreichbar.'; // PHONE2: blockiert
  const timer = setTimeout(() => {
    if (call.invites.has(t.characterId)) dropInvite(call, t);
  }, CONF_RING_MS);
  call.invites.set(t.characterId, { c: t, timer });
  active.set(t.characterId, call);
  t.player.triggerEvent('smartphone_callData', c.phoneNumber);
  t.player.triggerEvent('smartphone_setCalledPhonePerson', `${contactName(t, c.phoneNumber)} (+${call.members.size - 1})`);
  playRingtone(t); // PHONE2: gewählter Klingelton
  addHistory(t, String(c.phoneNumber), true);
  addHistory(c, String(t.phoneNumber), false);
  sendMembers(call);
  return null;
}

function acceptInvite(call: PhoneCall, c: Character): void {
  if (c.dead) return;
  const inv = call.invites.get(c.characterId)!;
  clearTimeout(inv.timer);
  call.invites.delete(c.characterId);
  call.members.add(c);
  if (!call.conference) {
    call.conference = true;
    // bisherige Lautsprecher (1:1 über speakerPartner) auf die Teilnehmerliste umstellen
    for (const x of call.members) if (call.speakers.has(x.characterId)) x.player.setShared('speakerPartner', -1);
  }
  const first = othersOf(call, c)[0];
  c.player.triggerEvent('smartphone_callAccepted', first ? first.player.id : -1);
  c.player.triggerEvent('sound_stop');
  syncConferenceVoice(call);
  sendMembers(call);
}

function dropInvite(call: PhoneCall, c: Character): void {
  const inv = call.invites.get(c.characterId);
  if (inv) clearTimeout(inv.timer);
  call.invites.delete(c.characterId);
  if (active.get(c.characterId) === call) active.delete(c.characterId);
  c.player.triggerEvent('smartphone_destroycall');
  c.player.triggerEvent('sound_stop');
  if (call.members.size < 2 && call.invites.size === 0) return finishCall(call);
  sendMembers(call);
}

function leaveConference(call: PhoneCall, c: Character): void {
  if (call.speakers.has(c.characterId)) setSpeaker(call, c, false);
  c.player.setShared('speakerGroup', []);
  call.members.delete(c);
  call.sentListeners.delete(c.characterId);
  active.delete(c.characterId);
  c.player.triggerEvent('smartphone_destroycall');
  c.player.triggerEvent('sound_stop');
  if (!call.conference) {
    // Anrufer/Angerufener verlässt, während der erste Dritte noch klingelt: Partnerverbindung des 1:1 lösen
    call.conference = true;
    for (const x of call.members) if (call.speakers.has(x.characterId)) x.player.setShared('speakerPartner', -1);
  }
  c.player.triggerEvent('voice_call', -1);
  c.player.triggerEvent('voice_group', '[]');
  c.player.triggerEvent('voice_speakerListeners', '[]');
  if (call.members.size < 2 && call.invites.size === 0) return finishCall(call);
  syncConferenceVoice(call);
  sendMembers(call);
}

/** Kontakte für „Teilnehmer hinzufügen“ (nach Name sortiert) */
export function conferenceContacts(c: Character): { name: string; number: number }[] {
  return [...phoneOf(c).contacts.values()]
    .map((k) => ({ name: k.name, number: k.number }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .slice(0, 200);
}

export function registerPhoneCalls(): void {
  onItemLeavesPocket(ITEM_PHONE, (c) => {
    if (!c.inv.hasItem(ITEM_PHONE)) endCall(c);
  });
  onClient('smartphone_call', [arg.int(0, 2_147_483_647)] as const, (p, number) => {
    const c = characterOf(p);
    if (c) startCall(p, c, number);
  });
  // Bestand: (number) – die Gegenstelle kennt der Server
  onClient('smartphone_callAccept', [arg.optional(arg.any(), null)] as const, (p) => {
    const c = characterOf(p);
    if (c) acceptCall(c);
  });
  onClient('smartphone_hangup', [arg.optional(arg.any(), null)] as const, (p) => {
    const c = characterOf(p);
    if (c) endCall(c);
  });
  onClient('smartphone_toggleSpeaker', [], (p) => {
    const c = characterOf(p);
    if (c) toggleSpeaker(c);
  });
  // CONF 15.12.2026
  onClient('smartphone_callAdd', [arg.int(0, 2_147_483_647)] as const, (p, number) => {
    const c = characterOf(p);
    if (!c) return;
    const error = addToCall(c, number);
    p.triggerEvent('smartphone_callAddResult', error ?? '');
  });
  onClient('smartphone_callAddList', [], (p) => {
    const c = characterOf(p);
    if (c) p.triggerEvent('smartphone_callAddContacts', JSON.stringify(conferenceContacts(c)));
  });
  every('phoneSpeaker', SPEAKER_SYNC_MS, syncSpeakers);
  hooks.playerLeaving.add('phoneCalls', (p) => {
    const c = characterOf(p);
    if (c && active.has(c.characterId)) endCall(c);
  });
}
