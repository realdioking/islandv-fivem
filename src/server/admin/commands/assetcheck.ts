import { command } from '../../chat/registry';
import { db } from '../../core/db';
import { emitTo, expectCallback, onClient } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { can, defineRights } from '../../core/rights';
import { arg } from '../../../shared/validation';
import { logAdmin } from '../log';
import { clothingOrderProblem, clothingPackStatus } from '../../assets/clothing-packs';

/**
 * /assetcheck (ASSETS 16.12.2026, Betreiber: eigene Kleidung, Fahrzeuge und Maps als Ressourcen im Ordner [assets] auf dem
 * VPS – Anleitung docs/ASSETS.md). Der Server kann nicht selbst prüfen, ob ein Modell oder ein Kleidungsstück im Spiel
 * existiert (keine Spieldaten auf dem Server). Deshalb misst der Client des Admins:
 *   - Fahrzeuge: jedes `vehicles.vehicleName` mit IsModelInCdimage/IsModelAVehicle.
 *   - Kleidung: Anzahl Drawables je Komponente (0–11) und Prop (0–7) für mp_m_freemode_01 und mp_f_freemode_01
 *     (unsichtbare, lokale Peds, sofort wieder gelöscht).
 * Der Server vergleicht mit `clothitem` (drawable < Anzahl, gender 0 = Mann, 1 = Frau, 2 = beide) und meldet, was fehlt.
 * Typischer Fund: ein Kleidungs-Pack wurde entfernt oder in anderer Reihenfolge geladen → Drawable-Nummern verrutscht.
 * Texturen prüft der Befehl nicht (je Drawable eine eigene Abfrage; bei Bedarf erweitern). Ändert nichts.
 */
const log = createLogger('assetcheck');

const R = defineRights('Welt', {
  assetcheck: { label: '/assetcheck – Fahrzeugmodelle und Kleidung aus der Datenbank im Spiel prüfen', minRank: 4 },
});

export const ASSETCHECK_EVENT = 'assetcheck_result';
const RESULT_TTL_MS = 60_000;
const MAX_JSON = 16_000;
const MAX_LISTED = 15;
const COLOR = 'orange';

/** Anzahl Drawables je Geschlecht: comp[0..11], prop[0..7] */
export interface DrawableCounts {
  comp: number[];
  prop: number[];
}
export interface AssetCheckClient {
  missingVehicles: string[];
  male: DrawableCounts | null;
  female: DrawableCounts | null;
}
export interface ClothRow {
  id: number;
  clothName: string;
  component: number;
  drawable: number;
  gender: number;
  accessoire: number;
}

const counts = (v: unknown, len: number): number[] | null => {
  if (!Array.isArray(v) || v.length !== len) return null;
  const out = v.map((x) => Number(x));
  return out.every((x) => Number.isInteger(x) && x >= 0 && x < 100_000) ? out : null;
};
const drawables = (v: unknown): DrawableCounts | null => {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const comp = counts(r.comp, 12);
  const prop = counts(r.prop, 8);
  return comp && prop ? { comp, prop } : null;
};

/** Client-Bericht auf bekannte Felder und Grenzen bringen (nichts Ungeprüftes ins Log) */
export function sanitizeAssetCheck(raw: unknown, known: ReadonlySet<string>): AssetCheckClient | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const missing = Array.isArray(r.missingVehicles) ? r.missingVehicles.map((x) => String(x)).filter((x) => known.has(x)) : [];
  return { missingVehicles: [...new Set(missing)], male: drawables(r.male), female: drawables(r.female) };
}

/** Kleidungsstücke aus `clothitem`, deren Drawable es für das Geschlecht im Spiel nicht gibt */
export function missingCloth(rows: readonly ClothRow[], male: DrawableCounts | null, female: DrawableCounts | null): ClothRow[] {
  const exists = (d: DrawableCounts | null, r: ClothRow): boolean => {
    if (!d) return true; // keine Messung → nichts behaupten
    const list = r.accessoire ? d.prop : d.comp;
    const max = list[r.component];
    return max === undefined || r.drawable < max;
  };
  return rows.filter((r) => {
    if (r.drawable < 0) return false; // -1 = „nichts tragen“
    const m = r.gender === 0 || r.gender === 2;
    const f = r.gender === 1 || r.gender === 2;
    return (m && !exists(male, r)) || (f && !exists(female, r));
  });
}

const n = (v: unknown) => Number(v ?? 0);

export function registerAssetCheckCommands(): void {
  /** angefragte Modelle je Admin (nur diese dürfen im Bericht als fehlend stehen) */
  const pending = new Map<number, Set<string>>();

  command('/assetcheck', async ({ p }) => {
    if (!can(p, R.assetcheck)) return;
    const rows = await db().query('SELECT DISTINCT `vehicleName` FROM `vehicles` WHERE `vehicleName` IS NOT NULL AND `vehicleName` <> ?', ['']);
    const models = rows.map((r) => String(r.vehicleName).trim()).filter((m) => /^[A-Za-z0-9_]{1,32}$/.test(m));
    pending.set(p.id, new Set(models));
    expectCallback(p, ASSETCHECK_EVENT, RESULT_TTL_MS);
    emitTo([p], 'iv:assetcheck', JSON.stringify(models));
    notify(p, COLOR, 'Assetcheck', `Prüfe ${models.length} Fahrzeugmodelle und die Kleidung …`, 5);
  });

  onClient(
    ASSETCHECK_EVENT,
    [arg.str(MAX_JSON, 2)] as const,
    async (p, json) => {
      const known = pending.get(p.id);
      pending.delete(p.id);
      if (!known || !can(p, R.assetcheck)) return;
      let raw: unknown;
      try {
        raw = JSON.parse(json);
      } catch {
        log.warn(`Ungültiger Assetcheck-Bericht von Spieler ${p.id}`);
        return;
      }
      const c = sanitizeAssetCheck(raw, known);
      if (!c) return;
      const cloth = (await db().query('SELECT `id`, `clothName`, `component`, `drawable`, `gender`, `accessoire` FROM `clothitem`')).map((r) => ({
        id: n(r.id),
        clothName: String(r.clothName ?? ''),
        component: n(r.component),
        drawable: n(r.drawable),
        gender: n(r.gender),
        accessoire: n(r.accessoire),
      }));
      const badCloth = missingCloth(cloth, c.male, c.female);
      const vehText = c.missingVehicles.length
        ? `${c.missingVehicles.length} von ${known.size} Fahrzeugmodellen fehlen: ${c.missingVehicles.slice(0, MAX_LISTED).join(', ')}${c.missingVehicles.length > MAX_LISTED ? ' …' : ''}`
        : `Alle ${known.size} Fahrzeugmodelle vorhanden.`;
      const clothText = !c.male || !c.female
        ? 'Kleidung konnte nicht gemessen werden (Ped-Modell nicht geladen).'
        : badCloth.length
          ? `${badCloth.length} von ${cloth.length} Kleidungsstücken zeigen auf ein Drawable, das es nicht gibt (IDs ${badCloth.slice(0, MAX_LISTED).map((r) => r.id).join(', ')}${badCloth.length > MAX_LISTED ? ' …' : ''}).`
          : `Alle ${cloth.length} Kleidungsstücke vorhanden.`;
      notify(p, COLOR, 'Assetcheck', vehText, 60);
      notify(p, COLOR, 'Assetcheck', clothText, 60);
      // CLOTHORDER 16.12.2026: feste Reihenfolge der Kleidungs-Packs
      const packs = clothingPackStatus();
      const packText = clothingOrderProblem() ?? (packs.order.length ? `Kleidungs-Packs (feste Reihenfolge): ${packs.order.join(' → ')}` : 'Keine Kleidungs-Packs in [clothes].');
      notify(p, COLOR, 'Assetcheck', packText, 60);
      const detail = badCloth.map((r) => `${r.id}:${r.clothName}(${r.accessoire ? 'Prop' : 'Komp'} ${r.component}/${r.drawable}, g${r.gender})`);
      log.info(`${vehText} | ${clothText} | Fahrzeuge: ${c.missingVehicles.join(',')} | Kleidung: ${detail.join(' ')}`);
      logAdmin(p, 'Assetcheck', `${vehText} | ${clothText}`, false, { after: { missingVehicles: c.missingVehicles, missingCloth: badCloth.map((r) => r.id) } });
    },
    { requireExpectation: true, cost: 5 },
  );
}
