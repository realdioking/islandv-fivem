import { isAllowedSelf, selfBlocked } from '../core/self-target';
import { arg } from '../../shared/validation';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { operationPoints, loadingPoints } from '../death/hospital';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { allVehicles } from '../vehicles/vehicle';
import { distance3 as dist } from '../../shared/math';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';

/**
 * Personen in Fahrzeuge laden – RemoteEvent/Menu/MenuPlayerEvent.cs menu_ped_putInRTW (474), menu_ped_put_in_vehicle
 * (569) und MenuInVehicleEvent.cs menu_ped_putInHospital (539). Texte und Bedingungen 1:1.
 *
 * Sitzplätze: RAGE zählt ab 0 = Fahrer, FiveM ab -1 = Fahrer → RAGE-Sitz n entspricht FiveM n-1. Der Bestand setzte
 * Festgenommene nacheinander auf die Sitze 2–10 (der letzte erfolgreiche blieb); hier der erste freie hintere Sitz.
 * RTW: erst Sitz 2, dann 3 (RAGE) – wie im Bestand.
 *
 * Abweichung (SEC-94): putInRTW/put_in_vehicle prüften nur die Fahrzeugnähe beider Personen (18 m bzw. 3,5 m), nicht
 * ihre Entfernung zueinander – unverändert übernommen, aber das Ziel muss online, geladen und nicht man selbst sein.
 */
const RTW_RANGE = 18;
const POLICE_RANGE = 3.5;
const LOADING_RANGE = 15;
const OP_FREE_RANGE = 2.5;

const seatFree = (veh: number, seat: number) => GetPedInVehicleSeat(veh, seat) === 0;

/** menu_ped_putInRTW */
export function putInRTW(c: Character, t: Character): boolean {
  const p = c.player;
  // Selbst-Ziel auch auf dem Testserver nicht: Patient muss tot sein, Tote können nicht handeln
  if (!(c.fractionId === Fraction.SAMD || c.fmedic) || t === c) return false;
  let veh = 0;
  for (const v of allVehicles()) {
    if (!v.exists()) continue;
    const pos = v.position();
    if (t.player.distanceTo(pos) <= RTW_RANGE && p.distanceTo(pos) <= RTW_RANGE && v.fractionId === c.fractionId) {
      veh = v.entity;
      break;
    }
  }
  if (!veh) {
    notify(p, 'red', 'Einladen', 'Bring die Person ans Auto!');
    return false;
  }
  if (!t.dead) {
    notify(p, 'red', 'Einladen', 'Die Person ist nicht verletzt!');
    return false;
  }
  if (!t.revived) {
    notify(p, 'red', 'Einladen', 'Die Person wurde nicht stabilisiert!');
    return false;
  }
  if (t.deathTime < 0) {
    notify(p, 'red', 'Einladen', 'Der Person ist nicht mehr zu helfen!');
    return false;
  }
  // RAGE-Sitz 2, sonst 3 → FiveM 1, 2
  const seat = seatFree(veh, 1) ? 1 : seatFree(veh, 2) ? 2 : -2;
  if (seat === -2) {
    notify(p, 'red', 'Einladen', 'Kein freier Platz!');
    return false;
  }
  t.player.markServerMove();
  SetPedIntoVehicle(t.player.ped, veh, seat);
  stopAnimation(t);
  t.player.triggerEvent('player_freeze', true);
  // Audit 12.12.2026: Zeitgutschrift nur beim ersten Einladen (Aus- und Einladen verlängerte beliebig)
  if (!t.lsmdTreatment) {
    t.deathTime += 300;
    t.respawnTime += 300;
  }
  t.lsmdTreatment = true;
  notify(p, 'green', 'Einladen', 'Du hast die Person ins Fahrzeug eingeladen!');
  return true;
}

/** menu_ped_put_in_vehicle (Staatsfraktionen, nur in Handschellen) */
export function putInPoliceVehicle(c: Character, t: Character): boolean {
  const p = c.player;
  if (!STATE_FRACTIONS.includes(c.fractionId) || selfBlocked(c, t)) return false;
  let veh = 0;
  for (const v of allVehicles()) {
    if (!v.exists()) continue;
    const pos = v.position();
    if (t.player.distanceTo(pos) <= POLICE_RANGE && p.distanceTo(pos) <= POLICE_RANGE) {
      veh = v.entity;
      break;
    }
  }
  if (!veh) {
    notify(p, 'red', 'Festnehmen', 'Bring die Person ans Auto!');
    return false;
  }
  // Testserver: sich selbst einladen ohne Handschellen (gefesselt öffnet man das X-Menü nur zum Lösen)
  if (!t.policeCuffed && !isAllowedSelf(c, t)) {
    notify(p, 'red', 'Festnehmen', 'Die Person ist nicht in Handschellen!');
    return false;
  }
  for (let seat = 1; seat <= 9; seat++) {
    if (!seatFree(veh, seat)) continue;
    t.player.markServerMove();
    SetPedIntoVehicle(t.player.ped, veh, seat);
    break;
  }
  stopAnimation(t);
  notify(p, 'green', 'Festnehmen', 'Du hast die Person ins Auto reingepackt!');
  return true;
}

/** menu_ped_putInHospital – Fahrer (Medic) übergibt stabilisierte Insassen an einen freien OP */
export function putInHospital(c: Character): boolean {
  const p = c.player;
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== p.ped) return false;
  if (!(c.fractionId === Fraction.SAMD || c.fmedic)) return false;
  for (const t of characters.values()) {
    if (t === c || !t.online || GetVehiclePedIsIn(t.player.ped, false) !== veh) continue;
    if (!(t.dead && t.revived)) continue;
    let free = true;
    for (const lp of loadingPoints()) {
      if (p.distanceTo(lp) > LOADING_RANGE) continue;
      for (const op of operationPoints()) {
        free = true;
        if (op.hospitalId !== lp.hospitalId) continue;
        for (const other of players.all()) {
          if (dist(op, other.position) <= OP_FREE_RANGE) {
            free = false;
            break;
          }
        }
        if (!free) continue;
        t.dead = true;
        t.exitHouseAndJumppoint();
        setTimeout(() => {
          if (t.online) playAnimation(t, 'missheistfbi3b_ig8_2', 'cpr_to_cower_victim', { flag: 10, duration: -1 });
        }, 2000);
        t.player.position = { x: op.x, y: op.y, z: op.z };
        t.player.heading = op.r;
        notify(p, 'green', 'Behandlung', 'Du hast die Person ans Krankenhaus übergeben!');
        return true;
      }
    }
    if (!free) notify(p, 'red', 'Behandlung', 'Es ist kein OP frei!');
  }
  return false;
}

export function registerTransport(): void {
  const onTarget = (name: string, fn: (c: Character, t: Character) => unknown) =>
    onClient(name, [arg.int()] as const, (p: IvPlayer, accId: number) => {
      const c = characterOf(p);
      const t = characters.get(accId);
      if (c && t && !selfBlocked(c, t) && t.loaded) fn(c, t);
    });
  onTarget('menu_ped_putInRTW', putInRTW);
  onTarget('menu_ped_put_in_vehicle', putInPoliceVehicle);
  onClient('menu_ped_putInHospital', [], (p) => {
    const c = characterOf(p);
    if (c) putInHospital(c);
  });
}
