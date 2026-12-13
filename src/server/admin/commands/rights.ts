import { type Character } from '../../character/character';
import { findCharacterByName, findPlayer } from '../../character/lookup';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { adminLevel, adminLevelName, setAdminLevel, setFrakVer, setTeamVer } from '../../core/permissions';
import { players, type IvPlayer } from '../../core/player';
import { characterOf } from '../../character/character';
import { parseDbDate, toDbDateTime } from '../../../shared/datetime';
import { isSuspended, suspensionPhrase } from '../../../shared/suspension';
import { liftSuspension, loadSuspensionTarget } from '../../fraction/suspension';
import { toggleAduty } from '../aduty';
import { logAdmin } from '../log';
import { command, tryInt } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';
import { releaseFractionRoles } from '../../fraction/core';
import { rankLevelError } from '../../fraction/recruit';
import { memberCap, memberCapState, memberCapText } from '../../fraction/member-cap';
import { actorOf, releaseServiceIdentity } from '../../fraction/service-identity';

const R = defineRights('Team', {
  setRank: { label: '/sa – Adminrang setzen (Rang 7+ vergibt nur die Projektleitung)', minRank: 7, roles: ['teamver'] },
  setTeamVer: { label: '/settv – Teamverwaltung vergeben/entziehen', minRank: 7 },
  setFrakVer: { label: '/setfv – Fraktionsverwaltung vergeben/entziehen', minRank: 7, roles: ['teamver'] },
});
export const FRACTION_ADMIN_RIGHTS = defineRights('Fraktionen', {
  setfs: { label: '/setfs – Fraktionssperre setzen', minRank: 7, roles: ['frakver'] },
  remfs: { label: '/remfs und Admin-Panel – Fraktionssperre aufheben', minRank: 7, roles: ['frakver'] },
  duty: { label: '/dienst, /specialdienst – (Spezial-)Dienst für sich oder andere setzen', minRank: 6 },
  setFraction: { label: '/sf – Fraktion und Rang eines Spielers vorübergehend setzen', minRank: 7 },
  unsuspend: { label: '/unsuspend – Suspendierung aufheben', minRank: 6 },
});

/** ADM-01 / PLY-07 – Rechte, Verwaltung und Dienst (/sa, /settv, /setfv, /setfs, /remfs, /aduty, /dienst, /specialdienst, /unsuspend). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerRightsCommands(): void {
  // /sa – SetAdmin via RP-Name ODER Username
  command('/sa', async ({ p, check }) => {
    const myLevel = adminLevel(p);
    if (!can(p, R.setRank)) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /sa [Vorname] [Nachname] [Level] ODER /sa [Username] [Level]');
    const usernameMode = check.length === 3;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const newLevel = tryInt(usernameMode ? check[2] : check[3]);
    if (newLevel === null) return;
    if (newLevel >= 7 && myLevel < 8) return notify(p, 'red', 'Fehler', 'Nur die Projektleitung kann Level 7+ vergeben.');
    // Audit 12.12.2026: nie negativ und (außer Projektleitung) nur unter den eigenen Rang
    if (newLevel < 0) return notify(p, 'red', 'Fehler', 'Ungültiges Level.');
    if (myLevel < 8 && newLevel >= myLevel) return notify(p, 'red', 'Fehler', 'Du kannst nur Ränge unter deinem eigenen vergeben.');

    const isInTeam = newLevel >= 1 ? 1 : 0;
    const rankName = adminLevelName(newLevel);
    let foundOnline = false;
    const target = findPlayer(usernameMode, username, firstname, lastname);
    if (target) {
      if (adminLevel(target) >= myLevel && myLevel < 8) return notify(p, 'red', 'Fehler', 'Du kannst den Rang dieses Admins nicht ändern.');
      setAdminLevel(target, newLevel);
      notify(target, 'blue', 'Team', `Dein Rang wurde von ${p.accountName ?? ''} auf ${rankName} gesetzt.`);
      foundOnline = true;
    }
    if (usernameMode) {
      await db().execute('UPDATE `account` SET `adminLevel` = ?, `isInTeam` = ? WHERE `username` = ? AND `adminLevel` < ?', [newLevel, isInTeam, username, myLevel]);
    } else {
      await db().execute(
        'UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`adminLevel` = ?, a.`isInTeam` = ? WHERE c.`firstname` = ? AND c.`lastname` = ? AND a.`adminLevel` < ?',
        [newLevel, isInTeam, firstname, lastname, myLevel],
      );
    }
    const label = usernameMode ? username : `${firstname} ${lastname}`;
    notify(p, 'green', 'Team', `${label} auf ${rankName} gesetzt (${foundOnline ? 'Online' : 'Offline/Zu hoher Rang'}).`);
    logAdmin(p, 'SetAdmin', `${p.accountName ?? ''} hat ${label} auf ${newLevel} gesetzt.`, true);
  });

  // /settv – Team-Verwaltung
  command('/settv', async ({ p, check }) => {
    if (!can(p, R.setTeamVer)) return;
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /settv [Vorname] [Nachname] [0/1] ODER /settv [Username] [0/1]');
    const usernameMode = check.length === 3;
    const raw = tryInt(usernameMode ? check[2] : check[3]);
    if (raw === null) return; // Bestand: Convert.ToInt32 wirft → Abbruch
    const state = raw === 1 ? 1 : 0;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const target = findPlayer(usernameMode, username, firstname, lastname);
    if (target) {
      setTeamVer(target, state);
      notify(target, state === 1 ? 'green' : 'red', 'Berechtigung', state === 1 ? 'Du bist nun Team-Verwaltung.' : 'Team-Verwaltung entzogen.');
    }
    if (usernameMode) await db().execute('UPDATE `account` SET `teamVer` = ? WHERE `username` = ?', [state, username]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`teamVer` = ? WHERE c.`firstname` = ? AND c.`lastname` = ?', [state, firstname, lastname]);
    notify(p, 'green', 'Erfolg', `TV für ${usernameMode ? username : `${firstname} ${lastname}`} auf ${state} gesetzt.`);
  });

  // /setfv – Fraktions-Verwaltung
  command('/setfv', async ({ p, check }) => {
    if (!can(p, R.setFrakVer)) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /setfv [Vorname] [Nachname] [0/1] ODER /setfv [Username] [0/1]');
    const usernameMode = check.length === 3;
    const raw = tryInt(usernameMode ? check[2] : check[3]);
    if (raw === null) return;
    const state = raw === 1 ? 1 : 0;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const target = findPlayer(usernameMode, username, firstname, lastname);
    if (target) {
      setFrakVer(target, state);
      notify(target, state === 1 ? 'green' : 'red', 'Berechtigung', state === 1 ? 'Du bist nun Teil der Fraktions-Verwaltung.' : 'Du wurdest aus der Fraktions-Verwaltung entfernt.');
    }
    if (usernameMode) await db().execute('UPDATE `account` SET `frakVer` = ? WHERE `username` = ?', [state, username]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`frakVer` = ? WHERE c.`firstname` = ? AND c.`lastname` = ?', [state, firstname, lastname]);
    const label = usernameMode ? username : `${firstname} ${lastname}`;
    notify(p, 'green', 'Erfolg', `FrakVer für ${label} auf ${state} gesetzt (${target ? 'Online' : 'Offline'}).`);
    logAdmin(p, 'SetFrakVer', `${p.accountName ?? ''} hat Frak-Verwaltung für ${label} auf ${state} gesetzt.`, true);
  });

  // /setfs – FrakSperre setzen
  command('/setfs', async ({ p, check }) => {
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /setfs [Vorname] [Nachname] [Tage]');
    if (!can(p, FRACTION_ADMIN_RIGHTS.setfs)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const days = tryInt(check[3]);
    if (days === null || days <= 0) return notify(p, 'red', 'Fehler', 'Die Tage müssen eine positive Zahl sein!');
    const sperre = new Date(Date.now() + days * 86_400_000);
    const t = findCharacterByName(firstname, lastname);
    if (t) {
      t.frakSperre = sperre;
      await db().execute('UPDATE `characters` SET `frakSperre` = ? WHERE `id` = ?', [toDbDateTime(sperre), t.characterId]);
      notify(t.player, 'red', 'FrakSperre', `Deine Fraktions-Sperre wurde für ${days} Tage gesetzt!`);
    }
    await db().execute('UPDATE `characters` SET `frakSperre` = ? WHERE `firstname` = ? AND `lastname` = ?', [toDbDateTime(sperre), firstname, lastname]);
    notify(p, 'green', 'FrakSperre', `FrakSperre von ${firstname} ${lastname} für ${days} Tage gesetzt (${t ? 'Online' : 'Offline'}).`);
  });

  // /remfs – FrakSperre entfernen
  command('/remfs', async ({ p, check }) => {
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /remfs [Vorname] [Nachname]');
    if (!can(p, FRACTION_ADMIN_RIGHTS.remfs)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const t = findCharacterByName(firstname, lastname);
    if (t) {
      t.frakSperre = null;
      await db().execute('UPDATE `characters` SET `frakSperre` = NULL WHERE `id` = ?', [t.characterId]);
      notify(t.player, 'green', 'FrakSperre', 'Deine Fraktions-Sperre wurde aufgehoben!');
    }
    await db().execute('UPDATE `characters` SET `frakSperre` = NULL WHERE `firstname` = ? AND `lastname` = ?', [firstname, lastname]);
    notify(p, 'green', 'FrakSperre', `FrakSperre von ${firstname} ${lastname} aufgehoben (${t ? 'Online' : 'Offline'}).`);
  });

  // /aduty – wie F12
  command('/aduty', ({ p }) => toggleAduty(p));

  // /dienst und /specialdienst (AdminLevel 6+)
  const setDuty = async (p: IvPlayer, c: Character, check: string[], special: boolean): Promise<void> => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.duty)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const title = special ? 'Spezialdienst' : 'Dienst';
    let target: Character | undefined = c;
    if (check.length >= 3) {
      const firstname = check[1]!;
      const lastname = check[2]!;
      target = findCharacterByName(firstname, lastname);
      if (!target) {
        const rows = await db().query<{ id: number; suspend: unknown }>('SELECT `id`, `suspend` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1', [firstname, lastname]);
        if (rows.length === 0) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
        // 13.12.2026: Dienstsperre bei Suspendierung gilt auch hier – erst /unsuspend
        const suspend = parseDbDate(rows[0]!.suspend);
        if (suspend && isSuspended({ suspend })) return notify(p, 'red', title, `${firstname} ${lastname} ist ${suspensionPhrase(suspend)} suspendiert – erst /unsuspend.`);
        await db().execute('UPDATE `characters` SET `duty` = 1, `specialduty` = ? WHERE `id` = ?', [special ? 1 : 0, rows[0]!.id]);
        return notify(p, 'green', title, `${special ? 'Spezialdienst' : 'Duty'} für ${firstname} ${lastname} gesetzt (Offline).`);
      }
    }
    if (isSuspended(target)) {
      const who = target === c ? 'Du bist' : `${target.firstname} ${target.lastname} ist`;
      return notify(p, 'red', title, `${who} ${suspensionPhrase(target.suspend!)} suspendiert – erst /unsuspend.`);
    }
    target.duty = true;
    target.specialduty = special;
    await db().execute('UPDATE `characters` SET `duty` = 1, `specialduty` = ? WHERE `id` = ?', [special ? 1 : 0, target.characterId]);
    if (target.player.exists) target.player.triggerEvent('switch_weapon_duty', true);
    const self = target === c;
    if (special) notify(p, 'green', title, self ? 'Du bist jetzt im Spezialdienst.' : `Spezialdienst für ${target.firstname} ${target.lastname} gesetzt.`);
    else notify(p, 'green', title, self ? 'Du bist jetzt im Dienst.' : `Duty für ${target.firstname} ${target.lastname} gesetzt.`);
  };
  command('/dienst', ({ p, c, check }) => setDuty(p, c, check, false));
  command('/specialdienst', ({ p, c, check }) => setDuty(p, c, check, true));

  // /sf [Spieler] [Fraktion] [Rang] (SetFraction.cs, AdminLevel 7+): nur im Speicher und Dienst an, wie im Bestand
  command('/sf', async ({ p, c, check }) => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.setFraction)) return;
    const fid = tryInt(check[2]);
    const rank = tryInt(check[3]);
    if (check.length < 4 || fid === null || rank === null) return notify(p, 'red', 'Syntax', 'Benutzung: /sf [Spieler-ID|Accountname] [Fraktion] [Rang]');
    const id = tryInt(check[1]);
    // Audit 12.12.2026: find statt get – get legte für jede Zahl einen Phantom-Spieler im Register an
    const target = (id !== null ? players.find(id) : undefined) ?? findPlayer(true, check[1]!, '', '');
    const t = target && characterOf(target);
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden.');
    // 13.12.2026: Admins dürfen das Mindest-Visum (Rekrut 3, Staat ab Rang 1: 4, Bad ab Rang 1: 5) übersteuern – nur Hinweis
    const levelHint = rankLevelError(fid, rank, t.level, `${t.firstname} ${t.lastname}`);
    if (levelHint) notify(p, 'yellow', 'Hinweis', `${levelHint} Rang wird trotzdem gesetzt (Admin-Übersteuerung).`);
    // 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Admins dürfen es überschreiten, nur Hinweis
    if (t.fractionId !== fid && memberCap(fid) > 0) {
      const capState = await memberCapState(fid);
      if (capState.full) notify(p, 'yellow', 'Hinweis', `Die Fraktion hat ihre Mitgliederobergrenze bereits erreicht (${memberCapText(capState)}). Wird trotzdem gesetzt (Admin-Übersteuerung).`);
    }
    if (t.fractionId !== fid) {
      releaseFractionRoles(t); // 12.12.2026: Leitstelle/Streifen der alten Fraktion freigeben
      // 13.12.2026 (Betreiber): Fraktionswechsel gibt Dienstnummer und Codenamen frei – sofort in DB und Speicher,
      // mit Protokoll (Bestand SetFraction leerte sie ebenfalls)
      await releaseServiceIdentity({ characterId: t.characterId, fractionId: t.fractionId }, actorOf(c), 'sf');
    }
    t.fracRank = rank;
    t.fractionId = fid;
    // 13.12.2026: Suspendierte bleiben außer Dienst (Dienstsperre gilt auch für /sf)
    t.duty = !isSuspended(t);
    if (!t.duty) notify(p, 'yellow', 'Hinweis', `${t.firstname} ${t.lastname} ist suspendiert und wird nicht in den Dienst gesetzt.`);
    t.specialduty = false;
    t.player.triggerEvent('player_setFraction', fid, rank);
  });

  // /unsuspend (AdminLevel 6+)
  // 13.12.2026: über den gemeinsamen Kern (fraction/suspension.ts) – leert auch Grund/Aussteller, Protokoll
  // log_suspension, Hinweis an die Leitung der Fraktion, Admin-Log
  command('/unsuspend', async ({ p, c, check }) => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.unsuspend)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /unsuspend [Vorname] [Nachname]');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const online = findCharacterByName(firstname, lastname);
    let characterId = online?.characterId;
    if (characterId === undefined) {
      const rows = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1', [firstname, lastname]);
      if (rows.length === 0) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
      characterId = Number(rows[0]!.id);
    }
    const t = await loadSuspensionTarget(characterId);
    if (!t) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
    const admin = { characterId: c.characterId, accountId: p.accountId ?? -1, name: p.accountName ?? `${c.firstname} ${c.lastname}` };
    await liftSuspension(t, '', admin, 'admin');
    logAdmin(p, 'Suspendierung', `${admin.name} hat die Suspendierung von ${t.name} aufgehoben.`, false, { before: t.suspend ? toDbDateTime(t.suspend) : null, after: null });
    notify(p, 'green', 'Suspendierung', `Suspendierung für ${firstname} ${lastname} aufgehoben${t.online ? '' : ' (Offline)'}.`);
  });
}
