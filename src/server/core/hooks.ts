import { isPlayerLike, reportActivity } from './activity';
import { createLogger } from './logger';
import type { IvPlayer } from './player';

/**
 * Erweiterungspunkte zwischen Systemen. Ersetzt in RAGE direkte Querverweise
 * (z. B. PlayerConnected → Doors.setDoor / SpeedCamera.setData / Peds), damit spätere Wellen
 * sich einhängen können, ohne Auth- oder Charaktercode erneut anzufassen.
 */
const log = createLogger('hooks');

/** Art des Todes für hooks.characterDied */
export type DeathKind = 'standard' | 'halloween' | 'fracFight' | 'smg';

type Hook<A extends unknown[]> = (...args: A) => void | Promise<void>;

class HookList<A extends unknown[]> {
  private readonly list: { name: string; fn: Hook<A> }[] = [];
  constructor(private readonly label: string) {}
  add(name: string, fn: Hook<A>): void {
    this.list.push({ name, fn });
  }
  /** Führt alle Hooks nacheinander aus; ein fehlerhafter Hook stoppt die anderen nicht. */
  async run(...args: A): Promise<void> {
    for (const h of this.list) {
      try {
        await h.fn(...args);
      } catch (e) {
        log.error(`Hook ${this.label}/${h.name} fehlgeschlagen`, e);
      }
    }
    // CHECKAUTO 14.12.2026: Hook ausgelöst – nur für die Testcheckliste, nur mit Spieler als erstem Argument
    if (isPlayerLike(args[0])) reportActivity('hook', this.label, args[0]);
  }
  names(): string[] {
    return this.list.map((h) => h.name);
  }
}

export const hooks = {
  /** Spieler sieht den Login-Bildschirm (RAGE: PlayerConnected nach allen Prüfungen). */
  loginScreen: new HookList<[IvPlayer]>('loginScreen'),
  /** Charakter wurde ausgewählt und geladen (RAGE: login_select / CharacterHandler-Konstruktor). */
  characterLoaded: new HookList<[IvPlayer]>('characterLoaded'),
  /** Charakter ist gespawnt (RAGE: login_select, 3-s-Task: Adminknast / Checkpoint-Prison). */
  characterSpawned: new HookList<[IvPlayer]>('characterSpawned'),
  /** STARTER 17.12.2026: Charaktererstellung abgeschlossen und Spieler am Einreise-Spawn (creator.ts, nach finishCreation) */
  characterCreated: new HookList<[IvPlayer]>('characterCreated'),
  /** REFERRAL 18.12.2026: Visum (Charakter-Level) gestiegen – Payday, Ziele (z. B. Belohnungen für geworbene Spieler) */
  characterLevelUp: new HookList<[IvPlayer]>('characterLevelUp'),
  /** Spieler verlässt den Server, vor dem Speichern (RAGE: PlayerDisconnected). */
  playerLeaving: new HookList<[IvPlayer]>('playerLeaving'),
  /** Geplanter Neustart (/restart): nach dem Speichern der Charaktere, vor dem Kick (RAGE: restartTime → saveVehiclePos). */
  serverShutdown: new HookList<[]>('serverShutdown'),
  /** ADMINTAG2 15.12.2026: Fraktion eines geladenen Charakters geändert (Einladen, Entlassen, /sf) */
  fractionChanged: new HookList<[IvPlayer]>('fractionChanged'),
  /** Standard-Tod (PlayerDeath.HandleStandardDeath): Tragen, Farming, Telefonate beenden – Systeme hängen sich hier ein. */
  characterDied: new HookList<[IvPlayer, DeathKind]>('characterDied'),
  /** respawnCharacter: nach dem Krankenhaus-Respawn (z. B. Straftaten der letzten 20 Minuten löschen). */
  characterRespawned: new HookList<[IvPlayer]>('characterRespawned'),
  /** Haus/Sprungpunkt verlassen (exitHouseAndJumppoint) beim Tod und beim Fraktionskampf-Respawn. */
  leaveInteriors: new HookList<[IvPlayer]>('leaveInteriors'),
  /** Beamter hat einen Gefangenen über den Zellen-Ablauf eingesperrt (fraction/prison.ts putInCell, z. B. Haftbefehle). */
  prisonerJailed: new HookList<[officer: IvPlayer, prisoner: IvPlayer]>('prisonerJailed'),
  /** Gesamtprüfung 13.12.2026: Häftling aus dem Gefängnis entlassen (fraction/prison.ts prisonTick, z. B. offene Kaution verfällt). */
  prisonerReleased: new HookList<[prisoner: IvPlayer, characterId: number]>('prisonerReleased'),
  /** Gegenstand verschoben (inventory_moveItem erfolgreich, z. B. Beschlagnahme-Protokoll der Durchsuchungsbeschlüsse, justice/search-warrants.ts). */
  itemMoved: new HookList<[p: IvPlayer, oldInv: number, newInv: number, itemId: number, amount: number, typeId: number]>('itemMoved'),
  /**
   * SZCAP (14.12.2026): Spieler hat einem anderen Spieler Waffenschaden zugefügt – ausgelöst nur in weapons/damage.ts
   * handleWeaponDamage nach Waffenbesitz- und Distanzprüfung (verworfene Treffer, Stun Gun und Feuerwerk lösen nicht aus).
   * Für Szenario-Gefechte (fraction/szenario.ts). Hooks müssen billig sein (läuft je Treffer).
   */
  playerHit: new HookList<[attacker: IvPlayer, victim: IvPlayer, weaponHash: number]>('playerHit'),
};
