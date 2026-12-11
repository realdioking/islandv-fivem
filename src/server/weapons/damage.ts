import { anticheatLog } from '../admin/anticheat';
import { characterOf, type Character } from '../character/character';
import { players, type IvPlayer } from '../core/player';
import { weaponName } from './hashes';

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
export const DAMAGE_MULTIPLIER = 0.35;
const STUN_GUN = 911657153;
const FIREWORK = 2138347493;
const MAX_DAMAGE = 10000; // Obergrenze der Bestands-Kodierung

export interface WeaponDamageData {
  hitGlobalId?: number;
  hitGlobalIds?: number[];
  weaponType: number;
  weaponDamage: number;
  willKill?: boolean;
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
  if (ac && !ac.inPaintball && name && name !== 'Unarmed' && !ac.weapons.has(name)) {
    anticheatLog(ac, `Treffer mit nicht besessener Waffe: ${name}`);
    return true;
  }

  const amount = Math.floor(Math.max(0, Math.min(MAX_DAMAGE, Number(data.weaponDamage) || 0)) * DAMAGE_MULTIPLIER);
  for (const v of victims) {
    const vc = characterOf(v);
    if (vc && ac) lastHits.set(vc.characterId, { attackerCharacterId: ac.characterId, attackerSource: attacker.id, weaponHash: weapon, at: Date.now() });
    if (amount > 0) v.triggerEvent('iv:dmg:apply', amount);
  }
  return true;
}

export function registerDamage(): void {
  on('weaponDamageEvent', (sender: number | string, data: WeaponDamageData) => {
    const attacker = players.find(Number(sender));
    if (!attacker) return;
    if (handleWeaponDamage(attacker, data)) CancelEvent();
  });
}
