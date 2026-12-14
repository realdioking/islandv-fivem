import { onEvent, callLocal } from '../core/events';
import { callComponent, windows } from '../core/nui';
import { chatPrefix, COMMAND_HELP_JSON_MAX, COMMAND_HELP_WINDOW } from '../../shared/command-help';

/**
 * CMDSUI (14.12.2026) – /befehle-Fenster (Server chat/command-help.ts, UI window/CommandHelp.vue).
 * - befehle_open (Server): Liste der erlaubten Befehle als JSON. Ohne offenes Fenster wird CommandHelp geöffnet, ist es
 *   schon offen, bekommt es die neue Liste. Ein anderes offenes Fenster bleibt unberührt (wie window_show).
 * - befehle_use (Oberfläche): Klick auf einen Eintrag – das Fenster schließt, der Chat öffnet mit dem Befehl
 *   (ohne Platzhalter) in der Eingabe. Rein lokal, nichts geht an den Server; ausgeführt wird erst mit Enter wie jeder
 *   Chatbefehl (Server prüft dort die Rechte).
 */
export function openCommandHelp(json: unknown): void {
  if (typeof json !== 'string' || json.length === 0 || json.length > COMMAND_HELP_JSON_MAX) return;
  if (windows.window === COMMAND_HELP_WINDOW) {
    callComponent(COMMAND_HELP_WINDOW, 'setData', [json]);
    return;
  }
  if (windows.window !== '') return;
  callLocal('window_show', COMMAND_HELP_WINDOW, json);
}

export function useCommandFromHelp(usage: unknown): void {
  if (windows.window !== COMMAND_HELP_WINDOW) return;
  const text = chatPrefix(usage);
  if (text === null) return;
  // Fenster wie über ESC schließen (dismiss → window_close, Freigabe der Bewegung); der Chat setzt die Maus selbst
  windows.closeWindow(COMMAND_HELP_WINDOW);
  windows.showHud('Chat', text);
}

export function initCommandHelp(): void {
  onEvent('befehle_open', openCommandHelp);
  onEvent('befehle_use', useCommandFromHelp);
}
