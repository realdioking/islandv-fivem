import { arg } from '../../shared/validation';
import { playAnimation, stopAnimation, stopAnimationSmooth } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { setAccessory, setClothes } from '../character/skin';
import { onClient, type ClientEventOptions } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { players, type IvPlayer } from '../core/player';
import { logAdmin } from '../admin/log';
import { toggleAduty } from '../admin/aduty';
import { sendNametags } from '../admin/nametags';
import { rpLabel } from '../character/lookup';
import { setVoiceRange, voiceRangeOf } from './voice';
import { pressE } from './press-e';
import { can, defineRights } from '../core/rights';
import { Fraction } from '../../shared/fractions';

const R = defineRights('Admindienst', {
  f7Names: { label: 'F7 – Spielernamen anzeigen (unbewaffnet)', minRank: 5 },
});

/**
 * PLY-06 – Server-Gegenstücke der Tasten (RemoteEvent/Keypress/*.cs, AnimationList/FingerPointEvent.cs).
 * Tasten, deren Systeme noch fehlen (E, K, L, O, F2–F4, F10, Komma, Punkt, …), stehen in docs/STATUS.md.
 */
const WEAPON_UNARMED = 0xa2719263;

function inVehicle(p: IvPlayer): boolean {
  return GetVehiclePedIsIn(p.ped, false) !== 0;
}

/** onClient mit Charakterprüfung (Bestand: Var.character.TryGetValue …). */
function onKey(name: string, handler: (p: IvPlayer, c: Character) => void | Promise<void>, opts: ClientEventOptions = {}): void {
  onClient(name, [], (p) => {
    const c = characterOf(p);
    if (c) return handler(p, c);
  }, opts);
}

/** Sichtweite für die Zeige-Richtung anderer Spieler (m) */
const FINGERPOINT_RANGE = 50;

export function registerKeypress(): void {
  // F12 – Admindienst
  onKey('press_f12', (p, c) => {
    logKeypress(c.characterId, 'F12');
    toggleAduty(p);
  });

  // F7 – Namen anzeigen (Admin 5+, unbewaffnet)
  onKey('press_f7', (p, c) => {
    logKeypress(c.characterId, 'F7');
    if (!can(p, R.f7Names)) return;
    if (GetSelectedPedWeapon(p.ped) >>> 0 !== WEAPON_UNARMED) return;
    c.showName = !c.showName;
    p.setShared('aShowName', c.showName);
    p.triggerEvent('player_aShow', c.showName);
    sendNametags(p); // ADMINTAG 15.12.2026: Nametag-Liste an/aus
    logAdmin(p, 'ADUTY', `${rpLabel(c)} lässt sich die Namen ${c.showName ? 'nun' : 'nicht mehr'} anzeigen!`, true);
  });

  // F5 – Animationsfenster
  onKey('press_f5', (p, c) => {
    logKeypress(c.characterId, 'F5');
    p.triggerEvent('window_show', 'Animation');
    p.triggerEvent('mouse_set', true);
  });

  // Y – Sprachreichweite (Megafon nur Fraktion 1–10 im Dienst)
  onKey('press_y', (p, c) => {
    switch (voiceRangeOf(p)) {
      case 'Flüstern':
        setVoiceRange(p, 'Normal');
        p.triggerEvent('stats_voiceRange', 2);
        break;
      case 'Normal':
        setVoiceRange(p, 'Schreien');
        p.triggerEvent('stats_voiceRange', 3);
        break;
      case 'Schreien':
        if (c.fractionId >= 1 && c.fractionId <= 10 && c.duty) {
          setVoiceRange(p, 'Megafon');
          p.triggerEvent('stats_voiceRange', 4);
        } else {
          setVoiceRange(p, 'Flüstern');
          p.triggerEvent('stats_voiceRange', 1);
        }
        break;
      case 'Megafon':
        setVoiceRange(p, 'Flüstern');
        p.triggerEvent('stats_voiceRange', 1);
        break;
    }
  });

  // J (zu Fuß) – Helm auf/ab
  onKey('press_j', (p, c) => {
    logKeypress(c.characterId, 'J');
    if (inVehicle(p)) return;
    if (!c.helmed) {
      const prop = c.skin.prop[0];
      if (prop) setAccessory(p, 0, prop.drawable, prop.texture);
    } else {
      setAccessory(p, 0, -1, 0);
    }
    c.helmed = !c.helmed;
  });

  // H – Hände hoch
  onKey('press_h', (p, c) => {
    logKeypress(c.characterId, 'H');
    if (inVehicle(p)) return;
    // BUG-21 behoben: Bestand prüfte (!dead || !cuffed || !policeCuffed) – immer wahr; Hände hoch nur lebend und ungefesselt
    if (!c.dead && !c.cuffed && !c.policeCuffed) {
      c.handUp = !c.handUp;
      if (c.handUp) playAnimation(c, 'mp_pol_bust_out', 'guard_handsup_loop', { flag: 49 });
      else stopAnimation(c);
    }
  });

  // M – Maske auf/ab
  onKey('press_m', (p, c) => {
    logKeypress(c.characterId, 'M');
    playAnimation(c, 'mp_masks@low_car@ds@', 'put_on_mask', { flag: 49, duration: -1, freeze: false });
    setTimeout(() => stopAnimation(c), 500);
    if (c.sack) return;
    const toggleMask = () => {
      if (!c.masked) {
        const cloth = c.skin.cloth[1];
        if (cloth) setClothes(p, 1, cloth.drawable, cloth.texture);
      } else {
        setClothes(p, 1, 0, 0);
      }
      c.masked = !c.masked;
    };
    if (c.fractionId === Fraction.SAMD) {
      if (c.duty) return;
      toggleMask();
    } else if (c.fractionId === Fraction.SAPD) {
      if (c.duty) {
        if (c.gtf) toggleMask();
      } else toggleMask();
    } else toggleMask();
  });

  // P – Position auffrischen (Spieler im Umkreis von 50 m laden ihn neu)
  onKey('refreshPlayerPosition', (p, c) => {
    logKeypress(c.characterId, 'P');
    if (inVehicle(p)) return;
    if (c.animation || c.itemUse) return;
    const here = p.position;
    for (const other of players.all()) {
      if (other.distanceTo(here) <= 50) other.triggerEvent('player_refresh', p.id);
    }
  });

  // E – Systeme hängen sich über onPressE ein (press-e.ts)
  onKey('press_e', (p, c) => pressE(p, c));

  // E (zusätzlich zu press_e) – laufende Item-Aktion abbrechen
  onKey('press_eWeste', (p, c) => {
    if (!c.itemUse) return;
    c.itemUse = false;
    c.eCancelAt = Date.now(); // ECANCEL: das folgende press_e desselben Tastendrucks startet nichts neu
    c.task += 1;
    stopAnimationSmooth(c);
    p.triggerEvent('progress_visible', false);
    p.triggerEvent('player_actionLock', false); // ACTIONLOCK 15.12.2026: Abbruch löst die Sperre sofort
    // Nicht eingereiht: Abbruch muss einen laufenden, wartenden Handler (Dealer-Verkauf) sofort erreichen; rein synchron.
  }, { serial: false });

  // B – Zeigen (AnimationList/FingerPointEvent.cs); Bestand: an alle Spieler
  onClient('fpsync.update', [arg.num(-1000, 1000), arg.num(-1000, 1000)] as const, (p, camPitch, camHeading) => {
    if (!characterOf(p)) return;
    // Audit 12.12.2026: 10 Hz – Statebag nur beim Wechsel schreiben, Richtung nur an Spieler in Sichtweite
    if (p.getShared('fingerpoint') !== true) p.setShared('fingerpoint', true);
    const pos = p.position;
    for (const other of players.all()) {
      if (other.id === p.id || other.dimension !== p.dimension || other.distanceTo(pos) > FINGERPOINT_RANGE) continue;
      other.triggerEvent('fpsync.update', p.id, camPitch, camHeading);
    }
    // Nicht eingereiht: 10 Hz Richtungs-Sync, rein synchron – darf nicht hinter langsamen Handlern stauen.
  }, { serial: false });
  onKey('pointingStop', (p, c) => {
    if (inVehicle(p)) return;
    p.setShared('fingerpoint', false);
    stopAnimation(c);
  });

}
