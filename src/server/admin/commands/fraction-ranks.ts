import { characters, type Character } from '../../character/character';
import { findCharacterByName } from '../../character/lookup';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { command } from '../../chat/registry';
import { changeServiceNumber, MSG_NOT_MEMBER, onlineTarget, parseServiceNumber } from '../../fraction/service-number';
import { CODENAME_FIELD_BY_FRACTION, type CodenameField } from '../../fraction/service-identity';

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
 *   Ziel zuerst geprüft; Meldungen unverändert.
 * - Leerer Codename: '' in Speicher und DB (13.12.2026: die Spalten sind NOT NULL – das NULL des Bestands ließ
 *   „/codename … none“ unter STRICT_TRANS_TABLES scheitern; im Speicher war er dann leer, in der DB nicht).
 * - /codename (13.12.2026): Vergeben prüft Online-Charaktere UND die Datenbank (vorher nur online – ein Offline-Inhaber
 *   behielt denselben Codename). Freigabe beim Verlassen der Fraktion: fraction/service-identity.ts.
 * - /dienstnummer (13.12.2026): eindeutig serverweit (Online + DB + UNIQUE-Index V058) statt nur unter Online-Charakteren
 *   derselben Fraktion; „none“ speichert '' (Spalte NOT NULL – das NULL des Bestands scheiterte unter
 *   STRICT_TRANS_TABLES); jede Änderung in log_service_number. Gemeinsamer Weg mit dem Laptop: fraction/service-number.ts.
 * Unverändert übernommen: /dienstnummer und das Absetzen betreffen nur Online-Charaktere; /dienstnummer ab Rang 9.
 */

/* ---------- /chief ---------- */
type ChiefField = 'swatchief' | 'hrtchief' | 'secrservchief' | 'sfchief';
interface ChiefDef {
  field: ChiefField;
  name: string;
  title: string;
}
/** Fraktion → Chief-Art (Rang 12+) */
const CHIEFS: Record<number, ChiefDef> = {
  2: { field: 'swatchief', name: 'SWAT Chief', title: 'LSPD' },
  3: { field: 'hrtchief', name: 'HRT Chief', title: 'FIB' },
  6: { field: 'secrservchief', name: 'SecrServ Chief', title: 'GOV' },
  7: { field: 'sfchief', name: 'SF Chief', title: 'ARMY' },
};
const CHIEF_RANK = 12;

async function setChief(t: Character, field: ChiefField, state: boolean): Promise<void> {
  t[field] = state;
  await db().execute(`UPDATE \`characters\` SET \`${field}\` = ? WHERE \`id\` = ?`, [state ? 1 : 0, t.characterId]);
}
async function removeChiefs(field: ChiefField): Promise<void> {
  for (const t of [...characters.values()]) if (t[field]) await setChief(t, field, false);
}

/* ---------- /codename ---------- */
interface CodenameDef {
  prefix: string;
  field: CodenameField;
  title: string;
  name: string;
  chief: ChiefField;
}
const CODENAMES: Record<number, CodenameDef> = {
  2: { prefix: 'SWAT_', field: CODENAME_FIELD_BY_FRACTION[2]!, title: 'LSPD', name: 'SWAT-Codename', chief: 'swatchief' },
  3: { prefix: 'HRT_', field: CODENAME_FIELD_BY_FRACTION[3]!, title: 'FIB', name: 'HRT-Codename', chief: 'hrtchief' },
  7: { prefix: 'SF_', field: CODENAME_FIELD_BY_FRACTION[7]!, title: 'ARMY', name: 'SF-Codename', chief: 'sfchief' },
  6: { prefix: 'SECRSERV_', field: CODENAME_FIELD_BY_FRACTION[6]!, title: 'GOV', name: 'Secret Service Codename', chief: 'secrservchief' },
};
const CODENAME_RANK = 10;

/** Codename setzen ('' = entfernen); erst speichern, dann Speicher (scheitert die DB, bleibt beides beim alten Wert) */
async function setCodename(t: Character, field: CodenameField, value: string): Promise<void> {
  await db().execute(`UPDATE \`characters\` SET \`${field}\` = ? WHERE \`id\` = ?`, [value, t.characterId]);
  t[field] = value;
}
/** Ist der Codename schon vergeben (online oder in der DB; wie im Bestand auch beim Ziel selbst)? */
async function codenameTaken(field: CodenameField, full: string): Promise<boolean> {
  const lower = full.toLowerCase();
  if ([...characters.values()].some((x) => x[field] !== '' && x[field].toLowerCase() === lower)) return true;
  const rows = await db().query(`SELECT 1 FROM \`characters\` WHERE LOWER(\`${field}\`) = ? LIMIT 1`, [lower]);
  return rows.length > 0;
}

const NO_PERMISSION = 'Du hast keine Berechtigung diesen Befehl zu benutzen.';

export function registerFractionRankCommands(): void {
  // /dienstnummer Vorname Nachname Nummer|none – Fraktionen 1–10 ab Rang 9, nur eigene Fraktion
  command('/dienstnummer', async ({ p, c, check }) => {
    if (c.fractionId < 1 || c.fractionId > 10 || c.fracRank < 9) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    const usage = 'Verwendung: /dienstnummer [Vorname Nachname Nummer|none]';
    if (check.length < 3) {
      notify(p, 'red', 'Fehler', usage);
      return;
    }
    const t = findCharacterByName(check[1]!, check[2]!);
    if (!t) {
      notify(p, 'red', 'Fehler', 'Spieler nicht gefunden.');
      return;
    }
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', MSG_NOT_MEMBER);
      return;
    }
    if (check.length < 4) {
      notify(p, 'red', 'Fehler', usage);
      return;
    }
    // 13.12.2026: gemeinsamer Weg mit dem Laptop (fraction/service-number.ts) – Format wie im Bestand, serverweit
    // eindeutig (Online + DB + UNIQUE-Index V058), Protokoll in log_service_number; „none“ speichert '' statt NULL
    const parsed = parseServiceNumber(check[3]!);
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
    const def = c.fracRank >= CHIEF_RANK ? CHIEFS[c.fractionId] : undefined;
    if (!def) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    if (check.length < 2) {
      notify(p, 'red', 'Fehler', 'Verwendung: /chief [Vorname Nachname | none]');
      return;
    }
    if (check[1]!.toLowerCase() === 'none') {
      await removeChiefs(def.field);
      notify(p, 'green', def.title, `Der aktuelle ${def.name} wurde entfernt.`);
      return;
    }
    if (check.length < 3) {
      notify(p, 'red', 'Fehler', 'Verwendung: /chief [Vorname Nachname]');
      return;
    }
    const t = findCharacterByName(check[1]!, check[2]!);
    if (!t) {
      notify(p, 'red', 'Fehler', 'Spieler nicht gefunden.');
      return;
    }
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', 'Der Spieler gehört nicht zur richtigen Fraktion.');
      return;
    }
    await removeChiefs(def.field);
    await setChief(t, def.field, true);
    notify(p, 'green', def.title, `${t.firstname} ${t.lastname} wurde zum ${def.name} ernannt.`);
    notify(t.player, 'green', def.title, `Du wurdest zum ${def.name} ernannt!`);
  });

  // /codename Vorname Nachname Codename|none – SWAT/HRT/SF/Secret Service ab Rang 10 oder als Chief, nur GTF-Mitglieder
  command('/codename', async ({ p, c, check }) => {
    const def = CODENAMES[c.fractionId];
    if (!def) {
      notify(p, 'red', 'Fehler', 'Dieser Befehl ist nur für LSPD (SWAT), FIB (HRT), Army (SF) oder Secret Service verfügbar.');
      return;
    }
    if (c.fracRank < CODENAME_RANK && !c[def.chief]) {
      notify(p, 'red', 'Fehler', NO_PERMISSION);
      return;
    }
    if (check.length < 3) {
      notify(p, 'red', 'Fehler', 'Verwendung: /codename [Vorname Nachname Codename|none]');
      return;
    }
    const t = findCharacterByName(check[1]!, check[2]!);
    if (!t) {
      notify(p, 'red', 'Fehler', 'Spieler nicht gefunden.');
      return;
    }
    if (t.fractionId !== c.fractionId) {
      notify(p, 'red', 'Fehler', 'Du kannst nur Mitglieder deiner eigenen Fraktion bearbeiten.');
      return;
    }
    if (!t.gtf) {
      notify(p, 'red', 'Fehler', `${t.firstname} ${t.lastname} ist kein GTF-Mitglied.`);
      return;
    }
    if (check.length === 4 && check[3]!.toLowerCase() === 'none') {
      await setCodename(t, def.field, '');
      notify(p, 'green', def.title, `Der ${def.name} von ${t.firstname} ${t.lastname} wurde entfernt.`);
      notify(t.player, 'red', def.title, `Dein ${def.name} wurde entfernt.`);
      return;
    }
    if (check.length < 4) {
      notify(p, 'red', 'Fehler', 'Verwendung: /codename [Vorname Nachname Codename]');
      return;
    }
    const codename = check[3]!;
    // char.IsLetter: Unicode-Buchstaben (Bestand ließ auch leere Eingabe durch – unverändert)
    if (!/^\p{L}*$/u.test(codename)) {
      notify(p, 'red', 'Fehler', 'Der Codename darf nur Buchstaben enthalten (A-Z).');
      return;
    }
    const full = def.prefix + codename.toUpperCase();
    if (await codenameTaken(def.field, full)) {
      notify(p, 'red', 'Fehler', `Der Codename ${full} ist bereits vergeben.`);
      return;
    }
    await setCodename(t, def.field, full);
    notify(p, 'green', def.title, `${t.firstname} ${t.lastname} wurde der Codename ${full} zugewiesen.`);
    notify(t.player, 'green', def.title, `Dir wurde der ${def.name} ${full} zugewiesen.`);
  });
}
