import { onEvent } from '../core/events';
import { windows } from '../core/nui';
import { localPlayer } from '../core/player-state';
import { serverIdFromBag } from './controls';

/**
 * ADMINTAG (15.12.2026): Port des Nametag-render-Handlers aus IslandV-Client/module/player/index.js (Zeilen 428–499).
 *
 * 1. Admin-Nametags: „Vorname Nachname (Spielername) [Charakter-ID]“ plus Lebensbalken (grün) und – bei Rüstung –
 *    Rüstungsbalken (blau) über jedem anderen Spieler. Die Liste (Server-ID → Name, Charakter-ID) schickt der Server
 *    nur an Admins im Dienst bzw. mit eingeblendeten Namen, bereits nach Adminrang gefiltert (server/admin/nametags.ts).
 * 2. „Admindienst“ in Rot über Admins im Dienst – für Betrachter ohne Admindienst, deren Rang den des Admins nicht
 *    übersteigt, nicht bei /spy (Bestand: aduty/adminRank/spy aus SharedData, hier aus denselben State Bags).
 *
 * Effizienz: Der Frame-Tick läuft nur, solange mindestens ein Spieler in Reichweite etwas angezeigt bekommt
 * (Admindienst aus und kein Admin im Dienst in der Nähe → kein Tick). Die Zielliste baut ein 250-ms-Intervall aus den
 * gestreamten Spielern; State Bags werden dabei nicht je Spieler gelesen: „aduty“ wird per Änderungs-Handler
 * zwischengespeichert, spy/adminRank nur für die (seltenen) Admins im Dienst gelesen.
 * Wie im Bestand: nicht während des X-Menüs, Höchstabstand 1500 (innerhalb der Streaming-Reichweite).
 */
export const NAMETAG_MAX_DISTANCE = 1500;
export const NAMETAG_REFRESH_MS = 250;
/** Höhe des Ankers über dem Kopfknochen (m) – RAGE lieferte die Position fertig (mp.nametags) */
const HEAD_OFFSET = 0.5;
const SKEL_HEAD = 31086;
const BAR_WIDTH = 0.03;
const BAR_HEIGHT = 0.0065;
const BAR_BORDER = 0.001;

export interface NametagInfo {
  name: string;
  charId: number;
  /** ADMINTAG2 15.12.2026: Accountname aus der DB (leer → FiveM-Name als Rückfall) */
  account: string;
  /** ADMINTAG2: Fraktions-ID */
  frac: number;
}
export interface NametagTarget {
  player: number;
  serverId: number;
  /** Admin-Nametag (Name + Balken) */
  info: NametagInfo | null;
  /** roter „Admindienst“-Hinweis */
  duty: boolean;
}

/** Vom Server freigegebene Einträge (leer für Nicht-Admins) */
const entries = new Map<number, NametagInfo>();
/** Server-IDs mit State Bag aduty === true */
const dutyIds = new Set<number>();
/** Server-IDs, deren aduty-Zustand bekannt ist (Handler oder einmaliges Lesen beim ersten Auftauchen) */
const knownDuty = new Set<number>();
let targets: NametagTarget[] = [];
let tick: number | null = null;

/** Serverliste prüfen und übernehmen; ungültige Einträge werden verworfen */
export function setNametagEntries(raw: unknown): void {
  entries.clear();
  let list: unknown;
  try {
    list = JSON.parse(String(raw ?? '[]'));
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) return;
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const { id, name, charId, account, frac } = e as Record<string, unknown>;
    if (!Number.isInteger(id) || typeof name !== 'string' || !Number.isInteger(charId)) continue;
    entries.set(id as number, {
      name,
      charId: charId as number,
      account: typeof account === 'string' ? account : '',
      frac: Number.isInteger(frac) ? (frac as number) : 0,
    });
  }
}

/** Bestand: `players.getVariable("aduty") && !player.aduty && player.adminRank <= adminRank && !spy` */
export function dutyLabelVisible(viewer: { aduty: boolean; adminRank: number }, target: { adminRank: number; spy: boolean }): boolean {
  return !viewer.aduty && viewer.adminRank <= target.adminRank && !target.spy;
}

/**
 * Text der Admin-Nametag. Bestand: name + " (" + players.name + ") [" + charID + "]" – in RageMP war players.name der
 * Accountname. ADMINTAG2 15.12.2026 (Betreiber): statt FiveM-Name der Accountname aus der DB, dazu die Fraktions-ID.
 */
export function nametagLabel(info: NametagInfo, playerName: string): string {
  return `${info.name} (${info.account || playerName}) [${info.charId}] Frak ${info.frac}`;
}

/** Leben 0–1 wie RAGE getHealth()/100 (FiveM-Ped: 100 = tot, 200 = voll; Skala wie IvPlayer.health) */
export function healthFraction(entityHealth: number): number {
  return Math.max(0, Math.min(100, entityHealth - 100)) / 100;
}

export function setDuty(serverId: number, onDuty: boolean): void {
  knownDuty.add(serverId);
  if (onDuty) dutyIds.add(serverId);
  else dutyIds.delete(serverId);
}

/** Zielliste aus den gestreamten Spielern bauen und den Frame-Tick nur bei Bedarf laufen lassen */
export function refreshNametags(): void {
  const me = PlayerId();
  const list: NametagTarget[] = [];
  const active = new Set<number>();
  for (const pl of GetActivePlayers() as number[]) {
    if (pl === me) continue;
    const serverId = GetPlayerServerId(pl);
    active.add(serverId);
    if (!knownDuty.has(serverId)) setDuty(serverId, Player(serverId).state.aduty === true);
    const info = entries.get(serverId) ?? null;
    let duty = false;
    if (dutyIds.has(serverId)) {
      const st = Player(serverId).state;
      duty = dutyLabelVisible(localPlayer, { adminRank: Number(st.adminRank) || 0, spy: st.spy === true });
    }
    if (info || duty) list.push({ player: pl, serverId, info, duty });
  }
  // Nicht mehr gestreamte: beim Wiederauftauchen neu lesen (Handler feuert evtl. nicht für Spieler außer Reichweite)
  for (const id of knownDuty) {
    if (!active.has(id)) {
      knownDuty.delete(id);
      dutyIds.delete(id);
    }
  }
  targets = list;
  if (list.length > 0 && tick === null) tick = setTick(drawNametags);
  else if (list.length === 0 && tick !== null) {
    clearTick(tick);
    tick = null;
  }
}

function drawText(text: string, x: number, y: number, r: number, g: number, b: number): void {
  SetTextFont(4);
  SetTextScale(0.4, 0.4);
  SetTextColour(r, g, b, 255);
  SetTextOutline();
  SetTextCentre(true);
  BeginTextCommandDisplayText('STRING');
  AddTextComponentSubstringPlayerName(text);
  EndTextCommandDisplayText(x, y);
}

/** Balken wie Bestand (graphics.drawRect: Mittelpunkt, Breite, Höhe, Farbe) */
function drawBars(x: number, y: number, health: number, armour: number): void {
  const y2 = y + 0.042;
  if (armour > 0) {
    let x2 = x - BAR_WIDTH / 2 - BAR_BORDER / 2;
    DrawRect(x2, y2, BAR_WIDTH + BAR_BORDER * 2, 0.0085, 0, 0, 0, 200);
    DrawRect(x2, y2, BAR_WIDTH, BAR_HEIGHT, 150, 150, 150, 255);
    DrawRect(x2 - (BAR_WIDTH / 2) * (1 - health), y2, BAR_WIDTH * health, BAR_HEIGHT, 0, 255, 0, 255);
    x2 = x + BAR_WIDTH / 2 + BAR_BORDER / 2;
    DrawRect(x2, y2, BAR_WIDTH + BAR_BORDER * 2, BAR_HEIGHT + BAR_BORDER * 2, 0, 0, 0, 200);
    DrawRect(x2, y2, BAR_WIDTH, BAR_HEIGHT, 150, 150, 150, 255);
    DrawRect(x2 - (BAR_WIDTH / 2) * (1 - armour), y2, BAR_WIDTH * armour, BAR_HEIGHT, 48, 108, 135, 255);
  } else {
    DrawRect(x, y2, BAR_WIDTH + BAR_BORDER * 2, BAR_HEIGHT + BAR_BORDER * 2, 0, 0, 0, 200);
    DrawRect(x, y2, BAR_WIDTH, BAR_HEIGHT, 150, 150, 150, 255);
    DrawRect(x - (BAR_WIDTH / 2) * (1 - health), y2, BAR_WIDTH * health, BAR_HEIGHT, 0, 255, 0, 200);
  }
}

function drawNametags(): void {
  if (windows.window === 'XMenu') return;
  const [cx, cy, cz] = GetFinalRenderedCamCoord() as [number, number, number];
  const screenH = (GetActiveScreenResolution() as [number, number])[1] || 1080;
  for (const t of targets) {
    const ped = GetPlayerPed(t.player);
    if (!ped || !DoesEntityExist(ped)) continue;
    const [hx, hy, hz] = GetPedBoneCoords(ped, SKEL_HEAD, 0, 0, 0) as [number, number, number];
    const wz = hz + HEAD_OFFSET;
    const distance = Math.hypot(hx - cx, hy - cy, wz - cz);
    if (distance > NAMETAG_MAX_DISTANCE) continue;
    const [onScreen, x, sy] = World3dToScreen2d(hx, hy, wz);
    if (!onScreen) continue;
    const scale = Math.max(0.6, distance / NAMETAG_MAX_DISTANCE);
    const y = sy - scale * (0.005 * (screenH / 1080));
    if (t.info) {
      drawText(nametagLabel(t.info, GetPlayerName(t.player)), x, y, 255, 255, 255);
      drawBars(x, y, healthFraction(GetEntityHealth(ped)), Math.max(0, Math.min(100, GetPedArmour(ped))) / 100);
    }
    if (t.duty) drawText('Admindienst', x, y, 255, 0, 0);
  }
}

export function nametagTargetsForTests(): NametagTarget[] {
  return targets;
}
export function nametagTickActiveForTests(): boolean {
  return tick !== null;
}
export function resetNametagsForTests(): void {
  entries.clear();
  dutyIds.clear();
  knownDuty.clear();
  targets = [];
  if (tick !== null) clearTick(tick);
  tick = null;
}

export function initAdminNametags(): void {
  onEvent('iv:admintag:set', (raw: unknown) => {
    setNametagEntries(raw);
    refreshNametags();
  });
  AddStateBagChangeHandler('aduty', '', (bagName: string, _key: string, value: unknown) => {
    const id = serverIdFromBag(bagName);
    if (id >= 0) setDuty(id, value === true);
  });
  setInterval(refreshNametags, NAMETAG_REFRESH_MS);
}
