import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import type { Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { world } from '../core/world';
import { addCrime, speedTicketMail } from '../records';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { defineSetting } from '../core/server-settings';

/**
 * VEH-06 Blitzer (Load/LoadSpeedCamera.cs, Objects/SpeedCamera.cs, RemoteEvent/SpeedCamera/SpeedCameraEvent.cs,
 * client vehicle/speedCamera.js). Der Client misst und meldet; der Server stellt das Bußgeld aus (Akte + Mail).
 *
 * SEC-47: Der Server nahm erlaubte Geschwindigkeit und „Motorrad“ ungeprüft vom Client und hatte für Beamte im Dienst
 * keine Sperre – jeder Client konnte beliebig oft „Beamter hätte geblitzt werden sollen“-Meldungen an alle Polizisten
 * und FIB auslösen. Jetzt: Meldung nur in Reichweite eines echten Blitzers, dessen Limit gilt; Motorrad bestimmt der
 * Server (Fahrzeugtyp); 6-s-Sperre für alle.
 * Mobile Blitzer (MobileSpeedCameraHandler) wurden im Bestand nie erzeugt und clientseitig auskommentiert – nicht portiert.
 */
const log = createLogger('speedcam');
export interface SpeedCamera extends Vec3 {
  distance: number;
  kmh: number;
}
let cameras: SpeedCamera[] = [];
export const setCameras = (list: SpeedCamera[]) => {
  cameras = list;
};
/** 13.12.2026: Sperre je Account live über /settings; mindestens 3 s (SEC-47-Spamschutz bleibt) */
const COOLDOWN_MS = scaledSetting('speedcam.cooldownSeconds', 'Blitzer: Sperre nach einer Auslösung je Spieler', 'Fahrzeuge', SECONDS_MS, 6000, { min: 3, max: 600 });
const TOLERANCE_KMH = defineSetting({ key: 'speedcam.toleranceKmh', label: 'Blitzer: Toleranz über dem Limit (km/h)', category: 'Fahrzeuge', type: 'int', default: 15, min: 0, max: 100, hint: 'erst ab Limit + Toleranz wird geblitzt' });
/** Toleranz für den Abstand (Client misst pro Frame, Server-Position kann leicht nachhängen) */
const RANGE_SLACK = 15;

export async function loadSpeedCameras(q: Queryable): Promise<void> {
  setCameras(
    (await q.query('SELECT * FROM `speed_camera`')).map((r) => ({
      x: Number(r.x),
      y: Number(r.y),
      z: Number(r.z),
      distance: Number(r.distance ?? 20),
      kmh: Number(r.kmh),
    })),
  );
  log.info(`Blitzer geladen (${cameras.length})`);
}

/** Bußgeldkatalog Kategorie 1 (Geschwindigkeit) */
export function fineFor(over: number): { paragraph: number; fine: number } | null {
  if (over >= 101) return { paragraph: 3, fine: 5000 };
  if (over >= 51) return { paragraph: 2, fine: 3000 };
  if (over >= 21) return { paragraph: 1, fine: 1500 };
  if (over >= 1) return { paragraph: 0, fine: 500 };
  return null;
}

const cooldown = new Set<number>();
export async function speedShot(p: IvPlayer, c: Character, reported: number): Promise<void> {
  if (world.minigame) return;
  if (p.dimension !== 0) return; // BLITZER2 19.12.2026: in anderen Dimensionen kein Blitzer
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== p.ped) return;
  // Audit 12.12.2026: nicht allein der Client-Angabe trauen – Server-Geschwindigkeit (OneSync) zählt, wenn sie höher ist
  const [vx, vy, vz] = GetEntityVelocity(veh) as number[];
  const speed = Math.round(Math.max(reported, Math.hypot(vx ?? 0, vy ?? 0, vz ?? 0) * 3.6));
  // Bestand: isOnAnyBike – Motorräder und Fahrräder haben den Server-Fahrzeugtyp „bike“
  if (c.fracFight || c.aduty || GetVehicleType(veh) === 'bike' || cooldown.has(c.accountId)) return;
  // BLITZER2 19.12.2026 (Betreiber): „man darf nur nicht geblitzt werden wenn blaulicht an ist … egal ob mit sirene oder
  // ohne … egal was für ein spieler oder fraktionsmitglied drin sitzt“ – Blaulicht (Siren-State, Ton egal) befreit;
  // Admins im Dienst bleiben befreit (c.aduty oben).
  if (IsVehicleSirenOn(veh)) return;
  const pos = p.position;
  const cam = cameras.find((k) => Math.hypot(pos.x - k.x, pos.y - k.y, pos.z - k.z) <= k.distance + RANGE_SLACK);
  if (!cam || speed < cam.kmh + TOLERANCE_KMH.get()) return;
  const allowed = cam.kmh;
  cooldown.add(c.accountId);
  setTimeout(() => cooldown.delete(c.accountId), COOLDOWN_MS());
  // BLITZER2 19.12.2026: Beamte im Dienst ohne Blaulicht werden wie alle geblitzt (vorher: keine Strafe, nur Meldung
  // „hätte geblitzt werden sollen“ an SAPD/FIB)
  p.triggerEvent('speedCamera_setFlash');
  const over = speed - allowed;
  notify(p, 'red', 'Blitzer', `Du wurdest mit ${Math.trunc(over)} KM/h zu viel geblitzt!`);
  const f = fineFor(over);
  if (!f) return;
  await addCrime(c.characterId, 1, f.paragraph);
  await speedTicketMail(c, allowed, speed, f.fine, 1, f.paragraph);
}

export function registerSpeedCameras(): void {
  hooks.loginScreen.add('speedCameras', (p) => p.triggerEvent('speedCamera_setCameraData', cameras));
  // Bestand: (allowed, speed, isBike) – erlaubt und Motorrad bestimmt jetzt der Server
  onClient('speedCamera_sendShot', [arg.num(), arg.num(0, 2000), arg.optional(arg.bool(), false)] as const, async (p, _allowed: number, speed: number) => {
    const c = characterOf(p);
    if (c) await speedShot(p, c, speed);
  });
}

/** Für Tests */
export const clearSpeedCooldown = () => cooldown.clear();
