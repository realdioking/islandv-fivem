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

function lockControls(): void {
  const p = player;
  // Handy/Tablet/Funk ohne aktives Textfeld: zu Fuß laufen erlaubt (Betreiberwunsch 12.12.2026); Springen, Einsteigen,
  // Zielen/Angriff und Fahrzeugsteuerung bleiben gesperrt. Andere Sperren (Tod, Fesseln, Arbeit …) gelten weiter.
  if ((walkingWithWindow() || animMenuOpen()) && !(p.dead || p.jobfreeze || p.cuffed || p.smgKnockdown || p.working || p.afreeze || p.freeze || p.shopfreeze || p.training)) {
    off(0, 22, 23, 25, 47, 49, 140, 141, 142, 263);
    off(2, 75, 141);
    off(0, 71, 63, 72, 64);
    off(2, 71, 63, 72, 64);
    return;
  }
  const blockingWindow = windows.window !== '';
  if (p.dead || p.jobfreeze || p.cuffed || p.smgKnockdown || p.working || p.afreeze || p.freeze || p.shopfreeze || p.training || blockingWindow) {
    off(0, 22, 23, 25, 47, 49); // Leertaste, Einsteigen, Rechtsklick, G, F
    off(2, 75, 141); // Aussteigen, Linksklick
    if (p.working || p.jobfreeze || p.dead || p.smgKnockdown || p.afreeze || p.freeze || p.shopfreeze || p.training || blockingWindow) {
      off(0, 30, 31, 32, 33, 34); // Bewegung
    }
    if (p.jobfreeze || blockingWindow) {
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

/** players.getVariable("invisible") === true → Alpha 0, sonst 255 (jeden Frame wie im Bestand). */
function applyInvisibility(): void {
  for (const pl of GetActivePlayers() as number[]) {
    const ped = GetPlayerPed(pl);
    const invisible = Player(GetPlayerServerId(pl)).state.invisible === true;
    SetEntityAlpha(ped, invisible ? 0 : 255, false);
  }
}

export function initControls(): void {
  setTick(() => {
    lockControls();
    applyInvisibility();
  });
}
