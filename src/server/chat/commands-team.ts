import { appendFile } from 'node:fs/promises';
import { characters, type Character } from '../character/character';
import { applySkin, setClothes, setAccessory, setPedModel } from '../character/skin';
import { db } from '../core/db';
import { emitAll } from '../core/events';
import { announceAll, notify } from '../core/notify';
import { adminLevel, adminLevelName, isFrakVer, isTeamVer, setAdminLevel, setFrakVer, setTeamVer } from '../core/permissions';
import { players, type IvPlayer } from '../core/player';
import { world } from '../core/world';
import { toDbDateTime } from '../../shared/datetime';
import { setAdminOutfit, toggleAduty } from '../admin/aduty';
import { logAdmin } from '../admin/log';
import { scheduleRestart } from '../admin/restart';
import { command, findOnline, joinFrom, rpLabel, rpName, tryInt, tryNum } from './registry';

/**
 * PLY-07 – Teambefehle aus ChatEvent.chat_send (Abschnitt "TEAM COMMANDS").
 * Rechte werden ausschließlich serverseitig geprüft (core/permissions.ts).
 * Befehle, deren Systeme noch nicht portiert sind, stehen in docs/STATUS.md (PLY-07) bei ihrem System.
 */

const ADMIN_ISLAND = { x: -151.16011, y: -971.0538, z: 254.13017 };
/** PedHash.Rhesus */
const PED_RHESUS = 3268439891;

/** GetAnnounceColor */
export function announceColor(color: string): string {
  switch (color.toLowerCase()) {
    case 'red': return '#773f3f';
    case 'blue': return '#2f6fcc';
    case 'cyan': return '#2fc4cc';
    case 'green': return '#2fcc7a';
    case 'yellow': return '#ccaa2f';
    case 'orange': return '#cc6a2f';
    case 'purple': return '#7a2fcc';
    default: return '#773f3f';
  }
}

/** Online-Spieler per Accountname oder RP-Name (Muster aus /sa, /settv, /setfv). */
function findTarget(usernameMode: boolean, username: string, firstname: string, lastname: string): IvPlayer | undefined {
  for (const t of players.all()) {
    if (usernameMode) {
      if ((t.accountName ?? '').toLowerCase() === username.toLowerCase()) return t;
    } else {
      const ch = t.accountId === null ? undefined : characters.get(t.accountId);
      if (ch && ch.firstname.toLowerCase() === firstname.toLowerCase() && ch.lastname.toLowerCase() === lastname.toLowerCase()) return t;
    }
  }
  return undefined;
}

/**
 * Empfänger für Team-/Admin-Chat und Kick/Bann-Meldungen.
 * Bestand prüfte versehentlich das Level des Absenders statt des Empfängers, wodurch jeder Spieler mit
 * toggleChat (Standard: an) die Nachrichten sah – siehe KNOWN_ISSUES SEC-20.
 */
function teamRecipients(minLevel: number): Character[] {
  return [...characters.values()].filter((c) => c.toggleChat && adminLevel(c.player) >= minLevel);
}

export function registerTeamCommands(): void {
  // /sa – SetAdmin via RP-Name ODER Username
  command('/sa', async ({ p, check }) => {
    const myLevel = adminLevel(p);
    if (!(myLevel >= 7 || isTeamVer(p))) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /sa [Vorname] [Nachname] [Level] ODER /sa [Username] [Level]');
    const usernameMode = check.length === 3;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const newLevel = tryInt(usernameMode ? check[2] : check[3]);
    if (newLevel === null) return;
    if (newLevel >= 7 && myLevel < 8) return notify(p, 'red', 'Fehler', 'Nur die Projektleitung kann Level 7+ vergeben.');

    const isInTeam = newLevel >= 1 ? 1 : 0;
    const rankName = adminLevelName(newLevel);
    let foundOnline = false;
    const target = findTarget(usernameMode, username, firstname, lastname);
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
    notify(p, 'blue', 'Team', `${label} auf ${rankName} gesetzt (${foundOnline ? 'Online' : 'Offline/Zu hoher Rang'}).`);
    logAdmin(p, 'SetAdmin', `${p.accountName ?? ''} hat ${label} auf ${newLevel} gesetzt.`, true);
  });

  // /settv – Team-Verwaltung
  command('/settv', async ({ p, check }) => {
    if (adminLevel(p) < 7) return;
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /settv [Vorname] [Nachname] [0/1] ODER /settv [Username] [0/1]');
    const usernameMode = check.length === 3;
    const raw = tryInt(usernameMode ? check[2] : check[3]);
    if (raw === null) return; // Bestand: Convert.ToInt32 wirft → Abbruch
    const state = raw === 1 ? 1 : 0;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const target = findTarget(usernameMode, username, firstname, lastname);
    if (target) {
      setTeamVer(target, state);
      notify(target, 'blue', 'Berechtigung', state === 1 ? 'Du bist nun Team-Verwaltung.' : 'Team-Verwaltung entzogen.');
    }
    if (usernameMode) await db().execute('UPDATE `account` SET `teamVer` = ? WHERE `username` = ?', [state, username]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`teamVer` = ? WHERE c.`firstname` = ? AND c.`lastname` = ?', [state, firstname, lastname]);
    notify(p, 'blue', 'Erfolg', `TV für ${usernameMode ? username : `${firstname} ${lastname}`} auf ${state} gesetzt.`);
  });

  // /setfv – Fraktions-Verwaltung
  command('/setfv', async ({ p, check }) => {
    if (!(adminLevel(p) >= 7 || isTeamVer(p))) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /setfv [Vorname] [Nachname] [0/1] ODER /setfv [Username] [0/1]');
    const usernameMode = check.length === 3;
    const raw = tryInt(usernameMode ? check[2] : check[3]);
    if (raw === null) return;
    const state = raw === 1 ? 1 : 0;
    const username = usernameMode ? check[1]! : '';
    const firstname = usernameMode ? '' : check[1]!;
    const lastname = usernameMode ? '' : check[2]!;
    const target = findTarget(usernameMode, username, firstname, lastname);
    if (target) {
      setFrakVer(target, state);
      notify(target, 'blue', 'Berechtigung', state === 1 ? 'Du bist nun Teil der Fraktions-Verwaltung.' : 'Du wurdest aus der Fraktions-Verwaltung entfernt.');
    }
    if (usernameMode) await db().execute('UPDATE `account` SET `frakVer` = ? WHERE `username` = ?', [state, username]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`frakVer` = ? WHERE c.`firstname` = ? AND c.`lastname` = ?', [state, firstname, lastname]);
    const label = usernameMode ? username : `${firstname} ${lastname}`;
    notify(p, 'blue', 'Erfolg', `FrakVer für ${label} auf ${state} gesetzt (${target ? 'Online' : 'Offline'}).`);
    logAdmin(p, 'SetFrakVer', `${p.accountName ?? ''} hat Frak-Verwaltung für ${label} auf ${state} gesetzt.`, true);
  });

  // /setfs – FrakSperre setzen
  command('/setfs', async ({ p, check }) => {
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /setfs [Vorname] [Nachname] [Tage]');
    if (!isFrakVer(p) && adminLevel(p) < 7) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const days = tryInt(check[3]);
    if (days === null || days <= 0) return notify(p, 'red', 'Fehler', 'Die Tage müssen eine positive Zahl sein!');
    const sperre = new Date(Date.now() + days * 86_400_000);
    const t = findOnline(firstname, lastname);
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
    if (!isFrakVer(p) && adminLevel(p) < 7) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const t = findOnline(firstname, lastname);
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
    if (adminLevel(p) < 6) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const title = special ? 'Spezialdienst' : 'Dienst';
    let target: Character | undefined = c;
    if (check.length >= 3) {
      const firstname = check[1]!;
      const lastname = check[2]!;
      target = findOnline(firstname, lastname);
      if (!target) {
        const rows = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1', [firstname, lastname]);
        if (rows.length === 0) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
        await db().execute('UPDATE `characters` SET `duty` = 1, `specialduty` = ? WHERE `id` = ?', [special ? 1 : 0, rows[0]!.id]);
        return notify(p, 'green', title, `${special ? 'Spezialdienst' : 'Duty'} für ${firstname} ${lastname} gesetzt (Offline).`);
      }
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

  // /unsuspend (AdminLevel 6+)
  command('/unsuspend', async ({ p, check }) => {
    if (adminLevel(p) < 6) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /unsuspend [Vorname] [Nachname]');
    const firstname = check[1]!;
    const lastname = check[2]!;
    const t = findOnline(firstname, lastname);
    if (t) {
      t.suspend = null;
      if (t.player.exists) notify(t.player, 'green', 'Suspendierung', 'Deine Suspendierung wurde aufgehoben.');
      await db().execute('UPDATE `characters` SET `suspend` = NULL WHERE `id` = ?', [t.characterId]);
      return notify(p, 'green', 'Suspendierung', `Suspendierung für ${firstname} ${lastname} aufgehoben.`);
    }
    const rows = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1', [firstname, lastname]);
    if (rows.length === 0) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
    await db().execute('UPDATE `characters` SET `suspend` = NULL WHERE `id` = ?', [rows[0]!.id]);
    notify(p, 'green', 'Suspendierung', `Suspendierung für ${firstname} ${lastname} aufgehoben (Offline).`);
  });

  // /a – Admin Chat (Level 5+)
  command('/a', ({ p, c, words }) => {
    if (adminLevel(p) < 5) return;
    const chat = joinFrom(words, 1);
    for (const r of teamRecipients(1)) notify(r.player, 'orange', 'Adminchat', `${rpLabel(c)}: ${chat}`, 30);
    logAdmin(p, 'Adminchat', `${rpLabel(c)} im Admin Chat:${chat}`, true);
  });

  // /t – Team Chat (Level 1+)
  command('/t', ({ p, c, words }) => {
    if (adminLevel(p) < 1) return;
    const chat = joinFrom(words, 1);
    for (const r of teamRecipients(1)) notify(r.player, 'gray', 'Team Chat', `${rpLabel(c)}: ${chat}`, 30);
    logAdmin(p, 'Adminchat', `${rpLabel(c)} im Team Chat:${chat}`, true);
  });

  // /togglechat
  command('/togglechat', ({ p, c }) => {
    if (adminLevel(p) < 1) return;
    c.toggleChat = !c.toggleChat;
    notify(p, 'purple', 'Admin', c.toggleChat ? 'Du lässt dir die Chats anzeigen!' : 'Du lässt dir die Chats nicht mehr anzeigen!');
  });

  // /ai – Admin Insel
  command('/ai', ({ p, c }) => {
    if (adminLevel(p) < 1 || !c.aduty) return;
    c.supportLocation = p.position;
    p.position = ADMIN_ISLAND;
    notify(p, 'purple', 'Teleport', 'Du bist nun auf der Admin Insel!');
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zur Admin Insel teleportiert!`, true);
  });

  // /back
  command('/back', ({ p, c }) => {
    if (adminLevel(p) < 1) return;
    if (!c.supportLocation) return; // Bestand: Position = null → Ausnahme, keine Wirkung
    p.position = c.supportLocation;
    logAdmin(p, 'Teleport', `${rpLabel(c)} ging zu seiner alten Position zurück!`, true);
  });

  // /announce <farbe> <nachricht> (Level 4+)
  command('/announce', ({ p, c, words }) => {
    if (adminLevel(p) < 4) return;
    if (words.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /announce <farbe> <nachricht>');
    const colorName = words[1]!;
    const chat = joinFrom(words, 2);
    announceAll(p.accountName ?? '', chat.trim(), announceColor(colorName), 20);
    logAdmin(p, 'Announce', `${rpName(c)} (${p.accountName ?? ''}) Announce [${colorName}]: ${chat}`, true);
  });

  // /kick Vorname Nachname Grund (Level 3+)
  command('/kick', ({ p, c, check }) => {
    if (check.length < 4) return;
    const firstname = check[1]!;
    const lastname = check[2]!;
    const reason = check[3]!;
    if (adminLevel(p) < 3) return;
    let forum = '';
    const t = findOnline(firstname, lastname);
    if (t) {
      forum = t.player.accountName ?? '';
      t.player.kick('Du wurdest gekickt!');
      notify(p, 'red', 'Kick', `Du hast ${forum} gekickt!`);
      logAdmin(p, 'Kick', `${rpLabel(c)} hat ${rpLabel(t)} gekickt!`, true);
    }
    // Bestand rief Announce.sendAll einmal pro Spieler auf (Mehrfach-Ansage) – siehe KNOWN_ISSUES BUG-17.
    announceAll('Administration', `Der Spieler ${firstname} ${lastname} wurde von ${p.accountName ?? ''} vom Server Gekickt! Grund: ${reason}`, '773f3f', 20);
    for (const r of teamRecipients(3)) notify(r.player, 'red', 'Kick', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gekickt!`, 15);
  });

  // /ban Vorname Nachname Grund (Level 4+)
  command('/ban', async ({ p, c, check }) => {
    if (check.length < 4) return;
    const firstname = check[1]!;
    const lastname = check[2]!;
    const reason = check[3]!;
    if (adminLevel(p) < 4) return;
    let forum = '';
    const t = findOnline(firstname, lastname);
    if (t) {
      await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [t.accountId]);
      notify(p, 'red', 'Bann', `Du hast ${t.player.accountName ?? ''} gebannt!`);
      logAdmin(p, 'Kick', `${rpLabel(c)} hat ${rpLabel(t)} gebannt!`, true);
      forum = t.player.accountName ?? '';
      t.player.dimension = 100;
      // Bestand: SendChatMessage("Du wurdest gebannt!") (Chat war ausgeblendet) + GTA-Feed "BANN"
      notify(t.player, 'red', 'Bann', 'BANN');
      const target = t.player;
      setTimeout(() => target.kick('Du wurdest gebannt!'), 10_000);
    }
    announceAll('Administration', `Der Spieler ${firstname} ${lastname} wurde von ${rpName(c)} vom Server Gebannt! Grund: ${reason}`, '773f3f', 20);
    for (const r of teamRecipients(1)) notify(r.player, 'red', 'Bann', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gebannt!`, 15);
  });

  // /unban [Vorname Nachname | Username] (Level 4+)
  command('/unban', async ({ p, check }) => {
    if (adminLevel(p) < 4) return;
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /unban [Vorname] [Nachname] ODER /unban [Username]');
    const usernameMode = check.length === 2;
    if (usernameMode) await db().execute('UPDATE `account` SET `banned` = 0 WHERE `username` = ?', [check[1]!]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`banned` = 0 WHERE c.`firstname` = ? AND c.`lastname` = ?', [check[1]!, check[2]!]);
    const label = usernameMode ? check[1]! : `${check[1]!} ${check[2]!}`;
    notify(p, 'green', 'Erfolg', `Der Spieler ${label} wurde entbannt.`);
    logAdmin(p, 'Unban', `${p.accountName ?? ''} hat ${label} entbannt.`, true);
  });

  // /gethere Vorname Nachname
  command('/gethere', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) < 1) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t || !c.aduty) return;
    t.player.position = p.position;
    t.player.dimension = p.dimension;
    notify(p, 'purple', 'Teleport', `Du hast ${rpLabel(t)} zu dir teleportiert!`);
    notify(t.player, 'purple', 'Teleport', `${p.accountName ?? ''} hat dich zu sich teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat ${rpLabel(t)} zu sich teleportiert!`, true);
  });

  // /goto Vorname Nachname
  command('/goto', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) < 1) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t || !c.aduty) return;
    c.supportLocation = p.position;
    const tp = t.player.position;
    p.position = { x: tp.x + 1, y: tp.y, z: tp.z };
    p.dimension = t.player.dimension;
    notify(p, 'purple', 'Teleport', `Du hast dich zu ${rpLabel(t)} teleportiert!`);
    notify(t.player, 'purple', 'Teleport', `${p.accountName ?? ''} hat sich zu dir teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${rpLabel(t)} teleportiert!`, true);
  });

  // /gotopos x y z
  command('/gotopos', ({ p, c, check }) => {
    if (check.length < 4) return;
    const x = tryNum(check[1]);
    const y = tryNum(check[2]);
    const z = tryNum(check[3]);
    if (x === null || y === null || z === null) return; // Bestand: double.Parse wirft
    if (adminLevel(p) < 1 || !c.aduty) return;
    c.supportLocation = p.position;
    p.position = { x, y, z };
    notify(p, 'purple', 'Teleport', 'Du hast dich zur angegebenen Koordinate teleportiert!');
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu X: ${x} Y: ${y} Z: ${z} teleportiert!`, true);
  });

  // /stp – Silent Teleport (Level 6+)
  command('/stp', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) < 6) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t || !c.aduty) return;
    c.supportLocation = p.position;
    const tp = t.player.position;
    p.position = { x: tp.x + 1, y: tp.y, z: tp.z + 2 };
    p.dimension = t.player.dimension;
    notify(p, 'purple', 'Teleport', `Du hast dich zu ${rpLabel(t)} teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${rpLabel(t)} teleportiert!`, true);
  });

  // /setdim Vorname Nachname Dimension
  command('/setdim', ({ p, c, check }) => {
    if (check.length < 4) return;
    const dim = tryInt(check[3]);
    if (dim === null || dim < 0 || dim > 0xffffffff) return notify(p, 'red', 'Fehler', 'Ungültige Dimension!');
    if (adminLevel(p) < 1 || !c.aduty) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden oder nicht online!');
    t.player.dimension = dim;
    notify(p, 'purple', 'Dimension', `Du hast die Dimension von ${rpLabel(t)} auf ${dim} gesetzt!`);
    notify(t.player, 'purple', 'Dimension', `${p.accountName ?? ''} hat deine Dimension auf ${dim} gesetzt!`);
    logAdmin(p, 'Dimension', `${rpLabel(c)} hat die Dimension von ${rpLabel(t)} auf ${dim} gesetzt!`, true);
  });

  // /w – Whisper (Level 3+)
  command('/w', ({ p, c, check, words }) => {
    if (check.length < 3) return;
    const chat = joinFrom(words, 3);
    if (adminLevel(p) < 3) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return;
    notify(t.player, 'SkyBlue', 'Whisper', `${p.accountName ?? ''}: ${chat}`, 15);
    notify(p, 'SkyBlue', 'Whisper', `Nachricht gesendet: ${chat}`, 15);
    logAdmin(p, 'Whisper', `${rpLabel(c)} zu ${rpLabel(t)}:${chat}`, true);
  });

  // /weather NAME (Level 4+)
  command('/weather', ({ p, c, check }) => {
    if (check.length < 2) return;
    const weather = check[1]!.toUpperCase();
    if (adminLevel(p) < 4) return;
    if (!/^[A-Z_]{1,32}$/.test(weather)) return; // Wettertyp-Namen der GTA-Natives
    world.weather = weather;
    emitAll('player_weather', weather);
    logAdmin(p, 'Wetter', `${rpLabel(c)} hat das Wetter zu ${weather} geändert!`, true);
  });

  // /nuke (nur Level 7 – Bestand: ==)
  command('/nuke', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) !== 7) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return;
    const tp = t.player.position;
    t.player.position = { x: tp.x, y: tp.y, z: tp.z + 200 };
    logAdmin(p, 'Nuke', `${rpLabel(c)} hat ${rpLabel(t)} genuked!`, true);
  });

  // /kill (Level 7+)
  command('/kill', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) < 7) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return;
    t.player.setHealth(0);
    t.health = 0;
    t.player.armor = 0;
    t.armor = 0;
    logAdmin(p, 'Kill', `${rpLabel(c)} hat ${rpLabel(t)} gekillt!`, true);
  });

  // /heal (Level 4+)
  command('/heal', ({ p, c, check }) => {
    if (check.length < 3) return notify(p, 'red', 'ADMIN', 'Verwendung: /heal [Vorname] [Nachname]');
    if (adminLevel(p) < 4) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return;
    t.player.setHealth(100);
    t.health = 100;
    t.foodLevel = 100;
    t.thirstLevel = 100;
    notify(t.player, 'green', 'ADMIN', 'Du wurdest geheilt!');
    notify(p, 'green', 'ADMIN', `Du hast ${t.firstname} ${t.lastname} geheilt!`);
    logAdmin(p, 'Heal', `${rpLabel(c)} hat ${rpLabel(t)} geheilt!`, true);
  });

  // /healall (Level 6+)
  command('/healall', ({ p, c }) => {
    if (adminLevel(p) < 6) return;
    for (const t of characters.values()) {
      t.player.setHealth(100);
      t.health = 100;
      t.foodLevel = 100;
      t.thirstLevel = 100;
      notify(t.player, 'green', 'ADMIN', 'Du wurdest vom Admin geheilt!');
    }
    notify(p, 'green', 'ADMIN', 'Alle Spieler wurden geheilt!');
    logAdmin(p, 'HealAll', `${rpLabel(c)} hat alle Spieler geheilt!`, true);
  });

  // /armor (Level 4+)
  command('/armor', ({ p, c, check }) => {
    if (check.length < 3) return notify(p, 'red', 'ADMIN', 'Verwendung: /armor [Vorname] [Nachname]');
    if (adminLevel(p) < 4) return;
    const t = findOnline(check[1]!, check[2]!);
    if (!t) return;
    t.player.armor = 100;
    t.armor = 100;
    notify(t.player, 'green', 'ADMIN', 'Du hast volle Rüstung erhalten!');
    notify(p, 'green', 'ADMIN', `Du hast ${t.firstname} ${t.lastname} Rüstung gegeben!`);
    logAdmin(p, 'Armor', `${rpLabel(c)} hat ${rpLabel(t)} Rüstung gegeben!`, true);
  });

  // /showmsg (nur Level 7 – Bestand: ==)
  command('/showmsg', ({ p, c }) => {
    if (adminLevel(p) !== 7) return;
    c.showAdminMSG = !c.showAdminMSG;
    notify(p, 'purple', 'Admin', c.showAdminMSG ? 'Du lässt dir die Log anzeigen!' : 'Du lässt dir die Log nicht mehr anzeigen!');
  });

  // /loc [Text] (Level 6+) – schreibt positions.txt im Serverordner
  command('/loc', async ({ p, check }) => {
    if (adminLevel(p) < 6) return;
    const wordText = check.slice(1).join(' ');
    const f = (n: number) => String(n);
    const veh = GetVehiclePedIsIn(p.ped, false);
    let line: string;
    if (veh && veh !== 0) {
      const [x = 0, y = 0, z = 0] = GetEntityCoords(veh);
      const [rx = 0, ry = 0, rz = 0] = GetEntityRotation(veh);
      line = `VehiclePos | ${wordText}: ${f(x)}, ${f(y)}, ${f(z)}, ${f(rx)}, ${f(ry)}, ${f(rz)}`;
    } else {
      const pos = p.position;
      const [rx = 0, ry = 0, rz = 0] = GetEntityRotation(p.ped);
      line = `OnFoot | ${wordText}: ${f(pos.x)}, ${f(pos.y)}, ${f(pos.z)}, ${f(rx)}, ${f(ry)}, ${f(rz)}`;
    }
    await appendFile('positions.txt', line + '\n', 'utf8');
    notify(p, 'purple', 'Location', line, 30);
  });

  // /restart [Minuten] (Level 6+)
  command('/restart', ({ p, c, check }) => {
    if (check.length < 2) return;
    const time = tryInt(check[1]) ?? 5;
    if (adminLevel(p) < 6) return;
    scheduleRestart(time);
    logAdmin(p, 'Restart', `${rpLabel(c)} hat den Serverneustart eingeleitet!`, true);
    for (const t of players.all()) notify(t, 'DeepPink', 'Restart', `Der Server wird in ${time} Minuten neugestartet!`, 55);
  });

  // /setped Hash [Vorname Nachname] (Level 4+)
  command('/setped', ({ p, c, check }) => {
    if (adminLevel(p) < 4) return;
    const ped = tryInt(check[1]);
    if (ped === null || ped < 0 || ped > 0xffffffff) return; // Convert.ToUInt32
    if (check.length >= 4) {
      const f = check[2]!.toLowerCase();
      const l = check[3]!.toLowerCase();
      for (const t of characters.values()) {
        if (t.firstname.toLowerCase() !== f || t.lastname.toLowerCase() !== l) continue;
        setPedModel(t.player, ped);
        logAdmin(p, 'PED', `${rpLabel(c)} hat das Model von ${t.firstname} ${t.lastname}(${t.player.accountName ?? ''})  zu ${check[1]!} gesetzt!`, true);
      }
      return;
    }
    setPedModel(p, ped);
    logAdmin(p, 'PED', `${rpLabel(c)} hat sein Model zu ${check[1]!} gesetzt!`, true);
  });

  // /spy – unsichtbar als Affe (nur im Admindienst; Bestand ohne Levelprüfung, aduty setzt Level 1+ voraus)
  command('/spy', ({ p, c }) => {
    if (!c.aduty) return;
    c.invisible = !c.invisible;
    p.setShared('invisible', c.invisible);
    if (c.invisible) {
      p.setShared('spy', true);
      setPedModel(p, PED_RHESUS);
    } else {
      p.setShared('spy', false);
      applySkin(p, c);
      const lv = adminLevel(p);
      // Bestand: Level 8 fiel durch (doppelte "== 7"-Abfrage) → Textur 0; unverändert übernommen.
      const rank = lv === 4 ? 4 : lv === 5 ? 3 : lv === 6 ? 12 : lv === 7 ? 2 : 0;
      // Modellwechsel lädt asynchron; Kleidung erst danach setzen (RAGE setzte synchron).
      setTimeout(() => setAdminOutfit(p, c, rank), 600);
    }
    notify(p, 'purple', 'Teleport', `Du hast dich ${c.invisible ? 'unsichtbar' : 'sichtbar'} gemacht!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich ${c.invisible ? 'unsichtbar' : 'sichtbar'} gemacht!`, true);
  });

  // /cc Komponente Drawable Textur und /cp Prop Drawable Textur (Level 7+), speichern dauerhaft
  const clothCommand = (prop: boolean) => async ({ p, c, check }: { p: IvPlayer; c: Character; check: string[] }) => {
    if (check.length < 4) return;
    const component = tryInt(check[1]);
    const drawable = tryInt(check[2]);
    const texture = tryInt(check[3]);
    if (component === null || drawable === null || texture === null) return;
    if (adminLevel(p) < 7) return;
    if (component === -1 || drawable === -1) return;
    if (prop) {
      c.skin.prop[component] = { drawable, texture };
      setAccessory(p, component, drawable, texture);
      await db().execute(
        'INSERT INTO `character_properties` (`character_id`, `prop_slot`, `prop_drawable`, `prop_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `prop_drawable` = VALUES(`prop_drawable`), `prop_texture` = VALUES(`prop_texture`)',
        [c.characterId, component, drawable, texture],
      );
    } else {
      c.skin.cloth[component] = { drawable, texture };
      setClothes(p, component, drawable, texture);
      await db().execute(
        'INSERT INTO `character_cloth` (`character_id`, `cloth_slot`, `cloth_drawable`, `cloth_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `cloth_drawable` = VALUES(`cloth_drawable`), `cloth_texture` = VALUES(`cloth_texture`)',
        [c.characterId, component, drawable, texture],
      );
    }
  };
  command('/cc', clothCommand(false));
  command('/cp', clothCommand(true));

  // /fixdb Tabelle Feld Schlüssel (Level 7+) – repariert doppelt kodierte Umlaute
  command('/fixdb', async ({ p, check }) => {
    if (adminLevel(p) < 7) return;
    const [, table, field, unique] = check;
    const ident = /^[a-z0-9_]{1,64}$/;
    if (!table || !field || !unique || !ident.test(table) || !ident.test(field) || !ident.test(unique)) return;
    const rows = await db().query<Record<string, unknown>>(`SELECT \`${unique}\` AS k, \`${field}\` AS v FROM \`${table}\``);
    for (const r of rows) {
      if (typeof r.v !== 'string' || !stringIsWrong(r.v)) continue;
      await db().execute(`UPDATE \`${table}\` SET \`${field}\` = ? WHERE \`${unique}\` = ?`, [replaceWrongString(r.v), Number(r.k)]);
    }
  });
}

const MOJIBAKE: [string, string][] = [
  ['Ã¼', 'ü'],
  ['ÃŸ', 'ß'],
  ['Ã¶', 'ö'],
  ['Ã¤', 'ä'],
  ['Ãœ', 'Ü'],
  ['Ã–', 'Ö'],
  ['Ã„', 'Ä'],
  ['Â§', '§'],
];
export function stringIsWrong(s: string): boolean {
  return MOJIBAKE.some(([bad]) => s.includes(bad));
}
export function replaceWrongString(s: string): string {
  let out = s;
  for (const [bad, good] of MOJIBAKE) out = out.split(bad).join(good);
  return out;
}
