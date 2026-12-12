import { callRemote, onEvent } from '../core/events';

/**
 * ECO-05 Client-Durchreiche (module/window/business, businessControl, fractionbank, shop). Beträge aus Eingabefeldern
 * kommen als Text – wie RAGE (double) als Zahl senden. fractionbank_* fehlte bisher ebenfalls.
 */
export function initBusiness(): void {
  onEvent('CreateCompanyEvent_create', (name: unknown) => callRemote('CreateCompanyEvent_create', String(name)));
  for (const name of ['businessbank_withdraw', 'businessbank_deposit', 'fractionbank_withdraw', 'fractionbank_deposit'] as const) {
    onEvent(name, (amount: unknown) => callRemote(name, Number(String(amount).replace(',', '.'))));
  }
  for (const name of ['businessControl_buyFuelstation', 'businessControl_buyOil', 'businessControl_buyStore', 'businessControl_buyTattoo', 'businessControl_buyTuning', 'businessControl_buyBarber'] as const) {
    onEvent(name, (id: unknown) => callRemote(name, Math.trunc(Number(id))));
  }
  onEvent('businessControl_update', (id: unknown, b: unknown, d: unknown, e: unknown, k: unknown) =>
    callRemote('businessControl_update', Math.trunc(Number(id)), Number(b), Number(d), Number(e), Number(k)));
  onEvent('store_orderWarety', (data: unknown) => callRemote('store_orderWarety', String(data)));
  onEvent('store_setWaretyPrice', (data: unknown, shopId: unknown) => callRemote('store_setWaretyPrice', String(data), Math.trunc(Number(shopId))));
  onEvent('store_addWaretyPackage', (itemId: unknown, shopId: unknown) => callRemote('store_addWaretyPackage', Math.trunc(Number(itemId)), Math.trunc(Number(shopId))));
}
