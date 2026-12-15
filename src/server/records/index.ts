import { characters } from '../character/character';
import { db } from '../core/db';
import { notify } from '../core/notify';

/**
 * Akten und Bußgeld-Mails (CharacterHandler.addCrime, LaptopEmailEvent.InsertMail). Die Akte im Speicher
 * (CharacterHandler.crime) und das Laptop-Postfach lesen aus diesen Tabellen (FRA/Laptop).
 */
export async function addCrime(characterId: number, category: number, paragraph: number, person = 'Staat'): Promise<void> {
  await db().execute('INSERT INTO `character_crime` (`character_id`, `category`, `paragraph`, `givenBy`) VALUES (?, ?, ?, ?)', [characterId, category, paragraph, person]);
}

/** Liefert die ID der neuen Mail (AKTEKLAERUNG 15.12.2026: laptop/email.ts verknüpft Bußgeldmails mit ihrem Akteneintrag) */
export async function insertMail(characterId: number, sender: string, subject: string, body: string, fine: number, crimeCategory: number, crimeParagraph: number): Promise<number> {
  const res = await db().execute(
    'INSERT INTO `character_emails` (`character_id`, `sender`, `subject`, `body`, `date`, `read`, `fine`, `paid`, `crime_category`, `crime_paragraph`) VALUES (?, ?, ?, ?, NOW(), 0, ?, 0, ?, ?)',
    [characterId, sender, subject, body, fine, crimeCategory, crimeParagraph],
  );
  const target = [...characters.values()].find((c) => c.characterId === characterId);
  if (target) {
    notify(target.player, 'blue', 'E-Mail', 'Du hast eine neue Mail erhalten!');
    target.player.triggerEvent('laptop_email_newEmail');
  }
  // Test-Doubles liefern teils kein Ergebnisobjekt – 0 = unbekannt
  return Number(res?.insertId) || 0;
}

const two = (n: number) => String(n).padStart(2, '0');
/** LaptopEmailEvent.createSpeedTicketEmail */
export async function speedTicketMail(
  c: { characterId: number; firstname: string; lastname: string; gender: boolean },
  allowed: number,
  speed: number,
  fine: number,
  category: number,
  paragraph: number,
  now = new Date(),
): Promise<void> {
  const afterTolerance = Math.max(0, speed - allowed - 30);
  const sender = 'San Andreas Government';
  const salutation = !c.gender ? 'Geehrte' : 'Geehrter';
  const fineText = fine.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const body = `
        <p>Sehr ${salutation} ${c.firstname} ${c.lastname},</p>
        <p>Sie wurden am ${two(now.getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()} um ${two(now.getHours())}:${two(now.getMinutes())} Uhr geblitzt.</p>
        <ul>
        <li>Erlaubte Geschwindigkeit: ${allowed.toFixed(0)} km/h</li>
        <li>Gefahrene Geschwindigkeit: ${speed.toFixed(0)} km/h</li>
        <li>Nach Toleranzabzug: ${afterTolerance.toFixed(0)} km/h über dem Limit</li>
        </ul>
        <p>Bußgeld: $${fineText}</p>
        <p>Mit freundlichen Grüßen<br>${sender}</p>`;
  await insertMail(c.characterId, sender, 'Bußgeld - Geschwindigkeitsüberschreitung', body, fine, category, paragraph);
}
