import { callLocal, callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent, windows } from '../core/nui';
import { localPlayer } from '../core/player-state';

/**
 * PLY-07 – Port von IslandV-Client/module/window/chat/index.js und der T-Taste aus module/keybind/index.js.
 * Der Chat ist ein Eingabefeld (hud/Chat.vue); Antworten des Servers kommen als Notification/Announce.
 */
const CHAT_HISTORY_MAX = 50;
let chatHistory: string[] = [];
let chatHistoryIndex = 0;

/**
 * 12.12.2026: Server-Sperre per chat_disable/chat_enable (im Bestand ohne Client-Empfänger). Der Server sperrt beim
 * Öffnen von Server-Fenstern (Fraktions-Interaktion, Business-Kontrolle, Dealer) und gibt nach ATM/Creator/Revive frei.
 * Die Sperre hängt am Fenster, das beim Sperren offen war: Schließt der Spieler es ohne chat_enable (z. B. Escape),
 * fällt sie automatisch – der Chat kann so nie dauerhaft gesperrt bleiben.
 */
let lockedWindow: string | null = null;

function chatLocked(): boolean {
  if (lockedWindow === null) return false;
  if (windows.window === '' || windows.window !== lockedWindow) {
    lockedWindow = null;
    return false;
  }
  return true;
}

/** Bestand: browser.execute("window.setChatInput(…)") – hier als strukturierter NUI-Aufruf ohne eval. */
function sendInputToCEF(text: string): void {
  callComponent('window', 'setChatInput', [text], true);
}

export function initChat(): void {
  // T (Bestand: keydown, nur ohne offenes Fenster oder im Deathscreen)
  bindKey('chat', 'Chat öffnen', 'T', () => {
    localPlayer.clearAFK();
    if (chatLocked()) return;
    if (windows.window === '' || windows.window === ' ' || windows.window === 'Deathscreen') {
      windows.showHud('Chat');
      callLocal('chat_value', true);
    }
  });

  onEvent('chat_disable', () => {
    lockedWindow = windows.window;
    // Offene Eingabe schließen (gleicher Weg wie hud_close „Chat“, meldet player_chatOpen=false an den Server)
    if (localPlayer.chat) callLocal('hud_close', 'Chat');
  });
  onEvent('chat_enable', () => {
    lockedWindow = null;
  });

  // Beim Öffnen: Index zurücksetzen (Pfeil hoch zeigt dann den neuesten Eintrag)
  onEvent('chat_opened', () => {
    chatHistoryIndex = 0;
  });

  onEvent('chat_sendText', (text: string) => {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (trimmed) {
      chatHistory = [trimmed, ...chatHistory.filter((t) => t !== trimmed)].slice(0, CHAT_HISTORY_MAX);
      chatHistoryIndex = 0;
    }
    callRemote('chat_send', String(text));
  });

  onEvent('chat_historyPrev', () => {
    if (chatHistory.length === 0) return;
    if (chatHistoryIndex < chatHistory.length) {
      sendInputToCEF(chatHistory[chatHistoryIndex]!);
      chatHistoryIndex++;
    }
  });

  // Index 0 = leere Eingabe, 1 = neuester Befehl, … (angezeigt wird chatHistory[Index − 1])
  // CHATKEYS 19.12.2026: Pfeil runter zeigte chatHistory[Index] und übersprang so einen Eintrag (hoch, hoch, runter → nicht
  // der neueste, sondern derselbe Eintrag wie zuvor)
  onEvent('chat_historyNext', () => {
    if (chatHistoryIndex > 0) {
      chatHistoryIndex--;
      sendInputToCEF(chatHistoryIndex === 0 ? '' : chatHistory[chatHistoryIndex - 1]!);
    } else {
      sendInputToCEF('');
      chatHistoryIndex = 0;
    }
  });
}
