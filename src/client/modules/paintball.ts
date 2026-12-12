import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** EVT-01 Client-Durchreiche (module/window/paintballLobby/index.js). */
export function initPaintball(): void {
  onEvent('paintball_lobby_join', (id: unknown) => callRemote('paintball_lobby_join', Math.trunc(Number(id))));
  onEvent('paintball_lobby_joinWithPassword', (pw: unknown) => callRemote('paintball_lobby_joinWithPassword', String(pw ?? '')));
  onEvent('paintball_lobby_menuClosed', () => callRemote('paintball_lobby_menuClosed'));
  onEvent('paintball_lobby_updateList', (json: unknown) => {
    if (windows.window === 'PaintballLobbyMenu') callComponent('PaintballLobbyMenu', 'updateLobbies', [String(json)], true);
  });
  onEvent('paintball_lobby_create', (arenaId: unknown, password: unknown, maxPlayers: unknown, primary: unknown, secondary: unknown, pot: unknown, minutes: unknown) => {
    if ([arenaId, maxPlayers, minutes, pot].some((v) => v === undefined || v === null || Number.isNaN(Number(v)))) return;
    if (!primary || typeof primary !== 'string' || !secondary || typeof secondary !== 'string') return;
    callRemote('paintball_lobby_create', Math.trunc(Number(arenaId)), String(password ?? ''), Math.trunc(Number(maxPlayers)), primary, secondary, Number(pot) || 0, Math.trunc(Number(minutes)));
  });
}
