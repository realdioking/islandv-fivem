import { characterOf, type Character } from '../character/character';
import { takeOnlineTarget, rpLabel } from '../character/lookup';
import { loadConfig } from '../core/config';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { command } from '../chat/registry';
import { logAdmin } from './log';
import { can, defineRights } from '../core/rights';

export const TOOL_RIGHTS = defineRights('Moderation', {
  afreeze: { label: '/afreeze – Spieler einfrieren/auftauen', minRank: 4 },
});
const R = TOOL_RIGHTS;
const RT = defineRights('Teleport', {
  noclip: { label: 'Noclip (Taste) – frei fliegen (live nur im Admindienst)', minRank: 4 },
});

/** ADMPANEL 19.12.2026: gemeinsam für /afreeze und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function freezeAction(p: IvPlayer, c: Character, t: Character): void {
  t.player.triggerEvent('player_afreeze');
  notify(p, 'purple', 'Teleport', `Du hast ${rpLabel(t)} festgesetzt/freigelassen!`);
  logAdmin(p, 'Teleport', `${rpLabel(c)} hat ${rpLabel(t)} festgesetzt/freigelassen!`, true);
}

/**
 * ADM-01 – /afreeze (ChatEvent.cs) und Noclip (RemoteEvent/Noclip/NoclipEvent.cs).
 */
export function registerAdminTools(): void {
  // /afreeze [Vorname] [Nachname] (Level 4+, nur im Admindienst) – schaltet die Steuerungssperre des Ziels um
  command('/afreeze', ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.afreeze)) return;
    const t = takeOnlineTarget(check).target;
    if (!t) return;
    if (c.aduty) {
      freezeAction(p, c, t);
    }
  });

  // Noclip (Taste im Client, Level 4+). Live nur im Admindienst; dann auch unsichtbar.
  onClient('noclip_switch', [], (p) => {
    const c = characterOf(p);
    if (!c || !can(p, RT.noclip)) return;
    if (!loadConfig().testServer && !c.aduty) return;
    c.noClip = !c.noClip;
    if (!loadConfig().testServer) {
      c.invisible = c.noClip;
      // Bestand setzte nur das Feld; SetSharedData fehlte, andere sahen den Admin weiter (KNOWN_ISSUES BUG-24).
      p.setShared('invisible', c.invisible);
    }
    p.triggerEvent('switch_noclip_state', c.noClip);
    notify(p, 'yellow', 'Admin', `Noclip ${c.noClip ? 'an!' : 'aus!'}`);
  });
}
