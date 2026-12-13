import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * 13.12.2026 – Ingame-Testcheckliste (/checkliste, nur Testserver; Server devtools/checklist.ts).
 * Aktionen der Oberfläche gehen unverändert an den Server (Prüfung dort); Stand und Live-Änderungen anderer Tester
 * erreichen das Fenster nur, solange es offen ist.
 */
export const CHECKLIST_WINDOW = 'TestChecklist';

export function initChecklist(): void {
  // Gesamtprüfung 13.12.2026: checklist_opened – das Fenster bestätigt das Öffnen (erst dann Live-Änderungen vom Server)
  for (const name of ['checklist_set', 'checklist_refresh', 'checklist_close', 'checklist_opened']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('checklist_setData', (data: string) => windows.window === CHECKLIST_WINDOW && callComponent(CHECKLIST_WINDOW, 'setData', [String(data)]));
  onEvent('checklist_update', (entry: string) => windows.window === CHECKLIST_WINDOW && callComponent(CHECKLIST_WINDOW, 'applyUpdate', [String(entry)]));
}
