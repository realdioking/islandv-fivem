import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * UI-01 NativeUI-Brücke – Portierung von IslandV-Client/module/window/nativeUI/index.js.
 * Der Server schickt Menüdaten (nativeUI_sendData), die NUI-Komponente NativeUI.vue meldet Auswahl per
 * mp.trigger → NUI-Callback zurück. Weitergeleitet wird wie im Bestand an das Server-Event mit dem Namen
 * des Menüeintrags; der Server nimmt nur registrierte Events mit geprüften Argumenten an (core/events.ts).
 * Verbesserung: Daten gehen als Argument statt per String-Verkettung in browser.execute (dort brach ein
 * Hochkomma in den Daten das Skript).
 */
// 12.12.2026: rental_menu (Mietwagen/Firmenverleih, Token wird serverseitig gegen die Menüsitzung geprüft)
const PREFIXED = ['fraction_buy_item', 'item_seller_sell_item', 'dealer_sell_item', 'rental_menu'] as const;

export function initNativeUi(): void {
  onEvent('nativeUI_sendData', (data: string) => callComponent('NativeUI', 'setData', [String(data ?? '')]));

  onEvent('nativeUI_command', (cmd: string) => {
    if (!cmd) return;
    const text = String(cmd);
    for (const name of PREFIXED) {
      if (text.startsWith(name + '|')) return callRemote(name, text.substring(name.length + 1));
    }
    callRemote(text);
  });

  onEvent('nativeUI_command_extra', (cmd: string, id: unknown) => callRemote(String(cmd), id));

  // Bestand: Konsolen-Log der Klicks (F8-Konsole)
  onEvent('nativeUI_debug_click', (source: string, name: string) => console.log(`[NativeUI] CEF ${source} fired, function="${name ?? ''}"`));
}
