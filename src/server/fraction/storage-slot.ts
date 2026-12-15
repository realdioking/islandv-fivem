import { memberRight } from './member-rights';
import { isGang } from '../../shared/fractions';
import type { Character } from '../character/character';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { registerContainer } from '../inventory/containers';
import { Inv, registerInventorySlot, type MoveContext } from '../inventory/slots';
import { allFractions, onlineOnDuty, type Fraction } from './core';
import { loadedFractionStorage } from './storage';
import { lspdStorageOpen } from './szenario';
import { defineSetting } from '../core/server-settings';
import { quickTest, tune } from '../core/tuning';
import { itemDef } from '../inventory/catalog';
import { logService } from './service-log';

/**
 * Fraktionslager im Inventar (Platz 3) – Objects/Inventory.cs:120-185 (Anzeige), InventoryEvent.cs:1591 (Ziel),
 * :2058 (Quelle), :2589 (Ablegen).
 * - LSPD (2): am Lagerpunkt (3 m) für LSPD/FIB/Fraktion 7; für alle anderen nur, solange das Schloss aufgebrochen ist
 *   (Szenario „Asservatenkammer“, lspdStorageOpen).
 * - Andere Fraktionen: 20 m um den Lagerpunkt, nur Mitglieder, die in ihrer Basis sind.
 * - Einlagern bis storageSize; Herausnehmen ab Rang 10, beim LSPD-Lager nur mit mindestens 10 LSPD/FIB im Dienst.
 *
 * Port-Fehler (BUG-143): Platz 3 war nicht registriert – das Fraktionslager erschien nie im Inventar.
 * SEC-27 gilt: verschoben wird nur in/aus dem Lager, das der Spieler gerade offen hat (typeId muss passen).
 */
const LSPD = 2;
const LSPD_RANGE = 3;
const BASE_RANGE = 20;
const MIN_RANK_TAKE = 10;
// 13.12.2026: Mindestzahl live änderbar (/settings); im Schnellmodus 0 – in der Startliste aufführen
const S_MIN_STATE_ONLINE = defineSetting({ key: 'fractionStorage.lspdMinStateOnDuty', label: 'LSPD-Lager: SAPD+FIB im Dienst für Entnahmen (min.)', category: 'Fraktionen', type: 'int', default: 10, min: 0, max: 200 });
tune('LSPD-Lager: SAPD+FIB im Dienst (min.)', 10, 0);
const minStateOnline = (): number => (quickTest() ? 0 : S_MIN_STATE_ONLINE.get());
const LSPD_MEMBERS = new Set([2, 3, 7]);

/** Welches Fraktionslager der Spieler gerade sieht (Bestand: erste passende Fraktion) */
export function openFractionStorage(p: IvPlayer, c: Character): Fraction | undefined {
  for (const f of allFractions()) {
    if (f.id === LSPD) {
      if (p.distanceTo(f.storage) > LSPD_RANGE) continue;
      if (LSPD_MEMBERS.has(c.fractionId) || lspdStorageOpen) return f;
      continue;
    }
    if (p.distanceTo(f.storage) <= BASE_RANGE && c.fractionId === f.id) return c.inFractionBase === f.id ? f : undefined;
  }
  return undefined;
}

function storageFor(ctx: MoveContext) {
  const f = openFractionStorage(ctx.p, ctx.c);
  if (!f || f.id !== ctx.typeId) return undefined;
  const bag = loadedFractionStorage(f.id);
  return bag ? { f, bag } : undefined;
}

export function registerFractionStorageSlot(): void {
  registerContainer({
    key: 'frac',
    source: 'Inventory.cs: Fraktionslager',
    find(p, c) {
      const f = openFractionStorage(p, c);
      const bag = f && loadedFractionStorage(f.id);
      return f && bag ? { items: bag.list(), maxWeight: f.storageSize, type: f.id, bag } : null;
    },
  });
  registerInventorySlot({
    code: Inv.FractionStorage,
    name: 'Fraktionslager',
    accept(ctx) {
      const s = storageFor(ctx);
      if (!s) return false;
      if (s.bag.weight() + ctx.weight > s.f.storageSize) {
        notify(ctx.p, 'red', 'Inventar', 'So viel platz ist nicht mehr vorhanden!');
        return false;
      }
      return true;
    },
    release(ctx) {
      // Phase 3: Gangs ab Rang 10 wie bisher, darunter mit Einzelrecht „Aus dem Lager entnehmen“ der Leitung
      if (!(isGang(ctx.c.fractionId) ? memberRight(ctx.c, 'storageTake') : ctx.c.fracRank >= MIN_RANK_TAKE)) return 'fail';
      const s = storageFor(ctx);
      if (!s) return 'abort';
      if (s.f.id === LSPD && onlineOnDuty(2) + onlineOnDuty(3) < minStateOnline()) return 'fail';
      const have = s.bag.amount(ctx.itemId);
      if (have <= 0 || have - ctx.amount < 0) return 'fail';
      s.bag.take(ctx.itemId, ctx.amount);
      // ORGACT 14.12.2026: Entnahme aus dem EIGENEN Fraktionslager ins Protokoll der Leitung (aufgebrochenes LSPD-Lager nicht –
      // das wäre keine Aktion als Mitglied)
      if (s.f.id === ctx.c.fractionId) logService(ctx.c, 'storage_take', `${ctx.amount}x ${itemDef(ctx.itemId)?.name ?? `Item ${ctx.itemId}`}`);
      return 'ok';
    },
    put(ctx) {
      storageFor(ctx)?.bag.add(ctx.itemId, ctx.amount);
    },
  });
}
