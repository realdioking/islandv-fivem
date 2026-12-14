import { businessBankTransaction } from '../business/bank';
import { trackAchievementById } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { SECONDS_MS, tunedSetting } from '../core/tuning';
import { creditBank } from '../economy/bank-credit';
import { requestPayment } from '../economy/payment';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { arg } from '../../shared/validation';
import { distance3, roundMoney } from '../../shared/math';
import { canLockOutside, canUseInside } from './access';
import { allStations } from './fuel';
import {
  formatDollars,
  formatKm,
  fuelFactor,
  hudText,
  KIND_LABEL,
  kindsFor,
  type KindStatus,
  type MaintenanceKind,
  type MaintenanceState,
  splitPayment,
  statusLine,
  statusOf,
} from './maintenance-core';
import { tuningStores } from './tuning';
import { onVehicleRemoved, vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';

/**
 * MAINT Fahrzeugwartung „light“ (13.12.2026, Betreiberwunsch „Ölwechsel und Reifen, beides rein, ohne harte Strafe“).
 * Spezifikation: docs/specs/MAINT-fahrzeugwartung.md. Reine Logik: maintenance-core.ts.
 *
 * - Laufleistung: der vorhandene, serverseitig gemessene Kilometerstand (IvVehicle.km, vehicles/index.ts driveStep).
 *   Gespeichert wird nur der Kilometerstand der letzten Wartung je Fahrzeug (Tabelle vehicle_maintenance, V075).
 * - Überfällig: Hinweis (Fahrzeug-HUD + einmalige Meldung beim Fahren) und leichter Mehrverbrauch (Einstellung, 0 = aus).
 *   Nie Motorschaden, nie Stillstand, keine Geschwindigkeits-/Grip-Minderung.
 * - Wartung: (a) Mechaniker (Job 3 oder Mitglied einer Firma mit Tuning-Werkstatt) am Fahrzeug, Fortschrittsbalken,
 *   danach zahlt der Halter über die Zahlungsauswahl; Anteil an Mechaniker und Firma, Rest Material.
 *   (b) Selbstbedienung an Tankstellen und Werkstätten zum höheren Preis – niemand hängt ohne Mechaniker fest.
 * - Anzeige: X-Menü „Wartung“ (außen und im Fahrzeug), Fahrzeug-Info, HUD.
 *
 * Sicherheit: Aktionen nur über vom Server freigegebene Menü-Events (expectCallback) mit Menüsitzung; Fahrzeug,
 * Entfernung, Dimension, Motor, Berechtigung und Halter werden beim Start UND nach dem Fortschrittsbalken geprüft;
 * angewendet wird erst nach erfolgreicher Zahlung (schlägt das Speichern fehl, erstattet economy/payment.ts).
 */
const log = createLogger('maintenance');
const CATEGORY = 'Fahrzeugwartung';

/* ---------- Einstellungen (live über /settings) ---------- */
const S_ENABLED = defineSetting({ key: 'maintenance.enabled', label: 'Fahrzeugwartung aktiv', category: CATEGORY, type: 'bool', default: true, hint: 'Aus: keine Hinweise, kein Mehrverbrauch, Menü zeigt nur den Kilometerstand' });
const S_OIL_INTERVAL = defineSetting({ key: 'maintenance.oilIntervalKm', label: 'Ölwechsel fällig alle (km)', category: CATEGORY, type: 'int', default: 2000, min: 50, max: 1_000_000 });
const S_TYRES_INTERVAL = defineSetting({ key: 'maintenance.tyresIntervalKm', label: 'Reifenwechsel fällig alle (km)', category: CATEGORY, type: 'int', default: 5000, min: 50, max: 1_000_000 });
const S_OIL_FUEL = defineSetting({ key: 'maintenance.oilOverdueFuelPercent', label: 'Mehrverbrauch bei überfälligem Ölwechsel (%)', category: CATEGORY, type: 'int', default: 10, min: 0, max: 50, hint: '0 = kein Mehrverbrauch (nur Hinweis)' });
const S_TYRES_FUEL = defineSetting({ key: 'maintenance.tyresOverdueFuelPercent', label: 'Mehrverbrauch bei überfälligen Reifen (%)', category: CATEGORY, type: 'int', default: 5, min: 0, max: 50, hint: '0 = kein Mehrverbrauch (nur Hinweis)' });
const S_PRICE = {
  mechanic: {
    oil: defineSetting({ key: 'maintenance.mechanicOilPrice', label: 'Mechaniker: Preis Ölwechsel ($)', category: CATEGORY, type: 'int', default: 300, min: 0, max: 1_000_000 }),
    tyres: defineSetting({ key: 'maintenance.mechanicTyresPrice', label: 'Mechaniker: Preis Reifenwechsel ($)', category: CATEGORY, type: 'int', default: 800, min: 0, max: 1_000_000 }),
  },
  self: {
    oil: defineSetting({ key: 'maintenance.selfOilPrice', label: 'Selbstbedienung: Preis Ölwechsel ($)', category: CATEGORY, type: 'int', default: 600, min: 0, max: 1_000_000, hint: 'An Tankstellen und Werkstätten; sollte über dem Mechanikerpreis liegen' }),
    tyres: defineSetting({ key: 'maintenance.selfTyresPrice', label: 'Selbstbedienung: Preis Reifenwechsel ($)', category: CATEGORY, type: 'int', default: 1500, min: 0, max: 1_000_000, hint: 'An Tankstellen und Werkstätten; sollte über dem Mechanikerpreis liegen' }),
  },
} as const;
const S_MECH_SHARE = defineSetting({ key: 'maintenance.mechanicSharePercent', label: 'Mechaniker-Auftrag: Anteil Mechaniker (%)', category: CATEGORY, type: 'int', default: 40, min: 0, max: 100, hint: 'Ohne Firma erhält der Mechaniker auch den Firmenanteil; Rest = Material' });
const S_BIZ_SHARE = defineSetting({ key: 'maintenance.businessSharePercent', label: 'Mechaniker-Auftrag: Anteil Firma des Mechanikers (%)', category: CATEGORY, type: 'int', default: 30, min: 0, max: 100, hint: 'Wird gekürzt, wenn Mechaniker + Firma über 100 % liegen' });
const S_SELF_RANGE = defineSetting({ key: 'maintenance.selfServiceRange', label: 'Selbstbedienung: Entfernung Fahrzeug ↔ Tankstelle/Werkstatt (m)', category: CATEGORY, type: 'int', default: 30, min: 5, max: 200 });
const T_WORK = {
  mechanic: {
    oil: tunedSetting('maintenance.mechanicOilSeconds', 'Mechaniker: Dauer Ölwechsel (ms)', CATEGORY, SECONDS_MS, 20_000, 3_000, { min: 1, max: 600 }),
    tyres: tunedSetting('maintenance.mechanicTyresSeconds', 'Mechaniker: Dauer Reifenwechsel (ms)', CATEGORY, SECONDS_MS, 30_000, 3_000, { min: 1, max: 600 }),
  },
  self: {
    oil: tunedSetting('maintenance.selfOilSeconds', 'Selbstbedienung: Dauer Ölwechsel (ms)', CATEGORY, SECONDS_MS, 30_000, 3_000, { min: 1, max: 600 }),
    tyres: tunedSetting('maintenance.selfTyresSeconds', 'Selbstbedienung: Dauer Reifenwechsel (ms)', CATEGORY, SECONDS_MS, 45_000, 3_000, { min: 1, max: 600 }),
  },
} as const;

/** X-Menü: Fahrzeug in Blickreichweite (wie vehicles/menu.ts MENU_RANGE) */
const MENU_RANGE = 15;
/** Arbeiten am Fahrzeug: zu Fuß höchstens so weit entfernt (Start und Abschluss, Abschluss mit Spielraum) */
const WORK_RANGE = 4;
const WORK_RANGE_DONE = WORK_RANGE + 2;
/** Halter muss beim Mechaniker-Auftrag in dieser Nähe zum Fahrzeug sein */
const PAYER_RANGE = 15;
const MENU_TTL = 5 * 60_000;
const HINT_TICK_MS = 10_000;
const HEADER = 'Wartung';
const MECHANIC_JOB = 3;
const ANIM = { dict: 'amb@code_human_train_driver@base', anim: 'base', flag: 49 } as const;

export type ServiceMode = 'mechanic' | 'self';
const intervals = (): Record<MaintenanceKind, number> => ({ oil: S_OIL_INTERVAL.get(), tyres: S_TYRES_INTERVAL.get() });
const fuelPercents = (): Record<MaintenanceKind, number> => ({ oil: S_OIL_FUEL.get(), tyres: S_TYRES_FUEL.get() });
export const servicePrice = (mode: ServiceMode, kind: MaintenanceKind): number => roundMoney(S_PRICE[mode][kind].get());
export const workMs = (mode: ServiceMode, kind: MaintenanceKind): number => T_WORK[mode][kind]();

/* ---------- Zustand je Fahrzeug (Speicher, nachgeladen bei Bedarf) ---------- */
const states = new Map<number, MaintenanceState>();
const loading = new Map<number, Promise<MaintenanceState | null>>();

/** Für Tests */
export function clearMaintenance(): void {
  states.clear();
  loading.clear();
  sessions.clear();
  busy.clear();
  hinted.clear();
}
export const maintenanceStateOf = (vehId: number): MaintenanceState | undefined => states.get(vehId);

/**
 * Zustand laden; fehlt die Zeile (neues Fahrzeug, nach V075 gekauft), wird sie mit dem aktuellen Kilometerstand
 * angelegt – neue Fahrzeuge sind damit nie sofort überfällig. Parallelaufrufe teilen sich eine Abfrage.
 */
export function ensureLoaded(v: IvVehicle): Promise<MaintenanceState | null> {
  const known = states.get(v.id);
  if (known) return Promise.resolve(known);
  const running = loading.get(v.id);
  if (running) return running;
  const id = v.id;
  const p = (async (): Promise<MaintenanceState | null> => {
    try {
      const [row] = await db().query<{ oil_km: number; tyres_km: number }>('SELECT `oil_km`, `tyres_km` FROM `vehicle_maintenance` WHERE `vehicle_id` = ?', [id]);
      let st: MaintenanceState;
      if (row) st = { oilKm: Number(row.oil_km) || 0, tyresKm: Number(row.tyres_km) || 0 };
      else {
        const km = Math.round(v.km * 1000) / 1000;
        await db().execute('INSERT IGNORE INTO `vehicle_maintenance` (`vehicle_id`, `oil_km`, `tyres_km`) VALUES (?, ?, ?)', [id, km, km]);
        st = { oilKm: km, tyresKm: km };
      }
      // Ein in der Zwischenzeit gespeicherter Wartungsstand hat Vorrang
      const now = states.get(id) ?? st;
      states.set(id, now);
      return now;
    } catch (e) {
      log.error(`Wartungsstand Fahrzeug ${id} laden`, e);
      return null;
    } finally {
      loading.delete(id);
    }
  })();
  loading.set(id, p);
  return p;
}

/** Status je Wartungsart; undefined, solange nicht geladen (lädt dann im Hintergrund nach) */
export function statusFor(v: IvVehicle): KindStatus[] | undefined {
  const kinds = kindsFor(v);
  if (kinds.length === 0) return [];
  const st = states.get(v.id);
  if (!st) {
    void ensureLoaded(v);
    return undefined;
  }
  return statusOf(v.km, st, kinds, intervals());
}

/**
 * Verbrauchsfaktor für vehicles/index.ts driveStep (1 = normal). Synchron und billig: ohne geladenen Zustand oder bei
 * ausgeschalteter Wartung 1.
 */
export function maintenanceFuelFactor(v: IvVehicle): number {
  if (!S_ENABLED.get()) return 1;
  const s = statusFor(v);
  return s ? fuelFactor(s, fuelPercents()) : 1;
}

/** HUD-Kurztext (vehicleGui_setVehicleData.service): '' = nichts fällig */
export function maintenanceHud(v: IvVehicle): string {
  if (!S_ENABLED.get()) return '';
  const s = statusFor(v);
  return s ? hudText(s) : '';
}

/** Zusatz für die Fahrzeug-Info (X-Menü „Info“) */
export function maintenanceInfo(v: IvVehicle): string {
  const km = `Kilometerstand: ${formatKm(v.km)}`;
  if (!S_ENABLED.get()) return km;
  const s = statusFor(v);
  if (!s || s.length === 0) return km;
  const due = s.filter((x) => x.overdue).map((x) => KIND_LABEL[x.kind]);
  return `${km} · Wartung: ${due.length ? `${due.join(' und ')} überfällig` : 'in Ordnung'}`;
}

/* ---------- Hilfen ---------- */
const sameDimension = (p: IvPlayer, v: IvVehicle) => p.dimension === GetEntityRoutingBucket(v.entity);
const onFoot = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) === 0;
const hasAccess = (c: Character, v: IvVehicle) => canLockOutside(c, v) || canUseInside(c, v) !== null;

/** Mechaniker: Job Mechaniker oder Mitglied einer Firma, der eine Tuning-Werkstatt gehört */
export function isMechanic(c: Character): boolean {
  if (c.jobId === MECHANIC_JOB) return true;
  if (c.businessId <= 0) return false;
  for (const s of tuningStores()) if (s.businessOwnerId === c.businessId) return true;
  return false;
}

/** Fahrzeug steht an einer Tankstelle oder Werkstatt (Selbstbedienung) */
export function atServicePoint(pos: Vec3): boolean {
  const range = S_SELF_RANGE.get();
  for (const s of allStations()) if (distance3(pos, s) <= range) return true;
  for (const s of tuningStores()) {
    if (distance3(pos, s) <= range) return true;
    if (s.positions.some((x) => distance3(pos, x) <= range)) return true;
  }
  return false;
}

/** Halter für einen Mechaniker-Auftrag: Eigentümer vor anderen Berechtigten, der Mechaniker selbst nur als letzte Wahl */
export function findPayer(mechanic: Character, v: IvVehicle): Character | undefined {
  const pos = v.position();
  const bucket = GetEntityRoutingBucket(v.entity);
  let best: Character | undefined;
  let bestScore = Infinity;
  for (const c of characters.values()) {
    if (!c.loaded || c.dead || c.player.dimension !== bucket) continue;
    const d = c.player.distanceTo(pos);
    if (d > PAYER_RANGE || !hasAccess(c, v)) continue;
    // Eigentümer zuerst, dann andere Berechtigte nach Entfernung, der Mechaniker zuletzt
    const score = (c.characterId === v.ownerCharacterId ? 0 : c === mechanic ? 2000 : 1000) + d;
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

const canAfford = (c: Character, price: number) => c.moneyHand >= price || c.moneyBank >= price;

/* ---------- Menü (NativeUI, Aktionen nur über freigegebene Events) ---------- */
const ACTION_EVENTS = {
  mechanic: { oil: 'maintenance_order_oil', tyres: 'maintenance_order_tyres' },
  self: { oil: 'maintenance_self_oil', tyres: 'maintenance_self_tyres' },
} as const;
interface MenuSession {
  vehId: number;
  expires: number;
}
const sessions = new Map<number, MenuSession>();
/** Fahrzeuge mit laufender Arbeit (kein zweiter Fortschrittsbalken am selben Fahrzeug) */
const busy = new Set<number>();

function nearVehicle(p: IvPlayer, vehId: number, range: number): IvVehicle | undefined {
  const v = vehicleById(vehId);
  if (!v || !v.exists() || !sameDimension(p, v)) return undefined;
  return p.distanceTo(v.position()) <= range ? v : undefined;
}

function statusText(v: IvVehicle, s: readonly KindStatus[]): string {
  const lines = [`${v.displayName}: Kilometerstand ${formatKm(v.km)}`];
  if (!S_ENABLED.get()) return lines[0]!;
  if (s.length === 0) return `${lines[0]} · Dieses Fahrzeug braucht keine Wartung.`;
  for (const x of s) lines.push(statusLine(x));
  return lines.join(' · ');
}

/** X-Menü „Wartung“ am Fahrzeug (außen): Status, je nach Lage Mechaniker-Auftrag und/oder Selbstbedienung */
export async function openMaintenanceMenu(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const v = nearVehicle(p, vehId, MENU_RANGE);
  if (!v) return;
  const st = await ensureLoaded(v);
  if (!st) return notify(p, 'red', HEADER, 'Der Wartungsstand kann gerade nicht gelesen werden. Versuche es später erneut.');
  const s = statusOf(v.km, st, kindsFor(v), intervals());
  notify(p, 'yellow', HEADER, statusText(v, s), 20);
  if (!S_ENABLED.get() || s.length === 0) return;
  const options: { id: number; title: string; description: string; function: string }[] = [];
  const add = (mode: ServiceMode, kind: MaintenanceKind, title: string, description: string) => {
    options.push({ id: options.length + 1, title, description, function: ACTION_EVENTS[mode][kind] });
    expectCallback(p, ACTION_EVENTS[mode][kind], MENU_TTL);
  };
  const due = (kind: MaintenanceKind) => {
    const x = s.find((k) => k.kind === kind)!;
    return x.overdue ? 'überfällig' : `fällig in ${formatKm(x.dueIn)}`;
  };
  if (isMechanic(c)) {
    for (const x of s) add('mechanic', x.kind, `${KIND_LABEL[x.kind]} durchführen (Auftrag)`, `${due(x.kind)} · Preis ${formatDollars(servicePrice('mechanic', x.kind))}, zahlt der Fahrzeughalter`);
  }
  if (hasAccess(c, v) && atServicePoint(v.position())) {
    for (const x of s) add('self', x.kind, `${KIND_LABEL[x.kind]} Selbstbedienung`, `${due(x.kind)} · Preis ${formatDollars(servicePrice('self', x.kind))}, bar oder mit Karte`);
  }
  if (options.length === 0) {
    notify(p, 'yellow', HEADER, 'Wartung: bei einem Mechaniker oder selbst an einer Tankstelle bzw. Werkstatt.');
    return;
  }
  sessions.set(c.accountId, { vehId: v.id, expires: Date.now() + MENU_TTL });
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({ windowTitle: 'Fahrzeugwartung', options: [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }, ...options] }));
}

/** X-Menü „Wartung“ im Fahrzeug: nur Status (Arbeiten geht zu Fuß am Fahrzeug) */
export async function showMaintenanceInside(p: IvPlayer): Promise<void> {
  const ent = GetVehiclePedIsIn(p.ped, false);
  const v = ent ? vehicleByEntity(ent) : undefined;
  if (!v) return;
  const st = await ensureLoaded(v);
  if (!st) return notify(p, 'red', HEADER, 'Der Wartungsstand kann gerade nicht gelesen werden. Versuche es später erneut.');
  notify(p, 'yellow', HEADER, statusText(v, statusOf(v.km, st, kindsFor(v), intervals())), 20);
}

/* ---------- Durchführen ---------- */
/** Gemeinsame Startprüfung; liefert das Fahrzeug oder meldet den Grund */
function checkWork(p: IvPlayer, c: Character, kind: MaintenanceKind, range: number): IvVehicle | undefined {
  const s = sessions.get(c.accountId);
  if (!s || s.expires < Date.now()) return undefined;
  const v = vehicleById(s.vehId);
  if (!v || !v.exists() || !sameDimension(p, v) || p.distanceTo(v.position()) > range) {
    notify(p, 'red', HEADER, 'Du musst direkt am Fahrzeug stehen!');
    return undefined;
  }
  if (!onFoot(p)) {
    notify(p, 'red', HEADER, 'Steig zuerst aus dem Fahrzeug aus!');
    return undefined;
  }
  if (v.engine) {
    notify(p, 'red', HEADER, 'Der Motor muss ausgeschaltet sein!');
    return undefined;
  }
  if (!kindsFor(v).includes(kind)) {
    notify(p, 'red', HEADER, `${KIND_LABEL[kind]} ist bei diesem Fahrzeug nicht möglich!`);
    return undefined;
  }
  return v;
}

/** Nach dem Fortschrittsbalken: steht alles noch? */
const stillValid = (p: IvPlayer, v: IvVehicle) => v.exists() && vehicleById(v.id) === v && sameDimension(p, v) && onFoot(p) && !v.engine && p.distanceTo(v.position()) <= WORK_RANGE_DONE;

function runWork(p: IvPlayer, c: Character, v: IvVehicle, mode: ServiceMode, kind: MaintenanceKind, done: () => void | Promise<void>): void {
  busy.add(v.id);
  const finish = () => {
    busy.delete(v.id);
    c.itemUse = false;
    p.triggerEvent('progress_visible', false);
  };
  startTimedUse(c, 0, {
    ...ANIM,
    ms: workMs(mode, kind),
    freeze: true,
    done: async () => {
      finish();
      if (!stillValid(p, v)) return notify(p, 'red', HEADER, `${KIND_LABEL[kind]} abgebrochen – Fahrzeug weg, Motor an oder zu weit entfernt.`);
      await done();
    },
    onCancel: () => {
      finish();
      notify(p, 'red', HEADER, `${KIND_LABEL[kind]} abgebrochen.`);
    },
  });
}

/** Wartung speichern (nach erfolgreicher Zahlung): Zustand + Protokoll in einer Transaktion */
export async function applyMaintenance(
  v: IvVehicle,
  kind: MaintenanceKind,
  entry: { mode: ServiceMode; price: number; payerCharacterId: number; mechanicCharacterId: number | null; businessId: number | null },
): Promise<MaintenanceState> {
  const st = (await ensureLoaded(v)) ?? undefined;
  if (!st) throw new Error(`Wartungsstand Fahrzeug ${v.id} nicht lesbar`);
  const km = Math.round(v.km * 1000) / 1000;
  const col = kind === 'oil' ? 'oil' : 'tyres';
  await db().transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO \`vehicle_maintenance\` (\`vehicle_id\`, \`oil_km\`, \`tyres_km\`, \`${col}_at\`) VALUES (?, ?, ?, NOW()) ` +
        `ON DUPLICATE KEY UPDATE \`${col}_km\` = VALUES(\`${col}_km\`), \`${col}_at\` = NOW()`,
      [v.id, kind === 'oil' ? km : st.oilKm, kind === 'tyres' ? km : st.tyresKm],
    );
    await tx.execute(
      'INSERT INTO `log_vehicle_maintenance` (`vehicle_id`, `kind`, `mode`, `km`, `price`, `payer_character_id`, `mechanic_character_id`, `business_id`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [v.id, kind, entry.mode, km, entry.price, entry.payerCharacterId, entry.mechanicCharacterId, entry.businessId],
    );
  });
  const next: MaintenanceState = kind === 'oil' ? { ...st, oilKm: km } : { ...st, tyresKm: km };
  states.set(v.id, next);
  hinted.delete(v.id);
  return next;
}

const nextText = (v: IvVehicle, kind: MaintenanceKind) => `nächster ${KIND_LABEL[kind]} bei ${formatKm(v.km + intervals()[kind])}`;

/** Mechaniker-Auftrag: Arbeit, dann zahlt der Halter; Anteil an Mechaniker/Firma */
export function startMechanicOrder(p: IvPlayer, c: Character, kind: MaintenanceKind): void {
  if (!S_ENABLED.get()) return;
  if (!isMechanic(c)) return notify(p, 'red', HEADER, 'Nur Mechaniker können Wartungsaufträge ausführen!');
  const v = checkWork(p, c, kind, WORK_RANGE);
  if (!v) return;
  if (busy.has(v.id)) return notify(p, 'red', HEADER, 'An diesem Fahrzeug wird bereits gearbeitet!');
  const price = servicePrice('mechanic', kind);
  const payer = findPayer(c, v);
  if (!payer) return notify(p, 'red', HEADER, 'Der Fahrzeughalter (Eigentümer oder Schlüsselinhaber) muss in der Nähe sein!');
  if (!canAfford(payer, price)) {
    notify(p, 'red', HEADER, 'Der Fahrzeughalter hat nicht genug Geld für den Auftrag!');
    if (payer !== c) notify(payer.player, 'red', HEADER, `Du hast nicht genug Geld für den ${KIND_LABEL[kind]} (${formatDollars(price)}).`);
    return;
  }
  if (!canStartUse(c)) return;
  sessions.delete(c.accountId);
  if (payer !== c) notify(payer.player, 'yellow', HEADER, `${c.fullName} führt an deinem Fahrzeug einen ${KIND_LABEL[kind]} durch (${formatDollars(price)}).`);
  runWork(p, c, v, 'mechanic', kind, () => {
    if (characters.get(payer.accountId) !== payer || !payer.loaded || payer.player.distanceTo(v.position()) > PAYER_RANGE || payer.player.dimension !== p.dimension) {
      return notify(p, 'red', HEADER, 'Der Fahrzeughalter ist nicht mehr in der Nähe – keine Zahlung.');
    }
    notify(p, 'yellow', HEADER, 'Arbeit erledigt – warte auf die Zahlung des Fahrzeughalters.');
    const mechanicAccount = c.accountId;
    // Firma beim Auftragsstart festhalten: Firmenanteil wird auch gebucht, wenn der Mechaniker vor der Zahlung geht
    const bizId = c.businessId > 0 ? c.businessId : null;
    requestPayment(
      payer,
      HEADER,
      `${KIND_LABEL[kind]} (Mechaniker)`,
      price,
      async (pc) => {
        const mech = characters.get(mechanicAccount);
        await applyMaintenance(v, kind, { mode: 'mechanic', price, payerCharacterId: pc.characterId, mechanicCharacterId: c.characterId, businessId: bizId });
        const split = splitPayment(price, S_MECH_SHARE.get(), S_BIZ_SHARE.get(), bizId !== null);
        if (mech && mech.loaded && mech.characterId === c.characterId) {
          if (split.mechanic > 0) mech.bankTransaction(`Wartung: ${KIND_LABEL[kind]}`, split.mechanic);
          notify(mech.player, 'green', HEADER, `${KIND_LABEL[kind]} bezahlt – dein Anteil: ${formatDollars(split.mechanic)}${bizId ? `, Firma: ${formatDollars(split.business)}` : ''}.`);
        } else if (split.mechanic > 0) {
          // Gesamtprüfung 13.12.2026: Mechaniker offline/Charakter gewechselt – Anteil verfiel bisher. Jetzt Gutschrift aufs
          // Bankkonto des Charakters in der DB (economy/bank-credit.ts, wie Auftragsbrett) mit log_money.
          await creditBank(c.characterId, split.mechanic, `Wartung: ${KIND_LABEL[kind]}`)
            .then((ok) => {
              if (ok) log.info(`Wartung Fahrzeug ${v.id}: Mechaniker ${c.characterId} offline – Anteil ${split.mechanic} $ aufs Bankkonto gebucht`);
            })
            .catch((e) => log.error(`Wartung Fahrzeug ${v.id}: Mechaniker-Anteil ${split.mechanic} $ für Charakter ${c.characterId} nicht gebucht`, e));
        }
        if (bizId && split.business > 0) await businessBankTransaction(bizId, `Wartung: ${KIND_LABEL[kind]}`, split.business, c.characterId).catch((e) => log.error(`Firmenanteil Wartung ${v.id}`, e));
        notify(pc.player, 'green', HEADER, `${KIND_LABEL[kind]} erledigt – ${nextText(v, kind)}.`);
        // Erfolge (ACH): bezahlte Wartung an einem fremden Fahrzeug (Mechaniker darf inzwischen offline sein)
        if (pc.characterId !== c.characterId) void trackAchievementById(c.characterId, 'maintenanceJobs');
      },
      (_pc, reason) => {
        const mech = characters.get(mechanicAccount);
        if (mech && reason !== 'failed') notify(mech.player, 'red', HEADER, `Der Fahrzeughalter hat den ${KIND_LABEL[kind]} nicht bezahlt.`);
      },
    );
  });
}

/** Selbstbedienung an Tankstelle/Werkstatt: Arbeit, dann Zahlung (Geld verlässt den Kreislauf) */
export function startSelfService(p: IvPlayer, c: Character, kind: MaintenanceKind): void {
  if (!S_ENABLED.get()) return;
  const v = checkWork(p, c, kind, WORK_RANGE);
  if (!v) return;
  if (!hasAccess(c, v)) return notify(p, 'red', HEADER, 'Du hast keinen Schlüssel für dieses Fahrzeug!');
  if (!atServicePoint(v.position())) return notify(p, 'red', HEADER, 'Selbstbedienung nur an Tankstellen und Werkstätten!');
  if (busy.has(v.id)) return notify(p, 'red', HEADER, 'An diesem Fahrzeug wird bereits gearbeitet!');
  const price = servicePrice('self', kind);
  if (!canAfford(c, price)) return notify(p, 'red', HEADER, `Du hast nicht genug Geld (${formatDollars(price)})!`);
  if (!canStartUse(c)) return;
  sessions.delete(c.accountId);
  runWork(p, c, v, 'self', kind, () => {
    if (!atServicePoint(v.position())) return notify(p, 'red', HEADER, 'Das Fahrzeug steht nicht mehr an der Tankstelle/Werkstatt.');
    requestPayment(c, HEADER, `${KIND_LABEL[kind]} (Selbstbedienung)`, price, async (pc) => {
      await applyMaintenance(v, kind, { mode: 'self', price, payerCharacterId: pc.characterId, mechanicCharacterId: null, businessId: null });
      notify(pc.player, 'green', HEADER, `${KIND_LABEL[kind]} erledigt – ${nextText(v, kind)}.`);
    });
  });
}

/* ---------- Hinweise beim Fahren ---------- */
/** Fahrzeug → zuletzt gemeldeter Stand je Fahrer („Konto:Status“), damit jeder Stand nur einmal gemeldet wird */
const hinted = new Map<number, Set<string>>();
export function hintTick(): void {
  if (!S_ENABLED.get()) return;
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    const ent = GetVehiclePedIsIn(c.player.ped, false);
    if (!ent || GetPedInVehicleSeat(ent, -1) !== c.player.ped) continue;
    const v = vehicleByEntity(ent);
    if (!v) continue;
    const s = statusFor(v);
    if (!s) continue;
    const text = hudText(s);
    if (!text) continue;
    const key = `${c.accountId}:${text}`;
    const seen = hinted.get(v.id) ?? new Set<string>();
    if (seen.has(key)) continue;
    seen.add(key);
    hinted.set(v.id, seen);
    const due = s.filter((x) => x.overdue).map((x) => KIND_LABEL[x.kind]).join(' und ');
    notify(c.player, 'yellow', HEADER, `${due} überfällig – das Fahrzeug verbraucht etwas mehr. Ein Mechaniker oder die Selbstbedienung an Tankstellen/Werkstätten hilft (X → Wartung).`, 12);
  }
}

/* ---------- Registrierung ---------- */
export function registerVehicleMaintenance(): void {
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void | Promise<void>) => async (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) await fn(p, c, ...a);
  };
  onClient('menu_veh_maintenance', [arg.int()] as const, withChar(openMaintenanceMenu));
  onClient('menu_in_veh_maintenance', [], (p) => showMaintenanceInside(p));
  for (const kind of ['oil', 'tyres'] as const) {
    onClient(ACTION_EVENTS.mechanic[kind], [], withChar((p, c) => startMechanicOrder(p, c, kind)), { requireExpectation: true });
    onClient(ACTION_EVENTS.self[kind], [], withChar((p, c) => startSelfService(p, c, kind)), { requireExpectation: true });
  }
  every('vehicleMaintenanceHints', HINT_TICK_MS, hintTick);
  onVehicleRemoved((v) => {
    states.delete(v.id);
    hinted.delete(v.id);
    busy.delete(v.id);
  });
  hooks.playerLeaving.add('vehicleMaintenance', async (p) => {
    const c = characterOf(p);
    if (c) sessions.delete(c.accountId);
  });
}
