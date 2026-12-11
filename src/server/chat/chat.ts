import { characterOf, characters } from '../character/character';
import { arg } from '../../shared/validation';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { commandHandler, type CommandContext } from './registry';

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
  if (c.supportChat) {
    if (check[0] === '/close') {
      for (const other of [...characters.values()]) {
        if (other.player.accountName === c.supportAccountName) {
          other.supportChat = false;
          c.supportChat = false;
          c.supportAccountName = '';
          other.supportAccountName = '';
          notify(other.player, 'purple', 'Support Chat', 'Die Unterhaltung wurde geschlossen!', 10);
          notify(p, 'purple', 'Support Chat', 'Die Unterhaltung wurde geschlossen!', 10);
        }
      }
    } else if (!(check[0] ?? '').includes('/')) {
      for (const other of characters.values()) {
        if (other.player.accountName === c.supportAccountName) {
          notify(other.player, 'purple', 'Support Chat', `${p.accountName ?? ''}: ${message}`, 60);
          notify(p, 'purple', 'Support Chat', `${p.accountName ?? ''}: ${message}`, 60);
        }
      }
    }
    return;
  }

  const handler = commandHandler(check[0] ?? '');
  if (handler) await handler({ p, c, message, words, check });
}

export function registerChat(): void {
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
