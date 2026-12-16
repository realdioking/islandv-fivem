import { allowSelfTarget } from '../core/self-target';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { manageBlockError } from './staff';
import { defaultMinRank, effectiveMinRank, implicitRight, isLeader, isMemberRightKey, LEADER_RANK, MAX_RIGHT_RANK, memberRightsOfFraction, rightsForFraction, setMemberRight, setRankRight } from '../fraction/member-rights';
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
  /** FRAKRECHTE: Gruppe (Überschrift) */
  group: string;
  /** FRAKRECHTE: wirksame Rangschwelle in der Fraktion */
  minRank: number;
  /** FRAKRECHTE: darf der Leiter dieses Recht vergeben (hat er es selbst über den Rang)? */
  grantable: boolean;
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
      group: r.group ?? 'Allgemein',
      minRank: effectiveMinRank(c.fractionId, r),
      grantable: implicitRight(c, r),
      granted: granted.has(r.key),
      byRank: implicitRight({ fracRank: m.fracRank, fractionId: m.fractionId }, r),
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
  // FRAKRECHTE 16.12.2026: nur vergeben, was man selbst über den Rang hat (keine Rechte über dem eigenen Rang weitergeben)
  if (value && !implicitRight(c, key)) return 'Dieses Recht hast du selbst nicht über deinen Rang';
  await setMemberRight(c.fractionId, m.characterId, key, value, c.characterId);
  const label = rightsForFraction(c.fractionId).find((r) => r.key === key)!.label;
  logService(c, 'member_right', `${label}: ${value ? 'vergeben' : 'entzogen'}`, m.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, value ? 'green' : 'red', 'Rechte', `${m.name}: „${label}“ ${value ? 'vergeben' : 'entzogen'}.`);
  if (m.online) notify(m.online.player, value ? 'green' : 'red', 'Rechte', `${c.firstname} ${c.lastname} hat dir das Recht „${label}“ ${value ? 'gegeben' : 'entzogen'}.`);
  log.info(`Fraktion ${c.fractionId}: ${c.characterId} setzt ${key}=${value} für ${m.characterId}`);
  return null;
}

/* ---------- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ ---------- */
export interface RankRightView {
  key: string;
  label: string;
  group: string;
  /** wirksame Schwelle */
  minRank: number;
  /** Vorgabe (ohne Fraktions-Einstellung) */
  defaultRank: number;
  /** änderbar: der Leiter erreicht die Schwelle selbst */
  editable: boolean;
}
export interface RankRightsData {
  ownRank: number;
  maxRank: number;
  /** Rang-Nummer → Bezeichnung */
  rights: RankRightView[];
}

export function rankRightsWindow(c: Character): RankRightsData | string {
  if (!isLeader(c)) return `Nur die Leitung (ab Rang ${LEADER_RANK}) kann Rangrechte ändern`;
  return {
    ownRank: c.fracRank,
    maxRank: Math.min(MAX_RIGHT_RANK, c.fracRank),
    rights: rightsForFraction(c.fractionId).map((r) => {
      const minRank = effectiveMinRank(c.fractionId, r);
      return { key: r.key, label: r.label, group: r.group ?? 'Allgemein', minRank, defaultRank: defaultMinRank(r, c.fractionId), editable: minRank <= c.fracRank };
    }),
  };
}

/** Schwelle setzen (rank) oder auf Vorgabe zurück (null). Liefert Fehlertext oder null. */
export async function setRankRightFor(p: IvPlayer, c: Character, key: string, rank: number | null): Promise<string | null> {
  if (!isLeader(c)) return `Nur die Leitung (ab Rang ${LEADER_RANK}) kann Rangrechte ändern`;
  const blocked = manageBlockError(c, false);
  if (blocked) return blocked;
  const r = rightsForFraction(c.fractionId).find((x) => x.key === key);
  if (!r) return 'Dieses Recht gibt es in deiner Fraktion nicht';
  const current = effectiveMinRank(c.fractionId, r);
  if (current > c.fracRank) return 'Dieses Recht liegt über deinem Rang';
  const next = rank === null ? defaultMinRank(r, c.fractionId) : rank;
  if (next < 0 || next > Math.min(MAX_RIGHT_RANK, c.fracRank)) return `Rang 0 bis ${Math.min(MAX_RIGHT_RANK, c.fracRank)} möglich`;
  if (next === current) return null;
  await setRankRight(c.fractionId, r.key, rank === null ? null : next, c.characterId);
  logService(c, 'rank_right', `${r.label}: ab Rang ${next}${rank === null ? ' (Vorgabe)' : ''}`, '');
  notify(p, 'green', 'Rangrechte', `„${r.label}“ gilt jetzt ab Rang ${next}.`);
  log.info(`Fraktion ${c.fractionId}: ${c.characterId} setzt Rangschwelle ${r.key}=${next}`);
  return null;
}

function sendRankRights(p: IvPlayer, c: Character): void {
  const data = rankRightsWindow(c);
  p.triggerEvent('laptop_rankRights_setData', JSON.stringify(typeof data === 'string' ? { error: data } : data));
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
  // FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (rank -1 = Vorgabe)
  onClient('laptop_rankRights_open', [] as const, (p) => {
    const c = characterOf(p);
    if (c) sendRankRights(p, c);
  });
  onClient('laptop_rankRights_set', [arg.str(32, 1), arg.int(-1, MAX_RIGHT_RANK)] as const, async (p, key, rank) => {
    const c = characterOf(p);
    if (!c) return;
    const error = await setRankRightFor(p, c, key, rank < 0 ? null : rank);
    if (error) notify(p, 'red', 'Rangrechte', error);
    sendRankRights(p, c);
  });
}
