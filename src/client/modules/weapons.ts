import { callLocal, callRemote, onEvent } from '../core/events';
import { setCursor, windows } from '../core/nui';
import { localPlayer } from '../core/player-state';
import { loadAnimDict } from '../core/util';

/**
 * WEAPON Client – ersetzt RAGEs eingebautes PlayerWeaponSwitch und playerWeaponShot → shootBullets.
 * Ein 500-ms-Intervall statt Tick: meldet Waffenwechsel (mit Munition der alten und neuen Waffe) und geänderte
 * Munition der Waffe in der Hand. Der Server prüft alles gegen seinen eigenen Stand; Munition kann darüber nur sinken.
 */
const POLL_MS = 500;

/* ---------- HITREACT 15.12.2026 ---------- */
/**
 * Betreibermeldung: „wenn man geschlagen wird macht man keine hit animation“. Der Server bricht jeden Spieler-Treffer ab
 * (weaponDamageEvent → CancelEvent, 35-%-Regel) und lässt das Opfer den Schaden selbst abziehen – dabei entfällt die
 * native Trefferreaktion. Hier wird sie beim Opfer nachgestellt (eigener Ped, synchronisiert sich wie jede Animation):
 * - Nahkampf: Zurücktaumeln (reaction@shove / shoved_back), vom Angreifer weggedreht nur über die Animation selbst.
 * - Schusswaffe/Sprengstoff: kurzes Zucken der Kamera (eine Körperanimation für Schusstreffer gibt es nicht ohne
 *   Ragdoll; Ragdoll bei jedem Treffer würde Schusswechsel unspielbar machen).
 * Keine Reaktion: tot, im Fahrzeug, Ragdoll, gefesselt, in einer Server-Animation (z. B. Festnahme, Item-Nutzung).
 */
export const HIT_DICT = 'reaction@shove';
export const HIT_ANIM = 'shoved_back';
const HIT_COOLDOWN_MS = 600;
let lastHitAt = 0;

export function hitReactionAllowed(s: { kind: string; dead: boolean; inVehicle: boolean; ragdoll: boolean; cuffed: boolean; busy: boolean; sinceLast: number }): boolean {
  if (s.kind !== 'melee') return false;
  return !s.dead && !s.inVehicle && !s.ragdoll && !s.cuffed && !s.busy && s.sinceLast >= HIT_COOLDOWN_MS;
}

async function playHitReaction(kind: string, attacker: number): Promise<void> {
  const ped = PlayerPedId();
  if (kind === 'gun' || kind === 'explosive') {
    ShakeGameplayCam('SMALL_EXPLOSION_SHAKE', kind === 'explosive' ? 0.25 : 0.06);
    return;
  }
  const now = GetGameTimer();
  const ok = hitReactionAllowed({
    kind,
    dead: localPlayer.dead || IsEntityDead(ped),
    inVehicle: IsPedInAnyVehicle(ped, true),
    ragdoll: IsPedRagdoll(ped),
    cuffed: localPlayer.cuffed,
    busy: Boolean(LocalPlayer.state.anim),
    sinceLast: now - lastHitAt,
  });
  if (!ok) return;
  lastHitAt = now;
  // zum Angreifer drehen, damit „zurück“ von ihm weg geht
  const pl = Number.isInteger(attacker) && attacker > 0 ? GetPlayerFromServerId(attacker) : -1;
  if (pl !== -1) {
    const other = GetPlayerPed(pl);
    if (other && DoesEntityExist(other)) {
      const [ax, ay] = GetEntityCoords(other, true) as number[];
      const [px, py] = GetEntityCoords(ped, true) as number[];
      SetEntityHeading(ped, GetHeadingFromVector_2d(ax! - px!, ay! - py!));
    }
  }
  if (!(await loadAnimDict(HIT_DICT, 1000))) return;
  TaskPlayAnim(ped, HIT_DICT, HIT_ANIM, 8.0, -4.0, 900, 0, 0, false, false, false);
  RemoveAnimDict(HIT_DICT);
}

export function initWeapons(): void {
  // weapons/damageHandler incomingDamage: Server hat den Treffer abgebrochen und schickt 35 %; Rüstung zuerst
  onEvent('iv:dmg:apply', (amount: number, kind?: string, attacker?: number) => {
    const n = Math.floor(Number(amount));
    if (n > 0) {
      ApplyDamageToPed(PlayerPedId(), n, true);
      void playHitReaction(String(kind ?? ''), Number(attacker));
    }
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
