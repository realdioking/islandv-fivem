import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { resetCivildutyFake } from '../interaction/documents';
import { onPressE } from '../keypress/press-e';
import { arg } from '../../shared/validation';
import { isSuspended, suspendedDutyText } from '../../shared/suspension';
import { endCivilduty } from './core';
import { logService } from './service-log';

/**
 * FRA-05 Zivildienst (FIB/Undercover): PressEEvent.cs (Zivildienst-Punkt), YesNoEvent.cs civilduty_enter und
 * yesNo_civildutyLeave, YesNo.getData("civildutyLeave"). Die Tarnidentität (Ausweis/Lizenzen) liefert
 * interaction/documents.ts (civildutyFake), die Freigabe über den FIB-Laptop laptop/fib.ts.
 *
 * SEC-65: Im Bestand waren civilduty_enter und yesNo_civildutyLeave jederzeit und überall aufrufbar (der Deckname
 * ließ sich ohne Besuch des Punkts setzen bzw. wechseln). Port: nur nach E am Punkt (Erwartung, 2,5 m).
 */
const log = createLogger('civilduty');

export const CIVILDUTY_POINT = { x: 119.21938, y: -727.4314, z: 242.15189 };
export const CIVILDUTY_RANGE = 2.5;
const NAME_MAX = 32;

const atPoint = (p: IvPlayer) => p.distanceTo(CIVILDUTY_POINT) <= CIVILDUTY_RANGE;

/** PressEEvent: Zivildienst-Punkt */
export function pressECivilduty(p: IvPlayer, c: Character): boolean {
  if (!c.civilduty || !atPoint(p)) return false;
  if (c.civildutyActive) {
    expectCallback(p, 'yesNo_civildutyLeave', 5 * 60_000);
    p.triggerEvent('hud_show', 'CivildutyLeave', JSON.stringify({ title: 'Zivildienst', text: 'Möchtest du den Zivildienst verlassen?', function: 'yesNo_civildutyLeave', id: 0 }));
  } else {
    // 13.12.2026: Suspendierte können nicht in den Undercover-Einsatz (Dienstsperre gilt für alle Dienstarten)
    if (isSuspended(c)) {
      notify(p, 'red', 'Zivildienst', suspendedDutyText(c.suspend!, 'Zivildienst'));
      return true;
    }
    expectCallback(p, 'civilduty_enter', 5 * 60_000);
    p.triggerEvent('hud_show', 'CivildutyName', '');
  }
  return true;
}

/** YesNoEvent.civilduty_enter */
export async function enterCivilduty(p: IvPlayer, c: Character, firstname: string, lastname: string): Promise<void> {
  if (!c.civilduty) return;
  if (!atPoint(p)) return;
  if (isSuspended(c)) return notify(p, 'red', 'Zivildienst', suspendedDutyText(c.suspend!, 'Zivildienst'));
  if (firstname.trim() === '' || lastname.trim() === '') {
    expectCallback(p, 'civilduty_enter', 5 * 60_000); // Fenster bleibt offen, erneuter Versuch
    return notify(p, 'red', 'Zivildienst', 'Bitte Vorname und Nachname angeben.');
  }
  const first = firstname.trim().slice(0, NAME_MAX);
  const last = lastname.trim().slice(0, NAME_MAX);
  try {
    await db().execute('UPDATE `characters` SET `civilduty_active` = 1, `civilduty_firstname` = ?, `civilduty_lastname` = ? WHERE `id` = ?', [first, last, c.characterId]);
  } catch (e) {
    log.error('Zivildienst konnte nicht gespeichert werden', e);
    return notify(p, 'red', 'Zivildienst', 'Speicherung fehlgeschlagen. Bitte civilduty_migration.sql auf der Datenbank ausführen.');
  }
  c.civildutyFirstName = first;
  c.civildutyLastName = last;
  resetCivildutyFake(c); // GenerateCivildutyFakeData: neue Tarndaten pro Eintritt
  c.civildutyActive = true;
  logService(c, 'civilduty_on'); // LAPSTAFF 14.12.2026: Dienstprotokoll – Tarnname bewusst NICHT gespeichert (Geheimnis)
  notify(p, 'green', 'Zivildienst', `Du bist nun im Zivildienst unter dem Namen ${first} ${last}.`);
}

/** YesNoEvent.yesNo_civildutyLeave */
export async function leaveCivilduty(p: IvPlayer, c: Character, state: number): Promise<void> {
  if (state !== 1 || !c.civildutyActive) return;
  endCivilduty(c);
  logService(c, 'civilduty_off'); // LAPSTAFF 14.12.2026: Dienstprotokoll
  try {
    await db().execute('UPDATE `characters` SET `civilduty_active` = 0 WHERE `id` = ?', [c.characterId]);
  } catch (e) {
    log.error('Zivildienst-Ende konnte nicht gespeichert werden', e);
  }
  notify(p, 'blue', 'Zivildienst', 'Du hast den Zivildienst verlassen.');
}

export function registerCivilduty(): void {
  onPressE('civilduty', pressECivilduty);
  onClient(
    'civilduty_enter',
    [arg.optional(arg.str(64), ''), arg.optional(arg.str(64), '')] as const,
    async (p, firstname, lastname) => {
      const c = characterOf(p);
      if (c) await enterCivilduty(p, c, firstname, lastname);
    },
    { requireExpectation: true },
  );
  onClient(
    'yesNo_civildutyLeave',
    [arg.optional(arg.int(), 0), arg.optional(arg.int(), 0)] as const,
    async (p, _id, state) => {
      const c = characterOf(p);
      if (c) await leaveCivilduty(p, c, state);
    },
    { requireExpectation: true },
  );
}
