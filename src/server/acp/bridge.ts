import { NonceGuard, acpSecretValid, verifyAcp } from '../core/acp-sign';
import { db, type Queryable } from '../core/db';
import { registerHttpRoute, type HttpReply, type HttpRequest } from '../core/http';
import { createLogger } from '../core/logger';
import { canActor, loadAccountActor, type AdminActor } from '../admin/actor';
import { SETTINGS_RIGHT, changeSettingAs, panelData, saveRankNamesAs } from '../admin/settings-panel';
import { runToolAs } from '../admin/settings-tools';
import { rankTable } from '../fraction/rank-names';
import { isOwner, panelData as rightsPanelData, resetToDefault, setRightMinRank, setRole } from '../admin/rights-panel';
import { setAdminStage, setVerwaltung, teamList, TEAM_RIGHTS } from '../admin/commands/rights';
import { BALANCE_RIGHTS, panelData as balancePanelData, setHandling, setWeaponFactor, undoLast } from '../balance';
import { AC_RIGHTS, acCaseView, acNote, acPardon, acRelease, acSet, acSettingsView } from '../anticheat';
import { formatAcStats, loadAcStats } from '../anticheat/stats';
import { takeJailTarget } from '../admin/jail';
import { resolveTargetArgs, type TargetRef } from '../character/lookup';
import { ladderRanks, stageOf } from '../core/admin-ladder';
import { defineRights } from '../core/rights';
import { characters } from '../character/character';
import { PAYDAY_SECONDS, PAYDAY_SETTINGS } from '../economy/payday';
import { enterCode, referralView } from '../economy/referral';
import * as manage from './manage';

/**
 * ACP 17.12.2026 (ADR-049): Brücke Web-ACP → Spielserver.
 * Das Website-Backend (eigener Prozess) schickt signierte POST-Anfragen an /islandv/acp/… (FXServer-HTTP).
 * Der Spielserver prüft Signatur, Alter und Einmalwert, lädt den Account aus der DB und führt die Aktion mit
 * denselben Funktionen und Rechten aus wie /settings ingame. Dadurch wirken Änderungen sofort (Cache im Spielserver)
 * und landen im selben Admin-Log. Ohne Convar islandv_acp_secret (≥ 32 Zeichen) ist die Brücke aus.
 */
const log = createLogger('acp');

/** ACP 18.12.2026: Admin-Log im Web lesen (ingame gibt es dafür keinen Befehl; Projektleiter stellt es in /rechte ein) */
export const ACP_RIGHTS = defineRights('Team', {
  adminLog: { key: 'acp.adminlog', label: 'Web-ACP: Admin-Log ansehen und durchsuchen', minRank: 7 },
});

const reply = (status: number, data: unknown): HttpReply => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(data) });

export interface AcpDeps {
  secret: string;
  q: () => Queryable;
  now: () => number;
  guard: NonceGuard;
}

type Handler = (a: AdminActor, body: Record<string, unknown>) => Promise<HttpReply> | HttpReply;

const DENIED = () => reply(403, { error: 'Dazu fehlt dir das Recht.' });
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
/** Fehlertext oder null → Antwort */
const done = (error: string | null, text = 'Gespeichert – gilt ab sofort.') => reply(error ? 400 : 200, error ? { error } : { ok: true, text });
const result = (r: { ok: boolean; text: string }) => reply(r.ok ? 200 : 400, r.ok ? { ok: true, text: r.text } : { error: r.text });
/** ACPEDIT: Antwort der Verwaltung – Fehler 400 mit error, sonst die Daten (Listen/Details/Text) */
const out = (r: { ok: boolean; error?: string } & Record<string, unknown>) => (r.ok ? reply(200, r) : reply(r.error === 'Dazu fehlt dir das Recht.' ? 403 : 400, { error: r.error }));
/** Zahl aus Eingabe; leer/null = Standard (null), sonst NaN bei Unsinn (prüfen die Fachfunktionen) */
const optionalNumber = (v: unknown): number | null => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));

/** Ziel wie ingame: „Vorname Nachname“ oder Accountname */
async function targetOf(raw: unknown): Promise<TargetRef | string> {
  const words = str(raw, 64).split(' ').filter(Boolean);
  if (words.length < 1 || words.length > 2) return 'Bitte Accountname oder Vorname Nachname angeben.';
  const r = await resolveTargetArgs(['ziel', ...words]);
  if (!r.ok) return r.error;
  if (r.target.used !== words.length) return 'Spieler nicht gefunden (Vor- und Nachname oder Accountname).';
  return r.target;
}
async function jailTargetOf(raw: unknown) {
  const words = str(raw, 64).split(' ').filter(Boolean);
  if (words.length < 1 || words.length > 2) return null;
  const r = await takeJailTarget(['ziel', ...words]);
  return r.target && r.target.accountId > 0 && r.used === words.length ? r.target : null;
}

const teamRights = (a: AdminActor) => ({ rank: canActor(a, TEAM_RIGHTS.setRank), teamver: canActor(a, TEAM_RIGHTS.setTeamVer), frakver: canActor(a, TEAM_RIGHTS.setFrakVer) });
const acRights = (a: AdminActor) => ({
  info: canActor(a, AC_RIGHTS.acinfo),
  pardon: canActor(a, AC_RIGHTS.acpardon),
  release: canActor(a, AC_RIGHTS.acrelease),
  note: canActor(a, AC_RIGHTS.acnote),
  set: canActor(a, AC_RIGHTS.acset),
  stats: canActor(a, AC_RIGHTS.acstats),
});
const LOG_PAGE = 50;

const HANDLERS: Record<string, Handler> = {
  /** Wer bin ich, was darf ich im ACP */
  '/acp/me': (a) => {
    const team = teamRights(a);
    return reply(200, {
      accountId: a.accountId,
      name: a.name,
      stage: stageOf(a.subject.rankId),
      rights: {
        settings: canActor(a, SETTINGS_RIGHT),
        rights: isOwner(a),
        team: team.rank || team.teamver || team.frakver,
        balance: canActor(a, BALANCE_RIGHTS.open),
        anticheat: canActor(a, AC_RIGHTS.acinfo),
        log: canActor(a, ACP_RIGHTS.adminLog),
      },
      // ACPEDIT 18.12.2026: Verwaltung (Spieler, Business, Fahrzeuge, Fraktionen) – Einzelrechte für die Oberfläche
      manage: manage.manageRights(a),
    });
  },

  // ---------- Verwaltung (ACPEDIT 18.12.2026) – Rechte prüft manage.ts je Aktion
  '/acp/manage/players': async (a, b) => out(await manage.searchPlayers(a, b.search)),
  '/acp/manage/player': async (a, b) => out(await manage.playerDetail(a, Number(b.id) || 0)),
  '/acp/manage/player/action': async (a, b) => out(await manage.playerAction(a, b)),
  // PRIVACY 18.12.2026: Datenauskunft (JSON) und Vorschau des Löschauftrags
  '/acp/manage/player/export': async (a, b) => out(await manage.privacyExport(a, Number(b.id) || 0)),
  '/acp/manage/player/erase-plan': async (a, b) => out(await manage.privacyPlan(a, Number(b.id) || 0)),
  '/acp/manage/businesses': async (a, b) => out(await manage.businessList(a, b.search)),
  '/acp/manage/business': async (a, b) => out(await manage.businessDetail(a, Number(b.id) || 0)),
  '/acp/manage/business/action': async (a, b) => out(await manage.businessAction(a, b)),
  '/acp/manage/vehicles': async (a, b) => out(await manage.vehicleSearch(a, b.search)),
  '/acp/manage/vehicle/action': async (a, b) => out(await manage.vehicleAction(a, b)),
  '/acp/manage/fractions': async (a) => out(await manage.fractionList(a)),
  '/acp/manage/fraction': async (a, b) => out(await manage.fractionDetail(a, Number(b.id) || 0)),
  '/acp/manage/fraction/action': async (a, b) => out(await manage.fractionAction(a, b)),

  // ---------- UCP (jeder angemeldete Account, nur eigene Daten)
  /** UCP3: Live-Werte, die nur der Spielserver kennt (Erfahrung je Stufe, Payday-Takt, Standort/Restzeit online) */
  '/acp/ucp/live': (a) => {
    const online = [...characters.values()]
      .filter((c) => c.loaded && c.accountId === a.accountId)
      .map((c) => {
        const pos = c.player.position;
        return { id: c.characterId, level: c.level, exp: c.exp, paydaySeconds: Math.max(0, Math.round(c.paydayTime)), position: { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) } };
      });
    return reply(200, { expPerLevel: PAYDAY_SETTINGS.expPerLevel.get(), paydayInterval: PAYDAY_SECONDS(), online });
  },
  '/acp/ucp/referral': async (a) => reply(200, await referralView(a.accountId)),
  '/acp/ucp/referral/enter': async (a, b) => {
    const r = await enterCode(a.accountId, str(b.code, 16), { late: true });
    return r.ok ? reply(200, { ok: true, text: r.text }) : reply(400, { error: r.error });
  },

  // ---------- Rechte (/rechte, nur Projektleiter)
  '/acp/rights': async (a) => (isOwner(a) ? reply(200, JSON.parse(await rightsPanelData())) : DENIED()),
  '/acp/rights/set': async (a, b) => (isOwner(a) ? done(await setRightMinRank(a, str(b.key, 64), Number(b.minRank))) : DENIED()),
  '/acp/rights/reset': async (a, b) => {
    if (!isOwner(a)) return DENIED();
    const scope = b.scope === 'category' ? 'category' : 'right';
    return done(await resetToDefault(a, scope, str(b.value, 64)), 'Auf Standard zurückgesetzt.');
  },
  '/acp/rights/role': async (a, b) => (isOwner(a) ? done(await setRole(a, str(b.target, 64), str(b.role, 32), b.grant === true), 'Rolle gespeichert.') : DENIED()),

  // ---------- Team (/sa, /settv, /setfv)
  '/acp/team': async (a) => {
    const can = teamRights(a);
    if (!can.rank && !can.teamver && !can.frakver) return DENIED();
    const stages = [{ stage: 0, name: 'Spieler (kein Rang)' }, ...ladderRanks().map((r) => ({ stage: stageOf(r.id), name: r.name }))];
    return reply(200, { can, myStage: stageOf(a.subject.rankId), stages, members: await teamList() });
  },
  '/acp/team/stage': async (a, b) => {
    if (!teamRights(a).rank) return DENIED();
    const stage = Number(b.stage);
    if (!Number.isInteger(stage) || stage < 0 || stage > 100) return reply(400, { error: 'Ungültige Stufe.' });
    const t = await targetOf(b.target);
    if (typeof t === 'string') return reply(400, { error: t });
    return result(await setAdminStage(a, t, stage));
  },
  '/acp/team/ver': async (a, b) => {
    const kind = b.kind === 'frakver' ? 'frakver' : b.kind === 'teamver' ? 'teamver' : null;
    if (!kind) return reply(400, { error: 'Ungültige Eingabe.' });
    if (!teamRights(a)[kind]) return DENIED();
    const t = await targetOf(b.target);
    if (typeof t === 'string') return reply(400, { error: t });
    return result(await setVerwaltung(a, t, kind, b.grant === true));
  },

  // ---------- Balancing (/balance)
  '/acp/balance': (a) => {
    if (!canActor(a, BALANCE_RIGHTS.open)) return DENIED();
    return reply(200, { ...(JSON.parse(balancePanelData()) as object), can: { weapons: canActor(a, BALANCE_RIGHTS.weapons), vehicles: canActor(a, BALANCE_RIGHTS.vehicles) } });
  },
  '/acp/balance/weapon': async (a, b) => done(await setWeaponFactor(a, str(b.weapon, 32), optionalNumber(b.value))),
  '/acp/balance/handling': async (a, b) => done(await setHandling(a, str(b.model, 32), str(b.field, 40), optionalNumber(b.value))),
  '/acp/balance/undo': async (a) => {
    const text = await undoLast(a);
    const ok = text.startsWith('Zurückgenommen');
    return reply(ok ? 200 : 400, ok ? { ok: true, text } : { error: text });
  },

  // ---------- Anti-Cheat (/acinfo, /acpardon, /acrelease, /acnote, /acset, /acstats)
  '/acp/ac': (a) => (canActor(a, AC_RIGHTS.acinfo) ? reply(200, { can: acRights(a), settings: acSettingsView() }) : DENIED()),
  '/acp/ac/case': async (a, b) => {
    if (!canActor(a, AC_RIGHTS.acinfo)) return DENIED();
    const t = await jailTargetOf(b.target);
    if (!t) return reply(404, { error: 'Spieler/Account nicht gefunden.' });
    return reply(200, { target: { accountId: t.accountId, name: t.displayName }, case: await acCaseView(t.accountId, 25) });
  },
  '/acp/ac/action': async (a, b) => {
    const action = str(b.action, 16);
    if (action !== 'pardon' && action !== 'release' && action !== 'note') return reply(400, { error: 'Ungültige Aktion.' });
    const t = await jailTargetOf(b.target);
    if (!t) return reply(404, { error: 'Spieler/Account nicht gefunden.' });
    const err = action === 'pardon' ? await acPardon(a, t) : action === 'release' ? await acRelease(a, t) : await acNote(a, t, str(b.note, 500));
    return done(err, action === 'pardon' ? 'Akte zurückgesetzt.' : action === 'release' ? 'Letzte Strafe aufgehoben.' : 'Vermerk gespeichert.');
  },
  '/acp/ac/set': async (a, b) => done(await acSet(a, str(b.key, 64), Number(String(b.value ?? '').replace(',', '.')))),
  '/acp/ac/stats': async (a, b) => {
    if (!canActor(a, AC_RIGHTS.acstats)) return DENIED();
    const days = Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return reply(400, { error: 'Zeitraum: 1–90 Tage.' });
    return reply(200, { days, lines: formatAcStats(await loadAcStats(db(), days)) });
  },

  // ---------- Admin-Log
  '/acp/log': async (a, b) => {
    if (!canActor(a, ACP_RIGHTS.adminLog)) return DENIED();
    const page = Math.max(0, Math.min(1000, Math.trunc(Number(b.page) || 0)));
    const q = str(b.search, 64);
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    const rows = await db().query<{ id: number; time: Date | string; type: string; text: string; accID: number; username: string | null }>(
      'SELECT l.`id`, l.`time`, l.`type`, l.`text`, l.`accID`, a.`username` FROM `log_admin` l LEFT JOIN `account` a ON a.`id` = l.`accID`' +
        (q ? ' WHERE l.`type` LIKE ? OR l.`text` LIKE ? OR a.`username` LIKE ?' : '') +
        ' ORDER BY l.`id` DESC LIMIT ? OFFSET ?',
      q ? [like, like, like, LOG_PAGE + 1, page * LOG_PAGE] : [LOG_PAGE + 1, page * LOG_PAGE],
    );
    return reply(200, {
      page,
      more: rows.length > LOG_PAGE,
      entries: rows.slice(0, LOG_PAGE).map((r) => ({ id: Number(r.id), time: new Date(r.time).toISOString(), type: String(r.type), text: String(r.text), admin: r.username ?? `Acc ${r.accID}` })),
    });
  },
  /** Alles wie /settings: Einstellungen, Werkzeuge (web: false = nur ingame), Rangbezeichnungen */
  '/acp/settings': (a) => {
    if (!canActor(a, SETTINGS_RIGHT)) return reply(403, { error: 'Dazu fehlt dir das Recht.' });
    return { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: panelData() };
  },
  '/acp/tool': async (a, b) => {
    if (!canActor(a, SETTINGS_RIGHT)) return reply(403, { error: 'Dazu fehlt dir das Recht.' });
    const key = typeof b.key === 'string' ? b.key.slice(0, 64) : '';
    const actionId = typeof b.actionId === 'string' ? b.actionId.slice(0, 64) : '';
    const values = b.values && typeof b.values === 'object' && !Array.isArray(b.values) ? (b.values as Record<string, unknown>) : {};
    if (!key || !actionId) return reply(400, { error: 'Ungültige Eingabe.' });
    const r = await runToolAs(a, key, actionId, values);
    return reply(r.ok ? 200 : 400, r.ok ? { ok: true, text: r.text } : { error: r.text });
  },
  '/acp/ranks': (a, b) => {
    if (!canActor(a, SETTINGS_RIGHT)) return reply(403, { error: 'Dazu fehlt dir das Recht.' });
    const fractionId = Number(b.fractionId);
    if (!Number.isInteger(fractionId) || fractionId < 1 || fractionId > 10_000) return reply(400, { error: 'Ungültige Fraktion.' });
    return reply(200, { fractionId, ranks: rankTable(fractionId) });
  },
  '/acp/ranks/save': async (a, b) => {
    const fractionId = Number(b.fractionId);
    const names = b.names && typeof b.names === 'object' && !Array.isArray(b.names) ? (b.names as Record<string, unknown>) : null;
    if (!Number.isInteger(fractionId) || fractionId < 1 || fractionId > 10_000 || !names) return reply(400, { error: 'Ungültige Eingabe.' });
    const r = await saveRankNamesAs(a, fractionId, names);
    return reply(r.ok ? 200 : 400, r.ok ? { ok: true, text: r.text } : { error: r.text });
  },
  '/acp/settings/set': async (a, b) => {
    const key = typeof b.key === 'string' ? b.key : '';
    const value = b.value === null ? null : typeof b.value === 'string' || typeof b.value === 'number' || typeof b.value === 'boolean' ? String(b.value) : undefined;
    if (!key || key.length > 64 || value === undefined || (value !== null && value.length > 64)) return reply(400, { error: 'Ungültige Eingabe.' });
    const error = await changeSettingAs(a, key, value);
    return error ? reply(400, { error }) : reply(200, { ok: true });
  },
};

export async function handleAcp(req: HttpRequest, d: AcpDeps): Promise<HttpReply> {
  const path = req.path.split('?')[0];
  const body = req.body ?? '';
  const why = verifyAcp(d.secret, req.headers, path, body, d.now(), d.guard);
  if (why) {
    log.warn(`ACP-Anfrage abgelehnt (${why}) von ${req.address ?? '?'}`);
    return reply(401, { error: 'unauthorized' });
  }
  const handler = HANDLERS[path];
  if (!handler) return reply(404, { error: 'Nicht gefunden' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(body || '{}');
  } catch {
    return reply(400, { error: 'Ungültige Eingabe.' });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reply(400, { error: 'Ungültige Eingabe.' });
  const b = parsed as Record<string, unknown>;
  const actor = await loadAccountActor(d.q(), Number(b.accountId));
  if (!actor) return reply(403, { error: 'Account nicht gefunden oder gesperrt.' });
  return handler(actor, b);
}

function convar(name: string): string {
  const g = globalThis as { GetConvar?: (n: string, fb: string) => string };
  return typeof g.GetConvar === 'function' ? g.GetConvar(name, '') : '';
}

export function registerAcpBridge(): void {
  const secret = convar('islandv_acp_secret');
  if (!acpSecretValid(secret)) {
    log.info('ACP-Brücke aus (islandv_acp_secret fehlt oder ist kürzer als 32 Zeichen)');
    return;
  }
  const deps: AcpDeps = { secret, q: db, now: Date.now, guard: new NonceGuard() };
  registerHttpRoute('/acp/', (req) => handleAcp(req, deps), { post: true });
  log.info('ACP-Brücke aktiv (/acp/)');
}
