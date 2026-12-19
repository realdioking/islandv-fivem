import { stopAnimation } from '../../character/animation';
import { characters, type Character } from '../../character/character';
import { takeOnlineTarget, takeTargetOrSelf, rpLabel, TARGET_NOT_FOUND } from '../../character/lookup';
import { applySkin, loadAppearance, setClothes } from '../../character/skin';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import type { IvPlayer } from '../../core/player';
import { removeMedicCallsOf } from '../../death/medic-calls';
import { forgetLastHit } from '../../weapons/damage';
import { logAdmin } from '../log';
import { command } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';
import { Fraction } from '../../../shared/fractions';

export const RECOVERY_RIGHTS = defineRights('Spieler', {
  revive: { label: '/revive – Spieler wiederbeleben', minRank: 4 },
  reviveall: { label: '/reviveall – alle Spieler wiederbeleben', minRank: 6 },
  uncuff: { label: '/uncuff – Handschellen eines Spielers lösen', minRank: 3 },
  remped: { label: '/remped – Ped-Modell zurücksetzen', minRank: 5 },
});
const R = RECOVERY_RIGHTS;

/**
 * ADM-01 / PLY-07 – Spielerzustand zurücksetzen aus ChatEvent.chat_send ("TEAM COMMANDS"): /revive, /reviveall, /uncuff, /remped.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - /revive: Der Block „Medic-Dispatch entfernen + Medics informieren“ prüfte `character.dead/hasItem(4)/flightMode` des
 *   **Admins** statt des Patienten (lief praktisch nie). Hier: Patient war tot und hat ein Smartphone ohne Flugmodus –
 *   genau die Bedingung, unter der addMedicCall einen Notruf angelegt hat.
 * - /reviveall: Die Schleife endete im Bestand nach dem ersten Charakter (`break`), belebt wurde also nur ein Spieler,
 *   obwohl Log und Befehl „alle“ meinen. Hier alle; der Admin-Log-Eintrag wird einmal statt je Spieler geschrieben.
 *   Die (ungenutzten) Pflichtwörter „Vorname Nachname“ des Bestands bleiben erforderlich.
 * - /revive, /reviveall: zusätzlich forgetLastHit (Port-Buchführung für Tötungs-Zuordnung, wie Defibrillator/Respawn).
 * - /uncuff: Der Bestand sendete „player_uncuff“, das kein Client-Skript behandelte – der Spieler blieb clientseitig
 *   gefesselt/eingefroren. Hier wie beim Entfesseln über das Interaktionsmenü (interaction/index.ts):
 *   player_setCuffed false, player_freeze false und Animation beenden.
 * - /remped: Character.load lud das Aussehen neu aus der Datenbank (skin.load) und setzte es (setSkin) –
 *   hier loadAppearance + applySkin.
 */

/** Gemeinsamer Zustands-Reset von /revive und /reviveall (Bestand: in beiden Zweigen ausgeschrieben) */
function resetDeathState(t: Character): void {
  t.dead = false;
  t.revived = false;
  t.respawn = false;
  t.deathTime = 0;
  t.respawnTime = 0;
  t.player.setHealth(100);
  t.health = 100;
  t.foodLevel = 100;
  t.thirstLevel = 100;
}
function clearDeathClient(t: Character, deathscreenFirst: boolean): void {
  const tp = t.player;
  stopAnimation(t);
  tp.setShared('dead', false);
  tp.setShared('stabilisiert', false);
  tp.setShared('player_freeze', false);
  tp.triggerEvent('player_actionLock', false);
  // /revive: zuerst Deathscreen schließen, dann player_setDeath (Bestand-Kommentar); /reviveall in alter Reihenfolge
  if (deathscreenFirst) tp.triggerEvent('window_force', 'Deathscreen');
  tp.triggerEvent('player_setDeath', false);
  tp.triggerEvent('death_godmode', false);
  if (!deathscreenFirst) tp.triggerEvent('window_force', 'Deathscreen');
  tp.triggerEvent('mouse_set', false);
  t.itemUse = false;
  forgetLastHit(t);
}

/** Modell zurücksetzen: Maske ab, Aussehen aus der DB, Waffen neu */
async function resetPed(t: Character): Promise<void> {
  setClothes(t.player, 1, 0, 0);
  t.skin = await loadAppearance(db(), t.characterId, t.gender);
  applySkin(t.player, t);
  t.weapons.giveAll();
}

/** ADMPANEL 19.12.2026: gemeinsam für /uncuff und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export function uncuffAction(p: IvPlayer, c: Character, t: Character): void {
  t.cuffed = false;
  t.policeCuffed = false;
  t.player.triggerEvent('player_setCuffed', false);
  t.player.triggerEvent('player_freeze', false);
  t.player.triggerEvent('player_actionLock', false);
  stopAnimation(t);
  notify(p, 'green', 'Entfesseln', `Du hast ${rpLabel(t)} entfesselt!`);
  logAdmin(p, 'Entfesseln', `${rpLabel(c)} hat ${rpLabel(t)} entfesselt!`, true);
}

export function registerRecoveryCommands(): void {
  // /revive Vorname Nachname (Level 4+)
  command('/revive', ({ p, c, check }) => {
    if (!can(p, R.revive)) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t) return;
    const wasDead = t.dead;
    resetDeathState(t);
    notify(p, 'green', 'Admin', `${t.player.accountName ?? ''} wurde wiederbelebt!`);
    notify(t.player, 'green', 'Leben', 'Dir wurde eine neue Chance gewährt!');
    logAdmin(p, 'Revive', `${rpLabel(c)} hat ${rpLabel(t)} wiederbelebt!`, true);
    clearDeathClient(t, true);
    if (wasDead && t.inv.hasItem(4) && !t.flightMode) {
      removeMedicCallsOf(t);
      const patientName = `${t.firstname} ${t.lastname}`;
      for (const m of characters.values()) {
        if ((m.fractionId === Fraction.SAMD || m.fmedic) && m.duty) {
          notify(m.player, 'green', 'Verletzter', `${patientName} konnte behandelt werden!`);
          m.player.triggerEvent('sound_play', 'notification', 30, false);
        }
      }
    }
  });

  // /reviveall Vorname Nachname (Level 6+) – Namen werden wie im Bestand verlangt, aber nicht genutzt
  command('/reviveall', ({ p, c, check }) => {
    if (check.length < 3) return;
    if (!can(p, R.reviveall)) return;
    for (const t of [...characters.values()]) {
      resetDeathState(t);
      notify(p, 'green', 'Admin', `${t.player.accountName ?? ''} wurde wiederbelebt!`);
      notify(t.player, 'green', 'Leben', 'Dir wurde eine neue Chance gewährt!');
      clearDeathClient(t, false);
      removeMedicCallsOf(t);
    }
    logAdmin(p, 'Revive', `${rpLabel(c)} hat alle Spieler wiederbelebt!`, true);
  });

  // /uncuff Vorname Nachname (Level 3+, nur im Admindienst)
  command('/uncuff', ({ p, c, check }) => {
    if (!can(p, R.uncuff)) return;
    const t = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    if (!t || !c.aduty) return;
    uncuffAction(p, c, t);
  });

  // /remped [Vorname Nachname|Accountname] (Level 5+) – Modell zurücksetzen (mit Ziel: Ziel, sonst man selbst)
  // PLAYERARG 16.12.2026: Ziel auch per Accountname (vorher nur genau „Vorname Nachname“)
  command('/remped', async ({ p, c, check }) => {
    if (!can(p, R.remped)) return;
    if (check.length >= 2) {
      const { target: t } = takeOnlineTarget(check);
      if (!t) return notify(p, 'red', 'Fehler', TARGET_NOT_FOUND);
      await resetPed(t);
      logAdmin(p, 'PED', `${rpLabel(c)} hat das Model von ${t.firstname} ${t.lastname}(${t.player.accountName ?? ''}) zurückgesetzt!`, true);
      return;
    }
    await resetPed(c);
    logAdmin(p, 'PED', `${rpLabel(c)} hat sein Model zurückgesetzt!`, true);
  });
}

