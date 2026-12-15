import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { world } from '../core/world';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { isSuspended } from '../../shared/suspension';
import { arg } from '../../shared/validation';
import { onDefconChanged, setDefconLevel } from './army-patrol';
import { logService } from './service-log';

/**
 * DEFCON per Laptop (Betreiberwunsch 14.12.2026, docs/specs/ARMYPAT-streifenfreigabe.md Abschnitt „DEFCON per Laptop“):
 * „mach das die defcon stufe für R10+ über die fraktions app da wo bei übersicht defcon angezeigt wird einstellbar ist
 * inklusive bestätigung und das sollen nur 10+ von PD, FIB, GOV und Army können“.
 *
 * - `changeDefcon` ist die gemeinsame Wirkung von /defcon und Laptop: Stufe setzen (army-patrol.ts setDefconLevel –
 *   speichert sie und erteilt/entzieht die Army-Streifendienst-Freigabe), Durchsage an alle Spieler (Text und Farbe wie
 *   im Bestand), Rückmeldung an den Handelnden, Dienstprotokoll (`defcon_set`) und Serverprotokoll.
 *   Gleiche Stufe → nur Hinweis, keine Durchsage (kein Durchsage-Spam; gilt auch für /defcon).
 * - Rechte Laptop (`defconLaptopError`): Fraktion SAPD (2), FIB (3), Regierung/DOJ (6), Army (7) = STATE_FRACTIONS,
 *   Rang ≥ `defcon.laptopMinRank` (Standard 10), nicht suspendiert. Dienst wird NICHT verlangt (auch /defcon verlangt
 *   ihn im Bestand nicht). Der Befehl /defcon behält seine Bestandsgrenze Rang 11 (chat/commands-player.ts).
 * - Ratenlimit: Event-Gewicht 5 (core/events) plus eine Sperre von 10 Sekunden je Charakter nach einer Ausrufung per
 *   Laptop – die Durchsage geht an alle Spieler, ein manipulierter Client soll sie nicht fluten können.
 * - Nach jeder Änderung (Laptop, /defcon, Uhrzeit-Automatik) erhalten alle Mitglieder der Staatsfraktionen
 *   `laptop_defcon_update(level)`; die offene Übersicht (LSPD/FIB/GOVERMENT/ARMY) aktualisiert die Kachel.
 */
const log = createLogger('defcon');

const S_LAPTOP_MIN_RANK = defineSetting({
  key: 'defcon.laptopMinRank',
  label: 'DEFCON im Laptop: Mindestrang (SAPD, FIB, Regierung, Army)',
  category: 'Fraktionen',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
  hint: 'Ab diesem Rang können SAPD, FIB, Regierung und Army die DEFCON-Stufe in der Übersicht ihres Laptops ausrufen. Betreiberwunsch: 10 (Befehl /defcon bleibt bei Rang 11)',
});
export const defconLaptopMinRank = (): number => S_LAPTOP_MIN_RANK.get();

/** Sperre je Charakter nach einer Ausrufung per Laptop */
export const DEFCON_LAPTOP_COOLDOWN_MS = 10_000;
const lastLaptopSet = new Map<number, number>();

export const isValidDefcon = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 5;

/** Prüfung für den Laptop; null = erlaubt, sonst Meldung für den Spieler */
export function defconLaptopError(c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'>): string | null {
  if (!STATE_FRACTIONS.includes(c.fractionId)) return 'Nur SAPD, FIB, Regierung und Army können die DEFCON-Stufe ändern.';
  if (c.fracRank < defconLaptopMinRank()) return `Du brauchst mindestens Rang ${defconLaptopMinRank()}, um die DEFCON-Stufe zu ändern.`;
  if (isSuspended(c)) return 'Du bist suspendiert und kannst die DEFCON-Stufe nicht ändern.';
  return null;
}
/** Anzeige der Auswahl 1–5 in der DEFCON-Kachel (der Server prüft beim Absenden erneut) */
export const canSetDefcon = (c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'> | null | undefined): boolean => !!c && defconLaptopError(c) === null;

/**
 * UI-Layoutprüfung 15.12.2026 (Betreiber: „Defcon stufen sollen nur in der eigenen fraktionsapp änderbar sein.“):
 * App-Kennung (Komponentenname der Fraktions-App, wie im Client-Routing src/client/modules/laptop.ts) → Fraktion der App.
 * Die Leitung anderer Staatsfraktionen sieht die DEFCON-Kachel fremder Apps weiter (Einsicht), aber nur als Zahl.
 */
export const DEFCON_APP_FRACTION: Readonly<Record<string, number>> = Object.freeze({
  LSPD: Fraction.SAPD,
  FIB: Fraction.FIB,
  GOVERMENT: Fraction.DOJ,
  ARMY: Fraction.ARMY,
});
/** Auswahl 1–5 in der Übersicht der App mit Fraktion `appFractionId`: nur in der eigenen Fraktions-App */
export const canSetDefconInApp = (c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'> | null | undefined, appFractionId: number): boolean =>
  !!c && c.fractionId === appFractionId && canSetDefcon(c);

export type DefconVia = 'laptop' | 'command';

/**
 * Gemeinsame Wirkung von /defcon und Laptop (Rechte prüft der Aufrufer).
 * 'set' = ausgerufen, 'unchanged' = Stufe galt bereits (Hinweis, keine Durchsage), 'invalid' = keine Stufe 1–5.
 */
export function changeDefcon(p: IvPlayer, c: Character, level: number, via: DefconVia): 'set' | 'unchanged' | 'invalid' {
  if (!isValidDefcon(level)) {
    notify(p, 'red', 'DEFCON', 'Die DEFCON-Stufe muss zwischen 1 und 5 liegen.');
    return 'invalid';
  }
  const previous = world.defconLevel;
  if (previous === level) {
    notify(p, 'yellow', 'DEFCON', `DEFCON ${level} gilt bereits – es wurde keine Durchsage gesendet.`);
    return 'unchanged';
  }
  // ARMYPAT 14.12.2026: zentral – setzt die Stufe, speichert sie und erteilt/entzieht die Army-Streifendienst-Freigabe
  setDefconLevel(level);
  announceAll('DEFCON', `Es wurde DEFCON ${level} ausgerufen!`, '773f3f', 20);
  notify(p, 'green', 'DEFCON', `DEFCON-Stufe auf ${level} gesetzt.`);
  const source = via === 'laptop' ? 'Laptop' : '/defcon';
  logService(c, 'defcon_set', `DEFCON ${previous} → ${level} (${source})`);
  log.info(`DEFCON ${previous} → ${level} durch ${c.firstname} ${c.lastname} (Fraktion ${c.fractionId}, Rang ${c.fracRank}, ${source})`);
  return 'set';
}

/**
 * laptop_defcon_set(level, app): Ausrufung aus der Übersicht eines Staats-Laptops (nach Bestätigung in der UI).
 * UI-Layoutprüfung 15.12.2026: `app` = App, aus der gesendet wurde (LSPD/FIB/GOVERMENT/ARMY); nur die eigene Fraktions-App
 * darf die Stufe ändern. Fehlt die Kennung oder passt sie nicht zur eigenen Fraktion → abgelehnt (manipulierter/alter Client).
 */
export function setDefconFromLaptop(p: IvPlayer, c: Character, level: number, app: string, now = Date.now()): 'set' | 'unchanged' | 'invalid' | 'denied' | 'cooldown' {
  const err = defconLaptopError(c);
  if (err) {
    notify(p, 'red', 'DEFCON', err);
    return 'denied';
  }
  if (!Object.prototype.hasOwnProperty.call(DEFCON_APP_FRACTION, app) || DEFCON_APP_FRACTION[app] !== c.fractionId) {
    notify(p, 'red', 'DEFCON', 'Die DEFCON-Stufe kannst du nur in der App deiner eigenen Fraktion ändern.');
    return 'denied';
  }
  if (!isValidDefcon(level)) return changeDefcon(p, c, level, 'laptop');
  const last = lastLaptopSet.get(c.characterId) ?? 0;
  const wait = Math.ceil((last + DEFCON_LAPTOP_COOLDOWN_MS - now) / 1000);
  if (wait > 0) {
    notify(p, 'red', 'DEFCON', `Bitte warte noch ${wait} Sekunden, bevor du erneut eine DEFCON-Stufe ausrufst.`);
    return 'cooldown';
  }
  const result = changeDefcon(p, c, level, 'laptop');
  if (result === 'set') lastLaptopSet.set(c.characterId, now);
  return result;
}

/** Offene Laptops der Staatsfraktionen aktualisieren (nur die DEFCON-Kachel; die App ignoriert es, wenn sie zu ist) */
export function pushDefconLevel(level: number): void {
  for (const o of characters.values()) {
    if (!o.loaded || !STATE_FRACTIONS.includes(o.fractionId) || !isConnected(o.player)) continue;
    o.player.triggerEvent('laptop_defcon_update', level);
  }
}

export function registerLaptopDefcon(): void {
  onDefconChanged((level) => pushDefconLevel(level));
  onClient(
    'laptop_defcon_set',
    [arg.int(1, 5), arg.str(16)] as const, // UI-Layoutprüfung 15.12.2026: zweiter Wert = App-Kennung (LSPD/FIB/GOVERMENT/ARMY)
    (p, level, app) => {
      const c = characterOf(p);
      if (c) setDefconFromLaptop(p, c, level, app);
    },
    { cost: 5 }, // Durchsage an alle Spieler – zusätzlich 10 s Sperre je Charakter (setDefconFromLaptop)
  );
}

/** Nur für Tests */
export const resetDefconCooldownsForTests = (): void => lastLaptopSet.clear();
