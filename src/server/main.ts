import { loadHeat, registerHeat } from './fraction/heat';
import { registerDatabaseBackup, runBackup } from './core/backup';
import { registerLogRetention } from './core/log-retention';
import { loadConfig } from './core/config';
import { Database, setDb } from './core/db';
import { clearPlayerEventState } from './core/events';
import { createLogger, setDebug } from './core/logger';
import { runMigrations } from './core/migrations';
import { loadRankRights } from './core/rights';
import { announceTuning, quickTest } from './core/tuning';
import { loadAcSettings } from './anticheat/settings';
import { loadBalance, registerBalance } from './balance';
import { players } from './core/player';
import { MIGRATIONS } from './migrations';
import { registerConnectionChecks } from './auth/connect';
import { world } from './core/world';
import { registerLogin } from './auth/login';
import { registerCharacterLifecycle } from './character/lifecycle';
import { registerCharacterCreator } from './character/creator';
import { registerChatSystem } from './chat';
import { registerKeypress } from './keypress';
import { registerAdminSystem } from './admin';
import { registerStateBagGuard } from './core/statebag-guard';
import { registerSelfTarget } from './core/self-target';
import { registerWorldEntities } from './core/world-entities';
import { loadItemCatalog, registerInventory } from './inventory';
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
import { loadFractions, registerFractionCore } from './fraction/core';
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
import { registerSupportLifeinvader } from './laptop/support-lifeinvader';
import { registerMemberWindow } from './laptop/members';
import { registerLaptopServiceNumber } from './laptop/service-number';
import { checkServiceNumberIndex } from './fraction/service-number';
import { loadMemberRights } from './fraction/member-rights';
import { registerLaptopGifts } from './laptop/gifts';
import { registerRedeem } from './economy/redeem';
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
import { registerVehicleMaintenance } from './vehicles/maintenance';
import { registerFieldItems } from './death/field-items';
import { registerFractionStorageSlot } from './fraction/storage-slot';
import { registerMonitoring, startMonitoring } from './core/monitoring';
import { registerOps, startOps } from './ops'; // 13.12.2026 OPS: Fehlertelemetrie, Wirtschaftsbericht, Support-Kontext
import { registerChecklist } from './devtools/checklist';
import { closeStaleDutySessions, registerDutyTime } from './fraction/duty-time';
import { registerLaptopDutyTime } from './laptop/duty-time';
import { loadLaunderingPoints, registerLaundering } from './economy/laundering'; // 13.12.2026 CRIME2
import { loadSmuggling, registerSmuggling } from './economy/smuggling'; // 13.12.2026 CRIME2
import { loadFencePoints } from './crime/fence'; // 14.12.2026 CRIMEX

/**
 * Einstieg der Serverressource (Ersatz für Main.OnResourceStart).
 * Systeme werden in Phase 3 welleweise hier registriert (siehe MIGRATION_PLAN).
 */
const log = createLogger('main');

/**
 * Alle Systeme registrieren (Events, Befehle, Hooks, Timer). Eigene Funktion, damit ein Test den vollständigen
 * Satz ohne Datenbank durchlaufen kann (Doppelregistrierungen, Event-Abdeckung).
 */
export function registerSystems(): void {
  // Systeme zuerst registrieren: ihre playerDropped-Handler laufen vor dem Entfernen aus dem Register.
  registerStateBagGuard();
  registerSelfTarget();
  registerWorldEntities();
  registerLogin();
  registerCharacterLifecycle();
  registerCharacterCreator();
  registerChatSystem();
  registerKeypress();
  registerAdminSystem();
  registerInventory();
  registerWeapons();
  registerDeath();
  registerInteraction();
  registerAtm();
  registerPayment();
  registerShop();
  registerVehicles();
  registerHouses();
  registerStorages();
  registerBroker();
  registerDoors();
  registerPlaces();
  registerClock();
  registerCityhall();
  registerLottery(); // Staatslotterie (13.12.2026)
  registerClothes();
  registerFuel();
  registerPhoneData();
  registerPhoneApps();
  registerHandProps();
  registerPhoneGroups();
  registerGroupCalls();
  registerPhoneIsland();
  registerUiTheme();
  registerSettingsPanel();
  registerPhoneCalls();
  registerCallKeys();
  registerPhoneService();
  registerFractionCore();
  registerLaptopCore();
  registerLaptopStreifen();
  registerAkteArchive();
  registerLaptopEinsatz();
  registerLaptopAkte();
  registerLaptopKennzeichen();
  registerLaptopRundmeldung();
  registerLaptopEmail();
  registerLaptopSupport();
  registerSupportPlayerWindow();
  registerSupportMoneyflow(); // 13.12.2026: Geldfluss-Auswertung im Support-Laptop
  registerSupportLifeinvader(); // 13.12.2026: Lifeinvader-Moderation im Support-Laptop
  registerMemberWindow();
  // Dienstnummer im Verwaltungs-Tab der Fraktions-Laptops (13.12.2026, laptop/service-number.ts)
  registerLaptopServiceNumber();
  registerLaptopGifts();
  registerRedeem();
  // WRL-06
  registerLifeinvader();
  registerWedding();
  registerBoombox();
  registerTaxi();
  registerLaptopVehicles();
  registerLaptopCompany();
  registerLaptopDarknet();
  registerLaptopLspd();
  registerLaptopFib();
  registerLaptopGov();
  registerLaptopArmy();
  registerLaptopLsmc();
  registerLaptopDriving();
  registerLaptopSpecial();
  registerLaptopWarrants();
  registerJustice(); // 13.12.2026: DOJ-Paket – Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse (Laptop „Justiz“)
  registerLeitstelle();
  registerCivilduty();
  registerHelicam();
  registerPrison();
  registerPlayerStates();
  registerDrugDealers();
  registerHeat();
  registerGangwar();
  registerTerritories(); // Gang-Gebiete (12.12.2026)
  registerTutorial(); // Einsteiger-Tutorial (12.12.2026)
  registerRadar();
  registerSzenarios();
  registerShopRob();
  registerCrimeContracts(); // 13.12.2026 CRIME1: anonymes Auftragsbrett (Laptop „Auftragsbrett“, /auftrag)
  registerBurglary(); // 13.12.2026 CRIME1: Hauseinbruch mit Dietrich (NPC-Beute, stiller Alarm)
  registerFarming();
  registerJobs();
  registerFishing();
  registerItemSellers();
  registerHunting();
  registerVoice();
  registerAnticheat();
  registerAnticheatSystem();
  registerRightsPanel();
  registerBalance();
  registerCasino();
  registerBusiness();
  registerWeazelNews(); // 13.12.2026: Weazel News als Firma (Handy-App, Werbeplätze)
  registerPaintball();
  registerLights();
  registerTraining();
  registerHalloween();
  registerQuickKeys();
  registerPayday();
  registerLoans(); // 13.12.2026: Finanzierung/Kredite (Autohaus, Immobilien)
  registerDailyBonus();
  registerAchievements(onShopFightEnd); // 13.12.2026: Erfolge (Profil-App, /erfolge; ohne Geld-/Itembelohnung)
  registerEventObjects();
  registerSeasonal();
  registerHolidays();
  registerEventFramework();
  registerCalendar(); // 13.12.2026: Saison- und Event-Kalender (Handy-App „Kalender“, Effekte, /kalender)
  registerRaces(); // 13.12.2026 RACE: Rennstrecken mit Bestzeiten (/strecke, E am Start, Handy-App „Rennen“)
  registerCompetitions(currentSeason); // 13.12.2026: Wettbewerbe Angeln/Jagd (Handy-App „Wettbewerbe“, /wettbewerb, /turnier; Saison nur lesend)
  registerAutoRestart();
  registerWeed();
  registerCamper();
  registerLaboratories();
  onVehicleRemoved((v) => deleteStreifenByVehicle(v.id));
  registerStudios();
  registerWeaponCrafting();
  registerAnimationMenu();
  registerDrunk();
  registerOtherInventory();
  registerTransport();
  registerServicePoints();
  registerVehicleOccupants();
  registerToolItems();
  registerPlacedObjects();
  registerVehicleItems();
  registerVehicleMaintenance(); // 13.12.2026 MAINT: Fahrzeugwartung (Ölwechsel/Reifen, X-Menü „Wartung“)
  registerFieldItems();
  registerFractionStorageSlot();
  registerMonitoring();
  registerOps(); // 13.12.2026 OPS: /fehler, /wirtschaft, Support-Kontext an Tickets
  registerChecklist(); // 13.12.2026: Ingame-Testcheckliste (/checkliste, nur Testserver)
  registerDutyTime(); // 13.12.2026 DUTY: Dienstzeiterfassung Staatsfraktionen (Minutentakt, Aufbewahrung)
  registerLaptopDutyTime(); // 13.12.2026 DUTY: Laptop-Reiter „Dienstzeiten“
  registerLaundering(); // 13.12.2026 CRIME2: Schwarzgeld, /waschen, /waschadmin
  registerSmuggling(); // 13.12.2026 CRIME2: Schmuggel See/Luft, Army-Radar, /schmuggel, /schmuggeladmin
}

async function start(): Promise<void> {
  const config = loadConfig();
  setDebug(config.debug);
  log.info('IslandV wird gestartet …');

  const db = Database.connect(config.mysqlUrl, 'islandv_gameserver');
  setDb(db);
  const applied = await runMigrations(db, MIGRATIONS, GetConvar('islandv_migrate_structural', 'false') === 'true', () => runBackup(new Date(), 'vor-migration'));
  log.info(applied.length ? `Migrationen angewendet: ${applied.join(', ')}` : 'Datenbankschema aktuell');

  // Lader (Load/*.cs) – vor den Verbindungen, Spieler brauchen die Daten
  await loadRankRights(db);
  log.info(`Fraktions-Einzelrechte: ${await loadMemberRights(db)} vergeben`);
  // DUTY: offene Dienstabschnitte eines Absturzes mit dem letzten Herzschlag schließen (keine Phantomstunden)
  await closeStaleDutySessions(db)
    .then((n) => log.info(`Dienstzeiten: ${n} offene Abschnitte geschlossen`))
    .catch((e: unknown) => log.error('Dienstzeiten: offene Abschnitte nicht geschlossen', e));
  // V058: eindeutiger Index der Dienstnummern vorhanden? (fehlt nur bei Dubletten in der DB – dann Warnung)
  await checkServiceNumberIndex().catch((e: unknown) => log.error('Prüfung des Dienstnummer-Index fehlgeschlagen', e));
  log.info(`Heat: ${await loadHeat(db)} Einträge geladen`);
  log.info(`Händler-Schließungen: ${await loadDealerClosures(db)} geladen`);
  log.info(`Radarstationen: ${await loadRadarStations(db)} geladen`);
  // CRIME2 (13.12.2026): ein Fehler legt nur Wäscher/Schmuggel still, nicht den Server
  await loadLaunderingPoints(db)
    .then((n) => log.info(`Geldwäscher: ${n} Punkte geladen`))
    .catch((e: unknown) => log.error('Geldwäscher nicht geladen', e));
  await loadSmuggling(db)
    .then((s) => log.info(`Schmuggel: ${s.routes} Routen, ${s.zones} Radarzonen geladen`))
    .catch((e: unknown) => log.error('Schmuggelrouten nicht geladen', e));
  await loadFencePoints(db)
    .then((n) => log.info(`Hehler: ${n} Standorte geladen`))
    .catch((e: unknown) => log.error('Hehler-Standorte nicht geladen', e));
  await loadAcSettings(db);
  await loadBalance(db);
  await loadItemCatalog(db);
  await loadDeathData(db);
  await loadAtms(db);
  await loadShops(db);
  await loadVehicles(db);
  await loadGarages(db);
  const stolenImpounds = await loadStolenImpounds(db); // 13.12.2026: gestohlen verwahrte Fahrzeuge (Gebühr entfällt)
  if (stolenImpounds > 0) log.info(`Verwahrstelle: ${stolenImpounds} gestohlene Fahrzeuge ohne Gebühr`);
  log.info(`Kredite: ${await loadLoans(db)} offen`); // 13.12.2026: offene Kredite (Sperren, Payday-Raten)
  log.info(`Durchsuchungsbeschlüsse: ${await loadSearchWarrants(db)} gültig`); // 13.12.2026: DOJ-Paket (justice/search-warrants.ts)
  await loadDealers(db);
  await loadTuning(db);
  await loadSpeedCameras(db);
  await loadHouses(db);
  await loadStorages(db);
  await loadDoors(db);
  await loadPlaces(db);
  await loadClothes(db);
  await loadFuel(db);
  await loadFractions(db);
  await loadParagraphs(db);
  await loadCells(db);
  await loadDrugDealers(db);
  await loadGangwarLocations(db);
  log.info(`Gebiete: ${await loadTerritories(db)} Besitzeinträge geladen`);
  await loadSzenarios(db);
  await loadFarming(db);
  await loadJobs(db);
  await loadFishingSpots(db);
  await loadItemSellers(db);
  await loadCasino(db);
  await loadPaintball(db);
  await loadEventObjects(db);
  await loadTraining(db);
  log.info(`Boombox-Sender: ${await loadBoomboxStations(db)} geladen`);
  await loadWeed(db);
  await loadLaboratories(db);
  await loadNavigation();
  log.info(`Handy-Gruppen: ${await loadGroups(db)} geladen`);
  log.info(`Server-Einstellungen: ${await loadSettings(db)} abweichend vom Standard`);
  await loadStudios(db);
  await loadAnimations(db);
  // Staatslotterie: laufende Ziehung (13.12.2026); ein Fehler legt nur die Lotterie still, nicht den Server
  await loadLottery(db).catch((e) => log.error('Staatslotterie nicht geladen – Verkauf und Ziehung ruhen', e));
  log.info(`Lifeinvader: ${await loadLifeinvaderAds(db)} aktive Anzeigen geladen`);
  // Kalender (13.12.2026): ein Fehler legt nur den Kalender still (keine Effekte), nicht den Server
  await loadCalendar(db)
    .then((n) => log.info(`Kalender: ${n} laufende/kommende Termine geladen`))
    .catch((e) => log.error('Kalender nicht geladen – Termine und Effekte ruhen', e));
  // Rennstrecken (13.12.2026): ein Fehler legt nur die Rennen still
  await loadRaces(db)
    .then((n) => log.info(`Rennstrecken: ${n} geladen`))
    .catch((e) => log.error('Rennstrecken nicht geladen – Rennen ruhen', e));
  // Wettbewerbe (13.12.2026): laufendes Turnier; ein Fehler legt nur das Turnier still (Wochenwertung läuft im Takt)
  await loadCompetitions(db).catch((e) => log.error('Wettbewerbe: laufendes Turnier nicht geladen', e));

  registerSystems();

  on('playerJoining', () => {
    players.get(source);
  });
  on('playerDropped', () => {
    const p = players.remove(source);
    if (p) clearPlayerEventState(p);
  });

  world.ready = true;
  // CORE-04: Vollbackup beim Start und alle 4 Stunden (Main.cs: am Ende des Starts)
  registerDatabaseBackup();
  registerLogRetention(); // Log-Aufbewahrung (12.12.2026): täglich 05:00, nur mit Sicherung < 24 h
  // Server-Monitoring (12.12.2026): Kennzahlen alle 60 s, Konsole alle 5 min, Warnungen per Webhook
  startMonitoring();
  startOps(); // 13.12.2026 OPS: Fehlerzähler alle 60 s in log_client_error, Tagesbericht Wirtschaft (Planer im Minutentakt)
  announceTuning();
  log.info(`IslandV gestartet (${config.testServer ? (quickTest() ? 'Testmodus, Schnellmodus' : 'Testmodus') : 'Livemodus'})`);
}

// Verbindungsprüfung sofort registrieren; bis Datenbank und Migrationen bereit sind, wird abgewiesen.
registerConnectionChecks();

/**
 * 13.12.2026 – Auffangnetz für Promise-Ablehnungen ohne catch (z. B. `void asyncFn()` mit DB-Fehler): bisher gingen sie still
 * verloren bzw. landeten ohne Bereich in der Konsole. Jetzt mit Stacktrace im Log; der Server läuft weiter. Kein Ersatz für
 * Fehlerbehandlung am Aufrufer – jeder Eintrag hier ist ein Fehler, der dort behoben werden sollte.
 */
process.on('unhandledRejection', (reason) => {
  log.error('Unbehandelte Promise-Ablehnung', reason instanceof Error ? reason.stack ?? reason : reason);
});

on('onResourceStart', (name: string) => {
  if (name !== GetCurrentResourceName()) return;
  start().catch((e) => {
    log.error('Start fehlgeschlagen – Ressource wird nicht betrieben', e);
  });
});
