import { createLogger } from '../core/logger';
import type { Vec3 } from '../core/player';
import { alertState } from '../fraction/state-alerts';
import type { Character } from '../character/character';
import { addLspdCall } from '../phone/service';

/**
 * SECALARM 19.12.2026 (Betreiber: „das aufbrechen von türen und jumppoints meldet einen notruf an das PD, die route führt
 * zum standort … notruf soll heißen ‚Es wurde ein Sicherheitsalarm gemeldet‘ auch wenn in ein Haus eingebrochen wird …
 * dispatch soll aber erst kommen wenn man erfolgreich aufgebrochen hat“).
 *
 * Eine Stelle für Türen (world/doors.ts), Jumppoints/Aufzüge (world/jumppoint-break.ts) und Häuser (crime/burglary.ts).
 * Nur nach erfolgreichem Aufbrechen aufrufen. Der Notruf steht in der SAPD-Leitstelle; „Route“ führt zu `at`.
 */
export const ALARM_TEXT = 'Es wurde ein Sicherheitsalarm gemeldet';
const log = createLogger('security_alarm');

/** Liefert die benachrichtigten Beamten (SAPD/FIB im Dienst, Army mit Streifendienst-Freigabe) */
export function raiseSecurityAlarm(place: string, at: Vec3): Character[] {
  addLspdCall(place, ALARM_TEXT, '', { x: at.x, y: at.y, z: at.z });
  log.info(`Sicherheitsalarm: ${place}`);
  return alertState('pd', { color: 'red', header: 'Leitstelle', text: `${ALARM_TEXT}: ${place}`, seconds: 15, sound: true });
}
