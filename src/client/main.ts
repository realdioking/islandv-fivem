import { onEvent } from './core/events';
import { windows } from './core/nui';
import { initBootstrap } from './modules/bootstrap';
import { initCam } from './modules/cam';
import { initCharSelect } from './modules/charselect';
import { initCreator } from './modules/creator';
import { initSkin } from './modules/skin';
import { initVoiceRequired } from './modules/voice-required';
import { initVoiceDiag } from './modules/voice-diag';
import { initAssetCheck } from './modules/asset-check';
import { initLogin } from './modules/login';
import { initHud } from './modules/hud';
import { initChat } from './modules/chat';
import { initNativeUi } from './modules/nativeui';
import { initInventory } from './modules/inventory';
import { initWeapons } from './modules/weapons';
import { initAttachment } from './modules/attachment';
import { initHandProps } from './modules/hand-props';
import { initVoice } from './modules/voice';
import { initAnticheat } from './modules/anticheat';
import { initRights } from './modules/rights';
import { initBalance } from './modules/balance';
import { initSettingsPanel } from './modules/settings-panel';
import { initChecklist } from './modules/checklist';
import { initUpdateNotice } from './modules/update-notice';
import { initCommandHelp } from './modules/command-help';
import { initFractionVehicles } from './modules/fraction-vehicles';
import { initCasino } from './modules/casino';
import { initBusiness } from './modules/business';
import { initPaintball } from './modules/paintball';
import { initRaces } from './modules/races';
import { initLights } from './modules/lights';
import { initJobs } from './modules/jobs';
import { initFarming } from './modules/farming';
import { initHunting } from './modules/hunting';
import { initTheftRoadside } from './modules/theft-roadside';
import { initCrashWrecks } from './modules/crash-wrecks';
import { initEconomy } from './modules/economy';
import { initInteraction } from './modules/interaction';
import { initVehicles } from './modules/vehicles';
import { initHousing } from './modules/housing';
import { initBoombox } from './modules/boombox';
import { initGangwar } from './modules/gangwar';
import { initPlaces } from './modules/places';
import { initVehicleJump } from './modules/vehicle-jump';
import { initMapDiag } from './modules/map-diag';
import { initClock } from './modules/clock';
import { initAppearance } from './modules/appearance';
import { initFuel } from './modules/fuel';
import { initPhone } from './modules/phone';
import { initPhoneIsland } from './modules/phone-island';
import { initTutorial } from './modules/tutorial';
import { initLaptop } from './modules/laptop';
import { initZones } from './modules/zones';
import { initRadar } from './modules/radar';
import { initLeitstelle } from './modules/leitstelle';
import { initHelicam } from './modules/helicam';
import { initDeath } from './modules/death';
import { initAnimation } from './modules/animation';
import { initKeybinds } from './modules/keybinds';
import { initControls } from './modules/controls';
import { initAdminNametags } from './modules/admin-nametags';
import { initNoclip } from './modules/noclip';
import { initCpjail } from './modules/cpjail';
import { initWorld } from './modules/world';
import { initWorldRules } from './modules/world-rules';
import { initVehicleOccupants } from './modules/vehicle-occupants';
import { initSirenControl } from './modules/siren-control'; // SIRENE-E 19.12.2026
import { initGameIcons } from './modules/game-icons'; // WAFFEN2 19.12.2026: Waffenbilder aus dem Spiel
import { initVehicleLockFeedback } from './modules/vehicle-lock-feedback';
import { initSpikeStrips } from './modules/spike-strips';
import { localPlayer } from './core/player-state';
import { initOps } from './modules/ops';

/** Einstieg des Client-Skripts. Systemmodule werden in Phase 3 welleweise ergänzt. */
windows.init();
localPlayer.init();
initOps(); // 13.12.2026 OPS: Fehlertelemetrie Client/Oberfläche, Support-Kontext (früh, damit Fehler der übrigen Module erfasst werden)
initHud();
initCam();
initLogin();
initCharSelect();
initSkin();
initCreator();
initChat();
initNativeUi();
initInventory();
initWeapons();
initAnimation();
initKeybinds();
initControls();
initAdminNametags(); // ADMINTAG 15.12.2026: Nametags im Admindienst
initNoclip();
initCpjail();
initWorld();
initWorldRules();
initVehicleOccupants();
initSirenControl();
initGameIcons();
initVehicleLockFeedback();
initSpikeStrips();
initBootstrap();
initDeath();
initInteraction();
initVehicles();
initHousing();
initBoombox();
initGangwar();
initPlaces();
initVehicleJump();
initMapDiag();
initClock();
initAppearance();
initFuel();
initPhone();
initPhoneIsland();
initTutorial();
initLaptop();
initZones();
initRadar();
initLeitstelle();
initHelicam();
initEconomy();
initJobs();
initFarming();
initHunting();
initTheftRoadside();
initCrashWrecks();
initAttachment();
initHandProps();
initVoice();
initVoiceRequired(); // VOICEREQ 15.12.2026
initVoiceDiag(); // VOICEDIAG 15.12.2026
initAssetCheck(); // ASSETS 16.12.2026: /assetcheck
initAnticheat();
initRights();
initBalance();
initSettingsPanel();
initChecklist(); // 13.12.2026: Ingame-Testcheckliste (/checkliste)
initUpdateNotice(); // UPDATEHUD 16.12.2026: Update-Hinweis im HUD (nur Testserver)
initCommandHelp(); // CMDSUI 14.12.2026: /befehle-Fenster
initFractionVehicles();
initCasino();
initBusiness();
initPaintball();
initRaces(); // 13.12.2026 RACE: Rennstrecken (Checkpoints/HUD nur Anzeige, Handy-App „Rennen“)
initLights();

// RAGE-Skala 0–100 → GTA 100–200 (RAGE rechnete intern ebenso um); 0 = tot.
onEvent('iv:core:setHealth', (value: number) => {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  SetEntityHealth(PlayerPedId(), v <= 0 ? 0 : 100 + v);
});
