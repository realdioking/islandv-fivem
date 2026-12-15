import { callLocal, callRemote, onEvent } from '../core/events';
import { setCursor, windows } from '../core/nui';

/**
 * WEAPON Client – ersetzt RAGEs eingebautes PlayerWeaponSwitch und playerWeaponShot → shootBullets.
 * Ein 500-ms-Intervall statt Tick: meldet Waffenwechsel (mit Munition der alten und neuen Waffe) und geänderte
 * Munition der Waffe in der Hand. Der Server prüft alles gegen seinen eigenen Stand; Munition kann darüber nur sinken.
 */
const POLL_MS = 500;

/* ---------- MELEEHIT 15.12.2026 ---------- */
/**
 * Nahkampftreffer zwischen Spielern gehen nativ durch (GTA-Trefferreaktion, server/weapons/damage.ts meleeNative); der
 * Server schickt den Überschuss über 35 % zurück. Der native Schaden und diese Rückgabe kommen über verschiedene Wege
 * an – daher bis REFUND_WAIT_MS warten, bis Leben oder Weste tatsächlich gesunken sind, und genau dort zurückgeben (Weste
 * zuerst, wie GTA sie zuerst abzieht). Sinkt nichts (Treffer kam nicht an), wird nichts gutgeschrieben.
 */
const REFUND_WAIT_MS = 1000;
const REFUND_POLL_MS = 50;

/** Aufteilung der Rückgabe: zuerst so viel Weste, wie sie gesunken ist, Rest aufs Leben (gedeckelt) */
export function splitRefund(refund: number, armourLost: number, healthLost: number): { armour: number; health: number } {
  const r = Math.max(0, Math.floor(refund));
  const armour = Math.min(r, Math.max(0, armourLost));
  const health = Math.min(r - armour, Math.max(0, healthLost));
  return { armour, health };
}

function applyRefund(refund: number): void {
  const ped = PlayerPedId();
  const h0 = GetEntityHealth(ped);
  const a0 = GetPedArmour(ped);
  const started = GetGameTimer();
  const timer = setInterval(() => {
    const p = PlayerPedId();
    const h = GetEntityHealth(p);
    const a = GetPedArmour(p);
    const lostH = h0 - h;
    const lostA = a0 - a;
    if (lostH <= 0 && lostA <= 0 && GetGameTimer() - started < REFUND_WAIT_MS) return;
    clearInterval(timer);
    if (IsEntityDead(p) || (lostH <= 0 && lostA <= 0)) return;
    const back = splitRefund(refund, lostA, lostH);
    if (back.armour > 0) SetPedArmour(p, a + back.armour);
    if (back.health > 0) SetEntityHealth(p, Math.min(GetEntityMaxHealth(p), h + back.health));
  }, REFUND_POLL_MS);
}

export function initWeapons(): void {
  // weapons/damageHandler incomingDamage: Server hat den Treffer abgebrochen und schickt 35 %; Rüstung zuerst
  onEvent('iv:dmg:apply', (amount: number) => {
    const n = Math.floor(Number(amount));
    if (n > 0) ApplyDamageToPed(PlayerPedId(), n, true);
  });
  // MELEEHIT 15.12.2026: Überschuss eines nativ durchgelassenen Nahkampftreffers zurück
  onEvent('iv:dmg:refund', (amount: number) => {
    const n = Math.floor(Number(amount));
    if (n > 0 && n <= 100) applyRefund(n);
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
