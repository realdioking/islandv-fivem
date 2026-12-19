import { arg } from '../../shared/validation';
import { specialEngineKey, specialLockKey } from './special';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logKeypress, logVehicleEnterExit } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { runLimited, ShutdownGuard } from '../core/concurrency';
import { world } from '../core/world';
import { onPressL, pressL } from '../keypress/press-l';
import { canLockOutside, canStartEngine, canUseInside } from './access';
import { applyHandlingOnEnter, setSpeedCapSender, speedCapOverride } from '../balance';
import { chipBonusFor, setChipSpeedCapRefresh } from './chiptuning';
import { registerDealers } from './dealer';
import { registerTuning } from './tuning';
import { registerKeys } from './keys';
import { registerSpeedCameras } from './speedcam';
import { registerGarages } from './garage';
import { registerVehicleMenu, setTrunk } from './menu';
import { registerVehicleStorage } from './storage';
import { registerVehicleRental } from './rental';
import { registerVehicleTheft, theftRecoveredBy } from './theft';
import { registerTheftSpawns } from './theft-spawns';
import { allVehicles, type IvVehicle, vehicleByEntity } from './vehicle';
import { lockFeedback } from './lock-feedback';
import { maintenanceFuelFactor, maintenanceHud } from './maintenance';

/**
 * VEH-01 Fahrzeugkern, Teil 1: Laden/Ausparken beim Start (Load/LoadVehicles.cs), Ein-/Aussteigen
 * (ServerEvent/PlayerEnterVehicle/ExitVehicle), Schloss L und Motor O (PressL/PressOEvent, Objects/Vehicles.cs
 * setDoor/setEngine), Fahrzeug-HUD-Daten, Kilometer/Tank/Schäden (VehicleGuiEvent).
 *
 * SEC-41: Der Bestand übernahm Kilometer, Motorzustand, Tür- und Fensterschäden vom Client
 * (vehicle_drivenKilometers: negative Kilometer füllten den Tank). Jetzt misst der Server die Strecke aus der
 * Fahrzeugposition (OneSync) und liest den Motorzustand selbst; nur die kosmetischen Tür-/Fensterschäden
 * meldet weiterhin der Fahrer, begrenzt auf die gültigen Werte.
 */
const log = createLogger('vehicles');
const DRIVE_TICK_MS = 2500;
/** Gesamtprüfung 13.12.2026 (Perf., Fund 1): Fahrzeug-Shutdown – gleichzeitig gespeicherte Fahrzeuge (Pool 10, je Fahrzeug bis 3 Anweisungen parallel) und Frist */
export const VEHICLE_SHUTDOWN_CONCURRENCY = 4;
export const VEHICLE_SHUTDOWN_DEADLINE_MS = 30_000;
/**
 * Bestand: km += 2 · (Geschwindigkeit·4,8 / 3600) je 2,5 s. Das ist das 1,0667-Fache der echten Strecke;
 * der Faktor bleibt, damit Kilometerstand und Verbrauch gleich hoch ausfallen wie bisher.
 */
const KM_FACTOR = (2 * 4.8) / 3600 / (2.5 / 1000);
/** Mehr als 250 m in 2,5 s (360 km/h) gilt als Teleport und zählt nicht */
const MAX_STEP_M = 250;
const MIN_STEP_M = 0.21; // Bestand: erst ab Tachowert 0,3
const STATS_SAVE_MS = 30_000;

export { exitListeners, loadVehicles, onVehicleExit, parkHours, setSpeedCaps, spawnVehicleFromDb, speedCapFor } from './loading';
import { exitListeners, speedCapFor } from './loading';


interface Seat {
  entity: number;
  driver: boolean;
}
const seats = new Map<number, Seat>(); // Account → aktuelles Fahrzeug
export const seatOf = (c: Character) => seats.get(c.accountId);

function hudData(v: IvVehicle | undefined, ent: number): string {
  // Bestand: beim Einsteigen immer Tank 100 / km 0, die echten Werte kommen mit vehicleGui_requestVehicleData
  const locked = v ? v.locked : GetVehicleDoorLockStatus(ent) >= 2;
  const engine = v ? v.engine : GetIsVehicleEngineRunning(ent);
  return JSON.stringify({ fuel: 100, km: 0, locked, engine });
}

export function onEnter(c: Character, ent: number, driver: boolean): void {
  const p = c.player;
  const v = vehicleByEntity(ent);
  // Phase 2b: Handling-Werte aus dem Balancing an den Fahrer (er simuliert das Fahrzeug) – vor dem Speedcap, weil der
  // Client für den Speedcap die Motor-Endgeschwindigkeit nach dem Handling liest (HANDLING2)
  if (driver) applyHandlingOnEnter(p, ent);
  // SpeedCapScript: nur Fahrer, für jedes Fahrzeug nach Modell
  if (driver) sendSpeedCap(p, ent);
  if (world.eventName === 'halloween' && !c.aduty) {
    v?.setEngine(false, false);
    p.position = p.position;
  }
  if (c.pedId !== 0 || c.fracFight) return;
  if (v) {
    logVehicleEnterExit(c.characterId, v.id, true);
    if (driver) v.lastPos = v.position();
  }
  p.triggerEvent('hud_show', 'VehicleGui', hudData(v, ent));
  p.triggerEvent('vehicleGui_enterVehicle');
  // Bestand: player.GiveWeapon(Unarmed) – Waffe beim Einsteigen weg aus der Hand
  SetCurrentPedWeapon(p.ped, GetHashKey('WEAPON_UNARMED'), true);
}

export async function onExit(c: Character, ent: number, wasDriver: boolean): Promise<void> {
  const p = c.player;
  for (const fn of exitListeners) fn(c, ent, wasDriver);
  p.triggerEvent('setVehicleSpeedCap', 0);
  if (c.pedId !== 0) return;
  if (c.fracFight) return;
  const v = vehicleByEntity(ent);
  if (v) logVehicleEnterExit(c.characterId, v.id, false);
  p.triggerEvent('hud_close', 'VehicleGui');
  p.triggerEvent('vehicleGui_exitVehicle');
  if (wasDriver && v) {
    await Promise.all([v.saveSync(), v.savePosition(true), v.statsDirty ? v.saveStats() : Promise.resolve()]).catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
  }
}

/** Server-Abfrage statt RAGE-Events: jeder geladene Charakter, alle 500 ms */
export async function pollSeats(): Promise<void> {
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    const ped = c.player.ped;
    const ent = GetVehiclePedIsIn(ped, false);
    const prev = seats.get(c.accountId);
    if (prev && prev.entity !== ent) {
      seats.delete(c.accountId);
      // Audit 12.12.2026: nicht awaiten – ein langsames Speichern hielt sonst die Sitzabfrage aller Spieler auf
      void onExit(c, prev.entity, prev.driver).catch((e) => log.error('Aussteigen', e));
    }
    if (ent !== 0 && (!prev || prev.entity !== ent)) {
      const driver = GetPedInVehicleSeat(ent, -1) === ped;
      seats.set(c.accountId, { entity: ent, driver });
      onEnter(c, ent, driver);
    } else if (ent !== 0 && prev) {
      prev.driver = GetPedInVehicleSeat(ent, -1) === ped;
    }
  }
}

/* ---------- Fahren: Strecke, Tank, Motorschaden ---------- */
export function driveStep(v: IvVehicle, driver: Character): void {
  const now = v.position();
  const last = v.lastPos;
  v.lastPos = now;
  const health = GetVehicleEngineHealth(v.entity);
  v.health = Number.isFinite(health) ? health : v.health;
  // DROWN 16.12.2026: <= 0 – der Client setzt ertrunkene Fahrzeuge auf genau 0 (Start ist ab < 1 ohnehin gesperrt)
  if (v.health <= 0) {
    v.health = 0;
    if (v.engine) {
      driver.player.triggerEvent('vehicleGui_changeMotor', false);
      v.setEngine(false, false);
    }
  }
  if (!last) return;
  const meters = Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z);
  if (meters < MIN_STEP_M || meters > MAX_STEP_M) return;
  const km = (meters / 1000) * KM_FACTOR;
  v.km += km;
  // 13.12.2026 (MAINT): leichter Mehrverbrauch bei überfälliger Wartung (Faktor 1 = normal, vehicles/maintenance.ts)
  const minus = km * v.fuelKm * maintenanceFuelFactor(v);
  v.statsDirty = true;
  if (v.fuel - minus <= 0) {
    v.setEngine(false, false);
    v.fuel = 0;
    void v.saveStats().catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
  } else v.fuel -= minus;
}

function driveTick(): void {
  for (const [accId, seat] of seats) {
    if (!seat.driver) continue;
    const v = vehicleByEntity(seat.entity);
    const c = characters.get(accId);
    if (v && c && v.exists()) driveStep(v, c);
  }
}

/* ---------- L / O ---------- */
/** PressLEvent: außerhalb das nächste zugängliche Fahrzeug in 4 m, im Fahrzeug (Fahrer) Vehicles.setDoor */
export function lockKey(p: IvPlayer, c: Character): boolean {
  if (specialLockKey(p, c.accountId)) return true;
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (ent === 0) {
    let best: IvVehicle | undefined;
    let bestDist = 4;
    for (const v of allVehicles()) {
      if (!v.exists()) continue;
      const d = p.distanceTo(v.position());
      if (d > bestDist || !canLockOutside(c, v)) continue;
      best = v;
      bestDist = d;
    }
    if (!best) return false;
    // Bestand: außen ohne Speichern in der DB
    best.setLocked(!best.locked, false);
    setTrunk(best, false); // Audit 12.12.2026: auch den State Bag schließen (sonst bleibt die Klappe sichtbar offen)
    theftRecoveredBy(c, best); // 12.12.2026: Eigentümer/Schlüsselinhaber schließt ab/auf → Diebstahl beendet
    lockFeedback(best.entity, best.locked, p); // 13.12.2026: Hupe + Lichtsignal
    notify(p, 'yellow', 'Fahrzeug', `Das Fahrzeug wurde ${best.locked ? 'abgeschlossen' : 'aufgeschlossen'}!`);
    return true;
  }
  if (GetPedInVehicleSeat(ent, -1) !== p.ped) return false; // nur Fahrer
  const v = vehicleByEntity(ent);
  if (!v) return false; // Job-/Probefahrt-Fahrzeuge kommen mit ihren Systemen
  const access = canUseInside(c, v);
  if (access) {
    v.setLocked(!v.locked, true);
    if (v.locked) setTrunk(v, false); // Audit 12.12.2026: State Bag mitsetzen
    theftRecoveredBy(c, v); // 12.12.2026: Diebstahl beendet
    lockFeedback(v.entity, v.locked, p); // 13.12.2026: innen nur Lichtsignal (ohne Hupe)
    notify(p, 'yellow', 'Fahrzeuginformation', `Das Fahrzeug wurde ${v.locked ? 'Abgeschlossen' : 'Aufgeschlossen'}!`);
  }
  p.triggerEvent('vehicleGui_changeDoor', v.locked);
  return true;
}

/** PressOEvent + Vehicles.setEngine */
export function engineKey(p: IvPlayer, c: Character): void {
  if (world.eventName === 'halloween') return;
  logKeypress(c.characterId, 'O');
  if (specialEngineKey(p, c.accountId)) return;
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (ent === 0 || GetPedInVehicleSeat(ent, -1) !== p.ped) return;
  const v = vehicleByEntity(ent);
  if (!v) return;
  if (v.defect || v.health < 1) return;
  if (!canStartEngine(c, v, adminLevel(p))) return;
  const access = canUseInside(c, v);
  // Business-Schlüssel ohne Tankprüfung wie im Bestand
  if (access && (access === 'business' || v.fuel > 0)) {
    v.setEngine(!v.engine, true);
    notify(p, 'yellow', 'Fahrzeuginformation', `Der Motor wurde ${v.engine ? 'gestartet' : 'ausgeschaltet'}!`);
  }
  p.triggerEvent('vehicleGui_changeMotor', v.engine);
}

/* ---------- Registrierung ---------- */
/**
 * HANDLING2 19.12.2026: wirksamer Speedcap an den Fahrer. Ein Speedcap aus dem Balancing (/balance, ACP) ersetzt den
 * aus `vehicles`; nur dann hebt der Client den Motor an, falls er den Wert sonst nicht erreicht (reach = true).
 */
export function sendSpeedCap(p: IvPlayer, ent: number): void {
  const model = GetEntityModel(ent);
  const override = speedCapOverride(model);
  p.triggerEvent('setVehicleSpeedCap', override ?? speedCapFor(model), override !== null, chipBonusFor(ent)); // CHIPTUNE: +bonus
}

export function registerVehicles(): void {
  setSpeedCapSender(sendSpeedCap);
  setChipSpeedCapRefresh(sendSpeedCap); // CHIPTUNE 19.12.2026
  registerVehicleStorage();
  registerVehicleMenu();
  registerGarages();
  registerDealers();
  registerTuning();
  registerKeys();
  registerSpeedCameras();
  // 12.12.2026: Mietwagen (NPC-Verleih + Firmenflotte) und Fahrzeugdiebstahl – hier statt in main.ts registriert
  registerVehicleRental();
  registerVehicleTheft();
  registerTheftSpawns(); // THEFTSPAWN 15.12.2026
  every('vehicleSeats', 500, pollSeats);
  every('vehicleDrive', DRIVE_TICK_MS, driveTick);
  every('vehicleStats', STATS_SAVE_MS, async () => {
    for (const v of allVehicles()) if (v.statsDirty) await v.saveStats().catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
  });

  onPressL('vehicle', lockKey);
  onClient('press_l', [], async (p) => {
    const c = characterOf(p);
    if (c) await pressL(p, c);
  });
  onClient('press_o', [], (p) => {
    const c = characterOf(p);
    if (c) engineKey(p, c);
  });

  // VehicleGuiEvent.vehicleGui_requestVehicleData (Client fragt alle 2,5 s)
  onClient('vehicleGui_requestVehicleData', [], (p) => {
    const ent = GetVehiclePedIsIn(p.ped, false);
    const v = ent ? vehicleByEntity(ent) : undefined;
    if (!v) return;
    p.triggerEvent('vehicleGui_setVehicleData', JSON.stringify({ fuel: v.fuel, km: v.km, locked: v.locked, engine: v.engine, service: maintenanceHud(v) })); // service: MAINT-Hinweis im HUD
    if (!v.engine) v.setEngine(false, false);
    // Nicht eingereiht (13.12.2026): Abfrage alle 2,5 s, rein synchron (Anzeige) – darf nicht hinter langsamen Handlern stauen.
  }, { serial: false });
  // vehicle_enterCheck: 5 s „steigt gerade ein“ (für andere Systeme)
  onClient('vehicle_enterCheck', [], (p) => {
    const c = characterOf(p);
    if (!c) return;
    c.enterVehicle = true;
    setTimeout(() => (c.enterVehicle = false), 5000);
  });
  // Tür-/Fensterschäden vom Fahrer (kosmetisch, nur gültige Werte; Strecke/Tank/Motor misst der Server)
  onClient('vehicle_drivenKilometers', [arg.num(), arg.num(), arg.num(), ...Array.from({ length: 8 }, () => arg.int(0, 3))] as const, (p, ...rest) => {
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent || GetPedInVehicleSeat(ent, -1) !== p.ped) return;
    const v = vehicleByEntity(ent);
    if (!v) return;
    const d = rest.slice(3) as number[];
    v.doors = d.slice(0, 4).map((x) => (x === 2 ? 2 : 0));
    v.windows = d.slice(4, 8).map((x) => (x === 1 || x === 2 || x === 3 ? x : 3));
    // Nicht eingereiht (13.12.2026): Meldung alle 2,5 s während der Fahrt, rein synchron (kosmetische Schäden).
  }, { serial: false });

  hooks.serverShutdown.add('vehicles', async () => {
    // Neu: Position und Zustand aller ausgeparkten Fahrzeuge sichern (Bestand nur beim Aussteigen des Fahrers)
    // Gesamtprüfung 13.12.2026 (Perf., Fund 1): begrenzt parallel mit Frist statt streng nacheinander; fällt die DB aus,
    // bricht ein einmaliger globaler Test (ShutdownGuard) ab, statt hunderte Fahrzeuge einzeln scheitern zu lassen
    const guard = new ShutdownGuard('Neustart (Fahrzeuge)');
    const list = [...allVehicles()].filter((v) => v.exists());
    const r = await runLimited(
      list,
      VEHICLE_SHUTDOWN_CONCURRENCY,
      async (v) => {
        try {
          await Promise.all([v.savePosition(false), v.saveSync(), v.saveStats()]);
        } catch (e) {
          log.error(`Fahrzeug ${v.id} speichern`, e);
          await guard.dbReachable();
        }
      },
      { deadlineMs: VEHICLE_SHUTDOWN_DEADLINE_MS, shouldStop: () => guard.aborted },
    );
    const missing = [...r.notStarted, ...r.running].map((v) => v.id);
    if (missing.length > 0) log.error(`Neustart: ${missing.length} Fahrzeug(e) nicht gespeichert (${guard.aborted ? 'Datenbank nicht erreichbar' : 'Frist überschritten'}): ${missing.join(', ')}`);
  });
  hooks.playerLeaving.add('vehicles', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    const seat = seats.get(c.accountId);
    seats.delete(c.accountId);
    if (seat?.driver) {
      const v = vehicleByEntity(seat.entity);
      if (v) await Promise.all([v.saveSync(), v.savePosition(true), v.saveStats()]).catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
    }
  });
}

/** Für Tests */
export function clearSeats(): void {
  seats.clear();
}
