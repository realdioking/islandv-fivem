import { SELF_TARGET_STATE_KEY } from '../../shared/self-target';
import { createLogger } from './logger';
import { defineSetting, onSettingChange } from './server-settings';

/**
 * 13.12.2026 – Testserver: Aktionen an sich selbst (Betreiberwunsch „auf dem Testserver soll man auch alle commands
 * oder alles was man nicht gegen sich selbst machen kann machen können was möglich ist“).
 *
 * Der Betreiber testet allein. Befehle und Interaktionen, die sonst „nicht an dir selbst“ ablehnen, sind auf dem
 * Testserver (`islandv_testserver true`) auch auf den eigenen Charakter anwendbar, solange die Einstellung
 * `test.allowSelfTarget` (Standard an) aktiv ist. Auf dem Live-Server liefert `allowSelfTarget()` IMMER false –
 * die Einstellung allein schaltet nichts frei. Jede Ausnahme im Code fragt diese eine Funktion ab.
 *
 * Der Client erfährt den Schalter über den Global-State-Bag `ivSelfTarget` (nur der Server kann ihn schreiben); er
 * dient nur der Bequemlichkeit (X-Menü ohne Blickziel = eigene Person). Geprüft wird ausschließlich serverseitig.
 */
const log = createLogger('self-target');

const S_ALLOW_SELF = defineSetting({
  key: 'test.allowSelfTarget',
  label: 'Testserver: Aktionen an sich selbst erlauben',
  category: 'Testserver',
  type: 'bool',
  default: true,
  hint: 'nur mit islandv_testserver true wirksam; live immer aus',
});

const isTestServer = (): boolean => GetConvar('islandv_testserver', 'false') === 'true';

/** Darf ein Spieler auf diesem Server sich selbst als Ziel wählen? (nur Testserver + Einstellung) */
export function allowSelfTarget(): boolean {
  return isTestServer() && S_ALLOW_SELF.get();
}

/** true, wenn `actor` und `target` dieselbe Person sind und Selbst-Ziel hier NICHT erlaubt ist (→ ablehnen) */
export function selfBlocked(actor: unknown, target: unknown): boolean {
  return actor === target && !allowSelfTarget();
}

/** true, wenn es ein erlaubtes Selbst-Ziel auf dem Testserver ist (für Sonderwege, z. B. Vorbedingung „gefesselt“) */
export function isAllowedSelf(actor: unknown, target: unknown): boolean {
  return actor === target && allowSelfTarget();
}

function publish(): void {
  if (typeof GlobalState === 'undefined') return; // Tests ohne FiveM-Laufzeit
  GlobalState.set(SELF_TARGET_STATE_KEY, allowSelfTarget(), true);
}

/** Beim Start: Schalter an die Clients verteilen und bei Änderung im Einstellungs-Panel nachziehen */
export function registerSelfTarget(): void {
  publish();
  onSettingChange(S_ALLOW_SELF.spec.key, publish);
  if (allowSelfTarget()) log.warn('TESTSERVER: Aktionen an sich selbst sind erlaubt (test.allowSelfTarget). Nie auf dem Live-Server aktiv.');
}
