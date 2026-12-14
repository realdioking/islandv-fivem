import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { fractionById } from '../fraction/core';
import { logService } from '../fraction/service-log';
import { dayKey, isDue } from '../ops/schedule';
import { isSuspended } from '../../shared/suspension';
import { arg } from '../../shared/validation';
import { member, onBusinessMemberChanged } from './company';
import { manageBlockError } from './staff';
import { factionGroup, isOrgType, orgAccess, type OrgAccessInput, type OrgAccessResult, type OrgType } from './social-accounts-core';
import { ensureOrgProfile, findOrgProfile, purgeStaleGrants, syncOrgType, type OrgProfileRef, type OrgSource } from './social-org';

/**
 * ISLAACC – IslaPic-Organisationskonten (Betreiberwunsch 14.12.2026, docs/specs/ISLAACC-islapic-konten.md):
 * „… eine funktion um in andere IslaPic accounts einzuloggen falls man fraktions accounts erstellt oder fraktionen haben
 * automatisch ein account und R12 soll immer zugriff haben und andere fraktionsmitglieder via verwaltung zugriff darauf
 * geben, für business soll das gleiche gelten, die profile löschen sich wenn die fraktion oder das business nicht mehr
 * existieren.“
 *
 * - Jede Fraktion (Einstellung je Gruppe: Staats-/Dienstfraktionen, Gangs) und jedes Unternehmen hat ein Konto
 *   (social-org.ts): Anlage beim Abgleich (kurz nach dem Start und nächtlich), bei Gründung eines Unternehmens und bei
 *   Bedarf beim Öffnen der App. Aufgelöst wird beim Schließen des Unternehmens (business/close.ts, gleiche Transaktion)
 *   und im Abgleich (Fraktion/Unternehmen fehlt in der Datenbank).
 * - Aktives Konto je Charakter nur im Server-Speicher (Sitzung). Vor JEDER IslaPic-Aktion prüft verifyActing den Zugriff
 *   erneut (Mitgliedschaft, Rang/Besitzer oder Vergabe, Konto besteht); fehlt er, wird auf das eigene Profil
 *   zurückgeschaltet und die Aktion NICHT ausgeführt.
 * - Zugriff: Fraktion Rang ≥ social.orgFactionRank (12) immer, Unternehmen Besitzer immer (Manager per Einstellung);
 *   diese vergeben/entziehen Zugriff an Mitglieder (Verwalten-Fenster, IslapicAccessButton.vue). Ohne Mitgliedschaft
 *   nie – alte Vergaben verfallen damit sofort und werden nächtlich bzw. beim Austritt aus dem Unternehmen gelöscht.
 * - Audit: social_account_log (wer hat als welches Konto was getan) und actor_character_id an Beiträgen/Kommentaren;
 *   Fraktionen zusätzlich im Dienstprotokoll (logService „member_islapic“).
 */
const log = createLogger('islapic-accounts');
const HEADER = 'IslaPic';
const CAT = 'IslaPic';

export const ORG_SETTINGS = {
  factions: defineSetting({ key: 'social.orgFactions', label: 'Konten für Staats-/Dienstfraktionen (ID 1–10)', category: CAT, hint: 'aus = keine neuen Konten und kein Wechsel; bestehende Konten bleiben', type: 'bool', default: true }),
  gangs: defineSetting({ key: 'social.orgGangs', label: 'Konten für Gangs/Darknet (ID ab 11)', category: CAT, hint: 'aus = keine neuen Konten und kein Wechsel; bestehende Konten bleiben', type: 'bool', default: true }),
  businesses: defineSetting({ key: 'social.orgBusinesses', label: 'Konten für Unternehmen', category: CAT, hint: 'aus = keine neuen Konten und kein Wechsel; bestehende Konten bleiben', type: 'bool', default: true }),
  factionRank: defineSetting({ key: 'social.orgFactionRank', label: 'Fraktionskonto: Rang mit festem Zugriff und Vergaberecht', category: CAT, type: 'int', default: 12, min: 1, max: 12 }),
  businessManagers: defineSetting({ key: 'social.orgBusinessManagers', label: 'Unternehmenskonto: Manager wie Besitzer (fester Zugriff, Vergabe)', category: CAT, type: 'bool', default: false }),
  syncHour: defineSetting({ key: 'social.orgSyncHour', label: 'Nächtlicher Abgleich der Organisationskonten um (Uhr)', category: CAT, type: 'int', default: 5, min: 0, max: 23 }),
};

const rules = () => ({ factionRank: ORG_SETTINGS.factionRank.get(), businessManagers: ORG_SETTINGS.businessManagers.get() });

/** Konten dieses Typs (bzw. dieser Fraktionsgruppe) eingeschaltet? */
export function orgEnabled(type: OrgType, ownerId: number): boolean {
  if (type === 'business') return ORG_SETTINGS.businesses.get();
  return factionGroup(ownerId) === 'gang' ? ORG_SETTINGS.gangs.get() : ORG_SETTINGS.factions.get();
}

/* ---------- aktives Konto (Sitzung) ---------- */

export interface ActiveOrg {
  profileId: number;
  type: OrgType;
  ownerId: number;
  handle: string;
}
const active = new Map<number, ActiveOrg>();

/** Profil-ID, in deren Namen der Charakter gerade handelt (eigenes Profil = Charakter-ID) */
export const actingId = (c: Pick<Character, 'characterId'>): number => active.get(c.characterId)?.profileId ?? c.characterId;
export const actingOrg = (c: Pick<Character, 'characterId'>): ActiveOrg | undefined => active.get(c.characterId);
/** Online-Charaktere, die gerade als dieses Organisationskonto handeln (Benachrichtigungen an das Konto) */
export function charactersActingAs(profileId: number): Character[] {
  const out: Character[] = [];
  for (const [cid, a] of active) {
    if (a.profileId !== profileId) continue;
    for (const c of characters.values()) if (c.characterId === cid && c.loaded) out.push(c);
  }
  return out;
}

/* ---------- Zugriff ---------- */

export interface OrgAccessState extends OrgAccessResult {
  profile: OrgProfileRef | null;
}

async function granted(q: Queryable, profileId: number, characterId: number): Promise<boolean> {
  const [r] = await q.query('SELECT 1 AS `x` FROM `social_account_access` WHERE `profile_id` = ? AND `character_id` = ? LIMIT 1', [profileId, characterId]);
  return !!r;
}

/** Name der Organisation (Fraktion aus dem Speicher, Unternehmen aus der Datenbank); '' = existiert nicht */
async function orgName(type: OrgType, ownerId: number): Promise<string> {
  if (type === 'faction') return fractionById(ownerId)?.name ?? '';
  const [r] = await db().query('SELECT `name` FROM `business` WHERE `id` = ? LIMIT 1', [ownerId]);
  return r ? String(r.name ?? '') : '';
}

/**
 * Zugriff eines (online) Charakters auf das Konto seiner Fraktion bzw. seines Unternehmens. Mitgliedschaft aus dem
 * Charakter (Fraktion/Rang/Suspendierung) bzw. aus business_member (Besitzer/Manager). Mit `ensure` wird ein fehlendes
 * Konto angelegt (nur wenn Zugriff besteht und der Typ eingeschaltet ist).
 */
export async function orgAccessFor(c: Character, type: OrgType, ownerId: number, ensure = false): Promise<OrgAccessState> {
  const none: OrgAccessState = { access: false, byRank: false, canGrant: false, profile: null };
  if (!(ownerId > 0) || !orgEnabled(type, ownerId)) return none;
  let input: OrgAccessInput;
  if (type === 'faction') {
    if (c.fractionId !== ownerId) return none;
    input = { type, member: true, rank: c.fracRank, owner: false, manager: false, suspended: isSuspended(c), granted: false };
  } else {
    if (c.businessId !== ownerId || !c.inBusiness) return none;
    const m = await member(ownerId, c.characterId);
    if (!m) return none;
    input = { type, member: true, rank: 0, owner: m.owner, manager: m.coOwner, suspended: false, granted: false };
  }
  let profile = await findOrgProfile(db(), type, ownerId);
  const pre = orgAccess(input, rules());
  if (!profile && ensure && pre.access) {
    const name = await orgName(type, ownerId);
    if (name) profile = await ensureOrgProfile(db(), type, ownerId, name);
  }
  if (!profile) return { ...pre, access: false, profile: null };
  const res = pre.byRank ? pre : orgAccess({ ...input, granted: await granted(db(), profile.id, c.characterId) }, rules());
  return { ...res, profile };
}

/**
 * Vor jeder IslaPic-Aktion: handelt der Charakter als Organisationskonto, Zugriff erneut prüfen. Fehlt er (Austritt,
 * Rangverlust, Entzug, Konto aufgelöst, Typ abgeschaltet), zurück auf das eigene Profil – Rückgabe: Hinweistext (die
 * Aktion wird dann nicht ausgeführt) oder null.
 */
export async function verifyActing(c: Character): Promise<string | null> {
  const a = active.get(c.characterId);
  if (!a) return null;
  const st = await orgAccessFor(c, a.type, a.ownerId);
  if (st.access && st.profile?.id === a.profileId) return null;
  active.delete(c.characterId);
  return `Du hast keinen Zugriff mehr auf das Konto @${a.handle} – du nutzt wieder dein eigenes Profil.`;
}

/* ---------- Kontenliste und Wechsel ---------- */

export type AccountKey = 'own' | OrgType;
export interface AccountView {
  key: AccountKey;
  /** Handle ('' = eigenes Profil noch nicht angelegt) */
  handle: string;
  label: string;
  active: boolean;
}

/** Konten, auf die der Charakter zugreifen darf (eigenes Profil immer zuerst) */
export async function accountsFor(c: Character, ownHandle: string): Promise<AccountView[]> {
  const cur = active.get(c.characterId);
  const out: AccountView[] = [{ key: 'own', handle: ownHandle, label: 'Eigenes Profil', active: !cur }];
  const add = async (type: OrgType, ownerId: number, label: string) => {
    if (!(ownerId > 0)) return;
    const st = await orgAccessFor(c, type, ownerId, true);
    if (st.access && st.profile) out.push({ key: type, handle: st.profile.handle, label, active: cur?.profileId === st.profile.id });
  };
  await add('faction', c.fractionId, fractionById(c.fractionId)?.name ? `Fraktion ${fractionById(c.fractionId)!.name}` : 'Fraktion');
  if (c.inBusiness) await add('business', c.businessId, 'Unternehmen');
  return out;
}

/** Konto wechseln; Fehlertext oder null */
export async function switchAccount(c: Character, key: string): Promise<string | null> {
  if (key === 'own') {
    const prev = active.get(c.characterId);
    active.delete(c.characterId);
    if (prev) auditOrg(c, prev.profileId, 'switch_off', `@${prev.handle}`);
    return null;
  }
  if (!isOrgType(key)) return 'Unbekanntes Konto.';
  const ownerId = key === 'faction' ? c.fractionId : c.businessId;
  const st = await orgAccessFor(c, key, ownerId, true);
  if (!st.access || !st.profile) return 'Auf dieses Konto hast du keinen Zugriff.';
  active.set(c.characterId, { profileId: st.profile.id, type: key, ownerId, handle: st.profile.handle });
  auditOrg(c, st.profile.id, 'switch', `@${st.profile.handle}`);
  return null;
}

/* ---------- Audit ---------- */

const pendingAudit = new Set<Promise<void>>();
/** Für Tests: angestoßene Protokolleinträge abwarten */
export const flushOrgAudit = async (): Promise<void> => {
  await Promise.all([...pendingAudit]);
};

/**
 * Handlung als Organisationskonto protokollieren (fire-and-forget, blockiert die Aktion nie). `profileId` < 0 =
 * Organisationskonto; eigene Profile werden nicht protokolliert.
 */
export function auditOrg(c: Pick<Character, 'characterId' | 'accountId'>, profileId: number, action: string, target: unknown = ''): void {
  if (!(profileId < 0)) return;
  try {
    const job = db()
      .execute('INSERT INTO `social_account_log` (`profile_id`, `character_id`, `account_id`, `action`, `target`) VALUES (?, ?, ?, ?, ?)', [
        profileId,
        c.characterId,
        c.accountId,
        action.slice(0, 24),
        String(target ?? '').slice(0, 128),
      ])
      .then(
        () => undefined,
        (e) => log.error(`IslaPic-Kontoprotokoll (${action}) fehlgeschlagen`, e),
      );
    pendingAudit.add(job);
    void job.finally(() => pendingAudit.delete(job));
  } catch (e) {
    log.error(`IslaPic-Kontoprotokoll (${action}) fehlgeschlagen`, e);
  }
}

/** Audit für die aktuelle Aktion des Charakters (nur wenn er als Organisationskonto handelt) */
export function auditActing(c: Character, action: string, target: unknown = ''): void {
  const a = active.get(c.characterId);
  if (a) auditOrg(c, a.profileId, action, target);
}

/* ---------- Zugriffsvergabe (Verwalten-Fenster) ---------- */

interface Target {
  characterId: number;
  name: string;
  online?: Character;
  byRank: boolean;
}

/** Mitglied der eigenen Organisation per Account-ID (online oder aus der Datenbank) */
async function targetOf(c: Character, type: OrgType, accountId: number): Promise<Target | null> {
  const r = rules();
  const online = characters.get(accountId);
  if (type === 'faction') {
    if (online && online.fractionId === c.fractionId) return { characterId: online.characterId, name: `${online.firstname} ${online.lastname}`, online, byRank: online.fracRank >= r.factionRank };
    const [row] = await db().query('SELECT `id`, `firstname`, `lastname`, `fracRank` FROM `characters` WHERE `account_id` = ? AND `fractionID` = ? LIMIT 1', [accountId, c.fractionId]);
    if (!row) return null;
    return { characterId: n(row.id), name: `${String(row.firstname ?? '')} ${String(row.lastname ?? '')}`.trim(), byRank: n(row.fracRank) >= r.factionRank };
  }
  let t: { characterId: number; name: string; online?: Character } | null = null;
  if (online && online.businessId === c.businessId) t = { characterId: online.characterId, name: `${online.firstname} ${online.lastname}`, online };
  else {
    const [row] = await db().query('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `account_id` = ? AND `businessID` = ? LIMIT 1', [accountId, c.businessId]);
    if (row) t = { characterId: n(row.id), name: `${String(row.firstname ?? '')} ${String(row.lastname ?? '')}`.trim() };
  }
  if (!t) return null;
  const m = await member(c.businessId, t.characterId);
  if (!m) return null;
  return { ...t, byRank: m.owner || (r.businessManagers && m.coOwner) };
}

export interface AccessWindowData {
  kind: OrgType;
  accountId: number;
  name: string;
  handle: string;
  granted: boolean;
  byRank: boolean;
  editable: boolean;
}
export type AccessWindowError = { kind: OrgType; accountId: number; error: string; hidden: boolean };

/** Daten des Knopfs im Verwalten-Fenster; hidden = Knopf ausblenden (keine Vergabeberechtigung, Typ aus) */
export async function accessWindow(c: Character, kind: OrgType, accountId: number): Promise<AccessWindowData | AccessWindowError> {
  const ownerId = kind === 'faction' ? c.fractionId : c.businessId;
  const me = await orgAccessFor(c, kind, ownerId, true);
  if (!me.canGrant || !me.profile) return { kind, accountId, error: 'Nur die Leitung kann IslaPic-Zugriff vergeben.', hidden: true };
  const t = await targetOf(c, kind, accountId);
  if (!t) return { kind, accountId, error: kind === 'faction' ? 'Kein Mitglied deiner Fraktion.' : 'Kein Mitglied deines Unternehmens.', hidden: false };
  const has = await granted(db(), me.profile.id, t.characterId);
  return { kind, accountId, name: t.name, handle: me.profile.handle, granted: has, byRank: t.byRank, editable: !t.byRank && t.characterId !== c.characterId };
}

/** Zugriff geben/entziehen; Fehlertext oder null */
export async function setAccess(p: IvPlayer, c: Character, kind: OrgType, accountId: number, value: boolean): Promise<string | null> {
  const ownerId = kind === 'faction' ? c.fractionId : c.businessId;
  const me = await orgAccessFor(c, kind, ownerId, true);
  if (!me.canGrant || !me.profile) return 'Nur die Leitung kann IslaPic-Zugriff vergeben.';
  // Fraktion: wie die übrigen Verwaltungsaktionen nur im Dienst (öffentlicher Dienst) und nicht suspendiert
  if (kind === 'faction') {
    const blocked = manageBlockError(c);
    if (blocked) return blocked;
  }
  const t = await targetOf(c, kind, accountId);
  if (!t) return kind === 'faction' ? 'Kein Mitglied deiner Fraktion.' : 'Kein Mitglied deines Unternehmens.';
  if (t.characterId === c.characterId) return 'Du hast bereits Zugriff.';
  if (t.byRank) return `${t.name} hat bereits immer Zugriff.`;
  const profileId = me.profile.id;
  if (value) await db().execute('INSERT IGNORE INTO `social_account_access` (`profile_id`, `character_id`, `granted_by`, `granted_at`) VALUES (?, ?, ?, NOW())', [profileId, t.characterId, c.characterId]);
  else {
    await db().execute('DELETE FROM `social_account_access` WHERE `profile_id` = ? AND `character_id` = ?', [profileId, t.characterId]);
    // handelt das Mitglied gerade als dieses Konto: sofort zurück auf das eigene Profil
    const cur = active.get(t.characterId);
    if (cur?.profileId === profileId) active.delete(t.characterId);
  }
  const what = value ? 'erteilt' : 'entzogen';
  auditOrg(c, profileId, value ? 'access_grant' : 'access_revoke', `${t.name} (#${t.characterId})`);
  if (kind === 'faction') logService(c, 'member_islapic', `IslaPic-Zugriff @${me.profile.handle} ${what}`, t.name);
  notify(p, value ? 'green' : 'red', HEADER, `${t.name}: Zugriff auf @${me.profile.handle} ${what}.`);
  if (t.online) notify(t.online.player, value ? 'green' : 'red', HEADER, `${c.firstname} ${c.lastname} hat dir den Zugriff auf das IslaPic-Konto @${me.profile.handle} ${value ? 'gegeben' : 'entzogen'}.`);
  log.info(`${kind} ${ownerId}: ${c.characterId} setzt IslaPic-Zugriff ${value} für ${t.characterId}`);
  return null;
}

/* ---------- Abgleich ---------- */

/** Fraktionen und Unternehmen aus der Datenbank abgleichen (Anlage, Auflösung, alte Vergaben) */
export async function syncOrgAccounts(): Promise<void> {
  const d = db();
  const tx = <T>(fn: (q: Queryable) => Promise<T>) => d.transaction(fn);
  const fractions: OrgSource[] = (await d.query('SELECT `id`, `name` FROM `fraction`')).map((r) => ({ ownerId: n(r.id), name: String(r.name ?? '') }));
  const businesses: OrgSource[] = (await d.query('SELECT `id`, `name` FROM `business`')).map((r) => ({ ownerId: n(r.id), name: String(r.name ?? '') }));
  const f = await syncOrgType(d, tx, { type: 'faction', existing: fractions, wanted: (s) => orgEnabled('faction', s.ownerId) });
  const b = await syncOrgType(d, tx, { type: 'business', existing: businesses, wanted: (s) => orgEnabled('business', s.ownerId) });
  const purged = await purgeStaleGrants(d);
  for (const [what, r] of [['Fraktionen', f], ['Unternehmen', b]] as const) {
    if (r.skipped) log.warn(`IslaPic-Konten ${what}: Abgleich übersprungen (${r.skipped})`);
    else if (r.created || r.deleted) log.info(`IslaPic-Konten ${what}: ${r.created} angelegt, ${r.deleted} aufgelöst`);
  }
  if (purged) log.info(`IslaPic-Konten: ${purged} verfallene Zugriffe entfernt`);
}

let startSyncDone = false;
let lastSyncDay: string | null = null;
async function syncTick(now = new Date()): Promise<void> {
  if (startSyncDone && !isDue(now, ORG_SETTINGS.syncHour.get(), 0, lastSyncDay)) return;
  if (startSyncDone) lastSyncDay = dayKey(now);
  startSyncDone = true;
  await syncOrgAccounts();
}

/** Nur für Tests */
export function resetOrgAccounts(): void {
  active.clear();
  pendingAudit.clear();
  startSyncDone = false;
  lastSyncDay = null;
}
export const runOrgSyncTick = syncTick;

/* ---------- Registrierung ---------- */

const KIND = arg.str(8, 1);
const ACCOUNT = arg.int(1, 2_147_483_647);
let registered = false;

/** Aus registerLaptopSocial (einmalig): Verwalten-Events, Unternehmens-Hook, Abgleich-Takt, Abmelden */
export function registerSocialAccounts(): void {
  if (registered) return;
  registered = true;
  const sendWindow = async (p: IvPlayer, c: Character, kind: OrgType, accountId: number) => {
    p.triggerEvent('laptop_islapicAccess_setData', JSON.stringify(await accessWindow(c, kind, accountId)));
  };
  onClient('laptop_islapicAccess_open', [KIND, ACCOUNT] as const, async (p, kind, accountId) => {
    const c = characterOf(p);
    if (!c || !isOrgType(kind)) return;
    await sendWindow(p, c, kind, accountId);
  });
  onClient(
    'laptop_islapicAccess_set',
    [KIND, ACCOUNT, arg.bool()] as const,
    async (p, kind, accountId, value) => {
      const c = characterOf(p);
      if (!c || !isOrgType(kind)) return;
      const error = await setAccess(p, c, kind, accountId, value);
      if (error) notify(p, 'red', HEADER, error);
      await sendWindow(p, c, kind, accountId);
    },
    { cost: 2 },
  );
  // Unternehmen: Konto bei Gründung (Besitzer eingetragen), Vergabe verfällt bei Austritt/Kündigung
  onBusinessMemberChanged((businessId, characterId, m) => {
    if (m?.owner && orgEnabled('business', businessId)) {
      void orgName('business', businessId)
        .then((name) => (name ? ensureOrgProfile(db(), 'business', businessId, name) : null))
        .catch((e) => log.error(`IslaPic-Konto für Unternehmen ${businessId}`, e));
    }
    if (m === null) {
      void (async () => {
        const pr = await findOrgProfile(db(), 'business', businessId);
        if (pr) await db().execute('DELETE FROM `social_account_access` WHERE `profile_id` = ? AND `character_id` = ?', [pr.id, characterId]);
        const cur = active.get(characterId);
        if (cur?.type === 'business' && cur.ownerId === businessId) active.delete(characterId);
      })().catch((e) => log.error(`IslaPic-Zugriff Unternehmen ${businessId}/${characterId}`, e));
    }
  });
  // erster Abgleich beim ersten Takt nach dem Start, danach nächtlich (social.orgSyncHour)
  every('islapic-org-sync', 5 * 60_000, () => syncTick());
  hooks.playerLeaving.add('islapic-accounts', (p) => {
    const c = characterOf(p);
    if (c) active.delete(c.characterId);
  });
}
