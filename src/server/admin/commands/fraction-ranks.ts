import { characters, type Character } from '../../character/character';
import { findCharacterByName } from '../../character/lookup';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { command } from '../../chat/registry';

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
 * - Leere Dienstnummer/Codename: im Speicher '' (Port-Konvention, character.ts), in der DB wie im Bestand NULL.
 * Unverändert übernommen: „none“ und das Absetzen betreffen nur Online-Charaktere; Eindeutigkeit wird nur unter
 * Online-Charakteren geprüft (Bestand).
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
type CodenameField = 'swatcn' | 'hrtcn' | 'sfcn' | 'secrservcn';
interface CodenameDef {
  prefix: string;
  field: CodenameField;
  title: string;
  name: string;
  chief: ChiefField;
}
const CODENAMES: Record<number, CodenameDef> = {
  2: { prefix: 'SWAT_', field: 'swatcn', title: 'LSPD', name: 'SWAT-Codename', chief: 'swatchief' },
  3: { prefix: 'HRT_', field: 'hrtcn', title: 'FIB', name: 'HRT-Codename', chief: 'hrtchief' },
  7: { prefix: 'SF_', field: 'sfcn', title: 'ARMY', name: 'SF-Codename', chief: 'sfchief' },
  6: { prefix: 'SECRSERV_', field: 'secrservcn', title: 'GOV', name: 'Secret Service Codename', chief: 'secrservchief' },
};
const CODENAME_RANK = 10;

async function setCodename(t: Character, field: CodenameField, value: string | null): Promise<void> {
  t[field] = value ?? '';
  await db().execute(`UPDATE \`characters\` SET \`${field}\` = ? WHERE \`id\` = ?`, [value, t.characterId]);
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
      notify(p, 'red', 'Fehler', 'Du kannst die Dienstnummer nur für Mitglieder deiner eigenen Fraktion ändern.');
      return;
    }
    if (check.length === 4 && check[3]!.toLowerCase() === 'none') {
      t.dienstnummer = '';
      await db().execute('UPDATE `characters` SET `dienstnummer` = NULL WHERE `id` = ?', [t.characterId]);
      notify(p, 'green', 'System', `Die Dienstnummer von ${t.firstname} ${t.lastname} wurde gelöscht.`);
      return;
    }
    if (check.length < 4) {
      notify(p, 'red', 'Fehler', usage);
      return;
    }
    const nummer = check[3]!;
    if (!/^\d*$/.test(nummer)) {
      notify(p, 'red', 'Fehler', 'Die Dienstnummer darf nur aus Ziffern bestehen.');
      return;
    }
    if (nummer.length > 4 || nummer.startsWith('0') || nummer.length === 0 || Number(nummer) < 1) {
      notify(p, 'red', 'Fehler', 'Die Dienstnummer muss eine Zahl zwischen 1 und 9999 sein (keine führenden Nullen).');
      return;
    }
    const existing = [...characters.values()].find((x) => x.dienstnummer !== '' && x.dienstnummer === nummer && x.fractionId === c.fractionId);
    if (existing) {
      notify(p, 'red', 'Fehler', `Die Dienstnummer ${nummer} ist bereits an ${existing.firstname} ${existing.lastname} vergeben.`);
      return;
    }
    t.dienstnummer = nummer;
    await db().execute('UPDATE `characters` SET `dienstnummer` = ? WHERE `id` = ?', [nummer, t.characterId]);
    notify(p, 'green', 'System', `Die Dienstnummer ${nummer} wurde ${t.firstname} ${t.lastname} zugewiesen.`);
    notify(t.player, 'yellow', 'System', `Dir wurde die Dienstnummer ${nummer} zugewiesen.`);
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
    notify(t.player, 'yellow', def.title, `Du wurdest zum ${def.name} ernannt!`);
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
      await setCodename(t, def.field, null);
      notify(p, 'green', def.title, `Der ${def.name} von ${t.firstname} ${t.lastname} wurde entfernt.`);
      notify(t.player, 'yellow', def.title, `Dein ${def.name} wurde entfernt.`);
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
    const taken = [...characters.values()].some((x) => x[def.field] !== '' && x[def.field].toLowerCase() === full.toLowerCase());
    if (taken) {
      notify(p, 'red', 'Fehler', `Der Codename ${full} ist bereits vergeben.`);
      return;
    }
    await setCodename(t, def.field, full);
    notify(p, 'green', def.title, `${t.firstname} ${t.lastname} wurde der Codename ${full} zugewiesen.`);
    notify(t.player, 'yellow', def.title, `Dir wurde der ${def.name} ${full} zugewiesen.`);
  });
}
