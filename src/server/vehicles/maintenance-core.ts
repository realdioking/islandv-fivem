import { roundMoney } from '../../shared/math';
import { spawnType } from './model-type';

/**
 * MAINT Fahrzeugwartung „light“ – reine Logik ohne Natives/DB (13.12.2026, Betreiberwunsch, docs/specs/MAINT-fahrzeugwartung.md).
 *
 * Grundlage ist der vorhandene, serverseitig gemessene Kilometerstand (`IvVehicle.km`, vehicles/index.ts driveStep:
 * Positionsdifferenz des Fahrzeugs alle 2,5 s, Teleport-/Stillstandsfilter, SEC-41). Gespeichert wird je Fahrzeug nur
 * der Kilometerstand der letzten Wartung; „fällig“ ergibt sich aus Kilometerstand − letzter Wartung ≥ Intervall.
 */
export type MaintenanceKind = 'oil' | 'tyres';
export const MAINTENANCE_KINDS: readonly MaintenanceKind[] = ['oil', 'tyres'];
export const KIND_LABEL: Record<MaintenanceKind, string> = { oil: 'Ölwechsel', tyres: 'Reifenwechsel' };

export interface MaintenanceState {
  /** Kilometerstand beim letzten Ölwechsel */
  oilKm: number;
  /** Kilometerstand beim letzten Reifenwechsel */
  tyresKm: number;
}

/** Fahrzeugangaben, die über die Wartung entscheiden (Teilmenge von IvVehicle) */
export interface MaintainableVehicle {
  vehicleType: number;
  maxFuel: number;
  fuelType: number;
  modelName: string;
}

/**
 * Welche Wartungen hat ein Fahrzeug? Nur motorisierte Landfahrzeuge (vehicles.vehicleType 0 Auto/Motorrad, 1 LKW,
 * Tank > 0 – Fahrräder haben im Bestand fuelMax 0), keine Anhänger/Züge. Ölwechsel nicht bei Elektro (fuelType 0).
 * Boote, Helikopter und Flugzeuge: keine Wartung.
 */
export function kindsFor(v: MaintainableVehicle): MaintenanceKind[] {
  if (v.vehicleType !== 0 && v.vehicleType !== 1) return [];
  if (!(v.maxFuel > 0)) return [];
  const t = spawnType(v.modelName, v.vehicleType);
  if (t !== 'automobile' && t !== 'bike') return [];
  return v.fuelType === 0 ? ['tyres'] : ['oil', 'tyres'];
}

export interface KindStatus {
  kind: MaintenanceKind;
  /** Kilometer bis zur Fälligkeit (≤ 0 = überfällig) */
  dueIn: number;
  overdue: boolean;
  /** Kilometerstand, bei dem die Wartung fällig ist */
  dueAt: number;
}

/**
 * Status je Wartungsart. Liegt die letzte Wartung (z. B. nach einer Admin-Korrektur des Kilometerstands) über dem
 * aktuellen Stand, zählt der aktuelle Stand – nie „negativ gefahren“.
 */
export function statusOf(km: number, state: MaintenanceState, kinds: readonly MaintenanceKind[], intervals: Record<MaintenanceKind, number>): KindStatus[] {
  return kinds.map((kind) => {
    const last = Math.min(kind === 'oil' ? state.oilKm : state.tyresKm, km);
    const interval = Math.max(1, intervals[kind]);
    const dueAt = last + interval;
    const dueIn = dueAt - km;
    return { kind, dueIn, overdue: dueIn <= 0, dueAt };
  });
}

/** Mehrverbrauch bei überfälliger Wartung: 1 + Summe der Prozentsätze der überfälligen Arten (nie unter 1) */
export function fuelFactor(status: readonly KindStatus[], percent: Record<MaintenanceKind, number>): number {
  let f = 1;
  for (const s of status) if (s.overdue) f += Math.max(0, percent[s.kind]) / 100;
  return f;
}

/** Kurztext für das Fahrzeug-HUD: '' (alles in Ordnung) oder z. B. „Öl/Reifen“ */
export function hudText(status: readonly KindStatus[]): string {
  const due = status.filter((s) => s.overdue).map((s) => (s.kind === 'oil' ? 'Öl' : 'Reifen'));
  return due.join('/');
}

/** Tausenderpunkte ohne ICU (FXServer-Node hat nicht immer volle Locale-Daten) */
const thousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const formatKm = (km: number): string => `${thousands(km)} km`;
export const formatDollars = (n: number): string => `${thousands(n)} $`;

/** Eine Zeile je Wartungsart für Info/Menü */
export function statusLine(s: KindStatus): string {
  if (s.overdue) return `${KIND_LABEL[s.kind]}: überfällig seit ${formatKm(-s.dueIn)}`;
  return `${KIND_LABEL[s.kind]}: in ${formatKm(s.dueIn)} (bei ${formatKm(s.dueAt)})`;
}

export interface PaymentSplit {
  mechanic: number;
  business: number;
  /** Materialanteil – verlässt den Geldkreislauf (wie Material beim Tuning) */
  material: number;
}

/**
 * Aufteilung eines Mechaniker-Auftrags: Anteil Mechaniker und Anteil Firma (Prozent der Zahlung), Rest Material.
 * Ohne Firma bekommt der Mechaniker auch den Firmenanteil. Summe der Anteile wird auf 100 % begrenzt (der
 * Firmenanteil wird gekürzt). Beträge kaufmännisch gerundet; Material = Preis − ausgezahlte Anteile (nie negativ).
 */
export function splitPayment(price: number, mechanicPercent: number, businessPercent: number, hasBusiness: boolean): PaymentSplit {
  const mp = Math.min(100, Math.max(0, mechanicPercent));
  const bp = Math.min(100 - mp, Math.max(0, businessPercent));
  const total = roundMoney(price);
  let mechanic = roundMoney((total * (hasBusiness ? mp : mp + bp)) / 100);
  let business = hasBusiness ? roundMoney((total * bp) / 100) : 0;
  if (mechanic + business > total) {
    business = Math.max(0, total - mechanic);
    mechanic = Math.min(mechanic, total);
  }
  return { mechanic, business, material: total - mechanic - business };
}
