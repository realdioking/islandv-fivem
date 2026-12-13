import { callRemote, onEvent, reportClientError } from '../core/events';

/**
 * ADM-01 – Port von module/cpjail/index.js (Checkpoint Prison).
 * RAGE mp.checkpoints + playerEnterCheckpoint → FiveM CreateCheckpoint + Abstandsprüfung im Tick
 * (der Bestand prüfte zusätzlich schon im render-Tick, das bleibt die eigentliche Auslösung).
 * drawSphere (Debug-Zeichnung) → DrawMarker Typ 28 (Kugel), sichtbar ohne Debug-Modus.
 */
let active = false;
let positions: number[][] = [];
let currentIndex = 0;
let totalCount = 0;
let radius = 3;
let marker = 0;
let waitingForServer = false;
let lastTriggerAt = 0;
let tick = 0;

function clearMarker(): void {
  if (marker) DeleteCheckpoint(marker);
  marker = 0;
}

function createCurrentCheckpoint(): void {
  clearMarker();
  // Phase 1b: mehr Checkpoints als Streckenpunkte = mehrere Runden (Index läuft im Kreis)
  if (positions.length === 0 || currentIndex >= totalCount) return;
  const pos = positions[currentIndex % positions.length];
  if (!pos) return;
  SetNewWaypoint(pos[0]!, pos[1]!);
  marker = CreateCheckpoint(1, pos[0]!, pos[1]!, pos[2]! - 1, 0, 0, 0, radius, 255, 100, 0, 80, 0);
}

function stop(): void {
  active = false;
  positions = [];
  currentIndex = 0;
  totalCount = 0;
  clearMarker();
  if (tick) clearTick(tick);
  tick = 0;
}

function frame(): void {
  if (!active) return;
  const pos = positions.length ? positions[currentIndex % positions.length] : undefined;
  if (!pos || currentIndex >= totalCount) return;
  if (waitingForServer && Date.now() - lastTriggerAt > 3000) waitingForServer = false;
  if (waitingForServer) return;
  const x = Number(pos[0]) || 0;
  const y = Number(pos[1]) || 0;
  const z = Number(pos[2]) || 0;
  const size = (radius + 1) * 2;
  DrawMarker(28, x, y, z - 0.5, 0, 0, 0, 0, 0, 0, size, size, size, 255, 100, 0, 100, false, false, 2, false, null as unknown as string, null as unknown as string, false);
  const [px, py, pz] = GetEntityCoords(PlayerPedId(), true) as number[];
  if (Math.hypot(px! - x, py! - y, pz! - z) <= radius + 2) {
    waitingForServer = true;
    lastTriggerAt = Date.now();
    callRemote('cpjail_checkpointReached', currentIndex);
  }
}

export function initCpjail(): void {
  onEvent('cpjail_start', (count: number, positionsJson: string, r: number) => {
    try {
      totalCount = Number(count);
      positions = JSON.parse(positionsJson) as number[][];
      radius = Number(r) || 3;
      currentIndex = 0;
      active = true;
      waitingForServer = false;
      createCurrentCheckpoint();
      if (!tick) tick = setTick(frame);
    } catch (e) {
      console.error('CPJail start error: ' + String(e));
      reportClientError('cpjail_start', e);
    }
  });
  onEvent('cpjail_nextCheckpoint', (done: number, total: number) => {
    currentIndex = Number(done);
    totalCount = Number(total);
    waitingForServer = false;
    createCurrentCheckpoint();
  });
  onEvent('cpjail_stop', () => {
    waitingForServer = false;
    stop();
  });
}
