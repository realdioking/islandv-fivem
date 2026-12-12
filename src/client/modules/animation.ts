import { callRemote, onEvent } from '../core/events';
import { ANIM_BLEND_IN, ANIM_BLEND_OUT } from './world-rules';
import { callComponent } from '../core/nui';
import { localPlayer } from '../core/player-state';
import { delay, loadAnimDict, pedOfServerId } from '../core/util';

/**
 * Client-Seite des Animationskerns (CharacterHandler.playAnimation/stopAnimation) und Teile aus
 * module/player/index.js (player_freeze, Client:StopAnim*, Client:SyncStopAnim*, player_refresh).
 * PLY-04: Brücke des Animationsfensters (module/window/animation/index.js), Slot-Namen für das N-Menü und
 * Laufstile anderer Spieler (Bestand: jedes Frame für alle Spieler, A-07 – hier State-Bag-Handler und Einstreamen).
 */
const WEAPON_UNARMED = 0xa2719263;

const parsed = (v: unknown): unknown => {
  if (typeof v !== 'string') return v ?? [];
  try {
    return JSON.parse(v);
  } catch {
    return [];
  }
};
let animationList: unknown = [];
let keybinds: { displayName: string; keybind: number }[] = [];
let walkingList: unknown = [];
export const EMPTY_SLOT_TEXT = 'Keine Animation gespeichert';
/** Slot-Namen 1–9 für das N-Menü (Bestand: Shared Data anim{i}DisplayName) */
export function slotTitles(): string[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
    const name = keybinds.find((k) => Number(k.keybind) === i)?.displayName?.trim();
    return name ? name : EMPTY_SLOT_TEXT;
  });
}
export function setKeybindsForTests(data: string): void {
  keybinds = parsed(data) as typeof keybinds;
}

/** Laufstil eines Peds nach State Bag „walkingStyle“ */
async function applyWalkingStyle(ped: number, style: unknown): Promise<void> {
  if (!ped || !DoesEntityExist(ped)) return;
  if (typeof style !== 'string' || style === '') return;
  if (style === 'none') {
    ResetPedMovementClipset(ped, 0.0);
    return;
  }
  RequestAnimSet(style);
  for (let i = 0; i < 200 && !HasAnimSetLoaded(style); i++) await delay(10);
  if (HasAnimSetLoaded(style)) SetPedMovementClipset(ped, style, 1.0);
}

export function initAnimation(): void {
  // Animationsfenster (Animation.vue)
  onEvent('animation_sendData', (anims: unknown, slots: unknown, walks: unknown) => {
    animationList = parsed(anims);
    keybinds = parsed(slots) as typeof keybinds;
    walkingList = parsed(walks);
  });
  onEvent('animation_updateKeybinds', (slots: unknown) => (keybinds = parsed(slots) as typeof keybinds));
  onEvent('animation_request', () => callComponent('Animation', 'setAnimationList', [animationList, keybinds, walkingList], true));
  onEvent('animation_playAnim', (dict: string, name: string, flag: number) => callRemote('animation_playAnim', String(dict), String(name), Number(flag)));
  onEvent('animation_bindkey', (key: number, animId: number) => callRemote('animation_bindkey', Number(key), Number(animId)));

  // Laufstile: bei Änderung (auch der eigene – gespeicherter Laufstil nach Login/Ausnüchtern) und beim Einstreamen
  AddStateBagChangeHandler('walkingStyle', '', (bagName: string, _key: string, value: unknown) => {
    const pl = GetPlayerFromStateBagName(bagName);
    if (pl === 0 || pl === -1) return;
    if (pl === PlayerId() && localPlayer.drunk && value !== 'move_m@drunk@verydrunk') return;
    void applyWalkingStyle(GetPlayerPed(pl), value);
  });
  const appliedPed = new Map<number, number>();
  setInterval(() => {
    const seen = new Set<number>();
    for (const pl of GetActivePlayers() as number[]) {
      if (pl === PlayerId()) continue;
      const id = GetPlayerServerId(pl);
      seen.add(id);
      const ped = GetPlayerPed(pl);
      if (appliedPed.get(id) === ped) continue;
      appliedPed.set(id, ped);
      void applyWalkingStyle(ped, Player(id).state.walkingStyle);
    }
    for (const id of appliedPed.keys()) if (!seen.has(id)) appliedPed.delete(id);
  }, 1000);

  // RAGE player.PlayAnimation(dict, name, flag) + SetPlayerCurrentWeapon(Unarmed)
  // optionaler 5. Wert: weicheres Einblenden (z. B. Farming 1.5); begrenzt auf 0.5–8
  onEvent('iv:anim:play', async (dict: string, name: string, flag: number, unarmed: boolean, blendIn?: number) => {
    const ped = PlayerPedId();
    if (unarmed) SetCurrentPedWeapon(ped, WEAPON_UNARMED, true);
    if (!(await loadAnimDict(String(dict)))) return;
    const blend = Number.isFinite(Number(blendIn)) && blendIn !== undefined ? Math.max(0.5, Math.min(8, Number(blendIn))) : ANIM_BLEND_IN;
    TaskPlayAnim(ped, String(dict), String(name), blend, ANIM_BLEND_OUT, -1, Number(flag) || 0, 0, false, false, false);
    RemoveAnimDict(String(dict));
  });

  onEvent('player_freeze', (freeze: boolean) => (localPlayer.freeze = Boolean(freeze)));
  // BUG-09: freeze_set (Login, Creator, Friseur) hatte im Bestand keinen Empfänger – gleiche Wirkung wie player_freeze
  onEvent('freeze_set', (freeze: boolean) => (localPlayer.freeze = Boolean(freeze)));

  onEvent('Client:StopAnim', (dict: string | null, name: string | null) => {
    if (dict && name) StopAnimTask(PlayerPedId(), dict, name, 3.0);
  });
  onEvent('Client:StopAnimInstant', () => ClearPedTasksImmediately(PlayerPedId()));
  // Abbruch durch den Spieler: langsam ausblenden (Blend 1.0 statt 3.0/sofort), danach Reste weich beenden
  onEvent('Client:StopAnimSmooth', (dict: string | null, name: string | null) => {
    const ped = PlayerPedId();
    if (dict && name && IsEntityPlayingAnim(ped, dict, name, 3)) {
      StopAnimTask(ped, dict, name, 1.0);
      setTimeout(() => ClearPedSecondaryTask(PlayerPedId()), 600);
    } else ClearPedTasks(ped);
  });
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
