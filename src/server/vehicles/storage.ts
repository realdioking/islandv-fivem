import { anticheatLog, notifyTeam } from '../anticheat/report';
import type { Character } from '../character/character';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { registerContainer } from '../inventory/containers';
import { Inv, registerInventorySlot, type MoveContext } from '../inventory/slots';
import { itemDef } from '../inventory/catalog';
import { rentalLookup } from './access';
import { allVehicles, vehicleByEntity, type IvVehicle } from './vehicle';
import { defineSetting } from '../core/server-settings';

/**
 * Kofferraum (Platz 2) und Handschuhfach (Platz 12) – Objects/Inventory.cs (Anzeige) und InventoryEvent.moveItem.
 * Der Camper (Platz 7) liegt in fraction/camper.ts (FRA-02).
 */
const TRUNK_RANGE = 5;
/** 13.12.2026 (Betreiberwunsch): Handschuhfach-Kapazität live über /settings */
const GLOVEBOX_MAX = defineSetting({ key: 'vehicles.gloveBoxMaxWeight', label: 'Handschuhfach: Tragkraft (kg)', category: 'Fahrzeuge', type: 'number', default: 3, min: 0.5, max: 100 });
/** Kein Kofferraum (vehicleTypeID 795); Fischerboot nur für Fische (vehicleTypeID 20) */
const NO_TRUNK_TYPE = 795;
const FISH_BOAT_TYPE = 20;
const FISH_ITEMS = new Set([106, 107, 108, 109, 110, 111, 112, 113, 114, 115, ...Array.from({ length: 12 }, (_, i) => 130 + i), ...Array.from({ length: 37 }, (_, i) => 278 + i)]);
const ITEM_NO_TRUNK = 67;

/** Kofferraum in 5 m mit geöffneter Klappe (Bestand: veh.GetData("Trunk")) – nur zu Fuß, nicht im Camper */
export function openTrunkNear(p: IvPlayer, c: Character): IvVehicle | undefined {
  if (GetVehiclePedIsIn(p.ped, false) !== 0 || c.inCamper) return undefined;
  for (const v of allVehicles()) {
    if (!v.trunkOpen || v.id < 0 || !v.exists()) continue;
    if (rentalLookup().rentalKeyOnly(c, v)) continue; // 12.12.2026: Firmenmieter ohne echten Schlüssel – kein Kofferraum
    if (p.distanceTo(v.position()) <= TRUNK_RANGE) return v;
  }
  return undefined;
}

/** Handschuhfach: im Fahrzeug, das nicht abgeschlossen ist */
export function gloveBoxOf(p: IvPlayer, c: Character): IvVehicle | undefined {
  const ent = GetVehiclePedIsIn(p.ped, false);
  const v = ent ? vehicleByEntity(ent) : undefined;
  // 12.12.2026: Firmenmieter ohne echten Schlüssel – kein Handschuhfach
  return v && !v.locked && !rentalLookup().rentalKeyOnly(c, v) ? v : undefined;
}

function trunkFor(ctx: MoveContext): IvVehicle | undefined {
  // SEC-27: nur der Kofferraum, den der Spieler gerade offen vor sich hat (typeId kommt vom Client)
  const v = openTrunkNear(ctx.p, ctx.c);
  return v && v.id === ctx.typeId ? v : undefined;
}

export function registerVehicleStorage(): void {
  registerContainer({
    key: 'trunk',
    source: 'Inventory.cs: Kofferraum',
    find(p, c, found) {
      if (found.has('frac') || found.has('humanLab') || found.has('stateBank') || found.has('storage')) return null;
      const v = openTrunkNear(p, c);
      return v ? { items: v.trunk.list(), maxWeight: v.maxWeight, type: v.id, bag: v.trunk } : null;
    },
  });
  registerContainer({
    key: 'gloveBox',
    source: 'Inventory.cs: Handschuhfach',
    find(p, c, found) {
      for (const k of ['frac', 'humanLab', 'stateBank', 'flecca', 'storage', 'trunk', 'working', 'house', 'houseExpansion'] as const) if (found.has(k)) return null;
      if (c.inCamper) return null;
      const v = gloveBoxOf(p, c);
      return v ? { items: v.gloveBox.list(), maxWeight: GLOVEBOX_MAX.get(), type: v.id, bag: v.gloveBox } : null;
    },
  });

  registerInventorySlot({
    code: Inv.Trunk,
    name: 'Kofferraum',
    accept(ctx) {
      const { p, itemId, oldInv, weight } = ctx;
      if ((oldInv === Inv.Pocket || oldInv === Inv.Backpack) && itemId === ITEM_NO_TRUNK) return false;
      const v = trunkFor(ctx);
      if (!v || v.typeId === NO_TRUNK_TYPE) return false;
      if (v.typeId === FISH_BOAT_TYPE && !FISH_ITEMS.has(itemId)) {
        notify(p, 'red', 'Inventar', 'Du kannst nur Fische laden!');
        return false;
      }
      if (v.trunk.weight() + weight > v.maxWeight) {
        notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release(ctx) {
      const v = trunkFor(ctx);
      if (!v) return 'abort';
      // Bestand: Herausnehmen unter dem Fahrzeug (Glitch) wird gemeldet und verhindert
      if (ctx.p.position.z < v.position().z - 1.2) {
        const text = `${ctx.c.firstname} ${ctx.c.lastname}(${ctx.p.accountName ?? ''}) als Cheater erkannt! Grund: Unter Fahrzeug rausgenommen. ID: ${v.id}`;
        anticheatLog(ctx.c, `Unter Fahrzeug rausgenommen. ID: ${v.id}`);
        notifyTeam('Anti Cheat', text);
        return 'abort';
      }
      const have = v.trunk.amount(ctx.itemId);
      if (have <= 0 || have - ctx.amount < 0) return 'fail';
      v.trunk.take(ctx.itemId, ctx.amount);
      return 'ok';
    },
    put(ctx) {
      trunkFor(ctx)?.trunk.add(ctx.itemId, ctx.amount);
    },
  });

  registerInventorySlot({
    code: Inv.GloveBox,
    name: 'Handschuhfach',
    accept({ p, c, weight }) {
      const v = gloveBoxOf(p, c);
      if (!v) return false;
      if (v.gloveBox.weight() + weight > GLOVEBOX_MAX.get()) {
        notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release({ p, c, itemId, amount }) {
      const v = gloveBoxOf(p, c);
      if (!v) return 'abort';
      const have = v.gloveBox.amount(itemId);
      if (have <= 0 || have - amount < 0) return 'fail';
      v.gloveBox.take(itemId, amount);
      return 'ok';
    },
    put({ p, c, itemId, amount }) {
      const v = gloveBoxOf(p, c);
      if (!v || !itemDef(itemId)) return;
      v.gloveBox.add(itemId, amount);
    },
  });
}
