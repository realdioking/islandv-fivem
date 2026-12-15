/**
 * Streifen und Einsätze (Handler/Fraction/StreifenHandler.cs, EinsatzHandler.cs) – nur im Speicher, wie im Bestand.
 * Bedient werden sie vom Laptop (PLY-11: Streifen-/Einsatz-Apps), der Leitstelle (FRA-05, Fahrzeug-Blips) und dem
 * Fraktionskern (Spezialdienst entfernt aus allen Streifen). Einparken löscht die Streife des Fahrzeugs.
 */
export type StreifenStatus = 'available' | 'busy' | 'unavailable' | string;
export interface Streife {
  id: number;
  name: string;
  vehicleId: number;
  fractionID: number;
  members: string[];
  status: StreifenStatus;
  IsEmergency: boolean;
  CreatedAt: Date;
}

let streifenId = 1;
const streifen: Streife[] = [];
/** createdBy: Ersteller (Special-App-Filter) */
const creator = new Map<number, string>();
/** createdInApp: lsmc, lspd, fib, driving, GOVERMENT, army, special */
const createdIn = new Map<number, string>();

const eqi = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

export const streifenById = (id: number): Streife | undefined => streifen.find((s) => s.id === id);
export const allStreifen = (): Streife[] => [...streifen];
export const streifenByFaction = (fractionID: number): Streife[] => streifen.filter((s) => s.fractionID === fractionID);

export function createStreife(name: string, vehicleId: number, fractionID: number, createdBy = '', createdInApp = ''): Streife {
  const s: Streife = { id: streifenId++, name, vehicleId, fractionID, members: [], status: 'available', IsEmergency: false, CreatedAt: new Date() };
  streifen.push(s);
  if (createdBy) creator.set(s.id, createdBy);
  if (createdInApp) createdIn.set(s.id, createdInApp);
  return s;
}
export function setStreifenStatus(id: number, status: StreifenStatus): void {
  const s = streifenById(id);
  if (s) s.status = status;
}
export function setStreifenEmergency(id: number, on: boolean): void {
  const s = streifenById(id);
  if (s) s.IsEmergency = on;
}
export function updateStreife(id: number, name: string, vehicleId: number): void {
  const s = streifenById(id);
  if (!s) return;
  s.name = name;
  s.vehicleId = vehicleId;
}
export function deleteStreife(id: number): void {
  const i = streifen.findIndex((s) => s.id === id);
  if (i < 0) return;
  streifen.splice(i, 1);
  creator.delete(id);
  createdIn.delete(id);
}
export function wasCreatedBy(id: number, name: string): boolean {
  const c = creator.get(id);
  return !!name && c !== undefined && eqi(c, name);
}
export function wasCreatedInSpecial(id: number): boolean {
  const app = createdIn.get(id);
  if (app !== undefined) return app === 'special';
  // Bestand: Fallback auf das alte Ersteller-Tracking
  return creator.has(id);
}
export const createdInApp = (id: number): string | undefined => createdIn.get(id);

const FRACTION_APP: Record<number, string> = { 1: 'lsmc', 2: 'lspd', 3: 'fib', 4: 'driving', 6: 'GOVERMENT', 7: 'army' };
export function wasCreatedInApp(id: number, appPrefix: string | null | undefined): boolean {
  if (!appPrefix) return !wasCreatedInSpecial(id);
  if (wasCreatedInSpecial(id)) return false;
  const app = createdIn.get(id);
  if (!app) {
    const s = streifenById(id);
    return s ? eqi(FRACTION_APP[s.fractionID] ?? '', appPrefix) : false;
  }
  return eqi(app, appPrefix);
}
export function addStreifenMember(id: number, name: string): void {
  const s = streifenById(id);
  if (s && !s.members.includes(name)) s.members.push(name);
}
export function removeStreifenMember(id: number, name: string): void {
  const s = streifenById(id);
  if (!s) return;
  const i = s.members.indexOf(name);
  if (i >= 0) s.members.splice(i, 1);
}
/** Beim Wechsel in den Spezialdienst: aus allen Streifen austragen */
export function removeMemberFromAll(name: string): boolean {
  if (!name.trim()) return false;
  let changed = false;
  for (const s of streifen) {
    const before = s.members.length;
    s.members = s.members.filter((m) => !m || !eqi(m, name));
    if (s.members.length !== before) changed = true;
  }
  return changed;
}
export const isVehicleInAnyStreifen = (vehicleId: number, fractionID: number) => streifen.some((s) => s.vehicleId === vehicleId && s.fractionID === fractionID);
/** Einparken: Streifen des Fahrzeugs löschen */
export function deleteStreifenByVehicle(vehicleId: number): void {
  for (const s of streifen.filter((x) => x.vehicleId === vehicleId)) deleteStreife(s.id);
}

/* ---------- Einsätze ---------- */
export interface EinsatzStreife {
  streifenId: number;
  streifenName: string;
  members: string[];
}
export interface Einsatz {
  id: number;
  name: string;
  cap: number;
  fractionID: number;
  isFactionInternal: boolean;
  registeredStreifen: EinsatzStreife[];
  createdBy: string;
  createdAt: Date;
  /**
   * SPECIAL-Verwaltung/Einsatz 15.12.2026 (Betreiberwunsch „Einsatz app soll behörden übergreifend sein“): Staatsfraktionen
   * mit Zugriff (Sehen/Eintragen/Marker), immer inkl. der anlegenden Fraktion. Bearbeiten/Löschen bleibt der anlegenden
   * Fraktion vorbehalten (laptop/einsatz.ts). Bestand: intern = nur eigene, sonst alle (EINSATZ_ACCESS_FRACTIONS).
   */
  access: number[];
}
/** Exekutivbehörden mit Einsatz-App: SAPD 2, FIB 3, DOJ/GOV 6, Army 7 (Reihenfolge = Anzeige) */
export const EINSATZ_ACCESS_FRACTIONS: readonly number[] = [2, 3, 6, 7];
/**
 * Zugriffsliste normalisieren: nur Exekutivbehörden, anlegende Fraktion immer dabei, ohne Doppelte, feste Reihenfolge.
 * `requested` undefined = Bestand (intern → nur eigene, sonst alle).
 */
export function normalizeEinsatzAccess(fractionID: number, isFactionInternal: boolean, requested?: readonly number[]): number[] {
  const wanted = new Set<number>(requested === undefined ? (isFactionInternal ? [fractionID] : EINSATZ_ACCESS_FRACTIONS) : requested);
  wanted.add(fractionID);
  const out = EINSATZ_ACCESS_FRACTIONS.filter((f) => wanted.has(f));
  // anlegende Fraktion ohne Einsatz-App (nur Tests/Altdaten) trotzdem aufnehmen
  if (!out.includes(fractionID)) out.unshift(fractionID);
  return out;
}
let einsatzId = 1;
const einsaetze: Einsatz[] = [];

export const einsatzById = (id: number): Einsatz | undefined => einsaetze.find((e) => e.id === id);
/** SPECIAL-Verwaltung/Einsatz 15.12.2026: sichtbar, wenn die Fraktion in der Zugriffsliste steht (Bestand: nicht intern oder eigene) */
export const einsaetzeForFaction = (fractionID: number): Einsatz[] => einsaetze.filter((e) => e.access.includes(fractionID));
export const allEinsaetze = (): Einsatz[] => [...einsaetze];

/** `access` (SPECIAL-Verwaltung/Einsatz 15.12.2026, optional): gewünschte Fraktionen mit Zugriff – ohne Angabe wie im Bestand */
export function createEinsatz(name: string, cap: number, fractionID: number, isFactionInternal: boolean, createdBy: string, access?: readonly number[]): Einsatz {
  const list = normalizeEinsatzAccess(fractionID, isFactionInternal, access);
  // „Fraktionsintern“ = nur die eigene Fraktion hat Zugriff (Bestandsfeld, Anzeige)
  const internal = list.length === 1 && list[0] === fractionID;
  const e: Einsatz = { id: einsatzId++, name, cap, fractionID, isFactionInternal: internal, registeredStreifen: [], createdBy, createdAt: new Date(), access: list };
  einsaetze.push(e);
  return e;
}
export function updateEinsatz(id: number, name: string, cap: number): void {
  const e = einsatzById(id);
  if (!e) return;
  e.name = name;
  e.cap = cap;
}
/**
 * SPECIAL-Verwaltung/Einsatz 15.12.2026 (Betreiberwunsch „Einsatz-Zugriff … Doch änderbar machen“): Zugriffsliste ändern.
 * Liste wird wie beim Anlegen normalisiert (anlegende Fraktion immer dabei). Anmeldungen von Streifen einer Fraktion, die
 * keinen Zugriff mehr hat, werden entfernt – sie könnte sich sonst weder sehen noch austragen und hielte Plätze (Cap) fest.
 * Ausgenommen: Special-Streifen (createdInSpecial), deren Mitglieder sehen Einsätze von SAPD/FIB/GOV/Army unabhängig von der
 * Liste (laptop/einsatz.ts canSeeEinsatz, gtf). Streifen, die es nicht mehr gibt, bleiben unverändert eingetragen.
 * Rückgabe: alte Liste und entfernte Anmeldungen (für Broadcast/Protokoll).
 */
export function setEinsatzAccess(id: number, requested: readonly number[]): { old: number[]; removed: EinsatzStreife[] } | undefined {
  const e = einsatzById(id);
  if (!e) return undefined;
  const old = [...e.access];
  e.access = normalizeEinsatzAccess(e.fractionID, false, requested);
  e.isFactionInternal = e.access.length === 1 && e.access[0] === e.fractionID;
  const removed: EinsatzStreife[] = [];
  e.registeredStreifen = e.registeredStreifen.filter((r) => {
    const s = streifenById(r.streifenId);
    if (!s || e.access.includes(s.fractionID) || wasCreatedInSpecial(s.id)) return true;
    removed.push(r);
    return false;
  });
  return { old, removed };
}
export function deleteEinsatz(id: number): void {
  const i = einsaetze.findIndex((e) => e.id === id);
  if (i >= 0) einsaetze.splice(i, 1);
}
export const registeredCount = (id: number) => einsatzById(id)?.registeredStreifen.reduce((n, s) => n + s.members.length, 0) ?? 0;
export function registerStreife(einsatzId: number, streifenId: number, streifenName: string, members: string[]): boolean {
  const e = einsatzById(einsatzId);
  if (!e || e.registeredStreifen.some((s) => s.streifenId === streifenId)) return false;
  const current = registeredCount(einsatzId);
  if (current >= e.cap || current + members.length > e.cap) return false;
  e.registeredStreifen.push({ streifenId, streifenName, members: [...members] });
  return true;
}
export function unregisterStreife(einsatzId: number, streifenId: number): boolean {
  const e = einsatzById(einsatzId);
  const i = e ? e.registeredStreifen.findIndex((s) => s.streifenId === streifenId) : -1;
  if (!e || i < 0) return false;
  e.registeredStreifen.splice(i, 1);
  return true;
}
export const isStreifeRegistered = (einsatzId: number, streifenId: number) => einsatzById(einsatzId)?.registeredStreifen.some((s) => s.streifenId === streifenId) ?? false;

/** Für Tests */
export function resetStreifen(): void {
  streifen.length = 0;
  einsaetze.length = 0;
  creator.clear();
  createdIn.clear();
  streifenId = 1;
  einsatzId = 1;
}
