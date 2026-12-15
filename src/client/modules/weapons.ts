import { callLocal, callRemote, onEvent } from '../core/events';
import { setCursor, windows } from '../core/nui';

/**
 * WEAPON Client – ersetzt RAGEs eingebautes PlayerWeaponSwitch und playerWeaponShot → shootBullets.
 * Ein 500-ms-Intervall statt Tick: meldet Waffenwechsel (mit Munition der alten und neuen Waffe) und geänderte
 * Munition der Waffe in der Hand. Der Server prüft alles gegen seinen eigenen Stand; Munition kann darüber nur sinken.
 */
const POLL_MS = 500;

/* ---------- NATIVEDMG 15.12.2026 ---------- */
/**
 * Treffer zwischen Spielern gehen nativ durch (GTA-Trefferreaktion, keine „toten“ Kopien beim Schützen –
 * server/weapons/damage.ts nativeHit). Der Balancing-Faktor je Waffe gilt über den Schadensfaktor auf jedem Client.
 */
export function parseDamageFactors(json: unknown): [number, number][] {
  try {
    const v = JSON.parse(String(json));
    if (!Array.isArray(v)) return [];
    return v
      .filter((e) => Array.isArray(e) && Number.isFinite(Number(e[0])) && Number.isFinite(Number(e[1])))
      .map((e) => [Number(e[0]) | 0, Math.min(1, Math.max(0, Number(e[1])))] as [number, number])
      .slice(0, 256);
  } catch {
    return [];
  }
}

export function initWeapons(): void {
  // weapons/damageHandler incomingDamage: Server hat den Treffer abgebrochen und schickt 35 %; Rüstung zuerst
  onEvent('iv:dmg:apply', (amount: number) => {
    const n = Math.floor(Number(amount));
    if (n > 0) ApplyDamageToPed(PlayerPedId(), n, true);
  });
  // NATIVEDMG 15.12.2026: Schadensfaktoren aller Waffen aus dem Balancing
  onEvent('iv:dmg:factors', (json: string) => {
    for (const [hash, factor] of parseDamageFactors(json)) SetWeaponDamageModifier(hash, factor);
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
