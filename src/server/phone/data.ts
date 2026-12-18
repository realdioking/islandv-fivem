import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { characterOf, characters, localIso, type Character } from '../character/character';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';
import { dbNum as n } from '../core/db-values';

/**
 * PLY-10 Smartphone – Daten je Charakter: Kontakte, Chats, Anrufverlauf (CharacterHandler.loadContact/loadChat/
 * addContact/deleteContact/createChat/addChat, CharacterContactHandler, CharacterChatHandler,
 * CharacterCallHistoryHandler, Objects/Character.getContactName).
 */
const log = createLogger('phone');

export const PHONE_ITEM = 4;
/** Gerät nur mit „Ringle“ (Snake) */
export const RINGLE_ITEM = 234;

export interface Contact {
  id: number;
  number: number;
  name: string;
  favorite: boolean;
}
export interface ChatMessage {
  text: string;
  time: string;
  name: string;
  self: boolean;
  number: number;
}
export interface Chat {
  chatId: number;
  chatTime: Date;
  /** Nummer des Gegenübers */
  other: number;
  /** Bestand: removedFirst/removedSecond – hier aus Sicht des Charakters */
  firstIsOwn: boolean;
  removedFirst: boolean;
  removedSecond: boolean;
  loaded: boolean;
  messages: ChatMessage[];
}
export interface CallHistoryEntry {
  callNumber: string;
  incomming: boolean;
  callTime: Date;
  /** PHONE3 18.12.2026: eingehender Anruf, der nicht angenommen wurde (Anrufliste „Verpasst“) */
  missed?: boolean;
}
interface PhoneData {
  contacts: Map<number, Contact>;
  chats: Map<number, Chat>;
  history: CallHistoryEntry[];
}

const data = new Map<number, PhoneData>();

export function phoneOf(c: Character): PhoneData {
  let d = data.get(c.characterId);
  if (!d) {
    d = { contacts: new Map(), chats: new Map(), history: [] };
    data.set(c.characterId, d);
  }
  return d;
}
export const hasPhone = (c: Character) => c.inv.getItemAmount(PHONE_ITEM) > 0;
/** Telefon an und erreichbar (Item 4, kein Flugmodus) */
export const reachable = (c: Character) => hasPhone(c) && !c.flightMode;
export function characterByNumber(number: number): Character | undefined {
  if (number <= 0) return undefined;
  for (const c of characters.values()) if (c.phoneNumber === number) return c;
  return undefined;
}

/** Objects/Character.getContactName: Name aus den eigenen Kontakten, sonst die Nummer */
export function contactName(c: Character, number: number): string {
  if (c.phoneNumber !== number) {
    for (const k of phoneOf(c).contacts.values()) if (k.number === number) return k.name;
  }
  return String(number);
}

export const nowText = () => formatGermanDateTime(new Date());

export async function loadContacts(c: Character): Promise<void> {
  const contacts = new Map<number, Contact>();
  for (const r of await db().query('SELECT `id`, `number`, `name`, `favorite` FROM `character_contacts` WHERE `characterID` = ?', [c.characterId])) {
    contacts.set(n(r.id), { id: n(r.id), number: n(r.number), name: String(r.name ?? ''), favorite: n(r.favorite) !== 0 });
  }
  phoneOf(c).contacts = contacts;
}

function chatFromRow(c: Character, r: Record<string, unknown>): Chat {
  const first = n(r.firstNumber);
  const second = n(r.secondNumber);
  return {
    chatId: n(r.chatID),
    chatTime: parseDbDate(r.lastChatMsg) ?? new Date(),
    other: c.phoneNumber === first ? second : first,
    firstIsOwn: c.phoneNumber === first,
    removedFirst: n(r.deletedFirst) !== 0,
    removedSecond: n(r.deletedSecond) !== 0,
    loaded: false,
    messages: [],
  };
}

export async function loadChats(c: Character): Promise<void> {
  const chats = new Map<number, Chat>();
  if (c.phoneNumber > 0) {
    for (const r of await db().query('SELECT * FROM `character_chats` WHERE `firstNumber` = ? OR `secondNumber` = ?', [c.phoneNumber, c.phoneNumber])) {
      const chat = chatFromRow(c, r);
      chats.set(chat.chatId, chat);
    }
  }
  phoneOf(c).chats = chats;
}

/** Ist der Chat für diesen Charakter gelöscht? */
export const removedForOwn = (ch: Chat) => (ch.firstIsOwn ? ch.removedFirst : ch.removedSecond);
export function chatWith(c: Character, number: number): Chat | undefined {
  for (const ch of phoneOf(c).chats.values()) if (ch.other === number) return ch;
  return undefined;
}

/** CharacterChatHandler.loadChat: die letzten 30 Nachrichten, älteste zuerst */
export async function loadChatMessages(c: Character, ch: Chat): Promise<void> {
  if (ch.loaded) return;
  const rows = await db().query('SELECT `senderNumber`, `text`, `time` FROM `character_chats_msg` WHERE `chatID` = ? ORDER BY `id` DESC LIMIT 30', [ch.chatId]);
  // Bestand: „self“ verglich mit phoneNumber1, das bei neu empfangenen Chats das Gegenüber war (BUG-72)
  ch.messages = rows.reverse().map((r) => {
    const sender = n(r.senderNumber);
    const t = parseDbDate(r.time);
    return { number: sender, name: contactName(c, sender), self: sender === c.phoneNumber, text: String(r.text ?? ''), time: t ? formatGermanDateTime(t) : '' };
  });
  ch.loaded = true;
}

/** Nachricht in den Speicher eines Charakters übernehmen (nur wenn der Chat schon geladen ist – sonst kommt sie aus der DB) */
export function pushMessage(ch: Chat, msg: ChatMessage): void {
  if (ch.loaded) ch.messages.push(msg);
}

/** addMSG + updateLastMSG + gelöscht-Markierung zurücksetzen */
export async function storeMessage(chatId: number, sender: number, text: string, resetDeleted: boolean): Promise<void> {
  await db().execute('INSERT INTO `character_chats_msg` (`chatID`, `senderNumber`, `text`) VALUES (?, ?, ?)', [chatId, sender, text]);
  await db().execute('UPDATE `character_chats` SET `lastChatMsg` = ? WHERE `chatID` = ?', [toDbDateTime(new Date()), chatId]);
  if (resetDeleted) await db().execute('UPDATE `character_chats` SET `deletedFirst` = 0, `deletedSecond` = 0 WHERE `chatID` = ?', [chatId]);
}

/** createChat: neuen Chat anlegen und dem Charakter zuordnen */
export async function createChat(c: Character, other: number): Promise<Chat> {
  const [lo, hi] = other < c.phoneNumber ? [other, c.phoneNumber] : [c.phoneNumber, other];
  const res = await db().execute('INSERT INTO `character_chats` (`firstNumber`, `secondNumber`) VALUES (?, ?)', [lo, hi]);
  const chat: Chat = { chatId: res.insertId, chatTime: new Date(), other, firstIsOwn: lo === c.phoneNumber, removedFirst: false, removedSecond: false, loaded: true, messages: [] };
  phoneOf(c).chats.set(chat.chatId, chat);
  return chat;
}

/** addChat beim Empfänger: neu angelegten Chat übernehmen */
export function addReceivedChat(c: Character, chatId: number, other: number): Chat {
  const chat: Chat = { chatId, chatTime: new Date(), other, firstIsOwn: c.phoneNumber < other, removedFirst: false, removedSecond: false, loaded: true, messages: [] };
  phoneOf(c).chats.set(chatId, chat);
  return chat;
}

export function addHistory(c: Character, callNumber: string, incomming: boolean): CallHistoryEntry {
  const entry: CallHistoryEntry = { callNumber, incomming, callTime: new Date() };
  phoneOf(c).history.push(entry);
  return entry;
}
export const historyTime = (d: Date) => localIso(d);

export function registerPhoneData(): void {
  hooks.characterLoaded.add('phone', async (p: IvPlayer) => {
    const c = characterOf(p);
    if (!c) return;
    data.delete(c.characterId);
    await Promise.all([loadContacts(c), loadChats(c)]).catch((e) => log.error(`Telefondaten von Charakter ${c.characterId}`, e));
  });
  hooks.playerLeaving.add('phone', (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) data.delete(c.characterId);
  });
}

/** Für Tests */
export const resetPhoneData = () => data.clear();
