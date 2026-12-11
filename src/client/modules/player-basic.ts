import { onEvent } from '../core/events';

/**
 * Erste Teile von IslandV-Client/module/player/index.js, die der Login-/Spawnablauf braucht.
 * Der Rest folgt mit dem PLAYER-System.
 */
export const clientState = {
  weather: 'EXTRASUNNY',
};

export function initPlayerBasic(): void {
  onEvent('player_freezePosition', () => FreezeEntityPosition(PlayerPedId(), true));
  onEvent('player_unfreezePosition', () => FreezeEntityPosition(PlayerPedId(), false));
  // Bestand speichert das Wetter nur; angewendet wird es vom Wetter-/Zeitsystem.
  onEvent('player_weather', (w: string) => {
    clientState.weather = String(w);
  });
}
