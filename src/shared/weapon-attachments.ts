/**
 * WAFFEN2 Etappe 4 (19.12.2026, Betreiber: „aufsätze sollen für alle waffen als items verfügbar sein … sollen sich an der
 * waffe speichern … wenn man die waffe zerlegt sollen die aufsätze auf dem waffen item bleiben … im inventar ein button
 * ‚Aufsätze entfernen‘ … die aufsätze gibts auch als beamten version“).
 *
 * Ein Aufsatz-Item je Art (wie in GTA bei Ammu-Nation: Schalldämpfer, Taschenlampe, Zielfernrohr, Griff, erweitertes
 * Magazin) – zivil und als Beamtenversion. Welche GTA-Komponente die Art an einer bestimmten Waffe ist, steht in
 * WEAPON_COMPONENTS; Waffen ohne Eintrag für eine Art nehmen diesen Aufsatz nicht an.
 * Item-IDs fest: zivil 1400 + Art, Beamte 1450 + Art (ItemType 7 „Aufsatz“, V132).
 */
export type AttachmentKind = 'supp' | 'flsh' | 'scope' | 'grip' | 'clip';

export interface AttachmentDef {
  kind: AttachmentKind;
  index: number;
  label: string;
  icon: string;
  weight: number;
}

export const ATTACHMENTS: readonly AttachmentDef[] = [
  { kind: 'supp', index: 0, label: 'Schalldämpfer', icon: 'attachment/schalldaempfer.svg', weight: 0.4 },
  { kind: 'flsh', index: 1, label: 'Waffen-Taschenlampe', icon: 'attachment/taschenlampe.svg', weight: 0.2 },
  { kind: 'scope', index: 2, label: 'Zielfernrohr', icon: 'attachment/zielfernrohr.svg', weight: 0.4 },
  { kind: 'grip', index: 3, label: 'Griff', icon: 'attachment/griff.svg', weight: 0.2 },
  { kind: 'clip', index: 4, label: 'Erweitertes Magazin', icon: 'attachment/magazin.svg', weight: 0.3 },
];

export const ATTACHMENT_CIVIL_BASE = 1400;
export const ATTACHMENT_OFFICER_BASE = 1450;
export const attachmentItemId = (a: AttachmentDef, officer: boolean): number => (officer ? ATTACHMENT_OFFICER_BASE : ATTACHMENT_CIVIL_BASE) + a.index;

/** Item-ID → Aufsatz (Art, Beamtenversion) */
export function attachmentOfItem(itemId: number): { def: AttachmentDef; officer: boolean } | null {
  for (const def of ATTACHMENTS) {
    if (attachmentItemId(def, false) === itemId) return { def, officer: false };
    if (attachmentItemId(def, true) === itemId) return { def, officer: true };
  }
  return null;
}

type Components = Partial<Record<AttachmentKind, string>>;
const PI_FLSH = 'COMPONENT_AT_PI_FLSH';
const AR_FLSH = 'COMPONENT_AT_AR_FLSH';
const AFGRIP = 'COMPONENT_AT_AR_AFGRIP';
const AFGRIP2 = 'COMPONENT_AT_AR_AFGRIP_02';

/**
 * Waffe (Name wie in shared/weapon-catalog.ts) → GTA-Komponente je Art. Quelle: GTA-V-Komponentenliste (Ammu-Nation-
 * Aufsätze), nicht ingame geprüft. Fehlt eine Komponente am Modell, setzt GTA sie nicht (Testcheckliste §120).
 */
export const WEAPON_COMPONENTS: Readonly<Record<string, Components>> = {
  // Pistolen
  Pistol: { clip: 'COMPONENT_PISTOL_CLIP_02', flsh: PI_FLSH, supp: 'COMPONENT_AT_PI_SUPP_02' },
  Pistol_mk2: { clip: 'COMPONENT_PISTOL_MK2_CLIP_02', flsh: 'COMPONENT_AT_PI_FLSH_02', supp: 'COMPONENT_AT_PI_SUPP_02', scope: 'COMPONENT_AT_PI_RAIL' },
  Combatpistol: { clip: 'COMPONENT_COMBATPISTOL_CLIP_02', flsh: PI_FLSH, supp: 'COMPONENT_AT_PI_SUPP' },
  Appistol: { clip: 'COMPONENT_APPISTOL_CLIP_02', flsh: PI_FLSH, supp: 'COMPONENT_AT_PI_SUPP' },
  Pistol50: { clip: 'COMPONENT_PISTOL50_CLIP_02', flsh: PI_FLSH, supp: 'COMPONENT_AT_AR_SUPP_02' },
  Snspistol: { clip: 'COMPONENT_SNSPISTOL_CLIP_02' },
  Snspistol_mk2: { clip: 'COMPONENT_SNSPISTOL_MK2_CLIP_02', flsh: 'COMPONENT_AT_PI_FLSH_03', supp: 'COMPONENT_AT_PI_SUPP_02', scope: 'COMPONENT_AT_PI_RAIL_02' },
  Heavypistol: { clip: 'COMPONENT_HEAVYPISTOL_CLIP_02', flsh: PI_FLSH, supp: 'COMPONENT_AT_PI_SUPP' },
  Vintagepistol: { clip: 'COMPONENT_VINTAGEPISTOL_CLIP_02', supp: 'COMPONENT_AT_PI_SUPP' },
  Revolver_mk2: { flsh: PI_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO_MK2' },
  Ceramicpistol: { clip: 'COMPONENT_CERAMICPISTOL_CLIP_02', supp: 'COMPONENT_CERAMICPISTOL_SUPP' },
  // Maschinenpistolen
  Microsmg: { clip: 'COMPONENT_MICROSMG_CLIP_02', flsh: PI_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO', supp: 'COMPONENT_AT_AR_SUPP_02' },
  Smg: { clip: 'COMPONENT_SMG_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO_02', supp: 'COMPONENT_AT_PI_SUPP' },
  Smg_mk2: { clip: 'COMPONENT_SMG_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL_SMG_MK2', supp: 'COMPONENT_AT_PI_SUPP' },
  Assaultsmg: { clip: 'COMPONENT_ASSAULTSMG_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO', supp: 'COMPONENT_AT_AR_SUPP_02' },
  Combatpdw: { clip: 'COMPONENT_COMBATPDW_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL', grip: AFGRIP },
  Machinepistol: { clip: 'COMPONENT_MACHINEPISTOL_CLIP_02', supp: 'COMPONENT_AT_PI_SUPP' },
  Minismg: { clip: 'COMPONENT_MINISMG_CLIP_02' },
  // Schrotflinten
  Pumpshotgun: { flsh: AR_FLSH, supp: 'COMPONENT_AT_SR_SUPP' },
  Pumpshotgun_mk2: { flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL_MK2', supp: 'COMPONENT_AT_SR_SUPP_03' },
  Assaultshotgun: { clip: 'COMPONENT_ASSAULTSHOTGUN_CLIP_02', flsh: AR_FLSH, supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP },
  Bullpupshotgun: { flsh: AR_FLSH, supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP },
  Heavyshotgun: { clip: 'COMPONENT_HEAVYSHOTGUN_CLIP_02', flsh: AR_FLSH, supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP },
  Combatshotgun: { flsh: AR_FLSH, supp: 'COMPONENT_AT_AR_SUPP' },
  // Sturmgewehre
  Assaultrifle: { clip: 'COMPONENT_ASSAULTRIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO', supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP },
  Assaultrifle_mk2: { clip: 'COMPONENT_ASSAULTRIFLE_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO_MK2', supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP2 },
  Carbinerifle: { clip: 'COMPONENT_CARBINERIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP },
  Carbinerifle_mk2: { clip: 'COMPONENT_CARBINERIFLE_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM_MK2', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP2 },
  Advancedrifle: { clip: 'COMPONENT_ADVANCEDRIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL', supp: 'COMPONENT_AT_AR_SUPP' },
  Specialcarbine: { clip: 'COMPONENT_SPECIALCARBINE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM', supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP },
  Specialcarbine_mk2: { clip: 'COMPONENT_SPECIALCARBINE_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM_MK2', supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP2 },
  Bullpuprifle: { clip: 'COMPONENT_BULLPUPRIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP },
  Bullpuprifle_mk2: { clip: 'COMPONENT_BULLPUPRIFLE_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MACRO_02_MK2', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP2 },
  Compactrifle: { clip: 'COMPONENT_COMPACTRIFLE_CLIP_02' },
  Militaryrifle: { clip: 'COMPONENT_MILITARYRIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_SMALL', supp: 'COMPONENT_AT_AR_SUPP' },
  Heavyrifle: { clip: 'COMPONENT_HEAVYRIFLE_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP },
  Tacticalrifle: { clip: 'COMPONENT_TACTICALRIFLE_CLIP_02', flsh: 'COMPONENT_AT_AR_FLSH_REH', supp: 'COMPONENT_AT_AR_SUPP_02', grip: AFGRIP },
  // Maschinengewehre
  Mg: { clip: 'COMPONENT_MG_CLIP_02', scope: 'COMPONENT_AT_SCOPE_SMALL_02' },
  Combatmg: { clip: 'COMPONENT_COMBATMG_CLIP_02', scope: 'COMPONENT_AT_SCOPE_MEDIUM', grip: AFGRIP },
  Combatmg_mk2: { clip: 'COMPONENT_COMBATMG_MK2_CLIP_02', scope: 'COMPONENT_AT_SCOPE_MEDIUM_MK2', grip: AFGRIP2 },
  Gusenberg: { clip: 'COMPONENT_GUSENBERG_CLIP_02' },
  // Scharfschützen
  Sniperrifle: { supp: 'COMPONENT_AT_AR_SUPP_02', scope: 'COMPONENT_AT_SCOPE_MAX' },
  Heavysniper: { scope: 'COMPONENT_AT_SCOPE_MAX' },
  Heavysniper_mk2: { clip: 'COMPONENT_HEAVYSNIPER_MK2_CLIP_02', scope: 'COMPONENT_AT_SCOPE_MAX', supp: 'COMPONENT_AT_SR_SUPP_03' },
  Marksmanrifle: { clip: 'COMPONENT_MARKSMANRIFLE_CLIP_02', flsh: AR_FLSH, supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP },
  Marksmanrifle_mk2: { clip: 'COMPONENT_MARKSMANRIFLE_MK2_CLIP_02', flsh: AR_FLSH, scope: 'COMPONENT_AT_SCOPE_MEDIUM_MK2', supp: 'COMPONENT_AT_AR_SUPP', grip: AFGRIP2 },
};

/** GTA-Komponente einer Art an dieser Waffe (null = nimmt den Aufsatz nicht an) */
export const componentFor = (weapon: string, kind: AttachmentKind): string | null => WEAPON_COMPONENTS[weapon]?.[kind] ?? null;

/** Aufsatz-Item-IDs → GTA-Komponenten an dieser Waffe (unbekannte/unpassende werden übersprungen) */
export function componentsOf(weapon: string, attachmentItems: readonly number[]): string[] {
  const out: string[] = [];
  for (const id of attachmentItems) {
    const a = attachmentOfItem(id);
    const comp = a ? componentFor(weapon, a.def.kind) : null;
    if (comp) out.push(comp);
  }
  return out;
}

/** Aufsatzliste kanonisch (sortiert, als Text für DB und Varianten-Schlüssel) */
export const attachmentKey = (items: readonly number[]): string => [...items].sort((a, b) => a - b).join(',');
export function parseAttachments(text: unknown): number[] {
  if (typeof text !== 'string' || text.trim() === '') return [];
  return text
    .split(',')
    .map(Number)
    .filter((n) => attachmentOfItem(n) !== null);
}
