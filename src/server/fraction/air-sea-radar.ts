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
import { MINUTES_MS, scaledSetting, SECONDS_MS } from '../core/tuning';
import { distance3 } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { allVehicles, vehicleByEntity } from '../vehicles/vehicle';

/**
 * Phase 3 – Coast Guard / Air Force Radar (Betreiber 12.12.2026, ADR-027).
 *
 * Jeder Spieler (Betreiber: „bei allen, aber nur in Luft- oder Wasserfahrzeugen der Army“) sieht alle ausgeparkten
 * Boote und Luftfahrzeuge (vehicleType 2 Boot, 3 Heli, 4 Flugzeug) als Blip mit Modell und Fahrzeug-ID, solange er
 * - in einem Boot oder Luftfahrzeug der Army sitzt oder
 * - in einer Radarstation steht (Kontrollturm; per /radarstation von der Administration gesetzt, weil die
 *   Turm-Position nicht im Bestand steht).
 * Abfangen (/abfangen <Fahrzeug-ID>): Fraktionsmitglieder, die die Radar-Blips auf der Karte haben, markieren einen
 * dort angezeigten Kontakt; alle Mitglieder
 * ihrer Fraktion sehen ihn MARK_MS (2 min) lang, aktualisiert alle 30 s (4 Meldungen). Danach 3 min Abklingzeit
 * ab dem Befehl (je Spieler).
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
export const MARK_MS = 2 * 60_000;
export const MARK_COOLDOWN_MS = 3 * 60_000;
/** 13.12.2026: Markierungsdauer und Abklingzeit live änderbar (/settings, Kategorie „Radar“; Standard wie oben) */
const markMs = scaledSetting('radar.markMinutes', 'Abfangen: Markierung sichtbar', 'Radar', MINUTES_MS, MARK_MS, { min: 1, max: 60 });
const markCooldownMs = scaledSetting('radar.markCooldownSeconds', 'Abfangen: Abklingzeit je Spieler', 'Radar', SECONDS_MS, MARK_COOLDOWN_MS, { min: 0, max: 3600 });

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
  return c.loaded && isConnected(c.player) && (inArmyCraft(c) || inStation(c));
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

/* ---------- Abfangen ---------- */

interface Mark {
  id: number;
  fractionId: number;
  vehicleId: number;
  timers: ReturnType<typeof setTimeout>[];
}
const marks = new Map<number, Mark>();
const markCooldown = new Map<number, number>();
let markSeq = 0;

const contact = (vehicleId: number) => radarContacts().find((x) => x[0] === vehicleId);
const fractionMembers = (fractionId: number) => [...characters.values()].filter((c) => c.loaded && c.fractionId === fractionId && isConnected(c.player));

function sendMark(m: Mark): void {
  const k = contact(m.vehicleId);
  if (!k) return endMark(m);
  const json = JSON.stringify([m.id, ...k]);
  for (const c of fractionMembers(m.fractionId)) c.player.triggerEvent('radar_mark', json);
}

function endMark(m: Mark): void {
  if (!marks.delete(m.id)) return;
  for (const t of m.timers) clearTimeout(t);
  for (const c of fractionMembers(m.fractionId)) c.player.triggerEvent('radar_unmark', m.id);
}

/** Kontakt für die eigene Fraktion markieren; liefert eine Fehlermeldung oder null */
export function intercept(c: Character, vehicleId: number, now = Date.now()): string | null {
  if (c.fractionId <= 0) return 'Abfangen ist nur für Fraktionen möglich.';
  // Betreiber: erst wenn die Radar-Blips auf der Karte sind (Sicht geprüft und Kontakte gesendet)
  if (!viewers.has(c.player.id) || !canSeeRadar(c)) return 'Abfangen geht erst, wenn du die Radar-Blips auf der Karte hast.';
  const wait = (markCooldown.get(c.characterId) ?? -Infinity) + markCooldownMs() - now;
  if (wait > 0) return `Du kannst erst in ${Math.ceil(wait / 1000)} s wieder abfangen.`;
  const shown = (JSON.parse(snapshot) as [number][]).some((x) => x[0] === vehicleId);
  if (!shown || !contact(vehicleId)) return `Kein Radarkontakt mit der ID ${vehicleId} auf deiner Karte.`;
  markCooldown.set(c.characterId, now);
  const m: Mark = { id: ++markSeq, fractionId: c.fractionId, vehicleId, timers: [] };
  marks.set(m.id, m);
  sendMark(m);
  const duration = markMs();
  for (let i = 1; i < duration / RADAR_MS; i++) m.timers.push(setTimeout(() => sendMark(m), i * RADAR_MS));
  m.timers.push(setTimeout(() => endMark(m), duration));
  for (const o of fractionMembers(c.fractionId)) notify(o.player, 'yellow', 'Abfangen', `${c.firstname} ${c.lastname} hat Kontakt ${vehicleId} markiert (${Math.round(duration / 60_000)} min).`, 8);
  return null;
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

  command('/abfangen', ({ p, c, check }) => {
    const id = tryInt(check[1]);
    if (id === null) return notify(p, 'red', 'Abfangen', '/abfangen <Fahrzeug-ID vom Radar>');
    const error = intercept(c, id);
    if (error) notify(p, 'red', 'Abfangen', error);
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
  for (const m of [...marks.values()]) for (const t of m.timers) clearTimeout(t);
  marks.clear();
  markCooldown.clear();
  stations.clear();
  viewers.clear();
  snapshot = '[]';
}
