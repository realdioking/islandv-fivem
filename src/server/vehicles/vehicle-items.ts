import type { Character } from '../character/character';
import { db } from '../core/db';
import { emitAll } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { allVehicles, vehicleByEntity, type IvVehicle } from './vehicle';
import { Fraction } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * Fahrzeug-Items: Reparaturkasten 2 / Beamten-Reparaturkasten 366, Kanister 62 (ItemConsumable.cs:93/162/420),
 * GPS-Modul 205 und Alarmanlage 206 für Mechaniker (ItemTools.cs:1210/1274), Peilsender 227 (FIB) und Detektor 229
 * (ItemRessource.cs:776/826). Zeiten, Reichweiten und Texte 1:1.
 *
 * Abweichungen (BUG-140):
 * - Reparatur/Kanister setzten `itemUse` und gaben es nie frei (danach war jede Benutzung gesperrt) – jetzt frei.
 * - Reparatur prüft beim Abschluss erneut, ob das Fahrzeug noch in Reichweite und der Motor aus ist (Bestand: das
 *   Fahrzeug konnte währenddessen weggefahren werden und wurde trotzdem repariert); Kanister prüft das Tankvolumen
 *   beim Abschluss erneut (zwei Kanister gleichzeitig überfüllten den Tank).
 * - Kanister: die Bestandsschleife lief nach „passt nicht“ weiter zum nächsten Fahrzeug; hier das nächste Fahrzeug.
 * - Reparatur: nur Fahrzeuge des Servers (Bestand: auch fremde Entities ohne VehicleHandler – deren Reparatur ging
 *   beim nächsten Sync verloren).
 * - GPS/Alarmanlage: der Bestand spielte keine Animation (nur Fortschritt + Einfrieren); hier die Schrauber-Animation
 *   des Reparaturkastens, damit Abbruch und Fortschritt einheitlich laufen.
 */
const REPAIR_RANGE = 3;
const FUEL_RANGE = 3;
const SENDER_RANGE = 5;
const MECHANIC_JOB = 3;
/* 13.12.2026 (Betreiberwunsch): Dauer und Menge der Fahrzeug-Items live über /settings (Kategorie „Fahrzeug-Items“) */
const ITEM_CATEGORY = 'Fahrzeug-Items';
const sec = (key: string, label: string, ms: number) => scaledSetting(`vehicleItems.${key}`, label, ITEM_CATEGORY, SECONDS_MS, ms, { min: 1, max: 600 });
const T = {
  repair: sec('repairSeconds', 'Reparaturkasten: Dauer Fahrzeug', 10_000),
  repairHeli: sec('repairHeliSeconds', 'Reparaturkasten: Dauer Helikopter', 30_000),
  jerrycan: sec('jerrycanSeconds', 'Kanister: Dauer', 10_000),
  gps: sec('gpsSeconds', 'GPS-Modul einbauen: Dauer', 8_000),
  alarm: sec('alarmSeconds', 'Alarmanlage einbauen: Dauer', 30_000),
  tracker: sec('trackerSeconds', 'Peilsender anbringen: Dauer', 6_000),
  detector: sec('detectorSeconds', 'Detektor: Suchdauer', 30_000),
};
const S_JERRYCAN_LITERS = defineSetting({ key: 'vehicleItems.jerrycanLiters', label: 'Kanister: Liter je Kanister', category: ITEM_CATEGORY, type: 'int', default: 4, min: 1, max: 200 });

function nearest(p: IvPlayer, range: number): IvVehicle | undefined {
  let best: IvVehicle | undefined;
  let bestD = Infinity;
  for (const v of allVehicles()) {
    if (!v.exists()) continue;
    const d = p.distanceTo(v.position());
    if (d <= range && d < bestD) {
      best = v;
      bestD = d;
    }
  }
  return best;
}
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;
const finish = (p: IvPlayer, c: Character, unfreeze = false) => {
  c.itemUse = false;
  p.triggerEvent('progress_visible', false);
  if (unfreeze) {
    p.triggerEvent('player_freeze', false);
    p.triggerEvent('player_actionLock', false); // ACTIONLOCK 15.12.2026 (gesetzt über playAnimation freeze)
  }
};

/** Items 2 und 366 */
export function useRepairKit(p: IvPlayer, c: Character, itemId: 2 | 366): boolean {
  if (inVehicle(p)) {
    notify(p, 'red', 'Inventar', 'Du darfst nicht in einem Fahrzeug sitzen, um es zu reparieren!');
    return false;
  }
  const v = nearest(p, REPAIR_RANGE);
  if (!v) return false;
  if (v.engine) {
    notify(p, 'red', 'Inventar', itemId === 2 ? 'Die Motor muss ausgeschaltet sein, um es zu reparieren!' : 'Der Motor muss ausgeschaltet sein, um es zu reparieren!');
    return false;
  }
  if (!canStartUse(c)) return false;
  const ms = v.vehicleType === 3 ? T.repairHeli() : T.repair();
  startTimedUse(c, itemId, {
    dict: 'amb@code_human_train_driver@base',
    anim: 'base',
    flag: 49,
    ms,
    freeze: true,
    done: () => {
      finish(p, c);
      if (!v.exists() || p.distanceTo(v.position()) > REPAIR_RANGE + 2 || v.engine) return;
      if (!c.inv.consumeOne(itemId)) return;
      v.defect = false;
      v.fix();
      emitAll('veh_fix', NetworkGetNetworkIdFromEntity(v.entity));
    },
  });
  return true;
}

/** Item 62: +4 Liter (Einstellung vehicleItems.jerrycanLiters) */
export function useJerrycan(p: IvPlayer, c: Character): boolean {
  const v = nearest(p, FUEL_RANGE);
  if (!v) return false;
  const liters = S_JERRYCAN_LITERS.get();
  if (v.fuel + liters > v.maxFuel) {
    notify(p, 'red', 'Inventar', 'Es passt nicht so viel ins Fahrzeug!');
    return false;
  }
  if (!canStartUse(c)) return false;
  startTimedUse(c, 62, {
    dict: 'amb@code_human_train_driver@base',
    anim: 'base',
    flag: 49,
    ms: T.jerrycan(),
    freeze: true,
    done: () => {
      finish(p, c);
      if (v.fuel + liters > v.maxFuel) {
        notify(p, 'red', 'Inventar', 'Es passt nicht so viel ins Fahrzeug!');
        return;
      }
      if (!c.inv.consumeOne(62)) return;
      v.fuel += liters;
      v.statsDirty = true;
    },
  });
  return true;
}

/** Items 205 (GPS) und 206 (Alarmanlage): nur Mechaniker ohne Fraktion, im Fahrzeug */
export function useMechanicPart(p: IvPlayer, c: Character, itemId: 205 | 206): boolean {
  if (c.fractionId > 0) return false;
  const gps = itemId === 205;
  if (c.jobId !== MECHANIC_JOB) {
    // Bestand: Meldung nur beim GPS-Modul, die Alarmanlage schweigt
    if (gps) notify(p, 'red', 'Mechaniker', 'Nur Mechaniker können ein GPS Modul einbauen!');
    return false;
  }
  if (!c.inv.hasItem(itemId)) {
    notify(p, 'red', 'Mechaniker', gps ? 'Du hast kein GPS Modul!' : 'Du hast keine Alarmanlage!');
    return false;
  }
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) {
    notify(p, 'red', 'Mechaniker', 'Du musst im Fahrzeug sitzen!');
    return false;
  }
  const v = vehicleByEntity(ent);
  if (!v) {
    notify(p, 'red', 'Mechaniker', 'Dieses Fahrzeug kann nicht bearbeitet werden!');
    return false;
  }
  if (gps ? v.gps : v.alarm) {
    notify(p, 'red', 'Mechaniker', `Das Fahrzeug hat bereits ${gps ? 'ein GPS Modul' : 'eine Alarmanlage'} verbaut!`);
    return false;
  }
  if (!canStartUse(c)) return false;
  p.triggerEvent('player_freeze', true);
  startTimedUse(c, itemId, {
    dict: 'amb@code_human_train_driver@base',
    anim: 'base',
    flag: 49,
    ms: gps ? T.gps() : T.alarm(),
    freeze: true,
    done: async () => {
      finish(p, c, true);
      if (!c.inv.consumeOne(itemId)) return;
      notify(p, 'green', 'Mechaniker', gps ? 'Das GPS Modul wurde verbaut!' : 'Die Alarmanlage wurde verbaut!');
      if (gps) v.gps = true;
      else v.alarm = true;
      await db().execute(`UPDATE \`character_vehicles\` SET \`${gps ? 'gps' : 'alarm'}\` = 1 WHERE \`id\` = ?`, [v.id]);
    },
    onCancel: () => finish(p, c, true),
  });
  return true;
}

async function setSender(v: IvVehicle, on: boolean): Promise<void> {
  v.sender = on;
  await db().execute('UPDATE `character_vehicles` SET `sender` = ? WHERE `id` = ?', [on ? 1 : 0, v.id]);
}

/** Item 227 Peilsender (FIB): nächstes Fahrzeug in 5 m */
export function useTracker(p: IvPlayer, c: Character): boolean {
  if (c.fractionId !== Fraction.FIB) return false;
  const v = nearest(p, SENDER_RANGE);
  if (!v || !canStartUse(c)) return false;
  p.triggerEvent('player_freeze', true);
  startTimedUse(c, 227, {
    dict: 'amb@medic@standing@kneel@idle_a',
    anim: 'idle_a',
    flag: 49,
    ms: T.tracker(),
    freeze: true,
    done: async () => {
      finish(p, c, true);
      if (!c.inv.consumeOne(227)) return;
      notify(p, 'green', 'Fahrzeug', 'Du hast einen Peilsender platziert!');
      await setSender(v, true);
    },
    onCancel: () => finish(p, c, true),
  });
  return true;
}

/** Item 229 Detektor: sucht am nächsten Fahrzeug in 5 m einen Peilsender und entfernt ihn (Detektor wird verbraucht) */
export function useDetector(p: IvPlayer, c: Character): boolean {
  const v = nearest(p, SENDER_RANGE);
  if (!v || !canStartUse(c)) return false;
  p.triggerEvent('player_freeze', true);
  startTimedUse(c, 229, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    flag: 49,
    ms: T.detector(),
    freeze: true,
    done: async () => {
      finish(p, c, true);
      const had = v.sender;
      if (had) notify(p, 'green', 'Fahrzeug', 'Du hast einen Peilsender entfernt!');
      else notify(p, 'red', 'Fahrzeug', 'Du hast nichts gefunden!');
      c.inv.consumeOne(229);
      if (had) await setSender(v, false);
    },
    onCancel: () => finish(p, c, true),
  });
  return true;
}

export function registerVehicleItems(): void {
  registerItemUse(2, (p, c) => void useRepairKit(p, c, 2));
  registerItemUse(366, (p, c) => void useRepairKit(p, c, 366));
  registerItemUse(62, (p, c) => void useJerrycan(p, c));
  registerItemUse(205, (p, c) => void useMechanicPart(p, c, 205));
  registerItemUse(206, (p, c) => void useMechanicPart(p, c, 206));
  registerItemUse(227, (p, c) => void useTracker(p, c));
  registerItemUse(229, (p, c) => void useDetector(p, c));
}
