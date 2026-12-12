import { characterOf, characters } from '../character/character';
import { command } from '../chat/registry';
import { fullName, resolveJailTarget, setCppViolationHandler } from '../admin/jail';
import { logAdmin } from '../admin/log';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { forgetCombat, registerCombatChecks } from './combat';
import { forgetMovement, sampleMovement } from './movement';
import { DETECTOR_LABEL, detect, forgetAccount, loadCase, onProbation, pardon } from './strikes';
import { can, defineRights } from '../core/rights';

const R = defineRights('Anti-Cheat', {
  acinfo: { key: 'anticheat.acinfo', label: '/acinfo – Anti-Cheat-Akte eines Spielers ansehen', minRank: 3 },
  acpardon: { key: 'anticheat.acpardon', label: '/acpardon – Anti-Cheat-Strikes eines Spielers erlassen', minRank: 6 },
});

/**
 * Phase 1b – Anti-Cheat (Stufenmodell, ADR-019). Einstieg: Bewegungsprüfung jede Sekunde, Kampf-/Explosionsprüfung,
 * Checkpoint-Prison-Verstöße, Admin-Befehle /acinfo (Level 3+) und /acpardon (Level 6+).
 */
export function registerAnticheatSystem(): void {
  registerCombatChecks();
  setCppViolationHandler((c, details) => detect(c, 'cpp_speed', 'hard', details));

  every('anticheatMovement', 1000, async () => {
    for (const c of [...characters.values()]) {
      if (!c.online) continue;
      try {
        await sampleMovement(c);
      } catch {
        /* Spieler hat während der Messung verlassen */
      }
    }
  });

  hooks.playerLeaving.add('anticheat-system', (p) => {
    forgetMovement(p.id);
    const c = characterOf(p);
    if (c) {
      forgetCombat(c.characterId);
      forgetAccount(c.accountId);
    }
  });

  // /acinfo [Vorname] [Nachname] ODER [Accountname] – Akte und letzte Erkennungen
  command('/acinfo', async ({ p, words, check }) => {
    if (!can(p, R.acinfo)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acinfo [Vorname] [Nachname] ODER /acinfo [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const k = await loadCase(target.accountId);
    const probation = onProbation(k) ? `Bewährung bis ${k.probationUntil!.toLocaleString('de-DE')}` : 'keine Bewährung';
    notify(p, 'white', 'Anti-Cheat', `${target.displayName}: ${k.offences} bestätigte Verstöße, ${probation}.`, 20);
    const rows = await db().query<{ detector: string; severity: string; details: string; created_at: Date | string; confirmed: number }>(
      'SELECT `detector`, `severity`, `details`, `created_at`, `confirmed` FROM `ac_detection` WHERE `account_id` = ? ORDER BY `id` DESC LIMIT 5',
      [target.accountId],
    );
    if (rows.length === 0) notify(p, 'white', 'Anti-Cheat', 'Keine Erkennungen gespeichert.', 20);
    for (const r of rows) {
      const at = new Date(r.created_at).toLocaleString('de-DE');
      notify(p, r.confirmed ? 'red' : 'yellow', 'Anti-Cheat', `${at} – ${DETECTOR_LABEL[r.detector] ?? r.detector} (${r.severity}): ${r.details}`, 20);
    }
  });

  // /acpardon [Vorname] [Nachname] ODER [Accountname] – Akte zurücksetzen (z. B. nach Fehlerkennung)
  command('/acpardon', async ({ p, words, check }) => {
    if (!can(p, R.acpardon)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acpardon [Vorname] [Nachname] ODER /acpardon [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    await pardon(target.accountId);
    notify(p, 'green', 'Anti-Cheat', `Die Anti-Cheat-Akte von ${target.displayName} wurde zurückgesetzt. Ein laufendes Checkpoint-Prison beendest du mit /ucpjail.`);
    const admin = characterOf(p);
    logAdmin(p, 'AC-Pardon', `${admin ? fullName(admin) : p.accountName ?? ''} hat die Anti-Cheat-Akte von ${target.displayName} (Acc ${target.accountId}) zurückgesetzt.`, true);
  });
}
