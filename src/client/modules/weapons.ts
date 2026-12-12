import { callLocal, callRemote, onEvent } from '../core/events';
import { setCursor, windows } from '../core/nui';

/**
 * WEAPON Client – ersetzt RAGEs eingebautes PlayerWeaponSwitch und playerWeaponShot → shootBullets.
 * Ein 500-ms-Intervall statt Tick: meldet Waffenwechsel (mit Munition der alten und neuen Waffe) und geänderte
 * Munition der Waffe in der Hand. Der Server prüft alles gegen seinen eigenen Stand; Munition kann darüber nur sinken.
 */
const POLL_MS = 500;

export function initWeapons(): void {
  // weapons/damageHandler incomingDamage: Server hat den Treffer abgebrochen und schickt 35 %; Rüstung zuerst
  onEvent('iv:dmg:apply', (amount: number) => {
    const n = Math.floor(Number(amount));
    if (n > 0) ApplyDamageToPed(PlayerPedId(), n, true);
  });
  // window/ammoMinigame: Auswertung von Beweismitteln (PLY-03); Ergebnis prüft der Server (SEC-33)
  onEvent('ammo_evaluation_start', (type: unknown) => {
    windows.showWindow('AmmoMinigame', String(type));
    windows.window = 'AmmoMinigame';
    setCursor(true);
  });
  const closeMinigame = () => {
    if (windows.window !== 'AmmoMinigame') return;
    windows.closeWindow('AmmoMinigame');
    setCursor(false);
    callLocal('player_freeze', false);
  };
  onEvent('ammo_minigame_result', (success: unknown) => {
    callRemote('ammo_minigame_result', success);
    closeMinigame();
  });
  // Phase 4: Abbrechen (Knopf/ESC) ohne Ergebnis
  onEvent('ammo_minigame_cancel', () => {
    callRemote('ammo_minigame_cancel');
    closeMinigame();
  });
  let current = 0;
  let lastAmmo = -1;
  let bodyshotPed = 0;
  setInterval(() => {
    const ped = PlayerPedId();
    // Bodyshot-Server (Bestand: Kopf wie Körper): GTA-Kopftreffer-Kritische für den eigenen Ped aus – zusätzlich zur
    // serverseitigen 35-%-Regel, damit der gemeldete Trefferschaden keinen Kopfschuss-Multiplikator enthält.
    // Neu gesetzt, sobald sich der Ped ändert (Spawn, Modellwechsel).
    if (ped !== bodyshotPed) {
      bodyshotPed = ped;
      SetPedSuffersCriticalHits(ped, false);
    }
    const weapon = GetSelectedPedWeapon(ped) | 0;
    if (weapon !== current) {
      const old = current;
      current = weapon;
      lastAmmo = GetAmmoInPedWeapon(ped, weapon);
      callRemote('iv:weapon:switch', old, weapon, old ? GetAmmoInPedWeapon(ped, old) : -1, lastAmmo);
      return;
    }
    const ammo = GetAmmoInPedWeapon(ped, weapon);
    if (ammo !== lastAmmo && ammo >= 0) {
      lastAmmo = ammo;
      callRemote('iv:weapon:ammo', weapon, ammo);
    }
  }, POLL_MS);
}
