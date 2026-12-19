import { type Character } from '../../character/character';
import { characters } from '../../character/character';
import { takeOnlineTarget, takeTargetOrSelf, rpLabel, TARGET_NOT_FOUND } from '../../character/lookup';
import { applySkin, setClothes, setAccessory, setPedModel } from '../../character/skin';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import { type IvPlayer } from '../../core/player';
import { setAdminOutfit } from '../aduty';
import { logAdmin } from '../log';
import { command, tryInt } from '../../chat/registry';
import { PED_RHESUS } from './shared';
import { can, defineRights } from '../../core/rights';

export const PLAYER_RIGHTS = defineRights('Spieler', {
  kill: { label: '/kill – Spieler töten', minRank: 7 },
  heal: { label: '/heal – Spieler heilen', minRank: 4 },
  healall: { label: '/healall – alle Spieler heilen', minRank: 6 },
  armor: { label: '/armor – Spieler Rüstung geben', minRank: 4 },
  setped: { label: '/setped – Ped-Modell eines Spielers setzen', minRank: 4 },
  kleidung: { label: '/cc, /cp – eigene Kleidung/Accessoires dauerhaft setzen', minRank: 7 },
});

const R = PLAYER_RIGHTS;

/** ADMPANEL 19.12.2026: gemeinsam für /heal und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function healAction(p: IvPlayer, c: Character, t: Character): void {
  t.player.setHealth(100);
  t.health = 100;
  t.foodLevel = 100;
  t.thirstLevel = 100;
  notify(t.player, 'green', 'ADMIN', 'Du wurdest geheilt!');
  notify(p, 'green', 'ADMIN', `Du hast ${t.firstname} ${t.lastname} geheilt!`);
  logAdmin(p, 'Heal', `${rpLabel(c)} hat ${rpLabel(t)} geheilt!`, true);
}

/** ADMPANEL 19.12.2026: gemeinsam für /armor und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function armorAction(p: IvPlayer, c: Character, t: Character): void {
  t.player.armor = 100;
  t.armor = 100;
  notify(t.player, 'green', 'ADMIN', 'Du hast volle Rüstung erhalten!');
  notify(p, 'green', 'ADMIN', `Du hast ${t.firstname} ${t.lastname} Rüstung gegeben!`);
  logAdmin(p, 'Armor', `${rpLabel(c)} hat ${rpLabel(t)} Rüstung gegeben!`, true);
}

/** ADM-01 / PLY-07 – Spieler beeinflussen (/kill, /heal, /healall, /armor, /setped, /spy, /cc, /cp). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerPlayerCommands(): void {
  // /kill (Level 7+)
  command('/kill', ({ p, c, check }) => {
    if (!can(p, R.kill)) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t) return;
    t.player.setHealth(0);
    t.health = 0;
    t.player.armor = 0;
    t.armor = 0;
    logAdmin(p, 'Kill', `${rpLabel(c)} hat ${rpLabel(t)} gekillt!`, true);
  });

  // /heal (Level 4+)
  command('/heal', ({ p, c, check }) => {
    if (!can(p, R.heal)) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t) return notify(p, 'red', 'ADMIN', `${TARGET_NOT_FOUND} Verwendung: /heal [Vorname Nachname|Accountname]`);
    healAction(p, c, t);
  });

  // /healall (Level 6+)
  command('/healall', ({ p, c }) => {
    if (!can(p, R.healall)) return;
    for (const t of characters.values()) {
      t.player.setHealth(100);
      t.health = 100;
      t.foodLevel = 100;
      t.thirstLevel = 100;
      notify(t.player, 'green', 'ADMIN', 'Du wurdest vom Admin geheilt!');
    }
    notify(p, 'green', 'ADMIN', 'Alle Spieler wurden geheilt!');
    logAdmin(p, 'HealAll', `${rpLabel(c)} hat alle Spieler geheilt!`, true);
  });

  // /armor (Level 4+)
  command('/armor', ({ p, c, check }) => {
    if (!can(p, R.armor)) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t) return notify(p, 'red', 'ADMIN', `${TARGET_NOT_FOUND} Verwendung: /armor [Vorname Nachname|Accountname]`);
    armorAction(p, c, t);
  });

  // /setped Hash [Vorname Nachname] (Level 4+)
  command('/setped', ({ p, c, check }) => {
    if (!can(p, R.setped)) return;
    const ped = tryInt(check[1]);
    if (ped === null || ped < 0 || ped > 0xffffffff) return; // Convert.ToUInt32
    // PLAYERARG 16.12.2026: Ziel als Vor- und Nachname oder Accountname (vorher nur Name, alle Namenstreffer)
    if (check.length >= 3) {
      const { target: t } = takeOnlineTarget(check, 2);
      if (!t) return notify(p, 'red', 'Fehler', TARGET_NOT_FOUND);
      setPedModel(t.player, ped);
      logAdmin(p, 'PED', `${rpLabel(c)} hat das Model von ${t.firstname} ${t.lastname}(${t.player.accountName ?? ''})  zu ${check[1]!} gesetzt!`, true);
      return;
    }
    setPedModel(p, ped);
    logAdmin(p, 'PED', `${rpLabel(c)} hat sein Model zu ${check[1]!} gesetzt!`, true);
  });

  // /spy – unsichtbar als Affe (nur im Admindienst; Bestand ohne Levelprüfung, aduty setzt Level 1+ voraus)
  command('/spy', ({ p, c }) => {
    if (!c.aduty) return;
    c.invisible = !c.invisible;
    p.setShared('invisible', c.invisible);
    if (c.invisible) {
      p.setShared('spy', true);
      setPedModel(p, PED_RHESUS);
    } else {
      p.setShared('spy', false);
      applySkin(p, c);
      const lv = adminLevel(p);
      // Bestand: Level 8 fiel durch (doppelte "== 7"-Abfrage) → Textur 0; unverändert übernommen.
      const rank = lv === 4 ? 4 : lv === 5 ? 3 : lv === 6 ? 12 : lv === 7 ? 2 : 0;
      // Modellwechsel lädt asynchron; Kleidung erst danach setzen (RAGE setzte synchron).
      setTimeout(() => setAdminOutfit(p, c, rank), 600);
    }
    notify(p, 'purple', 'Teleport', `Du hast dich ${c.invisible ? 'unsichtbar' : 'sichtbar'} gemacht!`);
    logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich ${c.invisible ? 'unsichtbar' : 'sichtbar'} gemacht!`, true);
  });

  // /cc Komponente Drawable Textur und /cp Prop Drawable Textur (Level 7+), speichern dauerhaft
  const clothCommand = (prop: boolean) => async ({ p, c, check }: { p: IvPlayer; c: Character; check: string[] }) => {
    if (check.length < 4) return;
    const component = tryInt(check[1]);
    const drawable = tryInt(check[2]);
    const texture = tryInt(check[3]);
    if (component === null || drawable === null || texture === null) return;
    if (!can(p, R.kleidung)) return;
    if (component === -1 || drawable === -1) return;
    if (prop) {
      c.skin.prop[component] = { drawable, texture };
      setAccessory(p, component, drawable, texture);
      await db().execute(
        'INSERT INTO `character_properties` (`character_id`, `prop_slot`, `prop_drawable`, `prop_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `prop_drawable` = VALUES(`prop_drawable`), `prop_texture` = VALUES(`prop_texture`)',
        [c.characterId, component, drawable, texture],
      );
    } else {
      c.skin.cloth[component] = { drawable, texture };
      setClothes(p, component, drawable, texture);
      await db().execute(
        'INSERT INTO `character_cloth` (`character_id`, `cloth_slot`, `cloth_drawable`, `cloth_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `cloth_drawable` = VALUES(`cloth_drawable`), `cloth_texture` = VALUES(`cloth_texture`)',
        [c.characterId, component, drawable, texture],
      );
    }
  };
  command('/cc', clothCommand(false));
  command('/cp', clothCommand(true));
}
