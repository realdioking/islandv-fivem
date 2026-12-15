import { archiveCrimes } from './akte-archive';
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
  // AKTEFALL 15.12.2026: Haft-Einträge eines Falls in Fallüberprüfung sperren die Zahlung nicht (zählen nicht zur Haft)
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

export async function payFine(p: IvPlayer, c: Character, emailId: number): Promise<void> {
  const [row] = await db().query(
    'SELECT `fine`, `paid`, `crime_category`, `crime_paragraph` FROM `character_emails` WHERE `id` = ? AND `character_id` = ?',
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
  // Audit 12.12.2026: Akteneintrag schon archiviert (Inhaftierung/Löschung) → Mail erledigt, keine Buchung
  if (match) {
    // AKTEFALL 15.12.2026: nur Einträge außerhalb einer Fallüberprüfung sind zahlbar
    const [cnt] = await db().query(`SELECT COUNT(*) AS \`count\` FROM \`character_crime\` WHERE \`character_id\` = ? AND \`category\` = ? AND \`paragraph\` = ? AND ${notInReviewSql()}`, [
      c.characterId,
      match.category,
      match.paragraph,
    ]);
    if (toNumber(cnt?.count) <= 0) {
      // Eintrag noch da, aber in Fallüberprüfung → Mail bleibt offen (nicht als erledigt schließen)
      const [rev] = await db().query(`SELECT COUNT(*) AS \`count\` FROM \`character_crime\` WHERE \`character_id\` = ? AND \`category\` = ? AND \`paragraph\` = ? AND NOT (${notInReviewSql()})`, [
        c.characterId,
        match.category,
        match.paragraph,
      ]);
      if (toNumber(rev?.count) > 0) {
        notify(p, 'yellow', 'E-Mail', 'Dieses Bußgeld gehört zu einem Fall in Fallüberprüfung und kann derzeit nicht bezahlt werden.');
        return;
      }
      await closeOrphanFine(p, c, emailId);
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

  if (match) {
    // 12.12.2026: vorher ins Aktenarchiv
    const archived = await archiveCrimes(c.characterId, 'Bußgeld bezahlt', `${c.firstname} ${c.lastname}`, match, true, { skipReview: true }); // AKTEFALL 15.12.2026
    if (archived === 0) {
      // Audit 12.12.2026: Eintrag inzwischen weg (Wettlauf mit Inhaftierung) → Betrag erstatten
      c.bankTransaction('Bußgeld erstattet', fine);
      await db().execute('UPDATE `characters` SET `moneyBank` = ? WHERE `id` = ?', [Math.round(c.moneyBank * 10000) / 10000, c.characterId]);
      await closeOrphanFine(p, c, emailId);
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
  await insertMail(t.characterId, sender, subject, body, fineAmount, crimeCategory, crimeParagraph);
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
