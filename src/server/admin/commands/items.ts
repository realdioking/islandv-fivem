import { characters, type Character } from '../../character/character';
import { takeTargetOrSelf, rpLabel } from '../../character/lookup';
import { hooks } from '../../core/hooks';
import { announceAll, notify } from '../../core/notify';
import { players, type IvPlayer } from '../../core/player';
import { itemDef } from '../../inventory/catalog';
import { weaponHash } from '../../weapons/hashes';
import { allowTemporaryWeapon } from '../../weapons/index';
import { logAdmin } from '../log';
import { command, tryInt } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';

export const ITEM_RIGHTS = defineRights('Items', {
  giveitem: { label: '/giveitem – einem Spieler Items geben', minRank: 5 },
  giveall: { label: '/giveall – allen Spielern ein Item geben', minRank: 6 },
  rocket: { label: '/rocket – sich einen Feuerwerkswerfer geben', minRank: 6 },
  rocketall: { label: '/rocketall – allen Spielern Feuerwerk geben', minRank: 6 },
});
const R = ITEM_RIGHTS;

/**
 * ADM-01 / PLY-07 – Items und Feuerwerk aus ChatEvent.chat_send ("TEAM COMMANDS"): /giveitem, /giveall, /rocket, /rocketall.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - /giveitem, /giveall: Anzahl muss ≥ 1 sein. Der Bestand gab negative Mengen an addItem weiter (Inventar mit negativen
 *   bzw. 0-Beständen); das Port-Inventar ignoriert solche Mengen, die Erfolgsmeldung wäre dann falsch. /giveitem meldet
 *   „Die Anzahl muss mindestens 1 sein!“ (neuer Text), /giveall bricht still ab (Bestand: auch bei Eingabefehlern still).
 * - /rocket, /rocketall: Der Bestand gab das Feuerwerk nur an den Ped (nicht in character_weapons). PlayerSwitchWeapon nahm
 *   es dann jedem wieder weg und **bannte** Spieler ohne Adminlevel („Unallowed Weapon“) – /rocketall war eine Bann-Falle.
 *   Hier gilt das Feuerwerk für Empfänger als temporäre Waffe (allowTemporaryWeapon, wie Paintball/Halloween), bis sie
 *   den Server verlassen. Dafür prüft weapons/index.ts die Ausnahme jetzt auch bei der Feuerwerk-Regel für Level 0.
 */
/** Spieler (Server-ID), denen /rocket bzw. /rocketall Feuerwerk gegeben hat */
const rocketHolders = new Set<number>();
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
/** Convert.ToInt32: ganze Zahl im int-Bereich */
const toInt32 = (s: string | undefined) => {
  const n = tryInt(s);
  return n !== null && n >= INT32_MIN && n <= INT32_MAX ? n : null;
};

function giveFirework(src: number, ped: number, ammo: number): void {
  rocketHolders.add(src);
  GiveWeaponToPed(ped, weaponHash('Firework'), ammo, false, true);
}

/** ADMPANEL 19.12.2026: gemeinsam für /giveitem und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function giveItemAction(p: IvPlayer, t: Character, itemId: number, amount: number): string | null {
  if (amount < 1) return 'Die Anzahl muss mindestens 1 sein!';
  const item = itemDef(itemId);
  if (!item) return 'Es gibt kein Item mit dieser ID!';
  t.inv.addItem(itemId, amount);
  notify(p, 'green', 'Admin', `Du hast ${t.firstname} ${t.lastname} ${amount}x ${item.name} gegeben!`);
  notify(t.player, 'green', 'Admin', `Ein Admin hat dir ${amount}x ${item.name} gegeben.`);
  logAdmin(p, 'Item', `${p.accountName ?? ''} hat ${t.firstname} ${t.lastname} ${amount}x ${item.name} gegeben!`, true);
  return null;
}

export function registerItemCommands(): void {
  allowTemporaryWeapon((c, name) => name === 'Firework' && rocketHolders.has(c.player.id));
  hooks.playerLeaving.add('rocketCommands', (p) => {
    rocketHolders.delete(p.id);
  });

  // /giveitem Vorname Nachname ItemID Anzahl (Level 5+)
  command('/giveitem', ({ p, c, check }) => {
    if (!can(p, R.giveitem)) {
      notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
      return;
    }
    if (check.length < 3) {
      notify(p, 'red', 'Syntax', 'Benutzung: /giveitem [Vorname Nachname|Accountname] [ItemID] [Anzahl]');
      return;
    }
    // PLAYERARG 16.12.2026: Vor- und Nachname oder Accountname
    const { target: t, used } = takeTargetOrSelf(check, c, 1, 2); // SELFTARGET: /giveitem <ItemID> <Anzahl> = man selbst
    if (!t) {
      notify(p, 'red', 'Fehler', 'Der angegebene Spieler wurde nicht gefunden oder ist offline.');
      return;
    }
    const itemId = toInt32(check[1 + used]);
    const amount = toInt32(check[2 + used]);
    if (itemId === null || amount === null) {
      notify(p, 'red', 'Fehler', 'ItemID und Anzahl müssen Zahlen sein!');
      return;
    }
    if (itemId === -1) return;
    const error = giveItemAction(p, t, itemId, amount);
    if (error) notify(p, 'red', 'Admin', error);
  });

  // /giveall ItemID Anzahl (Level 6+)
  command('/giveall', ({ p, c, check }) => {
    if (check.length < 3) return;
    // Bestand: Convert in try/catch ohne Abbruch – scheitert nur die Anzahl, bleibt sie 1
    const itemId = toInt32(check[1]) ?? -1;
    const amount = itemId === -1 ? 1 : (toInt32(check[2]) ?? 1);
    if (itemId === -1) return;
    if (!can(p, R.giveall)) return;
    if (amount < 1) return;
    const item = itemDef(itemId);
    if (!item) {
      notify(p, 'red', 'Admin', 'Es gibt kein Item mit der ID!');
      return;
    }
    for (const t of characters.values()) t.inv.addItem(itemId, amount);
    announceAll('Information', `${p.accountName ?? ''} gibt jedem: ${amount}x${item.name}`, '773f3f', 20);
    notify(p, 'green', 'Admin', `Du hast allen ${amount}x${item.name} gegeben!`);
    logAdmin(p, 'Item', `${rpLabel(c)} hat allen ${amount}x${item.name} gegeben!`, true);
  });

  // /rocket (Level 6+) – Feuerwerkswerfer mit 5 Schuss
  command('/rocket', ({ p }) => {
    if (!can(p, R.rocket)) return;
    giveFirework(p.id, p.ped, 5);
  });

  // /rocketall (Level 6+) – jedem verbundenen Spieler 3 Schuss
  command('/rocketall', ({ p }) => {
    if (!can(p, R.rocketall)) return;
    for (const t of players.all()) giveFirework(t.id, t.ped, 3);
  });
}
