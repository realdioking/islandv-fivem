import { onEvent } from './core/events';
import { windows } from './core/nui';
import { initBootstrap } from './modules/bootstrap';
import { initCam } from './modules/cam';
import { initCharSelect } from './modules/charselect';
import { initCreator } from './modules/creator';
import { initSkin } from './modules/skin';
import { initLogin } from './modules/login';
import { initHud } from './modules/hud';
import { initChat } from './modules/chat';
import { initNativeUi } from './modules/nativeui';
import { initInventory } from './modules/inventory';
import { initWeapons } from './modules/weapons';
import { initEconomy } from './modules/economy';
import { initInteraction } from './modules/interaction';
import { initVehicles } from './modules/vehicles';
import { initHousing } from './modules/housing';
import { initPlaces } from './modules/places';
import { initDeath } from './modules/death';
import { initAnimation } from './modules/animation';
import { initKeybinds } from './modules/keybinds';
import { initControls } from './modules/controls';
import { initNoclip } from './modules/noclip';
import { initCpjail } from './modules/cpjail';
import { initWorld } from './modules/world';
import { localPlayer } from './core/player-state';

/** Einstieg des Client-Skripts. Systemmodule werden in Phase 3 welleweise ergänzt. */
windows.init();
localPlayer.init();
initHud();
initCam();
initLogin();
initCharSelect();
initSkin();
initCreator();
initChat();
initNativeUi();
initInventory();
initWeapons();
initAnimation();
initKeybinds();
initControls();
initNoclip();
initCpjail();
initWorld();
initBootstrap();
initDeath();
initInteraction();
initVehicles();
initHousing();
initPlaces();
initEconomy();

// RAGE-Skala 0–100 → GTA 100–200 (RAGE rechnete intern ebenso um); 0 = tot.
onEvent('iv:core:setHealth', (value: number) => {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  SetEntityHealth(PlayerPedId(), v <= 0 ? 0 : 100 + v);
});
