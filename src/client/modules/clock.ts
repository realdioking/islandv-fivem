import { onEvent } from '../core/events';
import { localPlayer as player } from '../core/player-state';

/**
 * WRL-04 clientseitig (Bestand player/index.js „render“): Uhrzeit (Server, Halloween 23:00), Wetter festhalten,
 * Cayo-Perico-Insel und Inselkarte ab x > 2917 / y < -3747 einblenden.
 */
let baseSecond = -1;
let baseTimer = 0;

export function initClock(): void {
  onEvent('iv:clock', (sec: number) => {
    baseSecond = Number(sec) || 0;
    baseTimer = GetGameTimer();
  });

  setInterval(() => {
    if (player.event === 'halloween') {
      NetworkOverrideClockTime(23, 0, 0);
    } else if (baseSecond >= 0) {
      const s = Math.floor(baseSecond + (GetGameTimer() - baseTimer) / 1000) % 86_400;
      NetworkOverrideClockTime(Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60);
    }
    if (player.weather) SetOverrideWeather(player.weather);

    const [x, y] = GetEntityCoords(PlayerPedId(), false);
    const island = x > 2917 && y < -3747;
    if (island !== player.showIsland) {
      player.showIsland = island;
      SetIslandHopperEnabled('HeistIsland', island);
      SetToggleMinimapHeistIsland(island);
    }
  }, 1000);
}
