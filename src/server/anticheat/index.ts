import { characterOf, characters, moneyListeners } from '../character/character';
import { itemGainListeners } from '../inventory/character-inventory';
import { forgetEconomy, trackItemGain, trackMoneyChange } from './economy';
import { AC_SETTINGS, applySetting, saveSetting, settingDef } from './settings';
import { command } from '../chat/registry';
import { releaseFromCheckpointPrison, resolveJailTarget, setCppViolationHandler, type JailTarget } from '../admin/jail';
import { actorLabel, asActor, canActor, logActor, type AdminActor } from '../admin/actor';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { KeyedJobs } from '../core/tick-clock';
import { forgetCombat, registerCombatChecks } from './combat';
import { forgetMovement, sampleMovement } from './movement';
import { DETECTOR_LABEL, detect, forgetAccount, loadCase, onProbation, pardon, releaseLastSanction, setCaseNote } from './strikes';
import { can, defineRights } from '../core/rights';
import type { IvPlayer } from '../core/player';
import { formatGermanDateTime } from '../../shared/datetime';
import { formatAcStats, loadAcStats } from './stats';
import { createLogger } from '../core/logger';

const log = createLogger('anticheat');

export const AC_RIGHTS = defineRights('Anti-Cheat', {
  acinfo: { key: 'anticheat.acinfo', label: '/acinfo – Anti-Cheat-Akte eines Spielers ansehen', minRank: 3 },
  acpardon: { key: 'anticheat.acpardon', label: '/acpardon – Anti-Cheat-Strikes eines Spielers erlassen', minRank: 6 },
  acrelease: { key: 'anticheat.acrelease', label: '/acrelease – letzte Auto-Strafe aufheben (Fehlerkennung, Erstattung)', minRank: 6 },
  acnote: { key: 'anticheat.acnote', label: '/acnote – Einspruch/Vermerk zur Anti-Cheat-Akte', minRank: 3 },
  acset: { key: 'anticheat.acset', label: '/acset – Anti-Cheat-Schwellen ändern', minRank: 8 },
  acstats: { key: 'anticheat.acstats', label: '/acstats – Auswertung der Anti-Cheat-Erkennungen (Schwellen-Feinabstimmung)', minRank: 6 },
});
const R = AC_RIGHTS;

/* ---------- Gemeinsame Funktionen (Chat-Befehle und Support-Laptop, Phase 3 Anti-Cheat-Panel) ---------- */

export interface AcDetectionView {
  time: string;
  label: string;
  severity: string;
  details: string;
  confirmed: boolean;
}
export interface AcCaseView {
  offences: number;
  probation: string | null;
  note: string;
  lastRefund: number;
  detections: AcDetectionView[];
}

/** Akte eines Accounts (letzte `limit` Erkennungen) */
export async function acCaseView(accountId: number, limit = 10): Promise<AcCaseView> {
  const k = await loadCase(accountId);
  const extra = await db().query<{ note: string | null; last_refund: number }>('SELECT `note`, `last_refund` FROM `ac_case` WHERE `account_id` = ?', [accountId]);
  const rows = await db().query<{ detector: string; severity: string; details: string; created_at: Date | string; confirmed: number }>(
    'SELECT `detector`, `severity`, `details`, `created_at`, `confirmed` FROM `ac_detection` WHERE `account_id` = ? ORDER BY `id` DESC LIMIT ?',
    [accountId, limit],
  );
  return {
    offences: k.offences,
    probation: onProbation(k) ? formatGermanDateTime(k.probationUntil!) : null,
    note: String(extra[0]?.note ?? ''),
    lastRefund: Number(extra[0]?.last_refund ?? 0),
    detections: rows.map((r) => ({
      time: formatGermanDateTime(new Date(r.created_at)),
      label: DETECTOR_LABEL[r.detector] ?? r.detector,
      severity: String(r.severity),
      details: String(r.details),
      confirmed: Boolean(r.confirmed),
    })),
  };
}

/** ACP 18.12.2026: Meldung nur ingame; im Web-ACP liefert die Brücke das Ergebnis selbst */
const tell = (a: AdminActor, text: string) => a.player && notify(a.player, 'green', 'Anti-Cheat', text);

/** Akte zurücksetzen (Recht acpardon); liefert Fehlertext oder null */
export async function acPardon(who: IvPlayer | AdminActor, target: JailTarget): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.acpardon)) return 'Du hast keine Berechtigung für diesen Befehl!';
  await pardon(target.accountId);
  tell(p, `Die Anti-Cheat-Akte von ${target.displayName} wurde zurückgesetzt. Ein laufendes Checkpoint-Prison beendest du mit /ucpjail.`);
  logActor(p, 'AC-Pardon', `${actorLabel(p)} hat die Anti-Cheat-Akte von ${target.displayName} (Acc ${target.accountId}) zurückgesetzt.`, true);
  return null;
}

/** Letzte Auto-Strafe aufheben, aus dem Prison entlassen, Rückbuchung erstatten (Recht acrelease) */
export async function acRelease(who: IvPlayer | AdminActor, target: JailTarget): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.acrelease)) return 'Du hast keine Berechtigung für diesen Befehl!';
  const result = await releaseLastSanction(target.accountId, target.online);
  if (!result) return 'Es gibt keine Anti-Cheat-Strafe, die aufgehoben werden kann.';
  const inPrison = target.online ? target.online.cpjail : (await db().query('SELECT 1 FROM `account` WHERE `id` = ? AND `cpjail` = 1', [target.accountId])).length > 0;
  if (inPrison) await releaseFromCheckpointPrison(target);
  const refundText = result.refunded > 0 ? ` $${result.refunded} wurden dir erstattet.` : '';
  if (target.online) notify(target.online.player, 'green', 'Anti-Cheat', `Deine Anti-Cheat-Strafe wurde aufgehoben.${refundText} Entschuldige die Unannehmlichkeit!`, 20);
  tell(p, `Strafe von ${target.displayName} aufgehoben${inPrison ? ', aus dem Prison entlassen' : ''}${result.refunded > 0 ? `, $${result.refunded} erstattet` : ''}.`);
  logActor(p, 'AC-Strafe aufgehoben', `${actorLabel(p)} hat die letzte Anti-Cheat-Strafe von ${target.displayName} (Acc ${target.accountId}) aufgehoben (Erstattung $${result.refunded}).`, true, {
    targetAccount: target.accountId,
    before: result.offences + 1,
    after: result.offences,
  });
  return null;
}

/** Vermerk setzen („-“ oder leer löscht; Recht acnote) */
export async function acNote(who: IvPlayer | AdminActor, target: JailTarget, text: string): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.acnote)) return 'Du hast keine Berechtigung für diesen Befehl!';
  const t = text.trim().slice(0, 500);
  const note = t === '-' || t === '' ? '' : `${new Date().toLocaleDateString('de-DE')} ${p.name}: ${t}`;
  await setCaseNote(target.accountId, note);
  tell(p, note ? 'Vermerk gespeichert.' : 'Vermerk gelöscht.');
  logActor(p, 'AC-Vermerk', `${actorLabel(p)} hat den Anti-Cheat-Vermerk von ${target.displayName} (Acc ${target.accountId}) ${note ? 'gesetzt' : 'gelöscht'}.`, false, {
    targetAccount: target.accountId,
    after: note || null,
  });
  return null;
}

/** Schwelle ändern (Recht acset, Grenzen aus settings.ts) */
export async function acSet(who: IvPlayer | AdminActor, key: string, value: number): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.acset)) return 'Du hast keine Berechtigung für diesen Befehl!';
  const s = settingDef(key.toLowerCase());
  if (!s) return 'Unbekannte Einstellung (/acset zeigt alle).';
  const before = s.get();
  const error = applySetting(s.key, value);
  if (error) return error;
  await saveSetting(db(), s.key, value);
  tell(p, `${s.label}: ${before} → ${value}`);
  logActor(p, 'AC-Einstellung', `${actorLabel(p)} hat „${s.label}“ (${s.key}) von ${before} auf ${value} gesetzt.`, true, { before, after: value });
  return null;
}

/** /acstats [Tage] – Auswertung je Prüfung; volle Ausgabe zusätzlich in der Serverkonsole */
export async function acStats(p: IvPlayer, days: number): Promise<string | null> {
  if (!can(p, R.acstats)) return 'Du hast keine Berechtigung für diesen Befehl!';
  if (!Number.isInteger(days) || days < 1 || days > 90) return 'Zeitraum: 1–90 Tage.';
  const lines = formatAcStats(await loadAcStats(db(), days));
  for (const line of lines) notify(p, line.startsWith('  →') ? 'yellow' : 'white', 'Anti-Cheat-Statistik', line.trim(), 30);
  log.info(`/acstats ${days} von ${p.accountName ?? p.id}:\n${lines.join('\n')}`);
  return null;
}

export const acSettingsView = () => AC_SETTINGS.map((s) => ({ key: s.key, label: s.label, value: s.get(), min: s.min, max: s.max, int: s.int }));

/**
 * Phase 1b – Anti-Cheat (Stufenmodell, ADR-019). Einstieg: Bewegungsprüfung jede Sekunde, Kampf-/Explosionsprüfung,
 * Checkpoint-Prison-Verstöße, Admin-Befehle /acinfo (Level 3+) und /acpardon (Level 6+).
 */
export function registerAnticheatSystem(): void {
  registerCombatChecks();
  setCppViolationHandler((c, details) => detect(c, 'cpp_speed', 'hard', details));

  // Gesamtprüfung 13.12.2026 (Takt-Drift, Performance-Review Fund 7): sampleMovement misst dt selbst (Zeitstempel);
  // eine Erkennung mit DB-Schreibzugriff verzögert die Messung der anderen Spieler nicht mehr (sonst dt > 5 s →
  // Messung verworfen). Je Charakter höchstens eine laufende Messung, der Takt wartet nicht darauf.
  const movementJobs = new KeyedJobs<number>(() => {
    /* Spieler hat während der Messung verlassen */
  });
  every('anticheatMovement', 1000, () => {
    for (const c of [...characters.values()]) {
      if (!c.online) continue;
      movementJobs.start(c.characterId, () => sampleMovement(c));
    }
  });

  // Teil 2: Wirtschaft – Geld-/Item-Zugänge (nur Hinweis ans Team)
  moneyListeners.add((c, amount, title) => trackMoneyChange(c, amount, title));
  itemGainListeners.add((p, itemId, amount) => {
    const c = characterOf(p);
    if (c) trackItemGain(c, itemId, amount);
  });

  hooks.playerLeaving.add('anticheat-system', (p) => {
    forgetMovement(p.id);
    const c = characterOf(p);
    if (c) {
      forgetCombat(c.characterId);
      forgetEconomy(c.characterId);
      forgetAccount(c.accountId);
    }
  });

  // /acinfo [Vorname] [Nachname] ODER [Accountname] – Akte und letzte Erkennungen
  command('/acinfo', async ({ p, words, check }) => {
    if (!can(p, R.acinfo)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acinfo [Vorname] [Nachname] ODER /acinfo [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const k = await acCaseView(target.accountId, 5);
    const probation = k.probation ? `Bewährung bis ${k.probation}` : 'keine Bewährung';
    notify(p, 'white', 'Anti-Cheat', `${target.displayName}: ${k.offences} bestätigte Verstöße, ${probation}.`, 20);
    if (k.note) notify(p, 'white', 'Anti-Cheat – Vermerk', k.note, 20);
    if (k.lastRefund > 0) notify(p, 'white', 'Anti-Cheat', `Letzte Rückbuchung: $${k.lastRefund} (wird bei /acrelease erstattet)`, 20);
    if (k.detections.length === 0) notify(p, 'white', 'Anti-Cheat', 'Keine Erkennungen gespeichert.', 20);
    for (const d of k.detections) notify(p, d.confirmed ? 'red' : 'yellow', 'Anti-Cheat', `${d.time} – ${d.label} (${d.severity}): ${d.details}`, 20);
  });

  // /acpardon [Vorname] [Nachname] ODER [Accountname] – Akte zurücksetzen (z. B. nach Fehlerkennung)
  command('/acpardon', async ({ p, words, check }) => {
    if (!can(p, R.acpardon)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acpardon [Vorname] [Nachname] ODER /acpardon [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const error = await acPardon(p, target);
    if (error) notify(p, 'red', 'Fehler', error);
  });

  // Teil 2: /acrelease [Vorname] [Nachname] ODER [Accountname] – letzte Auto-Strafe aufheben (Fehlerkennung)
  command('/acrelease', async ({ p, words, check }) => {
    if (!can(p, R.acrelease)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acrelease [Vorname] [Nachname] ODER /acrelease [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const error = await acRelease(p, target);
    if (error) notify(p, 'red', 'Fehler', error);
  });

  // Teil 2: /acnote [Vorname] [Nachname] [Text] ODER [Accountname] [Text] – Einspruch/Vermerk („-“ löscht)
  command('/acnote', async ({ p, words }) => {
    if (!can(p, R.acnote)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (words.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /acnote [Vorname] [Nachname] [Text] ODER /acnote [Accountname] [Text] (Text „-“ löscht)');
    // Zuerst als Charaktername versuchen, sonst als Accountname
    let target = words.length >= 4 ? await resolveJailTarget(false, words[1]!, words[2]!) : null;
    let from = 3;
    if (!target) {
      target = await resolveJailTarget(true, words[1]!, '');
      from = 2;
    }
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const error = await acNote(p, target, words.slice(from).join(' '));
    if (error) notify(p, 'red', 'Fehler', error);
  });

  // 12.12.2026: /acstats [Tage] – Treffer, betroffene Spieler, Messwerte relativ zur Schwelle, Vorschläge (Standard 7 Tage)
  command('/acstats', async ({ p, words }) => {
    if (!can(p, R.acstats)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const error = await acStats(p, words[1] ? Number(words[1]) : 7);
    if (error) notify(p, 'red', 'Fehler', error);
  });

  // Teil 2: /acset – ohne Angaben Liste, sonst /acset [Schlüssel] [Wert]
  command('/acset', async ({ p, words }) => {
    if (!can(p, R.acset)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (words.length < 3) {
      for (const s of AC_SETTINGS) notify(p, 'white', s.key, `${s.label}: ${s.get()} (${s.min}–${s.max})`, 30);
      return notify(p, 'yellow', 'Syntax', 'Benutzung: /acset [Schlüssel] [Wert]');
    }
    const error = await acSet(p, words[1]!, Number(words[2]!.replace(',', '.')));
    if (error) notify(p, 'red', 'Fehler', error);
  });
}
