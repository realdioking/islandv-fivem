import { callRemote, onEvent } from '../core/events';

/** WRL Häuser: Fenster-Aktionen an den Server, Interior-IPL laden */
export function initHousing(): void {
  // WRL-01 Häuser (window/house/index.js)
  for (const name of [
    'house_changelock', 'house_enter', 'basement_enter', 'house_updateBasement', 'house_updateGarage', 'house_showGarage',
    'house_unrent', 'house_setRent', 'house_kickrenter', 'house_takeRent', 'house_buyHouse', 'house_buyBase', 'house_rent',
  ] as const) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  // WRL-02 Lagerhallen (window/storage/index.js)
  for (const name of ['storage_changelock', 'storage_enter', 'storage_buyStorage', 'storage_upgradeStorage'] as const) {
    onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  }
  // Makler/Export (window/broker/index.js)
  for (const name of ['broker_accept', 'broker_request', 'broker_sellState', 'broker_accept_first', 'broker_accept_second', 'broker_acceptHouseState'] as const) {
    onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  }
  onEvent('house_setIPL', (ipl: string) => {
    if (typeof ipl === 'string' && ipl !== '') RequestIpl(ipl);
  });
}
