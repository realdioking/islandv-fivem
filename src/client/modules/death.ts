import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';
import { localPlayer } from '../core/player-state';

/**
 * PLY-02 Client – module/player/index.js (player_setDeath, death_godmode, death_clearBlood,
 * death_requestEnvironmentCheck, player_setSmgKnockdown) und module/window/death (death_setText/_setTime).
 *
 * Neu für FiveM: RAGE meldete den Tod selbst an den Server (PlayerDeath). Hier erkennt der Client den toten Ped
 * und meldet ihn mit der Todesursache; solange der Server nicht reagiert, jede Sekunde erneut.
 */
const POLL_MS = 250;
const REPORT_EVERY_MS = 1000;

/** deathEnsurePedAliveAndControl: Ped aus dem Engine-Tod holen, Steuerung und HUD wieder an */
function ensureAlive(at?: readonly number[] | null): void {
  const ped = PlayerPedId();
  const [x, y, z] = at && at.length === 3 ? at : GetEntityCoords(ped, false);
  if (IsEntityDead(ped) || IsPedFatallyInjured(ped)) {
    NetworkResurrectLocalPlayer(x!, y!, z!, GetEntityHeading(ped), 0, false);
  } else if (at) {
    SetEntityCoordsNoOffset(ped, x!, y!, z!, false, false, false);
  }
  const alive = PlayerPedId();
  ClearPedTasksImmediately(alive);
  SetEntityHealth(alive, 200);
  SetPlayerControl(PlayerId(), true, 0);
  DisplayHud(true);
  DisplayRadar(true);
}

let lastReport = 0;
function reportDeath(): void {
  const ped = PlayerPedId();
  if (!IsEntityDead(ped)) return;
  if (localPlayer.dead) return; // bereits im Todesablauf (Server hat gemeldet)
  const now = GetGameTimer();
  if (now - lastReport < REPORT_EVERY_MS) return;
  lastReport = now;
  callRemote('iv:death:died', GetPedCauseOfDeath(ped) | 0);
}

/** death_requestEnvironmentCheck: in der Luft → Boden, im Wasser → nächstes Land (8 Richtungen, 8 m) */
function groundZ(x: number, y: number, z: number): number | null {
  const [ok, gz] = GetGroundZFor_3dCoord(x, y, z, false);
  return ok && gz !== 0 ? gz : null;
}

let smgTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Liegeposition im Todesablauf (Betreiberwunsch 12.12.2026): Der Charakter stand nach dem Tod eingefroren da.
 * Verletzt: am Boden krümmen; Koma: regungslos liegen (andere Pose). Bewusst Animationen, die NICHT in der
 * Animationsliste (animation_list) vorkommen. Der Server meldet die Phase (death_pose), hier wird sie gehalten,
 * falls etwas anderes die Animation beendet (Wiederbeleben, Stabilisieren, Zurücksetzen an den Todesort).
 */
export const DEATH_POSES = {
  injured: { dict: 'combat@damage@rb_writhe', name: 'rb_writhe_loop' },
  coma: { dict: 'dead', name: 'dead_a' },
} as const;
let pose: keyof typeof DEATH_POSES | null = null;
let poseTimer: ReturnType<typeof setInterval> | null = null;

function holdPose(): void {
  if (!pose || !localPlayer.dead) return stopPose();
  const ped = PlayerPedId();
  if (IsPedInAnyVehicle(ped, false)) return; // im RTW/Fahrzeug keine Liegeanimation
  const { dict, name } = DEATH_POSES[pose];
  if (IsEntityPlayingAnim(ped, dict, name, 3)) return;
  if (!HasAnimDictLoaded(dict)) {
    RequestAnimDict(dict);
    return; // nächster Durchlauf spielt sie
  }
  TaskPlayAnim(ped, dict, name, 2.0, -2.0, -1, 1, 0, false, false, false);
}

function setPose(next: keyof typeof DEATH_POSES | null): void {
  pose = next;
  if (!next) return stopPose();
  RequestAnimDict(DEATH_POSES[next].dict);
  if (!poseTimer) poseTimer = setInterval(holdPose, 400);
  holdPose();
}

function stopPose(): void {
  pose = null;
  if (poseTimer) clearInterval(poseTimer);
  poseTimer = null;
}

export function initDeath(): void {
  setInterval(reportDeath, POLL_MS);

  onEvent('iv:death:resurrect', (at: number[] | null) => ensureAlive(at));

  onEvent('player_setDeath', (state: boolean) => {
    if (state) {
      ensureAlive();
      localPlayer.dead = true;
      return;
    }
    localPlayer.dead = false;
    stopPose();
    windows.clearDeathscreenSync();
    ensureAlive();
    for (const ms of [100, 300]) setTimeout(() => !localPlayer.dead && ensureAlive(), ms);
  });

  onEvent('death_pose', (phase: string) => setPose(phase === 'injured' || phase === 'coma' ? phase : null));

  onEvent('death_godmode', (state: boolean) => SetEntityInvincible(PlayerPedId(), Boolean(state) || localPlayer.aduty));
  onEvent('death_clearBlood', () => ClearPedBloodDamage(PlayerPedId()));

  // Bestand übergab den Text in zusätzlichen Anführungszeichen ('"Du bist verletzt!"') – hier ohne
  onEvent('death_setText', (text: string) => windows.window === 'Deathscreen' && callComponent('Deathscreen', 'setText', [String(text)]));
  onEvent('death_setTime', (minutes: number) => windows.window === 'Deathscreen' && callComponent('Deathscreen', 'setTime', [String(minutes)]));

  onEvent('death_requestEnvironmentCheck', (x: number, y: number, z: number) => {
    let out = [x, y, z];
    const ped = PlayerPedId();
    if (IsEntityInWater(ped)) {
      const s = 8;
      for (const [dx, dy] of [[s, 0], [-s, 0], [0, s], [0, -s], [s, s], [-s, s], [s, -s], [-s, -s]] as const) {
        const gz = groundZ(x + dx, y + dy, z);
        if (gz !== null && gz > 0.5) {
          out = [x + dx, y + dy, gz];
          break;
        }
      }
      if (out[2]! <= 0.5) out[2] = Math.max(1.0, z);
    } else {
      const gz = groundZ(x, y, z);
      if (gz !== null && z - gz > 1.5) out[2] = gz;
    }
    callRemote('death_environmentResult', out[0], out[1], out[2]);
  });

  // SMG (Gummigeschoss): 30 s Liegen, nur Umschauen; durch Fesseln vorher beendet
  onEvent('player_setSmgKnockdown', (state: boolean, durationMs: number) => {
    localPlayer.smgKnockdown = Boolean(state);
    if (smgTimer) clearTimeout(smgTimer);
    smgTimer = null;
    const ped = PlayerPedId();
    if (!localPlayer.smgKnockdown) {
      ClearPedTasks(ped);
      return;
    }
    const dict = 'misssolomon_5@end';
    RequestAnimDict(dict);
    const start = GetGameTimer();
    const tick = setInterval(() => {
      if (HasAnimDictLoaded(dict) || GetGameTimer() - start > 2000) {
        clearInterval(tick);
        TaskPlayAnim(PlayerPedId(), dict, 'dead_black_ops', 8.0, -8.0, -1, 1, 0, false, false, false);
      }
    }, 50);
    smgTimer = setTimeout(() => {
      localPlayer.smgKnockdown = false;
      ClearPedTasks(PlayerPedId());
      smgTimer = null;
    }, typeof durationMs === 'number' && durationMs > 0 ? durationMs : 30000);
  });
}
