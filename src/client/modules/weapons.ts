import { callRemote, onEvent } from '../core/events';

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
  let current = 0;
  let lastAmmo = -1;
  setInterval(() => {
    const ped = PlayerPedId();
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
