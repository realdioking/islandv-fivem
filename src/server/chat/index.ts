import { registerChat } from './chat';
import { registerCommandHelp } from './command-help';
import { registerPlayerCommands } from './commands-player';

/** PLY-07 Chat & Befehle; CMDS (14.12.2026) Befehlsbeschreibungen, Zugangsprüfung und /befehle */
export function registerChatSystem(): void {
  registerCommandHelp();
  registerPlayerCommands();
  registerChat();
}
