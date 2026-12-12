import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { every } from '../core/timers';
import { players, type IvPlayer } from '../core/player';
import { world } from '../core/world';
import { ITEM_PHONE, onItemLeavesPocket } from '../inventory/item-effects';
import { addHistory, contactName, hasPhone } from './data';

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
 */
export interface PhoneCall {
  caller: Character;
  callee: Character;
  accepted: boolean;
  /** Phase 3 Lautsprecher: Charakter-IDs mit eingeschaltetem Lautsprecher */
  speakers: Set<number>;
  /** zuletzt an den Gesprächspartner gemeldete Zuhörer (je Lautsprecher-Seite) */
  sentListeners: Map<number, string>;
}
/** Phase 3: Umkreis, in dem Umstehende ein Lautsprecher-Gespräch hören und mitreden */
export const SPEAKER_RANGE = 4;
const SPEAKER_SYNC_MS = 1000;
const partnerOf = (call: PhoneCall, c: Character) => (call.caller === c ? call.callee : call.caller);

/** Lautsprecher umschalten (nur im angenommenen Gespräch); liefert den neuen Zustand oder null */
export function toggleSpeaker(c: Character): boolean | null {
  const call = active.get(c.characterId);
  if (!call?.accepted) return null;
  const on = !call.speakers.has(c.characterId);
  setSpeaker(call, c, on);
  return on;
}

function setSpeaker(call: PhoneCall, c: Character, on: boolean): void {
  const partner = partnerOf(call, c);
  if (on) call.speakers.add(c.characterId);
  else call.speakers.delete(c.characterId);
  // Umstehende erkennen den Lautsprecher am State-Bag und senden/hören zum Gesprächspartner
  c.player.setShared('speakerPartner', on ? partner.player.id : -1);
  c.player.triggerEvent('smartphone_speaker', on);
  if (!on) {
    call.sentListeners.delete(c.characterId);
    partner.player.triggerEvent('voice_speakerListeners', '[]');
  }
}

/** Gesprächspartner bekommt die Umstehenden des Lautsprechers als Sprachziel (er ist meist außer Reichweite) */
export function syncSpeakers(): void {
  for (const call of new Set(active.values())) {
    if (!call.accepted) continue;
    for (const id of call.speakers) {
      const holder = id === call.caller.characterId ? call.caller : call.callee;
      const partner = partnerOf(call, holder);
      const ids = players
        .inRange(holder.player.position, SPEAKER_RANGE, holder.player.dimension)
        .map((x) => x.id)
        .filter((x) => x !== holder.player.id && x !== partner.player.id)
        .sort((a, b) => a - b);
      const json = JSON.stringify(ids);
      if (call.sentListeners.get(id) === json) continue;
      call.sentListeners.set(id, json);
      partner.player.triggerEvent('voice_speakerListeners', json);
    }
  }
}
const active = new Map<number, PhoneCall>();
type VoiceHook = (a: IvPlayer, b: IvPlayer, connected: boolean) => void;
const voiceHooks: VoiceHook[] = [];
/** PLY-09: Sprachverbindung bei Annahme/Ende */
export function onCallVoice(fn: VoiceHook): void {
  voiceHooks.push(fn);
}
export const callOf = (c: Character) => active.get(c.characterId);
export const inCall = (c: Character) => active.get(c.characterId)?.accepted === true;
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
  const call: PhoneCall = { caller, callee, accepted: false, speakers: new Set(), sentListeners: new Map() };
  active.set(caller.characterId, call);
  active.set(callee.characterId, call);
  callee.player.triggerEvent('smartphone_callData', caller.phoneNumber);
  caller.player.triggerEvent('smartphone_startCallMenu');
  callee.player.triggerEvent('smartphone_setCalledPhonePerson', shownToCallee);
  caller.player.triggerEvent('smartphone_setCalledPhonePerson', shownToCaller);
  callee.player.triggerEvent('sound_play', 'call', 20, true);
  caller.player.triggerEvent('sound_play', 'piepton', 20, true);
  addHistory(callee, historyCallee, true);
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
  let shown = c.phoneNumber;
  if (c.isLeitstelle) {
    const nr = leitstelleNumber(c.fractionId);
    if (nr !== -1) shown = nr;
  }
  ring(c, t, shown === c.phoneNumber ? contactName(t, shown) : String(shown), contactName(c, t.phoneNumber), String(t.phoneNumber), String(shown));
}

export function acceptCall(c: Character): void {
  const call = active.get(c.characterId);
  if (!call || call.accepted || call.callee !== c) return;
  if (c.dead) return; // Audit 12.12.2026: Tote nehmen nicht ab
  call.accepted = true;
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
  for (const x of [call.caller, call.callee]) if (call.speakers.has(x.characterId)) setSpeaker(call, x, false);
  active.delete(call.caller.characterId);
  active.delete(call.callee.characterId);
  for (const x of [call.caller, call.callee]) {
    x.player.triggerEvent('smartphone_destroycall');
    x.player.triggerEvent('sound_stop');
  }
  if (call.accepted) for (const h of voiceHooks) h(call.caller.player, call.callee.player, false);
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
  every('phoneSpeaker', SPEAKER_SYNC_MS, syncSpeakers);
  hooks.playerLeaving.add('phoneCalls', (p) => {
    const c = characterOf(p);
    if (c && active.has(c.characterId)) endCall(c);
  });
}
