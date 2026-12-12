import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * Einsteiger-Tutorial (12.12.2026, Server: character/tutorial.ts). Reine Weiterleitung:
 * - tutorial_update (Server, JSON des Schritts) → hud/Tutorial.vue setData, tutorial_hide → hide
 * - Knöpfe im Fenster (mp.trigger tutorial_action) → tutorial_next mit dem angezeigten Schritt bzw. tutorial_skip.
 * Wegpunkte setzt der Server über das vorhandene player_setwaypoint.
 */
export function initTutorial(): void {
  onEvent('tutorial_update', (payload: string) => callComponent('Tutorial', 'setData', [String(payload ?? '{}')], true));
  onEvent('tutorial_hide', () => callComponent('Tutorial', 'hide', [], true));
  onEvent('tutorial_action', (action: unknown, step: unknown) => {
    if (action === 'next') callRemote('tutorial_next', Number(step));
    else if (action === 'skip') callRemote('tutorial_skip');
  });
}
