import { emitAll } from './events';
import { hooks } from './hooks';

/**
 * Objects/LightControl.cs + Var.lightControl (16 Lichtgruppen; true = Gruppe abgeschaltet, z. B. EMP bei Halloween).
 * Clientseitig gibt es in FiveM nur die globale Abschaltung (SetArtificialLightsState); der Client bildet die
 * Gruppen darauf ab (modules/lights.ts). Neue Spieler erhalten den Stand beim Laden des Charakters
 * (setAllLightsForPlayer, im Bestand beim Login).
 */
export const LIGHT_GROUPS = 16;
const state: boolean[] = new Array<boolean>(LIGHT_GROUPS).fill(false);

export function lightState(): readonly boolean[] {
  return state;
}
export function setAllLights(on: boolean): void {
  state.fill(on);
  emitAll('light_setAllLights', on);
}
export function setAllLightsDelayed(on: boolean, ms: number): void {
  state.fill(on);
  emitAll('light_setAllLightsDelayed', on, ms);
}
export function setSpecialLight(on: boolean, id: number): void {
  if (id < 0 || id >= LIGHT_GROUPS) return;
  state[id] = on;
  emitAll('light_setSpecialLight', id, on);
}

export function registerLights(): void {
  hooks.characterLoaded.add('lights', (p) => {
    for (let i = 0; i < LIGHT_GROUPS; i++) p.triggerEvent('light_setAllLightsForPlayer', i, state[i]);
  });
}
