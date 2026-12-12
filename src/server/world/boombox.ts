import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { createWorldObject } from '../core/world-entities';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { distance3 as d3 } from '../../shared/math';

/**
 * WRL-06 Boombox (Handler/Boombox/BoomboxHandler.cs, RemoteEvent/Boombox/BoomboxEvent.cs, ItemTools Item 127,
 * PressEEvent „boombox“).
 *
 * - Item 127 benutzen: ohne eigene Boombox und keine andere in 20 m → nach 5 s wird sie vor dem Spieler abgestellt
 *   (Objekt 1729911864, 0,7 m tiefer). Mit eigener Boombox in 1,5 m → nach 5 s wieder aufgehoben. Das Item bleibt.
 * - E an der eigenen Boombox (1,5 m) öffnet das Fenster; Play/Pause und Senderwechsel (zwei Sender) wie im Bestand.
 *
 * Abweichungen:
 * - BUG-98: Beim Aufheben blieb der Fortschrittsbalken stehen; Port blendet ihn aus.
 * - Der Ton lief im Bestand über einen TeamSpeak-Radiokanal (radio_requestSender/radio_setRadioName); den gibt es
 *   mit FiveM-Mumble nicht, siehe OPEN-W4. Senderwahl und Zustand bleiben serverseitig erhalten.
 */
const log = createLogger('boombox');

export const BOOMBOX_ITEM = 127;
const BOOMBOX_MODEL = 1729911864;
const USE_RANGE = 1.5;
const MIN_DISTANCE = 20;

/** Sender-IDs aus dem Bestand (TeamSpeak-Radiokanäle) */
export const SENDERS = {
  fireFm: { id: 'IV999L999S999', name: 'FireFM', genre: '90ger Jahre', image: 'FireFM.png' },
  slizzer: { id: 'IV333L333S333', name: 'SlizzerRizzer', genre: 'House', image: 'SlizzerRizzer.png' },
} as const;

export interface Boombox {
  ownerCharacterId: number;
  sender: string;
  active: boolean;
  pos: Vec3;
  obj: number;
}
export const boomboxes = new Map<number, Boombox>();


/** Daten für das Fenster: aktueller Sender oder leer */
export function senderData(b: Boombox): [string, string, string, boolean] {
  if (!b.active) return ['', '', 'none.png', false];
  const s = b.sender === SENDERS.slizzer.id ? SENDERS.slizzer : SENDERS.fireFm;
  return [s.name, s.genre, s.image, true];
}

/** boombox_leftSender / boombox_rightSender: im Bestand identisch – zwischen den beiden Sendern wechseln */
export function switchSender(b: Boombox): void {
  if (!b.active) return;
  if (b.sender === SENDERS.fireFm.id) b.sender = SENDERS.slizzer.id;
  else if (b.sender === SENDERS.slizzer.id) b.sender = SENDERS.fireFm.id;
}

function deleteBox(b: Boombox): void {
  setTimeout(() => {
    if (b.obj && DoesEntityExist(b.obj)) DeleteEntity(b.obj);
  }, 125);
}

export function useBoombox(p: IvPlayer, c: Character): void {
  if (!c.inv.hasItem(BOOMBOX_ITEM)) return;
  const own = boomboxes.get(c.characterId);
  if (own) {
    if (d3(p.position, own.pos) > USE_RANGE) return;
    if (!canStartUse(c)) return;
    startTimedUse(c, BOOMBOX_ITEM, {
      dict: 'amb@world_human_bum_wash@male@low@base',
      anim: 'base',
      flag: 1,
      ms: 5000,
      freeze: true,
      done: () => {
        c.itemUse = false;
        p.triggerEvent('progress_visible', false);
        if (boomboxes.get(c.characterId) !== own) return;
        deleteBox(own);
        boomboxes.delete(c.characterId);
      },
    });
    return;
  }
  for (const b of boomboxes.values()) {
    if (d3(b.pos, p.position) < MIN_DISTANCE) {
      notify(p, 'red', 'Boombox', 'Du kannst hier keine platzieren!');
      return;
    }
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, BOOMBOX_ITEM, {
    dict: 'amb@world_human_bum_wash@male@low@base',
    anim: 'base',
    flag: 1,
    ms: 5000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (boomboxes.has(c.characterId)) return;
      const { x, y, z } = p.position;
      const pos = { x, y, z: z - 0.7 };
      const obj = createWorldObject(BOOMBOX_MODEL, pos, p.heading);
      boomboxes.set(c.characterId, { ownerCharacterId: c.characterId, sender: '', active: false, pos, obj });
      log.debug(`Boombox von ${c.characterId} abgestellt`);
    },
  });
}

/** PressE: eigene Boombox öffnen. Wie im Bestand beendet jede Boombox in Reichweite die E-Kette (auch eine fremde). */
export function pressEBoombox(p: IvPlayer, c: Character): boolean {
  for (const b of boomboxes.values()) {
    if (d3(p.position, b.pos) > USE_RANGE) continue;
    if (b.ownerCharacterId === c.characterId) {
      p.triggerEvent('window_show', 'Boombox');
      p.triggerEvent('boombox_sendData', ...senderData(b));
      p.triggerEvent('mouse_set', true);
    }
    return true;
  }
  return false;
}

export function registerBoombox(): void {
  registerItemUse(BOOMBOX_ITEM, useBoombox);
  // Audit 12.12.2026: beim Verlassen Objekt löschen und Eintrag entfernen (Bestand: Boombox blieb verwaist stehen)
  hooks.playerLeaving.add('boombox', (p) => {
    const c = characterOf(p);
    const b = c && boomboxes.get(c.characterId);
    if (!b) return;
    deleteBox(b);
    boomboxes.delete(c.characterId);
  });
  onPressE('boombox', pressEBoombox);
  const withBox =
    (fn: (b: Boombox, p: IvPlayer) => void) =>
    (p: IvPlayer): void => {
      const c = characterOf(p);
      const b = c && boomboxes.get(c.characterId);
      if (b) fn(b, p);
    };
  const send = (b: Boombox, p: IvPlayer) => p.triggerEvent('boombox_sendData', ...senderData(b));
  for (const name of ['boombox_leftSender', 'boombox_rightSender']) {
    onClient(name, [], withBox((b, p) => {
      switchSender(b);
      send(b, p);
    }));
  }
  onClient('boombox_pause', [], withBox((b, p) => {
    if (!b.active) return;
    b.active = false;
    b.sender = '';
    send(b, p);
  }));
  onClient('boombox_play', [], withBox((b, p) => {
    if (b.active) return;
    b.active = true;
    b.sender = SENDERS.fireFm.id;
    send(b, p);
  }));
}
