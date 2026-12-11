import { onEvent } from './core/events';
import { windows } from './core/nui';
import { initBootstrap } from './modules/bootstrap';
import { initCam } from './modules/cam';
import { initCharSelect } from './modules/charselect';
import { initLogin } from './modules/login';
import { initPlayerBasic } from './modules/player-basic';

/** Einstieg des Client-Skripts. Systemmodule werden in Phase 3 welleweise ergänzt. */
windows.init();
initPlayerBasic();
initCam();
initLogin();
initCharSelect();
initBootstrap();

onEvent('iv:core:setHealth', (value: number) => {
  SetEntityHealth(PlayerPedId(), Math.max(0, Math.min(200, Math.round(Number(value) || 0))));
});
