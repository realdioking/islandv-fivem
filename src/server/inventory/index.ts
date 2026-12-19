import { arg } from '../../shared/validation';
import { canSearch, openOtherInventory } from './other';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { anticheatLog, notifyTeam } from '../anticheat/report';
import { hooks } from '../core/hooks';
import { onClient } from '../core/events';
import { logItemMove, logItemsGiven, logKeypress } from '../core/gamelog';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { evidenceOf, forgetAmmoEvidence, loadAmmoEvidence, transferAmmoEvidence } from './ammo-evidence';
import { itemDef } from './catalog';
import { BACKPACKS, type CharacterInventory } from './character-inventory';
import { RESERVED_TEXT, reservationBlocks } from './reservations';
import { ITEM_RADIO, itemLeftPocket, radioOffAfterMove, radioOffIfLast } from './item-effects';
import { bagLeaveBlocked, Inv, inventorySlot, type MoveContext } from './slots';
import { buildInventory, ITEM_AMMO_EVIDENCE } from './view';
import { registerItemUseSystem } from './use';
import { registerSlotEvents } from './slot-events';
import { registerLootContainer } from './loot-sources';
import { pingTooHigh } from '../core/ping';
import { Fraction } from '../../shared/fractions';
import { isAllowedSelf } from '../core/self-target';
import { officerItemBlocked } from '../weapons/officer-items';

/**
 * ECO-03 Inventar – Events aus RemoteEvent/Inventory/InventoryEvent.cs und RemoteEvent/Keypress/PressIEvent.cs.
 * Teil 2: Öffnen, Aktualisieren, Ablegen, Geben, Verschieben (Tasche/Rucksack; weitere Plätze über slots.ts).
 * Item-Benutzung: use/ (inventory_useItem, Objects/Items/*.cs).
 */
export { loadItemCatalog } from './catalog';

/** player.Ping-Grenzen des Bestands (Schutz gegen Dupes bei Lag) */
const PING_LIMIT = 120;
const PING_LIMIT_MOVE = 399;
const tooLaggy = (p: IvPlayer, limit = PING_LIMIT) => pingTooHigh(p, limit);

/** Tasche ↔ Rucksack ↔ Handschuhfach ohne Animation (Bestand) */
const QUIET_MOVES = new Set(['0>1', '1>0', '1>12', '0>12', '12>0', '12>1']);

const ITEM_POLICE_ONLY = 227; // nur Fraktion 3
const ITEM_NOT_MOVABLE = 212;

/** Inventory.getInventory → window_show "Inventory" */
export async function openInventory(p: IvPlayer, c: Character, ownInv = true, accID = -1, giveItem = false): Promise<void> {
  // Phase 1b: im Admin-Knast/Checkpoint-Prison kein Inventar (keine Gegenstände, kein Verstecken von Beute)
  if (c.adminJail || c.cpjail) {
    notify(p, 'red', 'Inventar', 'Im Gefängnis hast du keinen Zugriff auf dein Inventar!');
    return;
  }
  const json = await buildInventory(p, c, { ownInv, accID, giveItem, includeLoot: true });
  if (!isConnected(p)) return;
  p.triggerEvent('window_show', 'Inventory', JSON.stringify(json));
  p.triggerEvent('mouse_set', true);
}

// Phase 1c: refreshInventory liegt in view.ts (löst den Import-Zyklus inventory/index ↔ inventory/use)
export { refreshInventory } from './view';
import { refreshInventory } from './view';

/**
 * Wegwerf-Animation. DROPANIM 15.12.2026 (Betreiber: „beim Beenden rückt der Charakter ein Stück nach links“):
 * Bisher anim@mp_snowball/pickup_snowball mit Flag 15 (Schleife, letztes Bild halten) – die Animation dreht und
 * verschiebt den Körper, beim Beenden sprang er auf die Kapselposition zurück. Jetzt die Ablege-Animation
 * pickup_object/putdown_low, einmal abgespielt (Flag 0) ohne Versatz, danach weich ausgeblendet.
 */
export const DROP_ANIM = { dict: 'pickup_object', name: 'putdown_low', flag: 0, ms: 1200 } as const;
function pickupAnimation(c: Character, ignoreItemUse = false): void {
  if (GetVehiclePedIsIn(c.player.ped, false) !== 0) return;
  playAnimation(c, DROP_ANIM.dict, DROP_ANIM.name, { flag: DROP_ANIM.flag, duration: DROP_ANIM.ms, freeze: true, ignoreitemuse: ignoreItemUse });
  setTimeout(() => stopAnimation(c), DROP_ANIM.ms);
}

/** inventory_moveItem: Ziel prüfen → aus Quelle nehmen → ins Ziel legen */
export function moveItem(p: IvPlayer, c: Character, oldInv: number, newInv: number, itemId: number, amount: number, typeId: number): boolean {
  if (itemId === ITEM_NOT_MOVABLE || amount <= 0) return false;
  if (itemId === ITEM_POLICE_ONLY && c.fractionId !== Fraction.FIB) return false;
  // WAFFEN2 19.12.2026: Beamtenwaffen/-munition sind für Spieler außerhalb der Staatsfraktionen nicht zugänglich
  if (officerItemBlocked(c, itemId)) {
    notify(p, 'red', 'Inventar', 'Beamtenausrüstung ist nur für SAPD, FIB, GOV und Army zugänglich!');
    return false;
  }
  if (c.itemUse) return false;
  // ECO2 14.12.2026: für einen laufenden Tausch reservierte Stück bleiben in der Tasche
  if (oldInv === Inv.Pocket && reservationBlocks(c, itemId, amount)) {
    notify(p, 'red', 'Inventar', RESERVED_TEXT);
    void refreshInventory(p);
    return false;
  }
  const ctx: MoveContext = { p, c, oldInv, newInv, itemId, amount, typeId, weight: amount * (itemDef(itemId)?.weight ?? 0) };
  const target = inventorySlot(newInv);
  const source = inventorySlot(oldInv);
  if (!target?.accept || !target.put || !source?.release) return false;
  if (!target.accept(ctx)) return false;
  const result = source.release(ctx);
  if (result === 'abort') {
    void refreshInventory(p);
    return false;
  }
  if (result === 'ok') {
    if (oldInv === Inv.Pocket) {
      itemLeftPocket(c, itemId);
      if (itemId === ITEM_RADIO) radioOffAfterMove(c);
    }
    target.put(ctx);
    if (!QUIET_MOVES.has(`${oldInv}>${newInv}`)) {
      // MOVEANIM 15.12.2026 (Betreiber: „beim Hin-und-her-Schieben bewegt sich der Charakter leicht nach links“): dieselbe
      // Ablege-Animation ohne Versatz wie beim Wegwerfen statt pickup_snowball mit Flag 15
      pickupAnimation(c, true);
      p.triggerEvent('player_working', true);
      setTimeout(() => p.triggerEvent('player_working', false), DROP_ANIM.ms);
    }
    logItemMove(c.characterId, oldInv, newInv, itemId, amount, typeId);
    void hooks.itemMoved.run(p, oldInv, newInv, itemId, amount, typeId); // 13.12.2026: z. B. Beschlagnahme-Protokoll (justice)
  }
  void refreshInventory(p);
  return result === 'ok';
}

/**
 * ECO2 14.12.2026: Wohin ein empfangenes Item kommt – Regeln von inventory_giveItem, gemeinsam mit dem sicheren Tausch
 * (economy/trade.ts, dort auf einer Kopie des Inventars durchgespielt). 'main' Tasche, 'backpack' Rucksack,
 * 'otherBackpack' Empfänger hat schon einen anderen Rucksack, 'full' passt nicht.
 */
export function receivePlacement(inv: CharacterInventory, itemId: number, amount: number): 'main' | 'backpack' | 'otherBackpack' | 'full' {
  const weight = (itemDef(itemId)?.weight ?? 0) * amount;
  if (inv.canPossessItemInMain(itemId, amount) && inv.getInventoryWeight() + weight <= inv.getMaxInventoryWeight() && inv.slotsFit(inv.items, itemId, amount)) return 'main';
  // Gesamtprüfung 13.12.2026: kein Rucksack in den Rucksack des Empfängers (wie slots.ts beim Verschieben) – sonst
  // landete z. B. ein zweiter Rucksack (canPossessItemInMain false) im Rucksack-Inventar
  if (!(itemId in BACKPACKS) && inv.hasBackpack() && inv.getBackpackWeight() + weight <= inv.getBackPackSize() && inv.slotsFit(inv.backpackItems, itemId, amount)) return 'backpack';
  if (itemId in BACKPACKS && !inv.canPossessItemInMain(itemId, amount)) return 'otherBackpack';
  return 'full';
}

/** inventory_giveItem: aus der eigenen Tasche an einen Spieler in der Nähe */
export async function giveItem(p: IvPlayer, c: Character, itemId: number, amount: number, accID: number): Promise<void> {
  if (amount <= 0 || GetVehiclePedIsIn(p.ped, false) !== 0) return;
  const target = characters.get(accID);
  // 13.12.2026: Testserver – an sich selbst geben (Quelle = Ziel): nur prüfen und melden, nichts buchen
  const selfGive = !!target && isAllowedSelf(c, target);
  if (itemId === ITEM_RADIO && !selfGive) radioOffIfLast(c);
  if (!target || target.pedId !== 0) return;
  const name = itemDef(itemId)?.name ?? '';
  if (c.itemUse) {
    // Dupe-Versuch: Teammitglieder mit Teamchat informieren (Bestand)
    const text = `${c.firstname} ${c.lastname}(${p.accountName ?? ''}) hat versucht ${target.firstname} ${target.lastname}(${target.player.accountName ?? ''}) ${amount}x${name} zu geben!`;
    notifyTeam('Dupe', text, { color: 'red', seconds: 30 });
    anticheatLog(c, text);
    return;
  }
  if (c.cuffed || c.policeCuffed) return;
  // SEC-28: der Bestand prüfte keine Entfernung – Geben ging an jeden Account-ID auf der Karte
  if ((target.player === p && !selfGive) || p.distanceTo(target.player.position) > 3 || p.dimension !== target.player.dimension) {
    notify(p, 'red', 'Distanz', 'Du bist zu weit entfernt!');
    return;
  }
  const have = c.inv.getItemAmount(itemId);
  if (have <= 0 || have - amount < 0) return; // Bestand: nur wenn genug da ist (sonst still)
  if (reservationBlocks(c, itemId, amount)) {
    notify(p, 'red', 'Inventar', RESERVED_TEXT); // ECO2 14.12.2026: im Tausch reserviert
    return;
  }
  // 13.12.2026: dieselben Taschen-Sperren wie beim Ablegen/Verschieben (sonst Tasche mit Inhalt bzw. Übergewicht weitergeben)
  const blocked = bagLeaveBlocked(c, itemId, amount, 'weglegen');
  if (blocked) {
    notify(p, 'red', 'Inventar', blocked);
    return;
  }
  if (selfGive) {
    // Kein Hinzufügen/Abziehen: Bestand und Gewicht bleiben gleich, keine Item-Effekte (Funk bleibt an)
    logItemsGiven(c.fullName, itemId, amount, `${target.fullName} (selbst, Testserver)`);
    void refreshInventory(p, true, accID, true);
    notify(p, 'green', 'Inventar', `Testserver: Du hast dir selbst ${amount}x ${name} übergeben (Bestand unverändert).`);
    return;
  }
  // ECO2 14.12.2026: Regeln in receivePlacement (gemeinsam mit dem Tausch), Verhalten unverändert
  const placement = receivePlacement(target.inv, itemId, amount);
  if (placement === 'otherBackpack') {
    notify(p, 'red', 'Inventar', 'Die Person hat bereits einen anderen Rucksack!');
    return;
  }
  if (placement === 'full') {
    notify(p, 'red', 'Inventar', 'Die Person kann nicht so viel tragen!');
    return;
  }
  if (placement === 'main') target.inv.items.add(itemId, amount);
  else target.inv.backpackItems.add(itemId, amount);
  // Audit 12.12.2026: erst abziehen, dann warten – sonst konnte ein zweites Geben während des awaits die Patronen verdoppeln
  c.inv.takeItem(itemId, amount);
  if (itemId === ITEM_AMMO_EVIDENCE) await transferAmmoEvidence(c.characterId, target.characterId, amount);
  itemLeftPocket(c, itemId);
  if (GetVehiclePedIsIn(p.ped, false) === 0) {
    playAnimation(c, 'mp_common', 'givetake1_a', { flag: 15, duration: 1500, freeze: true });
    setTimeout(() => stopAnimation(c), 1500);
  }
  logItemsGiven(c.fullName, itemId, amount, target.fullName);
  void refreshInventory(p, true, accID, true);
  notify(p, 'green', 'Inventar', `Du hast ${amount}x ${name} übergeben!`);
  notify(target.player, 'green', 'Inventar', `Du hast ${amount}x ${name} erhalten!`);
}

/** inventory_dropItems: invID 0 Tasche, 1 Rucksack, 2 Kofferraum, 3 Fraktionslager (über slots.ts) */
export function dropItem(p: IvPlayer, c: Character, itemId: number, amount: number, invID: number, typeId: number): void {
  if (amount <= 0 || c.cuffed || c.policeCuffed) return;
  if (invID === Inv.Pocket && reservationBlocks(c, itemId, amount)) {
    notify(p, 'red', 'Inventar', RESERVED_TEXT); // ECO2 14.12.2026: im Tausch reserviert
    void refreshInventory(p, true, -1, false);
    return;
  }
  const slot = inventorySlot(invID);
  if (slot?.drop?.(p, c, itemId, amount, typeId)) pickupAnimation(c);
  void refreshInventory(p, true, -1, false);
}

export function registerInventory(): void {
  registerItemUseSystem();
  registerSlotEvents(); // SLOTINV Phase 2
  registerLootContainer(); // CRASH 15.12.2026: Beute-Bereich (Labor, Wracks)

  // I – Inventar öffnen (PressIEvent.cs)
  onClient('press_i', [], async (p) => {
    const c = characterOf(p);
    if (!c || c.itemUse) return;
    logKeypress(c.characterId, 'I');
    await openInventory(p, c);
  });

  onClient(
    'inventory_requestData',
    [],
    async (p) => {
      if (tooLaggy(p)) return;
      const c = characterOf(p);
      if (!c || c.itemUse) return;
      await refreshInventory(p);
    },
    { cost: 1 },
  );
  // Port-Fehler behoben: zeigt das Inventar der durchsuchten Person (nur solange Durchsuchen erlaubt ist)
  onClient('inventory_requestData_other', [arg.int(-1)] as const, async (p, accID) => {
    if (tooLaggy(p)) return;
    const c = characterOf(p);
    const t = characters.get(accID);
    if (c && canSearch(c, t)) await openOtherInventory(c, t, false);
  });
  onClient('inventory_requestData_give', [arg.int(-1)] as const, async (p, accID) => {
    if (!tooLaggy(p)) await refreshInventory(p, true, accID, true);
  });

  onClient('inventory_dropItems', [arg.int(0), arg.int(), arg.int(0, 99), arg.int()] as const, (p, itemId, amount, invID, typeId) => {
    if (tooLaggy(p)) return;
    const c = characterOf(p);
    if (c) dropItem(p, c, itemId, amount, invID, typeId);
  });

  onClient('inventory_giveItem', [arg.int(0), arg.int(), arg.int()] as const, async (p, itemId, amount, accID) => {
    if (tooLaggy(p)) return;
    const c = characterOf(p);
    if (c) await giveItem(p, c, itemId, amount, accID);
  });

  onClient('inventory_moveItem', [arg.int(0, 99), arg.int(0, 99), arg.int(0), arg.int(), arg.int()] as const, (p, oldInv, newInv, itemId, amount, typeId) => {
    if (tooLaggy(p, PING_LIMIT_MOVE)) return;
    const c = characterOf(p);
    if (c) moveItem(p, c, oldInv, newInv, itemId, amount, typeId);
  });

  // Beweise beim Charakterladen; Menge 375 an die Zahl der Beweise angleichen (loadCharacterAmmoEvidence)
  hooks.characterLoaded.add('ammoEvidence', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    const n = await loadAmmoEvidence(c.characterId);
    if (n > 0 && c.inv.items.has(ITEM_AMMO_EVIDENCE) && c.inv.getItemAmount(ITEM_AMMO_EVIDENCE) !== n) {
      c.inv.items.take(ITEM_AMMO_EVIDENCE, c.inv.getItemAmount(ITEM_AMMO_EVIDENCE));
      c.inv.items.add(ITEM_AMMO_EVIDENCE, n);
    }
  });
  // Beweise des Charakters freigeben (Bestand behielt sie dauerhaft im Speicher); offene Schreibvorgänge abwarten
  hooks.playerLeaving.add('inventory', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    if (evidenceOf(c.characterId).length) forgetAmmoEvidence(c.characterId);
    await c.inv.flush();
  });
}
