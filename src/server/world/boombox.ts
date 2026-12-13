import { characterOf, type Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { every } from '../core/timers';
import { createWorldObject } from '../core/world-entities';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { distance3 as d3 } from '../../shared/math';
import type { BoomboxStream } from '../../shared/boombox';
import { arg, cleanText } from '../../shared/validation';

/**
 * WRL-06 Boombox (Handler/Boombox/BoomboxHandler.cs, RemoteEvent/Boombox/BoomboxEvent.cs, ItemTools Item 127,
 * PressEEvent „boombox“).
 *
 * - Item 127 benutzen: ohne eigene Boombox und keine andere in 20 m → nach 5 s wird sie vor dem Spieler abgestellt
 *   (Objekt 1729911864, 0,7 m tiefer). Mit eigener Boombox in 1,5 m → nach 5 s wieder aufgehoben. Das Item bleibt.
 * - E an der eigenen Boombox (1,5 m) öffnet das Fenster; Play/Pause und Senderwechsel wie im Bestand.
 *
 * Abweichungen:
 * - BUG-98: Beim Aufheben blieb der Fortschrittsbalken stehen; Port blendet ihn aus.
 * - OPEN-W4 (13.12.2026, Betreiber freigegeben): Der Ton lief im Bestand über TeamSpeak-Radiokanäle (zwei feste
 *   Sender FireFM/SlizzerRizzer). Jetzt echter Ton: Wiedergabe per HTML5-Audio im NUI (hud/BoomboxAudio.vue),
 *   Sender ausschließlich aus einer vom Admin gepflegten Liste (Tabelle boombox_station, V056, /boomboxsender) –
 *   keine frei eingebbaren URLs, damit Spieler-IPs nicht an beliebige fremde Server gehen. Zurück/Vor blättern
 *   jetzt richtungsabhängig durch die Liste (Bestand: beide Tasten identisch, nur zwei Sender). Neu: Lautstärke 0–100
 *   (boombox_setVolume). Der Server schickt den Zustand (Sender, Lautstärke, Startzeit, Ort) nur an Spieler derselben
 *   Dimension in Reichweite (Einstellung boombox.range, Standard 30 m); die Lautstärke nach Entfernung rechnet der
 *   Client (lineares Abklingen, shared/boombox.ts).
 * - Der 20-m-Mindestabstand gilt nur noch innerhalb derselben Dimension (Boomboxen in Interiors/anderen Dimensionen
 *   am gleichen Ort hören sich nicht).
 */
const log = createLogger('boombox');

export const BOOMBOX_ITEM = 127;
const BOOMBOX_MODEL = 1729911864;
const USE_RANGE = 1.5;
/** 13.12.2026 (Betreiberwunsch): Mindestabstand zwischen zwei Boomboxen live über /settings */
const MIN_DISTANCE = defineSetting({ key: 'boombox.minDistance', label: 'Boombox: Mindestabstand zu einer anderen (m)', category: 'Welt', type: 'int', default: 20, min: 0, max: 500, hint: '0 = kein Mindestabstand' });
/** Zuhörer verlassen die Reichweite erst 5 m außerhalb (kein Flackern an der Grenze) */
const LEAVE_MARGIN = 5;
const SYNC_MS = 1000;
export const MAX_STATIONS = 25;
export const STATION_NAME_MAX = 32;
export const STATION_URL_MAX = 500;

const R = defineRights('Boombox', {
  senders: { label: '/boomboxsender – Senderliste der Boombox verwalten', minRank: 6 },
});

export const BOOMBOX_RANGE = defineSetting({
  key: 'boombox.range',
  label: 'Boombox: Hörweite (m)',
  category: 'Welt',
  type: 'int',
  default: 30,
  min: 5,
  max: 100,
  hint: 'Lautstärke klingt linear bis zu dieser Entfernung ab',
});

/** Bilder der früheren Festsender, wenn ein Sender gleich heißt; sonst neutral */
const STATION_IMAGES: Record<string, string> = { firefm: 'FireFM.png', slizzerrizzer: 'SlizzerRizzer.png' };

export interface Station {
  id: number;
  name: string;
  url: string;
}
let stations: Station[] = [];
export const boomboxStations = (): readonly Station[] => stations;

export interface Boombox {
  ownerCharacterId: number;
  /** gewählter Sender (boombox_station.id), 0 = keiner */
  stationId: number;
  active: boolean;
  /** 0–100 */
  volume: number;
  /** Start der Wiedergabe (Date.now()) */
  startedAt: number;
  pos: Vec3;
  dimension: number;
  obj: number;
  /** Spieler-IDs, die den Zustand gerade haben */
  listeners: Set<number>;
}
export const boomboxes = new Map<number, Boombox>();

const stationOf = (b: Boombox): Station | undefined => stations.find((s) => s.id === b.stationId);

/** Daten für das Fenster: Sendername, Zusatz (Position in der Liste), Bild, läuft, Lautstärke */
export function senderData(b: Boombox): [string, string, string, boolean, number] {
  const s = stationOf(b);
  if (!b.active || !s) return ['', '', 'none.png', false, b.volume];
  const idx = stations.indexOf(s);
  return [s.name, `Sender ${idx + 1}/${stations.length}`, STATION_IMAGES[s.name.toLowerCase()] ?? 'none.png', true, b.volume];
}

/** boombox_leftSender (-1) / boombox_rightSender (+1): zum vorherigen/nächsten Sender der Liste */
export function switchSender(b: Boombox, dir: 1 | -1 = 1): void {
  if (!b.active || stations.length === 0) return;
  const idx = stations.findIndex((s) => s.id === b.stationId);
  const next = idx < 0 ? 0 : (idx + dir + stations.length) % stations.length;
  b.stationId = stations[next]!.id;
  b.startedAt = Date.now();
  pushState(b);
}

/* ---------- Ton an Spieler in Reichweite ---------- */

export function streamOf(b: Boombox): BoomboxStream | null {
  const s = stationOf(b);
  if (!b.active || !s) return null;
  return { id: b.ownerCharacterId, url: s.url, name: s.name, volume: b.volume, startedAt: b.startedAt, x: b.pos.x, y: b.pos.y, z: b.pos.z, range: BOOMBOX_RANGE.get() };
}

function stopFor(b: Boombox, playerId: number): void {
  players.find(playerId)?.triggerEvent('boombox_audioStop', b.ownerCharacterId);
}
function stopAll(b: Boombox): void {
  for (const id of b.listeners) stopFor(b, id);
  b.listeners.clear();
}

/** Zustand nach einer Änderung an alle aktuellen Zuhörer; ohne laufenden Sender wird gestoppt */
function pushState(b: Boombox): void {
  const st = streamOf(b);
  if (!st) {
    stopAll(b);
    return;
  }
  for (const id of b.listeners) players.find(id)?.triggerEvent('boombox_audio', st);
}

/**
 * Zuhörer abgleichen (jede Sekunde): wer in derselben Dimension in Reichweite ist, bekommt den Zustand; wer die
 * Reichweite (+5 m) oder die Dimension verlässt, bekommt den Stopp. Ohne laufende Boombox passiert nichts.
 */
export function syncBoomboxListeners(): void {
  const range = BOOMBOX_RANGE.get();
  for (const b of boomboxes.values()) {
    const st = streamOf(b);
    if (!st) {
      if (b.listeners.size > 0) stopAll(b);
      continue;
    }
    const now = new Set<number>();
    for (const p of players.all()) {
      const c = characterOf(p);
      if (!c?.loaded) continue;
      let inRange = false;
      try {
        inRange = p.dimension === b.dimension && d3(p.position, b.pos) <= range + (b.listeners.has(p.id) ? LEAVE_MARGIN : 0);
      } catch {
        inRange = false;
      }
      if (!inRange) continue;
      now.add(p.id);
      if (!b.listeners.has(p.id)) p.triggerEvent('boombox_audio', st);
    }
    for (const id of b.listeners) if (!now.has(id)) stopFor(b, id);
    b.listeners = now;
  }
}

function deleteBox(b: Boombox): void {
  stopAll(b);
  setTimeout(() => {
    if (b.obj && DoesEntityExist(b.obj)) DeleteEntity(b.obj);
  }, 125);
}

/* ---------- Senderliste (Admin) ---------- */

/**
 * Stream-URL prüfen: nur https, gültiger Host, keine Zugangsdaten, kein Leerraum, Länge begrenzt.
 * Liefert die normalisierte URL oder einen Fehlertext.
 */
export function checkStationUrl(raw: string): { url: string } | { error: string } {
  const text = raw.trim();
  if (text === '' || text.length > STATION_URL_MAX) return { error: `URL fehlt oder ist länger als ${STATION_URL_MAX} Zeichen.` };
  if (/[\s"'<>\\`]/.test(text)) return { error: 'URL enthält unzulässige Zeichen.' };
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { error: 'Keine gültige URL.' };
  }
  if (u.protocol !== 'https:') return { error: 'Nur https-Streams sind erlaubt.' };
  if (u.username !== '' || u.password !== '') return { error: 'Zugangsdaten in der URL sind nicht erlaubt.' };
  if (!u.hostname.includes('.')) return { error: 'Ungültiger Host.' };
  const url = u.toString();
  if (url.length > STATION_URL_MAX) return { error: `URL ist länger als ${STATION_URL_MAX} Zeichen.` };
  return { url };
}

/** Sendername: Steuerzeichen raus, Leerraum zusammenfassen, 1–32 Zeichen */
export function cleanStationName(raw: string): string | null {
  const name = cleanText(raw, STATION_NAME_MAX + 1);
  return name.length >= 1 && name.length <= STATION_NAME_MAX ? name : null;
}

export async function loadBoomboxStations(q: Queryable): Promise<number> {
  const rows = await q.query<{ id: number; name: string; url: string }>(
    'SELECT `id`, `name`, `url` FROM `boombox_station` WHERE `removed_at` IS NULL ORDER BY `id`',
  );
  const list: Station[] = [];
  for (const r of rows) {
    const checked = checkStationUrl(String(r.url));
    const name = cleanStationName(String(r.name));
    if ('error' in checked || !name) {
      log.warn(`Boombox-Sender ${r.id} ungültig (${'error' in checked ? checked.error : 'Name'}) – übersprungen`);
      continue;
    }
    list.push({ id: Number(r.id), name, url: checked.url });
  }
  stations = list.slice(0, MAX_STATIONS);
  return stations.length;
}

const DISCLAIMER = 'Hinweis: Der Betreiber ist für die Rechte (Lizenzen) an den eingetragenen Streams verantwortlich.';

export async function addStation(p: IvPlayer, rawName: string, rawUrl: string): Promise<string> {
  const name = cleanStationName(rawName);
  if (!name) return `Name fehlt oder ist länger als ${STATION_NAME_MAX} Zeichen.`;
  const checked = checkStationUrl(rawUrl);
  if ('error' in checked) return checked.error;
  if (stations.length >= MAX_STATIONS) return `Höchstens ${MAX_STATIONS} Sender.`;
  if (stations.some((s) => s.url === checked.url)) return 'Dieser Stream ist bereits eingetragen.';
  if (stations.some((s) => s.name.toLowerCase() === name.toLowerCase())) return 'Ein Sender mit diesem Namen existiert bereits.';
  const res = await db().execute('INSERT INTO `boombox_station` (`name`, `url`, `created_by`) VALUES (?, ?, ?)', [name, checked.url, p.accountId ?? -1]);
  const station: Station = { id: Number(res.insertId), name, url: checked.url };
  stations = [...stations, station];
  logAdmin(p, 'Boombox', `Boombox-Sender #${station.id} „${name}“ hinzugefügt`, false, { after: station });
  return '';
}

export async function removeStation(p: IvPlayer, id: number): Promise<string> {
  const station = stations.find((s) => s.id === id);
  if (!station) return `Sender #${id} gibt es nicht.`;
  await db().execute('UPDATE `boombox_station` SET `removed_at` = NOW(), `removed_by` = ? WHERE `id` = ? AND `removed_at` IS NULL', [p.accountId ?? -1, id]);
  stations = stations.filter((s) => s !== station);
  for (const b of boomboxes.values()) {
    if (b.stationId !== id) continue;
    b.active = false;
    b.stationId = 0;
    stopAll(b);
  }
  logAdmin(p, 'Boombox', `Boombox-Sender #${id} „${station.name}“ entfernt`, false, { before: station });
  return '';
}

/* ---------- Item, PressE, Fenster ---------- */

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
  const dimension = p.dimension;
  for (const b of boomboxes.values()) {
    if (b.dimension === dimension && d3(b.pos, p.position) < MIN_DISTANCE.get()) {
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
      const obj = createWorldObject(BOOMBOX_MODEL, pos, p.heading, 'Boombox');
      boomboxes.set(c.characterId, {
        ownerCharacterId: c.characterId, stationId: 0, active: false, volume: 50, startedAt: 0, pos, dimension: p.dimension, obj, listeners: new Set(),
      });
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

/** Play: ersten Sender der Liste starten (bzw. den zuletzt gewählten, falls noch vorhanden) */
export function playBoombox(b: Boombox, p: IvPlayer): void {
  if (b.active) return;
  if (stations.length === 0) {
    notify(p, 'red', 'Boombox', 'Es sind keine Sender eingerichtet.');
    return;
  }
  if (!stationOf(b)) b.stationId = stations[0]!.id;
  b.active = true;
  b.startedAt = Date.now();
  pushState(b);
  syncBoomboxListeners();
}

export function stopBoombox(b: Boombox): void {
  if (!b.active) return;
  b.active = false;
  stopAll(b);
}

export function setBoomboxVolume(b: Boombox, volume: number): void {
  const v = Math.min(100, Math.max(0, Math.round(volume)));
  if (v === b.volume) return;
  b.volume = v;
  pushState(b);
}

/** /boomboxsender list | add <URL> <Name> | remove <ID> */
export async function boomboxSenderCommand(p: IvPlayer, words: readonly string[]): Promise<void> {
  if (!can(p, R.senders)) return;
  const sub = (words[1] ?? '').toLowerCase();
  if (sub === 'list') {
    if (stations.length === 0) notify(p, 'yellow', 'Boombox', 'Keine Sender eingetragen.');
    for (const s of stations) notify(p, 'yellow', 'Boombox', `#${s.id} ${s.name} – ${s.url.length > 90 ? s.url.slice(0, 87) + '…' : s.url}`);
    notify(p, 'yellow', 'Boombox', DISCLAIMER);
    return;
  }
  if (sub === 'add' && words.length >= 4) {
    const err = await addStation(p, words.slice(3).join(' '), words[2]!);
    if (err) notify(p, 'red', 'Boombox', err);
    else notify(p, 'green', 'Boombox', `Sender hinzugefügt. ${DISCLAIMER}`, 20);
    return;
  }
  if (sub === 'remove' && words.length >= 3) {
    const id = tryInt(words[2]);
    const err = id === null ? 'Ungültige ID.' : await removeStation(p, id);
    if (err) notify(p, 'red', 'Boombox', err);
    else notify(p, 'green', 'Boombox', `Sender #${id} entfernt.`);
    return;
  }
  notify(p, 'yellow', 'Boombox', '/boomboxsender list | add <https-URL> <Name> | remove <ID>');
}

export function registerBoombox(): void {
  registerItemUse(BOOMBOX_ITEM, useBoombox);
  // Audit 12.12.2026: beim Verlassen Objekt löschen und Eintrag entfernen (Bestand: Boombox blieb verwaist stehen)
  hooks.playerLeaving.add('boombox', (p) => {
    for (const b of boomboxes.values()) b.listeners.delete(p.id);
    const c = characterOf(p);
    const b = c && boomboxes.get(c.characterId);
    if (!b) return;
    deleteBox(b);
    boomboxes.delete(c.characterId);
  });
  onPressE('boombox', pressEBoombox);
  const withBox =
    <A extends unknown[]>(fn: (b: Boombox, p: IvPlayer, ...args: A) => void) =>
    (p: IvPlayer, ...args: A): void => {
      const c = characterOf(p);
      const b = c && boomboxes.get(c.characterId);
      // Bedienung nur in Reichweite der eigenen Boombox (Fenster offen lassen und weglaufen zählt nicht)
      if (b && b.dimension === p.dimension && d3(p.position, b.pos) <= USE_RANGE + 1.5) fn(b, p, ...args);
    };
  const send = (b: Boombox, p: IvPlayer) => p.triggerEvent('boombox_sendData', ...senderData(b));
  onClient('boombox_leftSender', [], withBox((b, p) => {
    switchSender(b, -1);
    send(b, p);
  }));
  onClient('boombox_rightSender', [], withBox((b, p) => {
    switchSender(b, 1);
    send(b, p);
  }));
  onClient('boombox_pause', [], withBox((b, p) => {
    stopBoombox(b);
    send(b, p);
  }));
  onClient('boombox_play', [], withBox((b, p) => {
    playBoombox(b, p);
    send(b, p);
  }));
  onClient('boombox_setVolume', [arg.int(0, 100)] as const, withBox((b, p, volume: number) => {
    setBoomboxVolume(b, volume);
    send(b, p);
  }));
  command('/boomboxsender', ({ p, words }) => boomboxSenderCommand(p, words));
  // Reichweite geändert: Zuhörer bekommen den neuen Wert, der Abgleich passt die Menge an
  onSettingChange(BOOMBOX_RANGE.spec.key, () => {
    for (const b of boomboxes.values()) pushState(b);
  });
  every('boombox-audio', SYNC_MS, syncBoomboxListeners);
}
