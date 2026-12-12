import { characterOf, type Character } from '../character/character';
import { players } from '../core/player';
import { detect } from './strikes';

/**
 * Phase 1b – Kampf-Prüfungen (serverseitig, ergänzen `weapons/damage.ts`).
 *
 * Aimbot-Muster: Treffer auf mindestens drei verschiedene Spieler innerhalb von 2 Sekunden, jeweils aus 40 m oder
 * mehr (mit Sprengstoff ausgenommen). Das schafft ein Mensch praktisch nicht; trotzdem nur „leichter Verdacht“.
 *
 * Explosionen: Granate, Granatwerfer, Haftbombe, Molotov und Rakete nur, wenn der Spieler eine passende Waffe besitzt
 * oder in einem Fahrzeug sitzt (Fahrzeugwaffen). Server-Events, die selbst Explosionen auslösen (Halloween), geben
 * mit `allowExplosions` ein Zeitfenster frei.
 */
export const AIMBOT_RULES = { windowMs: 2_000, minDistance: 40, minVictims: 3 } as const;

interface Hit {
  victim: number;
  at: number;
}
const hits = new Map<number, Hit[]>();

/** Treffer merken; liefert true, wenn das Muster erfüllt ist */
export function trackHit(attacker: Character, victimCharacterId: number, distance: number, explosive: boolean, now = Date.now()): boolean {
  if (explosive || distance < AIMBOT_RULES.minDistance) return false;
  const list = (hits.get(attacker.characterId) ?? []).filter((h) => now - h.at <= AIMBOT_RULES.windowMs);
  list.push({ victim: victimCharacterId, at: now });
  hits.set(attacker.characterId, list);
  if (new Set(list.map((h) => h.victim)).size < AIMBOT_RULES.minVictims) return false;
  hits.delete(attacker.characterId);
  void detect(attacker, 'aimbot', 'soft', `${AIMBOT_RULES.minVictims} Spieler in ${AIMBOT_RULES.windowMs / 1000} s aus ≥ ${AIMBOT_RULES.minDistance} m getroffen`, now);
  return true;
}

/** GTA-Explosionstyp → Waffen, die ihn auslösen können */
export const EXPLOSION_WEAPONS: Record<number, readonly string[]> = {
  0: ['Grenade'],
  1: ['Grenadelauncher'],
  2: ['Stickybomb'],
  3: ['Molotov'],
  4: ['Rpg', 'Hominglauncher'],
};

let explosionsAllowedUntil = 0;
export function allowExplosions(ms: number, now = Date.now()): void {
  explosionsAllowedUntil = Math.max(explosionsAllowedUntil, now + ms);
}

export interface ExplosionData {
  explosionType: number;
}

/** Rückgabe true = Explosion verwerfen */
export function checkExplosion(c: Character, data: ExplosionData, now = Date.now()): boolean {
  const weapons = EXPLOSION_WEAPONS[Number(data.explosionType)];
  if (!weapons || now < explosionsAllowedUntil) return false;
  if (!c.loaded || c.aduty || c.inPaintball) return false;
  if (GetVehiclePedIsIn(c.player.ped, false) !== 0) return false;
  if (weapons.some((w) => c.weapons.has(w))) return false;
  void detect(c, 'explosion', 'strong', `Explosionstyp ${data.explosionType} ohne ${weapons.join('/')}`, now);
  return true;
}

export function registerCombatChecks(): void {
  on('explosionEvent', (sender: number | string, data: ExplosionData) => {
    const p = players.find(Number(sender));
    const c = p && characterOf(p);
    if (c && checkExplosion(c, data)) CancelEvent();
  });
}

export function forgetCombat(characterId: number): void {
  hits.delete(characterId);
}
/** Für Tests */
export function resetCombat(): void {
  hits.clear();
  explosionsAllowedUntil = 0;
}
