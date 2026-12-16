import { onEvent } from '../core/events';
import { callComponent } from '../core/nui';
import { UPDATE_NOTICE_KEY } from '../../shared/update-notice';

/**
 * UPDATEHUD 16.12.2026 – Update-Hinweis des Testservers (Server devtools/update-notice.ts) ans HUD
 * (ui/src/components/hud/UpdateNotice.vue). Kein Tick: Änderungen kommen über den GlobalState-Handler, den Anfangsstand
 * schickt der Client, sobald die Oberfläche geladen ist. Auf dem Live-Server setzt der Server den Schlüssel nie.
 */
export const UPDATE_NOTICE_HUD = 'UpdateNotice';

function send(value: unknown): void {
  callComponent(UPDATE_NOTICE_HUD, 'setData', [JSON.stringify(value ?? null)], true);
}

export function initUpdateNotice(): void {
  AddStateBagChangeHandler(UPDATE_NOTICE_KEY, 'global', (_bag: string, _key: string, value: unknown) => send(value));
  onEvent('iv:nui:ready', () => send(GlobalState[UPDATE_NOTICE_KEY]));
}
