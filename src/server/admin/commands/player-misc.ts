import { businessInfo } from '../../business/bank';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { member } from '../../laptop/company';
import { vehicleByEntity } from '../../vehicles/vehicle';
import { command, tryInt } from '../../chat/registry';

/**
 * PLY-07 – Spielerbefehle aus ChatEvent.chat_send ohne eigenes System: /note (Fahrzeugnotiz mit Notizblock), /att.
 * Sie liegen hier, weil chat/commands-player.ts nicht Teil dieser Portierungsrunde war; registriert über registerAdminCommands.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - /note: SQL parametrisiert (Bestand: Notiztext direkt im SQL – SQL-Injection über den Chat). Der Text kommt wie im
 *   Bestand aus der kleingeschriebenen Nachricht (checkWord).
 * - /note Business-Fahrzeug: Besitzer-Prüfung über business_member (laptop/company.ts), Existenz über businessInfo –
 *   der Bestand nutzte den Cache Var.business (gleiche Daten).
 * - /att: Der Bestand löste „attatchment_add_CMD“ aus (Client: festes Objekt 1338703913 an Knochen 57005, Versatz
 *   −0.05/0.368/0.22, Drehung 0/30/90; die übergebene Zahl wurde im Client überschrieben und nicht genutzt). Der portierte
 *   Client hat dafür keinen eigenen Handler; hier wird dasselbe Objekt mit denselben Werten über das vorhandene
 *   „attatchment_add“ angehängt. Unterschiede: das Objekt ist vernetzt (für andere sichtbar) und teilt sich den Platz mit
 *   dem Angel-Objekt (ein neues ersetzt das alte); die Zahl muss weiterhin eine ganze Zahl sein.
 */
const NOTEPAD_ITEM = 368;
const NOTE_MAX = 10;
const ATT_BONE = 57005;
const ATT_MODEL = 1338703913;
const ATT_OFFSET = [-0.05, 0.368, 0.22];
const ATT_ROTATION = [0, 30.0, 90];

export function registerPlayerMiscCommands(): void {
  // /note Text – Notiz (max. 10 Zeichen) am eigenen/Fraktions-(Rang 10+)/Business-Fahrzeug, verbraucht einen Notizblock
  command('/note', async ({ p, c, check }) => {
    if (check.length < 2) {
      notify(p, 'red', 'Fehler', 'Benutzung: /note [Text]');
      return;
    }
    const text = check.slice(1).join(' ');
    if (text.length < 1 || text.length > NOTE_MAX) {
      notify(p, 'red', 'Fehler', 'Die Notiz darf maximal 10 Zeichen lang sein!');
      return;
    }
    if (!c.inv.hasItem(NOTEPAD_ITEM)) {
      notify(p, 'red', 'Fehler', 'Du besitzt keinen Notizblock!');
      return;
    }
    const ent = GetVehiclePedIsIn(p.ped, false);
    const v = ent ? vehicleByEntity(ent) : undefined;
    if (!v) {
      notify(p, 'red', 'Fehler', 'Du musst in einem Fahrzeug sitzen!');
      return;
    }
    if (v.businessId > 0) {
      if (!(await businessInfo(v.businessId))) return; // Bestand: Business nicht im Cache → nichts
      const m = await member(v.businessId, c.characterId);
      if (!m?.owner) {
        notify(p, 'red', 'Business', 'Nur der Business-Besitzer kann dies!');
        return;
      }
    } else if (!(v.ownerCharacterId === c.characterId || (v.fractionId > 0 && v.fractionId === c.fractionId && c.fracRank >= 10))) {
      notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für dieses Fahrzeug!');
      return;
    }
    await db().execute('UPDATE `character_vehicles` SET `note` = ? WHERE `id` = ?', [text, v.id]);
    v.note = text;
    notify(p, 'green', 'Notizblock', `Notiz für '${v.displayName}' (${v.plate}) gespeichert: '${text}'`);
    c.inv.consumeOne(NOTEPAD_ITEM);
  });

  // /att Zahl – Objekt an die Hand (Test-Befehl des Bestands, ohne Rechteprüfung)
  command('/att', ({ p, check }) => {
    if (tryInt(check[1]) === null) return; // Convert.ToInt32 → catch → return
    p.triggerEvent('attatchment_add', ATT_BONE, ATT_MODEL, ATT_OFFSET, ATT_ROTATION);
  });
}
