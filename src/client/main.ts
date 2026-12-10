import { onEvent } from './core/events';
import { windows } from './core/nui';

/** Einstieg des Client-Skripts. Systemmodule werden in Phase 3 welleweise ergänzt. */
windows.init();

onEvent('iv:core:setHealth', (value: number) => {
  SetEntityHealth(PlayerPedId(), Math.max(0, Math.min(200, Math.round(Number(value) || 0))));
});
