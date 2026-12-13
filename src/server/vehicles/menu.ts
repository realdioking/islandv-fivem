import { arg } from '../../shared/validation';
import { ownSpecialVehicle, specialEngineKey, specialLockKey, specialVehicleOf, toggleSpecialLock } from './special';
import { characterOf, characters, type Character } from '../character/character';
import { expectCallback, onClient } from '../core/events';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { canLockOutside, canStartEngine, canUseInside } from './access';
import { vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';
import { lockFeedback } from './lock-feedback';
import { maintenanceInfo } from './maintenance';
import { MINUTES_MS, scaledSetting } from '../core/tuning';

/**
 * VEH-01 Fahrzeug-X-Menü: RemoteEvent/Menu/MenuVehicleEvent.cs (außen) und MenuInVehicleEvent.cs (innen),
 * RemoteEvent/Eject/EjectEvent.cs. Einparken (VEH-02), Tanken (VEH-03), Abschleppen (FRA) und Abmelden
 * (KFZ) kommen mit ihren Systemen.
 *
 * SEC-42: Die Außen-Befehle bekamen die Fahrzeug-ID vom Client und prüften keine Entfernung – man konnte jedes
 * Fahrzeug der Stadt auf-/abschließen, dessen Kofferraum öffnen oder es ausfragen. Jetzt muss das Fahrzeug in
 * Reichweite des X-Menüs sein (Blickstrahl 12 m, mit Spielraum).
 */
const MENU_RANGE = 15;
/** Asservaten-Verbrennung (menu_veh_deleteInventory): nur diese Fahrzeuge, an diesen Öfen, Staatsfraktionen */
const BURN_VEHICLES = new Set([262, 263]);
const BURN_SPOTS = [
  { x: 3595.4275, y: 3661.9956, z: 33.87175 },
  { x: 3595.922, y: 3669.8435, z: 33.8718 },
];
/** 13.12.2026: Verbrennungsdauer live über /settings */
const BURN_MS = scaledSetting('vehicles.evidenceBurnMinutes', 'Asservaten verbrennen: Dauer', 'Fahrzeuge', MINUTES_MS, 10 * 60_000, { min: 1, max: 120 });

/**
 * Audit 12.12.2026: laufende Verbrennungen je Fahrzeug. Mehrfachauslösung ist gesperrt; verbrannt wird nur, was beim
 * Start im Kofferraum lag (später Eingelegtes bleibt), und nur, wenn das Fahrzeug noch dasselbe ist (nicht
 * eingeparkt/neu geladen – sonst löschte der Timer den Kofferraum einer neuen Instanz bzw. eines alten Objekts).
 */
const burning = new Map<number, ReturnType<typeof setTimeout>>();
export function startBurn(v: IvVehicle, ms = BURN_MS()): boolean {
  if (burning.has(v.id)) return false;
  const snapshot = v.trunk.list();
  burning.set(
    v.id,
    setTimeout(() => {
      burning.delete(v.id);
      if (vehicleById(v.id) !== v) return;
      for (const [itemId, amount] of snapshot) v.trunk.take(itemId, amount);
    }, ms),
  );
  return true;
}

function nearVehicle(p: IvPlayer, vehId: number): IvVehicle | undefined {
  const v = vehicleById(vehId);
  if (!v || !v.exists()) return undefined;
  return p.distanceTo(v.position()) <= MENU_RANGE ? v : undefined;
}

/** Fahrzeug, in dem der Spieler sitzt, und ob er Fahrer ist (RAGE VehicleSeat 0 = FiveM -1) */
function currentVehicle(p: IvPlayer): { ent: number; v: IvVehicle | undefined; driver: boolean } | null {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return null;
  return { ent, v: vehicleByEntity(ent), driver: GetPedInVehicleSeat(ent, -1) === p.ped };
}

function toggleLock(p: IvPlayer, v: IvVehicle, header: string): void {
  // Bestand: vehicleHandler.door wird umgestellt, aber nicht gespeichert
  v.setLocked(!v.locked, false);
  if (v.locked) setTrunk(v, false);
  lockFeedback(v.entity, v.locked, p); // 13.12.2026: Hupe (nur von außen) + Lichtsignal
  notify(p, 'yellow', header, `Das Fahrzeug wurde ${v.locked ? 'Abgeschlossen' : 'Aufgeschlossen'}!`);
  if (GetVehiclePedIsIn(p.ped, false) === v.entity) p.triggerEvent('vehicleGui_changeDoor', v.locked);
}

/** Kofferraum: SetData("Trunk") + veh_setDoor 5 – jetzt als State Bag, damit alle Spieler die Klappe sehen */
export function setTrunk(v: IvVehicle, open: boolean): void {
  v.trunkOpen = open;
  if (v.exists()) Entity(v.entity).state.set('trunkOpen', open, true);
}

export function toggleTrunk(p: IvPlayer, v: IvVehicle): void {
  if (v.locked) {
    notify(p, 'red', 'Fahrzeuginformation', 'Das Fahrzeug ist abgeschlossen!');
    return;
  }
  setTrunk(v, !v.trunkOpen);
  notify(p, 'yellow', 'Fahrzeuginformation', `Der Kofferraum wurde ${v.trunkOpen ? 'Aufgeschlossen' : 'Abgeschlossen'}!`);
}

/** menu_in_veh_engineCar: wie O, aber mit Meldungen */
export function engineFromMenu(p: IvPlayer, c: Character): void {
  if (world.eventName === 'halloween') return;
  if (specialEngineKey(p, c.accountId)) return;
  const cur = currentVehicle(p);
  if (!cur?.driver || !cur.v) return;
  const v = cur.v;
  if (v.defect || v.health < 1) {
    notify(p, 'red', 'Fahrzeug', 'Der Motor ist defekt!');
    return;
  }
  if (!canStartEngine(c, v, adminLevel(p))) {
    notify(p, 'red', 'Fahrzeug', 'Du hast keinen Schlüssel!');
    return;
  }
  const access = canUseInside(c, v);
  if (access && (access === 'business' || v.fuel > 0)) {
    v.setEngine(!v.engine, true);
    notify(p, 'yellow', 'Fahrzeuginformation', `Der Motor wurde ${v.engine ? 'gestartet' : 'ausgeschaltet'}!`);
  }
  p.triggerEvent('vehicleGui_changeMotor', v.engine);
}

/** eject_player: Platz laut Fenster (RAGE: 1 = Beifahrer …) → FiveM-Sitz place − 1 */
export function ejectSeat(p: IvPlayer, place: number): boolean {
  const cur = currentVehicle(p);
  if (!cur?.driver) return false;
  const target = GetPedInVehicleSeat(cur.ent, place - 1);
  if (!target) return false;
  const victim = [...characters.values()].find((x) => x.player.ped === target);
  if (!victim) return false;
  TaskLeaveVehicle(target, cur.ent, 16);
  notify(p, 'green', 'Fahrzeug', 'Du hast wen aus dem Fahrzeug geworfen!');
  notify(victim.player, 'red', 'Fahrzeug', 'Du wurdest aus dem Fahrzeug geworfen!');
  victim.player.triggerEvent('window_close');
  return true;
}

export function registerVehicleMenu(): void {
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) => (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) fn(p, c, ...a);
  };

  /* ---------- außen ---------- */
  onClient('menu_veh_openCar', [arg.int()] as const, withChar((p, c, vehId: number) => {
    const sp = vehId < 0 ? ownSpecialVehicle(c.accountId, vehId) : undefined;
    if (sp) return toggleSpecialLock(p, sp);
    const v = nearVehicle(p, vehId);
    if (!v) return; // Probefahrt-Fahrzeuge (−1003): wie im Port bisher ohne Schloss
    if (canLockOutside(c, v)) toggleLock(p, v, 'Fahrzeuginformation');
    else notify(p, 'red', 'Fahrzeug', 'Du hast keinen Schlüssel für dieses Fahrzeug!');
  }));
  onClient('menu_veh_information', [arg.int()] as const, (p, vehId: number) => {
    const c = characterOf(p);
    const sp = c && vehId < 0 ? ownSpecialVehicle(c.accountId, vehId) : undefined;
    if (sp) return notify(p, 'yellow', 'Fahrzeuginformation', sp.info);
    const v = nearVehicle(p, vehId);
    // 13.12.2026 (MAINT): Kilometerstand und Wartungsstand mit anzeigen (vehicles/maintenance.ts)
    if (v) notify(p, 'yellow', 'Fahrzeuginformation', `ID: ${v.id} Name: ${v.displayName} · ${maintenanceInfo(v)}`);
  });
  onClient('menu_veh_openTrunk', [arg.int()] as const, (p, vehId: number) => {
    const v = nearVehicle(p, vehId);
    if (v) toggleTrunk(p, v);
  });

  /* ---------- innen ---------- */
  onClient('menu_in_veh_openCar', [], withChar((p, c) => {
    if (specialLockKey(p, c.accountId)) return;
    const cur = currentVehicle(p);
    if (!cur?.driver || !cur.v) return;
    if (canUseInside(c, cur.v) || canLockOutside(c, cur.v)) toggleLock(p, cur.v, 'Fahrzeug');
    else notify(p, 'red', 'Fahrzeug', 'Du hast keinen Schlüssel für dieses Fahrzeug!');
  }));
  onClient('menu_in_veh_engineCar', [], withChar(engineFromMenu));
  onClient('menu_in_veh_eject', [], (p) => {
    if (!currentVehicle(p)?.driver) return;
    expectCallback(p, 'eject_player', 60_000);
    p.triggerEvent('window_show', 'Eject', '0');
    p.triggerEvent('mouse_set', true);
  });
  onClient('eject_player', [arg.int(1, 15)] as const, (p, place: number) => void ejectSeat(p, place), { requireExpectation: true });
  // Motorhaube (Bestand ohne Schlüsselprüfung, nur Fahrer); jetzt für alle sichtbar
  onClient('menu_in_veh_motor', [], (p) => {
    if (world.eventName === 'halloween') return;
    const cur = currentVehicle(p);
    if (!cur?.driver) return;
    const st = Entity(cur.ent).state;
    st.set('hoodOpen', !st.hoodOpen, true);
  });
  // Fenster des eigenen Sitzes (BUG-50: der Bestand schickte veh_sync_set_windowState, das kein Client empfing)
  onClient('menu_in_veh_openWindow', [], (p) => {
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent) return;
    for (let seat = -1; seat <= 2; seat++) {
      if (GetPedInVehicleSeat(ent, seat) !== p.ped) continue;
      const key = `windowDown${seat + 1}`;
      const st = Entity(ent).state;
      st.set(key, !st[key], true);
      return;
    }
  });
  onClient('menu_in_veh_openTrunk', [], (p) => {
    const cur = currentVehicle(p);
    if (cur && specialVehicleOf(cur.ent)) return notify(p, 'red', 'Fahrzeuginformation', 'Der Kofferraum kann nicht aufgemacht werden!');
    if (!cur?.v) return;
    if (cur.v.locked) {
      notify(p, 'red', 'Fahrzeuginformation', 'Das Fahrzeug ist abgeschlossen!');
      return;
    }
    if (!cur.driver) {
      notify(p, 'red', 'Fahrzeuginformation', 'Du bist nicht der Fahrer!');
      return;
    }
    toggleTrunk(p, cur.v);
  });
  // Asservaten verbrennen (SEC-42: Fraktion und Ort prüfte nur der Client)
  onClient('menu_veh_deleteInventory', [], withChar((p, c) => {
    const cur = currentVehicle(p);
    if (!cur?.v || !BURN_VEHICLES.has(cur.v.id)) return;
    if (![2, 3, 6].includes(c.fractionId) || !BURN_SPOTS.some((s) => p.distanceTo(s) <= 5)) return;
    const v = cur.v;
    const ms = BURN_MS();
    if (!startBurn(v, ms)) {
      notify(p, 'red', 'Fahrzeuginformation', 'Der Inhalt wird bereits verbrannt!');
      return;
    }
    notify(p, 'green', 'Fahrzeuginformation', 'Der Inhalt wird nun verbrannt!');
    notify(p, 'green', 'Fahrzeuginformation', `Dauer: ${Math.round(ms / 60_000)} Minuten`);
  }));
}
