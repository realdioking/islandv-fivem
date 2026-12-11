import { registerRightsCommands } from './rights';
import { registerTeamchatCommands } from './teamchat';
import { registerTeleportCommands } from './teleport';
import { registerModerationCommands } from './moderation';
import { registerWorldCommands } from './world';
import { registerPlayerCommands } from './player';
import { registerDatabaseCommands } from './database';
import { registerJailCommands } from './jail';
import { registerBuildCommands } from './build';

/** Alle Teambefehle (vormals chat/commands-team.ts), nach Themen aufgeteilt. */
export function registerAdminCommands(): void {
  registerRightsCommands();
  registerTeamchatCommands();
  registerTeleportCommands();
  registerModerationCommands();
  registerWorldCommands();
  registerPlayerCommands();
  registerDatabaseCommands();
  registerJailCommands();
  registerBuildCommands();
}
