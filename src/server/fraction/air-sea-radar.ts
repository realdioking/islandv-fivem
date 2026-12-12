import { characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { every } from '../core/timers';
import { distance3 } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { allVehicles, vehicleByEntity } from '../vehicles/vehicle';

/**
 * Phase 3 – Coast Guard / Air Force Radar (Betreiber 12.12.2026, ADR-027).
 *
 * Army-Mitglieder im Dienst sehen alle ausgeparkten Boote und Luftfahrzeuge (vehicleType 2 Boot, 3 Heli,
 * 4 Flugzeug) als Blip mit Modell und Fahrzeug-ID, solange sie
 * - in einem Boot oder Luftfahrzeug der Army sitzen oder
 * - in einer Radarstation stehen (Kontrollturm; per /radarstation von der Administration gesetzt, weil die
 *   Turm-Position nicht im Bestand steht).
 * Die Kontakte werden alle RADAR_MS (30 s) neu gesendet; wer neu Sicht bekommt, erhält sie sofort, wer sie
 * verliert, dessen Blips verschwinden spätestens nach VIEW_CHECK_MS.
 * Nur Fahrzeuge in der normalen Welt (Routing-Bucket 0) – keine Gangwar-/Event-Dimensionen.
 */
const log = createLogger('radar');
export const RADAR_MS = 30_000;
const VIEW_CHECK_MS = 5_000;
export const RADAR_TYPES: ReadonlySet<number> = new Set([2, 3, 4]);
const RADIUS_MIN = 3;
const RADIUS_MAX = 150;

const R = defineRights('Radar', {
  manage: { label: '/radarstation – Kontrollturm/Radarstationen für das Army-Radar setzen', minRank: 6 },
});

export interface RadarStation {
  id: number;
  name: string;
  pos: Vec3;
  radius: number;
  dimension: number;
}
const stations = new Map<number, RadarStation>();
/** Spieler (src), die gerade Radar-Blips haben */
const viewers = new Set<number>();
/** zuletzt ermittelte Kontakte (JSON) */
let snapshot = '[]';

export const radarStations = (): RadarStation[] => [...stations.values()];

/** Sitzt in einem Boot/Luftfahrzeug der Army */
function inArmyCraft(c: Character): boolean {
  const ent = GetVehiclePedIsIn(c.player.ped, false);
  if (!ent) return false;
  const v = vehicleByEntity(ent);
  return !!v && v.fractionId === Fraction.ARMY && RADAR_TYPES.has(v.vehicleType);
}

function inStation(c: Character): boolean {
  const pos = c.player.position;
  const dim = c.player.dimension;
  for (const s of stations.values()) if (s.dimension === dim && distance3(pos, s.pos) <= s.radius) return true;
  return false;
}

export function canSeeRadar(c: Character): boolean {
  return c.loaded && c.fractionId === Fraction.ARMY && c.duty && !c.aduty && isConnected(c.player) && (inArmyCraft(c) || inStation(c));
}

/** Kontakte: [Fahrzeug-ID, Modell, x, y, z, vehicleType] */
export function radarContacts(): [number, string, number, number, number, number][] {
  const out: [number, string, number, number, number, number][] = [];
  for (const v of allVehicles()) {
    if (!RADAR_TYPES.has(v.vehicleType) || !v.exists()) continue;
    if (GetEntityRoutingBucket(v.entity) !== 0) continue;
    const p = v.position();
    out.push([v.id, v.displayName || v.modelName, Math.round(p.x), Math.round(p.y), Math.round(p.z), v.vehicleType]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Alle 30 s: Kontakte neu ermitteln und an alle Sichtberechtigten senden */
export function refreshRadar(): void {
  snapshot = JSON.stringify(radarContacts());
  updateViewers(true);
}

/** Sicht prüfen: Neue bekommen den letzten Stand sofort, Wegfallende werden geleert */
export function updateViewers(sendAll = false): void {
  const now = new Set<number>();
  for (const c of characters.values()) if (canSeeRadar(c)) now.add(c.player.id);
  for (const src of now) {
    const c = [...characters.values()].find((x) => x.player.id === src);
    if (!c) continue;
    if (sendAll || !viewers.has(src)) c.player.triggerEvent('radar_contacts', snapshot);
  }
  for (const src of viewers) {
    if (now.has(src)) continue;
    const c = [...characters.values()].find((x) => x.player.id === src);
    if (c && isConnected(c.player)) c.player.triggerEvent('radar_clear');
  }
  viewers.clear();
  for (const src of now) viewers.add(src);
}

/* ---------- Stationen ---------- */

export async function loadRadarStations(q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ id: number; name: string; x: number; y: number; z: number; radius: number; dimension: number }>(
    'SELECT `id`, `name`, `x`, `y`, `z`, `radius`, `dimension` FROM `radar_station`',
  );
  stations.clear();
  for (const r of rows) stations.set(Number(r.id), { id: Number(r.id), name: String(r.name), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) }, radius: Number(r.radius), dimension: Number(r.dimension) });
  return stations.size;
}

export async function addStation(name: string, pos: Vec3, radius: number, dimension: number, q: Queryable = db()): Promise<RadarStation> {
  const r = await q.execute('INSERT INTO `radar_station` (`name`, `x`, `y`, `z`, `radius`, `dimension`) VALUES (?, ?, ?, ?, ?, ?)', [name, pos.x, pos.y, pos.z, radius, dimension]);
  const s = { id: Number(r.insertId), name, pos, radius, dimension };
  stations.set(s.id, s);
  return s;
}

export async function removeStation(id: number, q: Queryable = db()): Promise<boolean> {
  if (!stations.has(id)) return false;
  await q.execute('DELETE FROM `radar_station` WHERE `id` = ?', [id]);
  stations.delete(id);
  return true;
}

export function registerRadar(): void {
  every('radarRefresh', RADAR_MS, refreshRadar);
  every('radarViewers', VIEW_CHECK_MS, () => updateViewers());
  hooks.playerLeaving.add('radar', (p) => {
    viewers.delete(p.id);
  });

  // /radarstation add <Radius> <Name> | list | remove <ID>
  command('/radarstation', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string): void => {
      notify(p, ok ? 'green' : 'red', 'Radar', t, 10);
    };
    const action = check[1] ?? '';
    if (action === 'add') {
      const radius = tryInt(check[2]);
      const name = joinFrom(words, 3).replace(/[<>]/g, '').trim().slice(0, 40);
      if (radius === null || radius < RADIUS_MIN || radius > RADIUS_MAX || !name) return say(false, `/radarstation add <Radius ${RADIUS_MIN}–${RADIUS_MAX} m> <Name>`);
      try {
        const s = await addStation(name, p.position, radius, p.dimension);
        logAdmin(p, 'Radar', `${rpLabel(c)} hat die Radarstation ${s.id} „${name}“ (${radius} m) gesetzt`);
        say(true, `Radarstation ${s.id} „${name}“ gesetzt (${radius} m um deinen Standort).`);
      } catch (e) {
        log.error('Radarstation speichern', e);
        say(false, 'Speichern fehlgeschlagen.');
      }
    } else if (action === 'remove') {
      const id = tryInt(check[2]);
      if (id === null) return say(false, '/radarstation remove <ID>');
      if (!(await removeStation(id))) return say(false, `Es gibt keine Radarstation ${id}.`);
      logAdmin(p, 'Radar', `${rpLabel(c)} hat die Radarstation ${id} entfernt`);
      say(true, `Radarstation ${id} entfernt.`);
    } else if (action === 'list') {
      const list = radarStations();
      say(true, list.length ? list.map((s) => `${s.id}: ${s.name} (${Math.round(s.pos.x)}/${Math.round(s.pos.y)}, ${s.radius} m)`).join(' · ') : 'Noch keine Radarstation gesetzt.');
    } else say(false, '/radarstation add <Radius> <Name> | list | remove <ID>');
  });
}

/** Für Tests */
export function resetRadar(): void {
  stations.clear();
  viewers.clear();
  snapshot = '[]';
}
