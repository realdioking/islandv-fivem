import { callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { localPlayer as player } from '../core/player-state';

/**
 * ADM-01 – Port von module/noclip/index.js.
 * Standardtaste F11 statt F8: F8 öffnet in FiveM die Konsole. Änderbar unter Tastenbelegung → FiveM.
 */
let cam = 0;
let tick = 0;

function direction(rot: number[]): [number, number, number] {
  const rx = ((rot[0] ?? 0) * Math.PI) / 180;
  const rz = ((rot[2] ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rx));
  return [-Math.sin(rz) * c, Math.cos(rz) * c, Math.sin(rx)];
}
const norm = (v: number[]) => {
  const m = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
  return [v[0]! / m, v[1]! / m, v[2]! / m];
};
const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];

function start(): void {
  const ped = PlayerPedId();
  const [x, y, z] = GetEntityCoords(ped, true) as number[];
  const rot = GetGameplayCamRot(2) as number[];
  cam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', x!, y!, z!, rot[0]!, rot[1]!, rot[2]!, 45, false, 2);
  SetCamActive(cam, true);
  RenderScriptCams(true, false, 0, true, false);
  FreezeEntityPosition(ped, true);
  SetEntityVisible(ped, false, false);
  SetEntityCollision(ped, false, false);
  if (!tick) tick = setTick(frame);
}

function stop(): void {
  const ped = PlayerPedId();
  if (cam) {
    const [x, y, z] = GetCamCoord(cam) as number[];
    const rot = GetCamRot(cam, 2) as number[];
    SetEntityCoordsNoOffset(ped, x!, y!, z!, false, false, false);
    SetEntityHeading(ped, rot[2]!);
    DestroyCam(cam, true);
    cam = 0;
  }
  if (tick) clearTick(tick);
  tick = 0;
  RenderScriptCams(false, false, 0, true, false);
  FreezeEntityPosition(ped, false);
  SetEntityVisible(ped, true, false);
  SetEntityCollision(ped, true, true);
}

function frame(): void {
  if (!cam || IsNuiFocused()) return;
  for (const c of [218, 219, 220, 221, 38, 44]) DisableControlAction(0, c, true);
  const shift = IsControlPressed(0, 21); // Sprint (Shift)
  const ctrl = IsControlPressed(0, 36); // Ducken (Strg)
  const rot = GetCamRot(cam, 2) as number[];
  const fast = shift ? 5 : 1;
  const slow = !shift && ctrl ? 0.2 : 1;
  const rightX = GetDisabledControlNormal(0, 220);
  const rightY = GetDisabledControlNormal(0, 221);
  const leftX = GetDisabledControlNormal(0, 218);
  const leftY = GetDisabledControlNormal(0, 219);
  const [px, py, pz] = GetCamCoord(cam) as number[];
  const rr = direction(rot);
  const v = rr.map((d) => d * leftY * fast * slow);
  const right = cross(norm(rr), [0, 0, 1]).map((d) => d * leftX * 0.5);
  // Bestand: Taste E (Keycode 69) hoch, Q (81) runter – Namen in bindASCIIKeys waren vertauscht
  const up = IsDisabledControlPressed(0, 38) ? 0.5 : 0;
  const down = IsDisabledControlPressed(0, 44) ? 0.5 : 0;
  const ped = PlayerPedId();
  SetEntityCoordsNoOffset(ped, px! + v[0]! + 1, py! + v[1]! + 1, pz! + v[2]! + 1, false, false, false);
  SetEntityHeading(ped, rot[2]!);
  SetCamCoord(cam, px! - v[0]! + right[0]!, py! - v[1]! + right[1]!, pz! - v[2]! + right[2]! + up - down);
  SetCamRot(cam, rot[0]! + rightY * -5.0, 0.0, rot[2]! + rightX * -5.0, 2);
}

export function initNoclip(): void {
  bindKey('noclip', 'Noclip (Team)', 'F11', () => {
    if (player.adminRank >= 4) callRemote('noclip_switch');
  });
  onEvent('switch_noclip_state', (state: boolean) => {
    if (player.adminRank < 4) return;
    if (state) start();
    else stop();
  });
}
