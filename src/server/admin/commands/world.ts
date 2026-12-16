import { takeTargetOrSelf, rpLabel } from '../../character/lookup';
import { emitAll } from '../../core/events';
import { notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import { players } from '../../core/player';
import { world } from '../../core/world';
import { logAdmin } from '../log';
import { scheduleRestart } from '../restart';
import { command, tryInt } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';

const R = defineRights('Welt', {
  weather: { label: '/weather – Wetter setzen', minRank: 4 },
  restart: { label: '/restart – Server-Neustart ankündigen/auslösen', minRank: 6 },
});

/** ADM-01 / PLY-07 – Welt und Server (/weather, /nuke, /restart). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerWorldCommands(): void {
  // /weather NAME (Level 4+)
  command('/weather', ({ p, c, check }) => {
    if (check.length < 2) return;
    const weather = check[1]!.toUpperCase();
    if (!can(p, R.weather)) return;
    if (!/^[A-Z_]{1,32}$/.test(weather)) return; // Wettertyp-Namen der GTA-Natives
    world.weather = weather;
    emitAll('player_weather', weather);
    logAdmin(p, 'Wetter', `${rpLabel(c)} hat das Wetter zu ${weather} geändert!`, true);
  });

  // /nuke (nur Level 7 – Bestand: ==)
  command('/nuke', ({ p, c, check }) => {
    if (adminLevel(p) !== 7) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t) return;
    const tp = t.player.position;
    t.player.position = { x: tp.x, y: tp.y, z: tp.z + 200 };
    logAdmin(p, 'Nuke', `${rpLabel(c)} hat ${rpLabel(t)} genuked!`, true);
  });

  // /restart [Minuten] (Level 6+)
  command('/restart', ({ p, c, check }) => {
    if (check.length < 2) return;
    const time = tryInt(check[1]) ?? 5;
    if (!can(p, R.restart)) return;
    scheduleRestart(time);
    logAdmin(p, 'Restart', `${rpLabel(c)} hat den Serverneustart eingeleitet!`, true);
    for (const t of players.all()) notify(t, 'DeepPink', 'Restart', `Der Server wird in ${time} Minuten neugestartet!`, 55);
  });
}
