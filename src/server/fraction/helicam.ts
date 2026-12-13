import { characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { civildutyFake } from '../interaction/documents';
import { vehicleByEntity } from '../vehicles/vehicle';
import { arg } from '../../shared/validation';

/**
 * FRA-05 Helikamera (RemoteEvent/Keypress/RequestHelicamEvent.cs, HelicamSpotlightSyncEvent.cs,
 * HelicamCharacterDataEvent.cs).
 *
 * - requestHelicam: nur in einem Fraktions-Helikopter (vehicleType 3) von SAPD (2), FIB (3) oder Army (7).
 * - helicamSpotlightSync: der Suchscheinwerfer wird an die anderen Spieler weitergegeben (gleiche Prüfung).
 * - helicamRequestCharacterData: Name/Geburtsdatum des gescannten Spielers (maskiert → „Unknown“).
 *
 * SEC-66: helicamRequestCharacterData prüfte im Bestand nichts – jeder konnte per Spieler-ID Vor-, Nachname und
 * Geburtsdatum beliebiger Spieler abfragen. Port: nur aus einem berechtigten Helikopter, Ziel höchstens 300 m entfernt
 * (Raycast-Reichweite der Kamera 100 m, Puffer für Bewegung). Spotlight-Sync: nur an Spieler im Umkreis von 500 m
 * statt an alle (Bestand: an jeden Spieler auf dem Server, 30 Nachrichten pro Sekunde).
 *
 * Zivildienst (BUG-82): Der Bestand zeigte beim Scan den echten Namen eines FIB-Undercover-Beamten. Port zeigt wie der
 * Ausweis (interaction/documents.ts) die Tarnidentität mit Tarn-Geburtsdatum.
 */
export const HELICAM_FRACTIONS = new Set([2, 3, 7]);
export const HELI_VEHICLE_TYPE = 3;
export const SCAN_RANGE = 300;
export const SPOTLIGHT_RANGE = 500;

/** RequestHelicamEvent: Fahrzeug des Spielers ist ein Fraktions-Helikopter von 2/3/7 */
export function inHelicamVehicle(p: IvPlayer): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return false;
  const v = vehicleByEntity(ent);
  return !!v && HELICAM_FRACTIONS.has(v.fractionId) && v.vehicleType === HELI_VEHICLE_TYPE;
}

/** Anzeige beim Scan: [Vorname, Nachname, Geburtsdatum, maskiert] */
export function scanData(t: Character): [string, string, string, boolean] {
  if (t.civildutyActive && t.civildutyFirstName && t.civildutyLastName) {
    return [t.civildutyFirstName, t.civildutyLastName, civildutyFake(t).birthDate, t.masked];
  }
  return [t.firstname ?? '', t.lastname ?? '', t.birthDate ?? '', t.masked];
}

export function registerHelicam(): void {
  onClient('requestHelicam', [], (p) => {
    if (inHelicamVehicle(p)) p.triggerEvent('enablehelicam');
  });

  const n = arg.num(-100_000, 100_000);
  onClient('helicamSpotlightSync', [n, n, n, arg.num(-1, 1), arg.num(-1, 1), arg.num(-1, 1), arg.optional(arg.num(0, 1000), 100)] as const, (p, x, y, z, dx, dy, dz, len) => {
    if (!inHelicamVehicle(p)) return;
    for (const o of characters.values()) {
      if (o.player === p || !o.loaded) continue;
      if (o.player.distanceTo({ x, y, z }) > SPOTLIGHT_RANGE) continue;
      o.player.triggerEvent('helicamSpotlightAt', x, y, z, dx, dy, dz, len);
    }
    // Nicht eingereiht (13.12.2026): 10 Hz Scheinwerfer-Sync, rein synchron – darf nicht hinter langsamen Handlern stauen.
  }, { serial: false });

  onClient('helicamRequestCharacterData', [arg.int(0, 65_535)] as const, (p, targetId) => {
    if (!inHelicamVehicle(p)) return;
    const t = [...characters.values()].find((o) => o.player.id === targetId);
    if (!t || p.distanceTo(t.player.position) > SCAN_RANGE) return;
    p.triggerEvent('helicamCharacterData', ...scanData(t));
  });
}
