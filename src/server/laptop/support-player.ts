import { characterOf, type Character } from '../character/character';
import { findCharacterByAccountName, rpLabel } from '../character/lookup';
import { APPEARANCE_RIGHTS, recreateAction } from '../admin/commands/appearance';
import { ITEM_RIGHTS, giveItemAction } from '../admin/commands/items';
import { JAIL_RIGHTS, adminJailAction, adminUnjailAction, checkpointJailAction, checkpointUnjailAction } from '../admin/commands/jail';
import { PLAYER_RIGHTS, armorAction, healAction } from '../admin/commands/player';
import { RECOVERY_RIGHTS, uncuffAction } from '../admin/commands/recovery';
import { TELEPORT_RIGHTS, setDimensionAction } from '../admin/commands/teleport';
import { MAX_TBAN_HOURS, WARN_RIGHTS, listWarns, tbanAction, unwarnAction, warnAction, type WarnEntry } from '../admin/commands/warn';
import { CheckpointPrison, fullName, type JailTarget } from '../admin/jail';
import { logAdmin } from '../admin/log';
import { TOOL_RIGHTS, freezeAction } from '../admin/tools';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { formatGermanDateTime } from '../../shared/datetime';
import { arg } from '../../shared/validation';
import { AC_RIGHTS, acCaseView, acNote, acPardon, acRelease, acSet, acSettingsView, type AcCaseView } from '../anticheat';
import { fractionById } from '../fraction/core';
import { rankName } from '../fraction/rank-name-store';
import { FRACTION_ADMIN_RIGHTS } from '../admin/commands/rights';
import { SUPPORT_RIGHTS, banPlayer, kickPlayer, revivePlayer, teleportPlayerToMe, teleportToPlayer } from './support';

/**
 * Phase 3 – Spielerfenster im Support-Laptop (Betreiberwunsch 12.12.2026).
 * Klick auf einen Spieler in der Spielerliste öffnet ein Fenster mit Übersicht (Geld, Fraktion, Status, Verwarnungen,
 * letzte Admin-Aktionen gegen den Account) und allen Aktionen, die der eigene Rang darf. Jede Aktion nutzt dieselbe
 * Funktion wie der Chat-Befehl (keine doppelte Logik) und prüft das Recht serverseitig erneut.
 *
 * Neu dazugekommen (gab es vorher nur als Befehl oder gar nicht):
 * - Spieler an Koordinaten teleportieren (Recht support.teleportPosition)
 * - Geld geben/nehmen, Bar oder Bank, mit Pflichtgrund; Nehmen nur bis zum vorhandenen Betrag (support.moneyGive/Take)
 * - Anti-Cheat-Panel (ROADMAP 1b): Akte im Spielerfenster (acinfo), Zurücksetzen/Strafe aufheben/Vermerk; Reiter
 *   „Anti-Cheat“ mit allen Schwellen (ansehen mit acinfo, ändern mit acset) – dieselben Funktionen wie die Befehle.
 *
 * ADMPANEL 19.12.2026 (Betreiberwunsch): heilen, Weste, entfesseln, festsetzen, Dimension 0, Entlassen aus Knast/CP-Prison, Verwarnung
 * zurücknehmen, Item geben und Nachricht an den Spieler; Fraktions- und Rangname, Gesundheit und Weste in der Übersicht.
 * „Fraktionssperre aufheben“ fehlte in der Liste gültiger Aktionen und wurde immer abgelehnt.
 */
const log = createLogger('laptop-support-player');

export const SUPPORT_PLAYER_RIGHTS = defineRights('Support', {
  teleportPosition: { label: 'Support-Laptop – Spieler an Koordinaten teleportieren (im Admindienst)', minRank: 3 },
  moneyGive: { label: 'Support-Laptop – Spieler Geld geben (Bar/Bank, mit Grund)', minRank: 7 },
  moneyTake: { label: 'Support-Laptop – Spieler Geld abziehen (Bar/Bank, mit Grund)', minRank: 6 },
  message: { label: 'Support-Laptop – Nachricht an einen Spieler senden', minRank: 3 },
  maxCharacters: { label: 'Support-Laptop – erlaubte Charakteranzahl des Accounts festlegen', minRank: 6 },
});
const R = SUPPORT_PLAYER_RIGHTS;

export const MAX_MONEY_ACTION = 10_000_000;
/** Obergrenze für account.maxCharacters (Spalte TINYINT) */
export const MAX_CHARACTERS_LIMIT = 10;
/** höchste Stückzahl je Item-Vergabe aus dem Panel */
export const MAX_ITEM_AMOUNT = 10_000;
export const MAX_AJAIL_MINUTES = 10_080;
/** Grenzen der Spielwelt (großzügig, nur gegen Unsinn/Unterwelt) */
const WORLD = { xy: 10_000, zMin: -200, zMax: 3_000 } as const;

export type PlayerAction = 'goto' | 'gethere' | 'tppos' | 'kick' | 'ban' | 'tban' | 'revive' | 'ajail' | 'cpjail' | 'warn' | 'moneyGive' | 'moneyTake' | 'recreate' | 'acpardon' | 'acrelease' | 'acnote' | 'maxchars' | 'remfs' | 'heal' | 'armor' | 'uncuff' | 'freeze' | 'setdim' | 'uajail' | 'ucpjail' | 'unwarn' | 'giveitem' | 'message';

/** Welche Aktionen der Admin im Fenster sieht (Server prüft beim Ausführen erneut) */
export function allowedActions(p: IvPlayer): Record<PlayerAction, boolean> {
  return {
    goto: can(p, SUPPORT_RIGHTS.teleportToPlayer),
    gethere: can(p, SUPPORT_RIGHTS.teleportPlayerToMe),
    tppos: can(p, R.teleportPosition),
    kick: can(p, SUPPORT_RIGHTS.kick),
    ban: can(p, SUPPORT_RIGHTS.ban),
    tban: can(p, WARN_RIGHTS.tban),
    revive: can(p, SUPPORT_RIGHTS.revive),
    ajail: can(p, JAIL_RIGHTS.ajail),
    cpjail: can(p, JAIL_RIGHTS.cpjail),
    warn: can(p, WARN_RIGHTS.warn),
    moneyGive: can(p, R.moneyGive),
    moneyTake: can(p, R.moneyTake),
    recreate: can(p, APPEARANCE_RIGHTS.recreatechar),
    acpardon: can(p, AC_RIGHTS.acpardon),
    acrelease: can(p, AC_RIGHTS.acrelease),
    acnote: can(p, AC_RIGHTS.acnote),
    maxchars: can(p, R.maxCharacters),
    remfs: can(p, FRACTION_ADMIN_RIGHTS.remfs),
    heal: can(p, PLAYER_RIGHTS.heal),
    armor: can(p, PLAYER_RIGHTS.armor),
    uncuff: can(p, RECOVERY_RIGHTS.uncuff),
    freeze: can(p, TOOL_RIGHTS.afreeze),
    setdim: can(p, TELEPORT_RIGHTS.setdim),
    uajail: can(p, JAIL_RIGHTS.uajail),
    ucpjail: can(p, JAIL_RIGHTS.ucpjail),
    unwarn: can(p, WARN_RIGHTS.unwarn),
    giveitem: can(p, ITEM_RIGHTS.giveitem),
    message: can(p, R.message),
  };
}

interface AdminLogEntry {
  time: string;
  type: string;
  text: string;
}
async function recentAdminLog(accountId: number): Promise<AdminLogEntry[]> {
  const rows = await db().query<{ time: Date | string; type: string; text: string }>(
    'SELECT `time`, `type`, `text` FROM `log_admin` WHERE `target_account` = ? ORDER BY `id` DESC LIMIT 10',
    [accountId],
  );
  return rows.map((r) => ({ time: formatGermanDateTime(new Date(r.time)), type: String(r.type), text: String(r.text) }));
}

export interface PlayerDetail {
  account: string;
  accountId: number;
  characterId: number;
  name: string;
  level: number;
  teamRank: number;
  fractionId: number;
  fracRank: number;
  fractionName: string;
  fracRankName: string;
  health: number;
  armor: number;
  cuffed: boolean;
  moneyHand: number;
  moneyBank: number;
  dead: boolean;
  aduty: boolean;
  adminJail: boolean;
  cpjail: boolean;
  dimension: number;
  position: { x: number; y: number; z: number };
  cpMax: number;
  /** erlaubte und vorhandene Charaktere des Accounts */
  maxCharacters: number;
  characterCount: number;
  warns: WarnEntry[];
  adminLog: AdminLogEntry[];
  /** Ende einer laufenden Fraktionssperre (ISO) oder null */
  frakSperre: string | null;
  /** Anti-Cheat-Akte (nur mit Recht acinfo) */
  ac: AcCaseView | null;
  actions: Record<PlayerAction, boolean>;
}

export async function playerDetail(p: IvPlayer, t: Character): Promise<PlayerDetail> {
  const pos = t.player.position;
  const canWarns = can(p, WARN_RIGHTS.warns);
  return {
    account: t.player.accountName ?? '',
    accountId: t.accountId,
    characterId: t.characterId,
    name: fullName(t),
    level: t.level,
    teamRank: adminLevel(t.player),
    fractionId: t.fractionId,
    fracRank: t.fracRank,
    fractionName: t.fractionId > 0 ? (fractionById(t.fractionId)?.name ?? '') : '',
    fracRankName: t.fractionId > 0 ? rankName(t.fractionId, t.fracRank) : '',
    health: t.player.health,
    armor: t.player.armor,
    cuffed: t.cuffed || t.policeCuffed,
    moneyHand: t.moneyHand,
    moneyBank: t.moneyBank,
    dead: t.dead,
    aduty: t.aduty,
    adminJail: Boolean(t.adminJail),
    cpjail: Boolean(t.cpjail),
    dimension: t.player.dimension,
    position: { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) },
    cpMax: CheckpointPrison.checkpointPositions.length,
    ...(await characterSlots(t.accountId)),
    frakSperre: t.frakSperre && t.frakSperre.getTime() > Date.now() ? t.frakSperre.toISOString() : null,
    warns: canWarns ? await listWarns(t.accountId) : [],
    adminLog: await recentAdminLog(t.accountId),
    ac: can(p, AC_RIGHTS.acinfo) ? await acCaseView(t.accountId) : null,
    actions: allowedActions(p),
  };
}

async function sendDetail(p: IvPlayer, t: Character): Promise<void> {
  p.triggerEvent('laptop_support_setData', 'playerDetail', JSON.stringify(await playerDetail(p, t)));
}

/* ---------- Parameter ---------- */

type Params = Record<string, unknown>;
const text = (v: unknown, max = 256) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const coord = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/* ---------- Geld ---------- */

/** Geld geben (+) oder nehmen (−). Liefert Fehlertext oder null. */
export function moneyAction(p: IvPlayer, admin: Character, t: Character, kind: 'hand' | 'bank', amount: number, give: boolean, reason: string): string | null {
  if (!can(p, give ? R.moneyGive : R.moneyTake)) return 'Keine Berechtigung';
  // Audit 12.12.2026: nur im Admindienst, nie am eigenen Charakter
  if (!admin.aduty) return 'Nur im Admindienst';
  if (t.characterId === admin.characterId || t.accountId === admin.accountId) return 'Nicht am eigenen Charakter';
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_MONEY_ACTION) return `Betrag 1–${MAX_MONEY_ACTION.toLocaleString('de-DE')} $`;
  if (reason.length < 3) return 'Bitte einen Grund angeben';
  const before = kind === 'hand' ? t.moneyHand : t.moneyBank;
  if (!give && before < amount) return `Nicht genug ${kind === 'hand' ? 'Bargeld' : 'Kontoguthaben'} (${before} $)`;
  const delta = give ? amount : -amount;
  const title = `Support ${give ? 'Gutschrift' : 'Abzug'}: ${reason}`;
  if (kind === 'hand') t.handTransaction(title, delta);
  else t.bankTransaction(title, delta);
  const after = kind === 'hand' ? t.moneyHand : t.moneyBank;
  const where = kind === 'hand' ? 'Bargeld' : 'Bank';
  notify(t.player, give ? 'green' : 'red', 'Support', `Dir wurden ${amount} $ (${where}) ${give ? 'gutgeschrieben' : 'abgezogen'}. Grund: ${reason}`, 15);
  notify(p, 'green', 'Support', `${fullName(t)}: ${give ? '+' : '−'}${amount} $ (${where}).`);
  logAdmin(
    p,
    give ? 'Geld gegeben' : 'Geld abgezogen',
    `${rpLabel(admin)} hat ${rpLabel(t)} ${amount} $ (${where}) ${give ? 'gegeben' : 'abgezogen'}. Grund: ${reason}`,
    true,
    { targetAccount: t.accountId, before, after },
  );
  return null;
}

/** Fraktionssperre aufheben (Recht wie /remfs, Betreiberwunsch 12.12.2026). Liefert Fehlertext oder null. */
export async function removeFractionLock(p: IvPlayer, admin: Character, t: Character): Promise<string | null> {
  if (!can(p, FRACTION_ADMIN_RIGHTS.remfs)) return 'Keine Berechtigung';
  if (!t.frakSperre || t.frakSperre.getTime() <= Date.now()) return 'Keine aktive Fraktionssperre';
  const before = t.frakSperre;
  t.frakSperre = null;
  await db().execute('UPDATE `characters` SET `frakSperre` = NULL WHERE `id` = ?', [t.characterId]);
  notify(t.player, 'green', 'FrakSperre', 'Deine Fraktions-Sperre wurde aufgehoben!');
  notify(p, 'green', 'Support', `Fraktionssperre von ${fullName(t)} aufgehoben.`);
  logAdmin(p, 'RemFrakSperre', `${rpLabel(admin)} hat die Fraktionssperre von ${rpLabel(t)} (bis ${before.toLocaleString('de-DE')}) aufgehoben.`, true, { targetAccount: t.accountId });
  return null;
}

/** Erlaubte (account.maxCharacters) und vorhandene Charaktere eines Accounts */
export async function characterSlots(accountId: number): Promise<{ maxCharacters: number; characterCount: number }> {
  const [a] = await db().query<{ maxCharacters: number }>('SELECT `maxCharacters` FROM `account` WHERE `id` = ? LIMIT 1', [accountId]);
  const [c] = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `characters` WHERE `account_id` = ?', [accountId]);
  return { maxCharacters: Number(a?.maxCharacters ?? 1), characterCount: Number(c?.n ?? 0) };
}

/** Erlaubte Charakteranzahl setzen (Recht support.maxCharacters). Liefert Fehlertext oder null. */
export async function setMaxCharacters(p: IvPlayer, admin: Character, t: Character, count: number): Promise<string | null> {
  if (!can(p, R.maxCharacters)) return 'Keine Berechtigung';
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHARACTERS_LIMIT) return `Anzahl 1–${MAX_CHARACTERS_LIMIT}`;
  const { maxCharacters: before, characterCount } = await characterSlots(t.accountId);
  if (count < characterCount) return `Der Account hat bereits ${characterCount} Charaktere – weniger geht nicht`;
  if (count === before) return null;
  await db().execute('UPDATE `account` SET `maxCharacters` = ? WHERE `id` = ?', [count, t.accountId]);
  notify(p, 'green', 'Support', `${fullName(t)}: ${count} Charaktere erlaubt (vorher ${before}).`);
  notify(t.player, 'green', 'Support', `Dein Account darf jetzt ${count} Charaktere haben.`, 10);
  logAdmin(p, 'Charakteranzahl', `${rpLabel(admin)} hat für ${rpLabel(t)} (Acc ${t.accountId}) die erlaubten Charaktere von ${before} auf ${count} gesetzt.`, true, {
    targetAccount: t.accountId,
    before,
    after: count,
  });
  return null;
}

/* ---------- Aktionen ---------- */

const ACTIONS = new Set<PlayerAction>(['goto', 'gethere', 'tppos', 'kick', 'ban', 'tban', 'revive', 'ajail', 'cpjail', 'warn', 'moneyGive', 'moneyTake', 'recreate', 'acpardon', 'acrelease', 'acnote', 'maxchars', 'remfs', 'heal', 'armor', 'uncuff', 'freeze', 'setdim', 'uajail', 'ucpjail', 'unwarn', 'giveitem', 'message']);

/** Führt eine Aktion aus. Liefert Fehlertext oder null; Rechte werden hier bzw. in der gemeinsamen Funktion geprüft. */
export async function runPlayerAction(p: IvPlayer, admin: Character, accName: string, action: string, params: Params): Promise<string | null> {
  if (!ACTIONS.has(action as PlayerAction)) return 'Unbekannte Aktion';
  const a = action as PlayerAction;
  if (!allowedActions(p)[a]) return 'Keine Berechtigung';
  const t = findCharacterByAccountName(accName.trim());
  if (!t) return 'Spieler nicht (mehr) online';
  const target: JailTarget = { online: t, accountId: t.accountId, displayName: fullName(t) };
  switch (a) {
    case 'goto':
      if (!admin.aduty) return 'Nur im Admindienst';
      teleportToPlayer(p, admin, accName);
      return null;
    case 'gethere':
      if (!admin.aduty) return 'Nur im Admindienst';
      teleportPlayerToMe(p, admin, accName);
      return null;
    case 'tppos': {
      if (!admin.aduty) return 'Nur im Admindienst';
      const x = coord(params.x, -WORLD.xy, WORLD.xy);
      const y = coord(params.y, -WORLD.xy, WORLD.xy);
      const z = coord(params.z, WORLD.zMin, WORLD.zMax);
      if (x === null || y === null || z === null) return 'Ungültige Koordinaten';
      t.player.position = { x, y, z };
      notify(t.player, 'purple', 'Teleport', `${p.accountName ?? ''} hat dich teleportiert!`);
      notify(p, 'purple', 'Teleport', `${fullName(t)} wurde nach ${x.toFixed(1)} / ${y.toFixed(1)} / ${z.toFixed(1)} teleportiert.`);
      logAdmin(p, 'Teleport', `${rpLabel(admin)} hat ${rpLabel(t)} an Position ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)} teleportiert!`, true, { targetAccount: t.accountId });
      return null;
    }
    case 'kick':
      kickPlayer(p, admin, accName, text(params.reason));
      return null;
    case 'ban':
      await banPlayer(p, admin, accName, text(params.reason));
      return null;
    case 'tban': {
      const hours = int(params.hours, 1, MAX_TBAN_HOURS);
      const reason = text(params.reason);
      if (hours === null) return `Stunden 1–${MAX_TBAN_HOURS}`;
      if (!reason) return 'Bitte einen Grund angeben';
      return tbanAction(p, target, hours, reason);
    }
    case 'revive':
      revivePlayer(p, admin, accName);
      return null;
    case 'ajail': {
      const minutes = int(params.minutes, 1, MAX_AJAIL_MINUTES);
      const reason = text(params.reason);
      if (minutes === null) return `Minuten 1–${MAX_AJAIL_MINUTES}`;
      if (!reason) return 'Bitte einen Grund angeben';
      await adminJailAction(p, target, minutes, reason);
      return null;
    }
    case 'cpjail': {
      const count = int(params.count, 1, CheckpointPrison.checkpointPositions.length);
      const reason = text(params.reason);
      if (count === null) return `Checkpoints 1–${CheckpointPrison.checkpointPositions.length}`;
      if (!reason) return 'Bitte einen Grund angeben';
      return checkpointJailAction(p, target, count, reason);
    }
    case 'warn': {
      const reason = text(params.reason, 512);
      if (!reason) return 'Bitte einen Grund angeben';
      await warnAction(p, target, reason);
      return null;
    }
    case 'moneyGive':
    case 'moneyTake': {
      const kind = params.kind === 'bank' ? 'bank' : params.kind === 'hand' ? 'hand' : null;
      const amount = int(params.amount, 1, MAX_MONEY_ACTION);
      if (!kind) return 'Bar oder Bank wählen';
      if (amount === null) return `Betrag 1–${MAX_MONEY_ACTION.toLocaleString('de-DE')} $ (ganze Dollar)`;
      return moneyAction(p, admin, t, kind, amount, a === 'moneyGive', text(params.reason));
    }
    case 'recreate':
      await recreateAction(p, target);
      return null;
    case 'acpardon':
      return acPardon(p, target);
    case 'acrelease':
      return acRelease(p, target);
    case 'acnote':
      return acNote(p, target, text(params.note, 500));
    case 'remfs':
      return removeFractionLock(p, admin, t);
    case 'heal':
      if (t.dead) return 'Der Spieler ist tot – bitte „Revive“ benutzen';
      healAction(p, admin, t);
      return null;
    case 'armor':
      armorAction(p, admin, t);
      return null;
    case 'uncuff':
      if (!admin.aduty) return 'Nur im Admindienst';
      uncuffAction(p, admin, t);
      return null;
    case 'freeze':
      if (!admin.aduty) return 'Nur im Admindienst';
      freezeAction(p, admin, t);
      return null;
    case 'setdim': {
      if (!admin.aduty) return 'Nur im Admindienst';
      const dim = int(params.dimension, 0, 0xffffffff);
      if (dim === null) return 'Ungültige Dimension';
      setDimensionAction(p, admin, t, dim);
      return null;
    }
    case 'uajail':
      if (!t.adminJail) return 'Der Spieler ist nicht im Admin-Knast';
      await adminUnjailAction(p, target);
      return null;
    case 'ucpjail':
      if (!t.cpjail) return 'Der Spieler ist nicht im CP-Prison';
      await checkpointUnjailAction(p, target);
      return null;
    case 'unwarn': {
      const id = int(params.id, 1, 0x7fffffff);
      return id === null ? 'Ungültige Verwarnung' : unwarnAction(p, id, t.accountId);
    }
    case 'giveitem': {
      const itemId = int(params.itemId, 1, 0x7fffffff);
      const amount = int(params.amount, 1, MAX_ITEM_AMOUNT);
      if (itemId === null) return 'Ungültige Item-ID';
      if (amount === null) return `Anzahl 1–${MAX_ITEM_AMOUNT.toLocaleString('de-DE')}`;
      return giveItemAction(p, t, itemId, amount);
    }
    case 'message': {
      const msg = text(params.text, 200);
      if (msg.length < 2) return 'Bitte eine Nachricht eingeben';
      notify(t.player, 'purple', 'Nachricht vom Team', msg, 20);
      notify(p, 'green', 'Support', `Nachricht an ${fullName(t)} gesendet.`);
      logAdmin(p, 'Nachricht', `${rpLabel(admin)} an ${rpLabel(t)}: ${msg}`, false, { targetAccount: t.accountId });
      return null;
    }
    case 'maxchars': {
      const count = int(params.count, 1, MAX_CHARACTERS_LIMIT);
      if (count === null) return `Anzahl 1–${MAX_CHARACTERS_LIMIT}`;
      return setMaxCharacters(p, admin, t, count);
    }
  }
}

/** Reiter „Anti-Cheat“: Schwellen (ansehen ab acinfo, ändern mit acset) */
function sendAcSettings(p: IvPlayer): void {
  p.triggerEvent('laptop_support_setData', 'acSettings', JSON.stringify({ canEdit: can(p, AC_RIGHTS.acset), settings: acSettingsView() }));
}

export function registerSupportPlayerWindow(): void {
  onClient('laptop_support_supportacActive', [], (p) => {
    if (!characterOf(p) || !can(p, SUPPORT_RIGHTS.use)) return;
    if (!can(p, AC_RIGHTS.acinfo)) return notify(p, 'red', 'Anti-Cheat', 'Keine Berechtigung');
    sendAcSettings(p);
  });
  onClient('laptop_support_ac_set', [arg.str(40, 1), arg.num(-1e12, 1e12)] as const, async (p, key, value) => {
    if (!characterOf(p) || !can(p, SUPPORT_RIGHTS.use)) return;
    const error = await acSet(p, key, value);
    if (error) notify(p, 'red', 'Anti-Cheat', error);
    sendAcSettings(p);
  });
  onClient('laptop_support_player_open', [arg.str(64, 1)] as const, async (p, accName) => {
    const c = characterOf(p);
    if (!c || !can(p, SUPPORT_RIGHTS.use)) return;
    const t = findCharacterByAccountName(accName.trim());
    if (!t) return notify(p, 'red', 'Support', 'Spieler nicht (mehr) online!');
    await sendDetail(p, t);
  });
  onClient('laptop_support_player_action', [arg.str(64, 1), arg.str(16, 1), arg.str(1024)] as const, async (p, accName, action, rawParams) => {
    const c = characterOf(p);
    if (!c || !can(p, SUPPORT_RIGHTS.use)) return;
    let params: Params = {};
    try {
      const parsed: unknown = rawParams ? JSON.parse(rawParams) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) params = parsed as Params;
    } catch {
      return notify(p, 'red', 'Support', 'Ungültige Eingabe');
    }
    try {
      const error = await runPlayerAction(p, c, accName, action, params);
      if (error) notify(p, 'red', 'Support', error);
    } catch (e) {
      log.error(`Aktion ${action} fehlgeschlagen`, e);
      notify(p, 'red', 'Support', 'Aktion fehlgeschlagen');
    }
    const t = findCharacterByAccountName(accName.trim());
    if (t) await sendDetail(p, t);
  });
}
