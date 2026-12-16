import { allowSelfTarget } from '../core/self-target';
import { playAnimation, stopAnimation } from '../character/animation';
import { characters, type Character } from '../character/character';
import { endDrunk } from '../character/drunk';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { forgetLastHit } from '../weapons/damage';
import { removeMedicCallsOf } from './medic-calls';
import { round2 } from '../../shared/math';
import { Fraction, STATE_AND_MEDIC_FRACTIONS } from '../../shared/fractions';
import { memberRight } from '../fraction/member-rights';
import { R_ALCOHOL_TEST, R_DEFIBRILLATOR } from '../fraction/gameplay-rights';

/**
 * Einsatz-Items aus Objects/Items/ItemTools.cs: Defibrilator 7 (47), Kochsalzlösung 125 (959), Alkoholtest 126 (1024).
 *
 * Abweichungen (BUG-141):
 * - Defibrilator: der Bestand setzte `dead`/`stabilisiert` am **Sanitäter** statt am Patienten zurück (State Bags
 *   des Patienten blieben „tot“) – hier am Patienten; Patient muss beim Abschluss noch tot und in Reichweite sein.
 * - Kochsalz: „Es ist niemand in der Nähe!“ kam immer, auch nach erfolgreichem Legen (foundPlayer wurde nie gesetzt);
 *   jetzt nur, wenn wirklich niemand in 0,8 m steht (unter 0,4 Promille passiert wie im Bestand nichts).
 *   Rauschende mit gespeichertem Laufstil statt „none“ (V013).
 *   Der Bestand prüfte beim Durchlaufen nur den Sanitäter (`!dead || health > 0`, immer wahr) – jetzt, ob der
 *   Patient noch online ist. Das Item wird verbraucht, sobald die Lösung gelegt ist (wie im Bestand nach 7 s).
 * - Alkoholtest: der Bestand verbrauchte das Item nicht (unverändert) und setzte keinen `itemUse` (unverändert).
 */
const DEFI_RANGE = 2;
const CLOSE_RANGE = 0.8;
const STATE_AND_MEDIC = new Set(STATE_AND_MEDIC_FRACTIONS);

function closest(p: IvPlayer, range: number, filter: (t: Character) => boolean = () => true): Character | undefined {
  let self: Character | undefined;
  for (const t of characters.values()) {
    if (t.player === p) {
      self = t;
      continue;
    }
    if (!t.loaded || !isConnected(t.player)) continue;
    if (t.player.distanceTo(p.position) <= range && filter(t)) return t;
  }
  // 13.12.2026: Testserver – ist niemand anderes in Reichweite, wirkt das Item auf einen selbst (core/self-target.ts)
  return self && self.loaded && allowSelfTarget() && filter(self) ? self : undefined;
}

/** Item 7: LSMC ab Rang 11 im Dienst belebt eine tote (nicht verstorbene) Person in 2 m */
export function useDefibrillator(p: IvPlayer, c: Character): boolean {
  // FRAKRECHTE 16.12.2026: Rang 11 → Recht „Defibrillator benutzen“ (Vorgabe Rang 11); Dienst bleibt Pflicht
  if (!(c.fractionId === Fraction.SAMD && memberRight(c, R_DEFIBRILLATOR) && c.duty)) return false;
  const t = closest(p, DEFI_RANGE, (x) => x.dead && !x.respawn);
  if (!t || !canStartUse(c)) return false;
  startTimedUse(c, 7, {
    dict: 'missheistfbi3b_ig8_2',
    anim: 'cpr_loop_paramedic',
    flag: 9,
    ms: 10000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!t.dead || t.respawn || !isConnected(t.player) || t.player.distanceTo(p.position) > DEFI_RANGE + 1) return;
      const tp = t.player;
      t.dead = false;
      t.revived = false;
      t.respawn = false;
      t.deathTime = 0;
      t.respawnTime = 0;
      tp.setHealth(100);
      tp.armor = 0;
      stopAnimation(t);
      tp.setShared('dead', false);
      tp.setShared('stabilisiert', false);
      tp.triggerEvent('player_freeze', false);
      tp.triggerEvent('player_setDeath', false);
      tp.triggerEvent('death_godmode', false);
      tp.triggerEvent('window_force', 'Deathscreen');
      tp.triggerEvent('mouse_set', false);
      removeMedicCallsOf(t);
      forgetLastHit(t);
      notify(p, 'green', 'Inventar', 'Person reanimiert!');
    },
  });
  return true;
}

/** Item 125: LSMC legt einer Person (0,8 m, ab 0,4 Promille) eine Kochsalzlösung – nach 60 s −0,8 Promille */
export function useSaline(p: IvPlayer, c: Character): boolean {
  if (c.fractionId !== Fraction.SAMD) return false;
  const t = closest(p, CLOSE_RANGE);
  if (!t) {
    notify(p, 'red', 'Medizin', 'Es ist niemand in der Nähe!');
    return false;
  }
  if (t.drunkLevel < 0.4 || !canStartUse(c)) return false;
  const tp = t.player;
  playAnimation(t, 'missheistfbi3b_ig8_2', 'cpr_to_cower_victim', { flag: 10, duration: 60000, freeze: true });
  tp.triggerEvent('progress_visible', true);
  tp.triggerEvent('progress_value', 60);
  startTimedUse(c, 125, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    flag: 49,
    ms: 7000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      if (!c.inv.consumeOne(125)) return;
      p.triggerEvent('progress_visible', false);
      notify(p, 'green', 'Medizin', 'Du hast die Kochsalzlösung gelegt!');
      setTimeout(() => {
        if (!isConnected(tp)) return;
        if (t.drunkLevel - 0.8 > 0) t.drunkLevel -= 0.8;
        else endDrunk(t);
        tp.triggerEvent('progress_visible', false);
        if (isConnected(p)) notify(p, 'green', 'Medizin', 'Die Kochsalzlösung ist durchgelaufen!');
      }, 53_000);
    },
  });
  return true;
}

/** Item 126: Staat/LSMC ab Rang 2 misst den Pegel einer Person in 0,8 m (5 s) */
export function useAlcoholTest(p: IvPlayer, c: Character): boolean {
  // FRAKRECHTE 16.12.2026: Rang 2 → Recht „Alkoholtest durchführen“ (Vorgabe Rang 2)
  if (!(STATE_AND_MEDIC.has(c.fractionId) && memberRight(c, R_ALCOHOL_TEST))) return false;
  const t = closest(p, CLOSE_RANGE);
  if (!t) {
    notify(p, 'red', 'Alkoholtest', 'Es ist niemand in der Nähe!');
    return false;
  }
  const tp = t.player;
  for (const x of [p, tp]) {
    x.triggerEvent('progress_visible', true);
    x.triggerEvent('progress_value', 5);
  }
  c.task += 1;
  const task = c.task;
  setTimeout(() => {
    if (!isConnected(p) || c.task !== task || c.dead || p.health <= 0) return;
    p.triggerEvent('progress_visible', false);
    if (isConnected(tp)) tp.triggerEvent('progress_visible', false);
    notify(p, 'yellow', 'Alkoholtest', `Die Person hat einen Alkoholpegel von ${round2(t.drunkLevel)} Promille!`);
  }, 5000);
  return true;
}

export function registerFieldItems(): void {
  registerItemUse(7, (p, c) => void useDefibrillator(p, c));
  registerItemUse(125, (p, c) => void useSaline(p, c));
  registerItemUse(126, (p, c) => void useAlcoholTest(p, c));
}
