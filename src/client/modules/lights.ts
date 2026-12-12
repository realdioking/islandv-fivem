import { onEvent } from '../core/events';

/**
 * module/lightcontrol/index.js. RAGE schaltete 17 Lichtgruppen einzeln (graphics.setLightsState); FiveM kennt nur
 * die globale Abschaltung. Abgebildet: Stromausfall, sobald mehr als die Hälfte der Gruppen aus ist – so läuft
 * auch die gestaffelte Abschaltung vor dem Neustart (light_setAllLightsDelayed) mit spürbarer Verzögerung ab.
 */
const GROUPS = 17;
const off: boolean[] = new Array<boolean>(GROUPS).fill(false);
let delayTimer: ReturnType<typeof setInterval> | undefined;

function apply(): void {
  SetArtificialLightsState(off.filter(Boolean).length > GROUPS / 2);
}
function set(id: number, state: boolean): void {
  if (id < 0 || id >= GROUPS) return;
  off[id] = state;
  apply();
}

export function initLights(): void {
  onEvent('light_setAllLightsForPlayer', (id: unknown, state: unknown) => set(Number(id), Boolean(state)));
  onEvent('light_setAllLights', (state: unknown) => {
    if (delayTimer) clearInterval(delayTimer);
    delayTimer = undefined;
    off.fill(Boolean(state));
    apply();
  });
  onEvent('light_setAllLightsDelayed', (state: unknown, ms: unknown) => {
    if (delayTimer) clearInterval(delayTimer);
    let id = 0;
    delayTimer = setInterval(() => {
      set(id, Boolean(state));
      if (id >= GROUPS - 1) {
        if (delayTimer) clearInterval(delayTimer);
        delayTimer = undefined;
      } else id++;
    }, Math.max(100, Number(ms) || 1000));
  });
  onEvent('light_setSpecialLight', (id: unknown, state: unknown) => set(Number(id), Boolean(state)));
}
