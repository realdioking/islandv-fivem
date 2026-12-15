import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { toDbDateTime } from '../../shared/datetime';
import { joinWithinCap, memberCapText } from '../fraction/member-cap';
import { clearMemberRights } from '../fraction/member-rights';
import { minLevelForRank, startRank } from '../fraction/recruit';
import { holdsServiceIdentity, releaseServiceIdentity, SYSTEM_ACTOR } from '../fraction/service-identity';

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

/** 13.12.2026: zusätzlich der Einladende (Meldung, wenn der Beitritt am Mitglieder-Cap scheitert) */
interface Invite {
  until: number;
  inviterId?: number;
}
type Pending = Map<number, Map<number, Invite>>; // characterId → (id → Einladung)
const pendingFraction: Pending = new Map();
const pendingCompany: Pending = new Map();

/** Audit 12.12.2026: abgelaufene Einladungen entfernen (die Maps wuchsen mit jeder unbeantworteten Einladung) */
function prune(store: Pending, now = Date.now()): void {
  for (const [characterId, m] of store) {
    for (const [id, inv] of m) if (inv.until < now) m.delete(id);
    if (m.size === 0) store.delete(characterId);
  }
}

function remember(store: Pending, c: Character, id: number, inviter?: Character): void {
  prune(store);
  const m = store.get(c.characterId) ?? new Map<number, Invite>();
  m.set(id, { until: Date.now() + TTL, inviterId: inviter?.characterId });
  store.set(c.characterId, m);
}
/** Einladung einlösen (einmalig); null = keine oder abgelaufene Einladung */
function take(store: Pending, c: Character, id: number): Invite | null {
  const m = store.get(c.characterId);
  const inv = m?.get(id);
  if (!m || inv === undefined) return null;
  m.delete(id);
  if (m.size === 0) store.delete(c.characterId);
  return inv.until >= Date.now() ? inv : null;
}

/**
 * YesNo.getData("fractionInvite", fractionId) an den Eingeladenen.
 * 13.12.2026: Das Mindest-Visum bestimmt zentral `minLevelForRank(fractionId, startRank(fractionId))` (fraction/recruit.ts,
 * Rekrut ab Visum 3) – der Einladende prüft es vorher, beim Annehmen wird es erneut geprüft (wie die Fraktionssperre).
 * Vorher reichte jeder Aufrufer eine eigene Zahl durch (4 bzw. 7).
 */
export function sendFractionInvite(target: Character, fractionId: number, inviter?: Character): void {
  remember(pendingFraction, target, fractionId, inviter);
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

/** Gesamtprüfung 13.12.2026: Charaktere, deren Fraktionsbeitritt gerade läuft */
const joining = new Set<number>();
/** Gesamtprüfung 13.12.2026: Beitritt abgebrochen, weil der Charakter in der DB inzwischen einer Fraktion angehört */
class AlreadyMemberError extends Error {}

/**
 * yesNo_fractionInvite angenommen.
 * 12.12.2026: Fraktionssperre und Mindestlevel werden beim Annehmen erneut geprüft und beim Beitritt alle übrigen
 * offenen Einladungen verworfen – vorher ließ sich die Sperre (z. B. nach Rauswurf mit noch offener Einladung einer
 * anderen Fraktion) umgehen.
 * 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Prüfen und Schreiben atomar in einer Transaktion; ist die
 * Fraktion voll, erfahren es Eingeladener und (falls online) Einladender, die Einladung ist verbraucht.
 */
export async function acceptFractionInvite(p: IvPlayer, c: Character, fractionId: number, inviterId?: number): Promise<void> {
  if (c.fractionId !== 0) return;
  // Gesamtprüfung 13.12.2026: zwei gleichzeitig angenommene Einladungen (verschiedene Fraktionen) liefen beide durch,
  // weil c.fractionId erst nach mehreren awaits gesetzt wird – Sperre je Charakter vor dem ersten await.
  if (joining.has(c.characterId)) return;
  joining.add(c.characterId);
  try {
    await joinFraction(p, c, fractionId, inviterId);
  } finally {
    joining.delete(c.characterId);
  }
}

async function joinFraction(p: IvPlayer, c: Character, fractionId: number, inviterId?: number): Promise<void> {
  if (c.frakSperre && c.frakSperre.getTime() > Date.now()) {
    const days = Math.floor((c.frakSperre.getTime() - Date.now()) / 86_400_000);
    return notify(p, 'red', 'Information', `Du kannst erst in ${days} Tagen wieder einer Fraktion beitreten!`);
  }
  // Betreiberwunsch 12.12.2026: alle Fraktionen stellen als Rekrut (Rang 0) ein
  const rank = startRank(fractionId);
  // 13.12.2026: Mindest-Visum für den Einstellungsrang (Rang 0: Visum 3; würde startRank ≥ 1 liefern, gälte 4 bzw. 5)
  const min = minLevelForRank(fractionId, rank);
  if (c.level < min) return notify(p, 'red', 'Information', `Du kannst dieser Fraktion erst ab Visum ${min} beitreten!`);
  await clearMemberRights(c.characterId);
  if (c.fractionId !== 0) return;
  pendingFraction.delete(c.characterId);
  // 13.12.2026: Altlasten (Dienstnummer/Codename aus einer früheren Mitgliedschaft, vor der zentralen Freigabe beim
  // Verlassen) nicht in die neue Fraktion mitnehmen
  if (holdsServiceIdentity(c)) await releaseServiceIdentity({ characterId: c.characterId, fractionId: 0 }, SYSTEM_ACTOR, 'join');
  const joinedAt = new Date();
  // Gesamtprüfung 13.12.2026: nur schreiben, solange der Charakter auch in der DB fraktionslos ist (affectedRows 0 →
  // Abbruch; mit Mitglieder-Cap rollt die Transaktion zurück)
  let result: Awaited<ReturnType<typeof joinWithinCap>>;
  try {
    result = await joinWithinCap(fractionId, async (q) => {
      const res = await q.execute(
        'UPDATE `characters` SET `fractionID` = ?, `fracRank` = ?, `duty` = 0, `frakInvite` = ? WHERE `id` = ? AND (`fractionID` IS NULL OR `fractionID` = 0)',
        [fractionId, rank, toDbDateTime(joinedAt), c.characterId],
      );
      if (res.affectedRows === 0) throw new AlreadyMemberError();
    });
  } catch (e) {
    if (!(e instanceof AlreadyMemberError)) throw e;
    log.warn(`Fraktionsbeitritt ${c.characterId} → ${fractionId} abgebrochen: gehört in der DB bereits einer Fraktion an`);
    return notify(p, 'red', 'Information', 'Du gehörst bereits einer Fraktion an!');
  }
  if (!result.ok) {
    const full = `Mitgliederobergrenze erreicht (${memberCapText(result)})`;
    notify(p, 'red', 'Information', `Du kannst der Organisation nicht beitreten: ${full}.`);
    const inviter = inviterId === undefined ? undefined : [...characters.values()].find((o) => o.characterId === inviterId);
    if (inviter?.player.exists) notify(inviter.player, 'red', 'Einladung', `${c.firstname} ${c.lastname} konnte nicht beitreten: ${full}.`);
    return;
  }
  c.fracRank = rank;
  c.fractionId = fractionId;
  if (c.online) void hooks.fractionChanged.run(c.player); // ADMINTAG2
  c.duty = false;
  c.frakInvite = joinedAt;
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
    const invite = c ? take(pendingFraction, c, fractionId) : null;
    if (!c || !invite) return;
    if (st === 1) await acceptFractionInvite(p, c, fractionId, invite.inviterId);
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
