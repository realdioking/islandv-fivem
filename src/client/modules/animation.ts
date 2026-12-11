import { onEvent } from '../core/events';
import { localPlayer } from '../core/player-state';
import { loadAnimDict, pedOfServerId } from '../core/util';

/**
 * Client-Seite des Animationskerns (CharacterHandler.playAnimation/stopAnimation) und Teile aus
 * module/player/index.js (player_freeze, Client:StopAnim*, Client:SyncStopAnim*, player_refresh).
 * Animationsmenü, Laufstile und Tragen folgen mit PLY-04.
 */
const WEAPON_UNARMED = 0xa2719263;

export function initAnimation(): void {
  // RAGE player.PlayAnimation(dict, name, flag) + SetPlayerCurrentWeapon(Unarmed)
  onEvent('iv:anim:play', async (dict: string, name: string, flag: number, unarmed: boolean) => {
    const ped = PlayerPedId();
    if (unarmed) SetCurrentPedWeapon(ped, WEAPON_UNARMED, true);
    if (!(await loadAnimDict(String(dict)))) return;
    TaskPlayAnim(ped, String(dict), String(name), 8.0, -8.0, -1, Number(flag) || 0, 0, false, false, false);
    RemoveAnimDict(String(dict));
  });

  onEvent('player_freeze', (freeze: boolean) => (localPlayer.freeze = Boolean(freeze)));

  onEvent('Client:StopAnim', (dict: string | null, name: string | null) => {
    if (dict && name) StopAnimTask(PlayerPedId(), dict, name, 3.0);
  });
  onEvent('Client:StopAnimInstant', () => ClearPedTasksImmediately(PlayerPedId()));
  onEvent('Client:SyncStopAnim', (id: number) => {
    if (Number(id) === GetPlayerServerId(PlayerId())) return;
    const ped = pedOfServerId(id);
    if (ped) ClearPedTasks(ped);
  });
  onEvent('Client:SyncStopAnimInstant', (id: number) => {
    const ped = pedOfServerId(id);
    if (ped) ClearPedTasksImmediately(ped);
  });

  // P – Spieler neu laden (Bestand: Abgleich über player.name)
  onEvent('player_refresh', (id: number) => {
    const ped = pedOfServerId(id);
    if (!ped) return;
    SetEntityAlpha(ped, 255, false);
    SetStreaming(true);
    if (Number(id) === GetPlayerServerId(PlayerId())) {
      setTimeout(() => SetPedToRagdoll(PlayerPedId(), 3000, 3000, 0, true, true, true), 150);
    }
  });
}
