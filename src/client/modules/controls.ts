import { walkingWithWindow, windows } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { animMenuOpen } from './interaction';

/**
 * Steuerungssperre und Unsichtbarkeit aus dem render-Tick von module/player/index.js (ab Zeile 840).
 * In FiveM gilt DisableControlAction nur für den laufenden Frame. Die EnableControlAction-Aufrufe des Bestands
 * (Rücksetzen nach Tod/Fenster) sind deshalb unnötig und entfallen; die Sperren werden 1:1 übernommen.
 * Wetter, Insel-Karte, Laufstile und weitere Teile dieses Ticks folgen mit ihren Systemen.
 */
const WEAPON_UNARMED = 2725352035;
const off = (group: number, ...controls: number[]) => {
  for (const c of controls) DisableControlAction(group, c, true);
};

/** PKEY 15.12.2026: GTA-Steuerung 199 = INPUT_FRONTEND_PAUSE (Taste P) – P ist bei uns Ragdoll; das Pausenmenü bleibt auf ESC (200) */
export const PAUSE_P_CONTROL = 199;

function lockControls(): void {
  const p = player;
  // PKEY 15.12.2026 (Betreiber: „über Taste P haben wir Ragdoll, aber P öffnet auch das ESC-Menü“)
  DisableControlAction(0, PAUSE_P_CONTROL, true);
  // Handy/Tablet/Funk ohne aktives Textfeld: zu Fuß laufen erlaubt (Betreiberwunsch 12.12.2026); Springen, Einsteigen,
  // Zielen/Angriff und Fahrzeugsteuerung bleiben gesperrt. Andere Sperren (Tod, Fesseln, Arbeit …) gelten weiter.
  if ((walkingWithWindow() || animMenuOpen()) && !(p.dead || p.jobfreeze || p.actionLock || p.cuffed || p.smgKnockdown || p.working || p.afreeze || p.freeze || p.shopfreeze || p.training || p.voiceOff)) {
    off(0, 22, 23, 25, 47, 49, 140, 141, 142, 263);
    off(2, 75, 141);
    off(0, 71, 63, 72, 64);
    off(2, 71, 63, 72, 64);
    return;
  }
  const blockingWindow = windows.window !== '';
  // VOICEREQ 15.12.2026: Voice-Chat/Mikrofon aus → wie eingefroren, dazu Fahrzeug und Angriff (Hinweis VoiceRequired)
  if (p.dead || p.jobfreeze || p.actionLock || p.cuffed || p.smgKnockdown || p.working || p.afreeze || p.freeze || p.shopfreeze || p.training || p.voiceOff || blockingWindow) {
    off(0, 22, 23, 25, 47, 49); // Leertaste, Einsteigen, Rechtsklick, G, F
    off(2, 75, 141); // Aussteigen, Linksklick
    if (p.working || p.jobfreeze || p.actionLock || p.dead || p.smgKnockdown || p.afreeze || p.freeze || p.shopfreeze || p.training || p.voiceOff || blockingWindow) {
      off(0, 30, 31, 32, 33, 34); // Bewegung
    }
    if (p.voiceOff) off(0, 24, 140, 141, 142, 257, 263); // Angriff/Nahkampf
    if (p.jobfreeze || p.actionLock || p.voiceOff || blockingWindow) {
      off(2, 30, 31, 32, 33, 34, 71, 63, 72, 64);
      off(0, 71, 63, 72, 64); // Fahrzeugsteuerung
    }
    if (p.dead || p.afreeze) {
      off(0, 35, 44);
      off(2, 140);
    }
    return;
  }
  const ped = PlayerPedId();
  const unarmed = GetSelectedPedWeapon(ped) >>> 0 === WEAPON_UNARMED;
  if (p.weapon && !unarmed && !IsPedInAnyVehicle(ped, false) && !p.zombie) off(0, 142, 223, 229); // Nahkampf mit Waffe
  off(0, 140, 263, 226, 193); // R-Nahkampf
}

/**
 * players.getVariable("invisible") === true → Alpha 0, sonst 255.
 *
 * Gesamtprüfung 13.12.2026 (Performance-Fund 3): Vorher las der Frame-Tick für JEDEN gestreamten Spieler jeden Frame
 * den State Bag (`Player(id).state.invisible` = Deserialisierung) und setzte das Alpha – bei 100 Spielern im Umkreis
 * und 60 FPS ≈ 6000 Bag-Zugriffe/s. Jetzt:
 * - Zwischenspeicher `invisibleIds` (Server-IDs), gepflegt per AddStateBagChangeHandler('invisible').
 * - Der Frame-Tick setzt Alpha 0 nur noch für die (seltenen) unsichtbaren Spieler – weiter jeden Frame, damit ein
 *   neuer Ped (Respawn, Modellwechsel) oder ein fremdes Zurücksetzen sofort wieder überschrieben wird (wie Bestand).
 * - Wird jemand sichtbar, bekommt sein Ped einmal Alpha 255 (Bestand: jeden Frame 255; neue Peds haben ohnehin 255).
 * - Abgleich alle 250 ms: neu gestreamte Spieler einmal aus dem State Bag lesen (falls der Handler beim Einstreamen
 *   nicht feuert), Verschwundene werden neu gelesen, sobald sie wieder auftauchen. Unsichtbare bleiben auch außerhalb
 *   der Reichweite im Zwischenspeicher, damit ein unsichtbarer Admin beim Wieder-Einstreamen nicht kurz sichtbar wird.
 */
const invisibleIds = new Set<number>();
/** Server-IDs, deren Zustand bekannt ist (aus Handler oder Abgleich) */
const knownIds = new Set<number>();

/** State-Bag-Name "player:<Server-ID>" → Server-ID (unabhängig davon, ob der Spieler gerade gestreamt ist) */
export function serverIdFromBag(bagName: string): number {
  const m = /^player:(\d+)$/.exec(bagName);
  return m ? Number(m[1]) : -1;
}

function setAlpha(serverId: number, alpha: number): void {
  const pl = GetPlayerFromServerId(serverId);
  if (pl === -1) return;
  SetEntityAlpha(GetPlayerPed(pl), alpha, false);
}

/** Neuen Zustand übernehmen; beim Wechsel auf sichtbar einmal Alpha 255 */
export function setInvisible(serverId: number, invisible: boolean): void {
  knownIds.add(serverId);
  if (invisible) {
    invisibleIds.add(serverId);
    setAlpha(serverId, 0);
  } else if (invisibleIds.delete(serverId)) setAlpha(serverId, 255);
}

export const INVISIBLE_RECONCILE_MS = 250;

/** Abgleich mit den gestreamten Spielern: Unbekannte einmal lesen, Verschwundene beim nächsten Auftauchen neu lesen */
export function reconcileInvisibility(): void {
  const active = new Set<number>();
  for (const pl of GetActivePlayers() as number[]) {
    const id = GetPlayerServerId(pl);
    active.add(id);
    if (!knownIds.has(id)) {
      const invisible = Player(id).state.invisible === true;
      setInvisible(id, invisible);
      if (!invisible) setAlpha(id, 255); // erster Kontakt: wie Bestand sichtbar erzwingen
    }
  }
  for (const id of knownIds) if (!active.has(id)) knownIds.delete(id);
}

/** Frame-Anteil: nur unsichtbare Spieler (meist keiner) */
export function applyInvisibility(): void {
  for (const id of invisibleIds) setAlpha(id, 0);
}

export const invisibleIdsForTests = (): number[] => [...invisibleIds];
export function resetInvisibilityForTests(): void {
  invisibleIds.clear();
  knownIds.clear();
}

export function initControls(): void {
  AddStateBagChangeHandler('invisible', '', (bagName: string, _key: string, value: unknown) => {
    const id = serverIdFromBag(bagName);
    if (id >= 0) setInvisible(id, value === true);
  });
  setInterval(reconcileInvisibility, INVISIBLE_RECONCILE_MS);
  reconcileInvisibility();
  setTick(() => {
    lockControls();
    applyInvisibility();
  });
}
