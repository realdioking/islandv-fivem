import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import type { IvPlayer } from '../core/player';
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
  const call: PhoneCall = { caller, callee, accepted: false };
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

export function startCall(p: IvPlayer, c: Character, number: number): void {
  if (world.eventName === 'halloween') {
    p.triggerEvent('sound_play', 'piepton', 20, true);
    return;
  }
  if (active.has(c.characterId) || !hasPhone(c)) return;

  if (isLeitstelleCall(number) && c.fractionId >= 1 && c.fractionId <= 10) {
    const target = number === 999 ? 99 : LEITSTELLE[number] ?? -1;
    const l = [...characters.values()].find(
      (x) => x.duty && x.isLeitstelle && (target === 99 ? x.specialduty && x.fractionId >= 1 && x.fractionId <= 10 : x.fractionId === target),
    );
    if (!l || l === c || active.has(l.characterId)) return busy(p, false);
    if (!hasPhone(l)) return busy(p, true);
    if (l.flightMode) return busy(p, false);
    ring(c, l, contactName(l, c.phoneNumber), String(number), String(number), String(c.phoneNumber));
    return;
  }

  const t = [...characters.values()].find((x) => x.phoneNumber === number);
  if (!t || t === c) return busy(p, false);
  if (active.has(t.characterId)) return busy(p, true);
  if (!hasPhone(t) || t.flightMode) return busy(p, false);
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
  hooks.playerLeaving.add('phoneCalls', (p) => {
    const c = characterOf(p);
    if (c && active.has(c.characterId)) endCall(c);
  });
}
