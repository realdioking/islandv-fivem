import { arg } from '../../shared/validation';
import { weaponName } from '../weapons/hashes';
import { admitClientReport, detect } from '../anticheat/strikes';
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

export async function anticheatReport(p: IvPlayer, c: Character, reason: string, now = Date.now()): Promise<void> {
  if (c.newLogin) return;
  const r = reason.toLowerCase();
  // Gesamtprüfung 13.12.2026: Meldungen je Account und Art höchstens alle 30 s verarbeiten (fälschbarer Client konnte
  // 20/s Erkennungen, Team-Meldungen und Sanktionen auslösen); verworfene werden beim nächsten Eintrag mitgezählt
  const extra = (n: number) => (n > 0 ? ` (+${n} gedrosselte Meldungen)` : '');
  if (r === FLYHACK) {
    // Bestand: ausgenommen an Ausgängen, im Fahrzeug und im Gangwar
    if (c.exitPoint || GetVehiclePedIsIn(p.ped, false) !== 0 || c.fracFight) return;
    const n = admitClientReport(c.accountId, 'flyhack', now);
    if (n === null) return;
    await detect(c, 'client', 'soft', `Client meldet Flyhack/Teleport${extra(n)}`, now);
    return;
  }
  if (r === UNALLOWED_WEAPON) {
    // Bestand: Team ab Level 5 ausgenommen; Paintball vergibt die Waffen selbst (EVT-01 P-02)
    if (can(p, R.weaponExempt) || c.inPaintball) return;
    // WAFFEN2 19.12.2026: Admin-Waffe in der Hand (/adminwaffe) – vom Anti-Cheat ausgenommen
    if (c.weapons.admin.size > 0) {
      const held = weaponName(GetSelectedPedWeapon(p.ped));
      if (held && c.weapons.isAdminWeapon(held)) return;
    }
    // Waffenentzug bleibt bei jeder Meldung (Schutzmaßnahme, kein DB-/Team-Aufwand)
    RemoveAllPedWeapons(p.ped, true);
    c.weapons.selectUnarmed();
    const n = admitClientReport(c.accountId, 'weapon', now);
    if (n === null) return;
    await detect(c, 'weapon', 'hard', `Client meldet Schuss mit verbotener Waffe${extra(n)}`, now);
    return;
  }
  const n = admitClientReport(c.accountId, 'other', now);
  if (n === null) return;
  await detect(c, 'client', 'soft', `Client-Meldung: ${reason}${extra(n)}`, now);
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
