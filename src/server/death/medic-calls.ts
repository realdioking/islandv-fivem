import type { Character } from '../character/character';
import { characters } from '../character/character';
import { notify } from '../core/notify';
import { Fraction } from '../../shared/fractions';
import { fractionCodename, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';

/**
 * Var.medicCalls / LsmcCallHandler – Notrufe an das LSMC. Werden beim Tod mit Handy angelegt und bei Behandlung
 * oder Respawn wieder entfernt. Der Laptop der Medics (LSMC-App) liest sie später über medicCalls().
 */
export interface MedicCall {
  id: number;
  name: string;
  reason: string;
  phone: string;
  x: number;
  y: number;
  z: number;
  /** Eingang (LsmcCallHandler.time) */
  time: Date;
  /** Annahme über den Laptop (LsmcCallHandler.acceptedByCharacterID/FirstName/LastName) */
  acceptedByCharacterID: number | null;
  acceptedByFirstName: string | null;
  acceptedByLastName: string | null;
}
type NewMedicCall = Pick<MedicCall, 'name' | 'reason' | 'phone' | 'x' | 'y' | 'z'>;
const fresh = (id: number, x: NewMedicCall): MedicCall => ({ id, ...x, time: new Date(), acceptedByCharacterID: null, acceptedByFirstName: null, acceptedByLastName: null });

const calls = new Map<number, MedicCall>();
let lastId = 0; // Var.lastLsmcCall

export function medicCalls(): readonly MedicCall[] {
  return [...calls.values()];
}
/** Var.medicCalls.TryGetValue (Laptop: Annehmen/Abschließen) */
export function medicCallById(id: number): MedicCall | undefined {
  return calls.get(id);
}
/** Var.medicCalls.Remove */
export function removeMedicCall(id: number): boolean {
  return calls.delete(id);
}
export function clearMedicCalls(): void {
  calls.clear();
  lastId = 0;
}

const FRAC_ACRONYM: Record<number, string> = { 1: 'SAMD', 2: 'SAPD', 3: 'FIB', 4: 'DMV', 6: 'GOV', 7: 'ARMY' };
const DUTY_FALLBACK: Record<number, string> = { 1: 'SAMD Beamter', 2: 'SAPD Officer', 3: 'FIB Agent', 4: 'DMV Beamter', 6: 'GOV Beamter', 7: 'Army Soldat' };

/**
 * Anzeigename im Special-Duty (Teil von GetCharacterDisplayName): Codename der Einheit (SWAT/HRT/Secret Service/SF),
 * ohne vergebenen Codename die Einheitsbezeichnung; undefined nur bei Fraktionen ohne Sondereinheit.
 * Auch vom Funk-HUD genutzt (voice/index.ts, 13.12.2026), damit der Klarname dort nie an Clients geht.
 * Codename aus der gemeinsamen Quelle fractionCodename (fraction/service-identity.ts): gültig ist der Codename der
 * eigenen Fraktion; Codenamen einer früheren Fraktion gibt das Verlassen seit 13.12.2026 frei.
 */
export function specialDutyName(c: Pick<Character, 'fractionId' | 'swatcn' | 'hrtcn' | 'secrservcn' | 'sfcn'>): string | undefined {
  const codename = fractionCodename(c);
  return codename ? codename : SPECIAL_UNIT_TITLE[c.fractionId];
}

/** GetCharacterDisplayName: im Dienst Dienstnummer bzw. Codename statt Klarname */
export function displayName(c: Character): string {
  const fallback = `${c.firstname} ${c.lastname}`;
  if (!c.duty) return fallback;
  if (c.specialduty) return specialDutyName(c) ?? fallback;
  const acr = FRAC_ACRONYM[c.fractionId];
  if (acr && c.dienstnummer) return `${acr} DN ${c.dienstnummer}`;
  return DUTY_FALLBACK[c.fractionId] ?? fallback;
}

/**
 * HandleMedicCall: nur mit Smartphone (Item 4) und ohne Flugmodus. Benachrichtigt Medics im Dienst.
 * Bestand: (fractionID == 1 || (fractionID >= 1 || fractionID <= 10) && fmedic) && duty – der mittlere Teil ist
 * immer wahr, also gleichbedeutend mit (SAMD oder fmedic) und im Dienst.
 */
export function addMedicCall(c: Character): MedicCall | undefined {
  if (c.inv.getItemAmount(4) < 1 || c.flightMode) return undefined;
  const pos = c.player.position;
  const call = fresh(lastId, { name: displayName(c), reason: 'Bewusstlos nach Unfall!', phone: String(c.phoneNumber), x: pos.x, y: pos.y, z: pos.z });
  calls.set(lastId, call);
  lastId++;
  for (const m of characters.values()) {
    if ((m.fractionId === Fraction.SAMD || m.fmedic) && m.duty) {
      notify(m.player, 'yellow', 'Verletzter', 'Es gibt einen Verletzten!');
      m.player.triggerEvent('sound_play', 'notification', 30, false);
    }
  }
  return call;
}

/** Notruf aus der Service-App (smartphone_sendHelpRequest Typ 2) */
export function addCustomMedicCall(x: NewMedicCall): MedicCall {
  const call = fresh(lastId, x);
  calls.set(lastId, call);
  lastId++;
  return call;
}

/** Alle Notrufe mit dieser Telefonnummer entfernen (Behandlung, Respawn) */
export function removeMedicCallsOf(c: Character): void {
  const phone = String(c.phoneNumber);
  for (const [id, call] of calls) if (call.phone === phone) calls.delete(id);
}
