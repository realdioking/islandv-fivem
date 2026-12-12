import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/** ECO-08 Client-Durchreiche (module/window/roulette/index.js, slots/index.js); Debug-Chatzeile „Amount:“ nicht übernommen. */
export function initCasino(): void {
  onEvent('roulette_setBet', (field: unknown, bet: unknown) => callRemote('roulette_setBet', Math.trunc(Number(field)), Math.trunc(Number(bet))));
  onEvent('roulette_close', () => callRemote('roulette_close'));
  onEvent('slots_start', (bet: unknown) => callRemote('slots_start', Math.trunc(Number(bet))));
  onEvent('roulette_stopBet', () => callComponent('Roulette', 'stopBet'));
  onEvent('roulette_allowBet', () => callComponent('Roulette', 'allowBet'));
  onEvent('roulette_reset', () => callComponent('Roulette', 'reset'));
  onEvent('roulette_setResult', (v: unknown) => callComponent('Roulette', 'setResult', [Math.trunc(Number(v))]));
  onEvent('roulette_setCurrentToken', (v: unknown) => callComponent('Roulette', 'setCurrentToken', [Math.trunc(Number(v))]));
  onEvent('slots_rejected', () => callComponent('Slots', 'cancel', []));
  onEvent('slots_setresult', (a: unknown, b: unknown, c: unknown, win: unknown) => callComponent('Slots', 'result', [Number(a), Number(b), Number(c), Number(win)]));
}
