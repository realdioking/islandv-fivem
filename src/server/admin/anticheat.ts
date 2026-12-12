import { arg } from '../../shared/validation';
import { detect } from '../anticheat/strikes';
import { anticheatLog } from '../anticheat/report';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { isConnected, type IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';

const R = defineRights('Anti-Cheat', {
  weaponExempt: { key: 'anticheat.weaponExempt', label: 'Ausnahme: Client-Meldung „verbotene Waffe“ wird ignoriert (kein Waffenentzug/Strike)', minRank: 5 },
});

/**
 * ADM-02: anticheat_send / afk_kick (RemoteEvent/AntiCheat/AntiCheatEvent.cs).
 *
 * Phase 1b (ADR-019, Betreiber 12.12.2026): Client-Meldungen fließen ins Stufenmodell (`anticheat/strikes.ts`)
 * statt Systembann („Unallowed Weapon“) bzw. Kick nach der 3. Flyhack-Meldung. Die übrigen Prüfungen laufen
 * serverseitig in `anticheat/movement.ts` und `anticheat/combat.ts`, weil Client-Meldungen fälschbar sind.
 */
const FLYHACK = 'flyhack/teleport';
const UNALLOWED_WEAPON = 'unallowed weapon';

export async function anticheatReport(p: IvPlayer, c: Character, reason: string): Promise<void> {
  if (c.newLogin) return;
  const r = reason.toLowerCase();
  if (r === FLYHACK) {
    // Bestand: ausgenommen an Ausgängen, im Fahrzeug und im Gangwar
    if (c.exitPoint || GetVehiclePedIsIn(p.ped, false) !== 0 || c.fracFight) return;
    await detect(c, 'client', 'soft', 'Client meldet Flyhack/Teleport');
    return;
  }
  if (r === UNALLOWED_WEAPON) {
    // Bestand: Team ab Level 5 ausgenommen; Paintball vergibt die Waffen selbst (EVT-01 P-02)
    if (can(p, R.weaponExempt) || c.inPaintball) return;
    RemoveAllPedWeapons(p.ped, true);
    c.weapons.selectUnarmed();
    await detect(c, 'weapon', 'hard', 'Client meldet Schuss mit verbotener Waffe');
    return;
  }
  await detect(c, 'client', 'soft', `Client-Meldung: ${reason}`);
}

export function afkKick(p: IvPlayer, c: Character): void {
  anticheatLog(c, 'Zu lange AFK');
  setTimeout(() => isConnected(p) && p.kick('AFK zu lange.'), 1500);
}

export function registerAnticheat(): void {
  onClient('anticheat_send', [arg.str(64)] as const, async (p, reason) => {
    const c = characterOf(p);
    if (c) await anticheatReport(p, c, reason);
  });
  onClient('afk_kick', [], (p) => {
    const c = characterOf(p);
    if (c) afkKick(p, c);
  });
}
