import { registerAdminCommands } from './commands';
import { registerJail } from './jail';
import { registerAdminTools } from './tools';
import { registerFractionVehiclePanel } from './fraction-vehicles';

/** ADM-01 Admin- und Teamwerkzeuge */
export function registerAdminSystem(): void {
  registerAdminCommands();
  registerJail();
  registerAdminTools();
  registerFractionVehiclePanel();
}
