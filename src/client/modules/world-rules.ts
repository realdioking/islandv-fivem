/**
 * Phase 3 – Weltregeln (Betreiberwunsch 12.12.2026, ROADMAP „Welt“).
 * - Open-World-NPCs und Verkehr: FiveM-Standard (Population an), wird nirgends abgeschaltet.
 * - Keine Wanted-Sterne, keine KI-Polizei (Dispatch, zufällige Streifen): Polizei sind die Spieler.
 * - Unbegrenzte Ausdauer.
 * - PvP (Betreibermeldung 15.12.2026: Spieler konnten sich weder anvisieren noch schlagen): FiveM behandelt alle
 *   Spieler als „befreundet“ – anders als RageMP, wo PvP Standard war. Friendly Fire an und der eigene Ped darf
 *   Befreundete angreifen; SetCanAttackFriendly gilt je Ped und wird nach jedem Modellwechsel/Respawn erneut gesetzt.
 * Ein Intervall pro Sekunde statt Tick (ARCHITECTURE Abschnitt 10).
 */
const DISPATCH_SERVICES = 15;
/** Phase 3: weichere Übergänge (vorher 8.0 = fast hart); zentral für Server-Animationen und Welt-Peds */
export const ANIM_BLEND_IN = 4.0;
export const ANIM_BLEND_OUT = -4.0;

function applyOnce(): void {
  SetMaxWantedLevel(0);
  for (let i = 1; i <= DISPATCH_SERVICES; i++) EnableDispatchService(i, false);
  SetCreateRandomCops(false);
  SetCreateRandomCopsNotOnScenarios(false);
  SetCreateRandomCopsOnScenarios(false);
  DistantCopCarSirens(false);
  NetworkSetFriendlyFireOption(true);
}

let pvpPed = 0;
/** PvP für den aktuellen Ped freischalten (nur bei neuem Ped-Handle) */
function ensurePvp(): void {
  const ped = PlayerPedId();
  if (!ped || ped === pvpPed) return;
  pvpPed = ped;
  SetCanAttackFriendly(ped, true, false);
}

export function initWorldRules(): void {
  applyOnce();
  ensurePvp();
  setInterval(() => {
    const me = PlayerId();
    if (GetPlayerWantedLevel(me) > 0) {
      ClearPlayerWantedLevel(me);
      SetPlayerWantedLevelNow(me, false);
    }
    RestorePlayerStamina(me, 1.0);
    ensurePvp();
  }, 1000);
}
