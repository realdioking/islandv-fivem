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

export function initAssetCheck(): void {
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
