import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { toDbDateTime } from '../../shared/datetime';
import { clearMemberRights } from '../fraction/member-rights';
import { startRank } from '../fraction/recruit';

/**
 * Einladungen per YesNo-Fenster (Objects/YesNo.getData "fractionInvite"/"businessInvite",
 * RemoteEvent/YesNo/YesNoEvent.yesNo_fractionInvite / yesNo_companyInvite).
 * Gemeinsam für alle Laptop-Apps mit „Mitglied einladen“ (Darknet, Company, Staatsfraktionen): `sendFractionInvite` /
 * `sendCompanyInvite` aufrufen und `registerLaptopInvites()` (mehrfacher Aufruf ist unschädlich).
 *
 * SICHERHEIT (Bestand): Die Antwort trug die Fraktions-/Unternehmens-ID vom Client – jeder konnte per
 * `yesNo_fractionInvite(<id>, 1)` ohne Einladung jeder Fraktion (auch LSPD/FIB) bzw. per `yesNo_companyInvite` jedem
 * Unternehmen beitreten. Jetzt merkt sich der Server die offenen Einladungen (5 Minuten); angenommen wird nur eine
 * tatsächlich ausgesprochene Einladung, und nur solange der Eingeladene noch keiner Fraktion/keinem Unternehmen angehört.
 */
const log = createLogger('laptop-invites');
const TTL = 5 * 60_000;

type Pending = Map<number, Map<number, { until: number; minLevel: number }>>; // characterId → (id → gültig bis, Mindestlevel)
const pendingFraction: Pending = new Map();
const pendingCompany: Pending = new Map();

/** Audit 12.12.2026: abgelaufene Einladungen entfernen (die Maps wuchsen mit jeder unbeantworteten Einladung) */
function prune(store: Pending, now = Date.now()): void {
  for (const [characterId, m] of store) {
    for (const [id, e] of m) if (e.until < now) m.delete(id);
    if (m.size === 0) store.delete(characterId);
  }
}

function remember(store: Pending, c: Character, id: number, minLevel = 0): void {
  prune(store);
  const m = store.get(c.characterId) ?? new Map<number, { until: number; minLevel: number }>();
  m.set(id, { until: Date.now() + TTL, minLevel });
  store.set(c.characterId, m);
}
/** Einladung einlösen (einmalig); Rückgabe: Eintrag oder undefined (keine/abgelaufene Einladung) */
function take(store: Pending, c: Character, id: number): { until: number; minLevel: number } | undefined {
  const m = store.get(c.characterId);
  const e = m?.get(id);
  if (!m || e === undefined) return undefined;
  m.delete(id);
  if (m.size === 0) store.delete(c.characterId);
  return e.until >= Date.now() ? e : undefined;
}

/** Mindestlevel der Einladung, wenn der Aufrufer keins angibt (staff.ts/lspd.ts: Level 4 – niedrigste Einladestufe) */
const DEFAULT_INVITE_LEVEL = 4;

/**
 * YesNo.getData("fractionInvite", fractionId) an den Eingeladenen.
 * 12.12.2026: `minLevel` = Level-Prüfung des Einladenden; wird beim Annehmen erneut geprüft (wie die Fraktionssperre).
 */
export function sendFractionInvite(target: Character, fractionId: number, minLevel = DEFAULT_INVITE_LEVEL): void {
  remember(pendingFraction, target, fractionId, minLevel);
  target.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Bestätigung', text: 'Du wurdest in eine Fraktion eingeladen.', id: fractionId, function: 'yesNo_fractionInvite' }));
}
/** YesNo.getData("businessInvite", businessId) an den Eingeladenen */
export function sendCompanyInvite(target: Character, businessId: number): void {
  remember(pendingCompany, target, businessId);
  target.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Unternehmen', text: 'Du wurdest in ein Unternehmen eingeladen!', id: businessId, function: 'yesNo_companyInvite' }));
}

type JoinListener = (c: Character, fractionId: number) => void | Promise<void>;
const joinListeners: JoinListener[] = [];
/** Nach dem Fraktionsbeitritt (Bestand: bei Fraktion 2 LspdDienstblattSync.SyncUserToLspd) */
export function onFractionJoined(fn: JoinListener): void {
  joinListeners.push(fn);
}

/**
 * yesNo_fractionInvite angenommen.
 * 12.12.2026: Fraktionssperre und Mindestlevel werden beim Annehmen erneut geprüft und beim Beitritt alle übrigen
 * offenen Einladungen verworfen – vorher ließ sich die Sperre (z. B. nach Rauswurf mit noch offener Einladung einer
 * anderen Fraktion) umgehen.
 */
export async function acceptFractionInvite(p: IvPlayer, c: Character, fractionId: number, minLevel = DEFAULT_INVITE_LEVEL): Promise<void> {
  if (c.fractionId !== 0) return;
  if (c.frakSperre && c.frakSperre.getTime() > Date.now()) {
    const days = Math.floor((c.frakSperre.getTime() - Date.now()) / 86_400_000);
    return notify(p, 'red', 'Information', `Du kannst erst in ${days} Tagen wieder einer Fraktion beitreten!`);
  }
  if (c.level < minLevel) return notify(p, 'red', 'Information', 'Du kannst derzeit keiner Fraktion beitreten!');
  await clearMemberRights(c.characterId);
  if (c.fractionId !== 0) return;
  pendingFraction.delete(c.characterId);
  // Betreiberwunsch 12.12.2026: alle Fraktionen stellen als Rekrut (Rang 0) ein
  const rank = startRank(fractionId);
  c.fracRank = rank;
  c.fractionId = fractionId;
  c.duty = false;
  c.frakInvite = new Date();
  await db().execute('UPDATE `characters` SET `fractionID` = ?, `fracRank` = ?, `duty` = 0, `frakInvite` = ? WHERE `id` = ?', [fractionId, rank, toDbDateTime(c.frakInvite), c.characterId]);
  for (const fn of joinListeners) {
    try {
      await fn(c, fractionId);
    } catch (e) {
      log.error('Fraktionsbeitritt: Listener fehlgeschlagen', e);
    }
  }
  logFractionActivity(c.characterId, true, fractionId);
  notify(p, 'red', 'Information', 'Du bist der Organisation beigetreten!');
}

/** yesNo_companyInvite angenommen (BusinessHandler.addMember) */
export async function acceptCompanyInvite(p: IvPlayer, c: Character, businessId: number): Promise<void> {
  if (c.inBusiness) return;
  // Audit 12.12.2026: Unternehmen inzwischen aufgelöst → nicht beitreten (vorher Mitgliedschaft ohne Unternehmen)
  const [business] = await db().query('SELECT `id` FROM `business` WHERE `id` = ? LIMIT 1', [businessId]);
  if (!business) return notify(p, 'red', 'Information', 'Das Unternehmen existiert nicht mehr!');
  if (c.inBusiness) return;
  c.inBusiness = true;
  c.businessId = businessId;
  const [member] = await db().query('SELECT `memberCharacterID` FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ? LIMIT 1', [businessId, c.characterId]);
  if (!member) await db().execute('INSERT INTO `business_member` (`businessID`, `memberCharacterID`) VALUES (?, ?)', [businessId, c.characterId]);
  await db().execute('UPDATE `characters` SET `inBusiness` = 1, `businessID` = ? WHERE `id` = ?', [businessId, c.characterId]);
  notify(p, 'green', 'Information', 'Du bist dem Unternehmen beigetreten!');
}

let registered = false;
export function registerLaptopInvites(): void {
  if (registered) return;
  registered = true;
  const id = arg.int(0, 2_147_483_647);
  const state = arg.int();
  onClient('yesNo_fractionInvite', [id, state] as const, async (p, fractionId, st) => {
    const c = characterOf(p);
    const invite = c ? take(pendingFraction, c, fractionId) : undefined;
    if (!c || !invite) return;
    if (st === 1) await acceptFractionInvite(p, c, fractionId, invite.minLevel);
    else notify(p, 'red', 'Information', 'Du hast die Anfrage abgelehnt!');
  });
  onClient('yesNo_companyInvite', [id, state] as const, async (p, businessId, st) => {
    const c = characterOf(p);
    if (!c || !take(pendingCompany, c, businessId)) return;
    if (st === 1) await acceptCompanyInvite(p, c, businessId);
    else notify(p, 'red', 'Information', 'Du hast die Anfrage ablehnt!');
  });
}

/** Für Tests */
export function clearInvites(): void {
  pendingFraction.clear();
  pendingCompany.clear();
}
