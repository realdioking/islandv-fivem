/**
 * /mapdiag (13.12.2026, Betreibermeldung „Der unsichtbare Berg ist immer noch da, man fällt immer noch durch“):
 * Datenformat des Diagnoseberichts, den der Client des Admins erhebt, plus Prüfung und Auswertung auf dem Server.
 * Der Bericht stammt vom Client → der Server übernimmt nur begrenzte, typgeprüfte Felder (niemals ungeprüft).
 */
import { WESTON_ESTATE_CANDIDATES, WESTON_ESTATE_GENERIC } from './world-ipls';

export interface MapDiagIpl {
  name: string;
  /** IsIplActive laut Spiel */
  active: boolean;
  /** Letzte Änderung durch den Port ('' = nur beobachtet, vom Port nie angefasst) */
  action: '' | 'request' | 'remove';
  source: string;
}

export interface MapDiagProbe {
  /** Versatz zur Spielerposition (m) */
  dx: number;
  dy: number;
  /** Boden von oben (z = 1000) gefunden? */
  found: boolean;
  groundZ: number;
}

export interface MapDiagReport {
  x: number;
  y: number;
  z: number;
  heading: number;
  zone: string;
  build: number;
  interior: number;
  interiorAtCoords: number;
  /** HasCollisionLoadedAroundEntity vor der Anforderung */
  collisionBefore: boolean;
  /** … nach RequestCollisionAtCoord und bis zu 2 s Warten */
  collisionAfter: boolean;
  /** GetGroundZFor_3dCoord knapp über dem Spieler (z + 2) */
  groundBelow: { found: boolean; z: number };
  /** GetGroundZFor_3dCoord von z = 1000 (höchster Boden an dieser Stelle) */
  groundTop: { found: boolean; z: number };
  /** Strahl senkrecht von z + 100 nach −200 gegen Kartenkollision (Shape-Test) */
  ray: { hit: boolean; z: number };
  heightAboveGround: number;
  falling: boolean;
  inWater: boolean;
  /** Cayo-Perico-Insel (clock.ts) gerade eingeblendet */
  island: boolean;
  ipls: MapDiagIpl[];
  probes: MapDiagProbe[];
}

/** IPLs, die im Bestand (RageMP login/index.js) entfernt wurden und seit 12.12.2026 geladen bleiben – immer mitprüfen. */
export const MAPDIAG_WATCH_IPLS: readonly string[] = ['hei_bh1_22', 'hei_bh1_lod', 'hei_cs1_05', 'hei_cs1_lod2'];

/** Kandidaten Weston-Anwesen (shared/world-ipls.ts) samt generischer Version – immer mitprüfen, eigener Hinweis. */
export const MAPDIAG_WESTON_IPLS: readonly string[] = [...WESTON_ESTATE_CANDIDATES, WESTON_ESTATE_GENERIC];
const WESTON_SET = new Set(MAPDIAG_WESTON_IPLS.map((n) => n.toLowerCase()));

/** Gültiger IPL-Name für /mapdiag ipl (GTA-IPL-Namen: Buchstaben, Ziffern, Unterstrich). */
export const IPL_NAME = /^[A-Za-z0-9_]{1,64}$/;

export const MAPDIAG_MAX_IPLS = 64;
export const MAPDIAG_MAX_PROBES = 16;
/** Obergrenze der JSON-Antwort des Clients */
export const MAPDIAG_MAX_JSON = 16_000;

const COORD = 20_000;

function num(v: unknown, limit = COORD): number | null {
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > limit) return null;
  return Math.round(n * 100) / 100;
}
function bool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}
function text(v: unknown, max: number, pattern?: RegExp): string | null {
  if (typeof v !== 'string' || v.length > max) return null;
  if (pattern && v !== '' && !pattern.test(v)) return null;
  return v;
}
function obj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function zPair(v: unknown): { found: boolean; z: number } | null {
  const o = obj(v);
  if (!o) return null;
  const found = bool(o.found);
  const z = num(o.z);
  return found === null || z === null ? null : { found, z };
}

/** Prüft den Client-Bericht feldweise; null bei jedem Formfehler (kein Teilübernehmen). */
export function sanitizeMapDiag(raw: unknown): MapDiagReport | null {
  const o = obj(raw);
  if (!o) return null;
  const x = num(o.x), y = num(o.y), z = num(o.z), heading = num(o.heading, 360);
  const zone = text(o.zone, 16, /^[A-Za-z0-9_]+$/);
  const build = num(o.build, 100_000), interior = num(o.interior, 2 ** 31), interiorAtCoords = num(o.interiorAtCoords, 2 ** 31);
  const collisionBefore = bool(o.collisionBefore), collisionAfter = bool(o.collisionAfter);
  const groundBelow = zPair(o.groundBelow), groundTop = zPair(o.groundTop);
  const rayO = obj(o.ray);
  const ray = rayO && bool(rayO.hit) !== null && num(rayO.z) !== null ? { hit: rayO.hit as boolean, z: num(rayO.z)! } : null;
  const heightAboveGround = num(o.heightAboveGround);
  const falling = bool(o.falling), inWater = bool(o.inWater), island = bool(o.island);
  if (
    x === null || y === null || z === null || heading === null || zone === null || build === null || interior === null ||
    interiorAtCoords === null || collisionBefore === null || collisionAfter === null || !groundBelow || !groundTop || !ray ||
    heightAboveGround === null || falling === null || inWater === null || island === null
  ) return null;
  if (!Array.isArray(o.ipls) || o.ipls.length > MAPDIAG_MAX_IPLS) return null;
  if (!Array.isArray(o.probes) || o.probes.length > MAPDIAG_MAX_PROBES) return null;
  const ipls: MapDiagIpl[] = [];
  for (const e of o.ipls) {
    const i = obj(e);
    const name = i ? text(i.name, 64, IPL_NAME) : null;
    const active = i ? bool(i.active) : null;
    const action = i && (i.action === '' || i.action === 'request' || i.action === 'remove') ? i.action : null;
    const source = i ? text(i.source, 16, /^[a-z]+$/) : null;
    if (!name || active === null || action === null || source === null) return null;
    ipls.push({ name, active, action, source });
  }
  const probes: MapDiagProbe[] = [];
  for (const e of o.probes) {
    const p = obj(e);
    const dx = p ? num(p.dx, 100) : null, dy = p ? num(p.dy, 100) : null;
    const found = p ? bool(p.found) : null, groundZ = p ? num(p.groundZ) : null;
    if (dx === null || dy === null || found === null || groundZ === null) return null;
    probes.push({ dx, dy, found, groundZ });
  }
  return {
    x, y, z, heading, zone, build, interior, interiorAtCoords, collisionBefore, collisionAfter, groundBelow, groundTop, ray,
    heightAboveGround, falling, inWater, island, ipls, probes,
  };
}

const f1 = (n: number) => n.toFixed(1);

/**
 * Auswertung als Hinweise. Bewusst nur Aussagen, die direkt aus den Messwerten folgen – keine Ursache wird behauptet.
 */
export function assessMapDiag(r: MapDiagReport): string[] {
  const out: string[] = [];
  if (!r.collisionAfter) out.push('Kollision um den Spieler ist auch nach Anforderung NICHT geladen (Streaming/Kartendaten fehlen hier).');
  const below = r.groundBelow.found || r.ray.hit;
  if (!below) out.push('Unter dem Spieler keine Kartenkollision (weder Boden-Abfrage noch Strahl) – Loch in der Kollision.');
  else if (r.ray.hit && r.z - r.ray.z > 5 && !r.inWater) out.push(`Kollision liegt ${f1(r.z - r.ray.z)} m unter dem Spieler – sichtbares Gelände darüber hätte keine Kollision.`);
  const around = r.probes.filter((p) => p.found);
  const missing = r.probes.length - around.length;
  if (r.probes.length > 0 && missing > 0) out.push(`${missing} von ${r.probes.length} Umgebungspunkten ohne Boden (Ausdehnung des Lochs).`);
  if (around.length > 0 && r.groundTop.found) {
    const hi = Math.max(...around.map((p) => p.groundZ));
    if (hi - r.groundTop.z > 15) out.push(`Umgebung bis ${f1(hi)} m hoch, an der Spielerstelle nur ${f1(r.groundTop.z)} m – Hang/Berg hier ohne Kollision.`);
  }
  const removed = r.ipls.filter((i) => i.action === 'remove' && !i.active).map((i) => i.name);
  if (removed.length) out.push(`Vom Port entfernte IPLs: ${removed.join(', ')}.`);
  const notLoaded = r.ipls.filter((i) => i.action === 'request' && !i.active).map((i) => i.name);
  if (notLoaded.length) out.push(`Angefordert, aber nicht aktiv: ${notLoaded.join(', ')}.`);
  const watchOff = r.ipls.filter((i) => i.action === '' && !i.active && !WESTON_SET.has(i.name.toLowerCase())).map((i) => i.name);
  if (watchOff.length) out.push(`Beobachtete Bestands-IPLs nicht aktiv: ${watchOff.join(', ')}.`);
  const weston = r.ipls.filter((i) => WESTON_SET.has(i.name.toLowerCase()));
  if (weston.length) {
    const on = weston.filter((i) => i.active).map((i) => i.name);
    const off = weston.filter((i) => !i.active).map((i) => i.name);
    out.push(`Weston-Kandidaten aktiv ${on.length}/${weston.length}${on.length ? `: ${on.join(', ')}` : ''}${off.length ? ` · nicht aktiv: ${off.join(', ')}` : ''}.`);
  }
  if (r.interior !== 0 || r.interiorAtCoords !== 0) out.push(`Spieler steht in/an Interior ${r.interior || r.interiorAtCoords}.`);
  if (out.length === 0) out.push('Keine Auffälligkeit an dieser Stelle (Kollision geladen, Boden unter dem Spieler).');
  return out;
}

/** Kurzfassung für die Benachrichtigung des Admins. */
export function summarizeMapDiag(r: MapDiagReport): string {
  return (
    `Pos ${f1(r.x)}, ${f1(r.y)}, ${f1(r.z)} (${r.zone}) · Build ${r.build} · Interior ${r.interior}` +
    ` · Kollision ${r.collisionBefore ? 'ja' : 'nein'}→${r.collisionAfter ? 'ja' : 'nein'}` +
    ` · Boden unten ${r.groundBelow.found ? f1(r.groundBelow.z) : '–'} / oben ${r.groundTop.found ? f1(r.groundTop.z) : '–'}` +
    ` · Strahl ${r.ray.hit ? f1(r.ray.z) : 'kein Treffer'} · über Boden ${f1(r.heightAboveGround)} m` +
    `${r.falling ? ' · fällt' : ''}${r.island ? ' · Insel an' : ''}`
  );
}
