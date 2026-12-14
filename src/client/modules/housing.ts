import { callRemote, onEvent } from '../core/events';
import { requestIpl } from '../core/ipls';
import { callComponent } from '../core/nui';
import { initHouseViewing } from './house-viewing';

/** WRL Häuser: Fenster-Aktionen an den Server, Interior-IPL laden */
export function initHousing(): void {
  // WRL-01 Häuser (window/house/index.js)
  for (const name of [
    'house_changelock', 'house_enter', 'basement_enter', 'house_updateBasement', 'house_updateGarage', 'house_showGarage',
    'house_unrent', 'house_setRent', 'house_kickrenter', 'house_takeRent', 'house_buyHouse', 'house_buyBase', 'house_rent',
  ] as const) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  // 13.12.2026 Kredite: finanzierter Hauskauf (Haus, Anzahlung %, Laufzeit Paydays) – Server prüft und rechnet
  onEvent('house_buyHouseFinanced', (houseID: number, downPercent: number, term: number) =>
    callRemote('house_buyHouseFinanced', Number(houseID), Number(downPercent), Number(term)));
  // WRL-02 Lagerhallen (window/storage/index.js)
  for (const name of ['storage_changelock', 'storage_enter', 'storage_buyStorage', 'storage_upgradeStorage'] as const) {
    onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  }
  // Makler/Export (window/broker/index.js)
  for (const name of ['broker_accept', 'broker_request', 'broker_sellState', 'broker_accept_first', 'broker_accept_second', 'broker_acceptHouseState'] as const) {
    onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  }
  // WRL-06 Boombox, Lifeinvader, Taxi, Hochzeit (window/boombox, lifeinvader, taxi, wedding)
  for (const name of ['boombox_leftSender', 'boombox_rightSender', 'boombox_pause', 'boombox_play', 'lifeinvader_sendText', 'taxi_exitJob', 'wedding_send'] as const) {
    onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  }
  // Eingabefelder liefern Text – wie RAGE (double-Parameter) als Zahl senden
  onEvent('taxi_joinJob', (driveTo: unknown, driveKM: unknown) => callRemote('taxi_joinJob', Number(driveTo), Number(driveKM)));
  // 13.12.2026 Taxameter (server/world/taxi-meter.ts): Anzeige für Fahrer und Fahrgast, Werte nur bei Änderung vom Server
  onEvent('taxi_meter_update', (payload: string) => callComponent('Taximeter', 'setData', [String(payload)], true));
  onEvent('taxi_meter_hide', () => callComponent('Taximeter', 'setInvisible', [], true));
  // 13.12.2026 (OPEN-W4): fünfter Wert = Lautstärke 0–100
  onEvent('boombox_sendData', (name: string, genre: string, image: string, active: boolean, volume?: number) =>
    callComponent('Boombox', 'setData', [String(name), String(genre), String(image), Boolean(active), Number(volume) || 0]));
  onEvent('house_setIPL', (ipl: string) => {
    if (typeof ipl === 'string' && ipl !== '') requestIpl(ipl, 'housing');
  });
  // HOME2 14.12.2026 Hausbesichtigung: Fenster-Knöpfe „Besichtigen“/„Verlassen“ an den Server, Countdown-Anzeige
  onEvent('house_view', (houseID: unknown) => callRemote('house_view', Number(houseID)));
  onEvent('house_viewing_leave', () => callRemote('house_viewing_leave'));
  initHouseViewing();
}
