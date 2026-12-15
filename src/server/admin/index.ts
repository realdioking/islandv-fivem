import { registerAdminCommands } from './commands';
import { registerJail } from './jail';
import { registerAdminTools } from './tools';
import { registerFractionVehiclePanel } from './fraction-vehicles';
import { registerAdminNametags } from './nametags';

/** ADM-01 Admin- und Teamwerkzeuge */
export function registerAdminSystem(): void {
  registerAdminCommands();
  registerJail();
  registerAdminTools();
  registerFractionVehiclePanel();
  registerAdminNametags(); // ADMINTAG 15.12.2026: Nametags im Admindienst (Liste aktuell halten)
}
