/**
 * Welt-IPLs, die der Port beim Clientstart selbst setzt, weil FiveM sie – anders als die RageMP-Umgebung des
 * Bestands – nicht von sich aus lädt (13.12.2026, Betreibermeldung „Erdgeschoss des FIB HQ hat auch kein interior“).
 *
 * Beleg FIB-Lobby: Die Bestands-Datenbank führt die FIB-Jumppoints 2 und 12 (Fraktion 3 „Federal Investigation
 * Bureau“) mit Startpunkt im Erdgeschoss der FIB-Lobby (138,8 / -763,1 / 45,75 bzw. 136,0 / -761,7 / 45,75 → Etage
 * 242 bzw. Tiefgarage). Unter RageMP war die Lobby also begehbar. Der Bestandscode (Client, Backend, client_packages)
 * fordert „FIBlobby“ nirgends an – die RageMP-Umgebung hatte das Interior bereits geladen. Unter FiveM ist ohne
 * Anforderung nur die Attrappe „FIBlobbyfake“ aktiv (Glasfront ohne begehbares Interior).
 *
 * Reihenfolge: zuerst Attrappe entfernen, dann Interior anfordern (beide Zustände gleichzeitig überlagern sich).
 */
export interface WorldIplFix {
  /** zu entfernende Attrappen/Platzhalter */
  remove: readonly string[];
  /** anzufordernde echte Interiors */
  request: readonly string[];
  /** Ort/Zweck für Protokoll und Bericht */
  label: string;
}

/** Herkunftskennung in core/ipls.ts (→ /mapdiag-Spalte „source“) */
export const WORLD_IPL_SOURCE = 'world';

/**
 * Kandidaten Weston-Anwesen / Tongva Hills (13.12.2026, Betreibermeldung „berg am Devin Weston anwesen inklusive
 * anwesen immernoch unsichtbar“ – man fällt durch). 13.12.2026: ingame bestätigt („Wenn ich /mapdiag weston an mache
 * dann wird der berg geladen und funktioniert wieder!“) → jetzt Standard in WORLD_IPL_FIXES (jeder Client beim Start).
 * `/mapdiag weston an|aus` bleibt als Diagnose; `aus` entfernt nur, was es selbst geladen hat (Standard bleibt).
 *
 * Belegt:
 *  - Seit GTA-Online-DLC „A Safehouse in the Hills“ (mp2025_02, Build ≥ 3717; der Server erzwingt 3751) ersetzt das
 *    Anwesen „The Tongva Estate“ das frühere Devin-Weston-Anwesen (gta.wiki/w/The_Tongva_Estate). Rockstar lädt die
 *    Gebäude dort per IPL (u. a. damit alte Story-Missionen die Baustelle zeigen können – forum.cfx.re/t/5371288).
 *  - Die IPL-Namen stammen aus bob74_ipl (PR #182 „DLC A Safehouse in the Hills“, gemergt 20.12.2025), Datei
 *    dlc_mansions/mansion3.lua (Kommentar „-2601.712, 1874.826, 166.0“), Liste Ipl.Exterior in Originalreihenfolge;
 *    bob74 lädt sie nur bei IsDlcPresent('mp2025_02') (client.lua).
 *  - hei_ch1_09_mansion_generic ist die verschlossene Standardversion; bob74 schaltet sie nur in > 200 m Entfernung
 *    ein, weil die begehbare Version falsche LODs hat (lib/observers/mansionCullHandler.lua, Commit 421fe33, Issue #189).
 * Vermutet (nicht belegt): dass der fehlende Hang/Boden in einer dieser IPLs (am ehesten …_mansion_shared) liegt und
 * FiveM sie – anders als das GTA-Online-Skript – nicht von sich aus aktiviert. Offen (nicht geprüft): LOD aus großer
 * Entfernung – bob74 nutzt dort die generische Version; hier bleibt die begehbare Version immer geladen.
 */
export const WESTON_ESTATE_CANDIDATES: readonly string[] = [
  'hei_ch1_09_mansion_shared',
  'm25_2_ch1_09_mansion_interior_a',
  'm25_2_ch1_09_mansion_interior_b',
  'm25_2_ch1_09_mansion_interior_c',
  'hei_ch1_09_mansion_private',
  'hei_ch1_09_mansion_furniture',
  'hei_ch1_09_mansion_firepit',
  'hei_ch1_09_mansion_railings_p',
  'm25_2_tongva_mansion_gym',
  'm25_2_tongva_dog_house',
  'm25_2_mansion_props',
  'hei_ch1_roads_mansion',
  'hei_ch1_09_mansion_shared_distantlights',
  'hei_ch1_09_mansion_shared_lodlights',
];

/** Verschlossene Standardversion des Tongva-Anwesens (bob74 mansionCullHandler.lua) – nur beobachten/einzeln testen. */
export const WESTON_ESTATE_GENERIC = 'hei_ch1_09_mansion_generic';

/** Standard-Fixes, die jeder Client beim Start anwendet (client/modules/places.ts applyWorldIplFixes). */
export const WORLD_IPL_FIXES: readonly WorldIplFix[] = [
  { label: 'FIB HQ Lobby (Erdgeschoss)', remove: ['FIBlobbyfake'], request: ['FIBlobby'] },
  // 13.12.2026: Hang und Anwesen Tongva Estate (ehem. Devin Weston) – ingame bestätigt
  { label: 'Tongva Estate / Weston-Anwesen (Hang + Anwesen)', remove: [], request: WESTON_ESTATE_CANDIDATES },
];
