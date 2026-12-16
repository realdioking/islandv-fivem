import { registerRightsCommands } from './rights';
import { registerTeamchatCommands } from './teamchat';
import { registerTeleportCommands } from './teleport';
import { registerModerationCommands } from './moderation';
import { registerWorldCommands } from './world';
import { registerPlayerCommands } from './player';
import { registerDatabaseCommands } from './database';
import { registerJailCommands } from './jail';
import { registerAppearanceCommands } from './appearance';
import { registerWarnCommands } from './warn';
import { registerBuildCommands } from './build';
import { registerVehicleCommands } from './vehicles';
import { registerItemCommands } from './items';
import { registerRecoveryCommands } from './recovery';
import { registerFractionRankCommands } from './fraction-ranks';
import { registerPlayerMiscCommands } from './player-misc';
import { registerMapDiagCommands } from './mapdiag';
import { registerVoiceDiagCommands } from './voicediag';
import { registerAssetCheckCommands } from './assetcheck';
import { registerAddVehicleCommands } from './addvehicle';
import { registerAddClothCommands } from './addcloth';

/** Alle Teambefehle (vormals chat/commands-team.ts), nach Themen aufgeteilt – dazu die übrigen Chat-Befehle ohne eigenes System. */
export function registerAdminCommands(): void {
  registerRightsCommands();
  registerTeamchatCommands();
  registerTeleportCommands();
  registerModerationCommands();
  registerWorldCommands();
  registerPlayerCommands();
  registerDatabaseCommands();
  registerJailCommands();
  registerAppearanceCommands();
  registerWarnCommands();
  registerBuildCommands();
  registerVehicleCommands();
  registerItemCommands();
  registerRecoveryCommands();
  registerFractionRankCommands();
  registerPlayerMiscCommands();
  registerMapDiagCommands();
  registerVoiceDiagCommands(); // VOICEDIAG 15.12.2026
  registerAssetCheckCommands(); // ASSETS 16.12.2026: Fahrzeugmodelle/Kleidung aus der DB im Spiel prüfen
  registerAddVehicleCommands(); // ADDVEH 16.12.2026: /addvehicle, /addvehicleshop
  registerAddClothCommands(); // ADDCLOTH 16.12.2026: /addcloth
}
