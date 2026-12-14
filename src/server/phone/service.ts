import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { addCustomMedicCall } from '../death/medic-calls';
import { fractionCodename, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';
import { reachable } from './data';
import { Fraction } from '../../shared/fractions';
import { isArmyPatrolResponder } from '../fraction/army-patrol';
import { alertState } from '../fraction/state-alerts';

/**
 * PLY-10 Smartphone – Service-App (RemoteEvent/Smartphone/SmartphoneServiceEvent.cs, SmartphoneTaxiEvent.cs,
 * SmartphoneLifeinvaderEvent.cs; Handler/Laptop/Service/*CallHandler, Handler/Service/TaxiCallHandler).
 *
 * Die Rufe liegen hier wie im Bestand in Var.lspdCalls / govCalls / armyCalls / drivingCalls / taxiCalls
 * (LSMD: death/medic-calls.ts). Der Laptop (PLY-11) liest und entfernt sie, Taxi und Lifeinvader (WRL-06)
 * füllen taxiDrivers bzw. news.
 */
const log = createLogger('phone:service');

export interface ServiceCall {
  id: number;
  name: string;
  text: string;
  phone: string;
  x: number;
  y: number;
  z: number;
  /** Eingang (LspdCallHandler.time) */
  time: Date;
  /** Annahme über den Laptop (acceptedByCharacterID/FirstName/LastName) */
  acceptedByCharacterID: number | null;
  acceptedByFirstName: string | null;
  acceptedByLastName: string | null;
}
export interface TaxiCall extends ServiceCall {
  /** angefragter Fahrer */
  driverCharacterId: number;
  /** Anfragender */
  characterId: number;
  /** Audit 12.12.2026: Anfahrtspreis beim Absenden festgehalten (Fahrer konnte ihn vorher nachträglich ändern) */
  price?: number;
}
export interface TaxiDriver {
  costPerKM: number;
  costDriveTo: number;
}
export interface NewsEntry {
  id: number;
  text: string;
  number: number;
  /** 13.12.2026 (world/lifeinvader.ts): Kategorie-Schlüssel und Anzeigename (beim Veröffentlichen festgehalten) */
  category?: string;
  categoryLabel?: string;
  /** Ablaufzeitpunkt (ms seit Epoche); danach nicht mehr angezeigt. Fehlt = läuft nicht ab */
  expiresAt?: number;
  /** Verfasser – nur serverseitig (eigene Anzeige nicht melden, Moderation), nie an Clients */
  accountId?: number;
  characterId?: number;
}

type Kind = 'lspd' | 'gov' | 'army' | 'driving';
const calls: Record<Kind, Map<number, ServiceCall>> = { lspd: new Map(), gov: new Map(), army: new Map(), driving: new Map() };
const lastId: Record<Kind, number> = { lspd: 0, gov: 0, army: 0, driving: 0 };
const taxiCalls = new Map<number, TaxiCall>();
let taxiCallAmount = 0;
/** Var.taxiDrivers: Fahrer im Dienst mit Preisen – wird vom Taxi-System (WRL-06) gepflegt */
export const taxiDrivers = new Map<number, TaxiDriver>();
/** Var.news – Lifeinvader-Anzeigen (WRL-06) */
export const news: NewsEntry[] = [];

export const serviceCalls = (kind: Kind): Map<number, ServiceCall> => calls[kind];
export const allTaxiCalls = () => taxiCalls;

/**
 * Laptop-Pushes bei geänderten Notruflisten (Bestand: LaptopFIBEvent.UpdateAllFIBMembers /
 * LaptopSpecialEvent.UpdateAllSPECIALMembers nach neuem Ruf, Annahme, Abschluss). 'medic' = death/medic-calls.
 */
export type ServiceCallKind = Kind | 'medic';
const callListeners: ((kind: ServiceCallKind) => void)[] = [];
export function onServiceCallsChanged(fn: (kind: ServiceCallKind) => void): void {
  callListeners.push(fn);
}
export function serviceCallsChanged(kind: ServiceCallKind): void {
  for (const fn of callListeners) {
    try {
      fn(kind);
    } catch (e) {
      log.error('onServiceCallsChanged-Listener fehlgeschlagen', e);
    }
  }
}
export function clearServiceCalls(): void {
  for (const k of Object.keys(calls) as Kind[]) {
    calls[k].clear();
    lastId[k] = 0;
  }
  taxiCalls.clear();
  taxiCallAmount = 0;
}

/** Ins Handy gesendete Anzeige (ohne Verfasser-IDs) */
export type PublicNewsEntry = Pick<NewsEntry, 'id' | 'text' | 'number' | 'category' | 'categoryLabel'>;
/**
 * smartphone_requestNews: die neuesten 8, neueste zuerst. 13.12.2026: abgelaufene Anzeigen fallen heraus; optional nur
 * eine Kategorie (Lifeinvader-Filter im Handy).
 */
export function newsList(category = '', now = Date.now()): PublicNewsEntry[] {
  return news
    .filter((n) => (n.expiresAt === undefined || n.expiresAt > now) && (category === '' || n.category === category))
    .slice(-8)
    .reverse()
    .map(({ id, text, number, category: cat, categoryLabel }) => ({ id, text, number, category: cat ?? 'other', categoryLabel: categoryLabel ?? 'Sonstiges' }));
}
/** smartphone_requestTaxi: Anfragen an diesen Fahrer */
export function taxiCallsFor(characterId: number) {
  return [...taxiCalls.entries()].filter(([, c]) => c.driverCharacterId === characterId).map(([id, c]) => ({ id, number: c.phone, text: c.text, x: c.x, y: c.y }));
}

const ACRONYM: Record<number, string> = { 1: 'SAMD', 2: 'SAPD', 3: 'FIB', 4: 'DMV', 6: 'GOV', 7: 'ARMY' };

/**
 * Anzeigename des Anrufers. `help`: smartphone_sendHelpRequest (Spezialeinheit ohne bekannten Titel → „Special Unit“),
 * sonst smartphone_sendServiceRequest (→ „<Kürzel> Beamter“).
 */
export function serviceName(c: Character, help: boolean): string {
  const fallback = `${c.firstname} ${c.lastname}`;
  if (!c.duty) return fallback;
  const acr = ACRONYM[c.fractionId];
  if (c.specialduty) {
    const codename = fractionCodename(c); // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
    if (acr && codename) return `${acr} ${codename}`;
    if (acr) return SPECIAL_UNIT_TITLE[c.fractionId] ?? (help ? 'Special Unit' : `${acr} Beamter`);
    return fallback;
  }
  if (c.fractionId >= 1 && c.fractionId <= 10) {
    if (acr && c.dienstnummer) return `${acr} DN ${c.dienstnummer}`;
    if (acr) return `${acr} Beamter`;
  }
  return fallback;
}

function logService(c: Character, text: string): void {
  db()
    .execute('INSERT INTO `log_service` (`charID`, `type`, `text`) VALUES (?, ?, ?)', [c.characterId, 'Service', text])
    .catch((e) => log.error('log_service', e));
}

function alarm(filter: (m: Character) => boolean, header: string, text: string): void {
  for (const m of characters.values()) {
    if (!filter(m)) continue;
    notify(m.player, 'yellow', header, text, 5);
    m.player.triggerEvent('sound_play', 'notification', 30, false);
  }
}

const unavailable = (p: IvPlayer) => notify(p, 'red', 'Service', 'Der Service ist aktuell nicht erreichbar!', 5);
const anyOnline = (f: (m: Character) => boolean) => [...characters.values()].some(f);

/** new LspdCallHandler(Var.lastLspdCall++, name, text, phone, x, y, z) – z. B. „Ladenbesitzer“ beim Ladenraub (FRA-03) */
export function addLspdCall(name: string, text: string, phone: string, at: { x: number; y: number; z: number }): number {
  const id = lastId.lspd++;
  calls.lspd.set(id, { id, name, text, phone, x: at.x, y: at.y, z: at.z, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
  serviceCallsChanged('lspd');
  return id; // 13.12.2026: Notruf-ID (Fahrzeugdiebstahl erkennt so einen noch offenen Notruf zum selben Fahrzeug)
}

/** smartphone_sendHelpRequest: 1 LSPD, 2 LSMD, 3 DMV, 5 GOV, 6 ARMY */
export function sendHelpRequest(p: IvPlayer, c: Character, type: number, sendNumber: boolean, input: string): void {
  const name = serviceName(c, true);
  const { x, y, z } = p.position;
  const phone = sendNumber ? String(c.phoneNumber) : '';
  const add = (kind: Kind) => {
    const id = lastId[kind]++;
    calls[kind].set(id, { id, name, text: input, phone, x, y, z, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });
    serviceCallsChanged(kind);
  };
  const label = rpLabel(c);
  if (type === 1) {
    // ARMYPAT 14.12.2026: mit Streifendienst-Freigabe ist auch die Army im Dienst erreichbar und wird alarmiert
    if (!anyOnline((m) => ((m.fractionId === Fraction.SAPD || m.fractionId === Fraction.FIB) && m.duty) || m.specialduty || isArmyPatrolResponder(m))) return unavailable(p);
    add('lspd');
    alertState('pd', { audience: 'dispatch', header: 'Service', text: 'Es kam ein neuer Notruf!', seconds: 5, sound: true });
    logService(c, `${label} im LSPD Notruf:${input}`);
  } else if (type === 2) {
    if (!anyOnline((m) => m.fractionId === Fraction.SAMD && m.duty)) return unavailable(p);
    addCustomMedicCall({ name, reason: input, phone, x, y, z });
    serviceCallsChanged('medic');
    alarm((m) => (m.fractionId === Fraction.SAMD || m.fmedic) && m.duty, 'Service', 'Es kam ein neuer Notruf!');
    logService(c, `${label} im LSMD Notruf:${input}`);
  } else if (type === 3) {
    if (!anyOnline((m) => m.fractionId === Fraction.DMV && m.duty)) return unavailable(p);
    add('driving');
    alarm((m) => m.fractionId === Fraction.DMV && m.duty, 'Anfrage', 'Es kam eine neue Anfrage!');
    logService(c, `${label} in der Fahrschulanfrage:${input}`);
  } else if (type === 5) {
    if (!anyOnline((m) => m.fractionId === Fraction.DOJ && m.duty)) return unavailable(p);
    add('gov');
    alarm((m) => m.fractionId === Fraction.DOJ && m.duty, 'Service', 'Es kam ein neuer Notruf!');
    logService(c, `${label} im GOV Notruf:${input}`);
  } else if (type === 6) {
    if (!anyOnline((m) => m.fractionId === Fraction.ARMY && m.duty)) return unavailable(p);
    add('army');
    alarm((m) => m.fractionId === Fraction.ARMY && m.duty, 'Service', 'Es kam ein neuer Notruf!');
    logService(c, `${label} im ARMY Notruf:${input}`);
  }
  notify(p, 'green', 'Service', 'Deine Anfrage wurde versendet!', 5);
}

/** smartphone_sendServiceRequest: Taxi (Typ 4) an einen bestimmten Fahrer */
export function sendServiceRequest(p: IvPlayer, c: Character, driverId: number, type: number, sendNumber: boolean, input: string): void {
  const name = serviceName(c, false);
  if (type === 4) {
    const driver = taxiDrivers.get(driverId);
    if (!driver) {
      notify(p, 'red', 'Service', 'Dieser Fahrer ist nicht mehr im Dienst!', 5);
      return;
    }
    const { x, y, z } = p.position;
    // Bestand: ID = Anzahl der offenen Rufe, Schlüssel = laufender Zähler
    taxiCalls.set(taxiCallAmount, {
      id: taxiCalls.size,
      name,
      text: input,
      phone: sendNumber ? String(c.phoneNumber) : '',
      x,
      y,
      z,
      time: new Date(),
      acceptedByCharacterID: null,
      acceptedByFirstName: null,
      acceptedByLastName: null,
      driverCharacterId: driverId,
      characterId: c.characterId,
      price: driver.costDriveTo,
    });
    taxiCallAmount++;
    for (const m of characters.values()) {
      if (m.jobId === 5 && m.inJob && m.characterId === driverId) {
        notify(m.player, 'yellow', 'Taxi', 'Es kam eine neue Anfrage!', 10);
        m.player.triggerEvent('sound_play', 'sms', 30, false);
      }
    }
    logService(c, `${rpLabel(c)} sendet eine Taxi Anfrage:${input}`);
  }
  notify(p, 'green', 'Service', 'Deine Anfrage wurde versendet!', 5);
}

export function taxiDriverList() {
  const list: { id: number; name: string; driveTo: number; driveKM: number }[] = [];
  for (const m of characters.values()) {
    const d = m.jobId === 5 && m.inJob ? taxiDrivers.get(m.characterId) : undefined;
    if (d) list.push({ id: m.characterId, name: `${m.firstname} ${m.lastname}`, driveKM: d.costPerKM, driveTo: d.costDriveTo });
  }
  return list;
}

export function registerPhoneService(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  /** Audit 12.12.2026: Senden nur mit Handy im Inventar und ohne Flugmodus (die Oberfläche allein ist kein Schutz) */
  const withPhone =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && reachable(c)) await fn(p, c, ...a);
    };
  const text = arg.str(1000);
  onClient('smartphone_sendHelpRequest', [arg.int(0, 10), arg.bool(), text] as const, withPhone(sendHelpRequest));
  onClient('smartphone_sendServiceRequest', [arg.int(), arg.int(0, 10), arg.bool(), text] as const, withPhone(sendServiceRequest));
  onClient('smartphone_requestTaxiDrivers', [], withChar((p) => p.triggerEvent('smartphone_setTaxiDriverData', JSON.stringify(taxiDriverList()))));
}
