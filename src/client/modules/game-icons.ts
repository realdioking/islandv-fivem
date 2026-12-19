import { callComponent } from '../core/nui';
import { callLocal, onEvent } from '../core/events';
import { civilItemId, officerItemId, WEAPON_CATALOG } from '../../shared/weapon-catalog';

/**
 * WAFFEN2 19.12.2026 (Betreiber: „nimm als icon für alle waffen das gta 5 bild der waffe“ → „Aus dem Spiel laden“).
 * Die Bilder kommen aus den Texturen des eigenen GTA des Spielers (nichts wird verteilt): Beim Start wird je Waffe
 * geprüft, welche Kandidaten-Textur es im Spiel gibt (GetTextureResolution > 4 px). Treffer gehen als
 * https://nui-img/<txd>/<txn> an die Oberfläche (item-icon.js), sonst bleibt das eigene SVG.
 * Kandidaten: Waffenmodellname (w_pi_pistol …) und weapon_<name> in den Waffen-Texturwörterbüchern der Spielmenüs.
 * Welche Kombination im Spiel tatsächlich existiert, zeigt /waffenicons (Admin) – Ingame zu prüfen.
 */
export const ICON_DICTS: readonly string[] = [
  'mpweaponscommon', 'mpweaponsgang0', 'mpweaponsgang1', 'mpweaponsunusedfornow',
  'mpweaponscommon_small', 'mpweaponsgang0_small', 'mpweaponsgang1_small',
];

/** GTA-Weltmodell je Waffe (Bestandsname → Modell) */
export const WEAPON_MODELS: Readonly<Record<string, string>> = {
  Dagger: 'w_me_dagger', Bat: 'w_me_bat', Bottle: 'w_me_bottle', Crowbar: 'w_me_crowbar', Flashlight: 'w_me_flashlight',
  Golfclub: 'w_me_gclub', Hammer: 'w_me_hammer', Hatchet: 'w_me_hatchet', Knuckle: 'w_me_knuckle', Knife: 'w_me_knife_01',
  Machete: 'w_me_machette_lr', Switchblade: 'w_me_switchblade', Nightstick: 'w_me_nightstick', Wrench: 'w_me_wrench',
  Battleaxe: 'w_me_battleaxe', Poolcue: 'w_me_poolcue', Stone_hatchet: 'w_me_stonehatchet',
  Ball: 'w_am_baseball', Snowball: 'w_ex_snowball', Molotov: 'w_ex_molotov', Bzgas: 'w_ex_grenadesmoke', Smokegrenade: 'w_ex_grenadesmoke',
  Flare: 'w_am_flare', Petrolcan: 'w_am_jerrycan', Fireextinguisher: 'w_am_fire_exting', Parachute: 'p_parachute_s',
  Pistol: 'w_pi_pistol', Pistol_mk2: 'w_pi_pistolmk2', Combatpistol: 'w_pi_combatpistol', Appistol: 'w_pi_appistol', Stungun: 'w_pi_stungun',
  Pistol50: 'w_pi_pistol50', Snspistol: 'w_pi_sns_pistol', Snspistol_mk2: 'w_pi_sns_pistolmk2', Heavypistol: 'w_pi_heavypistol',
  Vintagepistol: 'w_pi_vintage_pistol', Flaregun: 'w_pi_flaregun', Marksmanpistol: 'w_pi_singleshot', Revolver: 'w_pi_revolver',
  Revolver_mk2: 'w_pi_revolvermk2', Doubleaction: 'w_pi_wep1_gun', Ceramicpistol: 'w_pi_ceramic_pistol', Navyrevolver: 'w_pi_wep2_gun',
  Gadgetpistol: 'w_pi_singleshoth4',
  Microsmg: 'w_sb_microsmg', Smg: 'w_sb_smg', Smg_mk2: 'w_sb_smgmk2', Assaultsmg: 'w_sb_assaultsmg', Combatpdw: 'w_sb_pdw',
  Machinepistol: 'w_sb_compactsmg', Minismg: 'w_sb_minismg',
  Pumpshotgun: 'w_sg_pumpshotgun', Pumpshotgun_mk2: 'w_sg_pumpshotgunmk2', Sawnoffshotgun: 'w_sg_sawnoff', Assaultshotgun: 'w_sg_assaultshotgun',
  Bullpupshotgun: 'w_sg_bullpupshotgun', Musket: 'w_ar_musket', Heavyshotgun: 'w_sg_heavyshotgun', Dbshotgun: 'w_sg_doublebarrel',
  Autoshotgun: 'w_sg_sweeper', Combatshotgun: 'w_sg_pumpshotgunh4',
  Assaultrifle: 'w_ar_assaultrifle', Assaultrifle_mk2: 'w_ar_assaultriflemk2', Carbinerifle: 'w_ar_carbinerifle', Carbinerifle_mk2: 'w_ar_carbineriflemk2',
  Advancedrifle: 'w_ar_advancedrifle', Specialcarbine: 'w_ar_specialcarbine', Specialcarbine_mk2: 'w_ar_specialcarbinemk2',
  Bullpuprifle: 'w_ar_bullpuprifle', Bullpuprifle_mk2: 'w_ar_bullpupriflemk2', Compactrifle: 'w_ar_assaultrifle_smg',
  Militaryrifle: 'w_ar_bullpuprifleh4', Heavyrifle: 'w_ar_heavyrifleh', Tacticalrifle: 'w_ar_carbinerifle_reh', Battlerifle: 'w_ar_battlerifle',
  Mg: 'w_mg_mg', Combatmg: 'w_mg_combatmg', Combatmg_mk2: 'w_mg_combatmgmk2', Gusenberg: 'w_sb_gusenberg',
  Sniperrifle: 'w_sr_sniperrifle', Heavysniper: 'w_sr_heavysniper', Heavysniper_mk2: 'w_sr_heavysnipermk2',
  Marksmanrifle: 'w_sr_marksmanrifle', Marksmanrifle_mk2: 'w_sr_marksmanriflemk2', Precisionrifle: 'w_sr_precisionrifle',
};

/** Texturnamen-Kandidaten einer Waffe, in Prüfreihenfolge */
export function textureCandidates(weapon: string): string[] {
  const out: string[] = [];
  const model = WEAPON_MODELS[weapon];
  if (model) out.push(model);
  out.push(`weapon_${weapon.toLowerCase()}`);
  return out;
}

const LOAD_TIMEOUT_MS = 3000;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function loadDict(txd: string): Promise<boolean> {
  RequestStreamedTextureDict(txd, false);
  const until = GetGameTimer() + LOAD_TIMEOUT_MS;
  while (!HasStreamedTextureDictLoaded(txd)) {
    if (GetGameTimer() > until) return false;
    await wait(50);
  }
  return true;
}

/** Textur vorhanden? Fehlende Texturen meldet das Spiel mit 4×4 */
function textureExists(txd: string, txn: string): boolean {
  const res = GetTextureResolution(txd, txn) as unknown as number[];
  return Array.isArray(res) && res[0] > 4 && res[1] > 4;
}

export interface GameIconResult {
  /** Item-ID → nui-img-URL */
  icons: Record<number, string>;
  found: string[];
  missing: string[];
}

let result: GameIconResult | null = null;

export async function detectGameIcons(): Promise<GameIconResult> {
  const loaded: string[] = [];
  for (const d of ICON_DICTS) if (await loadDict(d)) loaded.push(d);
  const used = new Set<string>();
  const icons: Record<number, string> = {};
  const found: string[] = [];
  const missing: string[] = [];
  for (const w of WEAPON_CATALOG) {
    let hit: string | null = null;
    for (const txn of textureCandidates(w.name)) {
      const txd = loaded.find((d) => textureExists(d, txn));
      if (txd) {
        hit = `https://nui-img/${txd}/${txn}`;
        used.add(txd);
        break;
      }
    }
    if (!hit) {
      missing.push(w.name);
      continue;
    }
    found.push(w.name);
    icons[civilItemId(w)] = hit;
    icons[officerItemId(w)] = hit;
  }
  // Nicht genutzte Wörterbücher wieder freigeben; genutzte bleiben geladen (nui-img liest aus dem geladenen Wörterbuch)
  for (const d of loaded) if (!used.has(d)) SetStreamedTextureDictAsNoLongerNeeded(d);
  return { icons, found, missing };
}

export function initGameIcons(): void {
  onEvent('iv:nui:ready', async () => {
    result = await detectGameIcons();
    callComponent('itemGameIcons', 'set', [result.icons], true);
  });
  // /waffenicons (Admin): Ergebnis der Erkennung als Meldung
  onEvent('weapons_gameIconReport', () => {
    const r = result;
    const text = r
      ? `Waffenbilder aus dem Spiel: ${r.found.length}/${r.found.length + r.missing.length} gefunden.` + (r.missing.length ? ` Fehlen: ${r.missing.join(', ')}` : '')
      : 'Waffenbilder: Erkennung läuft noch.';
    callLocal('notification_send', JSON.stringify({ color: r && !r.missing.length ? 'green' : 'yellow', header: 'Waffenbilder', text, time: 30_000 }));
  });
}
