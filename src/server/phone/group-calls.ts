import { characterOf, characters, type Character } from '../character/character';
import { arg } from '../../shared/validation';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { isConnected, players, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { world } from '../core/world';
import { ITEM_PHONE, onItemLeavesPocket } from '../inventory/item-effects';
import { addBusyCheck, callOf, SPEAKER_RANGE } from './calls';
import { contactName, hasPhone } from './data';
import { groupById, setCallInfoProvider, type CallInfo } from './groups';
import { setCallGroup } from '../voice/pma';
import { playRingtone } from './tones';

/**
 * Phase 3 – Gruppenanrufe (ROADMAP „Handy: Gruppenanrufe, Gruppe anrufen“; ADR-028).
 * - Jedes Mitglied kann seine Gruppe anrufen: Es klingelt bei allen erreichbaren Mitgliedern (Handy, kein Flugmodus,
 *   nicht in einem anderen Gespräch). Wer annimmt, ist im Gespräch; läuft schon ein Gruppenanruf, tritt man bei.
 * - Klingeln endet nach RING_MS. Das Gespräch endet, wenn nur noch einer übrig ist und niemand mehr klingelt.
 * - Sprache: alle Teilnehmer hören sich gegenseitig in voller Lautstärke (Client voice_group).
 * - Ein Gruppenanruf und ein 1:1-Anruf schließen sich gegenseitig aus (addBusyCheck in calls.ts).
 * - Lautsprecher (wie im 1:1-Anruf): Umstehende im Umkreis SPEAKER_RANGE eines Teilnehmers mit Lautsprecher hören
 *   alle übrigen Teilnehmer und reden mit ihnen. Erkennung über den geschützten State-Bag speakerGroup (Server-IDs der
 *   übrigen Teilnehmer); die Teilnehmer bekommen die Umstehenden aller Lautsprecher als Sprachziel
 *   (voice_speakerListeners, jede Sekunde geprüft, nur bei Änderung gesendet).
 */
export const RING_MS = 30_000;

interface GroupCall {
  groupId: number;
  participants: Set<number>;
  ringing: Map<number, ReturnType<typeof setTimeout>>;
  /** Charakter-IDs mit Lautsprecher */
  speakers: Set<number>;
  /** zuletzt je Teilnehmer gesendete Umstehende */
  sentListeners: Map<number, string>;
}
const calls = new Map<number, GroupCall>();

const online = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId && c.loaded && isConnected(c.player));
export const groupCallOf = (characterId: number): GroupCall | undefined =>
  [...calls.values()].find((k) => k.participants.has(characterId) || k.ringing.has(characterId));
const busyElsewhere = (c: Character) => !!callOf(c) || !!groupCallOf(c.characterId);

function members(groupId: number): number[] {
  return [...(groupById(groupId)?.members.keys() ?? [])];
}
function refresh(groupId: number): void {
  for (const id of members(groupId)) online(id)?.player.triggerEvent('groups_changed', groupId);
  const k = calls.get(groupId);
  if (k) sendCallMembers(k);
}

/**
 * GRPWIN 15.12.2026 (Betreiber: Gruppenanruf soll „wie in einem normalen anruf funktionieren“): Teilnehmerliste fürs
 * Anruffenster (smartphoneApps/phoneCall.vue) – an Teilnehmer und Klingelnde, Namen aus Sicht des Empfängers.
 */
function sendCallMembers(k: GroupCall): void {
  const ids = [...k.participants, ...k.ringing.keys()];
  for (const to of ids) {
    const rc = online(to);
    if (!rc) continue;
    const list: { name: string; state: string }[] = [];
    for (const id of k.participants) if (id !== to) {
      const o = online(id);
      if (o) list.push({ name: contactName(rc, o.phoneNumber), state: 'active' });
    }
    for (const id of k.ringing.keys()) if (id !== to) {
      const o = online(id);
      if (o) list.push({ name: contactName(rc, o.phoneNumber), state: 'ringing' });
    }
    rc.player.triggerEvent('groups_callMembers', JSON.stringify(list));
  }
}

/** VOICE 14.12.2026: pma-voice-Call-Channel des Gruppenanrufs (alle Teilnehmer gemeinsam; leer = beendet) */
const voiceKey = (groupId: number) => `g:${groupId}`;

/** Sprachziele aller Teilnehmer neu setzen */
function syncVoice(k: GroupCall): void {
  const parts = [...k.participants].map(online).filter((c): c is Character => !!c);
  setCallGroup(voiceKey(k.groupId), parts.map((c) => c.player.id));
  for (const c of parts) {
    const others = parts.filter((o) => o !== c).map((o) => o.player.id);
    c.player.triggerEvent('voice_group', JSON.stringify(others));
    if (k.speakers.has(c.characterId)) c.player.setShared('speakerGroup', others);
  }
}

/** Eigenen Lautsprecher aus; beim Verlassen (leaving) auch die gemeldeten Umstehenden der anderen zurücksetzen */
function speakerOff(k: GroupCall, c: Character, leaving: boolean): void {
  if (k.speakers.delete(c.characterId)) {
    c.player.setShared('speakerGroup', []);
    c.player.triggerEvent('groups_speaker', false);
  }
  if (leaving && k.sentListeners.delete(c.characterId)) c.player.triggerEvent('voice_speakerListeners', '[]');
}

/** Lautsprecher im Gruppenanruf umschalten (nur als Teilnehmer); liefert den neuen Zustand oder null */
export function toggleGroupSpeaker(c: Character): boolean | null {
  const k = groupCallOf(c.characterId);
  if (!k?.participants.has(c.characterId)) return null;
  if (k.speakers.has(c.characterId)) {
    speakerOff(k, c, false);
    syncGroupSpeakers();
    return false;
  }
  k.speakers.add(c.characterId);
  c.player.triggerEvent('groups_speaker', true);
  syncVoice(k);
  syncGroupSpeakers();
  return true;
}

/** Teilnehmer bekommen die Umstehenden aller Lautsprecher (außer dem eigenen) als Sprachziel */
export function syncGroupSpeakers(): void {
  for (const k of calls.values()) {
    const parts = [...k.participants].map(online).filter((c): c is Character => !!c);
    const partIds = new Set(parts.map((c) => c.player.id));
    const near = new Map<number, number[]>();
    for (const h of parts) {
      if (!k.speakers.has(h.characterId)) continue;
      near.set(h.characterId, players.inRange(h.player.position, SPEAKER_RANGE, h.player.dimension).map((x) => x.id).filter((id) => !partIds.has(id)));
    }
    for (const c of parts) {
      const ids = new Set<number>();
      for (const [holder, list] of near) if (holder !== c.characterId) for (const id of list) ids.add(id);
      const json = JSON.stringify([...ids].sort((a, b) => a - b));
      if ((k.sentListeners.get(c.characterId) ?? '[]') === json) continue;
      k.sentListeners.set(c.characterId, json);
      c.player.triggerEvent('voice_speakerListeners', json);
    }
  }
}

/** Dynamic Island: Zustand des Gruppenanrufs (ringing | active | '') */
function island(characterId: number, state: '' | 'ringing' | 'active', groupId: number): void {
  // GRPCALL 15.12.2026: Gruppen-ID als 3. Wert – Klick auf die Island öffnet den Chat dieser Gruppe (Anrufleiste)
  online(characterId)?.player.triggerEvent('smartphone_islandCall', state, state ? (groupById(groupId)?.name ?? 'Gruppe') : '', state ? groupId : 0);
}

function stopRing(k: GroupCall, characterId: number): void {
  const t = k.ringing.get(characterId);
  if (t) clearTimeout(t);
  k.ringing.delete(characterId);
  online(characterId)?.player.triggerEvent('sound_stop');
  if (!k.participants.has(characterId)) island(characterId, '', k.groupId);
}

function endIfDone(k: GroupCall): void {
  if (k.participants.size >= 2 || (k.participants.size === 1 && k.ringing.size > 0)) return;
  for (const id of [...k.ringing.keys()]) stopRing(k, id);
  for (const id of k.participants) {
    const c = online(id);
    if (c) {
      speakerOff(k, c, true);
      c.player.triggerEvent('voice_group', '[]');
      c.player.triggerEvent('sound_stop');
      island(id, '', k.groupId);
      notify(c.player, 'yellow', 'Gruppenanruf', 'Der Gruppenanruf ist beendet.');
    }
  }
  k.participants.clear();
  calls.delete(k.groupId);
  setCallGroup(voiceKey(k.groupId), []);
}

export function startGroupCall(c: Character, groupId: number): string | null {
  const g = groupById(groupId);
  if (!g?.members.has(c.characterId)) return 'Du bist nicht in dieser Gruppe.';
  if (world.eventName === 'halloween') return 'Kein Netz.';
  if (!hasPhone(c) || c.flightMode || c.dead) return 'Kein Netz.';
  const running = calls.get(groupId);
  if (running) {
    if (running.participants.has(c.characterId)) return null;
    if (running.ringing.has(c.characterId)) return acceptGroupCall(c, groupId);
    if (busyElsewhere(c)) return 'Du telefonierst gerade.';
    running.participants.add(c.characterId);
    island(c.characterId, 'active', groupId);
    syncVoice(running);
    refresh(groupId);
    return null;
  }
  if (busyElsewhere(c)) return 'Du telefonierst gerade.';
  const k: GroupCall = { groupId, participants: new Set([c.characterId]), ringing: new Map(), speakers: new Set(), sentListeners: new Map() };
  for (const id of g.members.keys()) {
    if (id === c.characterId) continue;
    const o = online(id);
    if (!o || !hasPhone(o) || o.flightMode || o.dead || busyElsewhere(o)) continue; // Audit 12.12.2026: Tote nicht anklingeln
    k.ringing.set(id, setTimeout(() => declineGroupCall(o, groupId), RING_MS));
    playRingtone(o); // PHONE2 16.12.2026: gewählter Klingelton
    island(id, 'ringing', groupId);
    notify(o.player, 'yellow', 'Gruppenanruf', `„${g.name}“ ruft an – Handy (F2) → Gruppen.`, 10);
  }
  if (k.ringing.size === 0) {
    for (const t of k.ringing.values()) clearTimeout(t);
    return 'Niemand aus der Gruppe ist gerade erreichbar.';
  }
  calls.set(groupId, k);
  island(c.characterId, 'active', groupId);
  c.player.triggerEvent('sound_play', 'piepton', 20, true);
  refresh(groupId);
  return null;
}

export function acceptGroupCall(c: Character, groupId: number): string | null {
  const k = calls.get(groupId);
  if (!k?.ringing.has(c.characterId)) return 'Dieser Anruf ist vorbei.';
  if (!hasPhone(c) || c.flightMode || c.dead) return 'Kein Netz.'; // Audit 12.12.2026: Tote nehmen nicht ab
  if (callOf(c)) return 'Du telefonierst gerade.';
  k.participants.add(c.characterId);
  stopRing(k, c.characterId);
  island(c.characterId, 'active', groupId);
  for (const id of k.participants) online(id)?.player.triggerEvent('sound_stop');
  syncVoice(k);
  refresh(groupId);
  return null;
}

export function declineGroupCall(c: Character, groupId: number): void {
  const k = calls.get(groupId);
  if (!k?.ringing.has(c.characterId)) return;
  stopRing(k, c.characterId);
  endIfDone(k);
  refresh(groupId);
}

export function hangupGroupCall(c: Character): void {
  const k = groupCallOf(c.characterId);
  if (!k) return;
  if (k.ringing.has(c.characterId)) return declineGroupCall(c, k.groupId);
  speakerOff(k, c, true);
  k.participants.delete(c.characterId);
  island(c.characterId, '', k.groupId);
  c.player.triggerEvent('voice_group', '[]');
  c.player.triggerEvent('sound_stop');
  if (k.participants.size === 0) {
    for (const id of [...k.ringing.keys()]) stopRing(k, id);
    calls.delete(k.groupId);
    setCallGroup(voiceKey(k.groupId), []);
  } else {
    syncVoice(k);
    endIfDone(k);
  }
  refresh(k.groupId);
}

/** Wer die Gruppe verlässt oder entfernt wird, fliegt aus dem Gruppenanruf */
export function dropFromGroupCall(groupId: number, characterId: number): void {
  const k = calls.get(groupId);
  const c = online(characterId);
  if (!k || !c) return;
  if (k.participants.has(characterId) || k.ringing.has(characterId)) hangupGroupCall(c);
}

export function callInfo(groupId: number, characterId: number): CallInfo | null {
  const k = calls.get(groupId);
  if (!k) return null;
  return { participants: k.participants.size, inCall: k.participants.has(characterId), ringing: k.ringing.has(characterId) };
}

export function registerGroupCalls(): void {
  setCallInfoProvider(callInfo, dropFromGroupCall);
  addBusyCheck((c) => !!groupCallOf(c.characterId));
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) fn(p, c, ...a);
    };
  const id = arg.int(1, 2_147_483_647);
  const answer = (p: IvPlayer, error: string | null) => {
    if (error) p.triggerEvent('groups_error', error);
  };
  onClient('groups_call', [id] as const, withChar((p, c, gid) => answer(p, startGroupCall(c, gid))));
  onClient('groups_callAccept', [id] as const, withChar((p, c, gid) => answer(p, acceptGroupCall(c, gid))));
  onClient('groups_callDecline', [id] as const, withChar((_p, c, gid) => declineGroupCall(c, gid)));
  onClient('groups_callHangup', [], withChar((_p, c) => hangupGroupCall(c)));
  onClient('groups_callSpeaker', [], withChar((_p, c) => toggleGroupSpeaker(c)));
  every('groupSpeaker', 1000, syncGroupSpeakers);
  onItemLeavesPocket(ITEM_PHONE, (c) => {
    if (!c.inv.hasItem(ITEM_PHONE)) hangupGroupCall(c);
  });
  hooks.playerLeaving.add('groupCalls', (p) => {
    const c = characterOf(p);
    if (c) hangupGroupCall(c);
  });
}

/** Für Tests */
export function resetGroupCalls(): void {
  for (const k of calls.values()) for (const t of k.ringing.values()) clearTimeout(t);
  for (const id of calls.keys()) setCallGroup(voiceKey(id), []);
  calls.clear();
}
