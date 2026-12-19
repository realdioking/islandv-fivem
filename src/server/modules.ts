// Importreihenfolge = Auswertungsreihenfolge der Module wie in main.ts bis Commit 30f2db9 (Seiteneffekte beim Laden, z. B.
// Hook-/Einstellungs-Registrierung auf Modulebene). Die reinen Seiteneffekt-Importe halten die Position der Kernmodule,
// die main.ts jetzt selbst benutzt. Nicht umsortieren; neue Importe unten anhängen.
import { loadHeat, registerHeat } from './fraction/heat';
import { registerDatabaseBackup } from './core/backup';
import { registerLogRetention } from './core/log-retention';
import './core/config';
import './core/db';
import './core/events';
import { createLogger } from './core/logger';
import './core/migrations';
import { loadRankRights } from './core/rights';
import './core/tuning';
import { loadAcSettings } from './anticheat/settings';
import { loadBalance, registerBalance } from './balance';
import './core/player';
import './migrations';
import './auth/connect';
import './core/world';
import { registerLogin } from './auth/login';
import { registerCharacterLifecycle } from './character/lifecycle';
import { registerCharacterCreator } from './character/creator';
import { registerChatSystem } from './chat';
import { registerKeypress } from './keypress';
import { registerAdminSystem } from './admin';
import { registerStateBagGuard } from './core/statebag-guard';
import { registerSelfTarget } from './core/self-target';
import { registerNpcGuard } from './world/npc-guard'; // NPCGUARD 19.12.2026
import { registerUnderwater } from './world/underwater'; // 15.12.2026 Luft unter Wasser
import { registerWorldEntities } from './core/world-entities';
import { loadItemCatalog, registerInventory } from './inventory';
import { loadWeaponVariants } from './weapons/variants';
import { registerWeapons } from './weapons';
import { loadDeathData, registerDeath } from './death';
import { registerInteraction } from './interaction';
import { loadAtms, registerAtm } from './economy/atm';
import { registerPayment } from './economy/payment';
import { loadShops, registerShop } from './economy/shop';
import { loadVehicles, registerVehicles } from './vehicles';
import { loadDealers } from './vehicles/dealer';
import { loadTuning } from './vehicles/tuning';
import { loadSpeedCameras } from './vehicles/speedcam';
import { loadGarages, loadStolenImpounds } from './vehicles/garage';
import { loadHouses, registerHouses } from './housing/houses';
import { loadStorages, registerStorages } from './housing/storage';
import { registerBroker } from './housing/broker';
import { loadDoors, registerDoors } from './world/doors';
import { loadPlaces, registerPlaces } from './world/places';
import { registerElevators } from './world/elevator';
import { registerJumppointAdmin } from './world/jumppoint-admin';
import { registerJumppointBreak } from './world/jumppoint-break';
import { registerClock } from './world/clock';
import { registerCityhall } from './world/cityhall';
import { loadLottery, registerLottery } from './economy/lottery';
import { loadClothes, registerClothes } from './appearance/clothes';
import { loadFuel, registerFuel } from './vehicles/fuel';
import { registerPhoneData } from './phone/data';
import { loadNavigation, registerPhoneApps } from './phone/apps';
import { registerHandProps } from './character/hand-props';
import { loadGroups, registerPhoneGroups } from './phone/groups';
import { registerGroupCalls } from './phone/group-calls';
import { registerPhoneIsland } from './phone/island';
import { registerUiTheme } from './ui/theme';
import { registerSettingsPanel } from './admin/settings-panel';
import { loadSettings } from './core/server-settings';
import { registerPhoneCalls } from './phone/calls';
import { registerCallKeys } from './phone/call-keys';
import { registerPhoneService } from './phone/service';
import { registerPhoneBlocks } from './phone/blocks';
import { registerPhoneTones } from './phone/tones';
import { registerWhereis } from './phone/whereis';
import { loadFractions, registerFractionCore } from './fraction/core';
import { registerLockerEditor } from './fraction/locker-editor';
import { registerLaptopCore } from './laptop/core';
import { registerLaptopStreifen } from './laptop/streifen';
import { registerAkteArchive } from './laptop/akte-archive';
import { registerLaptopEinsatz } from './laptop/einsatz';
import { loadParagraphs, registerLaptopAkte } from './laptop/akte';
import { registerLaptopKennzeichen } from './laptop/kennzeichen';
import { registerLaptopRundmeldung } from './laptop/rundmeldung';
import { registerLaptopEmail } from './laptop/email';
import { registerLaptopSupport } from './laptop/support';
import { registerSupportPlayerWindow } from './laptop/support-player';
import { registerSupportMoneyflow } from './laptop/support-moneyflow';
import { registerSupportItemflow } from './laptop/support-itemflow'; // 14.12.2026 OPS2
import { registerSupportLifeinvader } from './laptop/support-lifeinvader';
import { registerMemberWindow } from './laptop/members';
import { registerLaptopServiceNumber } from './laptop/service-number';
import { checkServiceNumberIndex } from './fraction/service-number';
import { loadFractionRankRights, loadMemberRights } from './fraction/member-rights';
import { registerLaptopGifts } from './laptop/gifts';
import { registerRedeem } from './economy/redeem';
import { registerStarter } from './economy/starter';
import { registerDiscordInviteHint } from './auth/discord-invite-hint';
import { registerPromoteCommand } from './core/promote-command';
import { registerReferral } from './economy/referral';
import { loadBoomboxStations, registerBoombox } from './world/boombox';
import { loadLifeinvaderAds, registerLifeinvader } from './world/lifeinvader';
import { registerTaxi } from './world/taxi';
import { registerWedding } from './world/wedding';
import { registerLaptopVehicles } from './laptop/vehicles';
import { registerLaptopCompany } from './laptop/company';
import { registerLaptopDarknet } from './laptop/darknet';
import { registerLaptopLspd } from './laptop/lspd';
import { registerLaptopFib } from './laptop/fib';
import { registerLaptopGov } from './laptop/gov';
import { registerLaptopArmy } from './laptop/army';
import { registerLaptopLsmc } from './laptop/lsmc';
import { registerLaptopDriving } from './laptop/driving';
import { registerLaptopSpecial } from './laptop/special';
import { registerLaptopWarrants } from './laptop/warrants';
import { registerJustice } from './justice/app';
import { loadSearchWarrants } from './justice/search-warrants';
import { loadLawyerLicenses } from './justice/lawyer-registry';
import { registerLeitstelle } from './fraction/leitstelle';
import { registerCivilduty } from './fraction/civilduty';
import { registerHelicam } from './fraction/helicam';
import { loadCells, registerPrison } from './fraction/prison';
import { registerPlayerStates } from './character/states';
import { loadDrugDealers, registerDrugDealers } from './fraction/drug-dealer';
import { loadGangwarLocations, onShopFightEnd, registerGangwar } from './fraction/gangwar';
import { loadTerritories, registerTerritories } from './fraction/territories';
import { registerTutorial } from './character/tutorial';
import { loadRadarStations, registerRadar } from './fraction/air-sea-radar';
import { loadDealerClosures } from './fraction/dealer-closure';
import { loadSzenarios, registerSzenarios } from './fraction/szenario';
import { registerShopRob } from './economy/shoprob';
import { registerCrimeContracts } from './crime/contracts';
import { registerBurglary } from './crime/burglary';
import { loadFarming, registerFarming } from './economy/farming';
import { loadJobs, registerJobs } from './economy/jobs';
import { registerAutoRestart } from './admin/restart';
import { loadFishingSpots, registerFishing } from './economy/fishing';
import { loadItemSellers, registerItemSellers } from './economy/itemseller';
import { registerHunting } from './economy/hunting';
import { registerVoice } from './voice';
import { registerAnticheat } from './admin/anticheat';
import { registerAnticheatSystem } from './anticheat';
import { registerRightsPanel } from './admin/rights-panel';
import { loadCasino, registerCasino } from './economy/casino';
import { registerBusiness } from './business';
import { registerWeazelNews } from './business/weazel-news';
import { loadPaintball, registerPaintball } from './events/paintball';
import { registerHalloween } from './events/halloween';
import { registerQuickKeys } from './keypress/special';
import { registerPayday } from './economy/payday';
import { loadLoans, registerLoans } from './economy/loans';
import { registerDailyBonus } from './character/daily-bonus';
import { registerAchievements } from './character/achievements';
import { loadEventObjects, registerEventObjects } from './events/event-objects';
import { registerSeasonal } from './events/seasonal';
import { registerHolidays } from './events/holidays';
import { registerEventFramework } from './events/event-framework';
import { currentSeason, loadCalendar, registerCalendar } from './events/calendar';
import { loadRaces, registerRaces } from './races/races';
import { loadCompetitions, registerCompetitions } from './economy/competitions';
import { loadTraining, registerTraining } from './character/training';
import { registerLights } from './core/lights';
import { loadWeed, registerWeed } from './fraction/weed';
import { registerCamper } from './fraction/camper';
import { loadLaboratories, registerLaboratories } from './fraction/laboratory';
import { deleteStreifenByVehicle } from './fraction/streifen';
import { onVehicleRemoved } from './vehicles/vehicle';
import { loadStudios, registerStudios } from './appearance/studios';
import { registerWeaponCrafting } from './fraction/weapon-crafting';
import { loadAnimations, registerAnimationMenu } from './character/animation-menu';
import { registerDrunk } from './character/drunk';
import { registerOtherInventory } from './inventory/other';
import { registerTransport } from './interaction/transport';
import { registerServicePoints } from './world/service-points';
import { registerVehicleOccupants } from './vehicles/occupants';
import { registerToolItems } from './inventory/use/tools';
import { registerPlacedObjects } from './world/placed-objects';
import { registerVehicleItems } from './vehicles/vehicle-items';
import { loadChipPoints, registerChipTuning } from './vehicles/chiptuning'; // 19.12.2026 CHIPTUNE
import { registerVehicleMaintenance } from './vehicles/maintenance';
import { registerFieldItems } from './death/field-items';
import { registerFractionStorageSlot } from './fraction/storage-slot';
import { registerMonitoring, startMonitoring } from './core/monitoring';
import { registerOps, startOps } from './ops'; // 13.12.2026 OPS: Fehlertelemetrie, Wirtschaftsbericht, Support-Kontext
import { registerChecklist } from './devtools/checklist';
import { registerUpdateNotice } from './devtools/update-notice';
import { closeStaleDutySessions, registerDutyTime } from './fraction/duty-time';
import { registerLaptopDutyTime } from './laptop/duty-time';
import { registerServiceLog } from './fraction/service-log';
import { registerLaptopServiceLog } from './laptop/service-log';
import { registerUploads } from './uploads/uploads'; // 14.12.2026 UPLOAD
import { registerAcpBridge } from './acp/bridge'; // 17.12.2026 ACP
import { registerLaptopDefcon } from './fraction/defcon'; // 14.12.2026 DEFCON per Laptop
import { loadLaunderingPoints, registerLaundering } from './economy/laundering'; // 13.12.2026 CRIME2
import { loadSmuggling, registerSmuggling } from './economy/smuggling'; // 13.12.2026 CRIME2
import { loadFencePoints } from './crime/fence'; // 14.12.2026 CRIMEX
import { loadFenceClosures, registerFenceHeat } from './crime/fence-heat'; // 14.12.2026 HEAT2
import { loadCrashSites, registerCrashEvents } from './crime/crash-events'; // CRASH 15.12.2026
import { loadEvidence, registerEvidenceTransport } from './crime/evidence-transport'; // CRASH 15.12.2026
import { loadRankNames } from './fraction/rank-names'; // RANKNAMES 15.12.2026
import { loadArmyPatrol } from './fraction/army-patrol'; // 14.12.2026 ARMYPAT
import { registerGoals } from './character/goals'; // 14.12.2026 GOALS
import { registerBankStatement } from './economy/bank-statement'; // 14.12.2026 ECO2
import { registerTrade } from './economy/trade'; // 14.12.2026 ECO2
import { registerHouseViewing } from './housing/house-viewing'; // 14.12.2026 HOME2
import { loadCommunityGoal, registerCommunityGoal } from './events/community-goal'; // 14.12.2026 GOALS
import type { LoadStep, RegisterStep, StartStep } from './core/modules';
import { closeStaleActivitySessions, registerOrgActivity } from './fraction/org-activity';
import { registerLaptopOrgActivity } from './laptop/org-activity';
import { loadClothingPacks } from './assets/clothing-packs';
import { registerFractionManage } from './fraction/manage';
import { loadAdminRanks, registerAdminRanks } from './admin/ranks';

/**
 * Modul-Manifest des Servers (Architektur-Review 14.12.2026, Schwäche 4 „Modul-Manifest statt Handliste“).
 *
 * Bis Commit 30f2db9 standen alle Lade- und Registrierungsaufrufe als Handliste in main.ts. Jetzt beschreibt diese Datei
 * jeden Schritt als Eintrag; main.ts führt die Phasen nur noch aus (Typen und Ablauf: core/modules.ts).
 *
 * Warum EINE zentrale Datei statt eines Eintrags je Systemdatei:
 * - Die Startreihenfolge ist Verhalten (L-/F10-Tasten-Ketten, Hook-Listen, playerDropped-Reihenfolge, Spawn-Reihenfolge
 *   der Weltobjekte). Verteilt auf ~60 Systemdateien wäre sie nur noch über Importreihenfolge bestimmt – unsichtbar und
 *   leicht zu verändern. Hier ist sie an einer Stelle lesbar und per Test (tests/server-modules.test.ts) gegen die
 *   Reihenfolge von 30f2db9 abgesichert.
 * - Eine Umstellung aller Systemdateien wäre eine Änderung an ~60 unabhängigen Dateien gleichzeitig (CLAUDE.md §8).
 *
 * Regeln:
 * - Neue Systeme hier eintragen (LOAD_STEPS / REGISTER_STEPS / START_STEPS). Ein Test schlägt fehl, wenn eine exportierte
 *   register…/load…-Funktion nirgends aufgerufen wird.
 * - Die Reihenfolge der Arrays IST die Ausführungsreihenfolge. `after` sortiert nichts um, sondern dokumentiert belegte
 *   Abhängigkeiten (Test: checkStepOrder). Die Liste der `after`-Angaben ist NICHT vollständig – im Zweifel die bestehende
 *   Reihenfolge nicht verändern.
 * - Ladeschritte sind standardmäßig fatal (Fehler → Start bricht ab, wie bisher). `optional: true` + `failMessage` nur
 *   dort, wo ein Fehler bewusst nur das eine System stilllegt.
 * - Keine Parallelisierung der Ladephase (Begründung: docs/phase2/ARCHITECTURE.md §6): viele Lader loggen selbst, spawnen
 *   Weltobjekte/Blips oder lesen gemeinsame Tabellen; Log- und Spawn-Reihenfolge blieben sonst nicht stabil.
 */
const log = createLogger('main'); // gleicher Bereich wie bisher in main.ts – Startmeldungen bleiben unverändert

/** Ladephase (Bestand: Load-Ordner, *.cs) – nach den Migrationen, vor den Verbindungen; Spieler brauchen die Daten. */
export const LOAD_STEPS: readonly LoadStep[] = [
  { name: 'admin-ranks-load', optional: true, failMessage: 'Adminränge nicht geladen (Grundränge gelten)', load: async (db) => log.info(`Adminränge: ${await loadAdminRanks(db)} geladen`) }, // ADMINRANG 17.12.2026
  { name: 'rank-rights', load: (db) => loadRankRights(db) }, // nach admin-ranks-load: Mindestränge sind Rang-IDs (ADMINLEITER)
  { name: 'member-rights', load: async (db) => log.info(`Fraktions-Einzelrechte: ${await loadMemberRights(db)} vergeben`) },
  { name: 'fraction-rank-rights', optional: true, failMessage: 'Fraktions-Rangrechte nicht geladen (Vorgaben gelten)', load: async (db) => log.info(`Fraktions-Rangrechte: ${await loadFractionRankRights(db)} abweichende Schwellen`) }, // FRAKRECHTE 16.12.2026
  // DUTY: offene Dienstabschnitte eines Absturzes mit dem letzten Herzschlag schließen (keine Phantomstunden)
  {
    name: 'duty-time-stale',
    optional: true,
    failMessage: 'Dienstzeiten: offene Abschnitte nicht geschlossen',
    load: async (db) => log.info(`Dienstzeiten: ${await closeStaleDutySessions(db)} offene Abschnitte geschlossen`),
  },
  // ORGACT: offene Aktivitätsabschnitte eines Absturzes mit dem letzten Herzschlag schließen
  { name: 'org-activity-stale', optional: true, failMessage: 'Aktivität: offene Abschnitte nicht geschlossen', load: async (db) => log.info(`Aktivität: ${await closeStaleActivitySessions(db)} offene Abschnitte geschlossen`) },
  // V058: eindeutiger Index der Dienstnummern vorhanden? (fehlt nur bei Dubletten in der DB – dann Warnung)
  { name: 'service-number-index', optional: true, failMessage: 'Prüfung des Dienstnummer-Index fehlgeschlagen', load: () => checkServiceNumberIndex() },
  { name: 'heat', load: async (db) => log.info(`Heat: ${await loadHeat(db)} Einträge geladen`) },
  // ARMYPAT 14.12.2026 (V093): Army-Streifendienst-Freigabe + zuletzt ausgerufene DEFCON-Stufe; Fehler → Freigabe nach DEFCON-Regel aus Standardstufe
  { name: 'army-patrol', optional: true, failMessage: 'Army-Streifendienst-Freigabe nicht geladen', load: async (db) => log.info(`Army-Streifendienst: ${await loadArmyPatrol(db)}`) },
  { name: 'dealer-closures', load: async (db) => log.info(`Händler-Schließungen: ${await loadDealerClosures(db)} geladen`) },
  { name: 'radar-stations', load: async (db) => log.info(`Radarstationen: ${await loadRadarStations(db)} geladen`) },
  // CRIME2 (13.12.2026): ein Fehler legt nur Wäscher/Schmuggel still, nicht den Server
  { name: 'laundering', optional: true, failMessage: 'Geldwäscher nicht geladen', load: async (db) => log.info(`Geldwäscher: ${await loadLaunderingPoints(db)} Punkte geladen`) },
  {
    name: 'smuggling',
    optional: true,
    failMessage: 'Schmuggelrouten nicht geladen',
    load: async (db) => {
      const s = await loadSmuggling(db);
      log.info(`Schmuggel: ${s.routes} Routen, ${s.zones} Radarzonen geladen`);
    },
  },
  { name: 'chiptuning', optional: true, failMessage: 'Chip-Tuning-Händler nicht geladen', load: async (db) => log.info(`Chip-Tuning: ${await loadChipPoints(db)} Händler geladen`) }, // 19.12.2026 CHIPTUNE
  { name: 'fence', optional: true, failMessage: 'Hehler-Standorte nicht geladen', load: async (db) => log.info(`Hehler: ${await loadFencePoints(db)} Standorte geladen`) },
  { name: 'rank-names', optional: true, failMessage: 'Eigene Rangbezeichnungen nicht geladen (eingebaute gelten)', load: async (db) => log.info(`Rangbezeichnungen: ${await loadRankNames(db)} eigene geladen`) }, // RANKNAMES 15.12.2026
  { name: 'evidence', optional: true, failMessage: 'Beweismittel-Bestand nicht geladen', load: async (db) => log.info(`Asservaten: ${await loadEvidence(db)} Beweismittelboxen unterwegs`) }, // CRASH 15.12.2026
  { name: 'crash-sites', optional: true, failMessage: 'Absturzorte nicht geladen', load: async (db) => log.info(`Absturz: ${await loadCrashSites(db)} Orte geladen`) }, // CRASH 15.12.2026
  { name: 'fence-closure', optional: true, failMessage: 'Hehler-Schließungen nicht geladen', load: async (db) => log.info(`Hehler-Schließungen: ${await loadFenceClosures(db)} geladen`) },
  { name: 'ac-settings', load: (db) => loadAcSettings(db) },
  { name: 'balance', load: (db) => loadBalance(db) },
  { name: 'item-catalog', load: (db) => loadItemCatalog(db) },
  // WAFFEN2 Etappe 4: Waffen-Items mit Aufsätzen (nach dem Item-Katalog)
  { name: 'weapon-variants', optional: true, failMessage: 'Waffen mit Aufsätzen nicht geladen (wirken wie die Basis-Waffe)', load: async (db) => log.info(`Waffen mit Aufsätzen: ${await loadWeaponVariants(db)} Items`) },
  { name: 'death', load: (db) => loadDeathData(db) },
  { name: 'atms', load: (db) => loadAtms(db) },
  { name: 'shops', load: (db) => loadShops(db) },
  { name: 'vehicles', load: (db) => loadVehicles(db) },
  { name: 'garages', load: (db) => loadGarages(db) },
  {
    name: 'stolen-impounds', // 13.12.2026: gestohlen verwahrte Fahrzeuge (Gebühr entfällt)
    load: async (db) => {
      const stolenImpounds = await loadStolenImpounds(db);
      if (stolenImpounds > 0) log.info(`Verwahrstelle: ${stolenImpounds} gestohlene Fahrzeuge ohne Gebühr`);
    },
  },
  { name: 'loans', load: async (db) => log.info(`Kredite: ${await loadLoans(db)} offen`) }, // 13.12.2026: offene Kredite (Sperren, Payday-Raten)
  { name: 'search-warrants', load: async (db) => log.info(`Durchsuchungsbeschlüsse: ${await loadSearchWarrants(db)} gültig`) }, // 13.12.2026: DOJ-Paket (justice/search-warrants.ts)
  { name: 'lawyer-licenses', load: async (db) => log.info(`Anwaltszulassungen: ${await loadLawyerLicenses(db)} gültig`) }, // 14.12.2026: Anwalt unter „Lizenzen“ (justice/lawyer-registry.ts)
  { name: 'dealers', load: (db) => loadDealers(db) },
  { name: 'tuning', load: (db) => loadTuning(db) },
  { name: 'speed-cameras', load: (db) => loadSpeedCameras(db) },
  { name: 'houses', load: (db) => loadHouses(db) },
  { name: 'storages', load: (db) => loadStorages(db) },
  { name: 'doors', load: (db) => loadDoors(db) },
  { name: 'places', load: (db) => loadPlaces(db) },
  { name: 'clothes', load: (db) => loadClothes(db) },
  { name: 'fuel', load: (db) => loadFuel(db) },
  { name: 'fractions', load: (db) => loadFractions(db) },
  { name: 'paragraphs', load: (db) => loadParagraphs(db) },
  { name: 'prison-cells', load: (db) => loadCells(db) },
  { name: 'drug-dealers', load: (db) => loadDrugDealers(db) },
  { name: 'gangwar-locations', load: (db) => loadGangwarLocations(db) },
  { name: 'territories', load: async (db) => log.info(`Gebiete: ${await loadTerritories(db)} Besitzeinträge geladen`) },
  { name: 'szenarios', load: (db) => loadSzenarios(db) },
  { name: 'farming', load: (db) => loadFarming(db) },
  { name: 'jobs', load: (db) => loadJobs(db) },
  { name: 'fishing-spots', load: (db) => loadFishingSpots(db) },
  { name: 'item-sellers', load: (db) => loadItemSellers(db) },
  { name: 'casino', load: (db) => loadCasino(db) },
  { name: 'paintball', load: (db) => loadPaintball(db) },
  { name: 'event-objects', load: (db) => loadEventObjects(db) },
  { name: 'training', load: (db) => loadTraining(db) },
  { name: 'boombox-stations', load: async (db) => log.info(`Boombox-Sender: ${await loadBoomboxStations(db)} geladen`) },
  { name: 'weed', load: (db) => loadWeed(db) },
  { name: 'laboratories', load: (db) => loadLaboratories(db) },
  { name: 'navigation', load: () => loadNavigation() }, // liest über db() – wie bisher ohne Parameter
  { name: 'phone-groups', load: async (db) => log.info(`Handy-Gruppen: ${await loadGroups(db)} geladen`) },
  { name: 'server-settings', load: async (db) => log.info(`Server-Einstellungen: ${await loadSettings(db)} abweichend vom Standard`) },
  { name: 'studios', load: (db) => loadStudios(db) },
  { name: 'animations', load: (db) => loadAnimations(db) },
  // Staatslotterie: laufende Ziehung (13.12.2026); ein Fehler legt nur die Lotterie still, nicht den Server
  { name: 'lottery', optional: true, failMessage: 'Staatslotterie nicht geladen – Verkauf und Ziehung ruhen', load: (db) => loadLottery(db) },
  { name: 'lifeinvader', load: async (db) => log.info(`Lifeinvader: ${await loadLifeinvaderAds(db)} aktive Anzeigen geladen`) },
  // Kalender (13.12.2026): ein Fehler legt nur den Kalender still (keine Effekte), nicht den Server
  {
    name: 'calendar',
    optional: true,
    failMessage: 'Kalender nicht geladen – Termine und Effekte ruhen',
    load: async (db) => log.info(`Kalender: ${await loadCalendar(db)} laufende/kommende Termine geladen`),
  },
  // Rennstrecken (13.12.2026): ein Fehler legt nur die Rennen still
  { name: 'races', optional: true, failMessage: 'Rennstrecken nicht geladen – Rennen ruhen', load: async (db) => log.info(`Rennstrecken: ${await loadRaces(db)} geladen`) },
  // Wettbewerbe (13.12.2026): laufendes Turnier; ein Fehler legt nur das Turnier still (Wochenwertung läuft im Takt)
  { name: 'competitions', optional: true, failMessage: 'Wettbewerbe: laufendes Turnier nicht geladen', load: (db) => loadCompetitions(db) },
  { name: 'community-goal', optional: true, failMessage: 'Gemeinschaftsziel nicht geladen – der Takt versucht es erneut', load: async (db) => log.info(`Gemeinschaftsziel: ${await loadCommunityGoal(db)}`) },
  // CLOTHORDER 16.12.2026 (V112): Kleidungs-Packs in fester Reihenfolge starten – vor dem Annehmen von Verbindungen
  { name: 'clothing-packs', optional: true, failMessage: 'Kleidungs-Packs nicht gestartet – Reihenfolge prüfen', load: async (db) => log.info(await loadClothingPacks(db)) },
];

/**
 * Registrierung aller Systeme (Events, Befehle, Hooks, Timer) – läuft nach der Ladephase und VOR den playerJoining/
 * playerDropped-Handlern aus main.ts: die playerDropped-Handler der Systeme laufen so vor dem Entfernen aus dem Register.
 */
export const REGISTER_STEPS: readonly RegisterStep[] = [
  { name: 'statebag-guard', register: () => registerStateBagGuard() },
  { name: 'self-target', register: () => registerSelfTarget() },
  { name: 'underwater', register: () => registerUnderwater() }, // 15.12.2026: world.underwaterSeconds → GlobalState
  { name: 'npc-guard', register: () => registerNpcGuard() }, // NPCGUARD 19.12.2026
  { name: 'world-entities', register: () => registerWorldEntities() },
  { name: 'login', register: () => registerLogin() },
  { name: 'character-lifecycle', register: () => registerCharacterLifecycle() },
  { name: 'character-creator', register: () => registerCharacterCreator() },
  { name: 'chat', register: () => registerChatSystem() },
  { name: 'keypress', register: () => registerKeypress() },
  { name: 'admin', register: () => registerAdminSystem() },
  { name: 'inventory', register: () => registerInventory() },
  { name: 'weapons', register: () => registerWeapons() },
  { name: 'death', register: () => registerDeath() },
  { name: 'interaction', register: () => registerInteraction() },
  { name: 'atm', register: () => registerAtm() },
  { name: 'bank-statement', register: () => registerBankStatement() }, // 14.12.2026 ECO2: Kontoauszug 30 Tage (Handy/ATM)
  { name: 'trade', register: () => registerTrade() }, // 14.12.2026 ECO2: sicherer Tausch (/tausch, X-Menü „Tauschen“)
  { name: 'payment', register: () => registerPayment() },
  { name: 'shop', register: () => registerShop() },
  // Fahrzeuge registrieren u. a. die L-Taste „vehicle“ und über registerTuning den F10-Handler „tuning“
  { name: 'vehicles', register: () => registerVehicles() },
  { name: 'houses', register: () => registerHouses() },
  { name: 'houseViewing', register: () => registerHouseViewing() }, // HOME2 14.12.2026 Hausbesichtigung
  { name: 'storages', register: () => registerStorages() },
  { name: 'broker', register: () => registerBroker() },
  { name: 'doors', register: () => registerDoors() },
  { name: 'places', register: () => registerPlaces() },
  // ELEVATOR 19.12.2026: gekoppelte Jumppoints mit Stockwerk-Menü
  { name: 'elevator', register: () => registerElevators() },
  { name: 'jumppointAdmin', register: () => registerJumppointAdmin() },
  { name: 'jumppointBreak', register: () => registerJumppointBreak() },
  { name: 'clock', register: () => registerClock() },
  { name: 'cityhall', register: () => registerCityhall() },
  { name: 'lottery', register: () => registerLottery() }, // Staatslotterie (13.12.2026)
  { name: 'clothes', register: () => registerClothes() },
  { name: 'fuel', register: () => registerFuel() },
  { name: 'phone-data', register: () => registerPhoneData() },
  { name: 'phone-apps', register: () => registerPhoneApps() },
  { name: 'hand-props', register: () => registerHandProps() },
  { name: 'phone-groups', register: () => registerPhoneGroups() },
  { name: 'group-calls', register: () => registerGroupCalls() },
  { name: 'phone-island', register: () => registerPhoneIsland() },
  { name: 'ui-theme', register: () => registerUiTheme() },
  { name: 'settings-panel', register: () => registerSettingsPanel() },
  { name: 'phone-calls', register: () => registerPhoneCalls() },
  { name: 'call-keys', register: () => registerCallKeys() },
  { name: 'phone-service', register: () => registerPhoneService() },
  // PHONE2 16.12.2026: Nummern blockieren, Klingel-/SMS-Ton, „Wo ist?“
  { name: 'phone-blocks', register: () => registerPhoneBlocks() },
  { name: 'phone-tones', register: () => registerPhoneTones() },
  { name: 'phone-whereis', register: () => registerWhereis() },
  { name: 'fraction-core', register: () => registerFractionCore() },
  { name: 'fraction-locker', register: () => registerLockerEditor() }, // WAFFEN2 19.12.2026: Ausrüstungsschrank-Editor
  { name: 'laptop-core', register: () => registerLaptopCore() },
  { name: 'laptop-streifen', register: () => registerLaptopStreifen() },
  { name: 'akte-archive', register: () => registerAkteArchive() },
  { name: 'laptop-einsatz', register: () => registerLaptopEinsatz() },
  { name: 'laptop-akte', register: () => registerLaptopAkte() },
  { name: 'laptop-kennzeichen', register: () => registerLaptopKennzeichen() },
  { name: 'laptop-rundmeldung', register: () => registerLaptopRundmeldung() },
  { name: 'laptop-email', register: () => registerLaptopEmail() },
  { name: 'laptop-support', register: () => registerLaptopSupport() },
  { name: 'support-player-window', register: () => registerSupportPlayerWindow() },
  { name: 'support-moneyflow', register: () => registerSupportMoneyflow() }, // 13.12.2026: Geldfluss-Auswertung im Support-Laptop
  { name: 'support-itemflow', register: () => registerSupportItemflow() }, // 14.12.2026 OPS2: Item-Fluss-Auswertung im Support-Laptop
  { name: 'support-lifeinvader', register: () => registerSupportLifeinvader() }, // 13.12.2026: Lifeinvader-Moderation im Support-Laptop
  { name: 'member-window', register: () => registerMemberWindow() },
  // Dienstnummer im Verwaltungs-Tab der Fraktions-Laptops (13.12.2026, laptop/service-number.ts)
  { name: 'laptop-service-number', register: () => registerLaptopServiceNumber() },
  { name: 'laptop-gifts', register: () => registerLaptopGifts() },
  { name: 'redeem', register: () => registerRedeem() },
  // STARTER 17.12.2026: Startpaket je Account, Login-Bonus, Closed-Alpha-Teilnahme
  { name: 'starter', register: () => registerStarter() },
  { name: 'referral', register: () => registerReferral() },
  // INVITEHINT 18.12.2026: Hinweis bei nicht zugestellter Discord-Einladung (DMs zulassen)
  { name: 'discord-invite-hint', register: () => registerDiscordInviteHint() },
  { name: 'promote-command', register: () => registerPromoteCommand() }, // PROMOTECMD: Konsolenbefehl „freigabe“
  // WRL-06
  { name: 'lifeinvader', register: () => registerLifeinvader() },
  { name: 'wedding', register: () => registerWedding() },
  { name: 'boombox', register: () => registerBoombox() },
  { name: 'taxi', register: () => registerTaxi() },
  { name: 'laptop-vehicles', register: () => registerLaptopVehicles() },
  { name: 'laptop-company', register: () => registerLaptopCompany() },
  { name: 'laptop-darknet', register: () => registerLaptopDarknet() },
  { name: 'laptop-lspd', register: () => registerLaptopLspd() },
  { name: 'laptop-fib', register: () => registerLaptopFib() },
  { name: 'laptop-gov', register: () => registerLaptopGov() },
  { name: 'laptop-army', register: () => registerLaptopArmy() },
  { name: 'laptop-defcon', register: () => registerLaptopDefcon() }, // 14.12.2026 DEFCON per Laptop: laptop_defcon_set (seit 16.12.2026 nur Streifen-App; Push über streifen-overview.ts)
  { name: 'org-activity', register: () => registerOrgActivity() }, // 14.12.2026 ORGACT: Aktivität Gangs/Firmen (Abgleich 60 s im Speicher, Herzschlag 5 min, Aufbewahrung)
  { name: 'laptop-org-activity', register: () => registerLaptopOrgActivity() }, // 14.12.2026 ORGACT: Darknet/Firma → „Aktivität“
  { name: 'laptop-lsmc', register: () => registerLaptopLsmc() },
  { name: 'laptop-driving', register: () => registerLaptopDriving() },
  { name: 'laptop-special', register: () => registerLaptopSpecial() },
  { name: 'laptop-warrants', register: () => registerLaptopWarrants() },
  { name: 'justice', register: () => registerJustice() }, // 13.12.2026: DOJ-Paket – Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse (Laptop „Justiz“)
  { name: 'leitstelle', register: () => registerLeitstelle() },
  { name: 'civilduty', register: () => registerCivilduty() },
  { name: 'helicam', register: () => registerHelicam() },
  { name: 'prison', register: () => registerPrison() },
  { name: 'player-states', register: () => registerPlayerStates() },
  { name: 'drug-dealers', register: () => registerDrugDealers() },
  { name: 'fraction-manage', register: () => registerFractionManage() }, // 17.12.2026 FRAKVERW: /fraktionadmin + /settings (anlegen, bearbeiten, archivieren)
  { name: 'admin-ranks', register: () => registerAdminRanks() }, // ADMINRANG 17.12.2026: /adminrang + /settings → Adminränge
  { name: 'heat', register: () => registerHeat() },
  // F10-Kette (keypress/press-f10.ts): erster Handler mit true gewinnt, Bestand: Tuning vor Dealer-Erpressung/Razzia/Schutzgeld
  { name: 'gangwar', register: () => registerGangwar(), after: ['vehicles'] },
  { name: 'territories', register: () => registerTerritories() }, // Gang-Gebiete (12.12.2026)
  { name: 'tutorial', register: () => registerTutorial() }, // Einsteiger-Tutorial (12.12.2026)
  { name: 'radar', register: () => registerRadar() },
  { name: 'szenarios', register: () => registerSzenarios() },
  { name: 'shoprob', register: () => registerShopRob() },
  { name: 'crime-contracts', register: () => registerCrimeContracts() }, // 13.12.2026 CRIME1: anonymes Auftragsbrett (Laptop „Auftragsbrett“, /auftrag)
  { name: 'burglary', register: () => registerBurglary() }, // 13.12.2026 CRIME1: Hauseinbruch mit Dietrich (NPC-Beute, stiller Alarm)
  { name: 'fence-heat', register: () => registerFenceHeat() }, // 14.12.2026 HEAT2: F10 „Hehler hochnehmen“, Ped-Abgleich
  { name: 'farming', register: () => registerFarming() },
  { name: 'jobs', register: () => registerJobs() },
  { name: 'fishing', register: () => registerFishing() },
  { name: 'item-sellers', register: () => registerItemSellers() },
  { name: 'hunting', register: () => registerHunting() },
  { name: 'voice', register: () => registerVoice() },
  { name: 'admin-anticheat', register: () => registerAnticheat() },
  { name: 'anticheat', register: () => registerAnticheatSystem() },
  { name: 'rights-panel', register: () => registerRightsPanel() },
  { name: 'balance', register: () => registerBalance() },
  { name: 'casino', register: () => registerCasino() },
  { name: 'business', register: () => registerBusiness() },
  { name: 'weazel-news', register: () => registerWeazelNews() }, // 13.12.2026: Weazel News als Firma (Handy-App, Werbeplätze)
  { name: 'paintball', register: () => registerPaintball() },
  { name: 'lights', register: () => registerLights() },
  { name: 'training', register: () => registerTraining() },
  { name: 'halloween', register: () => registerHalloween() },
  { name: 'quick-keys', register: () => registerQuickKeys() },
  { name: 'payday', register: () => registerPayday() },
  { name: 'loans', register: () => registerLoans() }, // 13.12.2026: Finanzierung/Kredite (Autohaus, Immobilien)
  { name: 'daily-bonus', register: () => registerDailyBonus() },
  { name: 'achievements', register: () => registerAchievements(onShopFightEnd) }, // 13.12.2026: Erfolge (Profil-App, /erfolge; ohne Geld-/Itembelohnung)
  { name: 'event-objects', register: () => registerEventObjects() },
  { name: 'seasonal', register: () => registerSeasonal() },
  { name: 'holidays', register: () => registerHolidays() },
  { name: 'event-framework', register: () => registerEventFramework() },
  { name: 'calendar', register: () => registerCalendar() }, // 13.12.2026: Saison- und Event-Kalender (Handy-App „Kalender“, Effekte, /kalender)
  { name: 'races', register: () => registerRaces() }, // 13.12.2026 RACE: Rennstrecken mit Bestzeiten (/strecke, E am Start, Handy-App „Rennen“)
  { name: 'competitions', register: () => registerCompetitions(currentSeason) }, // 13.12.2026: Wettbewerbe Angeln/Jagd (Handy-App „Wettbewerbe“, /wettbewerb, /turnier; Saison nur lesend)
  { name: 'goals', register: () => registerGoals() }, // 14.12.2026 GOALS: Tages-/Wochenziele (Profil-App, /ziele)
  { name: 'community-goal', register: () => registerCommunityGoal() }, // 14.12.2026 GOALS: Gemeinschaftsziel (Kalender-Effekt, /gemeinschaftsziel)
  { name: 'auto-restart', register: () => registerAutoRestart() },
  { name: 'weed', register: () => registerWeed() },
  { name: 'camper', register: () => registerCamper() },
  // L-Kette (keypress/press-l.ts): gleiche Stufe Jumppoint wie places → Einfügereihenfolge entscheidet (Jumppoints zuerst)
  { name: 'laboratories', register: () => registerLaboratories(), after: ['places'] },
  // Streifen der Fraktions-Laptops: gelöschtes Fahrzeug entfernt seine Streife (bisher Einzeiler in registerSystems)
  { name: 'streifen-vehicle-removed', register: () => onVehicleRemoved((v) => deleteStreifenByVehicle(v.id)) },
  { name: 'studios', register: () => registerStudios() },
  { name: 'weapon-crafting', register: () => registerWeaponCrafting() },
  { name: 'animation-menu', register: () => registerAnimationMenu() },
  { name: 'drunk', register: () => registerDrunk() },
  { name: 'other-inventory', register: () => registerOtherInventory() },
  { name: 'transport', register: () => registerTransport() },
  { name: 'service-points', register: () => registerServicePoints() },
  { name: 'vehicle-occupants', register: () => registerVehicleOccupants() },
  { name: 'tool-items', register: () => registerToolItems() },
  { name: 'placed-objects', register: () => registerPlacedObjects() },
  { name: 'vehicle-items', register: () => registerVehicleItems() },
  { name: 'chiptuning', register: () => registerChipTuning() }, // 19.12.2026 CHIPTUNE
  { name: 'vehicle-maintenance', register: () => registerVehicleMaintenance() }, // 13.12.2026 MAINT: Fahrzeugwartung (Ölwechsel/Reifen, X-Menü „Wartung“)
  { name: 'field-items', register: () => registerFieldItems() },
  { name: 'fraction-storage-slot', register: () => registerFractionStorageSlot() },
  { name: 'monitoring', register: () => registerMonitoring() },
  { name: 'ops', register: () => registerOps() }, // 13.12.2026 OPS: /fehler, /wirtschaft, Support-Kontext an Tickets
  { name: 'checklist', register: () => registerChecklist() }, // 13.12.2026: Ingame-Testcheckliste (/checkliste, nur Testserver)
  { name: 'update-notice', register: () => registerUpdateNotice() }, // UPDATEHUD 16.12.2026: Update-Hinweis im HUD (nur Testserver)
  { name: 'duty-time', register: () => registerDutyTime() }, // 13.12.2026 DUTY: Dienstzeiterfassung Staatsfraktionen (Minutentakt, Aufbewahrung)
  { name: 'laptop-duty-time', register: () => registerLaptopDutyTime() }, // 13.12.2026 DUTY: Laptop-Reiter „Dienstzeiten“
  { name: 'service-log', register: () => registerServiceLog() }, // 14.12.2026 LAPSTAFF: Dienstprotokoll – tägliches Aufräumen (V094)
  { name: 'laptop-service-log', register: () => registerLaptopServiceLog() }, // 14.12.2026 LAPSTAFF: Verwaltung → „Protokoll“
  { name: 'uploads', register: () => registerUploads() }, // 14.12.2026 UPLOAD: Bild-Upload vom PC (HTTP /islandv/img/, upload_image, /bildloeschen, nächtliches Aufräumen)
  { name: 'acp-bridge', register: () => registerAcpBridge() }, // 17.12.2026 ACP: Web-ACP → Spielserver (signiert, ADR-049)
  { name: 'laundering', register: () => registerLaundering() }, // 13.12.2026 CRIME2: Schwarzgeld, /waschen, /waschadmin
  { name: 'crash-events', register: () => registerCrashEvents() },
  { name: 'evidence-transport', register: () => registerEvidenceTransport() }, // CRASH 15.12.2026: Asservaten-LKW // CRASH 15.12.2026: MAZ/Heli-Absturz, Militärkiste, /absturzadmin
  { name: 'smuggling', register: () => registerSmuggling() }, // 13.12.2026 CRIME2: Schmuggel See/Luft, Army-Radar, /schmuggel, /schmuggeladmin
];

/** Startphase – nach `world.ready = true` (main.ts), danach folgen announceTuning und die Startmeldung. */
export const START_STEPS: readonly StartStep[] = [
  // CORE-04: Vollbackup beim Start und alle 4 Stunden (Main.cs: am Ende des Starts)
  { name: 'database-backup', start: () => registerDatabaseBackup() },
  { name: 'log-retention', start: () => registerLogRetention() }, // Log-Aufbewahrung (12.12.2026): täglich 05:00, nur mit Sicherung < 24 h
  // Server-Monitoring (12.12.2026): Kennzahlen alle 60 s, Konsole alle 5 min, Warnungen per Webhook
  { name: 'monitoring', start: () => startMonitoring() },
  { name: 'ops', start: () => startOps() }, // 13.12.2026 OPS: Fehlerzähler alle 60 s in log_client_error, Tagesbericht Wirtschaft (Planer im Minutentakt)
];
