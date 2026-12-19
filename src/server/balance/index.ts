import { characters } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { actorLabel, asActor, canActor, logActor, type AdminActor } from '../admin/actor';
import { arg } from '../../shared/validation';
import { WEAPON_NAMES } from '../weapons/hashes';

/**
 * Phase 2b – Balancing (Betreiberwunsch 12.12.2026): Waffenschaden je Waffe und Fahrzeug-Handling je Modell
 * live einstellbar, ohne Neustart.
 *
 * - Waffen: `weapon_balance` (Waffenname wie in character_weapons → Schadensfaktor). Ohne Eintrag gilt der
 *   bisherige Faktor 0,35 (Bodyshot). Der Server rechnet den Schaden selbst (weapons/damage.ts), Änderungen wirken
 *   beim nächsten Treffer.
 * - Fahrzeuge: `vehicle_handling` (Modellname, Handling-Feld, Wert). Nur Felder aus HANDLING_FIELDS mit Grenzen.
 *   Der Fahrer bekommt die Werte beim Einsteigen (er simuliert das Fahrzeug); bei einer Änderung alle Fahrer dieses
 *   Modells sofort. LSC-Tuning wirkt wie bisher obendrauf.
 * - Jede Änderung steht mit Vorher/Nachher in `balance_history` und im Admin-Log; /balanceundo nimmt die letzte
 *   Änderung zurück.
 * - HANDLING2 19.12.2026: Werte in handling.meta-Einheiten; der Client rechnet in Spieleinheiten um
 *   (shared/handling-units.ts) und überschreibt damit die handling.meta des Modells. Das Panel bekommt alle Modelle
 *   aus der Tabelle `vehicles` für die Suche (`models`).
 */
const log = createLogger('balance');

const R = defineRights('Balancing', {
  open: { key: 'balance.open', label: '/balance – Balancing-Panel öffnen (nur ansehen)', minRank: 7, roles: ['gamedesign'] },
  weapons: { key: 'balance.weapons', label: 'Balancing: Waffenschaden ändern', minRank: 8, roles: ['gamedesign'] },
  vehicles: { key: 'balance.vehicles', label: 'Balancing: Fahrzeug-Handling ändern', minRank: 8, roles: ['gamedesign'] },
});
export const BALANCE_RIGHTS = R;
export const BALANCE_WINDOW = 'BalancePanel';

/** Bestand: jeder Spieler-Treffer 35 % (Bodyshot-Server) – Standard ohne Eintrag in weapon_balance */
export const DAMAGE_MULTIPLIER = 0.35;

/** Waffen-Faktor: 0 (kein Schaden) bis 3 (dreifacher GTA-Schaden) */
export const WEAPON_FACTOR_RANGE = { min: 0, max: 3 } as const;

/** Erlaubte Handling-Felder mit sinnvollen Grenzen (GTA-Einheiten) */
export const HANDLING_FIELDS: Record<string, { label: string; min: number; max: number }> = {
  // HANDLING2 19.12.2026: kein handling.meta-Feld, sondern der Speedcap (km/h wie Tacho, vehicles/loading.ts). Ersetzt den
  // Speedcap des Modells aus `vehicles`; der Motor wird bei Bedarf so weit angehoben, dass er den Wert erreicht.
  speedCap: { label: 'Höchstgeschwindigkeit (km/h, Speedcap)', min: 10, max: 500 },
  fInitialDriveForce: { label: 'Beschleunigung (Antriebskraft)', min: 0.01, max: 2 },
  fInitialDriveMaxFlatVel: { label: 'Motor-Endgeschwindigkeit (handling.meta)', min: 10, max: 500 },
  fDriveInertia: { label: 'Drehfreude des Motors', min: 0.01, max: 2 },
  fBrakeForce: { label: 'Bremskraft', min: 0.01, max: 5 },
  fHandBrakeForce: { label: 'Handbremse', min: 0.01, max: 5 },
  fTractionCurveMax: { label: 'Grip (Kurve, max.)', min: 0.1, max: 5 },
  fTractionCurveMin: { label: 'Grip (Kurve, min.)', min: 0.1, max: 5 },
  fSteeringLock: { label: 'Lenkeinschlag (Grad)', min: 10, max: 75 },
  fMass: { label: 'Masse (kg)', min: 50, max: 50_000 },
  fSuspensionForce: { label: 'Federhärte', min: 0.1, max: 10 },
};

const weaponFactors = new Map<string, number>();
/** Modell-Hash (unsigned) → Feld → Wert */
const handling = new Map<number, Map<string, number>>();
const modelNames = new Map<number, string>();
/** HANDLING2: alle Fahrzeugmodelle des Servers (Tabelle vehicles) für die Suche im Panel, Name klein geschrieben */
let knownModels: { name: string; hash: number }[] = [];

const modelHash = (model: string) => GetHashKey(model) >>> 0;

/** Schadensfaktor einer Waffe (Name wie in WEAPON_NAMES) */
export function weaponFactor(name: string | undefined): number {
  const f = name === undefined ? undefined : weaponFactors.get(name);
  return f ?? DAMAGE_MULTIPLIER;
}

/** Werte für SetVehicleHandlingFloat (ohne Speedcap) */
export function handlingFor(modelHashValue: number): Record<string, number> | null {
  const m = handling.get(modelHashValue >>> 0);
  const out = m ? Object.fromEntries([...m].filter(([k]) => k !== SPEED_CAP_FIELD)) : {};
  return Object.keys(out).length > 0 ? out : null;
}

export const SPEED_CAP_FIELD = 'speedCap';
/** HANDLING2: Speedcap aus dem Balancing (km/h) oder null = Speedcap aus `vehicles` */
export function speedCapOverride(modelHashValue: number): number | null {
  return handling.get(modelHashValue >>> 0)?.get(SPEED_CAP_FIELD) ?? null;
}
/** Schickt dem Fahrer den wirksamen Speedcap (gesetzt von vehicles/index.ts, vermeidet einen Importkreis) */
let speedCapSender: ((p: IvPlayer, vehicleEntity: number) => void) | null = null;
export function setSpeedCapSender(fn: (p: IvPlayer, vehicleEntity: number) => void): void {
  speedCapSender = fn;
}

export async function loadBalance(q: Queryable): Promise<void> {
  weaponFactors.clear();
  handling.clear();
  modelNames.clear();
  for (const r of await q.query<{ weapon: string; damage_factor: number }>('SELECT `weapon`, `damage_factor` FROM `weapon_balance`')) {
    weaponFactors.set(String(r.weapon), Number(r.damage_factor));
  }
  for (const r of await q.query<{ model: string; field: string; value: number }>('SELECT `model`, `field`, `value` FROM `vehicle_handling`')) {
    if (!HANDLING_FIELDS[String(r.field)]) continue;
    const h = modelHash(String(r.model));
    modelNames.set(h, String(r.model));
    if (!handling.has(h)) handling.set(h, new Map());
    handling.get(h)!.set(String(r.field), Number(r.value));
  }
  const names = new Set<string>();
  try {
    for (const r of await q.query<{ name: string }>('SELECT DISTINCT LOWER(`vehicleName`) AS `name` FROM `vehicles` WHERE `vehicleName` IS NOT NULL')) {
      const n = String(r.name ?? '').trim();
      if (/^[a-z0-9_]{1,32}$/.test(n)) names.add(n);
    }
  } catch (e) {
    log.warn(`Fahrzeugliste für die Handling-Suche nicht lesbar: ${String(e)}`);
  }
  for (const n of modelNames.values()) names.add(n);
  knownModels = [...names].sort().map((name) => ({ name, hash: modelHash(name) }));
  log.info(`Balancing geladen (${weaponFactors.size} Waffen, ${handling.size} Fahrzeugmodelle angepasst, ${knownModels.length} Modelle durchsuchbar)`);
}

/* ---------- Ändern ---------- */

type Kind = 'weapon' | 'vehicle';
async function history(p: AdminActor, kind: Kind, target: string, field: string, before: number | null, after: number | null): Promise<void> {
  await db().execute('INSERT INTO `balance_history` (`kind`, `target`, `field`, `before_value`, `after_value`, `account_id`) VALUES (?, ?, ?, ?, ?, ?)', [
    kind,
    target,
    field,
    before,
    after,
    p.accountId,
  ]);
}

/** Waffenfaktor setzen (null = zurück auf Standard). Liefert Fehlertext oder null. */
export async function setWeaponFactor(who: IvPlayer | AdminActor, weapon: string, factor: number | null, record = true): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.weapons)) return 'Keine Berechtigung';
  const name = WEAPON_NAMES.find((w) => w.toLowerCase() === weapon.toLowerCase());
  if (!name) return 'Unbekannte Waffe';
  if (factor !== null && (!Number.isFinite(factor) || factor < WEAPON_FACTOR_RANGE.min || factor > WEAPON_FACTOR_RANGE.max)) return `Faktor ${WEAPON_FACTOR_RANGE.min}–${WEAPON_FACTOR_RANGE.max}`;
  const before = weaponFactors.get(name) ?? null;
  if (factor === null) {
    await db().execute('DELETE FROM `weapon_balance` WHERE `weapon` = ?', [name]);
    weaponFactors.delete(name);
  } else {
    await db().execute('INSERT INTO `weapon_balance` (`weapon`, `damage_factor`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `damage_factor` = VALUES(`damage_factor`)', [name, factor]);
    weaponFactors.set(name, factor);
  }
  if (record) await history(p, 'weapon', name, 'damage_factor', before, factor);
  logActor(p, 'Balancing', `${actorLabel(p)} hat den Schadensfaktor von ${name} von ${before ?? `Standard ${DAMAGE_MULTIPLIER}`} auf ${factor ?? `Standard ${DAMAGE_MULTIPLIER}`} gesetzt.`, true, {
    before: before ?? DAMAGE_MULTIPLIER,
    after: factor ?? DAMAGE_MULTIPLIER,
  });
  return null;
}

/** Handling-Feld setzen (null = Fahrzeug-Standard). Liefert Fehlertext oder null. */
export async function setHandling(who: IvPlayer | AdminActor, model: string, field: string, value: number | null, record = true): Promise<string | null> {
  const p = asActor(who);
  if (!canActor(p, R.vehicles)) return 'Keine Berechtigung';
  const name = model.trim().toLowerCase();
  if (!/^[a-z0-9_]{1,32}$/.test(name)) return 'Ungültiger Modellname';
  // Object.hasOwn: „constructor“, „__proto__“ u. ä. sind keine Felder (Audit 12.12.2026)
  const def = Object.hasOwn(HANDLING_FIELDS, field) ? HANDLING_FIELDS[field] : undefined;
  if (!def) return 'Unbekanntes Feld';
  if (value !== null && (!Number.isFinite(value) || value < def.min || value > def.max)) return `${def.label}: ${def.min}–${def.max}`;
  const h = modelHash(name);
  const before = handling.get(h)?.get(field) ?? null;
  if (value === null) {
    await db().execute('DELETE FROM `vehicle_handling` WHERE `model` = ? AND `field` = ?', [name, field]);
    handling.get(h)?.delete(field);
  } else {
    await db().execute('INSERT INTO `vehicle_handling` (`model`, `field`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)', [name, field, value]);
    if (!handling.has(h)) handling.set(h, new Map());
    handling.get(h)!.set(field, value);
    modelNames.set(h, name);
    if (!knownModels.some((m) => m.name === name)) knownModels = [...knownModels, { name, hash: h }].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (record) await history(p, 'vehicle', name, field, before, value);
  logActor(p, 'Balancing', `${actorLabel(p)} hat bei ${name} „${def.label}“ (${field}) von ${before ?? 'Standard'} auf ${value ?? 'Standard'} gesetzt.`, true, { before, after: value });
  pushToDrivers(h, field, value);
  return null;
}

/** Fahrer dieses Modells bekommen die Änderung sofort (null = Feld auf Fahrzeug-Standard zurück) */
function pushToDrivers(h: number, field: string, value: number | null): void {
  for (const c of characters.values()) {
    if (!c.online) continue;
    const ped = c.player.ped;
    const veh = GetVehiclePedIsIn(ped, false);
    if (!veh || GetPedInVehicleSeat(veh, -1) !== ped || GetEntityModel(veh) >>> 0 !== h) continue;
    if (field === SPEED_CAP_FIELD) speedCapSender?.(c.player, veh);
    else c.player.triggerEvent('iv:handling:apply', JSON.stringify({ [field]: value }));
  }
}

/** Beim Einsteigen als Fahrer (vehicles/index.ts onEnter) */
export function applyHandlingOnEnter(p: IvPlayer, vehicleEntity: number): void {
  const values = handlingFor(GetEntityModel(vehicleEntity));
  if (values) p.triggerEvent('iv:handling:apply', JSON.stringify(values));
}

/** Letzte Änderung zurücknehmen (aus balance_history) */
export async function undoLast(who: IvPlayer | AdminActor): Promise<string> {
  const p = asActor(who);
  // Audit 12.12.2026: nur Änderungen der Art, für die das Recht besteht (sonst blockierte eine fremde Art das Zurücknehmen)
  const kinds = [canActor(p, R.weapons) && 'weapon', canActor(p, R.vehicles) && 'vehicle'].filter((k): k is Kind => Boolean(k));
  if (kinds.length === 0) return 'Keine Berechtigung';
  const rows = await db().query<{ id: number; kind: Kind; target: string; field: string; before_value: number | null }>(
    `SELECT \`id\`, \`kind\`, \`target\`, \`field\`, \`before_value\` FROM \`balance_history\` WHERE \`undone\` = 0 AND \`kind\` IN (${kinds.map(() => '?').join(', ')}) ORDER BY \`id\` DESC LIMIT 1`,
    kinds,
  );
  const h = rows[0];
  if (!h) return 'Keine Änderung zum Zurücknehmen.';
  const before = h.before_value === null ? null : Number(h.before_value);
  const error = h.kind === 'weapon' ? await setWeaponFactor(p, h.target, before, false) : await setHandling(p, h.target, h.field, before, false);
  if (error) return error;
  await db().execute('UPDATE `balance_history` SET `undone` = 1 WHERE `id` = ?', [h.id]);
  return `Zurückgenommen: ${h.target} ${h.field} → ${before ?? 'Standard'}`;
}

/* ---------- Panel ---------- */

export function panelData(): string {
  return JSON.stringify({
    defaultFactor: DAMAGE_MULTIPLIER,
    factorRange: WEAPON_FACTOR_RANGE,
    weapons: WEAPON_NAMES.filter((w) => w !== 'Unarmed' && w !== 'Parachute').map((w) => ({ name: w, factor: weaponFactors.get(w) ?? null })),
    fields: Object.entries(HANDLING_FIELDS).map(([key, d]) => ({ key, ...d })),
    vehicles: [...handling].filter(([, m]) => m.size > 0).map(([h, m]) => ({ model: modelNames.get(h) ?? String(h), values: Object.fromEntries(m) })).sort((a, b) => a.model.localeCompare(b.model)),
    models: knownModels,
  });
}

// Audit 12.12.2026: Paneldaten nur an Berechtigte (Fehlversuche ohne Recht bekamen die Daten trotzdem)
const refresh = (p: IvPlayer) => can(p, R.open) && p.triggerEvent('balance_setData', panelData());
const answer = async (p: IvPlayer, error: string | null) => {
  if (error) notify(p, 'red', 'Balancing', error);
  else notify(p, 'green', 'Balancing', 'Gespeichert – wirkt sofort.');
  refresh(p);
};
const optionalNumber = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

export function registerBalance(): void {
  command('/balance', ({ p }) => {
    if (!can(p, R.open)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    p.triggerEvent('window_show', BALANCE_WINDOW, panelData());
  });
  command('/balanceundo', async ({ p }) => {
    if (!can(p, R.weapons) && !can(p, R.vehicles)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    notify(p, 'yellow', 'Balancing', await undoLast(p));
  });
  // Leerer Wert = zurück auf Standard
  onClient('balance_setWeapon', [arg.str(32, 1), arg.str(16)] as const, async (p, weapon, value) => answer(p, await setWeaponFactor(p, weapon, optionalNumber(value))));
  onClient('balance_setHandling', [arg.str(32, 1), arg.str(40, 1), arg.str(16)] as const, async (p, model, field, value) => answer(p, await setHandling(p, model, field, optionalNumber(value))));
  onClient('balance_undo', [], async (p) => {
    if (!can(p, R.weapons) && !can(p, R.vehicles)) return;
    notify(p, 'yellow', 'Balancing', await undoLast(p));
    refresh(p);
  });
}
