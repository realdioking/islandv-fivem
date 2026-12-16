import { command } from '../../chat/registry';
import { db, type Queryable } from '../../core/db';
import { emitTo, expectCallback, onClient } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import type { IvPlayer } from '../../core/player';
import { can, defineRights } from '../../core/rights';
import { defineSetting } from '../../core/server-settings';
import { arg } from '../../../shared/validation';
import { dealerById, loadOffers } from '../../vehicles/dealer';
import { addExtraBike, BIKE_CLASSES } from '../../vehicles/model-type';
import { logAdmin } from '../log';

/**
 * ADDVEH (Betreiber 16.12.2026: „Admin-Befehl zum Eintragen neuer Fahrzeuge“, eigene Fahrzeuge aus [assets],
 * docs/ASSETS.md). Ersetzt das Eintragen per SQL.
 *
 *   /addvehicle <Spawnname> <Preis> [Anzeigename …]
 *     Der Client des Admins prüft, ob das Modell im Spiel existiert (IsModelInCdimage/IsModelAVehicle), und liefert
 *     Fahrzeugklasse, Elektroantrieb und Hersteller-/Modellbezeichnung. Daraus setzt der Server:
 *       vehicleType   0 Auto/Motorrad, 1 LKW (Klassen 10 Industrie, 20 Gewerbe), 2 Boot (14), 3 Heli (15), 4 Flugzeug (16)
 *       fuelType      0 Elektro, 1 Diesel (LKW), 2 Benzin, 3 Kerosin (Heli/Flugzeug)
 *       fuelMax, fuelKm, maxWeight   Median der aktiven Bestandsmodelle gleicher Art (passt zur bestehenden Wirtschaft),
 *                                    ohne Bestand feste Rückfallwerte
 *       vehiclePayment  Preis ÷ vehicles.addPaymentDivisor (Bestand: 200.000 → 20, also ÷ 10.000)
 *       vehicleHash     joaat des Spawnnamens wie im Bestand („0x…“, Großbuchstaben)
 *       modelClass      GTA-Klasse (V111) – Motorräder/Fahrräder werden damit als Zweirad erzeugt
 *     Danach sofort nutzbar (Gutscheine, /sfv, Autohaus); nichts am Bestand wird geändert.
 *
 *   /addvehicleshop <Spawnname|Fahrzeug-ID> <Autohaus-ID> [Bestand]
 *     Nimmt das Modell in den Rotations-Pool eines Autohauses auf (vehicleshop_vehicles_rotation; Bestand -1 =
 *     unbegrenzt, sonst Höchstzahl verkaufter Fahrzeuge wie im Bestand). Händler ohne Rotation zeigen es sofort, alle
 *     anderen ab der nächsten Rotation (oder /refreshveh).
 */
const log = createLogger('addvehicle');

const R = defineRights('Fahrzeuge', {
  addvehicle: { label: '/addvehicle – neues Fahrzeugmodell eintragen (eigene Fahrzeuge)', minRank: 6 },
  addvehicleshop: { label: '/addvehicleshop – Fahrzeugmodell in ein Autohaus aufnehmen', minRank: 6 },
});

const S_MAX_PRICE = defineSetting({ key: 'vehicles.addMaxPrice', label: '/addvehicle: höchster erlaubter Preis ($)', category: 'Fahrzeuge', type: 'int', default: 50_000_000, min: 1, max: 1_000_000_000, hint: 'Schutz vor Tippfehlern beim Eintragen' });
const S_PAYMENT_DIVISOR = defineSetting({ key: 'vehicles.addPaymentDivisor', label: '/addvehicle: laufende Kosten = Preis ÷ diesen Wert ($ je Zahltag)', category: 'Fahrzeuge', type: 'int', default: 10_000, min: 100, max: 1_000_000, hint: 'Bestand: 200.000 $ → 20 $' });

export const ADDVEH_EVENT = 'addvehicle_result';
const COLOR = 'orange';
const RESULT_TTL_MS = 30_000;
const MODEL_RE = /^[A-Za-z0-9_]{1,32}$/;

/** GTA-Hash (Jenkins one-at-a-time, kleingeschrieben) – wie GetHashKey */
export function joaat(text: string): number {
  let h = 0;
  for (const ch of text.toLowerCase()) {
    h = (h + ch.charCodeAt(0)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  return (h + (h << 15)) >>> 0;
}
/** Schreibweise wie in `vehicles.vehicleHash` („0xFDAEBF27“) */
export const hashText = (model: string) => '0x' + joaat(model).toString(16).toUpperCase().padStart(8, '0');

/** vehicles.vehicleType aus der GTA-Fahrzeugklasse */
export function vehicleTypeFromClass(cls: number): number {
  if (cls === 14) return 2;
  if (cls === 15) return 3;
  if (cls === 16) return 4;
  if (cls === 10 || cls === 20) return 1;
  return 0;
}
/** vehicles.fuelType: 0 Elektro, 1 Diesel, 2 Benzin, 3 Kerosin */
export function fuelTypeFor(vehicleType: number, electric: boolean, cls: number): number {
  if (cls === 13) return 2; // Fahrrad: kein Tanken nötig – Benzin wie Bestands-Fahrräder
  if (electric) return 0;
  if (vehicleType === 3 || vehicleType === 4) return 3;
  if (vehicleType === 1) return 1;
  return 2;
}
/** Rückfallwerte ohne Bestandsmodelle gleicher Art: [fuelMax, fuelKm, maxWeight] */
const FALLBACK: Record<number, [number, number, number]> = { 0: [65, 0.55, 15], 1: [150, 0.9, 100], 2: [100, 0.8, 30], 3: [300, 1.5, 20], 4: [400, 2, 30] };

export const median = (xs: number[]): number | null => {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** fuelMax, fuelKm, maxWeight aus aktiven Bestandsmodellen gleicher Art (Elektro getrennt) */
export async function defaultsFor(q: Queryable, vehicleType: number, fuelType: number): Promise<{ fuelMax: number; fuelKm: number; maxWeight: number }> {
  const rows = await q.query('SELECT `fuelMax`, `fuelKm`, `maxWeight`, `fuelType` FROM `vehicles` WHERE `vehicleType` = ? AND `deactivated` = 0', [vehicleType]);
  const same = rows.filter((r) => (Number(r.fuelType) === 0) === (fuelType === 0));
  const use = same.length ? same : rows;
  const fb = FALLBACK[vehicleType] ?? FALLBACK[0]!;
  return {
    fuelMax: round(median(use.map((r) => Number(r.fuelMax))) ?? fb[0], 2),
    fuelKm: round(median(use.map((r) => Number(r.fuelKm))) ?? fb[1], 6),
    maxWeight: round(median(use.map((r) => Number(r.maxWeight))) ?? fb[2], 2),
  };
}

/** Preis „150000“, „150.000“ oder „150k“ → ganze Zahl, sonst NaN */
export function parsePrice(raw: string | undefined): number {
  const t = String(raw ?? '').trim().toLowerCase().replace(/[.,_']/g, '');
  const m = /^(\d+)(k|m)?$/.exec(t);
  if (!m) return NaN;
  return Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : 1);
}

export interface ProbeResult {
  model: string;
  ok: boolean;
  cls: number;
  electric: boolean;
  label: string;
}
export function sanitizeProbe(raw: unknown): ProbeResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const cls = Number(r.cls);
  return {
    model: String(r.model ?? '').slice(0, 32),
    ok: r.ok === true,
    cls: Number.isInteger(cls) && cls >= 0 && cls <= 22 ? cls : 0,
    electric: r.electric === true,
    label: String(r.label ?? '').replace(/[^\p{L}\p{N} .\-'&()/]/gu, '').trim().slice(0, 64),
  };
}

const findModel = async (model: string) => (await db().query('SELECT `id`, `displayName` FROM `vehicles` WHERE LOWER(`vehicleName`) = LOWER(?) LIMIT 1', [model]))[0];

interface Pending {
  model: string;
  price: number;
  displayName: string;
}

export function registerAddVehicleCommands(): void {
  const pending = new Map<number, Pending>();
  const say = (p: IvPlayer, text: string, s = 15) => notify(p, COLOR, 'Fahrzeug eintragen', text, s);

  command('/addvehicle', async ({ p, words }) => {
    if (!can(p, R.addvehicle)) return;
    const model = words[1] ?? '';
    const price = parsePrice(words[2]);
    if (!MODEL_RE.test(model) || !Number.isFinite(price)) {
      say(p, 'Benutzung: /addvehicle <Spawnname> <Preis> [Anzeigename] – z. B. /addvehicle ivsultan 85000 Karin Sultan IV');
      return;
    }
    if (price < 1 || price > S_MAX_PRICE.get()) {
      say(p, `Preis muss zwischen 1 und ${S_MAX_PRICE.get().toLocaleString('de-DE')} $ liegen (Einstellung vehicles.addMaxPrice).`);
      return;
    }
    const existing = await findModel(model);
    if (existing) {
      say(p, `${model} ist bereits eingetragen (Fahrzeug-ID ${Number(existing.id)}, „${String(existing.displayName)}“).`);
      return;
    }
    pending.set(p.id, { model, price, displayName: words.slice(3).join(' ').trim().slice(0, 64) });
    expectCallback(p, ADDVEH_EVENT, RESULT_TTL_MS);
    emitTo([p], 'iv:addvehicle_probe', model);
    say(p, `Prüfe Modell ${model} …`, 5);
  });

  onClient(
    ADDVEH_EVENT,
    [arg.str(2000, 2)] as const,
    async (p, json) => {
      const job = pending.get(p.id);
      pending.delete(p.id);
      if (!job || !can(p, R.addvehicle)) return;
      let probe: ProbeResult | null = null;
      try {
        probe = sanitizeProbe(JSON.parse(json));
      } catch {
        probe = null;
      }
      if (!probe || probe.model.toLowerCase() !== job.model.toLowerCase()) return;
      if (!probe.ok) {
        say(p, `Das Modell ${job.model} gibt es im Spiel nicht. Ressource in [assets] kopiert, in server.cfg eingetragen und Server neu gestartet? Spawnname = <modelName> aus vehicles.meta.`, 30);
        return;
      }
      if (await findModel(job.model)) {
        say(p, `${job.model} wurde inzwischen eingetragen.`);
        return;
      }
      const vehicleType = vehicleTypeFromClass(probe.cls);
      const fuelType = fuelTypeFor(vehicleType, probe.electric, probe.cls);
      const d = await defaultsFor(db(), vehicleType, fuelType);
      const displayName = job.displayName || probe.label || job.model;
      const payment = round(job.price / S_PAYMENT_DIVISOR.get(), 2);
      const res = await db().execute(
        'INSERT INTO `vehicles` (`vehicleName`, `vehicleHash`, `displayName`, `price`, `fuelMax`, `fuelKm`, `fuelType`, `vehicleType`, `vehiclePayment`, `maxWeight`, `deactivated`, `modelClass`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
        [job.model, hashText(job.model), displayName, job.price, d.fuelMax, d.fuelKm, fuelType, vehicleType, payment, d.maxWeight, probe.cls],
      );
      if (BIKE_CLASSES.has(probe.cls)) addExtraBike(job.model);
      const typeName = ['Auto', 'LKW', 'Boot', 'Heli', 'Flugzeug'][vehicleType] ?? 'Auto';
      const fuelName = ['Elektro', 'Diesel', 'Benzin', 'Kerosin'][fuelType] ?? 'Benzin';
      const summary =
        `${displayName} (${job.model}) eingetragen: Fahrzeug-ID ${res.insertId}, ${job.price.toLocaleString('de-DE')} $, ${typeName}` +
        `${BIKE_CLASSES.has(probe.cls) ? ' (Zweirad)' : ''}, ${fuelName}, Tank ${d.fuelMax}, Kofferraum ${d.maxWeight} kg, Kosten ${payment} $/Zahltag.`;
      say(p, summary, 40);
      say(p, `Ins Autohaus: /addvehicleshop ${job.model} <Autohaus-ID> [Bestand]`, 40);
      log.info(summary);
      logAdmin(p, 'Fahrzeug eintragen', summary, false, { after: { id: res.insertId, model: job.model, price: job.price, vehicleType, fuelType, ...d, payment, modelClass: probe.cls } });
    },
    { requireExpectation: true, cost: 5 },
  );

  command('/addvehicleshop', async ({ p, words }) => {
    if (!can(p, R.addvehicleshop)) return;
    const ref = words[1] ?? '';
    const shopId = Number(words[2]);
    const amount = words[3] === undefined ? -1 : Number(words[3]);
    if (!ref || !Number.isInteger(shopId) || !Number.isInteger(amount) || amount < -1 || amount === 0 || amount > 100_000) {
      say(p, 'Benutzung: /addvehicleshop <Spawnname|Fahrzeug-ID> <Autohaus-ID> [Bestand] – Bestand weglassen = unbegrenzt');
      return;
    }
    const [veh] = /^\d+$/.test(ref)
      ? await db().query('SELECT `id`, `vehicleName`, `displayName` FROM `vehicles` WHERE `id` = ?', [Number(ref)])
      : MODEL_RE.test(ref)
        ? await db().query('SELECT `id`, `vehicleName`, `displayName` FROM `vehicles` WHERE LOWER(`vehicleName`) = LOWER(?) LIMIT 1', [ref])
        : [];
    if (!veh) {
      say(p, `Fahrzeug ${ref} ist nicht eingetragen (zuerst /addvehicle).`);
      return;
    }
    const dealer = dealerById(shopId);
    if (!dealer) {
      say(p, `Autohaus ${shopId} gibt es nicht.`);
      return;
    }
    const vehId = Number(veh.id);
    const [dup] = await db().query('SELECT 1 AS x FROM `vehicleshop_vehicles_rotation` WHERE `vehicleshopID` = ? AND `vehicleID` = ? LIMIT 1', [shopId, vehId]);
    if (dup) {
      say(p, `${String(veh.displayName)} ist im Autohaus „${dealer.name}“ bereits enthalten.`);
      return;
    }
    await db().execute('INSERT INTO `vehicleshop_vehicles_rotation` (`vehicleshopID`, `vehicleID`, `amount`) VALUES (?, ?, ?)', [shopId, vehId, amount]);
    if (dealer.ignoreReroll) await loadOffers(db(), dealer);
    const text =
      `${String(veh.displayName)} (ID ${vehId}) im Autohaus „${dealer.name}“ aufgenommen` +
      `${amount === -1 ? ' (unbegrenzt)' : ` (höchstens ${amount} Stück)`} – ` +
      (dealer.ignoreReroll ? 'sofort im Angebot.' : 'erscheint ab der nächsten Rotation (sofort: /refreshveh).');
    say(p, text, 30);
    log.info(text);
    logAdmin(p, 'Fahrzeug eintragen', text, false, { after: { shopId, vehId, amount } });
  });
}
