import { notifyTeam, anticheatLog } from './report';
import { fullName, sendToCheckpointPrison } from '../admin/jail';
import type { Character } from '../character/character';
import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { sendWebhook } from '../core/discord';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';

/**
 * Phase 1b – Anti-Cheat-Stufenmodell (ADR-019, Betreiberentscheidung 12.12.2026). Kein automatischer Bann.
 *
 * Stufe 1 – Verdacht: jede Erkennung wird in `ac_detection` (und wie bisher `log_anticheat`) gespeichert, das Team
 *   (Adminlevel 3+) bekommt eine Meldung (je Spieler und Prüfung höchstens alle 30 s).
 * Stufe 2 – bestätigt: Punkte der Erkennungen im 15-Minuten-Fenster (leicht 1, stark 2, eindeutig 3) erreichen 3
 *   (auf Bewährung 2) und es gibt eine eindeutige Erkennung oder mindestens zwei Erkennungen. Dann automatisch:
 *   Checkpoint-Prison (30 Checkpoints, je Wiederholung doppelt, höchstens 240), Bewährung (7 Tage je Verstoß) und
 *   Rückbuchung von Geld, das seit dem ersten Verdacht im Fenster dazugekommen ist.
 * Stufe 3 – Bann: nur manuell durch das Team.
 */
const log = createLogger('anticheat:strikes');

/** info = nur Hinweis ans Team (z. B. Wirtschaftssprung): wird gespeichert, zählt aber nie zur Bestätigung */
export type Severity = 'info' | 'soft' | 'strong' | 'hard';
const WEIGHT: Record<Severity, number> = { info: 0, soft: 1, strong: 2, hard: 3 };

/** Schwellen; die mit * sind per /acset ingame einstellbar (anticheat/settings.ts, Tabelle ac_settings) */
export const AC_RULES = {
  windowMs: 15 * 60_000,
  confirmScore: 3,
  probationConfirmScore: 2,
  baseCheckpoints: 30,
  maxCheckpoints: 240,
  probationDaysPerOffence: 7,
  notifyCooldownMs: 30_000,
};

/** Anzeigenamen der Prüfungen (Meldungen, Logs, /acinfo) */
export const DETECTOR_LABEL: Record<string, string> = {
  voice: 'Sprachchat-Manipulation (pma-Kanal-Event)',
  teleport: 'Teleport',
  speedhack: 'Speedhack',
  noclip: 'Noclip/Fly',
  health: 'Leben/Weste über Maximum',
  godmode: 'Godmode',
  weapon: 'Verbotene Waffe',
  ammo: 'Munitions-Manipulation',
  weapon_hit: 'Treffer mit nicht besessener Waffe',
  damage_distance: 'Unplausible Trefferdistanz',
  aimbot: 'Aimbot-Muster',
  explosion: 'Explosion ohne passende Waffe',
  cpp_speed: 'Checkpoint-Prison zu schnell',
  godmode_damage: 'Godmode (Treffer ohne Lebensverlust)',
  headshot_ratio: 'Auffällige Kopfschuss-Quote',
  economy_money: 'Geldsprung',
  economy_items: 'Item-Sprung',
  client: 'Client-Meldung',
};
const label = (d: string) => DETECTOR_LABEL[d] ?? d;

interface Detection {
  detector: string;
  severity: Severity;
  details: string;
  at: number;
}
interface Window {
  detections: Detection[];
  /** Bargeld + Bank beim ersten Verdacht im Fenster (Grundlage der Rückbuchung) */
  moneySnapshot: number;
}
export interface AcCase {
  offences: number;
  probationUntil: Date | null;
}

const windows = new Map<number, Window>();
const cases = new Map<number, AcCase>();
const lastNotify = new Map<string, number>();
/**
 * Gesamtprüfung 13.12.2026: Zeitpunkt der letzten automatischen Sanktion je Account. Innerhalb von `windowMs` danach
 * (und solange das Checkpoint-Prison läuft) wird nicht erneut sanktioniert – sonst löste jede gefälschte
 * „eindeutige“ Client-Meldung eine weitere Strafe, Team-Meldung, Webhook und einen Prison-Neustart aus.
 */
const lastSanction = new Map<number, number>();
/** Gesamtprüfung 13.12.2026: Drossel für Client-Meldungen (anticheat_send) je Account und Prüfung */
const clientReports = new Map<string, { at: number; suppressed: number }>();
export const CLIENT_REPORT_COOLDOWN_MS = 30_000;

/**
 * Gesamtprüfung 13.12.2026: Client-Meldungen sind fälschbar und kamen ungedrosselt (bis 20/s) – jede erzeugte DB-Zeile,
 * Team-Meldung und ggf. Sanktion. Höchstens eine Meldung je Account und Prüfung alle 30 s wird verarbeitet; die
 * dazwischen verworfenen werden gezählt. Liefert null (verwerfen) oder die Zahl der seither verworfenen Meldungen.
 */
export function admitClientReport(accountId: number, kind: string, now = Date.now()): number | null {
  const key = `${accountId}:${kind}`;
  const e = clientReports.get(key);
  if (e && now - e.at < CLIENT_REPORT_COOLDOWN_MS) {
    e.suppressed++;
    return null;
  }
  const suppressed = e?.suppressed ?? 0;
  clientReports.set(key, { at: now, suppressed: 0 });
  return suppressed;
}

const money = (c: Character) => c.moneyHand + c.moneyBank;
export const onProbation = (k: AcCase | undefined, now = Date.now()) => !!k?.probationUntil && k.probationUntil.getTime() > now;

/** Akte laden (zwischengespeichert, bis der Spieler geht) */
export async function loadCase(accountId: number): Promise<AcCase> {
  const cached = cases.get(accountId);
  if (cached) return cached;
  const rows = await db().query<{ offences: number; probation_until: Date | string | null }>('SELECT `offences`, `probation_until` FROM `ac_case` WHERE `account_id` = ?', [accountId]);
  const r = rows[0];
  const k: AcCase = { offences: Number(r?.offences ?? 0), probationUntil: r?.probation_until ? new Date(r.probation_until) : null };
  cases.set(accountId, k);
  return k;
}

/** Punkte im Fenster und ob der Fall als bestätigt gilt (rein, für Tests) */
export function evaluate(detections: readonly Detection[], probation: boolean): { score: number; confirmed: boolean } {
  const score = detections.reduce((s, d) => s + WEIGHT[d.severity], 0);
  const threshold = probation ? AC_RULES.probationConfirmScore : AC_RULES.confirmScore;
  const confirmed = score >= threshold && (detections.some((d) => d.severity === 'hard') || detections.length >= 2);
  return { score, confirmed };
}

/** Checkpoints für den n-ten bestätigten Verstoß */
export const checkpointsFor = (offence: number) => Math.min(AC_RULES.maxCheckpoints, AC_RULES.baseCheckpoints * 2 ** Math.max(0, offence - 1));

function webhook(c: Character, title: string, description: string, color: string): void {
  sendWebhook(loadConfig().webhooks.anticheat, `${c.fullName}(${c.player.accountName ?? c.accountId})`, { title, description, color });
}

/**
 * Eine Erkennung melden. Liefert true, wenn sie den Fall bestätigt hat (Strafe ausgelöst).
 * Aufrufer prüfen Ausnahmen (Admindienst, Tod, Paintball …) selbst – nur sie kennen den Zusammenhang.
 */
export async function detect(c: Character, detector: string, severity: Severity, details: string, now = Date.now()): Promise<boolean> {
  if (!c.loaded || c.accountId <= 0) return false;
  const pos = c.player.position;
  const text = details.slice(0, 255);
  db()
    .execute('INSERT INTO `ac_detection` (`account_id`, `character_id`, `detector`, `severity`, `details`, `x`, `y`, `z`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      c.accountId,
      c.characterId,
      detector,
      severity,
      text,
      pos.x,
      pos.y,
      pos.z,
    ])
    .catch((e) => log.error('ac_detection konnte nicht gespeichert werden', e));
  anticheatLog(c, `Verdacht ${label(detector)} (${severity}): ${text}`);
  if (severity === 'info') {
    const key = `${c.accountId}:${detector}`;
    const last = lastNotify.get(key);
    if (last === undefined || now - last >= AC_RULES.notifyCooldownMs) {
      lastNotify.set(key, now);
      notifyTeam('Anti-Cheat', `Hinweis: ${c.fullName} (Acc ${c.accountId}) – ${label(detector)}: ${text}`, { onlyToggleChat: false, color: 'yellow' });
    }
    return false;
  }

  let w = windows.get(c.accountId);
  if (!w) {
    w = { detections: [], moneySnapshot: money(c) };
    windows.set(c.accountId, w);
  }
  w.detections = w.detections.filter((d) => now - d.at <= AC_RULES.windowMs);
  if (w.detections.length === 0) w.moneySnapshot = money(c);
  w.detections.push({ detector, severity, details: text, at: now });

  let k: AcCase;
  try {
    k = await loadCase(c.accountId);
  } catch (e) {
    log.error('ac_case konnte nicht geladen werden', e);
    k = { offences: 0, probationUntil: null };
  }
  // Audit 12.12.2026: parallele Erkennungen (z. B. MG-Salve) – hat eine andere das Fenster während des awaits schon
  // bestraft, nicht ein zweites Mal sanktionieren
  if (windows.get(c.accountId) !== w) return false;
  const probation = onProbation(k, now);
  const { score, confirmed } = evaluate(w.detections, probation);

  const key = `${c.accountId}:${detector}`;
  const last = lastNotify.get(key);
  if (confirmed || last === undefined || now - last >= AC_RULES.notifyCooldownMs) {
    lastNotify.set(key, now);
    notifyTeam('Anti-Cheat', `Verdacht: ${c.fullName} (Acc ${c.accountId}) – ${label(detector)}: ${text}${probation ? ' [Bewährung]' : ''} (Punkte ${score})`, {
      onlyToggleChat: false,
      color: 'yellow',
    });
  }
  if (!confirmed) return false;
  windows.delete(c.accountId);
  // Gesamtprüfung 13.12.2026: keine neue Sanktion während einer laufenden (Checkpoint-Prison aktiv – außer der Prüfung
  // des Prisons selbst) bzw. innerhalb des Fensters nach der letzten. Die Erkennungen stehen bereits in der DB.
  const prev = lastSanction.get(c.accountId);
  if ((prev !== undefined && now - prev < AC_RULES.windowMs) || (c.cpjail && detector !== 'cpp_speed')) {
    anticheatLog(c, `Bestätigung ohne neue Sanktion (Sanktion läuft bereits): ${label(detector)}`);
    return false;
  }
  lastSanction.set(c.accountId, now);
  // Audit 12.12.2026: Aufrufer rufen detect per void auf – Fehler der Sanktion hier abfangen statt unbehandelt
  try {
    await sanction(c, k, w, now);
  } catch (e) {
    log.error(`Anti-Cheat-Sanktion für Acc ${c.accountId} fehlgeschlagen`, e);
    notifyTeam('Anti-Cheat', `Sanktion für ${c.fullName} (Acc ${c.accountId}) fehlgeschlagen – bitte manuell prüfen!`, { onlyToggleChat: false, color: 'red' });
  }
  return true;
}

async function sanction(c: Character, k: AcCase, w: Window, now: number): Promise<void> {
  const reasons = [...new Set(w.detections.map((d) => label(d.detector)))].join(', ');
  const offence = k.offences + 1;
  const checkpoints = checkpointsFor(offence);
  const probationUntil = new Date(now + AC_RULES.probationDaysPerOffence * offence * 86_400_000);
  k.offences = offence;
  k.probationUntil = probationUntil;
  const reason = `Anti-Cheat: ${reasons}`.slice(0, 255);
  try {
    await db().execute(
      'INSERT INTO `ac_case` (`account_id`, `offences`, `last_offence`, `probation_until`, `last_reason`) VALUES (?, ?, NOW(), ?, ?) ON DUPLICATE KEY UPDATE `offences` = VALUES(`offences`), `last_offence` = NOW(), `probation_until` = VALUES(`probation_until`), `last_reason` = VALUES(`last_reason`)',
      [c.accountId, offence, probationUntil, reason],
    );
    await db().execute('UPDATE `ac_detection` SET `confirmed` = 1 WHERE `account_id` = ? AND `created_at` >= ?', [c.accountId, new Date(w.detections[0]!.at - 1000)]);
  } catch (e) {
    log.error('ac_case konnte nicht gespeichert werden', e);
  }

  // Rückbuchung: was seit dem ersten Verdacht dazugekommen ist (zuerst Bank, dann Bargeld). Betrag wird gemerkt,
  // damit „Strafe aufheben“ (/acrelease) ihn erstatten kann.
  const gained = Math.max(0, Math.round(money(c) - w.moneySnapshot));
  let refunded = 0;
  if (gained > 0) {
    const fromBank = Math.min(gained, Math.max(0, Math.floor(c.moneyBank)));
    if (fromBank > 0) c.bankTransaction('Anti-Cheat Rückbuchung', -fromBank, false);
    const fromHand = Math.min(gained - fromBank, Math.max(0, Math.floor(c.moneyHand)));
    if (fromHand > 0) c.handTransaction('Anti-Cheat Rückbuchung', -fromHand);
    refunded = fromBank + fromHand;
  }
  db()
    .execute('UPDATE `ac_case` SET `last_refund` = ?, `last_character_id` = ? WHERE `account_id` = ?', [refunded, c.characterId, c.accountId])
    .catch((e) => log.error('Rückbuchung konnte nicht vermerkt werden', e));

  await sendToCheckpointPrison({ online: c, accountId: c.accountId, displayName: fullName(c) }, checkpoints, reason);
  const until = probationUntil.toLocaleDateString('de-DE');
  notify(
    c.player,
    'red',
    'Anti-Cheat',
    `Es wurden wiederholt Unregelmäßigkeiten erkannt (${reasons}). Du musst ${checkpoints} Checkpoints ablaufen und bist bis ${until} auf Bewährung.${refunded > 0 ? ` $${refunded} wurden zurückgebucht.` : ''} Bei einem Fehler wende dich an den Support.`,
    30,
  );
  const summary = `${c.fullName} (Acc ${c.accountId}) – Verstoß Nr. ${offence}: ${reasons}. ${checkpoints} Checkpoints, Bewährung bis ${until}${refunded > 0 ? `, Rückbuchung $${refunded}` : ''}.`;
  notifyTeam('Anti-Cheat', `Bestätigt: ${summary}`, { onlyToggleChat: false, color: 'red', seconds: 30 });
  anticheatLog(c, `Bestätigt: ${summary}`);
  webhook(c, 'Anti-Cheat – bestätigt', `${summary}\n${w.detections.map((d) => `• ${label(d.detector)}: ${d.details}`).join('\n')}`.slice(0, 4000), '16711680');
}

/** /acpardon: Akte zurücksetzen (Verstöße 0, Bewährung beendet) */
export async function pardon(accountId: number): Promise<void> {
  await db().execute('UPDATE `ac_case` SET `offences` = 0, `probation_until` = NULL WHERE `account_id` = ?', [accountId]);
  cases.delete(accountId);
  windows.delete(accountId);
  lastSanction.delete(accountId);
}

export interface ReleaseResult {
  refunded: number;
  offences: number;
}

/**
 * Teil 2 – Auto-Strafe mit einem Befehl aufheben (Fehlerkennung): letzter Verstoß wird abgezogen, Bewährung endet,
 * die Rückbuchung wird auf das Bankkonto des damaligen Charakters erstattet, die Erkennungen seit der letzten Strafe
 * gelten nicht mehr als bestätigt. Das Checkpoint-Prison beendet der Aufrufer. Liefert null, wenn es keine Strafe gibt.
 */
export async function releaseLastSanction(accountId: number, online: Character | undefined): Promise<ReleaseResult | null> {
  const rows = await db().query<{ offences: number; last_refund: number; last_character_id: number | null; last_offence: Date | string | null }>(
    'SELECT `offences`, `last_refund`, `last_character_id`, `last_offence` FROM `ac_case` WHERE `account_id` = ?',
    [accountId],
  );
  const r = rows[0];
  if (!r || Number(r.offences) <= 0) return null;
  const offences = Number(r.offences) - 1;
  const refund = Math.max(0, Math.round(Number(r.last_refund) || 0));
  await db().transaction(async (tx) => {
    await tx.execute('UPDATE `ac_case` SET `offences` = ?, `probation_until` = NULL, `last_refund` = 0 WHERE `account_id` = ?', [offences, accountId]);
    if (r.last_offence) await tx.execute('UPDATE `ac_detection` SET `confirmed` = 0 WHERE `account_id` = ? AND `confirmed` = 1 AND `created_at` >= ?', [accountId, new Date(new Date(r.last_offence).getTime() - AC_RULES.windowMs)]);
    if (refund > 0 && r.last_character_id && !(online && online.characterId === Number(r.last_character_id))) {
      await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ? AND `account_id` = ?', [refund, Number(r.last_character_id), accountId]);
    }
  });
  if (refund > 0 && online && online.characterId === Number(r.last_character_id)) online.bankTransaction('Anti-Cheat Erstattung', refund);
  cases.delete(accountId);
  windows.delete(accountId);
  lastSanction.delete(accountId);
  return { refunded: refund, offences };
}

/** Teil 2 – Einspruch/Vermerk zur Akte (leer = löschen) */
export async function setCaseNote(accountId: number, note: string): Promise<void> {
  await db().execute(
    'INSERT INTO `ac_case` (`account_id`, `offences`, `note`) VALUES (?, 0, ?) ON DUPLICATE KEY UPDATE `note` = VALUES(`note`)',
    [accountId, note.trim() === '' ? null : note.trim().slice(0, 512)],
  );
}

/** Beim Verlassen: Zwischenspeicher aufräumen (das Fenster verfällt – Erkennungen stehen in der DB) */
export function forgetAccount(accountId: number): void {
  cases.delete(accountId);
  windows.delete(accountId);
  for (const k of [...lastNotify.keys()]) if (k.startsWith(`${accountId}:`)) lastNotify.delete(k);
  // Gesamtprüfung 13.12.2026: Sperren aufräumen (ein laufendes Prison sperrt nach Reconnect weiter über c.cpjail)
  lastSanction.delete(accountId);
  for (const k of [...clientReports.keys()]) if (k.startsWith(`${accountId}:`)) clientReports.delete(k);
}

/** Für Tests */
export function resetStrikes(): void {
  windows.clear();
  cases.clear();
  lastNotify.clear();
  lastSanction.clear();
  clientReports.clear();
}
export const windowOf = (accountId: number) => windows.get(accountId);
