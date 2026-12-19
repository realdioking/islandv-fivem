import { appendFile } from 'node:fs/promises';
import type { Character } from '../../character/character';
import type { IvPlayer } from '../../core/player';
import { takeOnlineTarget, takeTargetOrSelf, rpLabel } from '../../character/lookup';
import { notify } from '../../core/notify';
import { logAdmin } from '../log';
import { command, tryInt, tryNum } from '../../chat/registry';
import { ADMIN_ISLAND } from './shared';
import { can, defineRights } from '../../core/rights';

export const TELEPORT_RIGHTS = defineRights('Teleport', {
  ai: { label: '/ai – zur Admin-Insel teleportieren (im Admindienst)', minRank: 1 },
  back: { label: '/back – zurück zur letzten Position', minRank: 1 },
  gethere: { label: '/gethere – Spieler zu sich holen', minRank: 1 },
  goto: { label: '/goto – zu einem Spieler teleportieren', minRank: 1 },
  gotopos: { label: '/gotopos – zu Koordinaten teleportieren (im Admindienst)', minRank: 1 },
  stp: { label: '/stp – Silent Teleport', minRank: 6 },
  setdim: { label: '/setdim – Dimension eines Spielers setzen (im Admindienst)', minRank: 1 },
  loc: { label: '/loc – Position in positions.txt speichern', minRank: 6 },
});
const R = TELEPORT_RIGHTS;

/** ADM-01 / PLY-07 – Teleport und Position (/ai, /back, /gethere, /goto, /gotopos, /stp, /setdim, /loc). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
/** ADMPANEL 19.12.2026: gemeinsam für /setdim und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function setDimensionAction(p: IvPlayer, c: Character, t: Character, dim: number): void {
  t.player.dimension = dim;
  notify(p, 'purple', 'Dimension', `Du hast die Dimension von ${rpLabel(t)} auf ${dim} gesetzt!`);
  notify(t.player, 'purple', 'Dimension', `${p.accountName ?? ''} hat deine Dimension auf ${dim} gesetzt!`);
  logAdmin(p, 'Dimension', `${rpLabel(c)} hat die Dimension von ${rpLabel(t)} auf ${dim} gesetzt!`, true);
}

export function registerTeleportCommands(): void {
  // /ai – Admin Insel
  command('/ai', ({ p, c }) => {
    if (!can(p, R.ai) || !c.aduty) return;
    c.supportLocation = p.position;
    p.position = ADMIN_ISLAND;
    notify(p, 'purple', 'Teleport', 'Du bist nun auf der Admin Insel!');
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zur Admin Insel teleportiert!`, true);
  });

  // /back
  command('/back', ({ p, c }) => {
    if (!can(p, R.back)) return;
    if (!c.supportLocation) return; // Bestand: Position = null → Ausnahme, keine Wirkung
    p.position = c.supportLocation;
    logAdmin(p, 'Teleport', `${rpLabel(c)} ging zu seiner alten Position zurück!`, true);
  });

  // /gethere Vorname Nachname
  command('/gethere', ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.gethere)) return;
    const t = takeOnlineTarget(check).target;
    if (!t || !c.aduty) return;
    t.player.position = p.position;
    t.player.dimension = p.dimension;
    notify(p, 'purple', 'Teleport', `Du hast ${rpLabel(t)} zu dir teleportiert!`);
    notify(t.player, 'purple', 'Teleport', `${p.accountName ?? ''} hat dich zu sich teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat ${rpLabel(t)} zu sich teleportiert!`, true);
  });

  // /goto Vorname Nachname
  command('/goto', ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.goto)) return;
    const t = takeOnlineTarget(check).target;
    if (!t || !c.aduty) return;
    c.supportLocation = p.position;
    const tp = t.player.position;
    p.position = { x: tp.x + 1, y: tp.y, z: tp.z };
    p.dimension = t.player.dimension;
    notify(p, 'purple', 'Teleport', `Du hast dich zu ${rpLabel(t)} teleportiert!`);
    notify(t.player, 'purple', 'Teleport', `${p.accountName ?? ''} hat sich zu dir teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${rpLabel(t)} teleportiert!`, true);
  });

  // /gotopos x y z
  command('/gotopos', ({ p, c, check }) => {
    if (check.length < 4) return;
    const x = tryNum(check[1]);
    const y = tryNum(check[2]);
    const z = tryNum(check[3]);
    if (x === null || y === null || z === null) return; // Bestand: double.Parse wirft
    if (!can(p, R.gotopos) || !c.aduty) return;
    c.supportLocation = p.position;
    p.position = { x, y, z };
    notify(p, 'purple', 'Teleport', 'Du hast dich zur angegebenen Koordinate teleportiert!');
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu X: ${x} Y: ${y} Z: ${z} teleportiert!`, true);
  });

  // /stp – Silent Teleport (Level 6+)
  command('/stp', ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.stp)) return;
    const t = takeOnlineTarget(check).target;
    if (!t || !c.aduty) return;
    c.supportLocation = p.position;
    const tp = t.player.position;
    p.position = { x: tp.x + 1, y: tp.y, z: tp.z + 2 };
    p.dimension = t.player.dimension;
    notify(p, 'purple', 'Teleport', `Du hast dich zu ${rpLabel(t)} teleportiert!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${rpLabel(t)} teleportiert!`, true);
  });

  // /setdim Vorname Nachname Dimension
  // PLAYERARG 16.12.2026: Ziel als Vor- und Nachname oder Accountname
  command('/setdim', ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.setdim) || !c.aduty) return;
    const { target: t, used } = takeTargetOrSelf(check, c, 1, 1); // SELFTARGET: /setdim <Dimension> = man selbst
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden oder nicht online!');
    const dim = tryInt(check[1 + used]);
    if (dim === null || dim < 0 || dim > 0xffffffff) return notify(p, 'red', 'Fehler', 'Ungültige Dimension!');
    setDimensionAction(p, c, t, dim);
  });

  // /loc [Text] (Level 6+) – schreibt positions.txt im Serverordner
  command('/loc', async ({ p, check }) => {
    if (!can(p, R.loc)) return;
    const wordText = check.slice(1).join(' ');
    const f = (n: number) => String(n);
    const veh = GetVehiclePedIsIn(p.ped, false);
    let line: string;
    if (veh && veh !== 0) {
      const [x = 0, y = 0, z = 0] = GetEntityCoords(veh);
      const [rx = 0, ry = 0, rz = 0] = GetEntityRotation(veh);
      line = `VehiclePos | ${wordText}: ${f(x)}, ${f(y)}, ${f(z)}, ${f(rx)}, ${f(ry)}, ${f(rz)}`;
    } else {
      const pos = p.position;
      const [rx = 0, ry = 0, rz = 0] = GetEntityRotation(p.ped);
      line = `OnFoot | ${wordText}: ${f(pos.x)}, ${f(pos.y)}, ${f(pos.z)}, ${f(rx)}, ${f(ry)}, ${f(rz)}`;
    }
    await appendFile('positions.txt', line + '\n', 'utf8');
    notify(p, 'purple', 'Location', line, 30);
  });
}
