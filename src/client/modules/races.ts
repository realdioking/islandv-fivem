import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * RACE – Rennstrecken clientseitig (13.12.2026, Server races/races.ts, Spezifikation docs/specs/RACE-rennstrecken.md).
 *
 * Nur Anzeige: Der Server schickt die Tore der Fahrt (race_go) und den Fortschritt (race_progress). Der Client meldet
 * KEINEN Checkpoint – Durchfahrt und Zeit prüft der Server über Positionsproben. Angezeigt werden das aktuelle und das
 * folgende Tor als GTA-Checkpoint (persistente Objekte, kein Tick pro Frame) und ein Routen-Blip auf dem aktuellen Tor.
 * Während des Countdowns wird das eigene Fahrzeug festgehalten (Fehlstart prüft der Server trotzdem).
 * Team-Editor: race_editor zeigt den Entwurf (/strecke) als nummerierte Blips und den letzten Checkpoint.
 */
export type GateTuple = [x: number, y: number, z: number, radius: number, finish: number, lap: number];

export interface PlanItem {
  gate: number;
  /** GTA-Checkpointtyp: 1 = Pfeil zum nächsten Tor, 4 = Zielflagge */
  type: number;
  pos: [number, number, number];
  pointTo: [number, number, number];
  radius: number;
  alpha: number;
}

/** Was angezeigt wird: aktuelles Tor (deutlich) und das folgende (blass) */
export function displayPlan(gates: readonly GateTuple[], next: number): PlanItem[] {
  const out: PlanItem[] = [];
  for (let i = next; i < Math.min(gates.length, next + 2); i++) {
    const g = gates[i]!;
    const after = gates[i + 1];
    const finish = g[4] === 1;
    out.push({
      gate: i,
      type: finish ? 4 : 1,
      pos: [g[0], g[1], g[2]],
      pointTo: after ? [after[0], after[1], after[2]] : [g[0], g[1], g[2]],
      radius: Math.max(1, Math.min(60, g[3])),
      alpha: i === next ? 170 : 70,
    });
  }
  return out;
}

/** Tore aus dem Server-JSON lesen (unplausible Einträge verwerfen) */
export function parseGates(raw: unknown): GateTuple[] {
  if (!Array.isArray(raw)) return [];
  const out: GateTuple[] = [];
  for (const g of raw) {
    if (!Array.isArray(g) || g.length < 6) continue;
    const v = g.slice(0, 6).map(Number);
    if (v.some((n) => !Number.isFinite(n))) continue;
    out.push(v as GateTuple);
  }
  return out;
}

interface Race {
  name: string;
  gates: GateTuple[];
  laps: number;
  next: number;
}
let race: Race | null = null;
let shown: number[] = [];
let routeBlip = 0;
let frozen = 0;
let unfreezeTimer: ReturnType<typeof setTimeout> | null = null;
let editorShown: number[] = [];
let editorBlips: number[] = [];

const hud = (data: Record<string, unknown>) => callComponent('RaceHud', 'setData', [JSON.stringify(data)], true);
const parse = (json: unknown): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(String(json ?? ''));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

function clearShown(): void {
  for (const h of shown) DeleteCheckpoint(h);
  shown = [];
  if (routeBlip && DoesBlipExist(routeBlip)) RemoveBlip(routeBlip);
  routeBlip = 0;
}

function render(): void {
  clearShown();
  if (!race) return;
  for (const it of displayPlan(race.gates, race.next)) {
    const h = CreateCheckpoint(it.type, it.pos[0], it.pos[1], it.pos[2] - 1, it.pointTo[0], it.pointTo[1], it.pointTo[2], it.radius, 254, 198, 39, it.alpha, 0);
    SetCheckpointCylinderHeight(h, 6, 6, it.radius);
    shown.push(h);
  }
  const cur = race.gates[race.next];
  if (cur) {
    routeBlip = AddBlipForCoord(cur[0], cur[1], cur[2]);
    SetBlipColour(routeBlip, 5);
    SetBlipRoute(routeBlip, true);
    SetBlipRouteColour(routeBlip, 5);
  }
}

function freeze(seconds: number): void {
  unfreeze();
  const veh = GetVehiclePedIsIn(PlayerPedId(), false);
  if (!veh) return;
  FreezeEntityPosition(veh, true);
  frozen = veh;
  // Sicherheitsnetz: auch ohne Startsignal (Abbruch, Verbindung) nie festhängen
  unfreezeTimer = setTimeout(unfreeze, (Math.max(0, seconds) + 3) * 1000);
}

function unfreeze(): void {
  if (unfreezeTimer) clearTimeout(unfreezeTimer);
  unfreezeTimer = null;
  if (frozen && DoesEntityExist(frozen)) FreezeEntityPosition(frozen, false);
  frozen = 0;
}

function endRace(): void {
  race = null;
  clearShown();
  unfreeze();
}

function clearEditor(): void {
  for (const h of editorShown) DeleteCheckpoint(h);
  for (const b of editorBlips) if (DoesBlipExist(b)) RemoveBlip(b);
  editorShown = [];
  editorBlips = [];
}

function showEditor(json: unknown): void {
  clearEditor();
  const d = parse(json);
  if (!d) return;
  const start = Array.isArray(d.start) ? d.start.map(Number) : null;
  if (start && start.length >= 3 && start.every(Number.isFinite)) {
    const b = AddBlipForCoord(start[0]!, start[1]!, start[2]!);
    SetBlipSprite(b, 38);
    SetBlipColour(b, 3);
    editorBlips.push(b);
  }
  const cps = Array.isArray(d.cps) ? d.cps : [];
  cps.forEach((raw: unknown, i: number) => {
    if (!Array.isArray(raw)) return;
    const [x, y, z, r] = raw.map(Number);
    if (![x, y, z, r].every((n) => Number.isFinite(n))) return;
    const b = AddBlipForCoord(x!, y!, z!);
    SetBlipColour(b, 5);
    ShowNumberOnBlip(b, i + 1);
    editorBlips.push(b);
    // nur der zuletzt gesetzte Checkpoint als 3D-Ring (GTA begrenzt die Zahl gleichzeitiger Checkpoints)
    if (i === cps.length - 1) {
      const h = CreateCheckpoint(4, x!, y!, z! - 1, x!, y!, z!, Math.max(1, Math.min(60, r!)), 79, 108, 130, 120, 0);
      SetCheckpointCylinderHeight(h, 6, 6, r!);
      editorShown.push(h);
    }
  });
}

export function initRaces(): void {
  onEvent('race_countdown', (json: unknown) => {
    const d = parse(json);
    if (!d) return;
    endRace();
    const seconds = Math.max(0, Math.min(30, Number(d.seconds) || 0));
    freeze(seconds);
    hud({ state: 'countdown', name: String(d.name ?? ''), seconds, total: Number(d.total) || 0, laps: Number(d.laps) || 1 });
  });
  onEvent('race_go', (json: unknown) => {
    const d = parse(json);
    if (!d) return;
    unfreeze();
    race = { name: String(d.name ?? ''), gates: parseGates(d.gates), laps: Number(d.laps) || 1, next: 0 };
    render();
    PlaySoundFrontend(-1, 'GO', 'HUD_MINI_GAME_SOUNDSET', true);
    hud({ state: 'running', name: race.name, total: race.gates.length, laps: race.laps, cp: 0, lap: 1, elapsed: 0 });
  });
  onEvent('race_progress', (json: unknown) => {
    const d = parse(json);
    if (!d || !race) return;
    const next = Math.trunc(Number(d.next));
    if (!Number.isFinite(next) || next < 0 || next > race.gates.length) return;
    race.next = next;
    render();
    PlaySoundFrontend(-1, 'CHECKPOINT_NORMAL', 'HUD_MINI_GAME_SOUNDSET', true);
    hud({ state: 'running', cp: next, lap: Number(d.lap) || 1, elapsed: Number(d.elapsed) || 0 });
  });
  onEvent('race_finish', (json: unknown) => {
    const d = parse(json);
    endRace();
    PlaySoundFrontend(-1, 'CHECKPOINT_PERFECT', 'HUD_MINI_GAME_SOUNDSET', true);
    const place = Number(d?.place);
    hud({ state: 'done', ms: Number(d?.ms) || 0, note: Number.isInteger(place) && place > 0 ? `Platz ${place}` : 'Ziel!' });
  });
  onEvent('race_stop', (reason: unknown) => {
    endRace();
    hud({ state: 'stop', note: String(reason ?? '').slice(0, 120) });
  });
  onEvent('race_editor', (json: unknown) => showEditor(json));

  // Handy-App „Rennen“
  for (const name of ['races_request', 'races_requestTrack', 'races_requestSeason', 'races_locate']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('smartphone_setRaceData', (json: unknown) => {
    const d = parse(json);
    if (d) callComponent('races', 'setData', [d], true);
  });
  onEvent('smartphone_setRaceTrack', (json: unknown) => {
    const d = parse(json);
    if (d) callComponent('races', 'setTrack', [d], true);
  });
  // SEASON 14.12.2026: Reiter „Saison“ (server events/season-scoring.ts)
  onEvent('smartphone_setRaceSeason', (json: unknown) => {
    const d = parse(json);
    if (d) callComponent('races', 'setSeason', [d], true);
  });
}
