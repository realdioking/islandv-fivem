/**
 * /mapdiag (13.12.2026, Betreibermeldung „Der unsichtbare Berg ist immer noch da, man fällt immer noch durch“):
 * Datenformat des Diagnoseberichts, den der Client des Admins erhebt, plus Prüfung und Auswertung auf dem Server.
 * Der Bericht stammt vom Client → der Server übernimmt nur begrenzte, typgeprüfte Felder (niemals ungeprüft).
 */
import {
  PDM_IPLS,
  RICHMAN_VILLA_IPLS,
  VINEWOOD_RESIDENCE_IPLS,
  WESTON_ESTATE_CANDIDATES,
  WESTON_ESTATE_GENERIC,
} from './world-ipls';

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
  /** 14.12.2026 (PDM): vom Port aktivierte Interior-Entity-Sets (interior 0 = Interior nicht gefunden) */
  entitySets: MapDiagEntitySet[];
}

export interface MapDiagEntitySet {
  interior: number;
  name: string;
  /** IsInteriorEntitySetActive laut Spiel */
  active: boolean;
  source: string;
}

/**
 * 14.12.2026: Beobachtete IPL-Gruppen der Welt-Fixes (shared/world-ipls.ts) mit Ort laut Quelle (bob74_ipl). Hinweiszeile
 * nur, wenn der Admin in der Nähe steht (≤ MAPDIAG_GROUP_RADIUS m) oder eine Gruppen-IPL (außer der generischen
 * Standardversion) nicht aktiv ist.
 */
export interface MapDiagGroup {
  key: string;
  label: string;
  ipls: readonly string[];
  /** verschlossene Standardversion (nur beobachten, Fehlen ist kein Befund) */
  generic?: string;
  /** x, y laut Quelle */
  center: readonly [number, number];
}
export const MAPDIAG_GROUP_RADIUS = 300;

/** IPLs, die im Bestand (RageMP login/index.js) entfernt wurden und seit 12.12.2026 geladen bleiben – immer mitprüfen. */
export const MAPDIAG_WATCH_IPLS: readonly string[] = ['hei_bh1_22', 'hei_bh1_lod', 'hei_cs1_05', 'hei_cs1_lod2'];

/** Kandidaten Weston-Anwesen (shared/world-ipls.ts) samt generischer Version – immer mitprüfen, eigener Hinweis. */
export const MAPDIAG_WESTON_IPLS: readonly string[] = [...WESTON_ESTATE_CANDIDATES, WESTON_ESTATE_GENERIC];

/** 14.12.2026: Gruppen (Koordinaten: bob74_ipl client.lua bzw. dlc_mansions/mansion1–3.lua, Simeon-Kommentar). */
export const MAPDIAG_GROUPS: readonly MapDiagGroup[] = [
  { key: 'weston', label: 'Weston-Kandidaten', ipls: WESTON_ESTATE_CANDIDATES, generic: WESTON_ESTATE_GENERIC, center: [-2601.712, 1874.826] },
  { key: 'vinewood', label: 'Vinewood Residence', ipls: VINEWOOD_RESIDENCE_IPLS, generic: 'apa_ch2_04_mansion_generic', center: [543.852, 712.754] },
  { key: 'richman', label: 'Richman Villa', ipls: RICHMAN_VILLA_IPLS, generic: 'hei_ch1_06e_mansion_generic', center: [-1630.434, 470.852] },
  { key: 'pdm', label: 'Premium Deluxe Motorsport', ipls: PDM_IPLS, center: [-47.1617, -1115.3327] },
];

/** Alle IPLs der Gruppen samt generischer Versionen, ohne Dubletten – immer mitprüfen. */
export const MAPDIAG_GROUP_IPLS: readonly string[] = [
  ...new Set(MAPDIAG_GROUPS.flatMap((g) => (g.generic ? [...g.ipls, g.generic] : [...g.ipls]))),
];
const GROUP_SET = new Set(MAPDIAG_GROUP_IPLS.map((n) => n.toLowerCase()));

/** Gültiger IPL-Name für /mapdiag ipl (GTA-IPL-Namen: Buchstaben, Ziffern, Unterstrich). */
export const IPL_NAME = /^[A-Za-z0-9_]{1,64}$/;

/** 14.12.2026: 64 → 128 – Port-Änderungen (≈ 60) plus Beobachtungsliste passen sonst nicht mehr in den Bericht. */
export const MAPDIAG_MAX_IPLS = 128;
export const MAPDIAG_MAX_PROBES = 16;
export const MAPDIAG_MAX_SETS = 16;
/** Obergrenze der JSON-Antwort des Clients (14.12.2026: 16 000 → 32 000, passend zu MAPDIAG_MAX_IPLS) */
export const MAPDIAG_MAX_JSON = 32_000;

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
  if (!Array.isArray(o.entitySets) || o.entitySets.length > MAPDIAG_MAX_SETS) return null;
  const entitySets: MapDiagEntitySet[] = [];
  for (const e of o.entitySets) {
    const s = obj(e);
    const sInterior = s ? num(s.interior, 2 ** 31) : null;
    const name = s ? text(s.name, 64, IPL_NAME) : null;
    const active = s ? bool(s.active) : null;
    const source = s ? text(s.source, 16, /^[a-z]+$/) : null;
    if (sInterior === null || !name || active === null || source === null) return null;
    entitySets.push({ interior: sInterior, name, active, source });
  }
  return {
    x, y, z, heading, zone, build, interior, interiorAtCoords, collisionBefore, collisionAfter, groundBelow, groundTop, ray,
    heightAboveGround, falling, inWater, island, ipls, probes, entitySets,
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
  const watchOff = r.ipls.filter((i) => i.action === '' && !i.active && !GROUP_SET.has(i.name.toLowerCase())).map((i) => i.name);
  if (watchOff.length) out.push(`Beobachtete Bestands-IPLs nicht aktiv: ${watchOff.join(', ')}.`);
  // 14.12.2026: je Gruppe (Weston, weitere Anwesen, PDM) eine Zeile – in der Nähe oder wenn etwas fehlt
  for (const g of MAPDIAG_GROUPS) {
    const names = new Set([...g.ipls, ...(g.generic ? [g.generic] : [])].map((n) => n.toLowerCase()));
    const members = r.ipls.filter((i) => names.has(i.name.toLowerCase()));
    if (!members.length) continue;
    const generic = g.generic?.toLowerCase();
    const near = Math.hypot(r.x - g.center[0], r.y - g.center[1]) <= MAPDIAG_GROUP_RADIUS;
    if (!near && !members.some((i) => !i.active && i.name.toLowerCase() !== generic)) continue;
    const on = members.filter((i) => i.active).map((i) => i.name);
    const off = members.filter((i) => !i.active).map((i) => i.name);
    out.push(`${g.label} aktiv ${on.length}/${members.length}${on.length ? `: ${on.join(', ')}` : ''}${off.length ? ` · nicht aktiv: ${off.join(', ')}` : ''}.`);
  }
  const missingInterior = r.entitySets.filter((s) => s.interior === 0).map((s) => s.name);
  if (missingInterior.length) out.push(`Interior für Entity-Sets nicht gefunden: ${missingInterior.join(', ')}.`);
  const setsOff = r.entitySets.filter((s) => s.interior !== 0 && !s.active).map((s) => `${s.name} (Interior ${s.interior})`);
  if (setsOff.length) out.push(`Entity-Sets nicht aktiv: ${setsOff.join(', ')}.`);
  const here = r.interior || r.interiorAtCoords;
  const setsHere = r.entitySets.filter((s) => s.interior !== 0 && s.interior === here && s.active).map((s) => s.name);
  if (setsHere.length) out.push(`Entity-Sets in diesem Interior aktiv: ${setsHere.join(', ')}.`);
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
