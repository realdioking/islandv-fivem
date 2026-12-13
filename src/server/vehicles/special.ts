import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { lockFeedback } from './lock-feedback';

/**
 * Sonderfahrzeuge ohne Datenbankeintrag (Bestand: Var.jobVeh mit SharedData id −1002). Sie gehören genau einem Spieler;
 * nur er darf sie mit L/Menü auf- und abschließen und mit O starten (PressLEvent, PressOEvent, MenuVehicleEvent,
 * MenuInVehicleEvent „FALL 1: JOB-FAHRZEUG“). Der Kofferraum lässt sich nicht öffnen.
 */
export interface SpecialVehicle {
  entity: number;
  /** −1002 Job */
  id: number;
  accountId: number;
  locked: boolean;
  engine: boolean;
  /** Text für „Fahrzeuginformation“ */
  info: string;
  lockLabel: string;
}

const byEntity = new Map<number, SpecialVehicle>();

export function addSpecialVehicle(v: SpecialVehicle): void {
  byEntity.set(v.entity, v);
  SetVehicleDoorsLocked(v.entity, v.locked ? 2 : 1);
  const st = Entity(v.entity).state;
  st.set('id', v.id, true);
  st.set('engine', v.engine, true);
}
export function removeSpecialVehicle(entity: number): void {
  byEntity.delete(entity);
  if (DoesEntityExist(entity)) DeleteEntity(entity);
}
export const specialVehicleOf = (entity: number) => byEntity.get(entity);
/** Sonderfahrzeug des Spielers mit dieser Menü-ID */
export function ownSpecialVehicle(accountId: number, id: number): SpecialVehicle | undefined {
  for (const v of byEntity.values()) if (v.accountId === accountId && v.id === id && DoesEntityExist(v.entity)) return v;
  return undefined;
}

export function toggleSpecialLock(p: IvPlayer, v: SpecialVehicle, header = 'Fahrzeuginformation'): void {
  v.locked = !v.locked;
  SetVehicleDoorsLocked(v.entity, v.locked ? 2 : 1);
  if (v.locked) Entity(v.entity).state.set('trunkOpen', false, true);
  lockFeedback(v.entity, v.locked, p); // 13.12.2026: Hupe (nur von außen) + Lichtsignal
  notify(p, 'yellow', header, `Das ${v.lockLabel} wurde ${v.locked ? 'Abgeschlossen' : 'Aufgeschlossen'}!`);
  if (GetVehiclePedIsIn(p.ped, false) === v.entity) p.triggerEvent('vehicleGui_changeDoor', v.locked);
}

/** L im Fahrzeug (Fahrer): true = erledigt */
export function specialLockKey(p: IvPlayer, accountId: number): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  const v = ent ? byEntity.get(ent) : undefined;
  if (!v) return false;
  if (GetPedInVehicleSeat(ent, -1) === p.ped && v.accountId === accountId) toggleSpecialLock(p, v, 'Fahrzeuginformation');
  return true;
}

/** O (Fahrer): true = Sonderfahrzeug behandelt */
export function specialEngineKey(p: IvPlayer, accountId: number): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  const v = ent ? byEntity.get(ent) : undefined;
  if (!v) return false;
  if (GetPedInVehicleSeat(ent, -1) !== p.ped || v.accountId !== accountId) return true;
  v.engine = !v.engine;
  Entity(ent).state.set('engine', v.engine, true);
  notify(p, 'yellow', 'Fahrzeuginformation', `Der Motor wurde ${v.engine ? 'gestartet' : 'ausgeschaltet'}!`);
  p.triggerEvent('vehicleGui_changeMotor', v.engine);
  return true;
}

/** Für Tests */
export function clearSpecialVehicles(): void {
  byEntity.clear();
}
