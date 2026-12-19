import { callRemote } from '../core/events';

/**
 * ADM-02 Client (module/anticheat/index.js). Übernommen: unerlaubte Waffe beim Schuss → Waffe weg, Meldung
 * „Unallowed Weapon“ (der Server bannt). Nicht aktiv (wie im Bestand): Flyhack/Teleport – isWalking() lieferte
 * zu Fuß immer false, die Meldung wurde nie gesendet; Fahrzeug-Fly/Speedhack war auskommentiert (OPEN-E4).
 */
export const UNALLOWED = new Set(
  [-1568386805, -1312131151, 1119849093, 1834241177, 1672152130, 1305664598, 125959754, 205991906, 177293209, 952879014, -1660422300, 2144741730, 3686625920, -1813897027].map(
    (h) => h | 0,
  ),
);

export function initAnticheat(): void {
  let reported = false;
  setTick(() => {
    if (reported) return;
    const ped = PlayerPedId();
    if (!IsPedShooting(ped)) return;
    const w = GetSelectedPedWeapon(ped) | 0;
    if (!UNALLOWED.has(w)) return;
    // WAFFEN2 19.12.2026: vom Server per /adminwaffe ausgegeben (State Bag adminWeapons) → erlaubt
    const admin = LocalPlayer.state.adminWeapons as unknown;
    if (Array.isArray(admin) && admin.some((h) => (Number(h) | 0) === w)) return;
    SetCurrentPedWeapon(ped, GetHashKey('WEAPON_UNARMED'), true);
    reported = true;
    callRemote('anticheat_send', 'Unallowed Weapon');
  });
}
