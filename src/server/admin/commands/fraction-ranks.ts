import { characters } from '../../character/character';
import { TARGET_NOT_FOUND, takeTargetOrSelf } from '../../character/lookup';
import { notify } from '../../core/notify';
import { command } from '../../chat/registry';
import { changeServiceNumber, MSG_NOT_MEMBER, onlineTarget, parseServiceNumber } from '../../fraction/service-number';
import { canManageCodenames, changeCodename, codenameUnitOf, onlineCodenameTarget, parseCodename } from '../../fraction/codename';
import { clearUnitChiefs, setUnitChief } from '../../fraction/special-unit';
import { memberRight } from '../../fraction/member-rights';
import { RIGHT_CHIEF_ASSIGN, RIGHT_SERVICE_NUMBER_CMD } from '../../laptop/management-rights';

/**
 * FRA – Leitungsbefehle der Staatsfraktionen aus ChatEvent.chat_send: /dienstnummer, /chief, /codename.
 * Keine Teambefehle, sondern Rechte aus Fraktion und Rang; sie liegen hier, weil sie (wie alle Chat-Befehle des Bestands)
 * über das Befehlsregister laufen und die Fraktionsmodule keine Chat-Befehle registrieren.
 * Gelesen werden die Werte u. a. von death/medic-calls.ts (Anzeigename im Dienst), interaction/documents.ts (Dienstausweis),
 * laptop/lspd.ts und laptop/akte.ts.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - SQL parametrisiert (Bestand: String-Verkettung). Spaltennamen kommen nur aus festen Tabellen unten.
 * - /chief Vorname Nachname: Der Bestand entfernte zuerst alle amtierenden Chiefs und suchte erst danach das Ziel – ein
 *   Tippfehler im Namen oder ein fraktionsfremdes Ziel setzte den Chief ab, ohne einen neuen zu ernennen. Hier wird das
 *   Ziel zuerst geprüft; Meldungen unverändert. 13.12.2026: gemeinsamer Kern mit dem Laptop „Special Units“
 *   (fraction/special-unit.ts setUnitChief/clearUnitChiefs) – Transaktion, Protokoll log_special_unit; der Bestand
 *   setzte nur ONLINE-Chiefs ab (ein Offline-Chief blieb, es gab dann mehrere). Jetzt höchstens specialUnit.maxChiefs
 *   (Standard 1 = neuer ersetzt alten), Ziele ab Leitungsrang (specialUnit.chiefAssignMinRank) werden abgelehnt
 *   (Betreiber: R10+ stehen über Chief/Commander). Rang 12 für den Befehl wie im Bestand.
 * - Leerer Codename: '' in Speicher und DB (13.12.2026: die Spalten sind NOT NULL – das NULL des Bestands ließ
 *   „/codename … none“ unter STRICT_TRANS_TABLES scheitern; im Speicher war er dann leer, in der DB nicht).
 * - /codename (13.12.2026): Vergeben prüft Online-Charaktere UND die Datenbank (vorher nur online – ein Offline-Inhaber
 *   behielt denselben Codename). Freigabe beim Verlassen der Fraktion: fraction/service-identity.ts. Prüfung, Präfix,
 *   Länge, Speichern und Protokoll gemeinsam mit dem Laptop „Special Units“: fraction/codename.ts; Mindestrang über
 *   die Einstellung specialUnit.codenameMinRank (Standard 10). Gleicher Codename wie bisher → Hinweis „hat bereits“
 *   statt „bereits vergeben“ (der Bestand zählte das Ziel selbst mit).
 * - /dienstnummer (13.12.2026): eindeutig serverweit (Online + DB + UNIQUE-Index V058) statt nur unter Online-Charakteren
 *   derselben Fraktion; „none“ speichert '' (Spalte NOT NULL – das NULL des Bestands scheiterte unter
 *   STRICT_TRANS_TABLES); jede Änderung in log_service_number. Gemeinsamer Weg mit dem Laptop: fraction/service-number.ts.
 * Unverändert übernommen: /dienstnummer und das Absetzen betreffen nur Online-Charaktere; /dienstnummer ab Rang 9.
 */

/* ---------- /chief ---------- */
export interface ChiefDef {
  name: string;
  title: string;
}
/** Fraktion → Chief-Art (Rang 12+) */
export const CHIEFS: Record<number, ChiefDef> = {
  2: { name: 'SWAT Chief', title: 'SAPD' },
  3: { name: 'HRT Chief', title: 'FIB' },
  6: { name: 'SecrServ Chief', title: 'GOV' },
  7: { name: 'SF Chief', title: 'ARMY' },
};
export const CHIEF_RANK = 12;

/* /codename: Einheiten, Präfixe, Prüfung und Speichern in fraction/codename.ts (gemeinsam mit dem Laptop) */

const NO_PERMISSION = 'Du hast keine Berechtigung diesen Befehl zu benutzen.';

export function registerFractionRankCommands(): void {
  // /dienstnummer Vorname Nachname Nummer|none – Fraktionen 1–10 ab Rang 9, nur eigene Fraktion
  command('/dienstnummer', async ({ p, c, check }) => {
    // FRAKRECHTE 16.12.2026: Einzel-/Rangrecht (Vorgabe Rang 9 wie bisher)
    if (c.fractionId < 1 || c.fractionId > 10 || !memberRight(c, RIGHT_SERVICE_NUMBER_CMD)) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    const usage = 'Verwendung: /dienstnummer [Vorname Nachname|Accountname] [Nummer|none]';
    if (check.length < 2) {
      notify(p, 'red', 'Fehler', usage);
      return;
    }
    // PLAYERARG 16.12.2026: Vor- und Nachname oder Accountname
    // SELFTARGET 16.12.2026: /dienstnummer <Nummer|none> = man selbst
    const { target: t, used } = takeTargetOrSelf(check, c, 1, 1);
    if (!t) {
      notify(p, 'red', 'Fehler', TARGET_NOT_FOUND);
      return;
    }
    const numberArg = check[1 + used];
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', MSG_NOT_MEMBER);
      return;
    }
    if (numberArg === undefined) {
      notify(p, 'red', 'Fehler', usage);
      return;
    }
    // 13.12.2026: gemeinsamer Weg mit dem Laptop (fraction/service-number.ts) – Format wie im Bestand, serverweit
    // eindeutig (Online + DB + UNIQUE-Index V058), Protokoll in log_service_number; „none“ speichert '' statt NULL
    const parsed = parseServiceNumber(numberArg);
    if ('error' in parsed) {
      notify(p, 'red', 'Fehler', parsed.error);
      return;
    }
    const result = await changeServiceNumber({ characterId: c.characterId, name: `${c.firstname} ${c.lastname}` }, onlineTarget(t), parsed.value, 'command');
    if (!result.ok) {
      notify(p, 'red', 'Fehler', result.error);
      return;
    }
    if (parsed.value === '') {
      notify(p, 'green', 'System', `Die Dienstnummer von ${t.firstname} ${t.lastname} wurde gelöscht.`);
      return;
    }
    notify(p, 'green', 'System', `Die Dienstnummer ${parsed.value} wurde ${t.firstname} ${t.lastname} zugewiesen.`);
    notify(t.player, 'green', 'System', `Dir wurde die Dienstnummer ${parsed.value} zugewiesen.`);
  });

  // /chief Vorname Nachname | none – LSPD/FIB/GOV/Army ab Rang 12
  command('/chief', async ({ p, c, check }) => {
    // FRAKRECHTE 16.12.2026: Einzel-/Rangrecht (Vorgabe Rang 12 = CHIEF_RANK wie bisher)
    const def = memberRight(c, RIGHT_CHIEF_ASSIGN) ? CHIEFS[c.fractionId] : undefined;
    if (!def) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    const actor = { characterId: c.characterId, name: `${c.firstname} ${c.lastname}` };
    if ((check[1] ?? '').toLowerCase() === 'none') {
      await clearUnitChiefs(actor, c.fractionId, 'command');
      notify(p, 'green', def.title, `Der aktuelle ${def.name} wurde entfernt.`);
      return;
    }
    // SELFTARGET 16.12.2026: /chief ohne Ziel ernennt einen selbst
    const { target: t } = takeTargetOrSelf(check, c, 1, 0);
    if (!t) {
      notify(p, 'red', 'Fehler', TARGET_NOT_FOUND);
      return;
    }
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', 'Der Spieler gehört nicht zur richtigen Fraktion.');
      return;
    }
    const result = await setUnitChief(actor, c.fractionId, t.characterId, true, 'command', { requireUnit: false });
    if (!result.ok) {
      notify(p, 'red', 'Fehler', result.error);
      return;
    }
    for (const old of result.replaced) {
      const o = characters.get(old.accountId);
      if (o && o.characterId === old.characterId && o !== t) notify(o.player, 'red', def.title, `Du bist nicht mehr ${def.name}.`);
    }
    notify(p, 'green', def.title, `${t.firstname} ${t.lastname} wurde zum ${def.name} ernannt.`);
    notify(t.player, 'green', def.title, `Du wurdest zum ${def.name} ernannt!`);
  });

  // /codename Vorname Nachname Codename|none – SWAT/HRT/SF/Secret Service ab Rang 10 (Einstellung
  // specialUnit.codenameMinRank) oder als Chief, nur GTF-Mitglieder. 13.12.2026: gemeinsamer Weg mit dem Laptop
  // „Special Units“ (fraction/codename.ts) – Präfix fest, Länge, Eindeutigkeit online + DB, Protokoll.
  command('/codename', async ({ p, c, check }) => {
    const unit = codenameUnitOf(c.fractionId);
    if (!unit) {
      notify(p, 'red', 'Fehler', 'Dieser Befehl ist nur für SAPD (SWAT), FIB (HRT), Army (SF) oder Secret Service verfügbar.');
      return;
    }
    if (!canManageCodenames(c)) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    if (check.length < 2) {
      notify(p, 'red', 'Fehler', 'Verwendung: /codename [Vorname Nachname|Accountname] [Codename|none]');
      return;
    }
    // SELFTARGET 16.12.2026: /codename <Codename|none> = man selbst
    const { target: t, used } = takeTargetOrSelf(check, c, 1, 1);
    if (!t) {
      notify(p, 'red', 'Fehler', TARGET_NOT_FOUND);
      return;
    }
    const codenameArg = check[1 + used];
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', 'Du kannst nur Mitglieder deiner eigenen Fraktion bearbeiten.');
      return;
    }
    if (!t.gtf) {
      notify(p, 'red', 'Fehler', `${t.firstname} ${t.lastname} ist kein GTF-Mitglied.`);
      return;
    }
    if (codenameArg === undefined) {
      notify(p, 'red', 'Fehler', 'Verwendung: /codename [Vorname Nachname|Accountname] [Codename|none]');
      return;
    }
    const parsed = parseCodename(unit, codenameArg);
    if ('error' in parsed) {
      notify(p, 'red', 'Fehler', parsed.error);
      return;
    }
    const result = await changeCodename({ characterId: c.characterId, name: `${c.firstname} ${c.lastname}` }, onlineCodenameTarget(t, unit), parsed.value, 'command');
    if (!result.ok) {
      notify(p, 'red', 'Fehler', result.error);
      return;
    }
    if (!result.changed) {
      notify(p, 'yellow', unit.title, `${t.firstname} ${t.lastname} hat bereits ${parsed.value ? `den Codename ${parsed.value}` : 'keinen Codename'}.`);
      return;
    }
    if (parsed.value === '') {
      notify(p, 'green', unit.title, `Der ${unit.name} von ${t.firstname} ${t.lastname} wurde entfernt.`);
      notify(t.player, 'red', unit.title, `Dein ${unit.name} wurde entfernt.`);
      return;
    }
    notify(p, 'green', unit.title, `${t.firstname} ${t.lastname} wurde der Codename ${parsed.value} zugewiesen.`);
    notify(t.player, 'green', unit.title, `Dir wurde der ${unit.name} ${parsed.value} zugewiesen.`);
  });
}
