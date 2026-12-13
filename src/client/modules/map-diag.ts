import { MAPDIAG_WATCH_IPLS, MAPDIAG_WESTON_IPLS, IPL_NAME, type MapDiagIpl, type MapDiagProbe, type MapDiagReport } from '../../shared/map-diag';
import { WESTON_ESTATE_CANDIDATES } from '../../shared/world-ipls';
import { callRemote, onEvent } from '../core/events';
import { iplChanges, removeIpl, requestIpl } from '../core/ipls';
import { localPlayer as player } from '../core/player-state';
import { delay } from '../core/util';

/**
 * /mapdiag (13.12.2026): Kartendiagnose für Admins an der aktuellen Position. Anlass: Betreibermeldung „unsichtbarer
 * Berg, man fällt durch“ – die Ursache ist ohne Messung im Spiel nicht belegbar. Erhoben werden Position, Spielbuild,
 * Interior, Kollisionsstatus, Bodenhöhen (unter dem Spieler, von oben, Strahl, Umgebungsring) und der Zustand aller
 * vom Port geänderten IPLs. Der Bericht geht in die F8-Konsole und an den Server (Auswertung, Admin-Log).
 * Nur auf Serveranforderung (Recht „welt.mapdiag“); kein Tick, keine dauerhafte Last.
 */
const COLLISION_WAIT_MS = 2000;
const PROBE_RADIUS = 15;
const PROBE_COUNT = 8;
const TOP_Z = 1000;

function groundAt(x: number, y: number, z: number): { found: boolean; z: number } {
  const [found, gz] = GetGroundZFor_3dCoord(x, y, z, false);
  return { found: Boolean(found), z: found ? gz : 0 };
}

function rayDown(x: number, y: number, z: number, ped: number): { hit: boolean; z: number } {
  // Flag 1 = Kartenkollision; eigener Ped ausgenommen
  const handle = StartExpensiveSynchronousShapeTestLosProbe(x, y, z + 100, x, y, -200, 1, ped, 7);
  const [, hit, end] = GetShapeTestResult(handle);
  return { hit: Boolean(hit), z: hit ? Number(end?.[2]) || 0 : 0 };
}

function iplStates(): MapDiagIpl[] {
  const out = new Map<string, MapDiagIpl>();
  for (const c of iplChanges()) out.set(c.name.toLowerCase(), { name: c.name, active: IsIplActive(c.name), action: c.action, source: c.source });
  for (const name of [...MAPDIAG_WATCH_IPLS, ...MAPDIAG_WESTON_IPLS]) {
    if (!out.has(name.toLowerCase())) out.set(name.toLowerCase(), { name, active: IsIplActive(name), action: '', source: '' });
  }
  return [...out.values()].filter((i) => IPL_NAME.test(i.name)).slice(0, 64);
}

export async function collectMapDiag(): Promise<MapDiagReport> {
  const ped = PlayerPedId();
  const [x, y, z] = GetEntityCoords(ped, false) as [number, number, number];
  const collisionBefore = HasCollisionLoadedAroundEntity(ped);
  RequestCollisionAtCoord(x, y, z);
  const until = GetGameTimer() + COLLISION_WAIT_MS;
  while (!HasCollisionLoadedAroundEntity(ped) && GetGameTimer() < until) await delay(100);
  const probes: MapDiagProbe[] = [];
  for (let i = 0; i < PROBE_COUNT; i++) {
    const a = (i / PROBE_COUNT) * Math.PI * 2;
    const dx = Math.round(Math.cos(a) * PROBE_RADIUS * 100) / 100;
    const dy = Math.round(Math.sin(a) * PROBE_RADIUS * 100) / 100;
    const g = groundAt(x + dx, y + dy, TOP_Z);
    probes.push({ dx, dy, found: g.found, groundZ: g.z });
  }
  return {
    x, y, z,
    heading: GetEntityHeading(ped),
    zone: GetNameOfZone(x, y, z),
    build: GetGameBuildNumber(),
    interior: GetInteriorFromEntity(ped),
    interiorAtCoords: GetInteriorAtCoords(x, y, z),
    collisionBefore,
    collisionAfter: HasCollisionLoadedAroundEntity(ped),
    groundBelow: groundAt(x, y, z + 2),
    groundTop: groundAt(x, y, TOP_Z),
    ray: rayDown(x, y, z, ped),
    heightAboveGround: GetEntityHeightAboveGround(ped),
    falling: IsPedFalling(ped),
    inWater: IsEntityInWater(ped),
    island: player.showIsland,
    ipls: iplStates(),
    probes,
  };
}

async function runDiag(): Promise<void> {
  const report = await collectMapDiag();
  console.log(`[IslandV] /mapdiag ${JSON.stringify(report)}`);
  callRemote('mapdiag_result', JSON.stringify(report));
}

/**
 * Von `/mapdiag weston an` selbst eingeschaltete Kandidaten. `aus` entfernt nur diese – IPLs, die schon vorher aktiv
 * waren (vom Spiel oder einem anderen Modul geladen), bleiben unangetastet.
 */
const westonEnabled = new Set<string>();

/** Weston-Kandidaten (shared/world-ipls.ts) nur für diesen Client an-/abschalten. */
export function toggleWestonCandidates(on: boolean): void {
  if (on) {
    for (const name of WESTON_ESTATE_CANDIDATES) {
      if (IsIplActive(name)) continue;
      requestIpl(name, 'mapdiag');
      westonEnabled.add(name);
    }
    return;
  }
  for (const name of westonEnabled) removeIpl(name, 'mapdiag');
  westonEnabled.clear();
}

export function initMapDiag(): void {
  // mode: 'run' = Diagnose; 'ipl' = IPL nur für diesen Client an-/abschalten (Prüfschritt), danach Diagnose;
  // 'weston' = Kandidatenliste Weston-Anwesen an/aus, danach Diagnose
  onEvent('iv:mapdiag', async (mode: unknown, name: unknown, on: unknown) => {
    if (mode === 'ipl') {
      if (typeof name !== 'string' || !IPL_NAME.test(name)) return;
      if (on === true) requestIpl(name, 'mapdiag');
      else removeIpl(name, 'mapdiag');
      await delay(500);
    } else if (mode === 'weston') {
      toggleWestonCandidates(on === true);
      await delay(1000);
    } else if (mode !== 'run') return;
    await runDiag();
  });
}
