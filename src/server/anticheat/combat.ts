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
export const AIMBOT_RULES = { windowMs: 2_000, minDistance: 40, minVictims: 3 };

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

/* ---------- Godmode über Schaden (Teil 2) ---------- */

/**
 * Der Server schickt dem Opfer den Schaden (`iv:dmg:apply`). Sinkt Leben + Weste danach nicht, obwohl genug Schaden
 * geschickt wurde, zählt das als „Treffer ohne Verlust“. Erst mehrere davon in 60 s ergeben einen starken Verdacht –
 * ein einzelner Messfehler (Netzverzögerung, gleichzeitige Heilung) reicht nie.
 * Ausnahmen: Admindienst, tot, Paintball, Heilung/Weste durch den Server im Messzeitraum.
 */
export const GODMODE_RULES = { checkAfterMs: 2_000, windowMs: 60_000, misses: 4, minDamage: 60, minLossShare: 0.1 };

interface PendingDamage {
  before: number;
  total: number;
  startedAt: number;
}
const pendingDamage = new Map<number, PendingDamage>();
const godmodeMisses = new Map<number, number[]>();

const vitalsOf = (c: Character) => Math.max(0, GetEntityHealth(c.player.ped) - 100) + GetPedArmour(c.player.ped);
const godmodeExempt = (c: Character) => !c.loaded || c.aduty || c.dead || c.inPaintball;

/** Vom Schadenssystem nach jedem angewendeten Treffer aufgerufen */
export function expectDamage(victim: Character, amount: number, now = Date.now()): void {
  if (amount <= 0 || godmodeExempt(victim)) return;
  const pending = pendingDamage.get(victim.characterId);
  if (pending) {
    pending.total += amount;
    return;
  }
  pendingDamage.set(victim.characterId, { before: vitalsOf(victim), total: amount, startedAt: now });
  setTimeout(() => void checkDamageTaken(victim), GODMODE_RULES.checkAfterMs);
}

/** Auswertung eines Messzeitraums; liefert true, wenn ein Verdacht gemeldet wurde */
export async function checkDamageTaken(victim: Character, now = Date.now()): Promise<boolean> {
  const pending = pendingDamage.get(victim.characterId);
  pendingDamage.delete(victim.characterId);
  if (!pending || !victim.online || godmodeExempt(victim)) return false;
  if (victim.player.lastServerHeal >= pending.startedAt) return false;
  if (pending.total < GODMODE_RULES.minDamage) return false;
  const loss = pending.before - vitalsOf(victim);
  if (loss >= pending.total * GODMODE_RULES.minLossShare) return false;
  const list = (godmodeMisses.get(victim.characterId) ?? []).filter((t) => now - t <= GODMODE_RULES.windowMs);
  list.push(now);
  godmodeMisses.set(victim.characterId, list);
  if (list.length < GODMODE_RULES.misses) return false;
  godmodeMisses.delete(victim.characterId);
  await detect(victim, 'godmode_damage', 'strong', `${list.length}× Treffer ohne Lebensverlust in ${GODMODE_RULES.windowMs / 1000} s (zuletzt ${pending.total} Schaden, Verlust ${loss})`, now);
  return true;
}

/* ---------- Kopfschuss-Quote (Teil 2) ---------- */

/**
 * Bodyshot-Server: Kopftreffer bringen keinen Vorteil, ein Mensch trifft deshalb nicht auffällig oft den Kopf.
 * Aimbots zielen meist auf den Kopf. Gezählt werden Treffer mit Schusswaffen auf Spieler (kein Nahkampf/Sprengstoff)
 * in den letzten 10 Minuten; ab `minHits` Treffern wird die Quote bewertet, danach beginnt die Zählung neu.
 * `hitComponent` 20 = Kopf (GTA-Ped-Komponente) – ingame mit /acinfo gegenprüfen (TESTCHECKLISTE).
 */
export const HEAD_COMPONENTS = new Set([20]);
export const HEADSHOT_RULES = { windowMs: 10 * 60_000, minHits: 25, softRatio: 0.6, strongRatio: 0.8 };
const headshots = new Map<number, { head: boolean; at: number }[]>();

/** Treffer zählen; liefert die gemeldete Stufe oder null */
export function trackHeadshot(attacker: Character, hitComponent: number | undefined, now = Date.now()): 'soft' | 'strong' | null {
  if (hitComponent === undefined || !Number.isFinite(Number(hitComponent))) return null;
  const list = (headshots.get(attacker.characterId) ?? []).filter((h) => now - h.at <= HEADSHOT_RULES.windowMs);
  list.push({ head: HEAD_COMPONENTS.has(Number(hitComponent)), at: now });
  headshots.set(attacker.characterId, list);
  if (list.length < HEADSHOT_RULES.minHits) return null;
  headshots.delete(attacker.characterId);
  const ratio = list.filter((h) => h.head).length / list.length;
  const severity = ratio >= HEADSHOT_RULES.strongRatio ? 'strong' : ratio >= HEADSHOT_RULES.softRatio ? 'soft' : null;
  if (severity) void detect(attacker, 'headshot_ratio', severity, `${Math.round(ratio * 100)} % Kopftreffer bei ${list.length} Treffern`, now);
  return severity;
}

export function forgetCombat(characterId: number): void {
  hits.delete(characterId);
  pendingDamage.delete(characterId);
  godmodeMisses.delete(characterId);
  headshots.delete(characterId);
}
/** Für Tests */
export function resetCombat(): void {
  hits.clear();
  pendingDamage.clear();
  godmodeMisses.clear();
  headshots.clear();
  explosionsAllowedUntil = 0;
}
