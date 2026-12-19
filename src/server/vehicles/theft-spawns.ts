import { characterOf } from '../character/character';
import { trackEntity, untrackEntity } from '../core/entity-registry';
import { arg } from '../../shared/validation';
import { inNoNpcVehicleZone } from '../../shared/world-state';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { isConnected, players, type IvPlayer, type Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { forgetTheftSpawn, isTheftSpawn, markTheftSpawn, theftOf } from './theft';

/**
 * THEFTSPAWN 15.12.2026 (Betreiberwunsch): Auf der ganzen Karte stehen zufällig herrenlose Fahrzeuge am Straßenrand,
 * die man mit dem Dietrich aufbrechen kann (vehicles/theft.ts behandelt sie wie geparkte NPC-Fahrzeuge). Höchstens
 * theft.spawnsPerDay (Standard 30) pro Tag, über den Tag verteilt.
 *
 * Ort: Der Server kennt das Straßennetz nicht. Er wählt einen zufälligen Spieler (Dimension 0, zu Fuß oder im Auto)
 * und bittet dessen Client um einen Straßenrandpunkt in 150–400 m Entfernung (GetClosestVehicleNodeWithHeading +
 * GetPointOnRoadSide). Der Server prüft die Antwort: erwartete Antwort (expectCallback), Abstand zur SERVER-Position
 * des Spielers, Höhe, Abstand zu anderen Spawns; der Client bestimmt nur den Punkt, nie Modell, Anzahl oder Besitz.
 * Dadurch verteilen sich die Fahrzeuge dorthin, wo gespielt wird, und überall auf der Karte.
 *
 * Unberührte Fahrzeuge verschwinden nach theft.spawnLifetimeHours, wenn niemand in der Nähe ist. Sobald ein Diebstahl
 * läuft (theftOf), übernimmt theft.ts das Aufräumen. Kein DB-Schema: Zähler und Fahrzeuge leben im Speicher.
 */
const log = createLogger('theft-spawns');
const CATEGORY = 'Fahrzeugdiebstahl';
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `theft.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
export const SP = {
  perDay: int('spawnsPerDay', 'Herrenlose Fahrzeuge am Straßenrand: Anzahl pro Tag', 30, 0, 500, '0 = aus; über den Tag verteilt'),
  lifetimeH: int('spawnLifetimeHours', 'Herrenloses Fahrzeug verschwindet unberührt nach (Stunden)', 6, 1, 72),
  minDist: int('spawnMinDistance', 'Abstand zum Spieler beim Abstellen: mindestens (m)', 150, 50, 1000),
  maxDist: int('spawnMaxDistance', 'Abstand zum Spieler beim Abstellen: höchstens (m)', 400, 100, 2000),
  shareCompact: int('spawnShareCompact', 'Anteil Kompakt (Gewicht)', 40, 0, 100),
  shareMid: int('spawnShareMid', 'Anteil Mittelklasse (Gewicht)', 35, 0, 100),
  shareUpper: int('spawnShareUpper', 'Anteil Oberklasse (Gewicht)', 18, 0, 100),
  shareLuxury: int('spawnShareLuxury', 'Anteil Luxus/Sport (Gewicht)', 7, 0, 100),
};

/** Alltagsmodelle je Klasse (GTA-Standardfahrzeuge, keine Staats-/Einsatzmodelle) */
export const SPAWN_MODELS: Readonly<Record<1 | 2 | 3 | 4, readonly string[]>> = {
  1: ['blista', 'issi2', 'panto', 'prairie', 'rhapsody', 'dilettante', 'asbo'],
  2: ['asea', 'premier', 'primo', 'stanier', 'fugitive', 'tailgater', 'oracle', 'washington', 'ingot', 'intruder'],
  3: ['schafter2', 'felon', 'sentinel', 'cogcabrio', 'exemplar', 'baller2', 'cavalcade', 'huntley', 'rocoto'],
  4: ['comet2', 'carbonizzare', 'feltzer2', 'banshee', 'coquette', 'ninef'],
};
const ANSWER_EVENT = 'theft_roadside';
const MIN_GAP_M = 60;
const NEARBY_KEEP_M = 150;
const DAY_MS = 86_400_000;

interface SpawnEntry {
  entity: number;
  pos: Vec3;
  at: number;
}
const spawns = new Map<number, SpawnEntry>();
const pending = new Map<number, { from: Vec3; at: number }>();
let today = '';
let spawnedToday = 0;
let nextAt = 0;

const dayOf = (now: number) => new Date(now).toDateString();
const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);

/** Abstand bis zum nächsten Abstellen: Tag / Anzahl, ±50 % gestreut */
export function spawnGapMs(perDay: number, random: () => number = Math.random): number {
  if (perDay <= 0) return DAY_MS;
  return Math.round((DAY_MS / perDay) * (0.5 + random()));
}

/** Klasse nach Gewichten aus den Einstellungen; null = alle Gewichte 0 */
export function pickClass(random: () => number = Math.random): 1 | 2 | 3 | 4 | null {
  const w = [SP.shareCompact.get(), SP.shareMid.get(), SP.shareUpper.get(), SP.shareLuxury.get()];
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let r = random() * total;
  for (let i = 0; i < 4; i++) {
    r -= w[i]!;
    if (r < 0) return (i + 1) as 1 | 2 | 3 | 4;
  }
  return 4;
}

export function pickModel(random: () => number = Math.random): string | null {
  const cls = pickClass(random);
  if (!cls) return null;
  const list = SPAWN_MODELS[cls];
  return list[Math.floor(random() * list.length)] ?? list[0]!;
}

const randomPlate = (random: () => number = Math.random): string => {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const ch = () => L[Math.floor(random() * L.length)];
  return `${ch()}${ch()}${ch()} ${Math.floor(100 + random() * 900)}`;
};

/** Antwort des Clients prüfen: Abstand zur Server-Position, Höhe, Abstand zu anderen Spawns */
export function validRoadside(from: Vec3, pos: Vec3): boolean {
  if (![pos.x, pos.y, pos.z].every(Number.isFinite)) return false;
  if (pos.z < -50 || pos.z > 1500) return false;
  if (inNoNpcVehicleZone(pos.x, pos.y, pos.z)) return false; // z. B. Casino-Parkplatz
  const d = dist2(from, pos);
  if (d < SP.minDist.get() * 0.7 || d > SP.maxDist.get() * 1.3) return false;
  for (const s of spawns.values()) if (dist2(s.pos, pos) < MIN_GAP_M) return false;
  return true;
}

function spawnAt(pos: Vec3, heading: number, now: number): boolean {
  const model = pickModel();
  if (!model) return false;
  const ent = CreateVehicleServerSetter(GetHashKey(model), 'automobile', pos.x, pos.y, pos.z + 0.3, heading);
  if (!ent) return false;
  trackEntity(ent, 'vehicle', 'Diebstahl-Spawns');
  SetVehicleDoorsLocked(ent, 2);
  SetVehicleNumberPlateText(ent, randomPlate());
  markTheftSpawn(ent);
  spawns.set(ent, { entity: ent, pos, at: now });
  spawnedToday++;
  log.info(`Herrenloses Fahrzeug ${model} bei ${pos.x.toFixed(0)}/${pos.y.toFixed(0)} (${spawnedToday}/${SP.perDay.get()} heute)`);
  return true;
}

/** Spieler, die einen Straßenrandpunkt liefern können */
const candidates = (): IvPlayer[] =>
  players.all().filter((p) => {
    const c = characterOf(p);
    return !!c && c.loaded && !c.dead && !c.aduty && isConnected(p) && p.dimension === 0;
  });

/** Nicht mehr benötigte Spawns aufräumen: verschwunden, gestohlen (theft.ts übernimmt) oder abgelaufen ohne Zuschauer */
export function cleanupSpawns(now = Date.now()): void {
  const life = SP.lifetimeH.get() * 3_600_000;
  for (const [ent, s] of spawns) {
    if (!DoesEntityExist(ent)) {
      spawns.delete(ent);
      forgetTheftSpawn(ent);
      continue;
    }
    if (theftOf(ent)) {
      spawns.delete(ent); // Diebstahl läuft – theft.ts räumt auf (Spawn-Markierung bleibt bis dahin)
      continue;
    }
    if (now - s.at < life) continue;
    if (players.all().some((p) => p.dimension === 0 && p.distanceTo(s.pos) <= NEARBY_KEEP_M)) continue;
    spawns.delete(ent);
    forgetTheftSpawn(ent);
    untrackEntity(ent);
    DeleteEntity(ent);
  }
}

export function spawnTick(now = Date.now(), random: () => number = Math.random): void {
  cleanupSpawns(now);
  for (const [id, r] of pending) if (now - r.at > 15_000) pending.delete(id);
  const day = dayOf(now);
  if (day !== today) {
    today = day;
    spawnedToday = 0;
  }
  const perDay = SP.perDay.get();
  if (perDay <= 0 || spawnedToday >= perDay || now < nextAt) return;
  const list = candidates();
  if (list.length === 0) return;
  const p = list[Math.floor(random() * list.length)]!;
  const from = p.position;
  pending.set(p.id, { from, at: now });
  expectCallback(p, ANSWER_EVENT, 15_000);
  p.triggerEvent('theft:findRoadside', SP.minDist.get(), SP.maxDist.get());
  nextAt = now + spawnGapMs(perDay, random);
}

export function handleRoadside(p: IvPlayer, x: number, y: number, z: number, heading: number, now = Date.now()): boolean {
  const req = pending.get(p.id);
  pending.delete(p.id);
  if (!req) return false;
  const pos = { x, y, z };
  if (!validRoadside(req.from, pos)) return false;
  return spawnAt(pos, heading, now);
}

export function registerTheftSpawns(): void {
  onClient(
    ANSWER_EVENT,
    [arg.num(-10_000, 10_000), arg.num(-10_000, 10_000), arg.num(-100, 2000), arg.num(-360, 360)] as const,
    (p, x, y, z, h) => {
      handleRoadside(p, x, y, z, h);
    },
    { requireExpectation: true },
  );
  every('theftSpawns', 60_000, () => spawnTick());
}

/** Für Tests */
export function resetTheftSpawns(): void {
  spawns.clear();
  pending.clear();
  today = '';
  spawnedToday = 0;
  nextAt = 0;
}
export const theftSpawnState = () => ({ spawned: spawnedToday, active: spawns.size, pending: pending.size, nextAt });
export { isTheftSpawn };
