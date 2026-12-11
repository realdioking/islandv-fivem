import { registerChat } from './chat';
import { registerPlayerCommands } from './commands-player';
import { registerTeamCommands } from './commands-team';

/** PLY-07 Chat & Befehle */
export function registerChatSystem(): void {
  registerTeamCommands();
  registerPlayerCommands();
  registerChat();
}
