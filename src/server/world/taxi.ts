import { arg } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { allTaxiCalls, taxiDrivers } from '../phone/service';
import { distance3 as d3 } from '../../shared/math';
import { cancelTaxiMeter, registerTaxiMeter } from './taxi-meter';

/**
 * WRL-06 Taxi (RemoteEvent/Taxi/TaxiEvent.cs, Handler/Service/TaxiDriverHandler.cs, PressEEvent „taxizentrale“).
 * Die Anfrage selbst (smartphone_sendServiceRequest Typ 4, Fahrerliste, Anfragenliste) liegt in phone/service.ts.
 *
 * - Taxifahrer (Job 5) öffnen an der Taxizentrale (2,4 m) mit E das Fenster und gehen mit Anfahrts- und Kilometerpreis
 *   in den Dienst bzw. verlassen ihn.
 * - Annahme einer Anfrage: der Anfragende zahlt die Anfahrt vom Konto an den Fahrer („Taxicall“), beide bekommen eine
 *   Meldung; die Anfrage wird entfernt.
 * - 13.12.2026: Taxameter – der Kilometerpreis wird jetzt abgerechnet (world/taxi-meter.ts, Befehl /taxameter).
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
    notify(p, 'red', 'Taxizentrale', 'Du bist bereits im Dienst!');
    return;
  }
  // Geld ohne Nachkomma (Betreiberentscheidung): kaufmännisch runden
  taxiDrivers.set(c.characterId, { costDriveTo: Math.round(driveTo), costPerKM: Math.round(perKM) });
  notify(p, 'yellow', 'Taxizentrale', 'Du hast den Taxidienst betreten!');
  c.inJob = true;
}

/**
 * Fahrer aus dem Taxidienst austragen: Fahrerliste und offene Anfragen an ihn. Genutzt von exitTaxi und – 13.12.2026 – von
 * economy/jobs.ts stopJob (Kündigung im Rathaus während des Dienstes; vorher blieb der Fahrer in der Liste und bekam weiter
 * Anfragen, obwohl er keinen Taxijob mehr hatte).
 */
export function clearTaxiDuty(c: Character): void {
  taxiDrivers.delete(c.characterId);
  // 13.12.2026: ein laufendes Taxameter endet ohne Buchung (Taxameter nur im Dienst, world/taxi-meter.ts)
  cancelTaxiMeter(c.characterId, 'Taxidienst beendet');
  // Audit 12.12.2026: offene Anfragen an diesen Fahrer verfallen (sonst Preis nach Neuanmeldung änderbar)
  const calls = allTaxiCalls();
  for (const [id, call] of calls) if (call.driverCharacterId === c.characterId) calls.delete(id);
}

export function exitTaxi(p: IvPlayer, c: Character): void {
  if (c.jobId !== TAXI_JOB) return;
  clearTaxiDuty(c);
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
    // Audit 12.12.2026: Preis aus der Anfrage, nur mit Deckung (vorher ohne Prüfung → Kundenkonto im Minus)
    const price = Math.max(0, Math.round(call.price ?? driver.costDriveTo));
    if (requester && requester.moneyBank < price) {
      notify(p, 'red', 'Taxizentrale', 'Der Kunde kann die Anfahrt nicht bezahlen!');
      notify(requester.player, 'red', 'Taxizentrale', 'Dein Kontostand reicht für die Taxi-Anfahrt nicht aus!');
    } else if (requester) {
      notify(p, 'green', 'Taxizentrale', 'Du hast die Anfrage angenommen!');
      notify(requester.player, 'green', 'Taxizentrale', 'Deine Anfrage wurde angenommen!');
      requester.bankTransaction('Taxicall', -price);
      c.bankTransaction('Taxicall', price);
    }
  }
  calls.delete(callId);
}

export function registerTaxi(): void {
  onPressE('taxiCenter', pressETaxi);
  registerTaxiMeter();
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
    // 13.12.2026: wie exitTaxi auch offene Anfragen an diesen Fahrer verfallen lassen (sonst hingen sie ohne Fahrer)
    if (c) clearTaxiDuty(c);
  });
}
