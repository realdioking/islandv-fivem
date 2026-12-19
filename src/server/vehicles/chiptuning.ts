import { logAdmin } from '../admin/log';
import { defineSettingTool } from '../admin/settings-tools';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { addBlip, removeWorldItem } from '../core/world-entities';
import { fenceAccessError } from '../crime/fence';
import { DIRTY_BUNDLE, DIRTY_MONEY_ITEM, dirtyMoneyOf, takeDirtyMoney } from '../economy/laundering';
import { itemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { reloadPeds } from '../world/places';
import { isMechanic } from './maintenance';
import { allVehicles, vehicleByEntity, type IvVehicle } from './vehicle';
import { STATE_FRACTIONS } from '../../shared/fractions';

/**
 * CHIPTUNE (Betreiber 19.12.2026): „es soll ein item Chip Tuning geben welches illegale ist und man bei einem händler
 * nur mit schwarzgeld kaufen kann, dies kann nur ein mechaniker einbauen und der staat soll ein OBD Scanner item
 * bekommen womit sie das fahrzeug auf chip tuning überprüfen können, wenn ein fahrzeug chiptuning hat soll es 5+
 * höchstgeschwindkeit bekommen also das speedcap erhöht sich dadurch um 5.“
 *
 * - Item 740 Chip Tuning (V129): Kauf nur beim Chip-Tuning-Händler (NPC, Standorte per /chiphaendler wie der Hehler,
 *   kein Kartenblip), bezahlt ausschließlich mit Schwarzgeld-Bündeln (Item 710). Zugang wie beim Hehler „für alle“
 *   (fenceAccessError: Staats-/Dienstfraktionen nie im Dienst).
 * - Einbau: nur Mechaniker (maintenance.ts isMechanic: Job Mechaniker oder Inhaber einer Tuning-Werkstatt), im
 *   Fahrzeug sitzend, nur Fahrzeuge aus character_vehicles (IvVehicle – Miet-/Jobfahrzeuge haben keinen Speicherplatz).
 *   Gespeichert in character_vehicles.chip_tuning; das Item wird verbraucht.
 * - Wirkung: der Speedcap des Fahrzeugs steigt um chiptuning.bonusKmh (Standard 5 km/h). vehicles/index.ts
 *   sendSpeedCap gibt den Bonus als drittes Argument an den Client (client/modules/balance.ts applySpeedCap), der bei
 *   Bedarf auch den Motor so weit anhebt, dass die +5 erreicht werden. Nach dem Einbau bekommt der Fahrer den neuen
 *   Speedcap sofort.
 * - Item 741 OBD Scanner: im Ausrüstungslager der Staatsfraktionen (V129, fraction_weapon). Benutzen nur im Dienst
 *   einer Staatsfraktion, am nächsten Fahrzeug in Reichweite → Meldung mit Kennzeichen „Chip-Tuning gefunden“ bzw.
 *   „kein Chip-Tuning“. Der Scanner wird nicht verbraucht.
 *
 * Sicherheit: Der Client wählt nur „kaufen“. Standort, Zugang, Preis, Schwarzgeld und Platz prüft der Server; das
 * Schwarzgeld wird synchron (kein await dazwischen) entnommen und das Item gegeben. Einbau/Scan prüfen Rolle,
 * Fahrzeug und Entfernung beim Start und beim Abschluss erneut.
 */
const log = createLogger('chiptuning');
export const CHIP_TUNING_ITEM = 740;
export const OBD_SCANNER_ITEM = 741;
const HEADER = 'Chip-Tuning';
const CATEGORY = 'Chip-Tuning';
const DEALER_RANGE = 2;
const SCAN_RANGE = 5;
const PED_MODEL = 'a_m_y_stwhi_01';
const BLIP_SPRITE = 446;
const BLIP_COLOR = 1;

/* ---------- Einstellungen (/settings, Kategorie „Chip-Tuning“) ---------- */
export const CS = {
  price: defineSetting({
    key: 'chiptuning.price',
    label: 'Preis Chip Tuning ($ Schwarzgeld)',
    category: CATEGORY,
    type: 'int',
    default: 25_000,
    min: DIRTY_BUNDLE,
    max: 10_000_000,
    hint: `nur Schwarzgeld; wird auf volle Bündel (${DIRTY_BUNDLE} $) aufgerundet`,
  }),
  bonusKmh: defineSetting({ key: 'chiptuning.bonusKmh', label: 'Mehr Höchstgeschwindigkeit durch Chip Tuning (km/h)', category: CATEGORY, type: 'int', default: 5, min: 0, max: 100 }),
  showBlip: defineSetting({ key: 'chiptuning.showBlip', label: 'Chip-Tuning-Händler auf der Karte anzeigen', category: CATEGORY, type: 'bool', default: false, hint: 'aus = Geheimtipp' }),
};
const T = {
  install: scaledSetting('chiptuning.installSeconds', 'Chip Tuning: Einbaudauer', CATEGORY, SECONDS_MS, 45_000, { min: 1, max: 600 }),
  scan: scaledSetting('chiptuning.scanSeconds', 'OBD Scanner: Prüfdauer', CATEGORY, SECONDS_MS, 8_000, { min: 1, max: 600 }),
};

/** Preis in Schwarzgeld-Bündeln (aufgerundet) */
export const chipPriceBundles = (): number => Math.max(1, Math.ceil(CS.price.get() / DIRTY_BUNDLE));

/** Speedcap-Bonus eines Fahrzeugs (km/h; 0 ohne Chip oder für Fahrzeuge ohne Datenbankzeile) */
export function chipBonusFor(ent: number): number {
  return vehicleByEntity(ent)?.chipTuning ? CS.bonusKmh.get() : 0;
}

/** wird von vehicles/index.ts gesetzt (sendSpeedCap) – Speedcap des Fahrers nach dem Einbau neu senden */
let speedCapRefresh: ((p: IvPlayer, ent: number) => void) | null = null;
export function setChipSpeedCapRefresh(fn: (p: IvPlayer, ent: number) => void): void {
  speedCapRefresh = fn;
}
function refreshDriver(ent: number): void {
  for (const c of characters.values()) {
    if (!c.online) continue;
    const ped = c.player.ped;
    if (GetVehiclePedIsIn(ped, false) === ent && GetPedInVehicleSeat(ent, -1) === ped) speedCapRefresh?.(c.player, ent);
  }
}

const R = defineRights('Chip-Tuning', {
  manage: { key: 'chiptuning.manage', label: '/chiphaendler – Standorte des Chip-Tuning-Händlers setzen/entfernen', minRank: 6 },
});

/* ---------- Standorte ---------- */
export interface ChipPoint {
  id: number;
  name: string;
  pos: Vec3;
  pedId: number | null;
}
const points = new Map<number, ChipPoint>();
const blips = new Map<number, number>();
export const chipPoints = (): ChipPoint[] => [...points.values()];

function syncBlips(): void {
  const show = CS.showBlip.get();
  for (const [id, blip] of blips) {
    if (show && points.has(id)) continue;
    removeWorldItem(blip);
    blips.delete(id);
  }
  if (!show) return;
  for (const pt of points.values()) if (!blips.has(pt.id)) blips.set(pt.id, addBlip(BLIP_SPRITE, pt.pos, 0.8, BLIP_COLOR, 'Chip-Tuning', 255, true));
}

/** Standorte laden (modules.ts, nach den Migrationen) */
export async function loadChipPoints(q: Queryable = db()): Promise<number> {
  const rows = await q.query('SELECT `id`, `name`, `x`, `y`, `z`, `ped_id` FROM `chiptuning_point` WHERE `active` = 1');
  points.clear();
  for (const r of rows) {
    const id = Number(r.id);
    points.set(id, { id, name: String(r.name ?? ''), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) }, pedId: r.ped_id == null ? null : Number(r.ped_id) });
  }
  syncBlips();
  return points.size;
}

/** Händler in Reichweite (Dimension 0) */
export const chipDealerAt = (p: IvPlayer): ChipPoint | undefined => (p.dimension === 0 ? chipPoints().find((x) => p.distanceTo(x.pos) <= DEALER_RANGE) : undefined);

const money = (n: number) => `${Math.round(n).toLocaleString('de-DE')} $`;

export function chipMenu(c: Character) {
  const bundles = chipPriceBundles();
  return {
    windowTitle: 'Chip-Tuning',
    options: [
      { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
      {
        id: 1,
        title: `${itemDef(CHIP_TUNING_ITEM)?.name ?? 'Chip Tuning'} kaufen`,
        description: `${money(bundles * DIRTY_BUNDLE)} Schwarzgeld · du hast ${money(dirtyMoneyOf(c))}`,
        function: 'chiptuning_buy',
      },
    ],
  };
}

/** Kauf prüfen und abschließen (synchron – keine Lücke zwischen Prüfung, Entnahme und Ausgabe) */
export function buyChip(c: Character): { ok: boolean; text: string } {
  const denied = fenceAccessError(c);
  if (denied) return { ok: false, text: denied };
  if (!chipDealerAt(c.player)) return { ok: false, text: 'Komm näher, ich schreie hier nicht rum.' };
  if (!itemDef(CHIP_TUNING_ITEM)) return { ok: false, text: 'Ich habe gerade nichts da.' };
  const bundles = chipPriceBundles();
  if (dirtyMoneyOf(c) < bundles * DIRTY_BUNDLE) return { ok: false, text: `Das kostet ${money(bundles * DIRTY_BUNDLE)} – und zwar in Schwarzgeld.` };
  if (!c.inv.canAddItem(CHIP_TUNING_ITEM, 1)) return { ok: false, text: 'Du hast keinen Platz dafür.' };
  if (!takeDirtyMoney(c, bundles)) return { ok: false, text: `Das kostet ${money(bundles * DIRTY_BUNDLE)} – und zwar in Schwarzgeld.` };
  c.inv.addItem(CHIP_TUNING_ITEM, 1);
  log.info(`Charakter ${c.characterId} kauft Chip Tuning für ${bundles} Bündel Schwarzgeld (Item ${DIRTY_MONEY_ITEM})`);
  return { ok: true, text: `Hier, dein Chip. Lass ihn von einem Mechaniker einbauen – und erzähl niemandem, woher du ihn hast.` };
}

async function pressEChip(p: IvPlayer, c: Character): Promise<boolean> {
  if (!chipDealerAt(p)) return false;
  const denied = fenceAccessError(c);
  if (denied) {
    notify(p, 'red', HEADER, denied);
    return true;
  }
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify(chipMenu(c)));
  p.triggerEvent('chat_disable');
  return true;
}

/* ---------- Einbau (Item 740) ---------- */
const finish = (p: IvPlayer, c: Character) => {
  c.itemUse = false;
  p.triggerEvent('progress_visible', false);
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('player_actionLock', false);
};

/** Fehlertext oder Fahrzeug, in dem der Mechaniker sitzt */
export function installTarget(p: IvPlayer, c: Character): IvVehicle | string {
  if (!isMechanic(c)) return 'Nur ein Mechaniker kann Chip Tuning einbauen!';
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return 'Du musst im Fahrzeug sitzen!';
  const v = vehicleByEntity(ent);
  if (!v) return 'Dieses Fahrzeug kann nicht bearbeitet werden!';
  if (v.chipTuning) return 'In diesem Fahrzeug ist bereits ein Chip Tuning verbaut!';
  return v;
}

export function useChipTuning(p: IvPlayer, c: Character): boolean {
  const target = installTarget(p, c);
  if (typeof target === 'string') {
    notify(p, 'red', HEADER, target);
    return false;
  }
  if (!canStartUse(c)) return false;
  const v = target;
  p.triggerEvent('player_freeze', true);
  startTimedUse(c, CHIP_TUNING_ITEM, {
    dict: 'amb@code_human_train_driver@base',
    anim: 'base',
    flag: 49,
    ms: T.install(),
    freeze: true,
    done: async () => {
      finish(p, c);
      // erneut prüfen: noch im selben Fahrzeug, noch Mechaniker, noch kein Chip
      const again = installTarget(p, c);
      if (typeof again === 'string' || again !== v) {
        if (typeof again === 'string') notify(p, 'red', HEADER, again);
        return;
      }
      if (!c.inv.consumeOne(CHIP_TUNING_ITEM)) return;
      v.chipTuning = true;
      try {
        await db().execute('UPDATE `character_vehicles` SET `chip_tuning` = 1 WHERE `id` = ?', [v.id]);
      } catch (e) {
        log.error(`Chip Tuning Fahrzeug ${v.id} speichern`, e);
      }
      notify(p, 'green', HEADER, 'Das Chip Tuning wurde eingebaut!');
      if (v.exists()) refreshDriver(v.entity);
    },
    onCancel: () => finish(p, c),
  });
  return true;
}

/* ---------- OBD Scanner (Item 741) ---------- */
function nearestVehicle(p: IvPlayer): IvVehicle | undefined {
  const own = GetVehiclePedIsIn(p.ped, false);
  if (own) return vehicleByEntity(own);
  let best: IvVehicle | undefined;
  let bestD = Infinity;
  for (const v of allVehicles()) {
    if (!v.exists()) continue;
    const d = p.distanceTo(v.position());
    if (d <= SCAN_RANGE && d < bestD) {
      best = v;
      bestD = d;
    }
  }
  return best;
}

export const canUseScanner = (c: Character): boolean => STATE_FRACTIONS.includes(c.fractionId) && c.duty;

export function useObdScanner(p: IvPlayer, c: Character): boolean {
  if (!canUseScanner(c)) {
    notify(p, 'red', 'OBD Scanner', 'Nur Beamte im Dienst können den OBD Scanner benutzen!');
    return false;
  }
  const v = nearestVehicle(p);
  if (!v) {
    notify(p, 'red', 'OBD Scanner', 'Kein Fahrzeug in der Nähe, das ausgelesen werden kann.');
    return false;
  }
  if (!canStartUse(c)) return false;
  p.triggerEvent('player_freeze', true);
  startTimedUse(c, OBD_SCANNER_ITEM, {
    dict: 'amb@medic@standing@kneel@idle_a',
    anim: 'idle_a',
    flag: 49,
    ms: T.scan(),
    freeze: true,
    done: () => {
      finish(p, c);
      if (!canUseScanner(c) || !v.exists() || p.distanceTo(v.position()) > SCAN_RANGE + 1) {
        notify(p, 'red', 'OBD Scanner', 'Das Fahrzeug ist nicht mehr in Reichweite.');
        return;
      }
      const plate = v.plate.trim() || 'ohne Kennzeichen';
      if (v.chipTuning) notify(p, 'red', 'OBD Scanner', `${plate}: Steuergerät manipuliert – Chip-Tuning gefunden!`, 15);
      else notify(p, 'green', 'OBD Scanner', `${plate}: Steuergerät original – kein Chip-Tuning.`, 15);
    },
    onCancel: () => finish(p, c),
  });
  return true;
}

/* ---------- Admin ---------- */
async function addPoint(p: IvPlayer, name: string, characterId: number): Promise<ChipPoint> {
  const pos = p.position;
  const heading = p.heading;
  const pedRes = await db().execute('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`, `description`, `disabled`) VALUES (?, ?, ?, ?, ?, ?, 0)', [pos.x, pos.y, pos.z, heading, PED_MODEL, `Chip-Tuning: ${name}`]);
  const pedId = Number(pedRes.insertId);
  const r = await db().execute('INSERT INTO `chiptuning_point` (`name`, `x`, `y`, `z`, `heading`, `ped_id`, `active`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', [name, pos.x, pos.y, pos.z, heading, pedId, characterId]);
  const point: ChipPoint = { id: Number(r.insertId), name, pos, pedId };
  points.set(point.id, point);
  syncBlips();
  await reloadPeds(db());
  return point;
}

async function removePoint(id: number): Promise<boolean> {
  const point = points.get(id);
  if (!point) return false;
  await db().execute('UPDATE `chiptuning_point` SET `active` = 0 WHERE `id` = ?', [id]);
  if (point.pedId) await db().execute('UPDATE `ped` SET `disabled` = 1 WHERE `id` = ?', [point.pedId]);
  points.delete(id);
  syncBlips();
  await reloadPeds(db());
  return true;
}

const USAGE = '/chiphaendler punkt add <Name> | punkt remove <ID> | punkt list';

export function registerChipTuning(): void {
  registerItemUse(CHIP_TUNING_ITEM, (p, c) => void useChipTuning(p, c));
  registerItemUse(OBD_SCANNER_ITEM, (p, c) => void useObdScanner(p, c));
  onPressE('chiptuning', pressEChip);
  onSettingChange('chiptuning.showBlip', () => syncBlips());
  onClient('chiptuning_buy', [], (p) => {
    const c = characterOf(p);
    if (!c) return;
    p.triggerEvent('window_close', 'NativeUI');
    const r = buyChip(c);
    notify(p, r.ok ? 'green' : 'red', HEADER, r.text, 10);
  });

  defineSettingTool({
    key: 'chiptuning.points',
    category: CATEGORY,
    label: 'Chip-Tuning-Händler',
    hint: 'Neuer Standort = deine Position (Dimension 0).',
    actions: () => [{ id: 'add', label: 'Händler an meiner Position setzen', command: '/chiphaendler punkt add {name}', fields: [{ name: 'name', label: 'Name', type: 'text' }] }],
    rows: () =>
      chipPoints().map((x) => ({
        label: `${x.id}: ${x.name} (${Math.round(x.pos.x)} / ${Math.round(x.pos.y)})`,
        actions: [{ id: `remove:${x.id}`, label: 'Entfernen', command: `/chiphaendler punkt remove ${x.id}`, confirm: `Händler „${x.name}“ entfernen?`, danger: true }],
      })),
  });

  command('/chiphaendler', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', HEADER, t, 15);
    const [, area = '', action = ''] = check;
    try {
      if (area === 'punkt' && action === 'add') {
        if (p.dimension !== 0) return say(false, 'Nur in der normalen Welt (Dimension 0).');
        const name = joinFrom(words, 3).replace(/[<>]/g, '').trim().slice(0, 40);
        if (!name) return say(false, '/chiphaendler punkt add <Name>');
        const point = await addPoint(p, name, c.characterId);
        logAdmin(p, 'Chip-Tuning', `${rpLabel(c)} hat Chip-Tuning-Händler ${point.id} „${name}“ gesetzt`);
        return say(true, `Chip-Tuning-Händler ${point.id} „${name}“ an deinem Standort gesetzt.`);
      }
      if (area === 'punkt' && action === 'remove') {
        const id = tryInt(check[3]);
        if (id === null || !(await removePoint(id))) return say(false, '/chiphaendler punkt remove <ID> (siehe list)');
        logAdmin(p, 'Chip-Tuning', `${rpLabel(c)} hat Chip-Tuning-Händler ${id} entfernt`);
        return say(true, `Chip-Tuning-Händler ${id} entfernt.`);
      }
      if (area === 'punkt' && action === 'list') {
        const list = chipPoints();
        return say(true, list.length ? list.map((x) => `${x.id}: ${x.name} (${Math.round(x.pos.x)}/${Math.round(x.pos.y)})`).join(' · ') : 'Noch kein Händler gesetzt.');
      }
      say(false, USAGE);
    } catch (e) {
      log.error('/chiphaendler', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function setChipPoints(list: ChipPoint[]): void {
  points.clear();
  for (const x of list) points.set(x.id, x);
  syncBlips();
}
