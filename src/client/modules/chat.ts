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

/** Bestand: browser.execute("window.setChatInput(…)") – hier als strukturierter NUI-Aufruf ohne eval. */
function sendInputToCEF(text: string): void {
  callComponent('window', 'setChatInput', [text], true);
}

export function initChat(): void {
  // T (Bestand: keydown, nur ohne offenes Fenster oder im Deathscreen)
  bindKey('chat', 'Chat öffnen', 'T', () => {
    localPlayer.clearAFK();
    if (windows.window === '' || windows.window === ' ' || windows.window === 'Deathscreen') {
      windows.showHud('Chat');
      callLocal('chat_value', true);
    }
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

  // Index 0 = leere Eingabe, 1 = neuester Befehl, …
  onEvent('chat_historyNext', () => {
    if (chatHistoryIndex > 0) {
      chatHistoryIndex--;
      sendInputToCEF(chatHistoryIndex === 0 ? '' : chatHistory[chatHistoryIndex]!);
    } else {
      sendInputToCEF('');
      chatHistoryIndex = 0;
    }
  });
}
