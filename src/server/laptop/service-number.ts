import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import {
  changeServiceNumber,
  hasServiceNumbers,
  MSG_NOT_MEMBER,
  onlineTarget,
  parseServiceNumber,
  recentServiceNumberChanges,
  SERVICE_NUMBER_MAX_LENGTH,
  type ServiceNumberTarget,
} from '../fraction/service-number';
import { fullName, manageBlockError, num, offlineCharacter, onlineCharacterIn, shortTime } from './staff';
import { logService } from '../fraction/service-log';
import { memberRight } from '../fraction/member-rights';
import { RIGHT_SERVICE_NUMBER } from './management-rights';

/**
 * Dienstnummer im Verwaltungs-Tab der Fraktions-Laptops (Betreiberwunsch 13.12.2026): LSPD, FIB, SAMD, DMV, GOV und
 * Army zeigen beim ausgewählten Mitglied (MemberServiceNumber.vue neben den Einzelrechten) die Dienstnummer; die
 * Leitung (Rang ≥ 10) der eigenen Fraktion ändert oder entfernt sie – online wie offline – und sieht die letzten
 * Änderungen ihrer Fraktion. Fraktion kommt immer aus dem Charakter des Aufrufers, nie vom Client.
 * Eindeutigkeit, Format, Protokoll und Online-Aktualisierung: fraction/service-number.ts (gemeinsam mit /dienstnummer).
 */
const HISTORY = 10;
// 13.12.2026: Freigaben beim Verlassen/Wechseln der Fraktion (fraction/service-identity.ts)
const SOURCE_LABEL: Record<string, string> = { laptop: 'Laptop', command: 'Befehl', leave: 'Austritt', sf: 'Admin /sf', join: 'Beitritt' };

// FRAKRECHTE 16.12.2026: Einzel-/Rangrecht „Dienstnummern vergeben (Laptop)“, Vorgabe Rang 10 wie bisher
export const canManageServiceNumbers = (c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank'>): boolean => hasServiceNumbers(c.fractionId) && memberRight(c, RIGHT_SERVICE_NUMBER);

/** Mitglied der eigenen Fraktion zu einer Account-ID (online im Speicher, sonst DB), sonst null */
async function memberTarget(c: Character, accountId: number): Promise<ServiceNumberTarget | null> {
  const t = onlineCharacterIn(accountId, c.fractionId);
  if (t) return onlineTarget(t);
  const r = await offlineCharacter(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `dienstnummer`', c.fractionId);
  if (!r || num(r.fractionID) !== c.fractionId) return null;
  return {
    characterId: num(r.id),
    accountId,
    fractionId: c.fractionId,
    name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(),
    current: r.dienstnummer === null || r.dienstnummer === undefined ? '' : String(r.dienstnummer),
  };
}

export interface ServiceNumberWindow {
  accountId: number;
  name: string;
  dienstnummer: string;
  maxLength: number;
  history: { time: string; target: string; old: string; value: string; actor: string; source: string }[];
}

/** Daten für das Fenster oder Fehlertext */
export async function serviceNumberWindow(c: Character, accountId: number): Promise<ServiceNumberWindow | string> {
  if (!canManageServiceNumbers(c)) return 'Nur die Leitung (ab Rang 10) kann Dienstnummern ändern.';
  const t = await memberTarget(c, accountId);
  if (!t) return MSG_NOT_MEMBER;
  const history = (await recentServiceNumberChanges(c.fractionId, HISTORY)).map((h) => ({
    time: h.time ? shortTime(h.time) : '',
    target: h.target,
    old: h.old,
    value: h.value,
    actor: h.actor,
    source: SOURCE_LABEL[h.source] ?? h.source,
  }));
  return { accountId, name: t.name, dienstnummer: t.current, maxLength: SERVICE_NUMBER_MAX_LENGTH, history };
}

/** Dienstnummer setzen ('' = entfernen). Liefert Fehlertext oder null. */
export async function setServiceNumber(p: IvPlayer, c: Character, accountId: number, raw: string): Promise<string | null> {
  if (!canManageServiceNumbers(c)) return 'Nur die Leitung (ab Rang 10) kann Dienstnummern ändern.';
  // Gesamtprüfung 13.12.2026: Ändern nur im Dienst und nicht suspendiert (staff.ts manageBlockError) – Ansehen bleibt
  const blocked = manageBlockError(c);
  if (blocked) return blocked;
  const parsed = parseServiceNumber(raw);
  if ('error' in parsed) return parsed.error;
  const t = await memberTarget(c, accountId);
  if (!t) return MSG_NOT_MEMBER;
  const result = await changeServiceNumber({ characterId: c.characterId, name: fullName(c) }, t, parsed.value, 'laptop');
  if (!result.ok) return result.error;
  if (!result.changed) {
    notify(p, 'yellow', 'Dienstnummer', `${t.name} hat bereits ${parsed.value ? `die Dienstnummer ${parsed.value}` : 'keine Dienstnummer'}.`);
    return null;
  }
  logService(c, 'member_service_number', parsed.value ? `Dienstnummer ${parsed.value}` : 'Dienstnummer entfernt', t.name); // LAPSTAFF 14.12.2026
  const live = onlineCharacterIn(accountId, c.fractionId);
  const target = live && live.characterId === t.characterId ? live : undefined;
  if (parsed.value) {
    notify(p, 'green', 'Dienstnummer', `Die Dienstnummer ${parsed.value} wurde ${t.name} zugewiesen.`);
    if (target && target !== c) notify(target.player, 'green', 'Dienstnummer', `Dir wurde von ${fullName(c)} die Dienstnummer ${parsed.value} zugewiesen.`);
  } else {
    notify(p, 'green', 'Dienstnummer', `Die Dienstnummer von ${t.name} wurde entfernt.`);
    if (target && target !== c) notify(target.player, 'red', 'Dienstnummer', `Deine Dienstnummer wurde von ${fullName(c)} entfernt.`);
  }
  return null;
}

async function send(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  const data = await serviceNumberWindow(c, accountId);
  if (typeof data === 'string') {
    p.triggerEvent('laptop_serviceNumber_setData', JSON.stringify({ accountId, error: data, notLeader: !canManageServiceNumbers(c) }));
    return;
  }
  p.triggerEvent('laptop_serviceNumber_setData', JSON.stringify(data));
}

export function registerLaptopServiceNumber(): void {
  const accountId = arg.int(1, 2_147_483_647);
  onClient('laptop_serviceNumber_open', [accountId] as const, async (p, id) => {
    const c = characterOf(p);
    if (c) await send(p, c, id);
  });
  onClient('laptop_serviceNumber_set', [accountId, arg.optional(arg.str(16), '')] as const, async (p, id, value) => {
    const c = characterOf(p);
    if (!c) return;
    const error = await setServiceNumber(p, c, id, value);
    if (error) notify(p, 'red', 'Dienstnummer', error);
    await send(p, c, id);
  });
}
