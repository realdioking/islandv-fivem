import { callRemote, onEvent } from '../core/events';
import { callComponent, gameReceivesKeys, windows } from '../core/nui';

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

/**
 * Tastatursteuerung (Betreibermeldung 13.12.2026 „NativeUI nicht mit Pfeiltasten steuerbar“).
 * Ursache: Im Bestand bekam das RageMP-CEF die Tastatur immer, NativeUI.vue lauschte auf keyup. In FiveM erreicht die
 * Tastatur die NUI nur mit SetNuiFocus – die meisten NativeUI-Menüs öffnet der Server aber ohne Mauszeiger
 * (Fraktion, Händler, Verkäufer, Waschstraße, Mietwagen …), dann kam keine Taste in der Oberfläche an.
 * Lösung: Solange das Menü offen ist und die Tastatur im Spiel ankommt (kein NUI-Fokus), liest ein Tick die
 * Steuerung und ruft NativeUI.vue auf. Mit Mauszeiger (NUI-Fokus) behandelt NativeUI.vue die Tasten selbst – beides
 * schließt sich über gameReceivesKeys() gegenseitig aus, keine Taste wirkt doppelt.
 * Backspace schließt bereits über die Tastenbelegung „Fenster schließen“ (keybinds.ts → Windows.keyClose).
 */
export const NATIVE_WINDOW = 'NativeUI';
/** Pfeil hoch/runter (INPUT_CELLPHONE_UP/DOWN) */
export const CONTROL_UP = 172;
export const CONTROL_DOWN = 173;
/** Enter / Ziffernblock-Enter (INPUT_FRONTEND_ACCEPT) – ohne Mausklick, damit Linksklick nichts auswählt */
export const CONTROL_ACCEPT = 201;
/** ESC (INPUT_FRONTEND_PAUSE_ALTERNATE) – schließt das Menü statt das Pausenmenü zu öffnen */
export const CONTROL_ESC = 200;
/**
 * Solange das Menü offen ist gesperrt, damit Pfeile/Enter/ESC nichts anderes auslösen: Handy-Steuerung (172–177),
 * GTA-Handy (27, Pfeil hoch), Frontend-Navigation (187–191, 194, 201, 202) und Pausenmenü (199 P, 200 ESC).
 * Pfeil links/rechts (174/175) haben im NativeUI keine Funktion – die Menüdaten kennen nur einfache Einträge
 * (title/description/function), auch der Bestand hatte keine Listen-Items –, sie werden nur gesperrt.
 */
export const NATIVE_BLOCKED_CONTROLS = [27, 172, 173, 174, 175, 176, 177, 187, 188, 189, 190, 191, 194, 199, 200, 201, 202];
/** Halten einer Pfeiltaste: erste Wiederholung nach REPEAT_DELAY_MS, danach alle REPEAT_INTERVAL_MS */
export const REPEAT_DELAY_MS = 400;
export const REPEAT_INTERVAL_MS = 90;

export interface RepeatState {
  /** Zeitpunkt der nächsten Wiederholung, 0 = Taste nicht gehalten */
  next: number;
}

/** Tastenwiederholung beim Halten: true, wenn in diesem Frame ein Schritt ausgelöst wird. */
export function repeatFires(state: RepeatState, justPressed: boolean, held: boolean, now: number): boolean {
  if (justPressed) {
    state.next = now + REPEAT_DELAY_MS;
    return true;
  }
  if (!held) {
    state.next = 0;
    return false;
  }
  if (state.next > 0 && now >= state.next) {
    state.next = now + REPEAT_INTERVAL_MS;
    return true;
  }
  return false;
}

/** true, solange ein NativeUI-Menü offen ist (Tasten anderer Module, z. B. Funk links/rechts, halten sich dann zurück) */
export function nativeMenuOpen(): boolean {
  return windows.window === NATIVE_WINDOW;
}

const upState: RepeatState = { next: 0 };
const downState: RepeatState = { next: 0 };
let tick: number | null = null;

function stopKeyTick(): void {
  if (tick === null) return;
  clearTick(tick);
  tick = null;
  upState.next = 0;
  downState.next = 0;
}

/** Ein Frame der Menüsteuerung; läuft nur, solange das Menü offen ist (Tick beendet sich selbst). */
export function nativeKeyFrame(): void {
  if (!nativeMenuOpen()) {
    stopKeyTick();
    return;
  }
  // Mit Mauszeiger liegt die Tastatur bei der Oberfläche (NativeUI.vue); im Pausenmenü wirkt keine Menütaste
  if (!gameReceivesKeys() || IsPauseMenuActive()) {
    upState.next = 0;
    downState.next = 0;
    return;
  }
  for (const c of NATIVE_BLOCKED_CONTROLS) DisableControlAction(0, c, true);
  const now = GetGameTimer();
  if (repeatFires(upState, IsDisabledControlJustPressed(0, CONTROL_UP), IsDisabledControlPressed(0, CONTROL_UP), now)) callComponent(NATIVE_WINDOW, 'up');
  if (repeatFires(downState, IsDisabledControlJustPressed(0, CONTROL_DOWN), IsDisabledControlPressed(0, CONTROL_DOWN), now)) callComponent(NATIVE_WINDOW, 'down');
  if (IsDisabledControlJustPressed(0, CONTROL_ACCEPT)) callComponent(NATIVE_WINDOW, 'sendCommand');
  // ESC wie Backspace über Windows.keyClose → NativeUI.close (Mauszeiger aus, Festsetzen aufheben, Fenster schließen)
  else if (IsDisabledControlJustPressed(0, CONTROL_ESC)) callComponent('Windows', 'keyClose', [], true);
}

function startKeyTick(): void {
  if (tick !== null) return;
  tick = setTick(nativeKeyFrame);
}

export function initNativeUi(): void {
  onEvent('nativeUI_sendData', (data: string) => callComponent('NativeUI', 'setData', [String(data ?? '')]));

  // Tick nur bei geöffnetem Menü; nativeKeyFrame prüft windows.window selbst (window_show wird ggf. verworfen)
  onEvent('window_show', (name: unknown) => {
    if (name === NATIVE_WINDOW) startKeyTick();
  });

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
