import { allowSelfTarget } from '../core/self-target';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { manageBlockError } from './staff';
import { implicitRight, isLeader, isMemberRightKey, memberRightsOfFraction, rightsForFraction, setMemberRight } from '../fraction/member-rights';
import { logService } from '../fraction/service-log';

/**
 * Phase 3 – Fraktionsverwaltung (Betreiberwunsch 12.12.2026): Im „Verwalten“-Fenster eines Mitglieds (LSPD, FIB, SAMD,
 * DMV, GOV, Army, Darknet) sieht die Leitung (Rang ≥ 10) die Einzelrechte ihrer Fraktion und vergibt bzw. entzieht sie.
 * Rang +/−, Kündigung, SWAT/F-Medic bleiben die bestehenden Knöpfe der jeweiligen App (unveränderte Logik).
 * Regeln: nur Mitglieder der eigenen Fraktion, nicht man selbst, nur Mitglieder mit niedrigerem Rang.
 */
const log = createLogger('laptop-members');

interface Member {
  characterId: number;
  accountId: number;
  name: string;
  fractionId: number;
  fracRank: number;
  online?: Character;
}

/** Audit 12.12.2026: mehrere Charaktere je Account – online nur bei passender Fraktion, offline mit Fraktionsbedingung */
async function memberByAccount(accountId: number, fractionId: number): Promise<Member | null> {
  const online = characters.get(accountId);
  if (online && online.fractionId === fractionId) return { characterId: online.characterId, accountId, name: `${online.firstname} ${online.lastname}`, fractionId: online.fractionId, fracRank: online.fracRank, online };
  const [r] = await db().query<{ id: number; firstname: string; lastname: string; fractionID: number; fracRank: number }>(
    'SELECT `id`, `firstname`, `lastname`, `fractionID`, `fracRank` FROM `characters` WHERE `account_id` = ? AND `fractionID` = ? LIMIT 1',
    [accountId, fractionId],
  );
  if (!r) return null;
  return { characterId: Number(r.id), accountId, name: `${r.firstname ?? ''} ${r.lastname ?? ''}`.trim(), fractionId: Number(r.fractionID), fracRank: Number(r.fracRank) };
}

export interface MemberRightView {
  key: string;
  label: string;
  /** vergeben */
  granted: boolean;
  /** ohne Vergabe vorhanden (Leitung oder Rang ≥ bisherige Schwelle) */
  byRank: boolean;
}
export interface MemberWindowData {
  accountId: number;
  name: string;
  rank: number;
  editable: boolean;
  rights: MemberRightView[];
}

/** Liefert Fehlertext oder das Mitglied, wenn der Leiter es bearbeiten darf */
async function editableMember(c: Character, accountId: number): Promise<Member | string> {
  if (!isLeader(c)) return 'Nur die Leitung (ab Rang 10) kann Rechte vergeben';
  const m = await memberByAccount(accountId, c.fractionId);
  if (!m || m.fractionId !== c.fractionId) return 'Kein Mitglied deiner Fraktion';
  return m;
}

export async function memberWindow(c: Character, accountId: number): Promise<MemberWindowData | string> {
  const m = await editableMember(c, accountId);
  if (typeof m === 'string') return m;
  const granted = (await memberRightsOfFraction(c.fractionId)).get(m.characterId) ?? new Set<string>();
  // Testserver: eigene Rechte bearbeitbar (eigener Rang ist nie niedriger – Rangprüfung entfällt nur für sich selbst)
  const editable = m.characterId === c.characterId ? allowSelfTarget() : m.fracRank < c.fracRank;
  return {
    accountId,
    name: m.name,
    rank: m.fracRank,
    editable,
    rights: rightsForFraction(c.fractionId).map((r) => ({
      key: r.key,
      label: r.label,
      granted: granted.has(r.key),
      byRank: isMemberRightKey(r.key) && implicitRight({ fracRank: m.fracRank, fractionId: m.fractionId }, r.key),
    })),
  };
}

/** Recht vergeben/entziehen. Liefert Fehlertext oder null. */
export async function setRight(p: IvPlayer, c: Character, accountId: number, key: string, value: boolean): Promise<string | null> {
  const m = await editableMember(c, accountId);
  if (typeof m === 'string') return m;
  const self = m.characterId === c.characterId;
  // Gesamtprüfung 13.12.2026: Rechte vergeben nur im Dienst (öffentlicher Dienst) und nicht suspendiert – Ansehen bleibt
  const blocked = manageBlockError(c, self && allowSelfTarget());
  if (blocked) return blocked;
  if (self && !allowSelfTarget()) return 'Du kannst dir selbst keine Rechte vergeben';
  if (!self && m.fracRank >= c.fracRank) return 'Nur für Mitglieder mit niedrigerem Rang';
  if (!isMemberRightKey(key) || !rightsForFraction(c.fractionId).some((r) => r.key === key)) return 'Dieses Recht gibt es in deiner Fraktion nicht';
  await setMemberRight(c.fractionId, m.characterId, key, value, c.characterId);
  const label = rightsForFraction(c.fractionId).find((r) => r.key === key)!.label;
  logService(c, 'member_right', `${label}: ${value ? 'vergeben' : 'entzogen'}`, m.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, value ? 'green' : 'red', 'Rechte', `${m.name}: „${label}“ ${value ? 'vergeben' : 'entzogen'}.`);
  if (m.online) notify(m.online.player, value ? 'green' : 'red', 'Rechte', `${c.firstname} ${c.lastname} hat dir das Recht „${label}“ ${value ? 'gegeben' : 'entzogen'}.`);
  log.info(`Fraktion ${c.fractionId}: ${c.characterId} setzt ${key}=${value} für ${m.characterId}`);
  return null;
}

async function send(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  const data = await memberWindow(c, accountId);
  if (typeof data === 'string') {
    p.triggerEvent('laptop_members_setData', JSON.stringify({ accountId, error: data, notLeader: !isLeader(c) }));
    return;
  }
  p.triggerEvent('laptop_members_setData', JSON.stringify(data));
}

export function registerMemberWindow(): void {
  const accountId = arg.int(1, 2_147_483_647);
  onClient('laptop_members_open', [accountId] as const, async (p, id) => {
    const c = characterOf(p);
    if (c) await send(p, c, id);
  });
  onClient('laptop_members_setRight', [accountId, arg.str(32, 1), arg.bool()] as const, async (p, id, key, value) => {
    const c = characterOf(p);
    if (!c) return;
    const error = await setRight(p, c, id, key, value);
    if (error) notify(p, 'red', 'Rechte', error);
    await send(p, c, id);
  });
}
