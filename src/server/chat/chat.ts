import { characterOf } from '../character/character';
import { closeSupportChat, supportChatLine } from '../laptop/support-chat';
import { arg } from '../../shared/validation';
import { failureMark, reportActivity } from '../core/activity';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { canUse, commandHandler, deniedNotice, type CommandContext } from './registry';

/**
 * PLY-07 – RemoteEvent/Chat/ChatEvent.cs (chat_send, client_log, client_zoneBlipRemove, client_zoneBlipRemoveResult)
 * und RemoteEvent/Keypress/PressEEvent.cs (player_chatOpen).
 * Der Chat ist im Bestand nur ein Eingabefeld (hud/Chat.vue); Ausgaben laufen über Notifications/Announces.
 */
const log = createLogger('chat');
/** Obergrenze gegen übergroße Netzwerkpakete (Bestand: keine). */
const MAX_MESSAGE = 2000;

export async function handleChat(ctx: Omit<CommandContext, 'words' | 'check'>): Promise<void> {
  const { p, c, message } = ctx;
  const words = message.split(' ');
  const check = message.toLowerCase().split(' ');

  // SUPPORT CHAT – solange aktiv, sind alle anderen Befehle gesperrt (Bestand: if/else-Kette).
  // 13.12.2026: Ablauf in laptop/support-chat.ts – Zeilen zu einem Ticket werden dort gespeichert und live in die
  // Support-App gepusht; /close setzt beide Seiten auch dann zurück, wenn der Partner offline ist.
  if (c.supportChat) {
    if (check[0] === '/close') {
      for (const o of closeSupportChat(c)) notify(o.player, 'purple', 'Support Chat', 'Die Unterhaltung wurde geschlossen!', 10);
    } else if (!(check[0] ?? '').includes('/')) {
      await supportChatLine(c, message);
    }
    return;
  }

  const name = check[0] ?? '';
  const handler = commandHandler(name);
  if (!handler) return;
  // CMDS 14.12.2026: gemeinsame Zugangsprüfung des Registers (dieselbe wie /befehle); Handler prüfen danach weiter
  if (!canUse(p, c, name)) {
    const denied = deniedNotice(name);
    if (denied) notify(p, 'red', denied[0], denied[1]);
    return;
  }
  const mark = failureMark(p);
  await handler({ p, c, message, words, check });
  // CHECKAUTO 14.12.2026: Befehl lief (Zugang erlaubt, keine Ausnahme) – nur für die Testcheckliste (ohne Beobachter: no-op)
  // CHECKLIST3 16.12.2026: und ohne Fehlermeldung an den Spieler
  reportActivity('cmd', name, p, mark);
}

export function registerChat(): void {
  // 13.12.2026: Chat-Befehle eines Spielers laufen nacheinander – chat_send nutzt die Spieler-Warteschlange von
  // onClient (core/events, Standard serial). Ein Befehl mit await wird so nicht von einem zweiten überholt
  // (z. B. doppelt abgeschickte Geld- oder Item-Befehle); hängt ein Befehl, gibt das Zeitlimit die Schlange frei.
  onClient('chat_send', [arg.str(MAX_MESSAGE)], async (p, message) => {
    const c = characterOf(p);
    if (!c) return;
    await handleChat({ p, c, message });
  });

  // PressEEvent.player_chatOpen
  onClient('player_chatOpen', [arg.bool()], (p, open) => {
    const c = characterOf(p);
    if (c) c.chatOpen = open;
  });

  // ChatEvent.ClientLog
  onClient('client_log', [arg.str(2000)], (p, message) => {
    if (!message) return;
    const c = characterOf(p);
    const name = c ? `${c.firstname} ${c.lastname}` : 'Unknown';
    log.info(`[Client-Log] ${name} (${p.accountName ?? ''}): ${message}`);
    if (message.includes('[ZoneBlip]') || message.includes('Zone-ID')) notify(p, 'yellow', 'Debug', message);
  });

  // ChatEvent.ClientZoneBlipRemove
  onClient('client_zoneBlipRemove', [arg.int()], (_p, zoneId) => {
    log.info(`[Sperrzone] Client hat removeZoneBlip Event erhalten für Zone-ID: ${zoneId}`);
  });

  // ChatEvent.ClientZoneBlipRemoveResult
  onClient('client_zoneBlipRemoveResult', [arg.int(), arg.bool(), arg.str(500)] as const, (p, zoneId, success, message) => {
    const ok = success || message.includes('bereits zerstört') || message.includes('bereits entfernt');
    if (!ok) notify(p, 'red', 'Blip-Fehler', message);
    log.info(`[Sperrzone] Client-Result für Zone-ID ${zoneId}: ${ok ? 'Erfolg' : 'Fehler'} - ${message}`);
  });
}
