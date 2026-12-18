import { skillOf, skillText } from '../economy/farming-skill';
import { formatGermanDate } from '../../shared/datetime';
import { arg } from '../../shared/validation';
import { playAnimation, stopAnimation } from '../character/animation';
import { hideHandProp, showHandProp } from '../character/hand-props';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { allHouses } from '../housing/houses';
import { allVehicles } from '../vehicles/vehicle';
import {
  addReceivedChat,
  characterByNumber,
  chatWith,
  contactName,
  createChat,
  hasPhone,
  historyTime,
  loadChatMessages,
  loadContacts,
  nowText,
  phoneOf,
  pushMessage,
  removedForOwn,
  RINGLE_ITEM,
  reachable,
  storeMessage,
  type Chat,
} from './data';
import { newsList, taxiCallsFor } from './service';
import { bankData, phoneTransfer } from './banking';
import { dropCallsForFlightMode } from './call-keys';
import { Fraction } from '../../shared/fractions';
import { blockedByNumber } from './blocks';
import { playSmsTone } from './tones';

/**
 * PLY-10 Smartphone – Öffnen (PressF2Event), Apps, Kontakte, SMS, Verlauf, Banking, Navigation, Einstellungen,
 * Profil, Lifeinvader, Taxi (RemoteEvent/Smartphone/*.cs ohne Call/Service).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-57: `smartphone_editContact` schrieb den Namen ungeprüft ins SQL (Injection); Kontakt-Events prüfen jetzt
 *   den Besitz auch in der Datenbank. SMS gingen an die vom Client genannte Nummer; jetzt immer an das Gegenüber des
 *   eigenen Chats.
 * - BUG-72: Chat-Nachrichten wurden beim Empfänger vertauscht als „eigene“ angezeigt, nach dem Laden doppelt, und
 *   Löschen markierte immer die Seite des ersten Teilnehmers. Jetzt aus Sicht des Charakters.
 */
const log = createLogger('phone:apps');
const MAX_TEXT = 1000;

interface NavigationEntry {
  name: string;
  x: number;
  y: number;
}
/** LoadNavigation: Typ 1 Öffentliche Orte, 2 Jobs, 3 Fahrzeughändler */
const places: Record<1 | 2 | 3, NavigationEntry[]> = { 1: [], 2: [], 3: [] };
export async function loadNavigation(): Promise<void> {
  places[1] = [];
  places[2] = [];
  places[3] = [];
  const rows = await db().query('SELECT `name`, `x`, `y`, `type` FROM `navigation`');
  for (const r of rows) {
    const t = Number(r.type);
    if (t === 1 || t === 2 || t === 3) places[t].push({ name: String(r.name ?? ''), x: Number(r.x), y: Number(r.y) });
  }
  log.info(`Navigationsziele geladen (${rows.length})`);
}
export function setNavigation(list: (NavigationEntry & { type: number })[]): void {
  places[1] = list.filter((x) => x.type === 1);
  places[2] = list.filter((x) => x.type === 2);
  places[3] = list.filter((x) => x.type === 3);
}

/* ---------- Öffnen (F2) ---------- */
const PHONE_ANIM = ['amb@world_human_stand_mobile@male@text@idle_a', 'idle_a'] as const;
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;

export function openPhone(p: IvPlayer, c: Character): void {
  logKeypress(c.characterId, 'F2');
  if (c.isFishing) return;
  if (!hasPhone(c) && c.inv.getItemAmount(RINGLE_ITEM) < 1) return;
  if (!inVehicle(p)) {
    playAnimation(c, PHONE_ANIM[0], PHONE_ANIM[1], { flag: 49, duration: -1 });
    // 13.12.2026: Handy passend zur Animation in der Hand (character/hand-props.ts)
    showHandProp(p, 'phone');
  }
  p.triggerEvent('window_show', 'Smartphone');
  p.triggerEvent('mouse_set', true);
}

/* ---------- Apps ---------- */
/* ---------- Hintergrundbild ---------- */
/** Anzahl der Hintergründe (ui settings.vue/Smartphone.vue: 0 = Standard, 1–6 = Bilder bg1–bg6) */
export const WALLPAPER_COUNT = 15; // WALLPAPER2 18.12.2026: + 8 Bilder des Betreibers
const WALLPAPER_KEY = 'phone_wallpaper';
// je Charakter-Objekt (neu nach jedem Login), damit ein Relog den gespeicherten Wert wieder lädt
const wallpaperLoaded = new WeakSet<Character>();
async function loadWallpaper(c: Character): Promise<void> {
  if (wallpaperLoaded.has(c)) return;
  wallpaperLoaded.add(c);
  const rows = await db()
    .query<{ value: string }>('SELECT `value` FROM `account_setting` WHERE `account_id` = ? AND `key` = ?', [c.accountId, WALLPAPER_KEY])
    .catch(() => []);
  const id = Number(rows[0]?.value);
  if (Number.isInteger(id) && id >= 0 && id < WALLPAPER_COUNT) c.wallpaperId = id;
}

export function appList(c: Character): { id: number; name: string; window: string; image: string }[] {
  const apps: [string, string, string][] = [];
  if (c.inv.getItemAmount(RINGLE_ITEM) > 0) apps.push(['Ringle', 'snake', 'snake.png']);
  else {
    if (!c.flightMode) {
      // APPMERGE 15.12.2026 (Betreiberwunsch): Anrufverlauf ist ein Reiter der Anruf-App, Gruppen ein Reiter der Nachrichten-App
      apps.push(['Kontakte', 'contact', 'contact.png'], ['Anruf', 'phoneCall', 'call.png'], ['Nachrichten', 'messages', 'messages.png']);
      apps.push(['Service', 'service', 'service.png'], ['Banking', 'banking', 'banking.png'], ['Lifeinvader', 'lifeinvader', 'lifeinvader.png'], ['Navigation', 'navigation', 'navigation.png']);
      apps.push(['Fahrzeug Orten', 'vehNavigation', 'vehicle.png']);
      apps.push(['Wo ist?', 'whereis', 'whereis.svg']); // PHONE2 16.12.2026: Standortfreigaben (phone/whereis.ts)
      apps.push(['Lotto', 'lottery', 'lottery.svg']); // Staatslotterie (13.12.2026, economy/lottery.ts) – nur Anzeige, Kauf am Lotto-Stand
      apps.push(['Weazel News', 'weazelNews', 'weazelnews.svg']); // Weazel News (13.12.2026, business/weazel-news.ts)
      apps.push(['Kalender', 'calendar', 'calendar.svg']); // Saison- und Event-Kalender (13.12.2026, events/calendar.ts)
      apps.push(['Rennen', 'races', 'races.svg']); // Rennstrecken mit Bestzeiten (13.12.2026, races/races.ts)
      apps.push(['Wettbewerbe', 'competitions', 'competitions.svg']); // Angel-/Jagd-Ranglisten (13.12.2026, economy/competitions.ts)
    }
    apps.push(['Ringle', 'snake', 'ringle.png']);
    if (c.jobId === 5 && c.inJob) apps.push(['Taxi', 'taxi', 'taxi.png']);
    apps.push(['Einstellungen', 'settings', 'settings.png'], ['Profil', 'profil', 'profil.svg']);
  }
  return apps.map(([name, window, image], id) => ({ id, name, window, image }));
}

/* ---------- Kontakte ---------- */
export function contactList(c: Character) {
  // Bestand: String.Compare (kulturabhängig, ohne Groß/Klein-Vorrang) – hier localeCompare de
  return [...phoneOf(c).contacts.values()].map(({ id, name, number, favorite }) => ({ id, name, number, favorite })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
export async function addContact(c: Character, name: string, number: number): Promise<void> {
  await db().execute('INSERT INTO `character_contacts` (`characterID`, `number`, `name`) VALUES (?, ?, ?)', [c.characterId, number, name]);
  await loadContacts(c);
  // Audit 12.12.2026: neue Liste mit echter ID an die App (der lokal eingefügte Kontakt hatte id -1)
  c.player.triggerEvent('smartphone_setContacts', JSON.stringify(contactList(c)));
  notify(c.player, 'green', 'Kontakte', 'Du hast einen neuen Kontakt angelegt!');
}
export async function editContact(c: Character, id: number, name: string, number: number): Promise<void> {
  const k = phoneOf(c).contacts.get(id);
  if (!k) return;
  k.name = name;
  k.number = number;
  await db().execute('UPDATE `character_contacts` SET `number` = ?, `name` = ?, `favorite` = ? WHERE `id` = ? AND `characterID` = ?', [number, name, k.favorite ? 1 : 0, id, c.characterId]);
  notify(c.player, 'green', 'Kontakte', 'Du hast den Kontakt bearbeitet!');
}
export async function deleteContact(c: Character, id: number): Promise<void> {
  if (!phoneOf(c).contacts.delete(id)) return;
  await db().execute('DELETE FROM `character_contacts` WHERE `id` = ? AND `characterID` = ?', [id, c.characterId]);
  notify(c.player, 'red', 'Kontakte', 'Du hast den Kontakt gelöscht!');
}
export async function toggleFavorite(c: Character, id: number, state: boolean): Promise<void> {
  const k = phoneOf(c).contacts.get(id);
  if (!k) return;
  k.favorite = state;
  await db().execute('UPDATE `character_contacts` SET `number` = ?, `name` = ?, `favorite` = ? WHERE `id` = ? AND `characterID` = ?', [k.number, k.name, state ? 1 : 0, id, c.characterId]);
}

/* ---------- SMS ---------- */
export function chatMenu(c: Character) {
  return [...phoneOf(c).chats.values()]
    .filter((ch) => !removedForOwn(ch))
    .sort((a, b) => b.chatTime.getTime() - a.chatTime.getTime())
    .map((ch) => ({ name: contactName(c, ch.other), time: historyTime(ch.chatTime), chatID: ch.chatId, charID: ch.other }));
}

const locationText = (p: IvPlayer) => {
  const { x, y } = p.position;
  return `LOC$$${Math.round(x)}X${Math.round(y)}`;
};

/**
 * PHONE2 16.12.2026: Hat der Empfänger die Absendernummer blockiert, wird die SMS weder gespeichert noch zugestellt;
 * der Absender bekommt nur „nicht zugestellt“ (ohne Grund).
 */
async function smsBlocked(c: Character, to: number): Promise<boolean> {
  if (!(await blockedByNumber(to, c.phoneNumber))) return false;
  notify(c.player, 'red', 'SMS', 'Die SMS konnte nicht zugestellt werden.');
  return true;
}

/**
 * Gemeinsamer Teil von smartphone_sendSMS / sendSMSNavigation / sendLocationChat: Nachricht speichern, beim
 * Empfänger einfügen. `notifyText`: Name/Text an die geöffnete Oberfläche (insertNewText) mit oder ohne Chat-ID.
 */
async function deliver(c: Character, ch: Chat, text: string, insert: 'withChat' | 'withoutChat' | 'none'): Promise<void> {
  if (await smsBlocked(c, ch.other)) return;
  const time = nowText();
  pushMessage(ch, { number: c.phoneNumber, name: '', self: true, text, time });
  ch.chatTime = new Date();
  ch.removedFirst = false;
  ch.removedSecond = false;
  await storeMessage(ch.chatId, c.phoneNumber, text, true);
  const other = characterByNumber(ch.other);
  const och = other && phoneOf(other).chats.get(ch.chatId);
  if (!other || !och) return;
  och.removedFirst = false;
  och.removedSecond = false;
  const name = contactName(other, c.phoneNumber);
  pushMessage(och, { number: c.phoneNumber, name, self: false, text, time });
  // ISLAND3 15.12.2026: Absendernummer als 4. Wert – Klick auf die Dynamic Island öffnet damit den Chat (smartphone_getChat).
  // Standort-SMS (withoutChat) weiter ohne Chat-ID (null), damit die offene Chatansicht sie wie bisher nicht einfügt.
  if (insert === 'withChat') other.player.triggerEvent('smartphone_insertNewText', name, text, ch.chatId, c.phoneNumber);
  else if (insert === 'withoutChat') other.player.triggerEvent('smartphone_insertNewText', name, text, null, c.phoneNumber);
  if (hasPhone(other) && !other.flightMode) playSmsTone(other); // PHONE2: gewählter SMS-Ton
  och.chatTime = new Date();
}

export async function sendSms(c: Character, chatId: number, number: number, text: string): Promise<void> {
  if (c.phoneNumber === number) return;
  const ch = phoneOf(c).chats.get(chatId);
  if (ch) return deliver(c, ch, text, 'withChat');
  // Audit 12.12.2026: ohne Chat-ID (0) + Nummer wie die erste SMS eines neuen Chats (wie sendSmsNavigation)
  if (chatId === 0 && number > 0) await sendNewSms(c, number, text);
}
/**
 * Standort per SMS. Bestand: nur in einen offenen Chat (chatId). Fix 12.12.2026: In einem über die Kontakte neu
 * geöffneten Chat gibt es noch keine Chat-ID (die App schickte -1 → vom Server abgelehnt, oder sogar die ID des
 * zuletzt geöffneten Chats). Jetzt: chatId 0 + Nummer → wie die erste SMS eines neuen Chats (sendNewSms).
 */
export async function sendSmsNavigation(c: Character, chatId: number, number: number): Promise<void> {
  if (c.phoneNumber === number) return;
  const ch = phoneOf(c).chats.get(chatId);
  if (ch) return deliver(c, ch, locationText(c.player), 'withoutChat');
  if (chatId === 0 && number > 0) await sendNewSms(c, number, locationText(c.player));
}
export async function sendLocationChat(c: Character, number: number): Promise<void> {
  const ch = chatWith(c, number);
  if (c.phoneNumber === number) return;
  if (!ch) return notify(c.player, 'red', 'SMS', 'Du hast keinen Chat offen mit der Person!');
  c.player.triggerEvent('sound_play', 'sms', 30, false);
  await deliver(c, ch, locationText(c.player), 'none');
}

/**
 * Audit 12.12.2026: Chat-Anlage je Nummernpaar nacheinander – zwei gleichzeitige erste SMS (Doppelklick oder beide
 * Seiten zugleich) legten sonst zwei Chats für dasselbe Paar an.
 */
const chatLocks = new Map<string, Promise<void>>();
async function withChatLock(a: number, b: number, fn: () => Promise<void>): Promise<void> {
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  const run = (chatLocks.get(key) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  chatLocks.set(key, tail);
  try {
    await run;
  } finally {
    if (chatLocks.get(key) === tail) chatLocks.delete(key);
  }
}

/** smartphone_sendNewSMS: an bestehenden Chat anhängen oder neuen Chat anlegen */
export async function sendNewSms(c: Character, number: number, text: string): Promise<void> {
  if (number <= 0 || number === c.phoneNumber || c.phoneNumber <= 0) return;
  await withChatLock(c.phoneNumber, number, () => sendNewSmsLocked(c, number, text));
}

async function sendNewSmsLocked(c: Character, number: number, text: string): Promise<void> {
  if (await smsBlocked(c, number)) return;
  const time = nowText();
  const existing = chatWith(c, number);
  const other = characterByNumber(number);
  if (existing) {
    c.player.triggerEvent('Smartphone_sendInformationData', existing.chatId); // App kennt danach die Chat-ID
    pushMessage(existing, { number: c.phoneNumber, name: '', self: true, text, time });
    existing.chatTime = new Date();
    // Audit 12.12.2026: gelöschten Chat wieder einblenden (wie deliver), auch in der DB
    existing.removedFirst = false;
    existing.removedSecond = false;
    await storeMessage(existing.chatId, c.phoneNumber, text, true);
    const och = other && phoneOf(other).chats.get(existing.chatId);
    if (other && och) {
      och.removedFirst = false;
      och.removedSecond = false;
      const name = contactName(other, c.phoneNumber);
      pushMessage(och, { number: c.phoneNumber, name, self: false, text, time });
      // ISLAND3 15.12.2026: auch über „Neue SMS“ (bestehender Chat) Anzeige/Island beim Empfänger wie in deliver
      // (RageMP sendNewSms sendete hier nichts – Empfänger sah die SMS erst nach erneutem Öffnen)
      other.player.triggerEvent('smartphone_insertNewText', name, text, existing.chatId, c.phoneNumber);
      if (hasPhone(other)) playSmsTone(other);
      och.chatTime = new Date();
    }
    return;
  }
  const chat = await createChat(c, number);
  c.player.triggerEvent('Smartphone_sendInformationData', chat.chatId);
  pushMessage(chat, { number: c.phoneNumber, name: '', self: true, text, time });
  await storeMessage(chat.chatId, c.phoneNumber, text, false);
  if (other) {
    const och = addReceivedChat(other, chat.chatId, c.phoneNumber);
    const name = contactName(other, c.phoneNumber);
    pushMessage(och, { number: c.phoneNumber, name, self: false, text, time });
    // ISLAND3 15.12.2026: erste SMS eines neuen Chats – Island/Hinweis beim Empfänger; Chat-ID null, weil der Chat in der
    // offenen Nachrichten-App des Empfängers noch nicht gelistet ist (Klick auf die Island öffnet ihn über die Nummer)
    other.player.triggerEvent('smartphone_insertNewText', name, text, null, c.phoneNumber);
    if (hasPhone(other)) playSmsTone(other);
  }
}

export async function deleteChat(c: Character, chatId: number): Promise<void> {
  const ch = phoneOf(c).chats.get(chatId);
  if (!ch) return;
  if (ch.firstIsOwn) ch.removedFirst = true;
  else ch.removedSecond = true;
  await db().execute(`UPDATE \`character_chats\` SET \`${ch.firstIsOwn ? 'deletedFirst' : 'deletedSecond'}\` = 1 WHERE \`chatID\` = ?`, [chatId]);
}

/* ---------- Verlauf, Banking, Profil ---------- */
export function callHistory(c: Character) {
  return [...phoneOf(c).history]
    .sort((a, b) => b.callTime.getTime() - a.callTime.getTime())
    .map((h) => {
      const number = Number.parseInt(h.callNumber, 10) || 0;
      return { number, name: contactName(c, number), time: historyTime(h.callTime), incomming: h.incomming, missed: Boolean(h.missed) };
    });
}

const pad = (x: number) => String(x).padStart(2, '0');
export async function profileArgs(c: Character): Promise<unknown[]> {
  let fractionName = 'Keine Fraktion';
  if (c.fractionId !== 0) {
    const [f] = await db().query('SELECT `name` FROM `fraction` WHERE `id` = ? LIMIT 1', [c.fractionId]);
    if (f) fractionName = String(f.name ?? '');
  }
  let businessName = 'Kein Business';
  if (c.businessId !== 0) {
    const [b] = await db().query('SELECT `name` FROM `business` WHERE `id` = ? LIMIT 1', [c.businessId]);
    if (b) businessName = String(b.name ?? '');
  }
  let marriedName = '';
  if (c.marriedCharacterId !== 0) {
    const online = [...characters.values()].find((x) => x.characterId === c.marriedCharacterId);
    if (online) marriedName = `${online.firstname} ${online.lastname}`;
    else {
      const [m] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [c.marriedCharacterId]);
      if (m) marriedName = `${String(m.firstname)} ${String(m.lastname)}`;
    }
  }
  const s = c.frakSperre;
  const sperre = s ? `${pad(s.getDate())}.${pad(s.getMonth() + 1)}.${s.getFullYear()} ${pad(s.getHours())}:${pad(s.getMinutes())}` : '-';
  return [
    c.firstname ?? '',
    c.lastname ?? '',
    c.birthDate ? formatGermanDate(c.birthDate) : '-',
    c.phoneNumber,
    fractionName,
    c.fracRank,
    c.dienstnummer || '-',
    sperre,
    c.bankId || '-',
    businessName,
    marriedName || '-',
    c.healthInsurance ? 'Ja' : 'Nein',
    c.trainingLevel,
    c.createdDate ? formatGermanDate(c.createdDate) : '-', // 15.12.2026 Einreisedatum deutsch wie Geburtsdatum
    c.level,
    // Phase 3: Farming-Skill
    skillText(skillOf(c)),
  ];
}

/* ---------- Navigation ---------- */
export async function navigationData(c: Character) {
  const firm: NavigationEntry[] = [];
  if (c.inBusiness && c.businessId > 0) {
    const [b] = await db().query('SELECT `ownHouse` FROM `business` WHERE `id` = ?', [c.businessId]);
    if (b && Number(b.ownHouse)) {
      for (const h of allHouses()) {
        if (h.ownerBusinessId > 0 && h.ownerBusinessId === c.businessId) {
          firm.push({ name: 'Firmensitz', x: h.x, y: h.y });
          break;
        }
      }
    }
  }
  return [
    { name: 'Öffentliche Orte', input: places[1] },
    { name: 'Jobs', input: places[2] },
    { name: 'Fahrzeughändler', input: places[3] },
    { name: 'Firma', input: firm },
  ];
}

/** smartphone_requestVehicleNavigation: GPS-Fahrzeuge nach Zugriff */
export function vehicleNavigation(c: Character) {
  const own: NavigationEntry[] = [];
  const other: NavigationEntry[] = [];
  const fraction: NavigationEntry[] = [];
  const business: NavigationEntry[] = [];
  const tracked: NavigationEntry[] = [];
  for (const v of allVehicles()) {
    const { x, y } = v.position();
    const e = { name: `${v.displayName} ${v.id}`, x, y };
    if (c.characterId === v.ownerCharacterId && v.gps) own.push(e);
    if (v.gps && v.keys.has(c.characterId)) other.push(e);
    if (c.fractionId >= 1) {
      // Bestand: Item 316 (Störsender) im Fahrzeug verbirgt es nur in der Fraktionsliste
      if (!v.gloveBox.has(316) && !v.trunk.has(316)) {
        const vf = v.fractionId;
        const access = c.fractionId === vf || (c.specialduty && (vf === 2 || vf === 3 || vf === 6 || vf === 7)) || (c.fractionId === Fraction.FIB && vf >= 1 && vf <= 10);
        if (access && v.gps) fraction.push(e);
      }
    }
    if (c.inBusiness && c.businessId > 0 && v.ownerCharacterId === -2 && v.businessId === c.businessId && v.gps) business.push(e);
    if (c.fractionId === Fraction.FIB && v.sender) tracked.push(e);
  }
  const nav = [
    { input: own, name: 'Eigene Fahrzeuge' },
    { input: fraction, name: 'Fraktionsfahrzeuge' },
    { input: other, name: 'Schlüssel für Fahrzeug' },
    { input: business, name: 'Business Fahrzeuge' },
  ];
  if (c.fractionId === Fraction.FIB) nav.push({ input: tracked, name: 'Fahrzeuge mit Peilsender' });
  return nav;
}

/* ---------- Registrierung ---------- */
export function registerPhoneApps(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  /** Audit 12.12.2026: Senden nur mit Handy im Inventar und ohne Flugmodus (die Oberfläche allein ist kein Schutz) */
  const withPhone =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && reachable(c)) await fn(p, c, ...a);
    };
  const name = arg.str(128, 1);
  const number = arg.int(0, 2_147_483_647);
  const text = arg.str(MAX_TEXT, 1);

  onClient('press_f2', [], withChar(openPhone));
  onClient('press_f2_stop', [], withChar((p, c) => {
    hideHandProp(p); // 13.12.2026: Handy aus der Hand – auch wenn die Animation hier nicht gestoppt wird (Tod/Fesseln)
    // Audit 12.12.2026: kommt auch, wenn der Server das Handy schließt – Fessel-/Todesanimation nicht abbrechen
    if ((hasPhone(c) || c.inv.getItemAmount(RINGLE_ITEM) > 0) && !inVehicle(p) && !c.dead && !c.cuffed && !c.policeCuffed) stopAnimation(c);
  }));

  onClient('smartphone_requestApps', [], withChar((p, c) => p.triggerEvent('smartphone_setApps', JSON.stringify(appList(c)))));
  onClient('smartphone_requestSettings', [], withChar(async (p, c) => {
    await loadWallpaper(c);
    p.triggerEvent('smartphone_setSettings', c.flightMode, c.wallpaperId);
  }));
  onClient('smartphone_changeFlightMode', [arg.bool()] as const, withChar((p, c, state) => {
    c.flightMode = state;
    p.triggerEvent('smartphone_setSettings', c.flightMode, c.wallpaperId);
    // Kein Netz: laufende und klingelnde Anrufe enden (Betreiberwunsch 12.12.2026; Bestand lief weiter)
    if (state) dropCallsForFlightMode(c);
  }));
  // Bestand: nur im Speicher und ohne Wirkung; jetzt je Account gespeichert (account_setting) und auf dem Handy angezeigt
  onClient('smartphone_changeWallpaper', [arg.int(0, WALLPAPER_COUNT - 1)] as const, withChar(async (p, c, id) => {
    c.wallpaperId = id;
    wallpaperLoaded.add(c);
    p.triggerEvent('smartphone_setWallpaper', c.wallpaperId);
    await db()
      .execute('INSERT INTO `account_setting` (`account_id`, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [c.accountId, WALLPAPER_KEY, String(id)])
      .catch((e) => log.error('Handy-Hintergrund nicht gespeichert', e));
  }));

  onClient('smartphone_requestContacts', [], withChar((p, c) => p.triggerEvent('smartphone_setContacts', JSON.stringify(contactList(c)))));
  onClient('smartphone_addNewContact', [name, number] as const, withChar((_p, c, nm, nr) => addContact(c, nm, nr)));
  onClient('smartphone_editContact', [arg.int(0), name, number] as const, withChar((_p, c, id, nm, nr) => editContact(c, id, nm, nr)));
  onClient('smartphone_deleteContact', [arg.int(0)] as const, withChar((_p, c, id) => deleteContact(c, id)));
  onClient('smartphone_toggleFavorite', [arg.int(0), arg.bool()] as const, withChar((_p, c, id, state) => toggleFavorite(c, id, state)));

  onClient('smartphone_getChat', [number] as const, withChar((p, c, nr) => {
    const ch = chatWith(c, nr);
    if (ch) p.triggerEvent('smartphone_setChat', ch.chatId, nr);
    else setTimeout(() => p.triggerEvent('smartphone_createChat', nr), 250);
  }));
  onClient('smartphone_requestChats', [], withChar((p, c) => p.triggerEvent('smartphone_setSMSMenuData', JSON.stringify(chatMenu(c)))));
  onClient('smartphone_requestChat', [arg.int(0)] as const, withChar(async (p, c, chatId) => {
    const ch = phoneOf(c).chats.get(chatId);
    if (!ch) return;
    await loadChatMessages(c, ch);
    p.triggerEvent('smartphone_setSMSData', JSON.stringify(ch.messages));
  }));
  onClient('smartphone_deleteChat', [arg.int(0)] as const, withChar((_p, c, chatId) => deleteChat(c, chatId)));
  onClient('smartphone_sendSMS', [arg.int(0), number, text] as const, withPhone((_p, c, chatId, nr, t) => sendSms(c, chatId, nr, t)));
  onClient('smartphone_sendSMSNavigation', [arg.int(0), number] as const, withPhone((_p, c, chatId, nr) => sendSmsNavigation(c, chatId, nr)));
  onClient('smartphone_sendLocationChat', [number] as const, withPhone((_p, c, nr) => sendLocationChat(c, nr)));
  onClient('smartphone_sendNewSMS', [number, text] as const, withPhone((_p, c, nr, t) => sendNewSms(c, nr, t)));

  onClient('smartphone_requestHistory', [], withChar((p, c) => p.triggerEvent('smartphone_sendCallHistoryData', JSON.stringify(callHistory(c)))));
  onClient('smartphone_requestBanking', [], withChar((p, c) => p.triggerEvent('smartphone_responseBankData', bankData(c))));
  // Neu: Überweisung per Handy (1 % Gebühr, 1.000–1.000.000 $) – Prüfungen in phone/banking.ts
  onClient('smartphone_bankTransfer', [arg.str(64, 1), arg.num()] as const, withChar((p, c, recipient, amount) => {
    const ok = phoneTransfer(c, recipient, amount);
    p.triggerEvent('smartphone_responseBankData', bankData(c));
    p.triggerEvent('smartphone_bankTransferResult', ok);
  }), { cost: 3 });
  onClient('smartphone_requestProfil', [], withChar(async (p, c) => p.triggerEvent('smartphone_setProfil', ...(await profileArgs(c)))));
  onClient('smartphone_requestNavigation', [], withChar(async (p, c) => p.triggerEvent('smartphone_sendNavigation', JSON.stringify(await navigationData(c)))));
  onClient('smartphone_requestVehicleNavigation', [], withChar((p, c) => p.triggerEvent('smartphone_sendVehicleNavigation', JSON.stringify(vehicleNavigation(c)))));
  onClient('smartphone_requestNews', [], withChar((p) => p.triggerEvent('smartphone_setNewsData', JSON.stringify(newsList()))));
  onClient('smartphone_requestTaxi', [], withChar((p, c) => p.triggerEvent('smartphone_setTaxiData', JSON.stringify(taxiCallsFor(c.characterId)))));
}
