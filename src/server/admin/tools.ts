import { characterOf } from '../character/character';
import { findCharacterByName, rpLabel } from '../character/lookup';
import { loadConfig } from '../core/config';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { command } from '../chat/registry';
import { logAdmin } from './log';

/**
 * ADM-01 – /afreeze (ChatEvent.cs) und Noclip (RemoteEvent/Noclip/NoclipEvent.cs).
 */
export function registerAdminTools(): void {
  // /afreeze [Vorname] [Nachname] (Level 4+, nur im Admindienst) – schaltet die Steuerungssperre des Ziels um
  command('/afreeze', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (adminLevel(p) < 4) return;
    const t = findCharacterByName(check[1]!, check[2]!);
    if (!t) return;
    if (c.aduty) {
      t.player.triggerEvent('player_afreeze');
      notify(p, 'purple', 'Teleport', `Du hast ${rpLabel(t)} festgesetzt/freigelassen!`);
      logAdmin(p, 'Teleport', `${rpLabel(c)} hat ${rpLabel(t)} festgesetzt/freigelassen!`, true);
    }
  });

  // Noclip (Taste im Client, Level 4+). Live nur im Admindienst; dann auch unsichtbar.
  onClient('noclip_switch', [], (p) => {
    const c = characterOf(p);
    if (!c || adminLevel(p) < 4) return;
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
