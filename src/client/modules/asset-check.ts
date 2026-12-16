import { callRemote, onEvent } from '../core/events';
import { loadModel } from '../core/util';

/**
 * ASSETS 16.12.2026 – Client-Teil von /assetcheck (server/admin/commands/assetcheck.ts). Prüft, ob die Fahrzeugmodelle
 * aus der Datenbank im Spiel vorhanden sind (eigene Fahrzeuge aus [assets] eingeschlossen), und zählt die Drawables je
 * Kleidungskomponente/Prop der beiden Freemode-Modelle (eigene Kleidungs-Packs eingeschlossen). Ändert nichts: die
 * Mess-Peds sind lokal, unsichtbar, eingefroren und werden sofort gelöscht.
 */
const FREEMODE = { male: 'mp_m_freemode_01', female: 'mp_f_freemode_01' } as const;

async function measure(modelName: string): Promise<{ comp: number[]; prop: number[] } | null> {
  const model = GetHashKey(modelName);
  if (!IsModelInCdimage(model) || !(await loadModel(model))) return null;
  const [x, y, z] = GetEntityCoords(PlayerPedId(), false) as number[];
  const ped = CreatePed(4, model, x, y, z - 50.0, 0.0, false, false);
  SetModelAsNoLongerNeeded(model);
  if (!ped) return null;
  SetEntityVisible(ped, false, false);
  FreezeEntityPosition(ped, true);
  SetEntityCollision(ped, false, false);
  const comp = Array.from({ length: 12 }, (_, i) => GetNumberOfPedDrawableVariations(ped, i));
  const prop = Array.from({ length: 8 }, (_, i) => Math.max(0, GetNumberOfPedPropDrawableVariations(ped, i)));
  DeleteEntity(ped);
  return { comp, prop };
}

/** Anzeigename aus den Spieltexten: „Hersteller Modell“ (leer, wenn das Pack keine Texte mitbringt) */
function labelOf(model: number): string {
  const text = (key: string) => {
    if (!key || key === 'CARNOTFOUND') return '';
    const t = GetLabelText(key);
    return t && t !== 'NULL' ? t : '';
  };
  return [text(GetMakeNameFromVehicleModel(model)), text(GetDisplayNameFromVehicleModel(model))].filter(Boolean).join(' ');
}

/** ADDCLOTH 16.12.2026: Drawables im Slot und Texturen des Drawables für ein Freemode-Modell */
async function measureSlot(modelName: string, accessoire: boolean, component: number, drawable: number): Promise<{ drawables: number; textures: number } | null> {
  const model = GetHashKey(modelName);
  if (!IsModelInCdimage(model) || !(await loadModel(model))) return null;
  const [x, y, z] = GetEntityCoords(PlayerPedId(), false) as number[];
  const ped = CreatePed(4, model, x, y, z - 50.0, 0.0, false, false);
  SetModelAsNoLongerNeeded(model);
  if (!ped) return null;
  SetEntityVisible(ped, false, false);
  FreezeEntityPosition(ped, true);
  SetEntityCollision(ped, false, false);
  const drawables = Math.max(0, accessoire ? GetNumberOfPedPropDrawableVariations(ped, component) : GetNumberOfPedDrawableVariations(ped, component));
  const textures = drawable < drawables ? Math.max(0, accessoire ? GetNumberOfPedPropTextureVariations(ped, component, drawable) : GetNumberOfPedTextureVariations(ped, component, drawable)) : 0;
  DeleteEntity(ped);
  return { drawables, textures };
}

export function initAssetCheck(): void {
  // ADDCLOTH 16.12.2026 – /addcloth (server/admin/commands/addcloth.ts): Drawable/Texturen im Spiel zählen
  onEvent('iv:addcloth_probe', async (json: unknown) => {
    let q: { accessoire?: boolean; component?: number; drawable?: number; male?: boolean; female?: boolean } = {};
    try {
      q = JSON.parse(String(json)) as typeof q;
    } catch {
      return;
    }
    const acc = q.accessoire === true;
    const comp = Number(q.component) | 0;
    const dr = Number(q.drawable) | 0;
    const male = q.male ? await measureSlot(FREEMODE.male, acc, comp, dr) : null;
    const female = q.female ? await measureSlot(FREEMODE.female, acc, comp, dr) : null;
    callRemote('addcloth_result', JSON.stringify({ male, female }));
  });
  // ADDVEH 16.12.2026 – /addvehicle (server/admin/commands/addvehicle.ts): Modell prüfen, Klasse/Antrieb/Name liefern
  onEvent('iv:addvehicle_probe', (name: unknown) => {
    const model = String(name ?? '').slice(0, 32);
    const h = GetHashKey(model);
    const ok = IsModelInCdimage(h) && IsModelAVehicle(h);
    const report = ok ? { model, ok, cls: GetVehicleClassFromName(h), electric: GetIsVehicleElectric(h), label: labelOf(h) } : { model, ok: false };
    callRemote('addvehicle_result', JSON.stringify(report));
  });
  onEvent('iv:assetcheck', async (json: unknown) => {
    let models: string[] = [];
    try {
      const parsed = JSON.parse(String(json)) as unknown;
      if (Array.isArray(parsed)) models = parsed.map((m) => String(m)).slice(0, 2000);
    } catch {
      return;
    }
    const missingVehicles = models.filter((m) => {
      const h = GetHashKey(m);
      return !IsModelInCdimage(h) || !IsModelAVehicle(h);
    });
    const male = await measure(FREEMODE.male);
    const female = await measure(FREEMODE.female);
    const report = { missingVehicles: missingVehicles.slice(0, 500), male, female };
    console.log(`[assetcheck] ${JSON.stringify(report)}`);
    callRemote('assetcheck_result', JSON.stringify(report));
  });
}
