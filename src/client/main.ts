import { onEvent } from './core/events';
import { windows } from './core/nui';
import { initBootstrap } from './modules/bootstrap';
import { initCam } from './modules/cam';
import { initCharSelect } from './modules/charselect';
import { initCreator } from './modules/creator';
import { initSkin } from './modules/skin';
import { initLogin } from './modules/login';
import { initHud } from './modules/hud';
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
initBootstrap();

onEvent('iv:core:setHealth', (value: number) => {
  SetEntityHealth(PlayerPedId(), Math.max(0, Math.min(200, Math.round(Number(value) || 0))));
});
