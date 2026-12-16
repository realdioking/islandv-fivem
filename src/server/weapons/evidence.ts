import { allowSelfTarget } from '../core/self-target';
import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient, cancelCallback } from '../core/events';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { isConnected, type Vec3 } from '../core/player';
import { createWorldObject } from '../core/world-entities';
import { refreshInventory } from '../inventory';
import { addAmmoEvidence, evidenceOf, setEvidenceFingerprint } from '../inventory/ammo-evidence';
import { registerItemUse } from '../inventory/use/registry';
import { playAnimation } from '../character/animation';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { onPressE } from '../keypress/press-e';
import { distance3 as dist } from '../../shared/math';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { MINUTES_MS, scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * Beweismittel-Kette Munition (Handler/Elements/AmmunitionDropHandler.cs, RemoteEvent/AmmunitionEvaluationEvent.cs,
 * ItemTools 373/374/375, InventoryEvent.inventory_useItemOnTarget):
 *   Patrone am Boden (beim Tod, PLY-02 ruft dropAmmunition) → Plastiktüte 374 → Beweis 375 → Auswertungsstelle
 *   → Minigame → Fingerabdruck des Täters, falls dieser per Kit 373 erfasst wurde.
 */
const isState = (c: Character) => STATE_FRACTIONS.includes(c.fractionId);

export const ITEM_FINGERPRINT_KIT = 373;
export const ITEM_PLASTIC_BAG = 374;
export const ITEM_AMMO_EVIDENCE = 375;

/** Auswertungsstellen (LSPD, FIB), Radius 3 m */
export const EVALUATION_POSITIONS: readonly Vec3[] = [
  { x: 487.23404, y: -984.37933, z: 30.689785 },
  { x: 125.510086, y: -767.073, z: 242.15193 },
];
const EVALUATION_RADIUS = 3;
const PICKUP_RADIUS = 2.5;
const FINGERPRINT_RADIUS = 2.5;

export interface AmmunitionDrop {
  killerCharacterId: number;
  weaponHash: number;
  droppedAt: Date;
  position: Vec3;
  object: number;
}
const drops: AmmunitionDrop[] = [];

/** new AmmunitionDropHandler(...) – Prop prop_cigar_04 knapp über dem Boden */
export function dropAmmunition(killerCharacterId: number, weaponHash: number, position: Vec3): AmmunitionDrop {
  const object = createWorldObject(GetHashKey('prop_cigar_04'), { x: position.x, y: position.y, z: position.z - 0.95 }, 0, 'Spuren');
  const d: AmmunitionDrop = { killerCharacterId, weaponHash: weaponHash >>> 0, droppedAt: new Date(), position, object };
  drops.push(d);
  return d;
}
export function ammunitionDrops(): readonly AmmunitionDrop[] {
  return drops;
}

/** Audit 12.12.2026: Patronen-Props verfallen nach 60 min (Bestand: nie – Props und Einträge wuchsen unbegrenzt) */
export const AMMUNITION_DROP_TTL_MS = 60 * 60_000;
/** 13.12.2026 (Betreiberwunsch): Verfallszeit live über /settings (Standard AMMUNITION_DROP_TTL_MS) */
const DROP_TTL = scaledSetting('evidence.ammoDropMinutes', 'Patronenhülsen am Tatort verfallen nach', 'Waffen & Beweise', MINUTES_MS, AMMUNITION_DROP_TTL_MS, { min: 5, max: 1440 });
const DROP_CLEANUP_MS = 5 * 60_000;
export function cleanupAmmunitionDrops(now = Date.now()): void {
  const ttl = DROP_TTL();
  for (let i = drops.length - 1; i >= 0; i--) {
    if (now - drops[i]!.droppedAt.getTime() >= ttl) removeDrop(i);
  }
}


/** Nächste Patrone im Umkreis von 2,5 m (Prop liegt 0,95 m tiefer) */
function nearestDrop(p: { x: number; y: number; z: number }): number {
  return drops.findIndex((d) => dist({ ...d.position, z: d.position.z - 0.95 }, p) <= PICKUP_RADIUS);
}
function removeDrop(i: number): AmmunitionDrop {
  const [d] = drops.splice(i, 1);
  if (DoesEntityExist(d!.object)) DeleteEntity(d!.object);
  return d!;
}

/**
 * 374 Plastiktüte: nächste Patrone (≤ 2,5 m) als Beweis sichern.
 * Betreiberentscheidung 11.12.2026: jeder Spieler darf sichern (Bestand: nur Fraktion 2/3/6/7); auswerten (375) bleibt Staatssache.
 */
async function usePlasticBag(c: Character): Promise<void> {
  const p = c.player;
  const i = nearestDrop(p.position);
  if (i < 0) {
    notify(p, 'red', 'Plastiktüte', 'Keine Munition in Reichweite (ca. 2,5 m). Gehe an die Munition und nutze die Tüte aus dem Inventar.');
    return;
  }
  const d = removeDrop(i);
  c.inv.takeItem(ITEM_PLASTIC_BAG, 1);
  const ev = await addAmmoEvidence(c.characterId, { dropTime: d.droppedAt, weaponHash: d.weaponHash, killerCharacterId: d.killerCharacterId });
  c.inv.addItem(ITEM_AMMO_EVIDENCE, 1);
  if (ev.id > 0) notify(p, 'green', 'Beweissicherung', 'Du hast die Munition mit der Plastiktüte sichergestellt.');
  else notify(p, 'yellow', 'Beweissicherung', 'Beweis sichergestellt (Speichern in DB fehlgeschlagen – Beweisdaten nur bis zum Neustart).');
  await refreshInventory(p);
}

/** Vorbereitung der Auswertung (Probe untersuchen) vor dem Minigame */
export const EVALUATION_PREP_MS = 10_000;
const EVALUATION_PREP = scaledSetting('evidence.evaluationSeconds', 'Beweis-Auswertung: Vorbereitung', 'Waffen & Beweise', SECONDS_MS, EVALUATION_PREP_MS, { min: 1, max: 300 });
const EVALUATION_ANIM = { dict: 'amb@prop_human_parking_meter@male@base', name: 'base' };

/** 375 Beweis: an einer Auswertungsstelle erst vorbereiten (10 s, abbrechbar), dann das Minigame starten */
function useEvidence(c: Character, random: () => number = Math.random): void {
  const p = c.player;
  if (!isState(c) || evidenceOf(c.characterId).length === 0) return;
  const atStation = () => EVALUATION_POSITIONS.some((pos) => dist(pos, p.position) <= EVALUATION_RADIUS);
  if (atStation()) {
    if (!canStartUse(c)) return;
    // Betreiberwunsch 12.12.2026: erst 10 s Vorbereitung mit Fortschrittsbalken (E bricht ab), dann das Minigame
    startTimedUse(c, ITEM_AMMO_EVIDENCE, {
      dict: EVALUATION_ANIM.dict,
      anim: EVALUATION_ANIM.name,
      ms: EVALUATION_PREP(),
      freeze: true,
      done: () => {
        c.itemUse = false;
        if (!atStation() || evidenceOf(c.characterId).length === 0) return;
        const type = Math.floor(random() * 5) + 1; // Random.Next(1, 6)
        expectCallback(p, 'ammo_minigame_result', 10 * 60_000); // SEC-33: Ergebnis nur nach gestartetem Minigame
        p.triggerEvent('ammo_evaluation_start', type);
      },
      onCancel: () => {
        c.itemUse = false;
        if (isConnected(p)) notify(p, 'yellow', 'Auswertung', 'Auswertung abgebrochen. Die Munition bleibt in der Plastiktüte.');
      },
    });
    return;
  }
  notify(p, 'yellow', 'Auswertung', 'Gehe zu einer Auswertungsstelle (z. B. SAPD, FIB), um die Munition auszuwerten.');
}

/** ammo_minigame_result */
export async function evaluationResult(c: Character, success: boolean): Promise<void> {
  const p = c.player;
  if (!isState(c)) return;
  const ev = evidenceOf(c.characterId)[0];
  if (!ev) {
    notify(p, 'red', 'Auswertung', 'Du hast keine Munition in der Plastiktüte.');
    return;
  }
  if (!success) {
    notify(p, 'red', 'Auswertung', 'Die Auswertung ist fehlgeschlagen.');
    return;
  }
  let fp: string | null = null;
  const killer = [...characters.values()].find((k) => k.characterId === ev.killerCharacterId);
  if (killer) fp = killer.pdInformation.validFingerprint();
  if (!fp) {
    try {
      const rows = await db().query(
        'SELECT fingerprint FROM character_lspd_information WHERE character_id = ? AND fingerprint IS NOT NULL AND (fingerprint_expires_at IS NULL OR fingerprint_expires_at > NOW()) LIMIT 1',
        [ev.killerCharacterId],
      );
      if (rows[0]?.fingerprint != null) fp = String(rows[0].fingerprint);
    } catch {
      /* Bestand: Fehler ignoriert */
    }
  }
  if (fp) {
    await setEvidenceFingerprint(ev, fp).catch(() => undefined);
    notify(p, 'green', 'Auswertung', `Positives Ergebnis: Fingerabdrücke konnten zugeordnet werden (${fp}).`);
  } else notify(p, 'red', 'Auswertung', 'Keine Fingerabdrücke des Täters im System gefunden.');
}

/** Fingerabdruck nehmen (373) – vom Kit aus dem Inventar oder gezielt auf eine Person */
async function takeFingerprint(c: Character, target: Character): Promise<string> {
  c.inv.takeItem(ITEM_FINGERPRINT_KIT, 1);
  const fp = await target.pdInformation.generateFingerprint(db(), target.characterId);
  notify(c.player, 'green', 'Fingerabdruck', `Fingerabdrücke aufgenommen: ${fp}`);
  notify(target.player, 'yellow', 'Fingerabdruck', 'Es wurden deine Fingerabdrücke genommen.');
  return fp;
}

/** 373 aus dem Inventar: erste Person im Umkreis von 2,5 m, 3 s Balken */
function useFingerprintKit(c: Character): void {
  const p = c.player;
  if (!isState(c)) return;
  // Testserver: ohne andere Person in Reichweite die eigenen Fingerabdrücke (core/self-target.ts)
  const target = [...characters.values()].find((t) => t.player !== p && t.player.distanceTo(p.position) <= FINGERPRINT_RADIUS) ?? (allowSelfTarget() ? c : undefined);
  if (!target) {
    notify(p, 'red', 'Fingerabdruck', 'Es ist niemand in der Nähe!');
    return;
  }
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', 3);
  c.task += 1;
  const task = c.task;
  setTimeout(() => {
    if (!isConnected(p) || c.task !== task || c.dead || p.health <= 0) return;
    p.triggerEvent('progress_visible', false);
    if (c.inv.getItemAmount(ITEM_FINGERPRINT_KIT) < 1) return;
    void takeFingerprint(c, target);
  }, 3000);
}

/**
 * E an der Patrone ohne Plastiktüte: aufheben – die Spur ist weg (Betreiberentscheidung 11.12.2026, neu).
 * Wer sichern will, benutzt die Plastiktüte aus dem Inventar.
 */
export function pickUpAmmunition(c: Character): boolean {
  if (c.dead || c.cuffed || c.policeCuffed || c.itemUse) return false;
  const i = nearestDrop(c.player.position);
  if (i < 0) return false;
  removeDrop(i);
  playAnimation(c, 'pickup_object', 'pickup_low', { flag: 0, duration: 1000 });
  notify(c.player, 'yellow', 'Munition', 'Du hast die Munition aufgehoben – sie ist weg.');
  return true;
}

export function registerEvidence(): void {
  onPressE('ammunition', (_p, c) => pickUpAmmunition(c));
  every('ammunitionDropCleanup', DROP_CLEANUP_MS, () => cleanupAmmunitionDrops()); // Audit 12.12.2026
  registerItemUse(ITEM_FINGERPRINT_KIT, (_p, c) => useFingerprintKit(c));
  registerItemUse(ITEM_PLASTIC_BAG, (_p, c) => usePlasticBag(c));
  registerItemUse(ITEM_AMMO_EVIDENCE, (_p, c) => useEvidence(c));

  onClient(
    'ammo_minigame_result',
    [arg.bool()] as const,
    async (p, success) => {
      const c = characterOf(p);
      if (c) await evaluationResult(c, success);
    },
    { requireExpectation: true },
  );
  // Phase 4: Minigame jederzeit abbrechbar ohne Ergebnis – Munition bleibt in der Tüte, Freigabe verfällt sofort
  onClient('ammo_minigame_cancel', [], (p) => {
    if (cancelCallback(p, 'ammo_minigame_result')) notify(p, 'yellow', 'Auswertung', 'Auswertung abgebrochen. Die Munition bleibt in der Plastiktüte.');
  });

  onClient('inventory_useItemOnTarget', [arg.int(0), arg.int()] as const, async (p, itemId, accID) => {
    const c = characterOf(p);
    const target = characters.get(accID);
    if (!c || !target || c.itemUse) return;
    if (p.distanceTo(target.player.position) > 3) {
      notify(p, 'red', 'Distanz', 'Du bist zu weit entfernt!');
      return;
    }
    if (itemId === ITEM_FINGERPRINT_KIT) {
      if (c.inv.getItemAmount(ITEM_FINGERPRINT_KIT) < 1) {
        notify(p, 'red', 'Inventar', 'Du hast kein Fingerabdruck-Kit!');
        return;
      }
      if (!isState(c)) {
        notify(p, 'red', 'Berechtigung', 'Nur Staatsfraktionen können Fingerabdrücke nehmen.');
        return;
      }
      await takeFingerprint(c, target);
      await refreshInventory(p);
    }
  });
}
