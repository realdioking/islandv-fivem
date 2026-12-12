import { arg } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { allTaxiCalls, taxiDrivers } from '../phone/service';

/**
 * WRL-06 Taxi (RemoteEvent/Taxi/TaxiEvent.cs, Handler/Service/TaxiDriverHandler.cs, PressEEvent „taxizentrale“).
 * Die Anfrage selbst (smartphone_sendServiceRequest Typ 4, Fahrerliste, Anfragenliste) liegt in phone/service.ts.
 *
 * - Taxifahrer (Job 5) öffnen an der Taxizentrale (2,4 m) mit E das Fenster und gehen mit Anfahrts- und Kilometerpreis
 *   in den Dienst bzw. verlassen ihn.
 * - Annahme einer Anfrage: der Anfragende zahlt die Anfahrt vom Konto an den Fahrer („Taxicall“), beide bekommen eine
 *   Meldung; die Anfrage wird entfernt.
 *
 * Abweichungen:
 * - SEC-71: taxi_joinJob/taxi_exitJob prüften weder Job noch Ort (jeder konnte inJob setzen – auch für andere Jobs);
 *   taxi_acceptRequest prüfte nicht, ob die Anfrage an diesen Fahrer ging – jeder Fahrer konnte jede Anfrage annehmen
 *   und kassieren. Port: Job 5, Zentrale in Reichweite, Anfrage muss an den Fahrer gerichtet sein.
 * - BUG-100: Nach Relog blieb der Fahrer in Var.taxiDrivers; erneuter Dienstantritt warf (Dictionary.Add) und ging
 *   nicht. Port: Eintrag wird beim Verlassen des Servers entfernt bzw. überschrieben.
 */
export const TAXI_JOB = 5;
export const TAXI_CENTER: Vec3 = { x: 907.9879, y: -152.07706, z: 74.1683 };
const CENTER_RANGE = 2.4;
/** Fenster bleibt offen, während der Spieler sich leicht bewegt */
const WINDOW_RANGE = 6;

const d3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function pressETaxi(p: IvPlayer, c: Character): boolean {
  if (c.jobId !== TAXI_JOB || d3(p.position, TAXI_CENTER) > CENTER_RANGE) return false;
  p.triggerEvent('window_show', 'Taxi');
  p.triggerEvent('mouse_set', true);
  return true;
}

export function joinTaxi(p: IvPlayer, c: Character, driveTo: number, perKM: number): void {
  if (driveTo < 0 || perKM < 0) return;
  if (c.jobId !== TAXI_JOB || d3(p.position, TAXI_CENTER) > WINDOW_RANGE) return;
  if (c.inJob) {
    notify(p, 'yellow', 'Taxizentrale', 'Du bist bereits im Dienst!');
    return;
  }
  taxiDrivers.set(c.characterId, { costDriveTo: driveTo, costPerKM: perKM });
  notify(p, 'yellow', 'Taxizentrale', 'Du hast den Taxidienst betreten!');
  c.inJob = true;
}

export function exitTaxi(p: IvPlayer, c: Character): void {
  if (c.jobId !== TAXI_JOB) return;
  taxiDrivers.delete(c.characterId);
  notify(p, 'yellow', 'Taxizentrale', 'Du hast den Taxidienst verlassen!');
  c.inJob = false;
}

export function acceptTaxiCall(p: IvPlayer, c: Character, callId: number): void {
  const calls = allTaxiCalls();
  const call = calls.get(callId);
  if (!call || call.driverCharacterId !== c.characterId) return;
  const driver = taxiDrivers.get(c.characterId);
  if (driver && c.jobId === TAXI_JOB && c.inJob) {
    const requester = [...characters.values()].find((o) => o.characterId === call.characterId);
    if (requester) {
      notify(p, 'yellow', 'Taxizentrale', 'Du hast die Anfrage angenommen!');
      notify(requester.player, 'yellow', 'Taxizentrale', 'Deine Anfrage wurde angenommen!');
      requester.bankTransaction('Taxicall', -1 * driver.costDriveTo);
      c.bankTransaction('Taxicall', driver.costDriveTo);
    }
  }
  calls.delete(callId);
}

export function registerTaxi(): void {
  onPressE('taxiCenter', pressETaxi);
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) =>
    (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) fn(p, c, ...a);
    };
  onClient('taxi_joinJob', [arg.num(0, 1_000_000), arg.num(0, 1_000_000)] as const, withChar(joinTaxi));
  onClient('taxi_exitJob', [], withChar(exitTaxi));
  onClient('taxi_acceptRequest', [arg.int(0)] as const, withChar(acceptTaxiCall));
  hooks.playerLeaving.add('taxi', (p) => {
    const c = characterOf(p);
    if (c) taxiDrivers.delete(c.characterId);
  });
}
