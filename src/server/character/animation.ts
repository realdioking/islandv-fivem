import type { Character } from './character';

/**
 * Kern aus Handler/Characters/CharacterHandler.cs: playAnimation, playAnimationLoop, stopAnimation,
 * stopAnimationInstant, mustStopAnimation. RAGE player.PlayAnimation wurde serverseitig synchronisiert;
 * in FiveM spielt der Client die Animation (iv:anim:play), OneSync überträgt sie an alle.
 * Das Animationsmenü, Laufstile und Tragen folgen mit PLY-04.
 */
export interface PlayAnimationOptions {
  flag?: number;
  /** ms; -1 = endlos */
  duration?: number;
  freeze?: boolean;
  progressbar?: boolean;
  ignoreitemuse?: boolean;
  keepWeapon?: boolean;
  /** GTA-Blend beim Start (Standard Client 4.0; kleiner = weicher) */
  blendIn?: number;
}

export function playAnimation(c: Character, dict: string, name: string, opts: PlayAnimationOptions = {}): void {
  const { flag = 49, duration = 3000, freeze = false, progressbar = false, ignoreitemuse = false, keepWeapon = false, blendIn } = opts;
  const p = c.player;
  if (blendIn === undefined) p.triggerEvent('iv:anim:play', dict, name, flag, !keepWeapon);
  else p.triggerEvent('iv:anim:play', dict, name, flag, !keepWeapon, blendIn);
  c.currentAnimDict = dict;
  c.currentAnimName = name;
  p.setShared('anim', true);
  c.animation = true;
  if (progressbar) {
    p.triggerEvent('progress_visible', true);
    p.triggerEvent('progress_value', duration / 1000);
  }
  if (freeze) {
    p.triggerEvent('player_itemUse', true);
    p.triggerEvent('player_freeze', freeze);
  }
  if (duration !== -1) {
    setTimeout(() => {
      p.triggerEvent('player_freeze', false);
      if (c.animation) {
        if (!ignoreitemuse) c.itemUse = false;
        stopAnimation(c);
        p.triggerEvent('player_itemUse', false);
        p.triggerEvent('progress_visible', false);
        p.setShared('anim', false);
      }
    }, duration);
  }
}

/** playAnimationLoop – wiederholt jede Sekunde, solange c.animationLoop gesetzt ist. */
export function playAnimationLoop(c: Character, dict: string, name: string, flag = 49, freeze = false): void {
  if (!c.animationLoop || !c.online) return;
  const p = c.player;
  p.setShared('anim', true);
  p.triggerEvent('iv:anim:play', dict, name, flag, true);
  c.animation = true;
  p.triggerEvent('player_freeze', freeze);
  setTimeout(() => playAnimationLoop(c, dict, name, flag, freeze), 1000);
}

export function stopAnimation(c: Character): void {
  if (!c.animation || c.itemUse) return;
  const p = c.player;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_itemUse', false);
  p.triggerEvent('Client:StopAnim', c.currentAnimDict, c.currentAnimName);
  c.animation = false;
  c.itemUse = false;
  p.triggerEvent('player_freeze', false);
  p.setShared('anim', false);
  emitNet('Client:SyncStopAnim', -1, p.id);
}

export function stopAnimationInstant(c: Character): void {
  if (!c.animation || c.itemUse) return;
  const p = c.player;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_itemUse', false);
  p.triggerEvent('Client:StopAnimInstant');
  c.animation = false;
  c.itemUse = false;
  p.triggerEvent('player_freeze', false);
  p.setShared('anim', false);
  emitNet('Client:SyncStopAnimInstant', -1, p.id);
}

/**
 * Abbruch durch den Spieler (E bei laufender Item-Nutzung): Animation weich ausblenden statt hart abschneiden.
 * Bestand nutzte hier stopAnimationInstant (ClearPedTasksImmediately) – wirkte ruckartig.
 */
export function stopAnimationSmooth(c: Character): void {
  if (!c.animation || c.itemUse) return;
  const p = c.player;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_itemUse', false);
  p.triggerEvent('Client:StopAnimSmooth', c.currentAnimDict, c.currentAnimName);
  c.animation = false;
  c.itemUse = false;
  p.triggerEvent('player_freeze', false);
  p.setShared('anim', false);
  emitNet('Client:SyncStopAnim', -1, p.id);
}

export function mustStopAnimation(c: Character): void {
  const p = c.player;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_itemUse', false);
  stopAnimation(c);
  c.animation = false;
  p.triggerEvent('player_freeze', false);
  p.setShared('anim', false);
}
