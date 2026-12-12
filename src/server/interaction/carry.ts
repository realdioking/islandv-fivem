import { playAnimation, stopAnimation } from '../character/animation';
import { characters, type Character } from '../character/character';
import { notify } from '../core/notify';

/**
 * Tragen (MenuPlayerEvent menu_ped_carry/_stop_carry/_stop_carry_key, carry_forceStop; PlayerDeath.StopCarrying*,
 * PressEEvent). Var.carryPlayers: Träger-Account → getragener Account.
 * Shared Data wie im Bestand: carry (Server-ID des Getragenen, -1 = niemand), isCarrying, beingCarried.
 */
const carrying = new Map<number, number>();

export function carriedBy(carrierAccId: number): number | undefined {
  return carrying.get(carrierAccId);
}
export function carrierOf(carriedAccId: number): number | undefined {
  for (const [carrier, carried] of carrying) if (carried === carriedAccId) return carrier;
  return undefined;
}
export function clearCarrying(): void {
  carrying.clear();
}

const inVehicle = (c: Character) => GetVehiclePedIsIn(c.player.ped, false) !== 0;

/** menu_ped_carry */
export function startCarry(c: Character, target: Character | undefined): void {
  const p = c.player;
  if (!target) {
    notify(p, 'red', 'Tragen', 'Spieler nicht gefunden!');
    return;
  }
  if (target.dead && target.respawn) {
    notify(p, 'red', 'Tragen', 'Du kannst keine Person im Koma tragen!');
    return;
  }
  const lying = target.dead && !target.respawn;
  if (!lying && !target.cuffed && !target.policeCuffed && !target.smgKnockdown) {
    notify(p, 'red', 'Tragen', 'Du kannst nur Personen tragen die liegen (tot) oder gefesselt sind!');
    return;
  }
  if (carrying.has(c.accountId)) {
    notify(p, 'red', 'Tragen', 'Du trägst bereits jemanden!');
    return;
  }
  if (carrierOf(target.accountId) !== undefined) {
    notify(p, 'red', 'Tragen', 'Diese Person wird bereits getragen!');
    return;
  }
  if (target.player.distanceTo(p.position) > 2) {
    notify(p, 'red', 'Tragen', 'Du bist zu weit weg!');
    return;
  }
  if (inVehicle(c) || inVehicle(target)) {
    notify(p, 'red', 'Tragen', 'Du kannst im Fahrzeug niemanden tragen!');
    return;
  }
  carrying.set(c.accountId, target.accountId);
  p.setShared('carry', target.player.id);
  p.setShared('isCarrying', true);
  target.player.setShared('beingCarried', true);
  playAnimation(c, 'missfinale_c2mcs_1', 'fin_c2_mcs_1_camman', { flag: 49, duration: -1 });
  playAnimation(target, 'nm', 'firemans_carry', { flag: 33, duration: -1 });
  // player_carry_start entfernt 12.12.2026 (tot): Träger-Seite läuft über State-Bag carry
  target.player.triggerEvent('player_carried_start', p.id);
  notify(p, 'green', 'Tragen', 'Du trägst jetzt die Person! Drücke E um loszulassen.');
}

/** Gemeinsames Absetzen: Getragener an die Position des Trägers, Animationen aus, Fesselhaltung wieder an */
function release(carrier: Character, carried: Character): void {
  carrying.delete(carrier.accountId);
  carrier.player.setShared('carry', -1);
  carrier.player.setShared('isCarrying', false);
  carried.player.setShared('beingCarried', false);
  carried.player.position = carrier.player.position;
  stopAnimation(carrier);
  stopAnimation(carried);
  if (carried.cuffed || carried.policeCuffed) playAnimation(carried, 'mp_arresting', 'idle', { flag: 1, duration: -1, freeze: true });
  carrier.player.triggerEvent('player_carry_stop');
  carried.player.triggerEvent('player_carried_stop');
}

/** menu_ped_stop_carry_key / carry_forceStop / E: Rückgabe true, wenn jemand abgesetzt wurde */
export function stopCarryKey(c: Character): boolean {
  const accId = carrying.get(c.accountId);
  if (accId === undefined) return false;
  const carried = characters.get(accId);
  if (!carried) {
    carrying.delete(c.accountId);
    c.player.setShared('carry', -1);
    c.player.setShared('isCarrying', false);
    return false;
  }
  release(c, carried);
  notify(c.player, 'yellow', 'Tragen', 'Du hast aufgehört zu tragen!');
  notify(carried.player, 'yellow', 'Tragen', 'Du wurdest abgesetzt!');
  return true;
}

/** menu_ped_stop_carry (gezielt auf eine Person) */
export function stopCarryTarget(c: Character, target: Character): void {
  if (carrying.get(c.accountId) !== target.accountId) {
    notify(c.player, 'red', 'Tragen', 'Du trägst diese Person nicht!');
    return;
  }
  stopCarryKey(c);
}

/** PlayerDeath.StopCarryingIfCarrier / IfCarried – Träger oder Getragener fällt ins Koma */
export function stopCarryOnDeath(c: Character): void {
  const carriedId = carrying.get(c.accountId);
  if (carriedId !== undefined) {
    const carried = characters.get(carriedId);
    if (carried) {
      release(c, carried);
      notify(carried.player, 'yellow', 'Tragen', 'Du wurdest abgesetzt, da der Träger ins Koma gefallen ist!');
    } else carrying.delete(c.accountId);
  }
  const carrierId = carrierOf(c.accountId);
  if (carrierId !== undefined) {
    const carrier = characters.get(carrierId);
    if (carrier) {
      release(carrier, c);
      notify(carrier.player, 'yellow', 'Tragen', 'Du hast aufgehört zu tragen, da die Person ins Koma gefallen ist!');
    } else carrying.delete(carrierId);
  }
}

/** Verlassen des Servers: Paar auflösen, ohne Meldung an den Gehenden */
export function stopCarryOnLeave(c: Character): void {
  const carriedId = carrying.get(c.accountId);
  if (carriedId !== undefined) {
    const carried = characters.get(carriedId);
    carrying.delete(c.accountId);
    if (carried) {
      carried.player.setShared('beingCarried', false);
      stopAnimation(carried);
      carried.player.triggerEvent('player_carried_stop');
      notify(carried.player, 'yellow', 'Tragen', 'Du wurdest abgesetzt!');
    }
  }
  const carrierId = carrierOf(c.accountId);
  if (carrierId !== undefined) {
    const carrier = characters.get(carrierId);
    carrying.delete(carrierId);
    if (carrier) {
      carrier.player.setShared('carry', -1);
      carrier.player.setShared('isCarrying', false);
      stopAnimation(carrier);
      carrier.player.triggerEvent('player_carry_stop');
      notify(carrier.player, 'yellow', 'Tragen', 'Du hast aufgehört zu tragen!');
    }
  }
}
