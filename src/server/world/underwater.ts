import { defineSetting, onSettingChange } from '../core/server-settings';
import { UNDERWATER_MAX_SECONDS, UNDERWATER_STATE_KEY } from '../../shared/world-state';

/**
 * 15.12.2026 (Betreibermeldung „man hat kaum Ausdauer unter Wasser“): Luft unter Wasser als Einstellung. Der Wert geht
 * über GlobalState an alle Clients (client/modules/world-rules.ts → SetPedMaxTimeUnderwater) und wirkt sofort.
 */
export const S_UNDERWATER = defineSetting({
  key: 'world.underwaterSeconds',
  label: 'Luft unter Wasser (Sekunden)',
  category: 'Welt',
  type: 'int',
  default: UNDERWATER_MAX_SECONDS,
  min: 5,
  max: UNDERWATER_MAX_SECONDS,
  hint: `GTA erlaubt höchstens ${UNDERWATER_MAX_SECONDS} Sekunden`,
});

function publish(): void {
  if (typeof GlobalState === 'undefined') return; // Tests ohne FiveM-Laufzeit
  GlobalState.set(UNDERWATER_STATE_KEY, S_UNDERWATER.get(), true);
}

export function registerUnderwater(): void {
  publish();
  onSettingChange(S_UNDERWATER.spec.key, publish);
}
