import { logAdmin } from '../admin/log';
import { findAccountByLicense, findAccountsByDiscord, type AccountRow } from '../auth/accounts';
import { characterOf } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { can, defineRights, rankAllowed } from '../core/rights';
import { defineSetting, onSettingChange, setSetting } from '../core/server-settings';
import { parseIdentifiers, primaryLicense } from '../../shared/identity';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { cleanText } from '../../shared/validation';

/**
 * OPS2 3 – Wartungsmodus (Betreiberwunsch 14.12.2026, docs/specs/OPS2-betrieb2.md).
 *
 * - /wartung an <Minuten> [Dauer] <Grund>: Ankündigung mit Countdown (Meldung an alle bei Start und jede Minute, wie
 *   /restart), danach Wartung aktiv. Minuten 0 = sofort. Optionale Dauer (Minuten) ergibt das erwartete Ende, das im
 *   Verbindungs-Text erscheint. /wartung aus beendet die Wartung bzw. bricht die Ankündigung ab. /wartung zeigt den Stand.
 * - Aktiv = Einstellung ops.maintenance (server_setting) – daher auch als Schalter in /settings und über Neustarts
 *   erhalten. Grund, geplanter Beginn und erwartetes Ende stehen in ops_maintenance (V090); eine laufende Ankündigung
 *   wird nach einem Neustart mit der Restzeit fortgesetzt (Beginn schon vorbei = Wartung beginnt sofort).
 * - Während der Wartung dürfen nur Accounts mit dem Recht betrieb.maintenanceJoin verbinden (Standard: jedes
 *   Teammitglied ab Rang 1; Häkchen je Rang im Rechte-Panel). Prüfung in auth/connect.ts nach Bann-/Discord-Prüfung,
 *   der Abweisungstext nennt Grund und erwartete Dauer. Beim Beginn werden – abschaltbar über ops.maintenanceKick –
 *   verbundene Spieler ohne dieses Recht mit demselben Text getrennt (normaler Verlassen-Ablauf, es wird gespeichert).
 * - Neustart (admin/restart.ts) bleibt unabhängig: dessen Verbindungssperre (world.allowConnect) wird vorher geprüft
 *   und meldet weiter „Der Server wird neugestartet!“. Nach dem Neustart gilt die Wartung weiter.
 */
const log = createLogger('maintenance');

const CATEGORY = 'Betrieb';
export const MAINTENANCE_KEY = 'ops.maintenance';
const S_ACTIVE = defineSetting({
  key: MAINTENANCE_KEY,
  label: 'Wartungsmodus: nur Teammitglieder dürfen verbinden',
  category: CATEGORY,
  hint: 'sofort an/aus; mit Ankündigung: /wartung an <Minuten> [Dauer] <Grund>',
  type: 'bool',
  default: false,
});
const S_KICK = defineSetting({ key: 'ops.maintenanceKick', label: 'Wartungsmodus: Spieler ohne Teamrecht beim Beginn trennen', category: CATEGORY, type: 'bool', default: true });

export const OPS_MAINTENANCE_RIGHTS = defineRights('Betrieb', {
  maintenance: { label: '/wartung – Wartungsmodus ankündigen, starten und beenden', minRank: 6 },
  maintenanceJoin: { label: 'Wartungsmodus – trotzdem verbinden und nicht getrennt werden', minRank: 1 },
});

export const MAX_LEAD_MINUTES = 180;
export const MAX_DURATION_MINUTES = 24 * 60;
export const REASON_MIN = 3;
export const REASON_MAX = 120;
export const DEFAULT_REASON = 'Wartungsarbeiten';
const MINUTE = 60_000;

export interface MaintenanceState {
  reason: string;
  /** geplanter Beginn (ms) – während der Ankündigung in der Zukunft */
  startsAt: number | null;
  /** erwartetes Ende (ms) oder null (offen) */
  expectedEnd: number | null;
  accountId: number | null;
}

const st: MaintenanceState = { reason: '', startsAt: null, expectedEnd: null, accountId: null };
let countdown: ReturnType<typeof setTimeout> | null = null;
/** Spiegel der Einstellung, um Übergänge (aus → an) zu erkennen */
let active = false;
/** erst nach dem Start (Datenbank geladen) auf Änderungen reagieren – nicht beim Laden der Einstellungen */
let started = false;
let clock = () => Date.now();

export const isMaintenanceActive = (): boolean => S_ACTIVE.get();
export const maintenanceState = (): Readonly<MaintenanceState> => st;
export const maintenancePending = (): boolean => countdown !== null;

const pad = (n: number) => String(n).padStart(2, '0');
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Text für Verbindungsabweisung und Trennen */
export function maintenanceText(now = clock()): string {
  const reason = st.reason || DEFAULT_REASON;
  let end: string;
  if (st.expectedEnd === null) end = 'Das Ende ist noch offen – bitte versuche es später erneut.';
  else if (st.expectedEnd > now) end = `Voraussichtlich bis ${hm(st.expectedEnd)} Uhr (noch ca. ${Math.max(1, Math.ceil((st.expectedEnd - now) / MINUTE))} Minuten).`;
  else end = 'Die Wartung dauert länger als geplant – bitte versuche es etwas später erneut.';
  return `Der Server ist im Wartungsmodus. Grund: ${reason}. ${end}`;
}

/** Darf ein Account (aus der DB) während der Wartung verbinden? */
export const accountMayJoin = (a: Pick<AccountRow, 'adminLevel'>): boolean => rankAllowed(OPS_MAINTENANCE_RIGHTS.maintenanceJoin, Number(a.adminLevel) || 0);

/**
 * Verbindungsprüfung (auth/connect.ts): null = darf verbinden, sonst Abweisungstext. Ohne Wartung keine Abfrage.
 * Account über die Rockstar-Lizenz, sonst eindeutig über die Discord-ID (noch nicht an die Lizenz gebundene Accounts).
 */
export async function maintenanceConnectVerdict(q: Queryable, identifiers: readonly string[]): Promise<string | null> {
  if (!isMaintenanceActive()) return null;
  const ids = parseIdentifiers(identifiers);
  const license = primaryLicense(ids);
  let account: AccountRow | null = license ? await findAccountByLicense(q, license) : null;
  if (!account && ids.discord) {
    const list = await findAccountsByDiscord(q, ids.discord);
    if (list.length === 1) account = list[0]!;
  }
  return account && accountMayJoin(account) ? null : maintenanceText();
}

function announce(color: string, text: string): void {
  for (const p of players.all()) notify(p, color, 'Wartung', text, 15);
}

async function saveState(q: Queryable): Promise<void> {
  await q.execute(
    'INSERT INTO `ops_maintenance` (`id`, `reason`, `starts_at`, `expected_end`, `account_id`, `updated_at`) VALUES (1, ?, ?, ?, ?, NOW()) ' +
      'ON DUPLICATE KEY UPDATE `reason` = VALUES(`reason`), `starts_at` = VALUES(`starts_at`), `expected_end` = VALUES(`expected_end`), `account_id` = VALUES(`account_id`), `updated_at` = NOW()',
    [st.reason, st.startsAt === null ? null : toDbDateTime(new Date(st.startsAt)), st.expectedEnd === null ? null : toDbDateTime(new Date(st.expectedEnd)), st.accountId],
  );
}

function clearCountdown(): void {
  if (countdown) clearTimeout(countdown);
  countdown = null;
}

/** Verbundene Spieler ohne Teamrecht trennen (normaler Verlassen-Ablauf mit Speichern) */
export function kickNonTeam(): number {
  if (!S_KICK.get()) return 0;
  const text = maintenanceText();
  let n = 0;
  for (const p of players.all()) {
    if (can(p, OPS_MAINTENANCE_RIGHTS.maintenanceJoin)) continue;
    p.kick(text);
    n++;
  }
  return n;
}

/** Reaktion auf die Einstellung (Befehl, Countdown-Ende oder /settings) */
function onActiveChanged(v: boolean): void {
  if (v === active) return;
  active = v;
  if (!started) return;
  if (v) {
    clearCountdown();
    if (!st.reason) st.reason = DEFAULT_REASON;
    // Beginn festhalten (auch wenn über /settings ohne Ankündigung eingeschaltet)
    if (st.startsAt === null || st.startsAt > clock()) st.startsAt = clock();
    void saveState(db()).catch((e: unknown) => log.error('Wartungszustand speichern fehlgeschlagen', e));
    announce('orange', `Wartungsmodus aktiv: ${st.reason}. Nur Teammitglieder können verbinden.`);
    const kicked = kickNonTeam();
    log.info(`Wartungsmodus aktiv (${st.reason}); ${kicked} Spieler ohne Teamrecht getrennt`);
  } else {
    clearCountdown();
    st.reason = '';
    st.startsAt = st.expectedEnd = null;
    void db()
      .execute('DELETE FROM `ops_maintenance` WHERE `id` = 1')
      .catch((e: unknown) => log.error('Wartungszustand löschen fehlgeschlagen', e));
    announce('green', 'Die Wartung ist beendet – der Server ist wieder für alle geöffnet.');
    log.info('Wartungsmodus beendet');
  }
}
onSettingChange(MAINTENANCE_KEY, (v) => onActiveChanged(v === true));

/** Wartung jetzt beginnen (Einstellung setzen – löst onActiveChanged aus) */
async function begin(byAccount: number): Promise<void> {
  clearCountdown();
  if (!isMaintenanceActive()) await setSetting(db(), MAINTENANCE_KEY, true, byAccount);
}

/** Countdown-Schritt: Meldung je volle Minute Restzeit, am Ende Beginn */
function tick(byAccount: number): void {
  countdown = null;
  if (st.startsAt === null) return;
  const left = st.startsAt - clock();
  if (left <= 500) {
    void begin(byAccount).catch((e: unknown) => log.error('Wartung starten fehlgeschlagen', e));
    return;
  }
  const minutes = Math.ceil(left / MINUTE);
  announce('orange', `Wartung in ${minutes} Minute${minutes === 1 ? '' : 'n'}: ${st.reason}.${st.expectedEnd ? ` Voraussichtlich bis ${hm(st.expectedEnd)} Uhr.` : ''} Bitte rechtzeitig sicher ausloggen.`);
  // bis zur nächsten vollen Minute Restzeit (bzw. zum Beginn)
  const next = left - (minutes - 1) * MINUTE;
  countdown = setTimeout(() => tick(byAccount), Math.max(500, next));
}

/**
 * Wartung ankündigen (lead > 0) oder sofort beginnen (lead = 0). Ersetzt eine laufende Ankündigung.
 * Liefert einen Fehlertext oder null.
 */
export async function scheduleMaintenance(leadMinutes: number, durationMinutes: number | null, reason: string, byAccount: number): Promise<string | null> {
  if (isMaintenanceActive()) return 'Die Wartung läuft bereits – erst /wartung aus.';
  if (!Number.isInteger(leadMinutes) || leadMinutes < 0 || leadMinutes > MAX_LEAD_MINUTES) return `Vorlauf 0–${MAX_LEAD_MINUTES} Minuten.`;
  if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > MAX_DURATION_MINUTES)) return `Dauer 1–${MAX_DURATION_MINUTES} Minuten.`;
  const text = cleanText(reason, REASON_MAX);
  if (text.length < REASON_MIN) return `Bitte einen Grund angeben (mindestens ${REASON_MIN} Zeichen).`;
  clearCountdown();
  const now = clock();
  st.reason = text;
  st.startsAt = now + leadMinutes * MINUTE;
  st.expectedEnd = durationMinutes === null ? null : st.startsAt + durationMinutes * MINUTE;
  st.accountId = byAccount;
  await saveState(db());
  if (leadMinutes === 0) await begin(byAccount);
  else tick(byAccount);
  return null;
}

/** Wartung beenden bzw. Ankündigung abbrechen. Liefert false, wenn nichts lief. */
export async function endMaintenance(byAccount: number): Promise<boolean> {
  if (isMaintenanceActive()) {
    await setSetting(db(), MAINTENANCE_KEY, false, byAccount);
    return true;
  }
  if (!countdown && st.startsAt === null) return false;
  clearCountdown();
  st.reason = '';
  st.startsAt = st.expectedEnd = null;
  await db().execute('DELETE FROM `ops_maintenance` WHERE `id` = 1');
  announce('green', 'Die angekündigte Wartung wurde abgesagt.');
  return true;
}

/** Nach dem Laden (Startphase): Zustand lesen, laufende Ankündigung fortsetzen */
export async function startMaintenance(q: Queryable = db()): Promise<void> {
  started = true;
  active = isMaintenanceActive();
  const [r] = await q.query('SELECT `reason`, `starts_at`, `expected_end`, `account_id` FROM `ops_maintenance` WHERE `id` = 1');
  if (r) {
    st.reason = String(r.reason ?? '');
    st.startsAt = parseDbDate(r.starts_at)?.getTime() ?? null;
    st.expectedEnd = parseDbDate(r.expected_end)?.getTime() ?? null;
    st.accountId = r.account_id === null || r.account_id === undefined ? null : Number(r.account_id);
  }
  if (active) {
    log.warn(`Wartungsmodus ist aktiv (${st.reason || DEFAULT_REASON}) – nur Teammitglieder können verbinden. Beenden: /wartung aus oder /settings.`);
    return;
  }
  if (r && st.startsAt !== null) {
    log.info(`Angekündigte Wartung wird fortgesetzt (Beginn ${hm(st.startsAt)} Uhr)`);
    tick(st.accountId ?? 0);
  }
}

export function stopMaintenance(): void {
  clearCountdown();
}

/** Für Tests */
export function resetMaintenanceForTests(now: () => number = () => Date.now()): void {
  clearCountdown();
  st.reason = '';
  st.startsAt = st.expectedEnd = null;
  st.accountId = null;
  active = false;
  started = false;
  clock = now;
}

function statusText(): string {
  if (isMaintenanceActive()) return `Wartung aktiv seit ${st.startsAt ? `${hm(st.startsAt)} Uhr` : 'unbekannt'}: ${st.reason || DEFAULT_REASON}. ${st.expectedEnd ? `Erwartetes Ende ${hm(st.expectedEnd)} Uhr.` : 'Ende offen.'}`;
  if (countdown && st.startsAt !== null) return `Wartung angekündigt für ${hm(st.startsAt)} Uhr: ${st.reason}.${st.expectedEnd ? ` Erwartetes Ende ${hm(st.expectedEnd)} Uhr.` : ''}`;
  return 'Kein Wartungsmodus aktiv oder angekündigt.';
}

const who = (p: IvPlayer) => {
  const c = characterOf(p);
  return `${c ? `${c.firstname} ${c.lastname}` : p.displayName}(${p.accountName ?? ''})`;
};
const USAGE = '/wartung an <Minuten> [Dauer] <Grund> | /wartung aus';

export function registerMaintenance(): void {
  command(
    '/wartung',
    async ({ p, words }) => {
      if (!can(p, OPS_MAINTENANCE_RIGHTS.maintenance)) return;
      const sub = (words[1] ?? '').toLowerCase();
      try {
        if (sub === '') return notify(p, 'yellow', 'Wartung', `${statusText()} · ${USAGE}`, 20);
        if (sub === 'an') {
          const lead = tryInt(words[2]);
          if (lead === null) return notify(p, 'red', 'Wartung', USAGE);
          // optionale Dauer: zweite Zahl, wenn danach noch ein Grund folgt
          const dur = words.length > 4 ? tryInt(words[3]) : null;
          const reason = words.slice(dur === null ? 3 : 4).join(' ');
          const err = await scheduleMaintenance(lead, dur, reason, p.accountId ?? 0);
          if (err) return notify(p, 'red', 'Wartung', err);
          logAdmin(p, 'Wartung', `${who(p)} hat den Wartungsmodus ${lead === 0 ? 'gestartet' : `in ${lead} Minuten angekündigt`}${dur !== null ? ` (Dauer ${dur} Minuten)` : ''}: ${st.reason}`, false);
          return notify(p, 'green', 'Wartung', statusText(), 15);
        }
        if (sub === 'aus') {
          const done = await endMaintenance(p.accountId ?? 0);
          if (!done) return notify(p, 'red', 'Wartung', 'Es ist keine Wartung aktiv oder angekündigt.');
          logAdmin(p, 'Wartung', `${who(p)} hat den Wartungsmodus beendet bzw. die Ankündigung abgesagt.`, false);
          return notify(p, 'green', 'Wartung', 'Wartung beendet.');
        }
        notify(p, 'red', 'Wartung', USAGE);
      } catch (e) {
        log.error('/wartung fehlgeschlagen', e);
        notify(p, 'red', 'Wartung', 'Aktion fehlgeschlagen (siehe Server-Log).');
      }
    },
    {
      group: 'Team',
      usage: '/wartung [an <Minuten> [Dauer] <Grund> | aus]',
      desc: 'Wartungsmodus: nur Teammitglieder dürfen verbinden (mit Ankündigung)',
      right: OPS_MAINTENANCE_RIGHTS.maintenance,
    },
  );
}
