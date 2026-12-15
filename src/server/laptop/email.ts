import { archivePayableEntry } from './akte-archive';
import { notInReviewSql } from './akte-cases';
import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { insertMail } from '../records/index';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';

/**
 * PLY-11 Laptop – E-Mail (RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs).
 * InsertMail und createSpeedTicketEmail liegen schon in src/server/records/index.ts (insertMail, speedTicketMail);
 * hier kommen die RemoteEvents, createFineEmail, createCrimeRemovedEmail und getOpenFineSum dazu.
 *
 * Schema-Hinweis: character_emails.fine ist VARCHAR, `read`/crime_category/crime_paragraph FLOAT, paid INT –
 * Werte werden deshalb hier in Zahl/Wahrheitswert umgewandelt.
 *
 * Abweichungen mit Grund:
 * - SQL nur noch parametrisiert (Bestand: Zeichenketten-Verkettung).
 * - BUG: E-Mails ohne Bußgeld (fine = 0, paid = 0, z.B. „Akte erlassen“) konnten nie gelöscht werden; gesperrt sind
 *   jetzt nur Mails mit unbezahltem Bußgeld (wie es auch die Meldung sagt).
 * - BUG/SICHERHEIT: Bußgeld bezahlen war nicht atomar (Abfrage, später asynchrones UPDATE) – schnelles Doppelklicken
 *   zog den Betrag mehrfach ab. Jetzt wird die Mail mit `paid = 0` in der Bedingung atomar als bezahlt markiert.
 * - BUG: Das Bezahlen löschte ALLE Akteneinträge mit gleicher Kategorie/Paragraph; jetzt genau einen (LIMIT 1),
 *   sonst konnte man mit einer bezahlten Mail weitere offene Bußgelder aus der Akte tilgen.
 *   AKTEKLAERUNG 15.12.2026: genau der verknüpfte Eintrag (character_emails.crime_id, V100) bzw. bei alten Mails ein
 *   zahlbarer gleichen Paragraphs (fineEntryOf); Bußgelder einer Akte in Klärung sind nicht zahlbar.
 * - markRead: die Liste wird erst nach dem UPDATE neu geschickt (Bestand: Wettlauf, Mail blieb oft ungelesen).
 * - deleteEmail: bei Ablehnung wird die Liste neu geschickt (die UI entfernt die Mail sofort lokal).
 */

/** C# decimal.ToString("N2") auf dem de-DE-Server */
export function formatN2(n: number): string {
  return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** VARCHAR/FLOAT-Spalte → Zahl ("150.00", "150,5", 150) */
export function toNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined) return 0;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}
const toBool = (v: unknown) => (typeof v === 'boolean' ? v : toNumber(v) !== 0);

export interface EmailData {
  id: number;
  sender: string;
  subject: string;
  body: string;
  date: string;
  read: boolean;
  fine: number;
  paid: boolean;
  preview: string;
}

/** Vorschautext: HTML-Tags weg (Regex "<.*?>", ohne Zeilenumbrüche wie .NET), Entities, Trim, max. 100 Zeichen */
export function emailPreview(body: string): string {
  let preview = body.replace(/<.*?>/g, '');
  preview = preview.replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  preview = preview.trim();
  if (preview.length > 100) preview = preview.substring(0, 100) + '...';
  return preview;
}

function formatDate(v: unknown): string {
  const d = parseDbDate(v);
  return d ? toDbDateTime(d) : String(v ?? '');
}

export async function loadEmails(characterId: number): Promise<EmailData[]> {
  const rows = await db().query('SELECT * FROM `character_emails` WHERE `character_id` = ? ORDER BY `date` DESC', [characterId]);
  return rows.map((r) => {
    const body = String(r.body ?? '');
    return {
      id: Number(r.id),
      sender: String(r.sender ?? ''),
      subject: String(r.subject ?? ''),
      body,
      date: formatDate(r.date),
      read: toBool(r.read),
      fine: toNumber(r.fine),
      paid: toBool(r.paid),
      preview: emailPreview(body),
    };
  });
}

/** laptop_email_inboxActive */
export async function sendInbox(p: IvPlayer, c: Character): Promise<void> {
  const emails = await loadEmails(c.characterId);
  p.triggerEvent('laptop_email_setData', 'emails', JSON.stringify(emails));
}

async function hasJailtimeCrime(characterId: number): Promise<boolean> {
  // Bestand prüfte zusätzlich die Akte im Speicher (CharacterHandler.crime); im Port ist character_crime die einzige Quelle.
  // AKTEFALL 15.12.2026: Haft-Einträge einer Akte in Klärung sperren die Zahlung nicht (zählen nicht zur Haft)
  const [r] = await db().query(
    'SELECT COUNT(*) AS `count` FROM `character_crime` cc JOIN `crime_paragraph` cp ON cc.`paragraph` = cp.`paragraph_id` AND cc.`category` = cp.`category_id` WHERE cc.`character_id` = ? AND cp.`jailtime` > 0 AND ' +
      notInReviewSql('cc'),
    [characterId],
  );
  return toNumber(r?.count) > 0;
}

/** Audit 12.12.2026: Mail ohne Buchung als erledigt markieren (Akteneintrag existiert nicht mehr) */
async function closeOrphanFine(p: IvPlayer, c: Character, emailId: number): Promise<void> {
  await db().execute('UPDATE `character_emails` SET `paid` = 1 WHERE `id` = ? AND `character_id` = ?', [emailId, c.characterId]);
  notify(p, 'yellow', 'E-Mail', 'Der zugehörige Akteneintrag existiert nicht mehr (z.B. nach Inhaftierung) – das Bußgeld entfällt.');
  await sendInbox(p, c);
}

/** AKTEKLAERUNG 15.12.2026: Hinweis, wenn das Bußgeld zu einer Akte in Klärung gehört */
export const CLARIFY_FINE_TEXT = 'Dieses Bußgeld gehört zu einer Akte in Klärung und kann derzeit nicht bezahlt werden.';

/**
 * AKTEKLAERUNG 15.12.2026: Akteneintrag einer Bußgeldmail. Mit `crime_id` (V100, Mails der Fälle) genau dieser Eintrag.
 * Alte Mails, Blitzer- und andere Mails ohne `crime_id`: ein Eintrag gleicher Kategorie/Paragraph – bevorzugt zahlbar
 * (nicht in Klärung), dann ohne eigene offene Mail, dann ohne Fall (Blitzer/Strafzettel), dann der älteste. So tilgt eine
 * Mail ohne Verknüpfung nie einen Eintrag in Klärung, solange ein zahlbarer passender Eintrag existiert.
 * null = kein passender Eintrag mehr (archiviert/gelöscht).
 */
export async function fineEntryOf(characterId: number, crimeId: number, match: { category: number; paragraph: number } | undefined): Promise<{ id: number; payable: boolean } | null> {
  const payable = notInReviewSql('cc');
  let rows;
  if (Number.isInteger(crimeId) && crimeId > 0) {
    rows = await db().query(`SELECT cc.\`id\`, (${payable}) AS \`payable\` FROM \`character_crime\` cc WHERE cc.\`id\` = ? AND cc.\`character_id\` = ? LIMIT 1`, [crimeId, characterId]);
  } else if (match) {
    rows = await db().query(
      `SELECT cc.\`id\`, (${payable}) AS \`payable\` FROM \`character_crime\` cc WHERE cc.\`character_id\` = ? AND cc.\`category\` = ? AND cc.\`paragraph\` = ? ` +
        `ORDER BY (${payable}) DESC, EXISTS (SELECT 1 FROM \`character_emails\` m WHERE m.\`crime_id\` = cc.\`id\` AND m.\`paid\` = 0) ASC, (cc.\`case_id\` IS NOT NULL) ASC, cc.\`id\` ASC LIMIT 1`,
      [characterId, match.category, match.paragraph],
    );
  } else return null;
  const [r] = rows;
  const id = Number(r?.id);
  if (!r || !Number.isInteger(id) || id <= 0) return null;
  return { id, payable: toBool(r.payable) };
}

export async function payFine(p: IvPlayer, c: Character, emailId: number): Promise<void> {
  const [row] = await db().query(
    'SELECT `fine`, `paid`, `crime_category`, `crime_paragraph`, `crime_id` FROM `character_emails` WHERE `id` = ? AND `character_id` = ?',
    [emailId, c.characterId],
  );
  if (row && toBool(row.paid)) {
    notify(p, 'red', 'E-Mail', 'Dieses Bußgeld wurde bereits bezahlt!');
    return;
  }
  if (!row) {
    notify(p, 'red', 'E-Mail', 'E-Mail nicht gefunden!');
    return;
  }
  const fine = toNumber(row.fine);
  if (fine <= 0) {
    notify(p, 'red', 'E-Mail', 'Diese E-Mail enthält kein Bußgeld!');
    return;
  }
  // Bestand: stiller Abbruch (die Meldung war auskommentiert)
  if (await hasJailtimeCrime(c.characterId)) return;

  const category = row.crime_category;
  const paragraph = row.crime_paragraph;
  const match =
    category !== null && category !== undefined && paragraph !== null && paragraph !== undefined
      ? { category: Math.trunc(toNumber(category)), paragraph: Math.trunc(toNumber(paragraph)) }
      : undefined;
  // AKTEKLAERUNG 15.12.2026: genau der Akteneintrag dieser Mail (crime_id, V100) – nicht „irgendein“ gleicher Paragraph
  // (sonst tilgte die Mail eines Falls in Klärung z. B. einen Blitzer-Eintrag bzw. eine Mail einen fremden Fall mit)
  const entry = await fineEntryOf(c.characterId, toNumber(row.crime_id), match);
  // Audit 12.12.2026: Akteneintrag schon archiviert (Inhaftierung/Löschung) → Mail erledigt, keine Buchung
  if (match || entry) {
    if (!entry) {
      await closeOrphanFine(p, c, emailId);
      return;
    }
    // Betreiberentscheidung 15.12.2026: Bußgelder einer Akte in Klärung sind nicht zahlbar – Mail bleibt offen
    if (!entry.payable) {
      notify(p, 'yellow', 'E-Mail', CLARIFY_FINE_TEXT);
      return;
    }
  }

  if (c.moneyBank < fine) {
    notify(p, 'red', 'E-Mail', 'Du hast nicht genug Geld auf deinem Bankkonto! Benötigt: $' + formatN2(fine));
    return;
  }

  // Atomar als bezahlt markieren – verhindert doppeltes Abbuchen
  const claim = await db().execute('UPDATE `character_emails` SET `paid` = 1 WHERE `id` = ? AND `character_id` = ? AND `paid` = 0', [emailId, c.characterId]);
  if (claim.affectedRows !== 1) {
    notify(p, 'red', 'E-Mail', 'Dieses Bußgeld wurde bereits bezahlt!');
    return;
  }
  // Nach dem await erneut prüfen (Geld kann sich inzwischen geändert haben)
  if (c.moneyBank < fine) {
    await db().execute('UPDATE `character_emails` SET `paid` = 0 WHERE `id` = ? AND `character_id` = ?', [emailId, c.characterId]);
    notify(p, 'red', 'E-Mail', 'Du hast nicht genug Geld auf deinem Bankkonto! Benötigt: $' + formatN2(fine));
    return;
  }
  c.bankTransaction('Bußgeld bezahlt', -fine);
  await db().execute('UPDATE `characters` SET `moneyBank` = ? WHERE `id` = ?', [Math.round(c.moneyBank * 10000) / 10000, c.characterId]);

  if (entry) {
    // 12.12.2026: vorher ins Aktenarchiv; AKTEKLAERUNG 15.12.2026: genau dieser Eintrag, nur wenn nicht (mehr) in Klärung
    const result = await archivePayableEntry(c.characterId, entry.id, 'Bußgeld bezahlt', `${c.firstname} ${c.lastname}`);
    if (result !== 'ok') {
      // Audit 12.12.2026: Eintrag inzwischen weg (Wettlauf mit Inhaftierung) bzw. inzwischen in Klärung → Betrag erstatten
      c.bankTransaction('Bußgeld erstattet', fine);
      await db().execute('UPDATE `characters` SET `moneyBank` = ? WHERE `id` = ?', [Math.round(c.moneyBank * 10000) / 10000, c.characterId]);
      if (result === 'gone') {
        await closeOrphanFine(p, c, emailId);
      } else {
        await db().execute('UPDATE `character_emails` SET `paid` = 0 WHERE `id` = ? AND `character_id` = ?', [emailId, c.characterId]);
        notify(p, 'yellow', 'E-Mail', CLARIFY_FINE_TEXT);
        await sendInbox(p, c);
      }
      return;
    }
  }

  notify(p, 'green', 'E-Mail', 'Bußgeld in Höhe von $' + formatN2(fine) + ' wurde erfolgreich bezahlt! Das Crime wurde aus Ihrer Akte entfernt.');
  await sendInbox(p, c);
}

/** Absender je Fraktion (createFineEmail) */
export function fineEmailSender(factionId: number): string {
  switch (factionId) {
    case 2: return 'San Andreas Police Department';
    case 3: return 'Federal Investigation Bureau';
    case 6: return 'Department of Justice';
    case 7: return 'United States Army';
    default: return 'Staatliche Behörde';
  }
}

type MailTarget = { characterId: number; firstname: string; lastname: string; gender: boolean };

/** LaptopEmailEvent.createFineEmail */
export async function createFineEmail(
  t: MailTarget,
  fineAmount: number,
  paragraphText: string,
  crimeCategory: number,
  crimeParagraph: number,
  factionId: number,
  crimeId = 0,
): Promise<void> {
  const sender = fineEmailSender(factionId);
  const salutation = !t.gender ? 'Geehrte' : 'Geehrter';
  const subject = `Bußgeldbescheid – ${paragraphText}`;
  const body = `
<p>Sehr ${salutation} ${t.firstname} ${t.lastname},</p>
<p>gegen Sie wurde durch <strong>${sender}</strong> ein Bußgeld erlassen.</p>
<p><strong>Vergehen:</strong> ${paragraphText}</p>
<p>Bußgeld: $${formatN2(fineAmount)}</p>
<p>Mit freundlichen Grüßen<br>${sender}</p>`;
  const mailId = await insertMail(t.characterId, sender, subject, body, fineAmount, crimeCategory, crimeParagraph);
  // AKTEKLAERUNG 15.12.2026: Mail mit ihrem Akteneintrag verknüpfen (V100) – Bezahlen tilgt dann genau diesen Eintrag
  if (crimeId > 0 && mailId > 0) await db().execute('UPDATE `character_emails` SET `crime_id` = ? WHERE `id` = ? AND `character_id` = ?', [crimeId, mailId, t.characterId]);
}

/** LaptopEmailEvent.createCrimeRemovedEmail */
export async function createCrimeRemovedEmail(t: MailTarget, paragraphText: string, crimeCategory: number, crimeParagraph: number): Promise<void> {
  const sender = 'San Andreas Police Department';
  const salutation = !t.gender ? 'Geehrte' : 'Geehrter';
  const subject = `Akte erlassen – ${paragraphText}`;
  const body = `
<p>Sehr ${salutation} ${t.firstname} ${t.lastname},</p>
<p>Die Akte <strong>${paragraphText}</strong> wurde Ihnen erlassen.</p>
<p>Mit freundlichen Grüßen<br>${sender}</p>`;
  await insertMail(t.characterId, sender, subject, body, 0, crimeCategory, crimeParagraph);
}

/** LaptopEmailEvent.getOpenFineSum: Summe offener Bußgelder */
export async function getOpenFineSum(characterId: number): Promise<number> {
  const [r] = await db().query('SELECT IFNULL(SUM(`fine`), 0) AS `total` FROM `character_emails` WHERE `character_id` = ? AND `fine` > 0 AND `paid` = 0', [characterId]);
  return r ? toNumber(r.total) : 0;
}

const EMAIL_ID = arg.int(1, 2_147_483_647);

export function registerLaptopEmail(): void {
  onClient('laptop_email_inboxActive', [], async (p) => {
    const c = characterOf(p);
    if (!c) return;
    await sendInbox(p, c);
  });

  onClient('laptop_email_markRead', [EMAIL_ID], async (p, emailId) => {
    const c = characterOf(p);
    if (!c) return;
    await db().execute('UPDATE `character_emails` SET `read` = 1 WHERE `id` = ? AND `character_id` = ?', [emailId, c.characterId]);
    await sendInbox(p, c);
  });

  onClient('laptop_email_deleteEmail', [EMAIL_ID], async (p, emailId) => {
    const c = characterOf(p);
    if (!c) return;
    const [row] = await db().query('SELECT `fine`, `paid` FROM `character_emails` WHERE `id` = ? AND `character_id` = ?', [emailId, c.characterId]);
    if (!row) {
      notify(p, 'red', 'E-Mail', 'E-Mail nicht gefunden!');
      await sendInbox(p, c);
      return;
    }
    if (toNumber(row.fine) > 0 && !toBool(row.paid)) {
      notify(p, 'red', 'E-Mail', 'Diese E-Mail enthält ein unbezahltes Bußgeld und kann nicht gelöscht werden!');
      await sendInbox(p, c);
      return;
    }
    // Bedingung im DELETE wiederholt, damit eine inzwischen geänderte Mail nicht gelöscht wird
    await db().execute('DELETE FROM `character_emails` WHERE `id` = ? AND `character_id` = ? AND NOT (COALESCE(`fine`, 0) > 0 AND `paid` = 0)', [emailId, c.characterId]);
    notify(p, 'green', 'E-Mail', 'E-Mail wurde erfolgreich gelöscht!');
    await sendInbox(p, c);
  });

  onClient('laptop_email_payFine', [EMAIL_ID], async (p, emailId) => {
    const c = characterOf(p);
    if (!c) return;
    await payFine(p, c, emailId);
  });
}
