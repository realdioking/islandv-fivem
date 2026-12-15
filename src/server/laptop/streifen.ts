import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import * as SH from '../fraction/streifen';
import type { Streife } from '../fraction/streifen';
import { vehicleById } from '../vehicles/vehicle';
import { Fraction } from '../../shared/fractions';
import { rankName } from '../interaction/documents';
import { fractionCodename, fractionCodenameFromRow } from '../fraction/service-identity';
import { logService, logSpecialAction, type ServiceAction } from '../fraction/service-log';
import { isArmyPatrolActive, onPatrolClearanceChanged } from '../fraction/army-patrol';
import { specialUnitAccess } from '../fraction/special-unit';

/**
 * Streifen-Aktion protokollieren: Dienstprotokoll wie bisher (LAPSTAFF 14.12.2026) und – SPECIAL-Verwaltung 15.12.2026 –
 * im Special Duty zusätzlich im Special-Duty-Protokoll der Unit (Special Units › Verwaltung › Protokoll).
 */
function logPatrol(c: Character, action: ServiceAction, detail: string, target: string): void {
  logService(c, action, detail, target);
  if (c.specialduty) logSpecialAction(c, action, detail, target);
}

/**
 * PLY-11 Laptop – Streifen-App (RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs). Datenhaltung: fraction/streifen.ts
 * (StreifenHandler). Die fraktionsspezifischen Delegations-Events (laptop_lspd_streifen_* usw., LaptopSpecialEvent:
 * LoadStreifenSpecial/CreateStreifenSpecial) rufen die hier exportierten Funktionen auf.
 *
 * Abweichungen mit Grund (Sicherheit):
 * - Alle Aktionen nur im Dienst einer Fraktion 1–10 (die Streifen-Apps gibt es nur im Dienst; Gangs haben keine).
 *   Laden ohne Dienst liefert leere Listen.
 * - Orten/Anforderung nur für Streifen, die der Spieler auch sehen darf (Bestand: jede Streifen-ID).
 * - appPrefix vom Client nur aus den bekannten Fraktions-Apps; "special" nur über den Spezialdienst.
 * - Alle Queries parametrisiert.
 * Bug-Fix: Entfernen eines Mitglieds mit anderer Groß-/Kleinschreibung entfernte nichts (Remove ist ordinal).
 *
 * Leitstellen-Fahrzeugblips (Objects/LeitstelleBlips.cs) gehören zu FRA-05: dafür gibt es onStreifenChanged().
 */
const log = createLogger('laptop:streifen');

export const PREFIX_FACTION: Record<string, number> = { lsmc: 1, lspd: 2, fib: 3, driving: 4, GOVERMENT: 6, army: 7 };
const FACTION_PREFIX: Record<number, string> = { 1: 'lsmc', 2: 'lspd', 3: 'fib', 4: 'driving', 6: 'GOVERMENT', 7: 'army' };
/** fractionID → App-Präfix ("" wenn keine) */
export const appPrefixFor = (fractionId: number): string => FACTION_PREFIX[fractionId] ?? '';
/** GetFactionIdForPrefix (null für special/unbekannt) */
export const factionIdForPrefix = (prefix: string | null | undefined): number | null => (prefix && Object.prototype.hasOwnProperty.call(PREFIX_FACTION, prefix) ? PREFIX_FACTION[prefix]! : null);

/* ---------- Leitstellen-Hook (FRA-05) ---------- */
export interface StreifenChange {
  /** create: UpdateBlipsForAllLeitstelle; update/status/delete: zuerst RemoveVehicleBlipForAllClients(removeBlipVehicleIds), dann Update */
  kind: 'create' | 'update' | 'status' | 'delete';
  streifenId: number;
  removeBlipVehicleIds: number[];
}
const changeListeners: ((c: StreifenChange) => void)[] = [];
/** Leitstelle (FRA-05) hängt sich hier ein, um die Fahrzeugblips neu zu senden */
export function onStreifenChanged(fn: (c: StreifenChange) => void): void {
  changeListeners.push(fn);
}
function changed(c: StreifenChange): void {
  for (const fn of changeListeners) {
    try {
      fn(c);
    } catch (e) {
      log.error('onStreifenChanged-Listener fehlgeschlagen', e);
    }
  }
}

/* ---------- Mitfahrt (Betreiberwunsch 12.12.2026) ---------- */
/**
 * Streife ohne eigenes Fahrzeug, die bei einer anderen Fraktion mitfährt: vehicleId = −Fraktions-ID
 * (z. B. −3 = Mitfahrt beim FIB). Solche Streifen lassen sich nicht orten und haben keinen Leitstellen-Blip.
 */
export const RIDE_ALONG: Readonly<Record<number, string>> = { 1: 'LSMC', 2: 'SAPD', 3: 'FIB', 6: 'GOV', 7: 'ARMY' };
export const rideAlongFraction = (vehicleId: number): number => (vehicleId < 0 ? -vehicleId : 0);
export const rideAlongLabel = (vehicleId: number): string | null => {
  const f = rideAlongFraction(vehicleId);
  return f > 0 && Object.hasOwn(RIDE_ALONG, f) ? `Mitfahrt bei ${RIDE_ALONG[f]}` : null;
};
/** Fahrzeugwahl prüfen; Fehlertext oder null */
async function vehicleChoiceError(c: Character, vehicleId: number, currentVehicleId?: number): Promise<string | null> {
  if (vehicleId === currentVehicleId) return null;
  if (vehicleId < 0) {
    const f = rideAlongFraction(vehicleId);
    if (!Object.hasOwn(RIDE_ALONG, f) || f === c.fractionId) return 'Ungültige Mitfahrt-Auswahl!';
    return null;
  }
  if (!(await vehicleUsable(vehicleId, c.fractionId))) return 'Fahrzeug existiert nicht oder ist eingeparkt!';
  if (SH.isVehicleInAnyStreifen(vehicleId, c.fractionId)) return 'Fahrzeug ist bereits in einer Streife!';
  return null;
}

/** Audit 12.12.2026: direkt vor dem Anlegen/Ändern erneut prüfen (vehicleChoiceError wartet auf die DB) */
function vehicleTakenNow(c: Character, vehicleId: number, currentVehicleId?: number): boolean {
  return vehicleId > 0 && vehicleId !== currentVehicleId && SH.isVehicleInAnyStreifen(vehicleId, c.fractionId);
}

/* ---------- Hilfen ---------- */
const upper = (s: string) => s.toUpperCase();
export const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
/** Online-Charakter per "Vorname Nachname" (OrdinalIgnoreCase) */
export function onlineByName(name: string): Character | undefined {
  const n = upper(name);
  for (const c of characters.values()) if (upper(fullName(c)) === n) return c;
  return undefined;
}
/**
 * GetCodename. Bestand: erster gesetzter Codename über alle vier Spalten. 13.12.2026: Codename der eigenen Fraktion wie
 * alle anderen Anzeigen (Funk-HUD, Notrufe) – ein Codename aus einer früheren Fraktion erschien sonst nur hier.
 */
export function codenameOf(c: Character | undefined): string {
  return c ? fractionCodename(c) : '';
}
export type CodenameCache = Map<string, Promise<string>>;
/** GetCodenameFromDB: nur wenn specialduty in der DB gesetzt ist; Codename der eigenen Fraktion (13.12.2026, s. codenameOf) */
export function codenameFromDb(name: string, cache?: CodenameCache): Promise<string> {
  const key = upper(name.trim());
  const hit = cache?.get(key);
  if (hit) return hit;
  const pr = (async () => {
    if (!name.trim()) return '';
    const t = name.trim();
    const i = t.indexOf(' ');
    if (i < 0) return '';
    const first = t.slice(0, i);
    const last = t.slice(i + 1).trimStart();
    if (!first || !last) return '';
    try {
      const [r] = await db().query(
        'SELECT `fractionID`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`, `specialduty` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1',
        [first, last],
      );
      if (!r) return '';
      if (!(r.specialduty === true || Number(r.specialduty) === 1)) return '';
      return fractionCodenameFromRow(r);
    } catch (e) {
      log.error(`[Streifen] Fehler beim Abrufen des Codename aus DB für '${name}'`, e);
    }
    return '';
  })();
  cache?.set(key, pr);
  return pr;
}
/** Newtonsoft-Serialisierung eines lokalen DateTime ("o" ohne Nullen am Ende: 2026-12-12T10:11:12.12+01:00) */
export function netDate(d: Date): string {
  const pad = (n: number, l = 2) => String(n).padStart(l, '0');
  const frac = `${pad(d.getMilliseconds(), 3)}0000`.replace(/0+$/, '');
  const off = -d.getTimezoneOffset();
  const ao = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${frac ? `.${frac}` : ''}${off >= 0 ? '+' : '-'}${pad(Math.floor(ao / 60))}:${pad(ao % 60)}`
  );
}

/** Sicherheit: Streifen-Aktionen nur im Dienst einer Fraktion mit Streifen-App (1–10) */
export const inStreifenService = (c: Character) => c.duty && c.fractionId >= 1 && c.fractionId <= 10;

/**
 * HasCrossFactionStreifenAccess. STREIFENFIB 15.12.2026 (Betreiber: „nur FIB-Mitglieder dürfen alle Streifen von allen
 * Behörden, außer Special Unit, sehen“): Fremde Streifen sieht nur noch das FIB, in jedem Rang (vorher FIB ab Rang 8,
 * Leitung ab Rang 10 von SAPD/FIB/DOJ/Army und – state-cross.ts – jeder Staatsfraktion). Alle anderen sehen nur die
 * eigene Fraktion (dazu wie bisher die Partnerstreifen SAPD ↔ Army bei Freigabe). Special-Streifen bleiben getrennt
 * (eigene Ansicht, specialUnitAccess).
 */
export function hasCrossFactionStreifenAccess(c: Character | undefined, target: number): boolean {
  if (!c) return false;
  if (c.fractionId === target) return true;
  return c.fractionId === Fraction.FIB && STREIFEN_APP_FRACTIONS.includes(target);
}

/* ---------- Tablet-App „Streifen“ (TABLETAPPS 15.12.2026) ---------- */
/**
 * Betreiberwunsch 15.12.2026: Streifen ist eine eigene Tablet-App statt eines Reiters in den Fraktions-Apps
 * (docs/specs/TABLETAPPS-streifen-einsatz-akten.md). Fraktionen mit eigener Fraktions-App und Streifen-Reiter, in der
 * Reihenfolge der Auswahl in der App.
 */
export const STREIFEN_APP_FRACTIONS: readonly number[] = [Fraction.SAMD, Fraction.SAPD, Fraction.FIB, Fraction.DMV, Fraction.DOJ, Fraction.ARMY];
/** Bezeichnung je Fraktion wie die Fraktions-App auf dem Tablet (laptop/core.ts) */
export const STREIFEN_APP_LABEL: Readonly<Record<number, string>> = { 1: 'SAMD', 2: 'SAPD', 3: 'FIB', 4: 'DMV', 6: 'GOV', 7: 'U.S.ARMY' };

/**
 * TABLETAPPS 15.12.2026: Fraktionen, deren Streifen der Spieler in der Streifen-App sehen darf – genau die Fraktions-Apps,
 * in denen er bis 15.12.2026 den Reiter „Streifen“ sah: die eigene (immer zuerst), dazu als Leitung ab Rang 10 einer
 * Staatsfraktion alle anderen Staatsfraktionen (state-cross.ts) und das FIB ab Rang 8 die Fraktionen 1/2/4/6/7. Gleiche
 * Regel wie beim Laden (hasCrossFactionStreifenAccess), nur im Dienst einer Fraktion 1–10 (inStreifenService).
 * Partnerstreifen SAPD ↔ Army bei Freigabe hängen wie bisher an der eigenen Liste (patrolPartnerForViewer).
 */
export function streifenAppContexts(c: Character | undefined): number[] {
  if (!c || !inStreifenService(c)) return [];
  const out: number[] = [];
  if (STREIFEN_APP_FRACTIONS.includes(c.fractionId)) out.push(c.fractionId);
  for (const f of STREIFEN_APP_FRACTIONS) if (f !== c.fractionId && hasCrossFactionStreifenAccess(c, f)) out.push(f);
  return out;
}

/** Sicherheit (neu): darf der Spieler diese Streife sehen (Orten/Anforderung)? */
export function canAccessStreife(c: Character, s: Streife): boolean {
  if (!inStreifenService(c)) return false;
  // SUZUGRIFF 15.12.2026: Special-Streifen nur mit Special-Zugriff (vorher eigene Fraktion oder gtf ohne Special Duty)
  if (SH.wasCreatedInSpecial(s.id)) return specialUnitAccess(c);
  if (s.fractionID === Fraction.FIB && c.fractionId === Fraction.SAMD) return false;
  return hasCrossFactionStreifenAccess(c, s.fractionID);
}

const sendEmpty = (p: IvPlayer) => {
  p.triggerEvent('laptop_streifen_setData', 'streifen', '[]');
  p.triggerEvent('laptop_streifen_setData', 'vehicles', '[]');
};

/** Audit 12.12.2026: Fahrzeugnamen aus der DB kurz zwischenspeichern (Broadcasts fragten je Streife und Empfänger ab) */
const VEHICLE_NAME_TTL_MS = 10 * 60 * 1000;
const vehicleNameCache = new Map<number, { name: string | null; until: number }>();

async function vehicleNameFromDb(vehicleId: number): Promise<string | null> {
  const ride = rideAlongLabel(vehicleId);
  if (ride || vehicleId <= 0) return ride;
  const hit = vehicleNameCache.get(vehicleId);
  if (hit && hit.until > Date.now()) return hit.name;
  const name = await vehicleNameQuery(vehicleId);
  vehicleNameCache.set(vehicleId, { name, until: Date.now() + VEHICLE_NAME_TTL_MS });
  return name;
}
/** Nur für Tests */
export function clearVehicleNameCache(): void {
  vehicleNameCache.clear();
}

async function vehicleNameQuery(vehicleId: number): Promise<string | null> {
  const [r] = await db().query(
    'SELECT `vehicles`.`displayName` FROM `character_vehicles` INNER JOIN `vehicles` ON `character_vehicles`.`vehicleID` = `vehicles`.`id` WHERE `character_vehicles`.`id` = ? LIMIT 1',
    [vehicleId],
  );
  return r && r.displayName !== null && r.displayName !== undefined ? String(r.displayName) : null;
}

/** Mitglieder-Anzeige: specialduty-Mitglieder als Codename (online aus dem Charakter, offline aus der DB) */
async function displayMembers(members: string[], cache: CodenameCache): Promise<string[]> {
  const out = [...members];
  for (let i = 0; i < out.length; i++) {
    const name = out[i]!;
    const online = onlineByName(name);
    let cn = '';
    if (online && online.specialduty) cn = codenameOf(online);
    else if (!online) cn = await codenameFromDb(name, cache);
    if (cn) out[i] = cn;
  }
  return out;
}

/** Rang je Mitglied (gleiche Reihenfolge wie members; Betreiberwunsch 12.12.2026). Offline/unbekannt → "" */
function memberRanks(members: string[]): string[] {
  return members.map((m) => {
    const o = onlineByName(m);
    return o && o.fractionId > 0 ? rankName(o.fractionId, o.fracRank) : '';
  });
}

/* ---------- Gemeinsame Streifenansicht SAPD ↔ Army (ARMYPAT-Ergänzung 15.12.2026) ---------- */
/**
 * Betreiberwunsch 15.12.2026: Solange die Army-Streifendienst-Freigabe aktiv ist (fraction/army-patrol.ts, DEFCON oder
 * manuell), zeigt der Streifen-Reiter der SAPD-App zusätzlich die Army-Streifen und der Reiter der Army-App die
 * SAPD-Streifen – nur zur Ansicht, in Fraktionsfarbe unterschieden (UI). Bearbeiten/Beitreten bleibt serverseitig der
 * eigenen Fraktion vorbehalten (ownStreife, addMember), Orten/Anfordern weiterhin nur mit canAccessStreife.
 * FIB ist bewusst nicht Partner: der Wunsch nennt nur die PD-App (SAPD) und die Army (Spec ARMYPAT, Abschnitt
 * „Gemeinsame Streifenansicht“).
 */
export const PATROL_PARTNER: Readonly<Record<number, number>> = { [Fraction.SAPD]: Fraction.ARMY, [Fraction.ARMY]: Fraction.SAPD };

/** Partnerfraktion, deren Streifen in der App von appFaction mit angezeigt werden – null ohne Freigabe/Partner */
export function patrolPartnerFor(appFaction: number): number | null {
  if (!isArmyPatrolActive() || !Object.hasOwn(PATROL_PARTNER, appFaction)) return null;
  return PATROL_PARTNER[appFaction]!;
}

/**
 * Partner für einen Betrachter: nur Mitglieder der App-Fraktion in ihrer eigenen App (Datensparsamkeit; die Leitung
 * anderer Fraktionen mit App-Einsicht sieht die Partner-App ohnehin direkt). Nur der Standard-Präfix der Fraktion.
 */
export function patrolPartnerForViewer(c: Pick<Character, 'fractionId'> | undefined, appFaction: number, appPrefix: string): number | null {
  if (!c || c.fractionId !== appFaction || appPrefix !== appPrefixFor(appFaction)) return null;
  return patrolPartnerFor(appFaction);
}

async function streifenItem(s: Streife, cache: CodenameCache, partner: boolean): Promise<Record<string, unknown>> {
  const dict: Record<string, unknown> = {
    id: s.id,
    name: s.name,
    vehicleId: s.vehicleId,
    fractionID: s.fractionID,
    members: await displayMembers(s.members, cache),
    memberRanks: memberRanks(s.members),
    status: s.status ?? 'available',
    IsEmergency: s.IsEmergency,
    CreatedAt: netDate(s.CreatedAt),
    createdInSpecial: SH.wasCreatedInSpecial(s.id),
    rideAlong: s.vehicleId < 0,
  };
  // ARMYPAT-Ergänzung 15.12.2026: Streife der Partnerfraktion (nur Ansicht)
  if (partner) dict.partner = true;
  let vehicleName: string | null = null;
  const v = vehicleById(s.vehicleId);
  if (v) vehicleName = v.displayName;
  else {
    try {
      vehicleName = await vehicleNameFromDb(s.vehicleId);
    } catch (e) {
      log.error(`[Streifen] Fehler beim Abrufen des displayName für Fahrzeug-ID ${s.vehicleId}`, e);
    }
  }
  dict.vehicleName = vehicleName ?? `Fahrzeug-ID ${s.vehicleId}`;
  return dict;
}

const appStreifen = (fractionId: number, appPrefix: string): Streife[] =>
  SH.streifenByFaction(fractionId).filter((s) => !SH.wasCreatedInSpecial(s.id) && SH.wasCreatedInApp(s.id, appPrefix));

/** partner (ARMYPAT-Ergänzung 15.12.2026): Streifen dieser Fraktion (aus deren eigener App) mit `partner: true` anhängen */
async function streifenJson(fractionId: number, appPrefix: string, cache: CodenameCache, partner: number | null = null): Promise<string> {
  const out: Record<string, unknown>[] = [];
  for (const s of appStreifen(fractionId, appPrefix)) out.push(await streifenItem(s, cache, false));
  if (partner !== null) for (const s of appStreifen(partner, appPrefixFor(partner))) out.push(await streifenItem(s, cache, true));
  return JSON.stringify(out);
}

/** SendStreifen(player, appPrefix): Streifen der eigenen Fraktion */
export async function sendStreifen(p: IvPlayer, appPrefix = '', cache: CodenameCache = new Map()): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  const prefix = appPrefix || appPrefixFor(c.fractionId);
  // TABLETAPPS 15.12.2026: 3. Argument = Fraktion der Liste, damit die Streifen-App Listen anderer Fraktionen (Einsicht der
  // Leitung/des FIB) nicht in die gerade gewählte Ansicht übernimmt; die übrigen Empfänger lesen nur die ersten beiden
  p.triggerEvent('laptop_streifen_setData', 'streifen', await streifenJson(c.fractionId, prefix, cache, patrolPartnerForViewer(c, c.fractionId, prefix)), c.fractionId);
}
/** SendStreifen(player, factionId, appPrefix): Streifen einer bestimmten Fraktion */
export async function sendStreifenFor(p: IvPlayer, factionId: number, appPrefix = '', cache: CodenameCache = new Map()): Promise<void> {
  const prefix = appPrefix || appPrefixFor(factionId);
  // TABLETAPPS 15.12.2026: Fraktion der Liste als 3. Argument (siehe sendStreifen)
  p.triggerEvent('laptop_streifen_setData', 'streifen', await streifenJson(factionId, prefix, cache, patrolPartnerForViewer(characterOf(p), factionId, prefix)), factionId);
}

/** SendVehicles: ausgeparkte Fraktionsfahrzeuge */
export async function sendVehicles(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  // 12.12.2026: mit Modellname für die Auswahlliste; Mitfahrt-Optionen (ohne eigene Fraktion) für die App
  const rows = await db().query(
    'SELECT cv.`id`, cv.`numberPlate`, v.`displayName` FROM `character_vehicles` cv LEFT JOIN `vehicles` v ON v.`id` = cv.`vehicleID` WHERE cv.`fractionID` = ? AND cv.`inGarage` = 0 ORDER BY cv.`id`',
    [c.fractionId],
  );
  const vehicles = rows.map((r) => ({
    id: Number(r.id),
    numberPlate: String(r.numberPlate ?? ''),
    name: String(r.displayName ?? ''),
    inStreife: SH.isVehicleInAnyStreifen(Number(r.id), c.fractionId),
  }));
  const rideAlong = Object.entries(RIDE_ALONG)
    .filter(([f]) => Number(f) !== c.fractionId)
    .map(([f, label]) => ({ id: -Number(f), name: `Mitfahrt bei ${label}` }));
  p.triggerEvent('laptop_streifen_setData', 'vehicles', JSON.stringify({ vehicles, rideAlong }));
}

/**
 * SendStreifenSpecial: alle im Special-Tab erstellten Streifen (fraktionsübergreifend). SPECIAL-Verwaltung 15.12.2026:
 * Empfänger ist die Ansicht „Special Units“ der Streifen-App (Client: laptop_special_setStreifen → STREIFENAPP).
 */
export async function sendStreifenSpecial(p: IvPlayer, c: Character, cache: CodenameCache = new Map()): Promise<void> {
  if (!specialUnitAccess(c)) return; // SUZUGRIFF 15.12.2026 (vorher gtf)
  p.triggerEvent('laptop_special_setStreifen', 'streifen', await streifenSpecialJson(cache));
}

async function streifenSpecialJson(cache: CodenameCache): Promise<string> {
  const out: Record<string, unknown>[] = [];
  for (const s of SH.allStreifen().filter((x) => SH.wasCreatedInSpecial(x.id))) {
    let vehicleName = 'Unbekannt';
    const v = vehicleById(s.vehicleId);
    if (v) vehicleName = v.displayName;
    else {
      try {
        vehicleName = (await vehicleNameFromDb(s.vehicleId)) ?? vehicleName;
      } catch (e) {
        log.error(`[Streifen] Fehler beim Abrufen des displayName für Fahrzeug-ID ${s.vehicleId}`, e);
      }
    }
    out.push({
      id: s.id,
      name: s.name,
      vehicleId: s.vehicleId,
      vehicleName,
      fractionID: s.fractionID,
      members: await displayMembers(s.members, cache),
      memberRanks: memberRanks(s.members),
      status: s.status ?? 'available',
      IsEmergency: s.IsEmergency,
      CreatedAt: netDate(s.CreatedAt),
      createdInSpecial: true,
      rideAlong: s.vehicleId < 0,
    });
  }
  return JSON.stringify(out);
}

/** BroadcastStreifen: an alle, die die Streifen der Fraktion sehen dürfen */
export async function broadcastStreifen(targetFactionId: number): Promise<void> {
  // Audit 12.12.2026: Eigene Fraktion und Fremdzugriff erhalten dieselbe Liste (Fraktion + deren App-Präfix) –
  // JSON einmal bauen statt je Empfänger (vorher N×M DB-Abfragen)
  // ARMYPAT-Ergänzung 15.12.2026: Bei aktiver Army-Streifendienst-Freigabe erhalten die eigene Fraktion und die
  // Partnerfraktion (SAPD ↔ Army) ihre App-Liste samt Partnerstreifen – jeder Empfänger weiterhin genau eine Liste.
  const partner = patrolPartnerFor(targetFactionId);
  const lists = new Map<string, Promise<string>>();
  const listFor = (faction: number, withPartner: number | null): Promise<string> => {
    const key = `${faction}:${withPartner ?? ''}`;
    let pr = lists.get(key);
    if (!pr) {
      pr = streifenJson(faction, appPrefixFor(faction), new Map(), withPartner);
      lists.set(key, pr);
    }
    return pr;
  };
  for (const ch of [...characters.values()]) {
    try {
      if (!ch?.player || !ch.player.exists) continue;
      // Gesamtprüfung 13.12.2026: nur im Dienst wie beim Laden (loadStreifen/loadStreifenFor) – vorher erhielten auch
      // Mitglieder und Fremdzugriffe (z. B. FIB ab Rang 8) außer Dienst jede Änderung
      if (!inStreifenService(ch)) continue;
      let json: string;
      // TABLETAPPS 15.12.2026: Fraktion der gesendeten Liste als 3. Argument (Streifen-App)
      let listFaction = targetFactionId;
      if (ch.fractionId === targetFactionId) json = await listFor(targetFactionId, partner);
      else if (partner !== null && ch.fractionId === partner) {
        json = await listFor(partner, targetFactionId);
        listFaction = partner;
      } else {
        // LSMC sieht nie FIB-Streifen (einseitig)
        if (targetFactionId === 3 && ch.fractionId === Fraction.SAMD) continue;
        if (!hasCrossFactionStreifenAccess(ch, targetFactionId)) continue;
        json = await listFor(targetFactionId, null);
      }
      if (ch.player.exists) ch.player.triggerEvent('laptop_streifen_setData', 'streifen', json, listFaction);
      // TABLETAPPS 15.12.2026: Leitung der Partnerfraktion (Einsicht ab Rang 10) kann in der Streifen-App die Ansicht der
      // geänderten Fraktion offen haben – die eigene Liste oben trägt deren Fraktion nicht, daher die Liste der Fraktion
      // zusätzlich (bisher übernahm die Fraktions-App die Partnerstreifen aus der eigenen Liste)
      if (listFaction !== targetFactionId && hasCrossFactionStreifenAccess(ch, targetFactionId) && ch.player.exists) {
        ch.player.triggerEvent('laptop_streifen_setData', 'streifen', await listFor(targetFactionId, null), targetFactionId);
      }
    } catch (e) {
      log.error('BroadcastStreifen fehlgeschlagen', e);
    }
  }
}

/**
 * ARMYPAT-Ergänzung 15.12.2026: Freigabe erteilt/entzogen → SAPD und Army im Dienst erhalten ihre App-Liste neu
 * (mit bzw. ohne Partnerstreifen), damit fremde Streifen sofort erscheinen bzw. aus offenen Laptops verschwinden.
 */
export async function pushPartnerStreifen(): Promise<void> {
  const lists = new Map<number, Promise<string>>();
  for (const ch of [...characters.values()]) {
    try {
      if (!ch?.player || !ch.player.exists || !inStreifenService(ch) || !Object.hasOwn(PATROL_PARTNER, ch.fractionId)) continue;
      const f = ch.fractionId;
      let pr = lists.get(f);
      if (!pr) {
        pr = streifenJson(f, appPrefixFor(f), new Map(), patrolPartnerFor(f));
        lists.set(f, pr);
      }
      const json = await pr;
      if (ch.player.exists) ch.player.triggerEvent('laptop_streifen_setData', 'streifen', json, f); // TABLETAPPS 15.12.2026: Fraktion der Liste
    } catch (e) {
      log.error('Streifen-Partneransicht nicht aktualisiert', e);
    }
  }
}
/** BroadcastStreifenSpecial: an alle mit Special-Zugriff (SUZUGRIFF 15.12.2026, vorher gtf) */
export async function broadcastStreifenSpecial(): Promise<void> {
  // Audit 12.12.2026: Liste ist für alle gleich – einmal bauen
  let json: string | undefined;
  for (const ch of [...characters.values()]) {
    try {
      // Gesamtprüfung 13.12.2026: nur im Dienst wie beim Laden (loadStreifenSpecial)
      if (!ch?.player || !ch.player.exists || !specialUnitAccess(ch) || !inStreifenService(ch)) continue;
      json ??= await streifenSpecialJson(new Map());
      if (ch.player.exists) ch.player.triggerEvent('laptop_special_setStreifen', 'streifen', json);
    } catch (e) {
      log.error('BroadcastStreifenSpecial fehlgeschlagen', e);
    }
  }
}
const broadcastFor = (streifenId: number, fractionId: number, wasSpecial = SH.wasCreatedInSpecial(streifenId)) =>
  wasSpecial ? broadcastStreifenSpecial() : broadcastStreifen(fractionId);

/** Fahrzeug existiert, gehört zur Fraktion und ist ausgeparkt */
async function vehicleUsable(vehicleId: number, fractionId: number): Promise<boolean> {
  const rows = await db().query('SELECT `id` FROM `character_vehicles` WHERE `id` = ? AND `fractionID` = ? AND `inGarage` = 0', [vehicleId, fractionId]);
  return rows.length > 0;
}

/* ---------- Aktionen (auch für die Delegations-Events der Fraktions-Apps) ---------- */

/** laptop_streifen_load */
export async function loadStreifen(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  if (!inStreifenService(c)) return sendEmpty(p);
  await sendStreifen(p, appPrefixFor(c.fractionId));
  await sendVehicles(p);
}

/** laptop_streifen_loadFor: Streifen der Fraktion des Laptop-Präfixes */
export async function loadStreifenFor(p: IvPlayer, prefix: string): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  if (!inStreifenService(c)) return sendEmpty(p);
  const target = factionIdForPrefix(prefix);
  if (target === null || target <= 0) {
    await sendStreifen(p, prefix);
    await sendVehicles(p);
    return;
  }
  if (!hasCrossFactionStreifenAccess(c, target)) return sendEmpty(p);
  await sendStreifenFor(p, target, prefix);
  if (c.fractionId === target) await sendVehicles(p);
  else p.triggerEvent('laptop_streifen_setData', 'vehicles', '[]');
}

/** LoadStreifenSpecial (laptop_special_streifenActive) */
export async function loadStreifenSpecial(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  if (!specialUnitAccess(c) || !inStreifenService(c)) return sendEmpty(p); // SUZUGRIFF 15.12.2026 (vorher gtf)
  await sendStreifenSpecial(p, c);
  await sendVehicles(p);
}

/** laptop_streifen_create */
export async function createStreifen(p: IvPlayer, name: string, vehicleId: number, appPrefix = ''): Promise<void> {
  const c = characterOf(p);
  if (!c || !inStreifenService(c)) return;
  if (!name || !name.trim()) return notify(p, 'red', 'Streifen', 'Name ungültig!');
  const vehicleError = await vehicleChoiceError(c, vehicleId);
  if (vehicleError) return notify(p, 'red', 'Streifen', vehicleError);
  // In der App einer anderen Fraktion nur ansehen, orten und anfordern – keine Streife anlegen
  const appFaction = factionIdForPrefix(appPrefix);
  if (!c.specialduty && appFaction !== null && appFaction !== c.fractionId) return notify(p, 'red', 'Streifen', 'Streifen kannst du nur in der App deiner Fraktion erstellen!');
  let prefix: string;
  if (c.specialduty) prefix = 'special';
  // Sicherheit: nur bekannte Fraktions-Apps; sonst aus der Fraktion ableiten
  else prefix = appPrefix && Object.prototype.hasOwnProperty.call(PREFIX_FACTION, appPrefix) ? appPrefix : appPrefixFor(c.fractionId);
  if (!inStreifenService(c)) return;
  if (vehicleTakenNow(c, vehicleId)) return notify(p, 'red', 'Streifen', 'Fahrzeug ist bereits in einer Streife!');
  const s = SH.createStreife(name.trim(), vehicleId, c.fractionId, '', prefix);
  logPatrol(c, 'patrol_create', '', s.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  changed({ kind: 'create', streifenId: s.id, removeBlipVehicleIds: [] });
  notify(p, 'green', 'Streifen', 'Streife erstellt!');
  p.triggerEvent('laptop_streifen_closeCreateModal');
  if (prefix === 'special') {
    await sendStreifenSpecial(p, c);
    await broadcastStreifenSpecial();
  } else {
    await sendStreifen(p, prefix);
    await broadcastStreifen(c.fractionId);
  }
}

/** CreateStreifenSpecial (laptop_special_streifen_create): nur im Spezialdienst, Ersteller wird Mitglied */
export async function createStreifenSpecial(p: IvPlayer, name: string, vehicleId: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inStreifenService(c)) return;
  if (!c.specialduty) return notify(p, 'red', 'Streifen', 'Du musst im Spezialdienst sein, um Streifen zu erstellen!');
  if (!name || !name.trim()) return notify(p, 'red', 'Streifen', 'Name ungültig!');
  const vehicleError = await vehicleChoiceError(c, vehicleId);
  if (vehicleError) return notify(p, 'red', 'Streifen', vehicleError);
  if (!inStreifenService(c) || !c.specialduty) return;
  if (vehicleTakenNow(c, vehicleId)) return notify(p, 'red', 'Streifen', 'Fahrzeug ist bereits in einer Streife!');
  const creatorName = fullName(c);
  const s = SH.createStreife(name.trim(), vehicleId, c.fractionId, creatorName, 'special');
  SH.addStreifenMember(s.id, fullName(c));
  logPatrol(c, 'patrol_create', 'Spezialdienst', s.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  changed({ kind: 'create', streifenId: s.id, removeBlipVehicleIds: [] });
  notify(p, 'green', 'Streifen', 'Streife erstellt!');
  await sendStreifenSpecial(p, c);
  p.triggerEvent('laptop_streifen_closeCreateModal');
  await broadcastStreifenSpecial();
}

/** Eigene Streife (Fraktion) im Dienst, sonst undefined */
function ownStreife(c: Character | undefined, streifenId: number): Streife | undefined {
  if (!c || !inStreifenService(c)) return undefined;
  const s = SH.streifenById(streifenId);
  return s && s.fractionID === c.fractionId ? s : undefined;
}

/** laptop_streifen_addMember */
export async function addMember(p: IvPlayer, streifenId: number, targetName: string): Promise<void> {
  const c = characterOf(p);
  const s = ownStreife(c, streifenId);
  if (!c || !s) return;
  const target = onlineByName(targetName);
  if (!target || target.fractionId !== c.fractionId) return notify(p, 'red', 'Streifen', 'Spieler nicht verfügbar!');
  SH.addStreifenMember(streifenId, fullName(target));
  logPatrol(c, 'patrol_member_add', fullName(target), s.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  await broadcastFor(streifenId, c.fractionId);
}

/** GetRealNameFromCodenameOrName – Bug-Fix: liefert den gespeicherten Eintrag (Groß-/Kleinschreibung) */
export async function realMemberName(displayName: string, members: string[]): Promise<string> {
  if (!members || members.length === 0) return displayName;
  const direct = members.find((m) => upper(m) === upper(displayName));
  if (direct !== undefined) return direct;
  for (const m of members) {
    const online = onlineByName(m);
    let cn = '';
    if (online && online.specialduty) cn = codenameOf(online);
    else if (!online) cn = await codenameFromDb(m);
    if (cn && upper(cn) === upper(displayName)) return m;
  }
  return displayName;
}

/** laptop_streifen_removeMember (memberName kann ein Codename sein) */
export async function removeMember(p: IvPlayer, streifenId: number, memberName: string): Promise<void> {
  const c = characterOf(p);
  const s = ownStreife(c, streifenId);
  if (!c || !s) return;
  const real = (await realMemberName(memberName, s.members)) || memberName;
  SH.removeStreifenMember(streifenId, real);
  logPatrol(c, 'patrol_member_remove', memberName, s.name); // LAPSTAFF 14.12.2026: Anzeigename (ggf. Codename), nie der Klarname hinter einem Codenamen
  await broadcastFor(streifenId, c.fractionId);
}

/** laptop_streifen_orten: Wegpunkt zum Streifenfahrzeug */
export function ortenStreifen(p: IvPlayer, streifenId: number): void {
  const c = characterOf(p);
  const s = SH.streifenById(streifenId);
  if (!c || !s || !canAccessStreife(c, s)) return;
  const ride = rideAlongLabel(s.vehicleId);
  if (ride) return notify(p, 'red', 'Streifen', `Diese Streife hat kein eigenes Fahrzeug (${ride}) – Orten nicht möglich.`);
  const v = vehicleById(s.vehicleId);
  if (!v || !v.exists()) return notify(p, 'red', 'Streifen', 'Fahrzeug ist nicht gespawnt!');
  const pos = v.position();
  p.triggerEvent('player_setwaypoint', pos.x, pos.y);
}

/** laptop_streifen_anforderung: Standort an die Mitglieder */
export function anforderung(p: IvPlayer, streifenId: number): void {
  const c = characterOf(p);
  const s = SH.streifenById(streifenId);
  if (!c || !s || !canAccessStreife(c, s)) return;
  const requesterName = fullName(c);
  const pos = p.position;
  for (const name of s.members) {
    let target: Character | undefined;
    for (const o of characters.values()) if (fullName(o) === name) { target = o; break; }
    if (!target?.player || !target.player.exists) continue;
    notify(target.player, 'green', 'Streifen', `${requesterName} hat euch angefordert!`);
    target.player.triggerEvent('player_setwaypoint', pos.x, pos.y);
  }
  notify(p, 'green', 'Streifen', 'Standort an Mitglieder gesendet!');
}

/** laptop_streifen_update */
export async function updateStreifen(p: IvPlayer, streifenId: number, name: string, vehicleId: number): Promise<void> {
  const c = characterOf(p);
  const s = ownStreife(c, streifenId);
  if (!c || !s) return;
  if (!name || !name.trim()) return notify(p, 'red', 'Streifen', 'Name ungültig!');
  const vehicleError = await vehicleChoiceError(c, vehicleId, s.vehicleId);
  if (vehicleError) return notify(p, 'red', 'Streifen', vehicleError);
  // Audit 12.12.2026: Streife kann während des awaits gelöscht oder das Fahrzeug vergeben worden sein
  if (ownStreife(c, streifenId) !== s) return;
  if (vehicleTakenNow(c, vehicleId, s.vehicleId)) return notify(p, 'red', 'Streifen', 'Fahrzeug ist bereits in einer Streife!');
  const oldVehicleId = s.vehicleId;
  SH.updateStreife(streifenId, name.trim(), vehicleId);
  logPatrol(c, 'patrol_edit', oldVehicleId !== vehicleId ? 'Fahrzeug gewechselt' : '', name.trim()); // LAPSTAFF 14.12.2026
  changed({ kind: 'update', streifenId, removeBlipVehicleIds: [oldVehicleId !== vehicleId ? oldVehicleId : vehicleId] });
  notify(p, 'green', 'Streifen', 'Streife aktualisiert!');
  await broadcastFor(streifenId, c.fractionId);
}

/** GetStatusText */
export function statusText(status: string): string {
  switch (status) {
    case 'available':
      return 'Verfügbar';
    case 'busy':
      return 'Einsatz';
    case 'unavailable':
      return 'Nicht verfügbar';
    default:
      return status;
  }
}

/** laptop_streifen_setStatus */
export async function setStatus(p: IvPlayer, streifenId: number, status: string): Promise<void> {
  const c = characterOf(p);
  const s = ownStreife(c, streifenId);
  if (!c || !s) return;
  if (status !== 'available' && status !== 'busy' && status !== 'unavailable') return notify(p, 'red', 'Streifen', 'Ungültiger Status!');
  SH.setStreifenStatus(streifenId, status);
  logPatrol(c, 'patrol_status', statusText(status), s.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  changed({ kind: 'status', streifenId, removeBlipVehicleIds: [s.vehicleId] });
  notify(p, 'green', 'Streifen', `Status auf '${statusText(status)}' gesetzt!`);
  await broadcastFor(streifenId, c.fractionId);
}

/** laptop_streifen_delete */
export async function deleteStreifen(p: IvPlayer, streifenId: number): Promise<void> {
  const c = characterOf(p);
  const s = ownStreife(c, streifenId);
  if (!c || !s) return;
  const { vehicleId, name } = s;
  const wasSpecial = SH.wasCreatedInSpecial(streifenId);
  SH.deleteStreife(streifenId);
  logPatrol(c, 'patrol_delete', '', name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  changed({ kind: 'delete', streifenId, removeBlipVehicleIds: [vehicleId] });
  notify(p, 'green', 'Streifen', `Streife '${name}' gelöscht. Blip entfernt.`);
  await broadcastFor(streifenId, c.fractionId, wasSpecial);
}

export function registerLaptopStreifen(): void {
  const id = arg.int(0, 2_147_483_647);
  /** Fahrzeug-ID oder −Fraktion (Mitfahrt) */
  const vehicle = arg.int(-10, 2_147_483_647);
  const name = arg.str(100);
  onClient('laptop_streifen_load', [] as const, (p) => loadStreifen(p));
  onClient('laptop_streifen_loadFor', [arg.optional(arg.str(32), '')] as const, (p, prefix) => loadStreifenFor(p, prefix));
  onClient('laptop_streifen_create', [name, vehicle, arg.optional(arg.str(32), '')] as const, (p, n, v, prefix) => createStreifen(p, n, v, prefix));
  onClient('laptop_streifen_addMember', [id, arg.str(100)] as const, (p, s, t) => addMember(p, s, t));
  onClient('laptop_streifen_removeMember', [id, arg.str(100)] as const, (p, s, m) => removeMember(p, s, m));
  onClient('laptop_streifen_orten', [id] as const, (p, s) => ortenStreifen(p, s));
  onClient('laptop_streifen_anforderung', [id] as const, (p, s) => anforderung(p, s));
  onClient('laptop_streifen_update', [id, name, vehicle] as const, (p, s, n, v) => updateStreifen(p, s, n, v));
  onClient('laptop_streifen_setStatus', [id, arg.str(32)] as const, (p, s, st) => setStatus(p, s, st));
  onClient('laptop_streifen_delete', [id] as const, (p, s) => deleteStreifen(p, s));
  // ARMYPAT-Ergänzung 15.12.2026: Partnerstreifen SAPD ↔ Army bei Freigabe-Änderung sofort ein-/ausblenden
  onPatrolClearanceChanged(() => void pushPartnerStreifen());
}
