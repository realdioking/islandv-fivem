import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * 13.12.2026 – Ingame-Testcheckliste (/checkliste, nur Testserver; Server devtools/checklist.ts).
 * Aktionen der Oberfläche gehen unverändert an den Server (Prüfung dort); Stand und Live-Änderungen anderer Tester
 * erreichen das Fenster nur, solange es offen ist.
 */
export const CHECKLIST_WINDOW = 'TestChecklist';
/** CHECKAUTO 14.12.2026: HUD-Liste der angepinnten Punkte (ui/src/components/hud/ChecklistPins.vue) */
export const CHECKLIST_PINS_HUD = 'ChecklistPins';

export function initChecklist(): void {
  // Gesamtprüfung 13.12.2026: checklist_opened – das Fenster bestätigt das Öffnen (erst dann Live-Änderungen vom Server)
  // CHECKAUTO 14.12.2026: checklist_run (Befehl ausführen), checklist_pin (anpinnen/lösen) – Prüfung nur auf dem Server
  for (const name of ['checklist_set', 'checklist_refresh', 'checklist_close', 'checklist_opened', 'checklist_run', 'checklist_pin']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('checklist_setData', (data: string) => windows.window === CHECKLIST_WINDOW && callComponent(CHECKLIST_WINDOW, 'setData', [String(data)]));
  onEvent('checklist_update', (entry: string) => windows.window === CHECKLIST_WINDOW && callComponent(CHECKLIST_WINDOW, 'applyUpdate', [String(entry)]));
  // CHECKAUTO 14.12.2026: automatisch erkannter Punkt (nur an offenes Fenster); Pins ans HUD (immer) und ans offene Fenster
  onEvent('checklist_auto', (entry: string) => windows.window === CHECKLIST_WINDOW && callComponent(CHECKLIST_WINDOW, 'applyAuto', [String(entry)]));
  onEvent('checklist_pins', (list: string) => {
    callComponent(CHECKLIST_PINS_HUD, 'setData', [String(list)], true);
    if (windows.window === CHECKLIST_WINDOW) callComponent(CHECKLIST_WINDOW, 'setPins', [String(list)]);
  });
}
