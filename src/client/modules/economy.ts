import { callRemote, onEvent } from '../core/events';

/**
 * ECO-01/02 Client (module/window/atm, module/window/paymentSelection): Eingaben aus den Fenstern an den Server.
 * Die „…_paid“-Rückrufe des Bestands (Server → Client → Server) entfallen: der Server führt sie nach der
 * Zahlung selbst aus (SEC-39).
 */
const FORWARD = ['atm_transfer', 'atm_withdraw', 'atm_deposit', 'paymentSelection_trigger', 'shop_buy'] as const;

export function initEconomy(): void {
  for (const name of FORWARD) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
}
