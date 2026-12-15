import { expectDamage, trackHeadshot, trackHit } from '../anticheat/combat';
import { weaponFactor } from '../balance';
import { detect } from '../anticheat/strikes';
import { characterOf, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { players, type IvPlayer } from '../core/player';
import { WEAPON_NAMES, weaponHash, weaponName } from './hashes';
import { weaponLegit } from './index';

/**
 * PLY-03 Teil 2 – Schaden zwischen Spielern.
 *
 * Wirksam war im Bestand nur der Client-Handler (weapons/damageHandler, module/events/playerDamageEvent.js):
 * jeder Treffer Spieler → Spieler wird auf 35 % gesenkt (Kopf wie Körper, „Bodyshot-Server“), Stun Gun bleibt
 * unverändert, Feuerwerk macht keinen Schaden (global.adminGodMode wird nirgends gesetzt – nicht übernommen). Die serverseitigen Handler
 * dmg_outgoingDamage/melee_hit (~750 Zeilen) ruft kein Client auf – toter Code (KNOWN_ISSUES BUG-38).
 *
 * In FiveM läuft das über das Server-Event weaponDamageEvent (OneSync): Der Server bricht den nativen Treffer ab
 * und lässt den Opfer-Client 35 % anwenden. Neu dabei: Treffer mit einer Waffe, die der Angreifer laut Server
 * nicht besitzt, werden verworfen (SEC-32); der letzte Treffer je Opfer wird für das Todessystem gemerkt.
 */
// Phase 2b: Faktor je Waffe aus dem Balancing (Standard weiterhin 0,35)
export { DAMAGE_MULTIPLIER } from '../balance';
const STUN_GUN = 911657153;
const FIREWORK = 2138347493;
const MAX_DAMAGE = 10000; // Obergrenze der Bestands-Kodierung
/** AntiCheatValidator.MaxDamagePerHit */
export const MAX_DAMAGE_PER_HIT = 650;
const MELEE = new Set([0x92a27487, 0x958a4a8f, 0xf9e6aa4b, 0x84bd7bfd, 0xa2719263, 0x8bb05fd7, 0x440e4788, 0x4e875f73, 0xf9dcbf2d, 0xd8df3c3c, 0x99b507ea, 0xdd5df8d9, 0xdfe37640, 0x678b81b1, 0x19044ee0, 0xcd274149, 0x94117305, 0x3813fc08, 0x6589186a, 0xdac00025]);
const EXPLOSIVE = new Set([0xb1ca77b1, 0xa284510b, 0x93e220bd, 0x24b17070, 0x2c3731d9, 0xab564b93, 0xba45e8b8, 0x63ab0442, 0x0781fe4a]);
/** AntiCheatValidator.IsDistancePlausible (Nahkampf 4 m, Sprengstoff 35 m, sonst 520 m) */
export function distancePlausible(weaponHash: number, distance: number): boolean {
  if (!Number.isFinite(distance) || distance < 0) return false;
  const h = weaponHash >>> 0;
  if (MELEE.has(h)) return distance <= 4;
  if (EXPLOSIVE.has(h)) return distance <= 35;
  return distance <= 520;
}
/**
 * NATIVEDMG 15.12.2026 – Treffer zwischen Spielern gehen nativ durch, der Balancing-Faktor gilt beim Schützen.
 *
 * Vorher (PLY-03 Teil 2): Server brach jeden Treffer ab und zog dem Opfer 35 % per iv:dmg:apply ab. Zwei Folgen:
 * - MELEEHIT (Betreiber): ohne nativen Treffer keine GTA-Trefferreaktion.
 * - Betreibermeldung 15.12.2026 (Screenshots beider Spieler, Paintball): Der Client des Schützen wendet den Treffer
 *   sofort lokal auf seine Kopie des Opfers an. Wird das Event danach abgebrochen, bleibt diese Kopie bei ihm
 *   „tot“ liegen, während das Opfer selbst steht – jeder sah den anderen am Boden.
 * Jetzt: Jeder Client setzt für alle Waffen den Faktor aus dem Balancing (SetWeaponDamageModifier, iv:dmg:factors);
 * der Server lässt plausible Treffer durch und bricht nur noch ab bei: Feuerwerk, nicht besessener Waffe,
 * unplausibler Entfernung oder einem Treffer über MAX_DAMAGE_PER_HIT (manipulierter Client) – dann wie bisher mit
 * iv:dmg:apply und 35 %. Godmode-Erkennung, Treffer-Protokoll und Aimbot-Muster laufen unverändert weiter.
 */
export function nativeHit(raw: number): boolean {
  return raw > 0 && raw <= MAX_DAMAGE_PER_HIT;
}
/** Waffen (GTA-Hash) mit Schadensfaktor für den Client; Elektroschocker bleibt nativ (ignoreWeapons) */
export function weaponDamageFactors(): [number, number][] {
  return WEAPON_NAMES.filter((n) => n !== 'Stungun' && n !== 'Firework').map((n) => [weaponHash(n), weaponFactor(n)] as [number, number]);
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

export interface WeaponDamageData {
  hitGlobalId?: number;
  hitGlobalIds?: number[];
  weaponType: number;
  weaponDamage: number;
  willKill?: boolean;
  /** GTA-Ped-Komponente des Treffers (20 = Kopf) */
  hitComponent?: number;
}

export interface LastHit {
  attackerCharacterId: number;
  attackerSource: number;
  weaponHash: number;
  at: number;
}
const lastHits = new Map<number, LastHit>();

/** Letzter Treffer am Charakter (für PlayerDeath: Täter, Waffe, Munitionsspur) */
export function lastHitOf(c: Character, maxAgeMs = 10_000): LastHit | undefined {
  const h = lastHits.get(c.characterId);
  return h && Date.now() - h.at <= maxAgeMs ? h : undefined;
}
export function forgetLastHit(c: Character): void {
  lastHits.delete(c.characterId);
}

/** Opfer-Spieler aus den Netz-IDs des Treffers */
function victimsOf(data: WeaponDamageData): IvPlayer[] {
  const ids = data.hitGlobalIds && data.hitGlobalIds.length ? data.hitGlobalIds : data.hitGlobalId !== undefined ? [data.hitGlobalId] : [];
  const out: IvPlayer[] = [];
  for (const id of ids) {
    const ent = NetworkGetEntityFromNetworkId(id);
    if (!ent || !DoesEntityExist(ent) || !IsPedAPlayer(ent)) continue;
    const owner = NetworkGetEntityOwner(ent);
    const p = players.find(owner);
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** Rückgabe true = nativen Treffer abbrechen */
export function handleWeaponDamage(attacker: IvPlayer, data: WeaponDamageData): boolean {
  const weapon = data.weaponType >>> 0;
  const victims = victimsOf(data).filter((v) => v !== attacker);
  if (victims.length === 0) return false; // NPCs/Fahrzeuge: unverändert (wie im Bestand)
  if (weapon === STUN_GUN) return false; // ignoreWeapons: natives Verhalten
  if (weapon === FIREWORK) return true; // outgoingDamage: blockiert

  const ac = characterOf(attacker);
  const name = weaponName(data.weaponType | 0);
  if (ac && !ac.inPaintball && name && name !== 'Unarmed' && !weaponLegit(ac, name)) {
    void detect(ac, 'weapon_hit', 'strong', `Treffer mit ${name}, die laut Server nicht im Besitz ist`);
    return true;
  }

  // ADM-02: Distanz Angreifer → Opfer serverseitig (Bestand nur im ungenutzten dmg_outgoingDamage, BUG-38)
  const from = GetEntityCoords(attacker.ped) as number[];
  const distances = new Map<IvPlayer, number>();
  for (const v of victims) {
    const d = dist(from, GetEntityCoords(v.ped) as number[]);
    if (!distancePlausible(weapon, d)) {
      if (ac) void detect(ac, 'damage_distance', 'soft', `${name ?? weapon} aus ${d.toFixed(1)} m`);
      return true;
    }
    distances.set(v, d);
  }
  const raw = Math.max(0, Math.min(MAX_DAMAGE, Number(data.weaponDamage) || 0));
  const amount = Math.min(MAX_DAMAGE_PER_HIT, Math.floor(raw * weaponFactor(name)));
  const native = nativeHit(raw);
  for (const v of victims) {
    const vc = characterOf(v);
    if (vc && ac) {
      lastHits.set(vc.characterId, { attackerCharacterId: ac.characterId, attackerSource: attacker.id, weaponHash: weapon, at: Date.now() });
      // SZCAP: Treffer melden (z. B. Gefecht zwischen Staat und Angreifern während eines Szenarios)
      void hooks.playerHit.run(attacker, v, weapon);
      // Phase 1b: Aimbot-Muster (mehrere Fernziele in kurzer Zeit)
      if (!ac.aduty) {
        trackHit(ac, vc.characterId, distances.get(v) ?? 0, EXPLOSIVE.has(weapon) || MELEE.has(weapon));
        // Teil 2: Kopfschuss-Quote (nur Schusswaffen, nicht im Paintball)
        if (!ac.inPaintball && !EXPLOSIVE.has(weapon) && !MELEE.has(weapon)) trackHeadshot(ac, data.hitComponent);
      }
    }
    if (native) {
      // NATIVEDMG: nativer Treffer (GTA-Reaktion, kein Abbruch), Faktor bereits beim Schützen angewendet
      if (vc && amount > 0) expectDamage(vc, amount);
    } else if (amount > 0) {
      v.triggerEvent('iv:dmg:apply', amount);
      // Teil 2: Godmode – sinkt Leben/Weste danach nicht, ist das ein Verdacht
      if (vc) expectDamage(vc, amount);
    }
  }
  return !native;
}

export function registerDamage(): void {
  on('weaponDamageEvent', (sender: number | string, data: WeaponDamageData) => {
    const attacker = players.find(Number(sender));
    if (!attacker) return;
    if (handleWeaponDamage(attacker, data)) CancelEvent();
  });
}
