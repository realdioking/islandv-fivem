import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { isConnected, type IvPlayer } from '../core/player';
import { characterByNumber, contactName, hasPhone } from './data';

/**
 * Phase 3 – Gruppenchats im Handy (ROADMAP „Handy“: Main-Admin, Admins, Mitglieder, Verlassen/Übertragen; ADR-028).
 *
 * Rollen: 2 = Main-Admin (genau einer), 1 = Admin, 0 = Mitglied.
 * - Anlegen: wer ein Handy mit Nummer hat; Name 1–32 Zeichen; sofort weitere Nummern möglich.
 * - Hinzufügen und Umbenennen: Admins und Main-Admin. Entfernen: Main-Admin alle, Admins nur Mitglieder.
 * - Admin ernennen/entziehen und Main-Admin übertragen: nur der Main-Admin (er wird dabei Admin).
 * - Verlassen: jederzeit. Verlässt der Main-Admin die Gruppe, wird der dienstälteste Admin Main-Admin, sonst das
 *   dienstälteste Mitglied; ist niemand mehr da, wird die Gruppe gelöscht.
 * - Grenzen: MAX_MEMBERS je Gruppe, MAX_GROUPS je Charakter, Text bis MAX_TEXT Zeichen; Verlauf: letzte HISTORY.
 * - Mitgliedschaft hängt am Charakter; angezeigt werden Kontaktname bzw. Nummer wie bei SMS. Änderungen erscheinen
 *   als Systemzeile im Verlauf (Absendernummer 0).
 */
const log = createLogger('phone-groups');
/** Standardwerte; live über die Einstellungen (13.12.2026, Kategorie „Handy“) – bestehende größere Gruppen bleiben, es kommt nur niemand mehr dazu */
export const MAX_MEMBERS = 20;
export const MAX_GROUPS = 10;
const S_MAX_MEMBERS = defineSetting({ key: 'phoneGroups.maxMembers', label: 'Handy-Gruppen: Mitglieder je Gruppe (max.)', category: 'Handy', type: 'int', default: MAX_MEMBERS, min: 2, max: 200 });
const S_MAX_GROUPS = defineSetting({ key: 'phoneGroups.maxPerCharacter', label: 'Handy-Gruppen: Gruppen je Charakter (max.)', category: 'Handy', type: 'int', default: MAX_GROUPS, min: 1, max: 100 });
const NAME_MAX = 32;
const MAX_TEXT = 1000;
const HISTORY = 50;

export const ROLE = { member: 0, admin: 1, owner: 2 } as const;
export interface GroupMember {
  characterId: number;
  number: number;
  role: number;
  joined: number;
}
export interface PhoneGroup {
  id: number;
  name: string;
  members: Map<number, GroupMember>;
  lastMessage: number;
}
interface GroupMessage {
  senderId: number;
  number: number;
  text: string;
  time: Date;
}
export interface CallInfo {
  participants: number;
  inCall: boolean;
  ringing: boolean;
}
let callInfoOf: (groupId: number, characterId: number) => CallInfo | null = () => null;
let dropFromCall: (groupId: number, characterId: number) => void = () => undefined;
/** Gruppenanrufe (phone/group-calls.ts) melden sich hier an – ohne Import-Zyklus */
export function setCallInfoProvider(info: typeof callInfoOf, drop: typeof dropFromCall): void {
  callInfoOf = info;
  dropFromCall = drop;
}
const groups = new Map<number, PhoneGroup>();
/** Verlauf je Gruppe (nur geöffnete Gruppen werden geladen) */
const history = new Map<number, GroupMessage[]>();

export const groupById = (id: number) => groups.get(id);
export const groupsOf = (characterId: number): PhoneGroup[] => [...groups.values()].filter((g) => g.members.has(characterId));
const cleanName = (s: string) => s.replace(/[<>]/g, '').trim().slice(0, NAME_MAX);
const onlineById = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId && c.loaded && isConnected(c.player));
const ownerOf = (g: PhoneGroup) => [...g.members.values()].find((m) => m.role === ROLE.owner);

/**
 * 13.12.2026: Änderungen an Mitgliedern/Rollen je Gruppe nacheinander (wie withChatLock in phone/apps.ts). Vorher konnten
 * zwei gleichzeitige Übertragungen bzw. Übertragen + Verlassen über die awaits hinweg zwei Main-Admins erzeugen.
 */
const groupLocks = new Map<number, Promise<unknown>>();
async function withGroupLock<T>(groupId: number, fn: () => Promise<T>): Promise<T> {
  const run = (groupLocks.get(groupId) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  groupLocks.set(groupId, tail);
  try {
    return await run;
  } finally {
    if (groupLocks.get(groupId) === tail) groupLocks.delete(groupId);
  }
}

/* ---------- Laden ---------- */

export async function loadGroups(q: Queryable = db()): Promise<number> {
  const [rows, members] = await Promise.all([
    q.query<{ id: number; name: string; last_message: unknown }>('SELECT `id`, `name`, `last_message` FROM `phone_group`'),
    q.query<{ group_id: number; character_id: number; phone_number: number; role: number; joined_at: unknown }>(
      'SELECT `group_id`, `character_id`, `phone_number`, `role`, `joined_at` FROM `phone_group_member`',
    ),
  ]);
  groups.clear();
  history.clear();
  for (const r of rows) groups.set(Number(r.id), { id: Number(r.id), name: String(r.name), members: new Map(), lastMessage: parseDbDate(r.last_message)?.getTime() ?? 0 });
  for (const m of members) {
    const g = groups.get(Number(m.group_id));
    if (!g) continue;
    g.members.set(Number(m.character_id), { characterId: Number(m.character_id), number: Number(m.phone_number), role: Number(m.role), joined: parseDbDate(m.joined_at)?.getTime() ?? 0 });
  }
  return groups.size;
}

async function messagesOf(g: PhoneGroup): Promise<GroupMessage[]> {
  let list = history.get(g.id);
  if (!list) {
    const rows = await db().query<{ sender_character_id: number; sender_number: number; text: string; time: unknown }>(
      'SELECT `sender_character_id`, `sender_number`, `text`, `time` FROM `phone_group_msg` WHERE `group_id` = ? ORDER BY `id` DESC LIMIT ?',
      [g.id, HISTORY],
    );
    list = rows.reverse().map((r) => ({ senderId: Number(r.sender_character_id), number: Number(r.sender_number), text: String(r.text), time: parseDbDate(r.time) ?? new Date() }));
    history.set(g.id, list);
  }
  return list;
}

/* ---------- Anzeige ---------- */

const memberName = (viewer: Character, m: Pick<GroupMember, 'characterId' | 'number'>) => (m.characterId === viewer.characterId ? 'Ich' : contactName(viewer, m.number));

export function groupList(c: Character) {
  return groupsOf(c.characterId)
    .sort((a, b) => b.lastMessage - a.lastMessage)
    .map((g) => ({ id: g.id, name: g.name, role: g.members.get(c.characterId)!.role, members: g.members.size, time: g.lastMessage ? formatGermanDateTime(new Date(g.lastMessage)) : '', call: callInfoOf(g.id, c.characterId) }));
}

export async function groupView(c: Character, g: PhoneGroup) {
  const role = g.members.get(c.characterId)?.role ?? -1;
  const members = [...g.members.values()]
    .sort((a, b) => b.role - a.role || a.joined - b.joined)
    .map((m) => ({ charId: m.characterId, name: memberName(c, m), number: m.number, role: m.role }));
  const messages = (await messagesOf(g)).map((m) => ({
    system: m.number === 0,
    self: m.senderId === c.characterId && m.number !== 0,
    name: m.number === 0 ? 'System' : memberName(c, { characterId: m.senderId, number: m.number }),
    text: m.text,
    time: formatGermanDateTime(m.time),
  }));
  return { id: g.id, name: g.name, role, members, messages, call: callInfoOf(g.id, c.characterId) };
}

/** Alle Mitglieder online benachrichtigen, dass sich die Gruppe geändert hat (Liste/Chat neu laden) */
function changed(g: PhoneGroup, extra: number[] = []): void {
  for (const id of new Set([...g.members.keys(), ...extra])) onlineById(id)?.player.triggerEvent('groups_changed', g.id);
}

/* ---------- Nachrichten ---------- */

async function post(g: PhoneGroup, sender: Character | null, text: string): Promise<void> {
  const now = new Date();
  const msg: GroupMessage = { senderId: sender?.characterId ?? 0, number: sender ? sender.phoneNumber : 0, text, time: now };
  await db().execute('INSERT INTO `phone_group_msg` (`group_id`, `sender_character_id`, `sender_number`, `text`) VALUES (?, ?, ?, ?)', [g.id, msg.senderId, msg.number, text]);
  await db().execute('UPDATE `phone_group` SET `last_message` = NOW() WHERE `id` = ?', [g.id]);
  g.lastMessage = now.getTime();
  const list = history.get(g.id);
  if (list) {
    list.push(msg);
    if (list.length > HISTORY) list.shift();
  }
  for (const m of g.members.values()) {
    if (sender && m.characterId === sender.characterId) continue;
    const o = onlineById(m.characterId);
    if (!o || !hasPhone(o)) continue;
    const name = sender ? contactName(o, sender.phoneNumber) : 'System';
    o.player.triggerEvent('groups_newMessage', g.id, name, text, formatGermanDateTime(now), !sender, g.name);
    if (sender && !o.flightMode) o.player.triggerEvent('sound_play', 'sms', 30, false);
  }
}

export async function sendGroupMessage(c: Character, groupId: number, text: string): Promise<string | null> {
  const g = groups.get(groupId);
  if (!g?.members.has(c.characterId)) return 'Du bist nicht in dieser Gruppe.';
  if (!hasPhone(c) || c.flightMode) return 'Kein Netz.';
  const t = text.trim().slice(0, MAX_TEXT);
  if (!t) return 'Leere Nachricht.';
  const own = g.members.get(c.characterId)!;
  if (own.number !== c.phoneNumber && c.phoneNumber > 0) {
    own.number = c.phoneNumber;
    await db().execute('UPDATE `phone_group_member` SET `phone_number` = ? WHERE `group_id` = ? AND `character_id` = ?', [c.phoneNumber, g.id, c.characterId]);
  }
  await post(g, c, t);
  return null;
}

/* ---------- Mitglieder ---------- */

/** Charakter zu einer Nummer (online oder aus der Datenbank) */
async function resolveNumber(number: number): Promise<{ characterId: number; number: number } | null> {
  if (number <= 0) return null;
  const online = characterByNumber(number);
  if (online) return { characterId: online.characterId, number };
  const rows = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `phoneNumber` = ? LIMIT 1', [number]);
  return rows[0] ? { characterId: Number(rows[0].id), number } : null;
}

/** Audit 12.12.2026: Platz sofort im Speicher belegen (Prüfung + Belegung ohne await dazwischen), bei DB-Fehler zurücknehmen */
async function insertMember(g: PhoneGroup, m: GroupMember): Promise<void> {
  g.members.set(m.characterId, m);
  try {
    await db().execute('INSERT INTO `phone_group_member` (`group_id`, `character_id`, `phone_number`, `role`) VALUES (?, ?, ?, ?)', [g.id, m.characterId, m.number, m.role]);
  } catch (e) {
    if (g.members.get(m.characterId) === m) g.members.delete(m.characterId);
    throw e;
  }
}

export async function createGroup(c: Character, name: string, numbers: number[]): Promise<{ error: string } | { group: PhoneGroup }> {
  if (!hasPhone(c) || c.phoneNumber <= 0) return { error: 'Du brauchst ein Handy mit Nummer.' };
  const clean = cleanName(name);
  if (!clean) return { error: 'Bitte einen Gruppennamen angeben.' };
  const maxGroups = S_MAX_GROUPS.get();
  if (groupsOf(c.characterId).length >= maxGroups) return { error: `Du bist schon in ${maxGroups} Gruppen.` };
  const res = await db().execute('INSERT INTO `phone_group` (`name`) VALUES (?)', [clean]);
  // Audit 12.12.2026: nach dem await erneut prüfen (gleichzeitiges Erstellen)
  if (groupsOf(c.characterId).length >= maxGroups) {
    await db().execute('DELETE FROM `phone_group` WHERE `id` = ?', [res.insertId]);
    return { error: `Du bist schon in ${maxGroups} Gruppen.` };
  }
  const g: PhoneGroup = { id: res.insertId, name: clean, members: new Map(), lastMessage: Date.now() };
  groups.set(g.id, g);
  await insertMember(g, { characterId: c.characterId, number: c.phoneNumber, role: ROLE.owner, joined: Date.now() });
  await post(g, null, `${c.phoneNumber} hat die Gruppe „${clean}“ erstellt.`);
  for (const nr of [...new Set(numbers)].slice(0, S_MAX_MEMBERS.get() - 1)) {
    if (nr === c.phoneNumber) continue;
    const error = await addMember(c, g.id, nr);
    if (error) log.info(`Gruppe ${g.id}: ${nr} nicht hinzugefügt (${error})`);
  }
  return { group: g };
}

export function addMember(c: Character, groupId: number, number: number): Promise<string | null> {
  return withGroupLock(groupId, () => addMemberLocked(c, groupId, number));
}
async function addMemberLocked(c: Character, groupId: number, number: number): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  if (me.role < ROLE.admin) return 'Nur Admins können Mitglieder hinzufügen.';
  if (g.members.size >= S_MAX_MEMBERS.get()) return `Die Gruppe ist voll (${S_MAX_MEMBERS.get()}).`;
  const t = await resolveNumber(number);
  if (!t) return `Die Nummer ${number} ist nicht vergeben.`;
  // Audit 12.12.2026: nach dem await erneut prüfen (Gruppe/Recht/Größe können sich geändert haben)
  const meNow = groups.get(groupId) === g ? g.members.get(c.characterId) : undefined;
  if (!meNow) return 'Du bist nicht in dieser Gruppe.';
  if (meNow.role < ROLE.admin) return 'Nur Admins können Mitglieder hinzufügen.';
  if (g.members.size >= S_MAX_MEMBERS.get()) return `Die Gruppe ist voll (${S_MAX_MEMBERS.get()}).`;
  if (g.members.has(t.characterId)) return 'Die Person ist schon in der Gruppe.';
  if (groupsOf(t.characterId).length >= S_MAX_GROUPS.get()) return `Die Person ist schon in ${S_MAX_GROUPS.get()} Gruppen.`;
  await insertMember(g, { characterId: t.characterId, number: t.number, role: ROLE.member, joined: Date.now() });
  await post(g, null, `${t.number} wurde von ${c.phoneNumber} hinzugefügt.`);
  changed(g);
  return null;
}

async function deleteMember(g: PhoneGroup, characterId: number): Promise<void> {
  dropFromCall(g.id, characterId);
  await db().execute('DELETE FROM `phone_group_member` WHERE `group_id` = ? AND `character_id` = ?', [g.id, characterId]);
  g.members.delete(characterId);
}

async function setRoleDb(g: PhoneGroup, m: GroupMember, role: number): Promise<void> {
  m.role = role;
  await db().execute('UPDATE `phone_group_member` SET `role` = ? WHERE `group_id` = ? AND `character_id` = ?', [role, g.id, m.characterId]);
}

export function removeMember(c: Character, groupId: number, characterId: number): Promise<string | null> {
  return withGroupLock(groupId, () => removeMemberLocked(c, groupId, characterId));
}
async function removeMemberLocked(c: Character, groupId: number, characterId: number): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  const t = g?.members.get(characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  if (!t) return 'Die Person ist nicht in der Gruppe.';
  if (characterId === c.characterId) return 'Zum Verlassen „Gruppe verlassen“ nutzen.';
  if (me.role === ROLE.owner || (me.role === ROLE.admin && t.role === ROLE.member)) {
    await deleteMember(g, characterId);
    await post(g, null, `${t.number} wurde von ${c.phoneNumber} entfernt.`);
    changed(g, [characterId]);
    return null;
  }
  return me.role === ROLE.admin ? 'Admins können nur Mitglieder entfernen.' : 'Nur Admins können Mitglieder entfernen.';
}

export function setAdmin(c: Character, groupId: number, characterId: number, admin: boolean): Promise<string | null> {
  return withGroupLock(groupId, () => setAdminLocked(c, groupId, characterId, admin));
}
async function setAdminLocked(c: Character, groupId: number, characterId: number, admin: boolean): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  const t = g?.members.get(characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  if (me.role !== ROLE.owner) return 'Nur der Main-Admin vergibt Admin-Rechte.';
  if (!t || t.role === ROLE.owner) return 'Das geht bei dieser Person nicht.';
  const role = admin ? ROLE.admin : ROLE.member;
  if (t.role === role) return null;
  await setRoleDb(g, t, role);
  await post(g, null, admin ? `${t.number} ist jetzt Admin.` : `${t.number} ist kein Admin mehr.`);
  changed(g);
  return null;
}

export function transferOwner(c: Character, groupId: number, characterId: number): Promise<string | null> {
  return withGroupLock(groupId, () => transferOwnerLocked(c, groupId, characterId));
}
async function transferOwnerLocked(c: Character, groupId: number, characterId: number): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  const t = g?.members.get(characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  if (me.role !== ROLE.owner) return 'Nur der Main-Admin kann die Gruppe übertragen.';
  if (!t || t === me) return 'Die Person ist nicht in der Gruppe.';
  // 13.12.2026: beide Rollen synchron vor dem ersten await setzen – nie zwei Main-Admins im Speicher
  t.role = ROLE.owner;
  me.role = ROLE.admin;
  await setRoleDb(g, t, ROLE.owner);
  await setRoleDb(g, me, ROLE.admin);
  await post(g, null, `${t.number} ist jetzt Main-Admin.`);
  changed(g);
  return null;
}

/** Nachfolger des Main-Admins: dienstältester Admin, sonst dienstältestes Mitglied */
export function successorOf(g: PhoneGroup, leaving: number): GroupMember | undefined {
  return [...g.members.values()].filter((m) => m.characterId !== leaving).sort((a, b) => b.role - a.role || a.joined - b.joined)[0];
}

export function leaveGroup(c: Character, groupId: number): Promise<string | null> {
  return withGroupLock(groupId, () => leaveGroupLocked(c, groupId));
}
async function leaveGroupLocked(c: Character, groupId: number): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  const next = me.role === ROLE.owner ? successorOf(g, c.characterId) : undefined;
  // 13.12.2026: Nachfolger synchron vor dem ersten await festlegen (DB folgt unten) – die Gruppe ist nie ohne Main-Admin
  if (next) {
    me.role = ROLE.member;
    next.role = ROLE.owner;
  }
  await deleteMember(g, c.characterId);
  if (g.members.size === 0) {
    await db().execute('DELETE FROM `phone_group_msg` WHERE `group_id` = ?', [g.id]);
    await db().execute('DELETE FROM `phone_group` WHERE `id` = ?', [g.id]);
    groups.delete(g.id);
    history.delete(g.id);
    changed(g, [c.characterId]);
    return null;
  }
  await post(g, null, `${me.number} hat die Gruppe verlassen.`);
  if (next) {
    await setRoleDb(g, next, ROLE.owner);
    await post(g, null, `${next.number} ist jetzt Main-Admin.`);
  }
  changed(g, [c.characterId]);
  return null;
}

export function renameGroup(c: Character, groupId: number, name: string): Promise<string | null> {
  return withGroupLock(groupId, () => renameGroupLocked(c, groupId, name));
}
async function renameGroupLocked(c: Character, groupId: number, name: string): Promise<string | null> {
  const g = groups.get(groupId);
  const me = g?.members.get(c.characterId);
  if (!g || !me) return 'Du bist nicht in dieser Gruppe.';
  if (me.role < ROLE.admin) return 'Nur Admins können die Gruppe umbenennen.';
  const clean = cleanName(name);
  if (!clean) return 'Bitte einen Namen angeben.';
  g.name = clean;
  await db().execute('UPDATE `phone_group` SET `name` = ? WHERE `id` = ?', [clean, g.id]);
  await post(g, null, `${c.phoneNumber} hat die Gruppe in „${clean}“ umbenannt.`);
  changed(g);
  return null;
}

/* ---------- Events ---------- */

export function registerPhoneGroups(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && hasPhone(c)) await fn(p, c, ...a);
    };
  const id = arg.int(1, 2_147_483_647);
  const answer = (p: IvPlayer, error: string | null) => {
    if (error) p.triggerEvent('groups_error', error);
  };
  const sendList = (p: IvPlayer, c: Character) => p.triggerEvent('groups_setList', JSON.stringify(groupList(c)));

  onClient('groups_request', [], withChar(sendList));
  onClient('groups_open', [id] as const, withChar(async (p, c, gid) => {
    const g = groups.get(gid);
    if (!g?.members.has(c.characterId)) return answer(p, 'Du bist nicht in dieser Gruppe.');
    p.triggerEvent('groups_setChat', JSON.stringify(await groupView(c, g)));
  }));
  // Nummern als Text „123,456“ (Bestand-UI kennt keine Arrays in mp.trigger)
  onClient('groups_create', [arg.str(NAME_MAX * 2, 1), arg.str(400)] as const, withChar(async (p, c, name, list) => {
    const numbers = list.split(/[,; ]+/).map((s) => Number.parseInt(s, 10)).filter((n) => Number.isInteger(n) && n > 0);
    const r = await createGroup(c, name, numbers);
    if ('error' in r) return answer(p, r.error);
    sendList(p, c);
    p.triggerEvent('groups_setChat', JSON.stringify(await groupView(c, r.group)));
  }));
  onClient('groups_send', [id, arg.str(MAX_TEXT, 1)] as const, withChar(async (p, c, gid, text) => answer(p, await sendGroupMessage(c, gid, text))));
  onClient('groups_add', [id, arg.int(1, 2_147_483_647)] as const, withChar(async (p, c, gid, nr) => answer(p, await addMember(c, gid, nr))));
  onClient('groups_remove', [id, id] as const, withChar(async (p, c, gid, cid) => answer(p, await removeMember(c, gid, cid))));
  onClient('groups_setAdmin', [id, id, arg.bool()] as const, withChar(async (p, c, gid, cid, a) => answer(p, await setAdmin(c, gid, cid, a))));
  onClient('groups_transfer', [id, id] as const, withChar(async (p, c, gid, cid) => answer(p, await transferOwner(c, gid, cid))));
  onClient('groups_leave', [id] as const, withChar(async (p, c, gid) => {
    answer(p, await leaveGroup(c, gid));
    sendList(p, c);
  }));
  onClient('groups_rename', [id, arg.str(NAME_MAX * 2, 1)] as const, withChar(async (p, c, gid, name) => answer(p, await renameGroup(c, gid, name))));
}

/** Für Tests */
export function resetGroups(): void {
  groups.clear();
  groupLocks.clear();
  history.clear();
}
export const groupOwner = ownerOf;
