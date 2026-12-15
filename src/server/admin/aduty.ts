import { characterOf, type Character } from '../character/character';
import { applySkin, setAccessory, setClothes, setPedModel } from '../character/skin';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { logAdmin } from './log';
import { rpLabel } from '../character/lookup';
import { can, defineRights } from '../core/rights';
import { sendNametags } from './nametags';

const R = defineRights('Admindienst', {
  aduty: { label: '/aduty, F12 – Admindienst an/aus', minRank: 1 },
  showName: { label: 'Admindienst: Spielernamen beim Dienstwechsel ein-/ausblenden', minRank: 4 },
});

/** Texturvariante der Admin-Kleidung je Adminlevel (PressF12Event.ToggleAduty). */
export function adutyClothesRank(level: number): number {
  if (level === 1) return 10; // GD
  if (level === 2) return 13; // Einreise
  if (level === 3) return 5; // Supporter
  if (level === 4) return 4; // Moderator
  if (level === 5) return 8; // Administrator
  if (level === 6) return 12; // Head Administrator
  if (level === 7) return 2; // Manager
  if (level === 8) return 2; // Projektleitung
  return 0;
}

/** Admin-Outfit (identisch in ToggleAduty und /spy). */
export function setAdminOutfit(p: IvPlayer, c: Character, rank: number): void {
  if (!c.gender) {
    // weiblich
    setClothes(p, 1, 135, rank);
    setClothes(p, 2, 0, 0);
    setClothes(p, 3, 10, 0);
    setClothes(p, 4, 121, rank);
    setClothes(p, 6, 82, rank);
    setClothes(p, 8, 8, 0);
    setClothes(p, 9, 0, 0);
    setClothes(p, 11, 300, rank);
  } else {
    setClothes(p, 1, 135, rank);
    setClothes(p, 2, 0, 0);
    setClothes(p, 3, 3, 0);
    setClothes(p, 4, 114, rank);
    setClothes(p, 6, 78, rank);
    setClothes(p, 8, 15, 0);
    setClothes(p, 9, 0, 0);
    setClothes(p, 11, 287, rank);
  }
  for (const slot of [0, 1, 2, 6, 7]) setAccessory(p, slot, -1, 0);
}

/** RemoteEvent/Keypress/PressF12Event.ToggleAduty – genutzt von /aduty (und später F12, PLY-06). */
export function toggleAduty(p: IvPlayer): void {
  const c = characterOf(p);
  if (!c) return;
  const level = adminLevel(p);
  if (!can(p, R.aduty)) return;

  c.aduty = !c.aduty;
  p.triggerEvent('player_aduty', c.aduty, level);
  p.setShared('aduty', c.aduty);

  if (can(p, R.showName)) {
    c.showName = !c.showName;
    p.setShared('aShowName', c.showName);
    p.triggerEvent('player_aShow', c.showName);
  }
  // ADMINTAG 15.12.2026: Nametag-Liste (Name, Charakter-ID) nur im Dienst – beim Verlassen leere Liste
  sendNametags(p);

  if (c.aduty) {
    setAdminOutfit(p, c, adutyClothesRank(level));
    notify(p, 'green', 'ADUTY', 'Du bist in den Dienst gegangen!');
    logAdmin(p, 'ADUTY', `${rpLabel(c)} ist in den Admindienst gegangen!`, true);
    return;
  }

  // Audit 12.12.2026: Noclip, Unsichtbarkeit und Spy enden mit dem Admindienst (live sonst nicht mehr abschaltbar)
  if (c.noClip) {
    c.noClip = false;
    p.triggerEvent('switch_noclip_state', false);
  }
  if (c.invisible) {
    c.invisible = false;
    p.setShared('invisible', false);
  }
  if (p.getShared('spy') === true) p.setShared('spy', false);
  setClothes(p, 1, 0, 0);
  p.setHealth(c.health);
  p.armor = c.armor;
  applySkin(p, c); // Character.load(player) → setSkin
  notify(p, 'red', 'ADUTY', 'Du bist aus dem Dienst gegangen!');
  setTimeout(() => {
    // PressF12Event:96-104 – Zombie-Skin nach dem Dienst wieder setzen (EVT-02)
    if (c.isZombie) setTimeout(() => setPedModel(p, 2890614022), 500);
    if (c.inPrison) {
      if (c.gender) {
        setClothes(p, 3, 5, 0);
        setClothes(p, 4, 9, 4);
        setClothes(p, 6, 8, 0);
        setClothes(p, 8, 15, 0);
        setClothes(p, 9, 0, 0);
        setClothes(p, 11, 5, 0);
      } else {
        setClothes(p, 3, 0, 0);
        setClothes(p, 4, 4, 5);
        setClothes(p, 6, 1, 0);
        setClothes(p, 8, 14, 0);
        setClothes(p, 9, 0, 0);
        setClothes(p, 11, 23, 0);
      }
    }
  }, 500);
  logAdmin(p, 'ADUTY', `${rpLabel(c)} ist aus dem Admindienst gegangen!`, true);
}
