import { characterOf, characters, moneyListeners } from '../character/character';
import { itemGainListeners } from '../inventory/character-inventory';
import { forgetEconomy, trackItemGain, trackMoneyChange } from './economy';
import { AC_SETTINGS, applySetting, saveSetting, settingDef } from './settings';
import { command } from '../chat/registry';
import { fullName, releaseFromCheckpointPrison, resolveJailTarget, setCppViolationHandler } from '../admin/jail';
import { logAdmin } from '../admin/log';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { forgetCombat, registerCombatChecks } from './combat';
import { forgetMovement, sampleMovement } from './movement';
import { DETECTOR_LABEL, detect, forgetAccount, loadCase, onProbation, pardon, releaseLastSanction, setCaseNote } from './strikes';
import { can, defineRights } from '../core/rights';

const R = defineRights('Anti-Cheat', {
  acinfo: { key: 'anticheat.acinfo', label: '/acinfo – Anti-Cheat-Akte eines Spielers ansehen', minRank: 3 },
  acpardon: { key: 'anticheat.acpardon', label: '/acpardon – Anti-Cheat-Strikes eines Spielers erlassen', minRank: 6 },
  acrelease: { key: 'anticheat.acrelease', label: '/acrelease – letzte Auto-Strafe aufheben (Fehlerkennung, Erstattung)', minRank: 6 },
  acnote: { key: 'anticheat.acnote', label: '/acnote – Einspruch/Vermerk zur Anti-Cheat-Akte', minRank: 3 },
  acset: { key: 'anticheat.acset', label: '/acset – Anti-Cheat-Schwellen ändern', minRank: 8 },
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
    const k = await loadCase(target.accountId);
    const probation = onProbation(k) ? `Bewährung bis ${k.probationUntil!.toLocaleString('de-DE')}` : 'keine Bewährung';
    notify(p, 'white', 'Anti-Cheat', `${target.displayName}: ${k.offences} bestätigte Verstöße, ${probation}.`, 20);
    const extra = await db().query<{ note: string | null; last_refund: number }>('SELECT `note`, `last_refund` FROM `ac_case` WHERE `account_id` = ?', [target.accountId]);
    if (extra[0]?.note) notify(p, 'white', 'Anti-Cheat – Vermerk', String(extra[0].note), 20);
    if (Number(extra[0]?.last_refund) > 0) notify(p, 'white', 'Anti-Cheat', `Letzte Rückbuchung: $${extra[0]!.last_refund} (wird bei /acrelease erstattet)`, 20);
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

  const adminName = (p: Parameters<typeof logAdmin>[0]) => {
    const a = characterOf(p);
    return a ? fullName(a) : p.accountName ?? '';
  };

  // Teil 2: /acrelease [Vorname] [Nachname] ODER [Accountname] – letzte Auto-Strafe aufheben (Fehlerkennung)
  command('/acrelease', async ({ p, words, check }) => {
    if (!can(p, R.acrelease)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /acrelease [Vorname] [Nachname] ODER /acrelease [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    const result = await releaseLastSanction(target.accountId, target.online);
    if (!result) return notify(p, 'red', 'Fehler', 'Es gibt keine Anti-Cheat-Strafe, die aufgehoben werden kann.');
    const inPrison = target.online ? target.online.cpjail : (await db().query('SELECT 1 FROM `account` WHERE `id` = ? AND `cpjail` = 1', [target.accountId])).length > 0;
    if (inPrison) await releaseFromCheckpointPrison(target);
    const refundText = result.refunded > 0 ? ` $${result.refunded} wurden dir erstattet.` : '';
    if (target.online) notify(target.online.player, 'green', 'Anti-Cheat', `Deine Anti-Cheat-Strafe wurde aufgehoben.${refundText} Entschuldige die Unannehmlichkeit!`, 20);
    notify(p, 'green', 'Anti-Cheat', `Strafe von ${target.displayName} aufgehoben${inPrison ? ', aus dem Prison entlassen' : ''}${result.refunded > 0 ? `, $${result.refunded} erstattet` : ''}.`);
    logAdmin(p, 'AC-Strafe aufgehoben', `${adminName(p)} hat die letzte Anti-Cheat-Strafe von ${target.displayName} (Acc ${target.accountId}) aufgehoben (Erstattung $${result.refunded}).`, true, {
      targetAccount: target.accountId,
      before: result.offences + 1,
      after: result.offences,
    });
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
    const text = words.slice(from).join(' ').trim();
    const note = text === '-' ? '' : `${new Date().toLocaleDateString('de-DE')} ${p.accountName ?? ''}: ${text}`;
    await setCaseNote(target.accountId, note);
    notify(p, 'green', 'Anti-Cheat', note ? 'Vermerk gespeichert.' : 'Vermerk gelöscht.');
    logAdmin(p, 'AC-Vermerk', `${adminName(p)} hat den Anti-Cheat-Vermerk von ${target.displayName} (Acc ${target.accountId}) ${note ? 'gesetzt' : 'gelöscht'}.`, false, {
      targetAccount: target.accountId,
      after: note || null,
    });
  });

  // Teil 2: /acset – ohne Angaben Liste, sonst /acset [Schlüssel] [Wert]
  command('/acset', async ({ p, words }) => {
    if (!can(p, R.acset)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (words.length < 3) {
      for (const s of AC_SETTINGS) notify(p, 'white', s.key, `${s.label}: ${s.get()} (${s.min}–${s.max})`, 30);
      return notify(p, 'yellow', 'Syntax', 'Benutzung: /acset [Schlüssel] [Wert]');
    }
    const key = words[1]!.toLowerCase();
    const s = settingDef(key);
    if (!s) return notify(p, 'red', 'Fehler', 'Unbekannte Einstellung (/acset zeigt alle).');
    const before = s.get();
    const value = Number(words[2]!.replace(',', '.'));
    const error = applySetting(key, value);
    if (error) return notify(p, 'red', 'Fehler', error);
    await saveSetting(db(), key, value);
    notify(p, 'green', 'Anti-Cheat', `${s.label}: ${before} → ${value}`);
    logAdmin(p, 'AC-Einstellung', `${adminName(p)} hat „${s.label}“ (${key}) von ${before} auf ${value} gesetzt.`, true, { before, after: value });
  });
}
