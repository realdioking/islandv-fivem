import { callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent, reapplyFocus, windows } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { EMPTY_SLOT_TEXT, slotTitles } from './animation';
import { phoneRinging } from './phone-island';
import { SELF_TARGET_STATE_KEY } from '../../shared/self-target';

/**
 * PLY-05 Client – X-Menü (module/keybind X, module/player/player.js getPlayerItems, module/window/x-menu)
 * und Tragen (module/player/carry.js).
 *
 * X gedrückt halten: Blick-Raycast (12 m) auf eine Person → Menü; Auswahl per Maus, beim Loslassen von X wird
 * der Befehl mit der Account-ID des Ziels an den Server geschickt. Auf ein Fahrzeug: Fahrzeugmenü mit der
 * Fahrzeug-ID (State Bag „id“); im Fahrzeug: Innenmenü ohne Ziel.
 */
const BURN_SPOTS = [
  [3595.4275, 3661.9956, 33.87175],
  [3595.922, 3669.8435, 33.8718],
] as const;
const TATTOO_CLINIC = [-450.6693, -322.2885, 34.910816] as const;
const RAY_LENGTH = 12;

export interface MenuItem {
  id: number;
  title: string;
  image: string;
  command: string;
}

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
function vehicleInRange(range: number): boolean {
  const pos = GetEntityCoords(PlayerPedId(), false);
  return (GetGamePool('CVehicle') as number[]).some((v) => dist(GetEntityCoords(v, false), pos) <= range);
}

/** player.getPlayerItems – Slots wie im Bestand: 10 = Tragen, ab 11 rollenabhängig */
export function playerMenuItems(ctx: { fractionID: number; fmedic: boolean; atClinic: boolean; vehicle8: boolean; vehicle10: boolean }): MenuItem[] {
  const m: MenuItem[] = [
    { id: 1, title: 'Exit', image: 'close.png', command: '' },
    { id: 2, title: 'Personalausweis', image: 'give_id.png', command: 'menu_ped_showPersonalID' },
    { id: 3, title: 'Lizenzen', image: 'give_id.png', command: 'menu_ped_showLicense' },
    { id: 4, title: 'Geld geben', image: 'give_money.png', command: 'menu_ped_giveMoney' },
  ];
  if (ctx.fractionID === 1 && ctx.atClinic) m.push({ id: 5, title: 'Tattoentfernung', image: 'tattoo.png', command: 'menu_ped_tattoo' });
  else m.push({ id: 5, title: 'Festnehmen', image: 'cuff.png', command: 'menu_ped_cuff' });
  m.push(
    { id: 6, title: 'Durchsuchen', image: 'search.png', command: 'menu_ped_searchPerson' },
    { id: 7, title: 'Stabilisieren', image: 'revive.png', command: 'menu_ped_stabilisate' },
    { id: 8, title: 'Gegenstand geben', image: 'add.png', command: 'menu_ped_giveItem' },
    { id: 9, title: 'Schlüssel geben', image: 'give_key.png', command: 'menu_ped_giveKey' },
    { id: 10, title: 'Tragen', image: 'revive.png', command: 'menu_ped_carry' },
  );
  const i = 11;
  if (ctx.fractionID === 1 || ctx.fmedic) {
    if (ctx.vehicle8) m.push({ id: i, title: 'Einladen', image: 'ambulance.png', command: 'menu_ped_putInRTW' });
    else m.push({ id: i, title: 'Versorgen', image: 'defibrillator.png', command: 'menu_ped_revive' });
  } else if (ctx.fractionID === 2 || ctx.fractionID === 3 || ctx.fractionID === 6) {
    if (ctx.vehicle10) m.push({ id: i, title: 'Einladen', image: 'door.png', command: 'menu_ped_put_in_vehicle' });
    else m.push({ id: i, title: 'Einsperren', image: 'prison.png', command: 'menu_ped_put_in_cell' });
  } else if (ctx.fractionID === 0 || ctx.fractionID >= 11) {
    m.push({ id: i, title: 'Sicht verändern', image: 'bag.png', command: 'menu_ped_put_bag_on_head' });
  }
  // ECO2 14.12.2026: sicherer Tausch (Server economy/trade.ts prüft alles)
  m.push({ id: m.length + 1, title: 'Tauschen', image: 'moneybag.png', command: 'menu_ped_trade' });
  return m;
}

/** player.getVehicleItemsIn */
export function vehicleInItems(ctx: { fractionID: number; fmedic: boolean; atBurnSpot: boolean }): MenuItem[] {
  const m: MenuItem[] = [
    { id: 1, title: 'Exit', image: 'close.png', command: '' },
    { id: 2, title: 'Schließen/Öffnen', image: 'lock.png', command: 'menu_in_veh_openCar' },
    { id: 3, title: 'Motor An/Aus', image: 'engine.png', command: 'menu_in_veh_engineCar' },
    { id: 4, title: 'Rauswerfen', image: 'eject.png', command: 'menu_in_veh_eject' },
    { id: 5, title: 'Motorhaube', image: 'motor.png', command: 'menu_in_veh_motor' },
    { id: 6, title: 'Einparken', image: 'park.png', command: 'menu_in_veh_ParkIn' },
  ];
  if (ctx.fractionID === 1 || ctx.fmedic) m.push({ id: 7, title: 'Ausladen', image: 'ambulance.png', command: 'menu_ped_putInHospital' });
  if ([2, 3, 6].includes(ctx.fractionID) && ctx.atBurnSpot) m.push({ id: 7, title: 'Gegenstände zerstören', image: 'deleteItems.png', command: 'menu_veh_deleteInventory' });
  m.push({ id: 8, title: 'Wartung', image: 'car.png', command: 'menu_in_veh_maintenance' }); // 13.12.2026 MAINT
  return m;
}

/** player.getVehicleItemsOut */
export function vehicleOutItems(ctx: { fractionID: number; fractionRank: number }): MenuItem[] {
  const m: MenuItem[] = [
    { id: 1, title: 'Exit', image: 'close.png', command: '' },
    { id: 2, title: 'Schließen/Öffnen', image: 'lock.png', command: 'menu_veh_openCar' },
    { id: 3, title: 'Info', image: 'info.png', command: 'menu_veh_information' },
    { id: 4, title: 'Kofferraum', image: 'trunk.png', command: 'menu_veh_openTrunk' },
    { id: 5, title: 'Tanken', image: 'fuelstation.png', command: 'menu_veh_fillFuel' },
    { id: 6, title: 'Einparken', image: 'park.png', command: 'menu_veh_ParkIn' },
  ];
  // FRAKRECHTE 16.12.2026: Rang/Einzelrecht „Abschleppen“ prüft der Server (garage.ts tow, Recht towService, Vorgabe Rang 3) –
  // die Rangschwelle ist je Fraktion änderbar, deshalb zeigt der Client den Punkt allen DMV-Mitgliedern
  if (ctx.fractionID === 4) m.push({ id: 7, title: 'Abschleppen', image: 'tow.png', command: 'menu_veh_tow' });
  if (ctx.fractionID === 4) m.push({ id: 8, title: 'Abmelden', image: 'plate.png', command: 'menu_veh_unplate' });
  m.push({ id: 9, title: 'Wartung', image: 'car.png', command: 'menu_veh_maintenance' }); // 13.12.2026 MAINT: Kilometer, Ölwechsel/Reifen
  return m;
}

/** Blick-Raycast von der Spielkamera; liefert das getroffene Entity oder 0 */
/** N-Menü (player.js getAnimItems) */
export function animMenuItems(titles: string[]): MenuItem[] {
  return [
    { id: 1, title: 'Animation Abbrechen', image: 'close.png', command: 'menu_Anim_StopAnim' },
    ...titles.map((title, i) => ({ id: i + 2, title, image: title === EMPTY_SLOT_TEXT ? 'dot.png' : 'anim.png', command: `menu_Anim_Play${i + 1}` })),
  ];
}

function lookAtEntity(): number {
  const [cx, cy, cz] = GetGameplayCamCoord();
  const [rx, , rz] = GetGameplayCamRot(2);
  const pitch = (rx * Math.PI) / 180;
  const yaw = (rz * Math.PI) / 180;
  const dir = [-Math.sin(yaw) * Math.abs(Math.cos(pitch)), Math.cos(yaw) * Math.abs(Math.cos(pitch)), Math.sin(pitch)];
  const ray = StartExpensiveSynchronousShapeTestLosProbe(cx, cy, cz, cx + dir[0]! * RAY_LENGTH, cy + dir[1]! * RAY_LENGTH, cz + dir[2]! * RAY_LENGTH, -1, PlayerPedId(), 7);
  const [, hit, , , entity] = GetShapeTestResult(ray);
  return hit && entity && DoesEntityExist(entity) ? entity : 0;
}

let menuOpen = false;
let animMenu = false;
/** N-Animationsmenü offen: Laufen bleibt erlaubt (Betreiberwunsch 12.12.2026, modules/controls.ts) */
export const animMenuOpen = (): boolean => menuOpen && animMenu;
/** Befehl ohne Ziel: Innenmenü im Fahrzeug und N-Menü (Bestand: callRemote(menuCommand)) */
let menuInVehicle = false;
function closeMenu(): void {
  menuOpen = false;
  animMenu = false;
  windows.window = '';
  callComponent('XMenu', 'dismiss', [], true);
  SetNuiFocusKeepInput(false);
  SetNuiFocus(false, false);
  player.menuCommand = '';
}
/**
 * Audit 12.12.2026: XMenu wurde vom Server durch ein anderes Fenster ersetzt (Tod, PaymentSelection, CreateChar) –
 * Menüzustand verwerfen, ohne das neue Fenster zu schließen; Fokus wieder dem Fenstermanager überlassen.
 */
function dropReplacedMenu(): void {
  menuOpen = false;
  animMenu = false;
  player.menuCommand = '';
  reapplyFocus();
}

function showMenu(items: MenuItem[], inVehicle: boolean): void {
  menuInVehicle = inVehicle;
  windows.showWindow('XMenu', JSON.stringify(items));
  windows.window = 'XMenu';
  menuOpen = true;
  // RAGE: Cursor sichtbar, Tasten kommen weiter an (sonst erreicht das Loslassen von X das Spiel nicht)
  SetNuiFocus(true, true);
  SetNuiFocusKeepInput(true);
}

/** Testserver-Schalter „Aktionen an sich selbst“ (Server setzt GlobalState; geprüft wird nur serverseitig) */
const selfTargetOn = (): boolean => GlobalState[SELF_TARGET_STATE_KEY] === true;

/** Personenmenü für die Person mit dieser Account-ID (anderer Spieler oder – Testserver – man selbst) */
function showPersonMenu(accId: number, pos: readonly number[]): void {
  if (!(accId > 0)) return;
  player.interactionID = accId;
  showMenu(
    playerMenuItems({
      fractionID: player.fractionID,
      fmedic: Boolean(player.fmedic),
      atClinic: dist(pos, TATTOO_CLINIC) <= 3.5,
      vehicle8: vehicleInRange(8),
      vehicle10: vehicleInRange(10),
    }),
    false,
  );
}

function openPersonMenu(): void {
  player.clearAFK();
  // Testserver: gefesselt öffnet X nur das eigene Menü (zum Lösen über „Festnehmen“)
  const cuffedSelf = player.cuffed && selfTargetOn();
  if (player.dead || (player.cuffed && !cuffedSelf) || player.working || player.chat) return;
  player.menuCommand = '';
  if (windows.window !== '' || menuOpen) return;
  const pos = GetEntityCoords(PlayerPedId(), false);
  if (IsPedInAnyVehicle(PlayerPedId(), false)) {
    if (cuffedSelf) return;
    showMenu(vehicleInItems({ fractionID: player.fractionID, fmedic: Boolean(player.fmedic), atBurnSpot: BURN_SPOTS.some((b) => dist(pos, b) <= 5) }), true);
    return;
  }
  const ent = cuffedSelf ? 0 : lookAtEntity();
  if (!ent) {
    // Testserver: ohne Blickziel (Blick ins Leere) das Personenmenü für sich selbst
    if (selfTargetOn()) showPersonMenu(Number(LocalPlayer.state.id), pos);
    return;
  }
  if (IsEntityAVehicle(ent)) {
    const vehId = Number(Entity(ent).state.id);
    if (!(vehId > 0)) return;
    player.interactionID = vehId;
    showMenu(vehicleOutItems({ fractionID: player.fractionID, fractionRank: player.fractionRank }), false);
    return;
  }
  if (!IsEntityAPed(ent) || !IsPedAPlayer(ent)) return;
  const serverId = GetPlayerServerId(NetworkGetPlayerIndexFromPed(ent));
  showPersonMenu(Number(Player(serverId).state.id), pos);
}

/** N gedrückt: Animationsmenü – Befehl ohne Ziel (Bestand brauchte eine vorherige X-Interaktion, A-02) */
function openAnimMenu(): void {
  player.clearAFK();
  // Klingelt das Handy: N lehnt ab (Betreiberwunsch 12.12.2026) – statt Animationsmenü
  if (phoneRinging() && !player.chat) {
    callRemote('smartphone_keyAnswer', false);
    return;
  }
  if (IsPedInAnyVehicle(PlayerPedId(), false)) return;
  if (player.dead || player.cuffed || player.working || player.training || player.chat) return;
  player.menuCommand = '';
  if (windows.window !== '' || menuOpen) return;
  showMenu(animMenuItems(slotTitles()), true);
  animMenu = true;
}

function releaseMenu(): void {
  if (!menuOpen) return;
  if (windows.window !== 'XMenu') return dropReplacedMenu(); // Audit 12.12.2026
  const cmd = player.menuCommand;
  if (cmd !== '' && menuInVehicle) callRemote(cmd);
  else if (cmd !== '' && player.interactionID > 0) callRemote(cmd, player.interactionID);
  closeMenu();
}

/* ---------- Tragen ---------- */
const CARRY_DICT = 'missfinale_c2mcs_1';
const CARRY_ANIM = 'fin_c2_mcs_1_camman';
const CARRIED_DICT = 'nm';
const CARRIED_ANIM = 'firemans_carry';
let beingCarried = false;
let carrierServerId = -1;
/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 3): eigener State Bag `isCarrying` zwischengespeichert (Handler auf den
 * eigenen Bag) statt ihn im Frame-Tick jeden Frame zu lesen. Gesetzt nur vom Server (interaction/carry.ts).
 */
let carrying = false;

/* ---------- Gefesselt-Haltung (15.12.2026) ---------- */
export const CUFF_DICT = 'mp_arresting';
export const CUFF_ANIM = 'idle';
/** Laufende Festnahme-/Löse-Animationen des Gefesselten – die Haltung wartet, bis sie vorbei sind */
const ARREST_ANIMS: [string, string][] = [
  ['mp_arrest_paired', 'crook_p2_back_right'],
  ['mp_arresting', 'arrest_on_floor_front_left_b'],
  ['mp_arresting', 'b_uncuff'],
];
export interface CuffPoseState {
  cuffed: boolean;
  dead: boolean;
  carried: boolean;
  inVehicle: boolean;
  ragdoll: boolean;
  playingPose: boolean;
  playingArrest: boolean;
}
/**
 * Betreibermeldung 15.12.2026 (Festgenommener ohne Animation): Gefesselte halten die Hände auf dem Rücken. Fällt die
 * Haltung weg (Ragdoll, Stoß, fremdes ClearPedTasks, Dictionary-Wettlauf), setzt der Client sie wieder – nicht tot,
 * getragen, im Fahrzeug oder während der Festnahme-Animation selbst.
 */
export function cuffPoseNeeded(s: CuffPoseState): boolean {
  return s.cuffed && !s.dead && !s.carried && !s.inVehicle && !s.ragdoll && !s.playingPose && !s.playingArrest;
}

function cuffPoseTick(ped: number): void {
  const need = cuffPoseNeeded({
    cuffed: player.cuffed,
    dead: player.dead || IsEntityDead(ped),
    carried: beingCarried,
    inVehicle: IsPedInAnyVehicle(ped, true),
    ragdoll: IsPedRagdoll(ped),
    playingPose: IsEntityPlayingAnim(ped, CUFF_DICT, CUFF_ANIM, 3),
    playingArrest: ARREST_ANIMS.some(([d, n]) => IsEntityPlayingAnim(ped, d, n, 3)),
  });
  if (!need) return;
  RequestAnimDict(CUFF_DICT);
  if (HasAnimDictLoaded(CUFF_DICT)) TaskPlayAnim(ped, CUFF_DICT, CUFF_ANIM, 4.0, -4.0, -1, 49, 0, false, false, false);
}

/**
 * UNCUFFANIM 15.12.2026 (Betreiber: „nachdem ich jemanden gefesselt habe und loslasse, kann die Person sich wieder bewegen,
 * aber die Animation läuft immer noch“): Die Gefesselt-Haltung läuft als Oberkörper-Schleife (Flag 49) und blieb neben der
 * Entfessel-Animation bestehen – der Server stoppte nur die zuletzt gestartete Animation (b_uncuff). Beim Lösen endet die
 * Haltung jetzt sofort; nach der Entfessel-Animation werden beide Reste beendet, falls die Person nicht erneut gefesselt ist.
 */
export const UNCUFF_CLEANUP_MS = 5500;
export const UNCUFF_LEFTOVERS: readonly (readonly [string, string])[] = [
  [CUFF_DICT, CUFF_ANIM],
  ['mp_arresting', 'b_uncuff'],
];
function clearCuffLeftovers(onlyPose: boolean): void {
  if (player.cuffed) return;
  const ped = PlayerPedId();
  for (const [d, n] of onlyPose ? UNCUFF_LEFTOVERS.slice(0, 1) : UNCUFF_LEFTOVERS) {
    if (IsEntityPlayingAnim(ped, d, n, 3)) StopAnimTask(ped, d, n, 2.0);
  }
}

function carryTick(): void {
  const ped = PlayerPedId();
  if (carrying) {
    RequestAnimDict(CARRY_DICT);
    if (HasAnimDictLoaded(CARRY_DICT) && !IsEntityPlayingAnim(ped, CARRY_DICT, CARRY_ANIM, 3)) TaskPlayAnim(ped, CARRY_DICT, CARRY_ANIM, 8.0, 1.0, -1, 49, 0, false, false, false);
  }
  cuffPoseTick(ped);
  if (!beingCarried) return;
  const pl = GetPlayerFromServerId(carrierServerId);
  if (pl === -1) return;
  const carrier = GetPlayerPed(pl);
  RequestAnimDict(CARRIED_DICT);
  if (HasAnimDictLoaded(CARRIED_DICT) && !IsEntityPlayingAnim(ped, CARRIED_DICT, CARRIED_ANIM, 3)) TaskPlayAnim(ped, CARRIED_DICT, CARRIED_ANIM, 8.0, 1.0, -1, 33, 0, false, false, false);
  if (!IsEntityAttachedToEntity(ped, carrier)) AttachEntityToEntity(ped, carrier, 0, 0.15, 0.27, 0.63, 0.5, 0.5, 0.0, false, false, false, false, 2, false);
}

export function initInteraction(): void {
  bindKey('xmenu', 'Interaktionsmenü', 'X', openPersonMenu, releaseMenu);
  bindKey('animmenu', 'Animationsmenü', 'N', openAnimMenu, releaseMenu);
  onEvent('menu_sendCMD', (cmd: string) => (player.menuCommand = String(cmd ?? '')));
  onEvent('player_setCuffed', (value: boolean) => {
    if (value) return;
    setTimeout(() => clearCuffLeftovers(true), 50); // nach player-state (cuffed = false)
    setTimeout(() => clearCuffLeftovers(false), UNCUFF_CLEANUP_MS);
  });

  onEvent('player_carried_start', (carrier: number) => {
    beingCarried = true;
    carrierServerId = Number(carrier);
  });
  onEvent('player_carried_stop', () => {
    beingCarried = false;
    carrierServerId = -1;
    const ped = PlayerPedId();
    DetachEntity(ped, true, false);
    ClearPedTasks(ped);
  });
  onEvent('player_carry_stop', () => ClearPedTasks(PlayerPedId()));
  carrying = LocalPlayer.state.isCarrying === true;
  AddStateBagChangeHandler('isCarrying', `player:${GetPlayerServerId(PlayerId())}`, (_bag: string, _key: string, value: unknown) => {
    carrying = value === true;
  });
  setInterval(carryTick, 1500);

  setTick(() => {
    // Audit 12.12.2026: ersetztes XMenu sperrt sonst dauerhaft Kamera und Angriff
    if (menuOpen && windows.window !== 'XMenu') dropReplacedMenu();
    if (menuOpen) {
      // Kamera und Angriff ruhig halten, solange der Cursor offen ist (RAGE: Cursor sperrt die Kamera)
      for (const c of [1, 2, 24, 25, 140, 141, 142]) DisableControlAction(0, c, true);
    }
    if (carrying) {
      DisableControlAction(0, 22, true); // Springen
      DisableControlAction(0, 23, true); // Einsteigen
    }
    if (beingCarried) {
      DisableAllControlActions(0);
      EnableControlAction(0, 1, true);
      EnableControlAction(0, 2, true);
      EnableControlAction(0, 200, true);
    }
  });
}
