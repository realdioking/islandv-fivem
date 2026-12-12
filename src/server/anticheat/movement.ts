import type { Character } from '../character/character';
import { detect } from './strikes';

/**
 * Phase 1b – Bewegungs- und Zustandsprüfung, rein serverseitig (Client-Meldungen sind fälschbar; die
 * Flyhack-Erkennung des Bestands war clientseitig und nie aktiv, OPEN-E4/SEC-11).
 *
 * Einmal pro Sekunde je Spieler: Position, Fahrzeug, Geschwindigkeit (OneSync), Leben/Weste, Unverwundbarkeit.
 * Gezählt wird nur, was im normalen Spiel nicht vorkommt; die meisten Prüfungen brauchen mehrere Treffer in Folge.
 * Ausnahmen: nicht geladen, Admindienst/Noclip, tot, Intro/Creator, kurz nach einer Ortsänderung durch den Server,
 * Fahrzeug- oder Dimensionswechsel zwischen zwei Messungen, angehängt (getragen, abgeführt).
 */
/** Die meisten Werte sind per /acset ingame einstellbar (anticheat/settings.ts, Tabelle ac_settings) */
export const MOVE_RULES = {
  /** Nach Teleport/Dimensionswechsel durch den Server */
  graceMs: 5_000,
  /** zu Fuß: erlaubte Strecke je Messung = footSpeed·dt + footSlack (Sturz, Ragdoll, Fallschirm) */
  footSpeed: 40,
  footSlack: 15,
  vehicleSpeed: 110,
  aircraftSpeed: 200,
  vehicleSlack: 25,
  /** ab dieser Sprungweite gilt ein Teleport als stark */
  strongTeleport: 300,
  /** Sprintgeschwindigkeit liegt bei ~7 m/s */
  speedhack: 12,
  speedhackStreak: 3,
  /**
   * Noclip/Fly zu Fuß: anhaltendes Steigen. Leitern/Klettern liegen unter 2 m/s, ein Sprung steigt nur kurz.
   * (Bis 12.12.2026 verglich die Prüfung mit GetEntityVelocity – das liefert serverseitig für Spielfiguren 0,
   * dadurch galt jeder Sprint als Noclip; Ingame-Fehlalarm.)
   */
  noclipClimb: 4,
  noclipStreak: 3,
  healthStreak: 3,
  godmodeStreak: 30,
};

interface Sample {
  x: number;
  y: number;
  z: number;
  at: number;
  vehicle: number;
  dimension: number;
}
interface Streaks {
  speed: number;
  noclip: number;
  health: number;
  godmode: number;
}
const samples = new Map<number, Sample>();
const streaks = new Map<number, Streaks>();
const streakOf = (id: number) => {
  let s = streaks.get(id);
  if (!s) streaks.set(id, (s = { speed: 0, noclip: 0, health: 0, godmode: 0 }));
  return s;
};

/** Zustände, in denen das Spiel selbst bewegt, unverwundbar macht oder der Spieler legitim fliegt */
export function movementExempt(c: Character): boolean {
  const p = c.player;
  return !c.loaded || c.newLogin || c.aduty || c.noClip || c.dead || p.data.has('appearanceEdit') || p.data.has('introActive');
}

const f1 = (n: number) => n.toFixed(1);

export async function sampleMovement(c: Character, now = Date.now()): Promise<void> {
  const p = c.player;
  const ped = p.ped;
  const [x = 0, y = 0, z = 0] = GetEntityCoords(ped) as number[];
  const vehicle = GetVehiclePedIsIn(ped, false);
  const dimension = p.dimension;
  const prev = samples.get(p.id);
  samples.set(p.id, { x, y, z, at: now, vehicle, dimension });
  const s = streakOf(p.id);

  if (movementExempt(c)) {
    s.speed = s.noclip = s.health = s.godmode = 0;
    return;
  }

  // Leben/Weste über dem Spielmaximum (200 / 100) – auch im Stand
  if (GetEntityHealth(ped) > 200 || GetPedArmour(ped) > 100) {
    if (++s.health >= MOVE_RULES.healthStreak) {
      s.health = 0;
      await detect(c, 'health', 'strong', `Leben ${GetEntityHealth(ped)}/200, Weste ${GetPedArmour(ped)}/100`, now);
    }
  } else s.health = 0;

  // Unverwundbarkeit über das Spieler-Flag (setzt dieser Server nie – nur Admindienst/Tod über das Ped)
  if (GetPlayerInvincible(p.src)) {
    if (++s.godmode >= MOVE_RULES.godmodeStreak) {
      s.godmode = 0;
      await detect(c, 'godmode', 'soft', `seit ${MOVE_RULES.godmodeStreak} s unverwundbar`, now);
    }
  } else s.godmode = 0;

  if (!prev || now - p.lastServerMove < MOVE_RULES.graceMs || prev.vehicle !== vehicle || prev.dimension !== dimension || GetEntityAttachedTo(ped) !== 0) {
    s.speed = s.noclip = 0;
    return;
  }
  const dt = (now - prev.at) / 1000;
  if (dt < 0.2 || dt > 5) {
    s.speed = s.noclip = 0;
    return;
  }
  const dh = Math.hypot(x - prev.x, y - prev.y);
  const dz = z - prev.z;

  if (vehicle !== 0) {
    const type = GetVehicleType(vehicle);
    const air = type === 'plane' || type === 'heli';
    const allowed = (air ? MOVE_RULES.aircraftSpeed : MOVE_RULES.vehicleSpeed) * dt + MOVE_RULES.vehicleSlack;
    if (dh > allowed) await detect(c, 'teleport', dh > MOVE_RULES.strongTeleport * 3 ? 'strong' : 'soft', `${Math.round(dh)} m in ${f1(dt)} s im Fahrzeug (${type})`, now);
    s.speed = s.noclip = 0;
    return;
  }

  const allowed = MOVE_RULES.footSpeed * dt + MOVE_RULES.footSlack;
  if (dh > allowed) {
    s.speed = s.noclip = 0;
    await detect(c, 'teleport', dh > MOVE_RULES.strongTeleport ? 'strong' : 'soft', `${Math.round(dh)} m in ${f1(dt)} s zu Fuß`, now);
    return;
  }

  const speed = dh / dt;
  const falling = dz < -3;
  if (speed > MOVE_RULES.speedhack && !falling) {
    if (++s.speed >= MOVE_RULES.speedhackStreak) {
      s.speed = 0;
      await detect(c, 'speedhack', 'soft', `${f1(speed)} m/s zu Fuß über ${MOVE_RULES.speedhackStreak} s`, now);
    }
  } else s.speed = 0;

  // GetEntityVelocity ist serverseitig für Spielfiguren nicht verlässlich (0) – nur die Positionen zählen
  const climb = dz / dt;
  if (climb > MOVE_RULES.noclipClimb) {
    if (++s.noclip >= MOVE_RULES.noclipStreak) {
      s.noclip = 0;
      await detect(c, 'noclip', 'soft', `steigt zu Fuß ${f1(climb)} m/s über ${MOVE_RULES.noclipStreak} s`, now);
    }
  } else s.noclip = 0;
}

export function forgetMovement(playerId: number): void {
  samples.delete(playerId);
  streaks.delete(playerId);
}
/** Für Tests */
export function resetMovement(): void {
  samples.clear();
  streaks.clear();
}
