import { callLocal, callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent, cursorShown, gameReceivesKeys, setCursor, windows } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { loadAnimDict } from '../core/util';
import { helicamActive, helicamToggleSpotlight } from './helicam';
import { phoneRinging } from './phone-island';
import { refreshUnderwater } from './world-rules';

/**
 * PLY-06 – Port von IslandV-Client/module/keybind/index.js.
 * Tasten laufen über RegisterKeyMapping und lassen sich unter Einstellungen → Tastenbelegung → FiveM ändern.
 * Offen (eigene Systeme): X und N (X-Menü, PLY-05). Helicam: G hier, E (Scheinwerfer) hier, Q (Scan)/Leertaste in helicam.ts.
 * `isTypingInTextChat` entfällt: Der RAGE-Chat war ausgeblendet, der eigene Chat setzt `player.chat`.
 */

let keycooldown = false;
const pressed = new Set<string>();
/** SLOTINV Phase 4: Schnelltasten [Standardtaste, Bindungsname, Tasche-Slot] – dot/comma wie bisher (Umbelegungen bleiben) */
export const HOTBAR_BINDINGS = [
  ['PERIOD', 'press_dot', 0],
  ['COMMA', 'press_comma', 1],
  ['MINUS', 'hotbar_3', 2],
] as const;
const HOTBAR_LABELS = ['.', ',', '-'] as const;

/**
 * cooldown(key): 500 ms Sperre. Bestand setzte das Tastenflag nur zurück, wenn gerade keine andere Sperre lief;
 * eine Taste konnte so dauerhaft hängen bleiben (KNOWN_ISSUES BUG-22). Hier wird das Flag immer zurückgesetzt.
 */
function cooldown(key: string): void {
  if (!keycooldown) {
    keycooldown = true;
    setTimeout(() => {
      pressed.delete(key);
      keycooldown = false;
    }, 500);
  } else {
    setTimeout(() => pressed.delete(key), 500);
  }
}
function cooldownLong(key: string): void {
  setTimeout(() => pressed.delete(key), 5000);
}

const ped = () => PlayerPedId();
const inVehicle = () => IsPedInAnyVehicle(ped(), false);
/** !isInWater && !isFalling && !isClimbing && !isJumping && isOnFoot && !isInAir */
function onFootFree(): boolean {
  const p = ped();
  return !IsEntityInWater(p) && !IsPedFalling(p) && !IsPedClimbing(p) && !IsPedJumping(p) && IsPedOnFoot(p) && !IsEntityInAir(p);
}
const carrying = () => LocalPlayer.state.isCarrying === true || LocalPlayer.state.beingCarried === true;
/** Häufigste Sperre: tot, gefesselt, arbeitet, Tastensperre, Chat offen */
const blocked = () => player.dead || player.cuffed || player.working || keycooldown || player.chat;

/** RAGE: mp.game.invoke('0xF99F62004024D506', ped, bool) – Hash ohne Namen in den @citizenfx-Typen, daher direkt. */
function nativeF99F(toggle: boolean): void {
  Citizen.invokeNative('0xF99F62004024D506', ped(), toggle);
}

/** Nummern-Tasten: n1–n3 und n7–n9 nur zu Fuß, n0 und n4–n6 auch im Fahrzeug (wie im Bestand). */
const NUMPAD_IN_VEHICLE = new Set([0, 4, 5, 6]);
function pressNumpad(n: number): void {
  player.clearAFK();
  if (blocked()) return;
  if (windows.window !== '') return;
  const key = `press_n${n}`;
  if (pressed.has(key)) return;
  if ((NUMPAD_IN_VEHICLE.has(n) && inVehicle()) || onFootFree()) {
    pressed.add(key);
    callRemote(key);
    cooldown(key);
  }
}

/**
 * Schließen der Fenster, die mit derselben Taste geöffnet werden (I, F2, F3, F4, F5) – wie im Bestand inkl. Stop-Signal
 * an den Server. Auch von der Oberfläche genutzt (ESC/Backspace/Öffnungstaste bei offenem Mauszeiger, Window.vue).
 */
const STOP_EVENT: Record<string, string | undefined> = { Smartphone: 'press_f2_stop', Laptop: 'press_f3_stop', Funk: 'press_f4_stop' };
export const TOGGLE_WINDOWS = ['Inventory', 'Smartphone', 'Laptop', 'Funk', 'Animation'] as const;
/**
 * Zeitpunkt des letzten Schließens: Beim Laufen mit Handy/Tablet/Funk erreicht die Öffnungstaste Oberfläche UND Spiel –
 * schließt die Oberfläche zuerst, darf derselbe Tastendruck das Fenster nicht sofort wieder öffnen.
 */
let lastToggleClose = -10000;
const REOPEN_GUARD_MS = 400;
const justClosed = () => GetGameTimer() - lastToggleClose < REOPEN_GUARD_MS;
export function closeToggleWindow(name: string): boolean {
  if (windows.window !== name || !(TOGGLE_WINDOWS as readonly string[]).includes(name)) return false;
  windows.window = '';
  lastToggleClose = GetGameTimer();
  callComponent(name, 'dismiss');
  setCursor(false);
  const stop = STOP_EVENT[name];
  if (stop) callRemote(stop);
  return true;
}

export function initKeybinds(): void {
  windows.closeToggle = closeToggleWindow;
  // Oberfläche: Fenster per Taste schließen (Window.vue → window_keyClose)
  onEvent('window_keyClose', (name: unknown) => {
    if (typeof name === 'string') closeToggleWindow(name);
  });

  // Backspace – offenes Fenster schließen, wenn der Mauszeiger aus ist (F6); mit Mauszeiger übernimmt Window.vue
  bindKey('close_window', 'Fenster schließen', 'BACK', () => {
    if (player.chat || windows.window === '') return;
    if (!closeToggleWindow(windows.window)) callComponent('Windows', 'keyClose', [], true);
  });

  // B – Zeigen
  let showFinger = false;
  bindKey(
    'point',
    'Zeigen',
    'B',
    () => {
      player.clearAFK();
      if (blocked()) return;
      if (windows.window !== '') return;
      if (!pressed.has('press_b') && !showFinger && onFootFree() && !inVehicle()) {
        void pointing.start();
        cooldown('press_b');
        showFinger = true;
      }
    },
    () => {
      // Audit 12.12.2026: auch im Sprung/Wasser zurücksetzen, sonst blieb Zeigen bis zum Reconnect gesperrt
      if (showFinger) {
        callRemote('pointingStop');
        showFinger = false;
      }
      pointing.stop();
    },
  );

  // G – Helicam (Berechtigung prüft der Server)
  bindKey('helicam', 'Helicam', 'G', () => {
    if (player.dead || player.cuffed || keycooldown || player.chat || windows.window !== '') return;
    if (!inVehicle()) return;
    callRemote('requestHelicam');
  });

  // E (beim Loslassen)
  bindKey('interact', 'Interagieren', 'E', undefined, () => {
    if (helicamActive()) return helicamToggleSpotlight();
    player.clearAFK();
    callRemote('press_eWeste');
    if (player.dead || player.cuffed || keycooldown || player.chat) return;
    if (windows.window !== '') return;
    const fire = () => {
      if (!pressed.has('press_e')) {
        pressed.add('press_e');
        callRemote('press_e');
        cooldown('press_e');
      }
    };
    if (!IsPedOnVehicle(ped())) return fire();
    if (IsEntityInWater(ped())) return fire();
    // Auf einem Boot stehend: Schlepper (Tug) im Wasser in 15 m → Angeln vom Boot
    const [px, py, pz] = GetEntityCoords(ped(), true) as number[];
    let foundTug = false;
    for (const veh of GetGamePool('CVehicle') as number[]) {
      const [vx, vy, vz] = GetEntityCoords(veh, true) as number[];
      if (Math.hypot(vx! - px!, vy! - py!, vz! - pz!) > 15) continue;
      if (IsEntityInWater(veh) && GetEntityModel(veh) >>> 0 === 2194326579) foundTug = true;
    }
    if (foundTug) {
      pressed.add('press_e');
      callRemote('fishing_on_boat_event');
      cooldown('press_e');
    } else fire();
  });

  // H – Hände hoch
  bindKey('handsup', 'Hände hoch', 'H', () => {
    player.clearAFK();
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_h')) {
      pressed.add('press_h');
      callRemote('press_h');
      cooldown('press_h');
    }
  });

  // I – Inventar
  bindKey('inventory', 'Inventar', 'I', () => {
    player.clearAFK();
    if (blocked() || player.itemUse) return;
    if (windows.window === '') {
      if (!pressed.has('press_i') && !windows.progressbar) callRemote('press_i');
    } else if (windows.window === 'Inventory') closeToggleWindow('Inventory');
  });

  // J – im Fahrzeug Sirenenton, zu Fuß Helm
  bindKey('siren_helmet', 'Sirene / Helm', 'J', () => {
    player.clearAFK();
    // Klingelt das Handy: J nimmt an (Betreiberwunsch 12.12.2026) – statt Sirene/Helm
    if (phoneRinging() && !player.chat && !player.dead) {
      callRemote('smartphone_keyAnswer', true);
      return;
    }
    // einsatz.js: J meldet die eigene Streife schnell beim aktiven Einsatz an (Server prüft)
    if (!blocked()) callRemote('laptop_einsatz_quickRegister');
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_j')) {
      pressed.add('press_j');
      callRemote(inVehicle() ? 'toggleSiren' : 'press_j');
      cooldown('press_j');
    }
  });

  // K (Loslassen, nur im Fahrzeug) – Neon
  bindKey('neon', 'Neon', 'K', undefined, () => {
    player.clearAFK();
    if (blocked()) return;
    if (!inVehicle()) return;
    if (!pressed.has('press_k')) {
      pressed.add('press_k');
      callRemote('press_k');
    }
    cooldown('press_k');
  });

  // L (Loslassen) – Auf-/Abschließen
  bindKey('lock', 'Auf-/Abschließen', 'L', undefined, () => {
    player.clearAFK();
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_l')) {
      pressed.add('press_l');
      callRemote('press_l');
      cooldown('press_l');
    }
  });

  // M (Loslassen) – Maske
  bindKey('mask', 'Maske', 'M', undefined, () => {
    player.clearAFK();
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_m')) {
      pressed.add('press_m');
      callRemote('press_m');
      cooldown('press_m');
    }
  });

  // Pfeil runter – Funk (Push-to-Talk)
  let funcActive = false;
  bindKey(
    'radio',
    'Funk sprechen',
    'DOWN',
    () => {
      player.clearAFK();
      const p = ped();
      if (IsEntityInWater(p) || IsPedFalling(p) || IsPedClimbing(p) || IsPedJumping(p) || IsEntityInAir(p)) return;
      if (player.dead || player.cuffed || keycooldown || player.training || player.chat) return;
      if (windows.window !== '') return;
      if (pressed.has('press_down')) return;
      // Bestand: „if(!funcActive && hasPushToTalk) press_down = true;“ – nur diese Zeile war bedingt.
      if (!funcActive && player.hasPushToTalk) pressed.add('press_down');
      funcActive = true;
      if (LocalPlayer.state.funkKanal !== -1) {
        callRemote('funk_activateFunk');
        callRemote('server:yaca:radioTalking', true);
      }
      cooldown('press_down');
    },
    () => {
      player.clearAFK();
      if (funcActive && player.hasPushToTalk) {
        funcActive = false;
        cooldown('press_down');
        if (LocalPlayer.state.funkKanal !== -1) {
          callRemote('funk_deactivateFunk');
          callRemote('server:yaca:radioTalking', false);
        }
      }
    },
  );

  // O (Loslassen) – Motor
  bindKey('engine', 'Motor', 'O', undefined, () => {
    player.clearAFK();
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_o')) {
      nativeF99F(true);
      // DIVE 17.12.2026: Bestand setzte hier die Luft unter Wasser auf 2,3 s (RAGE invoke 0x6BA428C528D9E522) – wer den
      // Motor per O bediente, ertrank danach nach wenigen Sekunden. Es gilt die Einstellung world.underwaterSeconds.
      refreshUnderwater();
      pressed.add('press_o');
      callRemote('press_o');
      cooldown('press_o');
    }
  });

  // P (Loslassen) – Position auffrischen
  bindKey('refresh', 'Position auffrischen', 'P', undefined, () => {
    player.clearAFK();
    if (blocked() || windows.window !== '') return;
    if (!pressed.has('press_p')) {
      nativeF99F(false);
      refreshUnderwater(); // DIVE: Bestand 40 s fest (RAGE 0x6BA428C528D9E522) → Einstellung world.underwaterSeconds
      pressed.add('press_p');
      cooldownLong('press_p');
      callRemote('refreshPlayerPosition');
    }
  });

  // Y (Loslassen) – Sprachreichweite
  bindKey('voice', 'Sprachreichweite', 'Y', undefined, () => {
    player.clearAFK();
    if (player.chat) return;
    if (windows.window !== '') return;
    callRemote('press_y');
  });

  // F1 (Loslassen) – Mikrofon stumm/an (VOICE 14.12.2026; der Server erzwingt den Mute, server/voice/mute.ts)
  bindKey('voice_mute', 'Mikrofon stumm/an', 'F1', undefined, () => {
    player.clearAFK();
    if (player.chat) return;
    callRemote('voice_toggleMute');
  });

  // F2 – Smartphone
  bindKey('phone', 'Smartphone', 'F2', () => {
    player.clearAFK();
    if (player.event === 'halloween') return;
    if (carrying()) return;
    if (player.dead || player.cuffed || keycooldown || player.chat || (IsEntityInAir(ped()) && !inVehicle())) return;
    if (windows.window === '') {
      if (!windows.progressbar && !justClosed()) {
        pressed.add('press_f2');
        callRemote('press_f2');
      }
    } else if (windows.window === 'Smartphone') closeToggleWindow('Smartphone');
    cooldown('press_f2');
  });

  // F3 – Laptop
  bindKey('laptop', 'Laptop', 'F3', () => {
    player.clearAFK();
    if (carrying()) return;
    if (blocked() || (IsEntityInAir(ped()) && !inVehicle())) return;
    if (windows.window === '') {
      if (!windows.progressbar && !justClosed()) {
        pressed.add('press_f3');
        callRemote('press_f3');
      }
    } else if (windows.window === 'Laptop') closeToggleWindow('Laptop');
    cooldown('press_f3');
  });

  // F4 – Funkgerät
  bindKey('radio_menu', 'Funkgerät', 'F4', () => {
    player.clearAFK();
    if (player.event === 'halloween') return;
    if (carrying()) return;
    if (blocked()) return;
    if (windows.window === '') {
      if (!windows.progressbar && !justClosed()) {
        pressed.add('press_f4');
        callRemote('press_f4');
      }
    } else if (windows.window === 'Funk') closeToggleWindow('Funk');
    cooldown('press_f4');
  });

  // F5 – Animationen
  bindKey('animations', 'Animationen', 'F5', () => {
    player.clearAFK();
    if (blocked()) return;
    if (windows.window === '') {
      if (justClosed()) return;
      pressed.add('press_f5');
      callRemote('press_f5');
    } else if (windows.window === 'Animation') closeToggleWindow('Animation');
    cooldown('press_f5');
  });

  // F6 – Mauszeiger umschalten; bei NUI-Fokus meldet die Oberfläche die Taste (ui_toggleCursor, 12.12.2026)
  onEvent('ui_toggleCursor', () => {
    if (!gameReceivesKeys()) toggleCursor();
  });
  bindKey('cursor', 'Mauszeiger', 'F6', toggleCursor);
  function toggleCursor(): void {
    player.clearAFK();
    if (player.chat) return;
    if (windows.window === 'Login') return;
    const bodyWindows = ['ClothShop', 'ClothChange', 'Tattoostudio'];
    // Gesamtprüfung 13.12.2026: echten Mauszustand verwenden – windows.mouse pflegte nur F6 selbst, nach einem Fenster mit
    // mouse_set true war der erste F6-Druck daher wirkungslos (setzte die Maus erneut an)
    const show = !cursorShown();
    setCursor(show);
    if (bodyWindows.includes(windows.window)) {
      if (show) callLocal('clothShop_showBody');
      else callLocal('clothShop_unshowBody');
    }
    windows.mouse = show;
  }

  // F7 – Namen anzeigen (Admin)
  bindKey('names', 'Namen anzeigen (Team)', 'F7', () => {
    player.clearAFK();
    if (player.chat) return;
    if (!pressed.has('press_f7')) {
      pressed.add('press_f7');
      callRemote('press_f7');
      cooldown('press_f7');
    }
  });

  // F9 – HUD ein/aus
  let f9 = true;
  bindKey('hud', 'HUD ein/aus', 'F9', () => {
    player.clearAFK();
    if (player.chat) return;
    f9 = !f9;
    DisplayRadar(f9);
    DisplayHud(f9);
    callComponent('Stats', 'setVisible', [f9]);
  });

  // F10 – Tuning (Mechaniker)
  bindKey('tuning', 'Tuning', 'F10', () => {
    player.clearAFK();
    if (blocked()) return;
    if (!pressed.has('press_f10')) {
      pressed.add('press_f10');
      callRemote('press_f10');
      cooldown('press_f10');
    }
  });

  // F12 – Admindienst (Flag nach player_aduty und immer nach 500 ms zurücksetzen)
  onEvent('player_aduty', () => pressed.delete('press_f12'));
  bindKey('aduty', 'Admindienst', 'F12', () => {
    player.clearAFK();
    if (player.chat) return;
    if (!pressed.has('press_f12')) {
      pressed.add('press_f12');
      callRemote('press_f12');
      cooldown('press_f12');
      setTimeout(() => pressed.delete('press_f12'), 500);
    }
  });

  // Nummernblock 0–9: Slot 1–9 abspielen, 0 abbrechen (Server: character/animation-menu.ts; im Bestand ohne Server-Handler, BUG-23)
  for (let n = 0; n <= 9; n++) bindKey(`numpad${n}`, `Animation ${n}`, `NUMPAD${n}`, () => pressNumpad(n));
  // SLOTINV Phase 4 (15.12.2026): Punkt / Komma / Minus = Schnelltasten-Slots 1–3 der Tasche (press_hotbar).
  // Die frühere Zweitbelegung Minus = Animation abbrechen entfällt (Betreiberentscheidung, Spec §6) – Numpad 0 bleibt.
  // Bisherige Bindungsnamen dot/comma bleiben, damit umgelegte Tasten der Spieler erhalten bleiben.
  for (const [key, name, index] of HOTBAR_BINDINGS) {
    bindKey(name, `Schnelltaste ${index + 1} (Inventar-Feld „${HOTBAR_LABELS[index]}“)`, key, () => {
      player.clearAFK();
      if (blocked() || windows.window !== '') return;
      const ev = `press_hotbar_${index}`;
      if (pressed.has(ev) || !onFootFree()) return;
      pressed.add(ev);
      callRemote('press_hotbar', index);
      cooldown(ev);
    });
  }

  // Bewegungstasten / Maus / Leertaste / Shift setzen nur den AFK-Timer zurück
  for (const [key, name] of [
    ['W', 'w'],
    ['A', 'a'],
    ['S', 's'],
    ['D', 'd'],
    ['SPACE', 'space'],
    ['LSHIFT', 'shift'],
  ] as const) {
    bindKey(`afk_${name}`, `Aktivität (${key})`, key, () => player.clearAFK());
  }
  bindKey('afk_mouse', 'Aktivität (Maus)', 'MOUSE_LEFT', () => player.clearAFK(), undefined, 'MOUSE_BUTTON');

  initRemotePointing();
}

/* ---------- Zeigen (Fingerpointing) ---------- */

function rayBlocked(x: number, y: number, z: number, ignore: number): boolean {
  const handle = StartExpensiveSynchronousShapeTestLosProbe(x, y, z - 0.2, x, y, z + 0.2, 7, ignore, 7);
  const [, hit] = GetShapeTestResult(handle) as unknown as [number, boolean | number];
  return hit === true || hit === 1;
}

const deg = (d: number) => (d * Math.PI) / 180;

const pointing = {
  active: false,
  interval: null as ReturnType<typeof setInterval> | null,
  lastSent: 0,

  async start(): Promise<void> {
    if (this.active) return;
    this.active = true;
    await loadAnimDict('anim@mp_point');
    if (!this.active) return; // während des Ladens losgelassen (sonst hängt der Ped in der Zeige-Animation)
    const p = ped();
    SetPedCurrentWeaponVisible(p, false, true, true, true);
    SetPedConfigFlag(p, 36, true);
    TaskMoveNetworkByName(p, 'task_mp_pointing', 0.5, false, 'anim@mp_point', 24);
    RemoveAnimDict('anim@mp_point');
    this.interval = setInterval(() => this.process(), 0);
  },

  stop(): void {
    if (!this.active) return;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.active = false;
    const p = ped();
    RequestTaskMoveNetworkStateTransition(p, 'Stop');
    if (!IsPedInjured(p)) ClearPedSecondaryTask(p);
    if (!IsPedInAnyVehicle(p, true)) SetPedCurrentWeaponVisible(p, true, true, true, true);
    SetPedConfigFlag(p, 36, false);
    ClearPedSecondaryTask(p);
  },

  process(): void {
    if (!this.active) return;
    const p = ped();
    IsTaskMoveNetworkActive(p); // Bestand: invoke 0x921CE12C489C4C41 ohne Auswertung
    const camRot = GetGameplayCamRot(2) as number[];
    let camPitch = camRot[0]! - GetEntityPitch(p);
    camPitch = Math.max(-70, Math.min(42, camPitch));
    camPitch = (camPitch + 70) / 112;

    let camHeading = GetGameplayCamRelativeHeading();
    const cosH = Math.cos(deg(camHeading));
    const sinH = Math.sin(deg(camHeading));
    camHeading = Math.max(-180, Math.min(180, camHeading));
    camHeading = (camHeading + 180) / 360;

    const [cx, cy, cz] = GetOffsetFromEntityInWorldCoords(
      p,
      cosH * -0.2 - sinH * (0.4 * camHeading + 0.3),
      sinH * -0.2 + cosH * (0.4 * camHeading + 0.3),
      0.6,
    ) as number[];
    const isBlocked = rayBlocked(cx!, cy!, cz!, p);

    SetTaskMoveNetworkSignalFloat(p, 'Pitch', camPitch);
    SetTaskMoveNetworkSignalFloat(p, 'Heading', camHeading * -1.0 + 1.0);
    SetTaskMoveNetworkSignalBool(p, 'isBlocked', isBlocked);
    SetTaskMoveNetworkSignalBool(p, 'isFirstPerson', GetCamViewModeForContext(GetCamActiveViewModeContext()) === 4);

    if (Date.now() - this.lastSent > 100) {
      this.lastSent = Date.now();
      callRemote('fpsync.update', camPitch, camHeading);
    }
  },
};

/** fpsync.update für andere Spieler (Bestand: netPlayer.pointingInterval, 250 ms ohne Update = Ende). */
function initRemotePointing(): void {
  const remote = new Map<number, { last: number; interval: ReturnType<typeof setInterval> }>();
  onEvent('fpsync.update', async (id: number, camPitch: number, camHeading: number) => {
    const serverId = Number(id);
    if (serverId === GetPlayerServerId(PlayerId())) return;
    if (Player(serverId).state.fingerpoint !== true) return;
    const pl = GetPlayerFromServerId(serverId);
    if (pl === -1) return;
    const p = GetPlayerPed(pl);
    let entry = remote.get(serverId);
    if (!entry) {
      entry = {
        last: Date.now(),
        interval: setInterval(() => {
          const e = remote.get(serverId);
          if (!e || Date.now() - e.last <= 250) return;
          clearInterval(e.interval);
          remote.delete(serverId);
          const rp = GetPlayerPed(GetPlayerFromServerId(serverId));
          if (!rp) return;
          RequestTaskMoveNetworkStateTransition(rp, 'Stop');
          if (!IsPedInAnyVehicle(rp, true)) SetPedCurrentWeaponVisible(rp, true, true, true, true);
          SetPedConfigFlag(rp, 36, false);
        }, 125),
      };
      remote.set(serverId, entry);
      await loadAnimDict('anim@mp_point');
      SetPedCurrentWeaponVisible(p, false, true, true, true);
      SetPedConfigFlag(p, 36, true);
      TaskMoveNetworkByName(p, 'task_mp_pointing', 0.5, false, 'anim@mp_point', 24);
      RemoveAnimDict('anim@mp_point');
    }
    entry.last = Date.now();
    SetTaskMoveNetworkSignalFloat(p, 'Pitch', Number(camPitch));
    SetTaskMoveNetworkSignalFloat(p, 'Heading', Number(camHeading) * -1.0 + 1.0);
    SetTaskMoveNetworkSignalBool(p, 'isBlocked', false);
    SetTaskMoveNetworkSignalBool(p, 'isFirstPerson', false);
  });
}
