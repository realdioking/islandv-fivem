import { takeOnlineTarget, rpLabel, rpName, TARGET_NOT_FOUND } from '../../character/lookup';
import { announceAll, notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import { logAdmin } from '../log';
import { command, joinFrom } from '../../chat/registry';
import { announceColor, parseAnnounce, teamRecipients } from './shared';
import { can, defineRights } from '../../core/rights';

const R = defineRights('Teamchat', {
  a: { label: '/a – im Adminchat schreiben', minRank: 5 },
  t: { label: '/t – im Teamchat schreiben', minRank: 1 },
  togglechat: { label: '/togglechat – Team-/Supportmeldungen ein-/ausblenden', minRank: 1 },
  announce: { label: '/announce – serverweite Ankündigung', minRank: 4 },
  w: { label: '/w – Spieler privat anschreiben', minRank: 3 },
});

/** ADM-01 / PLY-07 – Team- und Adminchat, Ansagen (/a, /t, /togglechat, /announce, /w, /showmsg). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerTeamchatCommands(): void {
  // /a – Admin Chat (Level 5+)
  command('/a', ({ p, c, words }) => {
    if (!can(p, R.a)) return;
    const chat = joinFrom(words, 1);
    for (const r of teamRecipients(1)) notify(r.player, 'orange', 'Adminchat', `${rpLabel(c)}: ${chat}`, 30);
    logAdmin(p, 'Adminchat', `${rpLabel(c)} im Admin Chat:${chat}`, true);
  });

  // /t – Team Chat (Level 1+)
  command('/t', ({ p, c, words }) => {
    if (!can(p, R.t)) return;
    const chat = joinFrom(words, 1);
    for (const r of teamRecipients(1)) notify(r.player, 'gray', 'Team Chat', `${rpLabel(c)}: ${chat}`, 30);
    logAdmin(p, 'Adminchat', `${rpLabel(c)} im Team Chat:${chat}`, true);
  });

  // /togglechat
  command('/togglechat', ({ p, c }) => {
    if (!can(p, R.togglechat)) return;
    c.toggleChat = !c.toggleChat;
    notify(p, 'purple', 'Admin', c.toggleChat ? 'Du lässt dir die Chats anzeigen!' : 'Du lässt dir die Chats nicht mehr anzeigen!');
  });

  // /announce <nachricht> [farbe] (Level 4+) – Standard rot, Farbe optional als letztes Wort
  command('/announce', ({ p, c, words }) => {
    if (!can(p, R.announce)) return;
    const { text: chat, colorName } = parseAnnounce(words.slice(1));
    if (!chat) return notify(p, 'red', 'Syntax', 'Benutzung: /announce <nachricht> [farbe: red, blue, cyan, green, yellow, orange, purple]');
    announceAll(p.accountName ?? '', chat, announceColor(colorName), 20);
    logAdmin(p, 'Announce', `${rpName(c)} (${p.accountName ?? ''}) Announce [${colorName}]: ${chat}`, true);
  });

  // /w – Whisper (Level 3+)
  command('/w', ({ p, c, check, words }) => {
    if (check.length < 3) return;
    if (!can(p, R.w)) return;
    // PLAYERARG 16.12.2026: Ziel als Vor- und Nachname oder Accountname
    const { target: t, used } = takeOnlineTarget(check);
    if (!t) return notify(p, 'red', 'Whisper', TARGET_NOT_FOUND);
    const chat = joinFrom(words, 1 + used);
    notify(t.player, 'SkyBlue', 'Whisper', `${p.accountName ?? ''}: ${chat}`, 15);
    notify(p, 'SkyBlue', 'Whisper', `Nachricht gesendet: ${chat}`, 15);
    logAdmin(p, 'Whisper', `${rpLabel(c)} zu ${rpLabel(t)}:${chat}`, true);
  });

  // /showmsg (nur Level 7 – Bestand: ==)
  command('/showmsg', ({ p, c }) => {
    if (adminLevel(p) !== 7) return;
    c.showAdminMSG = !c.showAdminMSG;
    notify(p, 'purple', 'Admin', c.showAdminMSG ? 'Du lässt dir die Log anzeigen!' : 'Du lässt dir die Log nicht mehr anzeigen!');
  });
}
