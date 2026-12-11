import { beforeAll, describe, expect, it } from 'vitest';

/** UI-01 NativeUI-Brücke (Client) mit nachgebildeten FiveM-Client-Globals. */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const sent: unknown[][] = [];
const nui: unknown[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emitNet: (...a: unknown[]) => sent.push(a),
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
});
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await new Promise((r) => setTimeout(r, 0));
};

beforeAll(async () => (await import('../../src/client/modules/nativeui')).initNativeUi());

describe('NativeUI-Brücke (UI-01)', () => {
  it('reicht Menüdaten unverändert an NativeUI.setData (auch mit Hochkomma)', async () => {
    await fire('nativeUI_sendData', `{"title":"Dealer's Shop"}`);
    expect(nui.at(-1)).toMatchObject({ type: 'call', target: 'NativeUI', method: 'setData', args: [`{"title":"Dealer's Shop"}`] });
  });
  it('Präfix-Befehle gehen mit Daten an ihr Event, alle anderen als Eventname', async () => {
    sent.length = 0;
    await fire('nativeUI_command', 'fraction_buy_item|5|2');
    await fire('nativeUI_command', 'dealer_sell_item|7');
    await fire('nativeUI_command', 'garage_open');
    await fire('nativeUI_command', '');
    await fire('nativeUI_command_extra', 'garage_takeOut', 12);
    expect(sent).toEqual([['fraction_buy_item', '5|2'], ['dealer_sell_item', '7'], ['garage_open'], ['garage_takeOut', 12]]);
  });
});
