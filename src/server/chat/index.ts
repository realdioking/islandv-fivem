import { registerChat } from './chat';
import { registerPlayerCommands } from './commands-player';

/** PLY-07 Chat & Befehle */
export function registerChatSystem(): void {
  registerPlayerCommands();
  registerChat();
}
