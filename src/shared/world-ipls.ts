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
  /** optional: Interior-Entity-Sets, die nach dem Anfordern aktiviert werden (14.12.2026, PDM) */
  entitySets?: InteriorEntitySets;
}

/**
 * Interior-Entity-Sets eines Welt-Fixes (14.12.2026). Das Interior wird über GetInteriorAtCoords an `point` gesucht
 * (build-unabhängig); nur wenn dort keines gefunden wird, gilt `fallbackId` (Interior-ID laut Quelle). Danach
 * ActivateInteriorEntitySet je Set und einmal RefreshInterior.
 */
export interface InteriorEntitySets {
  /** Punkt innerhalb des Interiors (x, y, z) */
  point: readonly [number, number, number];
  /** Interior-ID laut Quelle, falls GetInteriorAtCoords kein gültiges Interior liefert */
  fallbackId?: number;
  sets: readonly string[];
  /** MANSIONINT 16.12.2026: Farbe/Tönung je Entity-Set (SetInteriorEntitySetColor), nach dem Aktivieren */
  colors?: readonly (readonly [set: string, color: number])[];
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

/**
 * Übrige Anwesen des DLC „A Safehouse in the Hills“ (14.12.2026, Betreibermeldung „A Safehouse in the Hills da wo die
 * villen sein sollten fällt man auch durch, das eine davon war devin weston sein anwesen dieses ist ja gefixt, bei den
 * anderen fällt man durch die map“). Gleiches Muster wie der ingame bestätigte Tongva-Fix (WESTON_ESTATE_CANDIDATES).
 *
 * Belegt (Quelle github.com/Bob74/bob74_ipl, Branch master, PR #182, abgerufen 14.12.2026):
 *  - dlc_mansions/mansion1.lua: „The Vinewood Residence“, Kommentar „543.852, 712.754, 201.0“, Interior 304385,
 *    Liste Ipl.Exterior (14 Einträge) in Originalreihenfolge = VINEWOOD_RESIDENCE_IPLS.
 *  - dlc_mansions/mansion2.lua: „Richman Villa“, Kommentar „-1630.434, 470.852, 128.0“, Interior 302593,
 *    Liste Ipl.Exterior (15 Einträge) in Originalreihenfolge = RICHMAN_VILLA_IPLS.
 *  - client.lua: Mansion1/2/3.LoadDefault() nur innerhalb von IsDlcPresent('mp2025_02') (Server erzwingt Build 3751).
 *  - m25_2_mansion_props und hei_ch1_roads_mansion stehen in allen drei Listen (gemeinsame Teile); der Port fordert
 *    jede IPL beim Start nur einmal an (applyWorldIplFixes).
 *  - LOD: lib/observers/mansionCullHandler.lua schaltet die verschlossene Standardversion je Anwesen
 *    (apa_ch2_04_mansion_generic, hei_ch1_06e_mansion_generic, hei_ch1_09_mansion_generic) nur in > 200 m Entfernung
 *    ein (Prüfung alle 1000 ms, erst ab Build 3717), weil die begehbaren Versionen falsche LODs haben.
 * Vermutet (nicht belegt): dass Boden/Hang an diesen Anwesen wie beim Tongva Estate in diesen IPLs liegt. Offen (nicht
 * geprüft): LOD aus großer Entfernung – wie beim Tongva-Fix bleibt die begehbare Version immer geladen, die generische
 * Version fasst der Port nicht an (Zustand in /mapdiag sichtbar). Ingame zu prüfen.
 */
export const VINEWOOD_RESIDENCE_IPLS: readonly string[] = [
  'm25_2_ch2_04_mansion_interior_a',
  'm25_2_ch2_04_mansion_interior_b',
  'm25_2_ch2_04_mansion_interior_c',
  'apa_ch2_04_mansion_shared',
  'apa_ch2_04_mansion_private',
  'apa_ch2_04_mansion_furniture',
  'apa_ch2_04_mansion_firepit',
  'apa_ch2_04_mansion_railings_p',
  'm25_2_east_mansion_gym',
  'm25_2_east_dog_house',
  'm25_2_mansion_props',
  'hei_ch1_roads_mansion',
  'apa_ch2_04_mansion_shared_distantlights',
  'apa_ch2_04_mansion_shared_lodlights',
];

/** Richman Villa (bob74_ipl dlc_mansions/mansion2.lua, Ipl.Exterior, Originalreihenfolge) – Beleg siehe oben. */
export const RICHMAN_VILLA_IPLS: readonly string[] = [
  'hei_ch1_06e_mansion_shared',
  'hei_ch1_06f_mansion_shared',
  'm25_2_ch1_06e_mansion_interior_a',
  'm25_2_ch1_06e_mansion_interior_b',
  'm25_2_ch1_06e_mansion_interior_c',
  'hei_ch1_06e_mansion_private',
  'hei_ch1_06e_mansion_furniture',
  'hei_ch1_06e_mansion_firepit',
  'hei_ch1_06e_mansion_railings_p',
  'm25_2_mansion_gym',
  'm25_2_dog_house',
  'm25_2_mansion_props',
  'hei_ch1_roads_mansion',
  'hei_ch1_06e_mansion_shared_distantlights',
  'hei_ch1_06e_mansion_shared_lodlights',
];

/**
 * MANSIONINT 16.12.2026 (Betreibermeldung „bei den Safehouse-Häusern in Vinewood und Rockford Hills fehlen die
 * Interiors“): Die Außen-IPLs (inkl. m25_2_…_mansion_interior_a/b/c) laden nur die Hülle; die Einrichtung sind
 * Entity-Sets des Interiors.
 * Belegt (github.com/Bob74/bob74_ipl, Branch master, dlc_mansions/mansion1–3.lua, abgerufen 16.12.2026): Interior-IDs
 * 304385 (Vinewood Residence), 302593 (Richman Villa), 303617 (Tongva Estate); gleiche Entity-Set-Namen in allen drei.
 * LoadDefault(): Stil „cali“ (set_style_cali, set_elev_cali, set_art_coastal, set_trophy_planter, set_shelving_planter),
 * Wallpaper set_wallpaper_deco, Tönung set_style_cali_tint mit Farbe 0 (cream), Assistent set_ai_tablets_03,
 * Details set_pet_cat und set_pet_dog (Napf), danach einmal RefreshInterior. Poster/Deko (Weihnachten …) nicht Standard.
 * Interior-Suche: Punkt = Koordinate aus dem Kopfkommentar der Quelle, sonst die Interior-ID der Quelle. Ingame zu prüfen.
 */
const MANSION_DEFAULT_SETS: readonly string[] = [
  'set_style_cali',
  'set_elev_cali',
  'set_art_coastal',
  'set_trophy_planter',
  'set_shelving_planter',
  'set_wallpaper_deco',
  'set_style_cali_tint',
  'set_ai_tablets_03',
  'set_pet_cat',
  'set_pet_dog',
];
const MANSION_DEFAULT_COLORS: readonly (readonly [string, number])[] = [['set_style_cali_tint', 0]];
export const VINEWOOD_RESIDENCE_SETS: InteriorEntitySets = { point: [543.852, 712.754, 201.0], fallbackId: 304385, sets: MANSION_DEFAULT_SETS, colors: MANSION_DEFAULT_COLORS };
export const RICHMAN_VILLA_SETS: InteriorEntitySets = { point: [-1630.434, 470.852, 128.0], fallbackId: 302593, sets: MANSION_DEFAULT_SETS, colors: MANSION_DEFAULT_COLORS };
export const TONGVA_ESTATE_SETS: InteriorEntitySets = { point: [-2601.712, 1874.826, 166.0], fallbackId: 303617, sets: MANSION_DEFAULT_SETS, colors: MANSION_DEFAULT_COLORS };

/** Verschlossene Standardversionen der drei Anwesen (bob74 lib/observers/mansionCullHandler.lua) – nur beobachten. */
export const MANSION_GENERIC_IPLS: readonly string[] = [
  'apa_ch2_04_mansion_generic',
  'hei_ch1_06e_mansion_generic',
  WESTON_ESTATE_GENERIC,
];

/** Alle drei Anwesen ohne Dubletten (für /mapdiag mansions an|aus). */
export const MANSION_IPLS: readonly string[] = [
  ...new Set([...VINEWOOD_RESIDENCE_IPLS, ...RICHMAN_VILLA_IPLS, ...WESTON_ESTATE_CANDIDATES]),
];

/**
 * Premium Deluxe Motorsport / Simeons Autohaus (14.12.2026, Betreibermeldung „Premium Deluxe Motorsport interior wird
 * nicht geladen“).
 *
 * Bedarf belegt: Bestands-DB `vehicleshop` id 1 „Premium Deluxe Motorsport“ – Verkäufer-Ped -30.89 / -1106.65 / 26.45,
 * Vorschaufahrzeug -35.18 / -1097.73 / 25.70, Kamera -40.71 / -1095.72 / 27.32; `vehicleshop_displayvehicle` id 1–5
 * und 16 (T20, Visione, Nero, Vagner, FMJ, entity2) stehen im Ausstellungsraum (x -57…-40, y -1102…-1092). Ohne
 * Interior stehen Verkäufer und Ausstellungsfahrzeuge in einem leeren Gebäude.
 *
 * Belegt (Quelle github.com/Bob74/bob74_ipl, Branch master, abgerufen 14.12.2026):
 *  - gtav/simeon.lua: Interior 7170, IPL „shr_int“; Entity-Sets Stil csr_beforeMission (normal) / csr_inMission /
 *    csr_afterMissionA / csr_afterMissionB, Rolltor shutter_open / shutter_closed (oder keines). LoadDefault:
 *    shr_int, csr_beforeMission, shutter_open, RefreshInterior(7170).
 *  - gta_mpsum2/simeonfix.lua: IPL „reh_simeonfix“ (Interior 7170, keine Entity-Sets).
 *  - client.lua: Simeon.LoadDefault() immer (Kommentar „Simeon: -47.16170 -1115.3327 26.5“),
 *    CriminalEnterpriseSmeonFix.LoadDefault() nur ab GetGameBuildNumber() >= 2699 (Server erzwingt 3751).
 * Bestand (RageMP IslandV-Client/module/window/login/index.js): entfernte „shutter_open“/„shutter_closed“ per
 * removeIpl (Gruppe „Burton“, shr_int dort auskommentiert). Laut simeon.lua sind das Entity-Sets dieses Interiors;
 * eine IPL dieses Namens ist nicht belegt (RemoveIpl vermutlich wirkungslos). Absicht des Bestands war offenbar „kein
 * Rolltor“ – der Port aktiviert deshalb KEIN Rolltor-Set (bob74 kennt „keines“ ausdrücklich). Betreiberentscheidung,
 * ob shutter_open (bob74-Standard) gewünscht ist.
 * Offen (nicht belegt): ob zusätzlich eine Attrappe aktiv ist, die entfernt werden muss (oft „fakeint“ genannt) – keine
 * Quelle gefunden, daher nicht im Standard; ingame prüfbar mit `/mapdiag ipl fakeint aus`.
 * Interior-Suche: Punkt = Verkäufer-Ped aus der Bestands-DB (im Ausstellungsraum); Ersatz-ID 7170 laut simeon.lua.
 */
export const PDM_IPLS: readonly string[] = ['shr_int', 'reh_simeonfix'];
export const PDM_ENTITY_SETS: InteriorEntitySets = {
  point: [-30.88693, -1106.6512, 26.45392],
  fallbackId: 7170,
  sets: ['csr_beforeMission'],
};

/**
 * JUWELIER 16.12.2026 (Betreibermeldung „Juwelier Interior fehlt“): Vangelico, Rockford Hills. Beleg: Bestands-DB
 * `clothshop` 15 „Juwelier“ (Kategorie jewelry) bei -622,58 / -230,07 / 38,06 – der Laden steht im Verkaufsraum, unter
 * RageMP war das Interior also da. Unter FiveM ist ohne Anforderung nur die geschlossene Attrappe „jewel2fake“ aktiv.
 * Attrappe entfernen und „post_hiest_unload“ (Interior) anfordern.
 * JUWELIER2 16.12.2026 (Betreiber-Screenshot: Vangelico mit „Closed for Refurbishment“-Tafeln, nicht begehbar):
 * „bh1_16_refurb“ ist die Bauzaun-/Renovierungsfassade, nicht die renovierte Fassade – sie wurde fälschlich
 * angefordert und wird jetzt entfernt (wie in den gängigen Community-IPL-Listen: RemoveIpl jewel2fake +
 * bh1_16_refurb, RequestIpl post_hiest_unload). Einzeln umschaltbar mit `/mapdiag ipl <name> an|aus`.
 */
export const JEWELRY_REMOVE: readonly string[] = ['jewel2fake', 'bh1_16_refurb'];
export const JEWELRY_IPLS: readonly string[] = ['post_hiest_unload'];

/** Standard-Fixes, die jeder Client beim Start anwendet (client/modules/places.ts applyWorldIplFixes). */
/**
 * ONEILFARM 18.12.2026 (Betreibermeldung: „O'Neil-Farm wird nicht angezeigt also gebäude fehlt“): Die O'Neil-Ranch bei
 * Grapeseed (2447,9 / 4973,4 / 47,7) lädt FiveM nicht von sich aus. Namen und Reihenfolge belegt aus bob74_ipl
 * gtav/base.lua (Block „Grapeseed's farm“, dort nur RequestIpl, kein RemoveIpl).
 */
export const ONEIL_FARM_IPLS: readonly string[] = ['farm', 'farmint', 'farm_lod', 'farm_props', 'des_farmhouse'];

export const WORLD_IPL_FIXES: readonly WorldIplFix[] = [
  { label: 'FIB HQ Lobby (Erdgeschoss)', remove: ['FIBlobbyfake'], request: ['FIBlobby'] },
  // 13.12.2026: Hang und Anwesen Tongva Estate (ehem. Devin Weston) – ingame bestätigt
  { label: 'Tongva Estate / Weston-Anwesen (Hang + Anwesen)', remove: [], request: WESTON_ESTATE_CANDIDATES, entitySets: TONGVA_ESTATE_SETS }, // MANSIONINT 16.12.2026: Einrichtung
  // 14.12.2026: übrige Anwesen „A Safehouse in the Hills“ – Muster Tongva, ingame noch zu prüfen
  { label: 'The Vinewood Residence (Anwesen)', remove: [], request: VINEWOOD_RESIDENCE_IPLS, entitySets: VINEWOOD_RESIDENCE_SETS }, // MANSIONINT 16.12.2026
  { label: 'Richman Villa (Anwesen)', remove: [], request: RICHMAN_VILLA_IPLS, entitySets: RICHMAN_VILLA_SETS }, // MANSIONINT 16.12.2026
  // 14.12.2026: Premium Deluxe Motorsport – Interior + Stil-Set, ingame noch zu prüfen
  { label: 'Premium Deluxe Motorsport (Autohaus)', remove: [], request: PDM_IPLS, entitySets: PDM_ENTITY_SETS },
  // JUWELIER 16.12.2026 / JUWELIER2: Vangelico – Attrappe + Bauzaun raus, Interior rein, ingame noch zu prüfen
  { label: 'Vangelico (Juwelier)', remove: JEWELRY_REMOVE, request: JEWELRY_IPLS },
  // ONEILFARM 18.12.2026: O'Neil-Ranch Grapeseed, ingame noch zu prüfen
  { label: "O'Neil-Ranch (Grapeseed)", remove: [], request: ONEIL_FARM_IPLS },
];
