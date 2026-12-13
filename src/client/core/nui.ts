import { NUI_TRIGGER_CALLBACK, type NuiMessage, type NuiTriggerPayload } from '../../shared/nui-protocol';
import { WALK_WINDOW_NAMES } from '../../shared/walk-windows.js';
import { callLocal, onEvent } from './events';

/**
 * NUI-Brücke und Fenstermanager – Portierung von IslandV-Client/module/window/window.js.
 * Verhalten 1:1: immer nur ein Fenster, Deathscreen und PaymentSelection dürfen ein offenes Fenster ersetzen,
 * HUD-Elemente beliebig viele, Login erzwingt den Mauszeiger.
 */
export function sendNui(msg: NuiMessage): void {
  SendNuiMessage(JSON.stringify(msg));
}
export function callComponent(target: string, method: string, args: unknown[] = [], optional = false): void {
  sendNui({ type: 'call', target, method, args, optional });
}

/** Ersatz für mp.gui.cursor.show(a, b). */
/** components.<target>.$refs.<refs…>.<method>(…), sonst components.<target>.<fallbackMethod>(…) */
export function callSubComponent(target: string, refs: string[], method: string, fallbackMethod: string, args: unknown[] = []): void {
  sendNui({ type: 'call', target, method, args, optional: true, refs, fallbackMethod });
}

/**
 * Fenster, mit denen man weiterlaufen kann (Betreiberwunsch 12.12.2026): Handy, Tablet, Funk, Animationen. Solange dort kein
 * Textfeld aktiv ist, kommen Tastatureingaben weiter im Spiel an (SetNuiFocusKeepInput); Kamera, Angriff, Waffenrad
 * und Pausenmenü bleiben gesperrt, damit Maus und ESC nur das Fenster bedienen.
 * Liste seit 13.12.2026 gemeinsam mit der UI (shared/walk-windows.js), damit Window.vue nicht abweichend festsetzt.
 */
export const WALK_WINDOWS: ReadonlySet<string> = new Set(WALK_WINDOW_NAMES);
let cursorVisible = false;
/** Abfrage des GTA-Pausenmenüs (ESC) für das Ausblenden der Oberfläche */
export const PAUSE_CHECK_MS = 150;
let uiHiddenForPause = false;
let textFocus = false;
let keepInput = false;
/** Spielsteuerung, die bei offenem Fenster + Laufen gesperrt bleibt (Kamera, Angriff/Zielen, Nahkampf, Waffenrad/-wechsel, Pause) */
export const WALK_BLOCKED_CONTROLS = [1, 2, 24, 25, 37, 140, 141, 142, 257, 263, 14, 15, 16, 17, 99, 100, 115, 116, 199, 200, 245];

/** Kommen Tasten trotz NUI-Fokus im Spiel an? (dann löst die F6-Tastenbelegung selbst aus) */
export const gameReceivesKeys = (): boolean => keepInput || !cursorVisible;

export function walkInputAllowed(window: string, cursor: boolean, typing: boolean): boolean {
  return cursor && !typing && WALK_WINDOWS.has(window);
}
function applyFocus(): void {
  SetNuiFocus(cursorVisible, cursorVisible);
  keepInput = walkInputAllowed(windows.window, cursorVisible, textFocus);
  SetNuiFocusKeepInput(keepInput);
}
export function setCursor(visible: boolean): void {
  cursorVisible = visible;
  if (!visible) textFocus = false;
  applyFocus();
}
/** Fokus des Fenstermanagers neu setzen (Audit 12.12.2026: X/N-Menü setzt den NUI-Fokus direkt und gibt ihn so zurück) */
export function reapplyFocus(): void {
  applyFocus();
}
/** true, solange ein Fenster offen ist und das Spiel trotzdem Tastatureingaben bekommt */
export function walkingWithWindow(): boolean {
  return keepInput;
}

/**
 * Fenster, die der Server erzwingt und die ein offenes Fenster ersetzen (Bestand: nur Deathscreen).
 * CreateChar: Neuerstellung per Team-Befehl/Support-Laptop – sonst blieb der Spieler mit offenem Laptop/Handy
 * ohne Creator im Creator-Raum hängen.
 */
const REPLACING_WINDOWS = new Set(['Deathscreen', 'CreateChar']);

class WindowManager {
  /** Name des offenen Fensters ("" = keins) – entspricht windows.window im Bestand. */
  window = '';
  progressbar = false;
  /** F6 – Mauszeiger-Umschaltung (windows.mouse im Bestand) */
  mouse = false;
  /** windows.val (vom X-/N-Menü gesetzt) */
  val = false;
  extra: unknown = -1;
  /** Schließt ein Tasten-Fenster samt Stopp-Event (Handy-/Laptop-Animation); setzt modules/keybinds.ts */
  closeToggle: ((name: string) => boolean) | null = null;

  init(): void {
    RegisterNuiCallback(NUI_TRIGGER_CALLBACK, (data: NuiTriggerPayload, cb: (r: unknown) => void) => {
      cb({ ok: true });
      if (data && typeof data.name === 'string') callLocal(data.name, ...(Array.isArray(data.args) ? data.args : []));
    });

    onEvent('window_show', (name: string, args?: string) => {
      if (this.window !== '' && REPLACING_WINDOWS.has(name)) {
        if (!this.closeToggle?.(this.window)) this.closeWindow(this.window);
      }
      if (this.window !== '' && name === 'PaymentSelection') {
        this.closeWindow(this.window);
        setTimeout(() => {
          this.showWindow(name, args);
          this.window = name;
        }, 100);
        return;
      }
      if (this.window !== '') return;
      this.showWindow(name, args);
      this.window = name;
      if (name === 'Login') {
        setCursor(true);
        [0, 100, 300, 500, 800, 1200, 2000].forEach((ms) => setTimeout(() => this.window === 'Login' && setCursor(true), ms));
      }
    });
    onEvent('window_showExtra', (name: string, args: unknown) => {
      if (this.window !== '') return;
      this.extra = args;
      this.window = name;
      this.showWindow(name);
    });
    onEvent('window_close', (name?: string) => {
      if (!this.window) return;
      this.closeWindow(name);
    });
    onEvent('window_close_other', (name?: string) => {
      if (!this.window || this.window === 'Deathscreen') return;
      this.closeWindow(name);
    });
    onEvent('window_force', (name?: string) => {
      if (!this.window) return;
      this.forceCloseWindow(name);
    });
    onEvent('hud_show', (name: string, args?: unknown) => {
      this.showHud(name, args);
      if (name === 'Progressbar') this.progressbar = true;
      if (name === 'CivildutyName' || name === 'CivildutyLeave') this.window = name;
    });
    onEvent('hud_close', (name: string) => {
      callComponent('Hud', 'remove', [name]);
      if (name === 'Progressbar') this.progressbar = false;
      if (name === 'CivildutyName' || name === 'CivildutyLeave') this.window = '';
      if (name === 'Chat') callLocal('chat_value', false);
    });
    // Bestand module/player/index.js:174 (player_characterReady): nach dem Spawn hängenden Mauszeiger ausblenden, wenn
    // kein Fenster offen ist. Die EnableControlAction-Aufrufe des Bestands entfallen (FiveM sperrt nur je Frame, controls.ts).
    onEvent('player_characterReady', () => {
      if (!this.window) setCursor(false);
    });
    onEvent('hud_allow_windows', () => {
      this.progressbar = false;
    });
    onEvent('hud_disallow_windows', () => {
      this.progressbar = true;
    });
    // Phase 4 Design Neu/Alt (Server ui/theme.ts → ui/src/main.js uiTheme)
    onEvent('ui_setTheme', (theme: string, preference: string) => callComponent('uiTheme', 'set', [String(theme), String(preference)], true));
    // GTA-Pausenmenü offen: ganze Oberfläche (Fenster, HUD, Island) ausblenden, beim Schließen wieder zeigen
    setInterval(() => {
      const paused = IsPauseMenuActive();
      if (paused === uiHiddenForPause) return;
      uiHiddenForPause = paused;
      sendNui({ type: 'visibility', visible: !paused });
    }, PAUSE_CHECK_MS);
    onEvent('mouse_set', (value: boolean) => setCursor(!!value));
    // Audit 12.12.2026: Server sendet mouse_enable (ATM, Fremdinventar, Servicepunkte) – Gegenstück zu mouse_disable
    onEvent('mouse_enable', () => setCursor(true));
    // Oberfläche meldet, ob ein Textfeld den Fokus hat (ui/src/main.js) – dann keine Spieleingaben (kein Laufen beim Tippen)
    onEvent('ui_textFocus', (value: unknown) => {
      if (textFocus === !!value) return;
      textFocus = !!value;
      if (cursorVisible) applyFocus();
    });
    setTick(() => {
      if (!keepInput) return;
      // Fenster ohne Cursor-Wechsel geschlossen (z. B. vom Server ersetzt) → Laufen wieder beenden
      if (!WALK_WINDOWS.has(windows.window)) {
        applyFocus();
        return;
      }
      for (const c of WALK_BLOCKED_CONTROLS) DisableControlAction(0, c, true);
    });
    // Server schickt mouse_disable nach Creator, Studio, Tod und Spawn – hatte im Bestand keinen Empfänger
    onEvent('mouse_disable', () => setCursor(false));
    onEvent('radar_set', (value: boolean) => DisplayRadar(!!value));
    // BUG-09: radar_enable/disable (Login, Creator, Friseur) hatten im Bestand keinen Empfänger
    onEvent('radar_enable', () => DisplayRadar(true));
    onEvent('radar_disable', () => DisplayRadar(false));
  }

  showWindow(name: string, args?: string): void {
    callComponent('Windows', 'show', args && args.length > 0 ? [name, args] : [name]);
  }

  closeWindow(name?: string): void {
    if (!this.window) return;
    const check = typeof name === 'string' ? name : this.window;
    const dismiss = typeof name === 'string' && name !== '' ? name : this.window;
    if (this.window === check || this.window.toLowerCase() === check.toLowerCase()) {
      // Audit 12.12.2026: Handy/Laptop/Funk/Inventar samt Cursor und Stopp-Event (press_fX_stop) schließen
      if (this.closeToggle?.(this.window)) return;
      this.window = '';
      callComponent(dismiss, 'dismiss', [], true);
    }
  }

  forceCloseWindow(name?: string): void {
    if (!this.window) return;
    const matches = typeof name === 'string' ? this.window === name || this.window.toLowerCase() === name.toLowerCase() : true;
    if (matches) {
      // Audit 12.12.2026: wie closeWindow – Tasten-Fenster mit Cursor und Stopp-Event schließen
      if (this.closeToggle?.(this.window)) return;
      callComponent(this.window, 'dismiss', [], true);
      this.window = '';
    }
  }

  /** Nach Revive: Deathscreen-State sofort leeren. */
  clearDeathscreenSync(): void {
    if (this.window === 'Deathscreen') {
      callComponent('Deathscreen', 'dismiss', [], true);
      this.window = '';
    }
  }

  showHud(name: string, args?: unknown): void {
    // Bestand übergab args als String; Escaping ist mit strukturierten Nachrichten nicht mehr nötig.
    callComponent('Hud', 'show', args != null && String(args).length > 0 ? [name, String(args)] : [name]);
  }
}

export const windows = new WindowManager();
