import { findCharacterByName, rpLabel, rpName } from '../../character/lookup';
import { announceAll, notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import { logAdmin } from '../log';
import { command, joinFrom } from '../../chat/registry';
import { announceColor, teamRecipients } from './shared';

/** ADM-01 / PLY-07 – Team- und Adminchat, Ansagen (/a, /t, /togglechat, /announce, /w, /showmsg). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerTeamchatCommands(): void {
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

  // /announce <farbe> <nachricht> (Level 4+)
  command('/announce', ({ p, c, words }) => {
    if (adminLevel(p) < 4) return;
    if (words.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /announce <farbe> <nachricht>');
    const colorName = words[1]!;
    const chat = joinFrom(words, 2);
    announceAll(p.accountName ?? '', chat.trim(), announceColor(colorName), 20);
    logAdmin(p, 'Announce', `${rpName(c)} (${p.accountName ?? ''}) Announce [${colorName}]: ${chat}`, true);
  });

  // /w – Whisper (Level 3+)
  command('/w', ({ p, c, check, words }) => {
    if (check.length < 3) return;
    const chat = joinFrom(words, 3);
    if (adminLevel(p) < 3) return;
    const t = findCharacterByName(check[1]!, check[2]!);
    if (!t) return;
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
