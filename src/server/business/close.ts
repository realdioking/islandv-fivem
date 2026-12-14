import type { Queryable } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { creditBankInTx, type BankCredit } from '../economy/bank-credit';
import { roundMoney } from '../../shared/math';
import { deleteOrgProfileRecords } from '../laptop/social-org';

/**
 * ECO2 (14.12.2026, docs/specs/ECO2-wirtschaft-komfort.md): Firma sauber schließen – zentrale Liste aller Tabellen mit
 * Firmen-Spalte und eine Funktion, die sie in EINER Transaktion abarbeitet (Muster vehicles/delete-records.ts).
 *
 * Bisher (business/index.ts deleteBusiness) löschte das Schließen nur Mitglieder und den Firmeneintrag: Kassenstand
 * verfiel ersatzlos, Firmenfahrzeuge (character_vehicles.businessID, Besitzer 0) blieben an der toten ID hängen (für
 * niemanden mehr ausparkbar), Mietflotten-Einträge blieben stehen. Außerdem setzte es `characters.businessID = 0` –
 * im Basisschema hängt die Spalte per Fremdschlüssel an `business.id` (0 gibt es dort nicht); jetzt NULL wie beim
 * Anlegen eines Charakters. Die Schritte liefen einzeln ohne Transaktion.
 *
 * Jetzt: Kassenstand → Bankkonto des Inhabers (creditBankInTx, online wie offline korrekt; Auszahlung in
 * log_business_money), Firmenfahrzeuge → Privatbesitz des Inhabers (businessID NULL, ownerCharacterID = Inhaber),
 * Mietflotte gelöscht, Immobilien freigegeben, Mitglieder/Warenbestellungen gelöscht, Firma gelöscht – alles oder nichts.
 * tests/business-close.test.ts gleicht die Listen mit Basisschema und Migrationen ab.
 */

/** Zeilen, die beim Schließen gelöscht werden */
export const BUSINESS_DELETE_TABLES: readonly { table: string; column: string }[] = [
  { table: 'business_member', column: 'businessID' },
  { table: 'business_store_order', column: 'businessID' },
  { table: 'business_rental_fleet', column: 'businessID' },
];

/** Immobilien/Objekte, deren Firmen-Spalte auf NULL gesetzt wird (wieder kaufbar) */
export const BUSINESS_RELEASE_TABLES: readonly { table: string; column: string }[] = [
  { table: 'fuelstation', column: 'owningBusinessID' },
  { table: 'oilstation', column: 'ownerBusinessID' },
  { table: 'shop', column: 'ownerBusinessID' },
  { table: 'tattoo_shop', column: 'ownerBusinessID' },
  { table: 'barbershop', column: 'ownerBusinessID' },
  { table: 'tuning_store', column: 'businessOwnerID' },
  { table: 'house', column: 'ownerBusinessID' },
];

/** Eigens behandelte Tabellen (eigene Schritte in deleteBusinessRecords) */
export const BUSINESS_SPECIAL_TABLES: Readonly<Record<string, string>> = {
  business: 'die Firma selbst – Kassenstand an den Inhaber, dann gelöscht',
  characters: 'Mitarbeiter: inBusiness = 0, businessID = NULL (Fremdschlüssel auf business.id)',
  character_vehicles: 'Firmenfahrzeuge gehen in den Besitz des Inhabers über (businessID = NULL, ownerCharacterID = Inhaber)',
};

/** Tabellen mit Firmen-Spalte, die bewusst bleiben (Begründung je Eintrag) */
export const BUSINESS_RECORD_KEEP: Readonly<Record<string, string>> = {
  log_business_money: 'Protokoll der Firmenkasse – bleibt als Nachweis (log-retention.ts), enthält auch die Auszahlung beim Schließen',
  log_businessname: 'Protokoll der Umbenennungen durch das Team – bleibt als Nachweis',
  log_vehicle_maintenance: 'Protokoll bezahlter Wartungen – bleibt als Nachweis',
  news_articles: 'Weazel-News-Archiv: Artikel bleiben lesbar (business_id = Redaktion beim Schreiben)',
  news_ads: 'gebuchte Werbeplätze – Zahlungsnachweis (Empfänger-/Zahler-Firma)',
  laundering_order: 'Geldwäsche-Aufträge: laundering.ts stellt offene Firmen-Aufträge bei fehlender Firma auf Bar-Abholung um',
};

export interface BusinessCloseSummary {
  name: string;
  cash: number;
  vehicles: number;
}

/** Angaben für den Bestätigungsdialog (Kassenstand, Zahl der Firmenfahrzeuge); undefined = Firma existiert nicht */
export async function businessCloseSummary(q: Queryable, businessId: number): Promise<BusinessCloseSummary | undefined> {
  if (businessId <= 0) return undefined;
  const [b] = await q.query('SELECT `name`, `money` FROM `business` WHERE `id` = ? LIMIT 1', [businessId]);
  if (!b) return undefined;
  const [v] = await q.query('SELECT COUNT(*) AS `n` FROM `character_vehicles` WHERE `businessID` = ? AND (`ownerCharacterID` = 0 OR `ownerCharacterID` IS NULL)', [businessId]);
  return { name: String(b.name ?? ''), cash: Math.max(0, roundMoney(n(b.money))), vehicles: n(v?.n) };
}

export interface BusinessCloseResult {
  name: string;
  cash: number;
  /** character_vehicles.id der übertragenen Firmenfahrzeuge */
  vehicleIds: number[];
  /** Bankgutschrift (nach dem Commit mit applyBankCredits nachziehen) */
  credit: BankCredit | null;
}

export const CLOSE_PAYOUT_TEXT = 'Firmenauflösung: Kassenstand an den Inhaber';

/**
 * Schließt die Firma `businessId` mit allen abhängigen Zeilen. Muss innerhalb von `db().transaction(...)` laufen.
 * Die Firmenzeile wird zuerst gesperrt (FOR UPDATE); fehlt sie (schon geschlossen), passiert nichts (null).
 * Der Inhaber muss vorher geprüft sein; `ownerCharacterId` bekommt Kasse und Fahrzeuge.
 */
export async function deleteBusinessRecords(tx: Queryable, businessId: number, ownerCharacterId: number): Promise<BusinessCloseResult | null> {
  const [b] = await tx.query('SELECT `id`, `name`, `money` FROM `business` WHERE `id` = ? FOR UPDATE', [businessId]);
  if (!b) return null;
  const cash = Math.max(0, roundMoney(n(b.money)));
  const name = String(b.name ?? '');

  // Firmenfahrzeuge sperren und dem Inhaber übertragen; Fahrzeuge mit privatem Besitzer verlieren nur die Firmen-Zuordnung
  const veh = await tx.query('SELECT `id` FROM `character_vehicles` WHERE `businessID` = ? AND (`ownerCharacterID` = 0 OR `ownerCharacterID` IS NULL) FOR UPDATE', [businessId]);
  const vehicleIds = veh.map((r) => n(r.id));
  await tx.execute('UPDATE `character_vehicles` SET `ownerCharacterID` = ?, `businessID` = NULL WHERE `businessID` = ? AND (`ownerCharacterID` = 0 OR `ownerCharacterID` IS NULL)', [
    ownerCharacterId,
    businessId,
  ]);
  await tx.execute('UPDATE `character_vehicles` SET `businessID` = NULL WHERE `businessID` = ?', [businessId]);

  // Kasse an den Inhaber (Auszahlung in log_business_money mit Endstand 0)
  let credit: BankCredit | null = null;
  if (cash > 0) {
    await tx.execute('UPDATE `business` SET `money` = 0 WHERE `id` = ?', [businessId]);
    await tx.execute('INSERT INTO `log_business_money` (`characterID`, `total`, `amount`, `text`, `businessID`) VALUES (?, ?, ?, ?, ?)', [ownerCharacterId, 0, -cash, CLOSE_PAYOUT_TEXT, businessId]);
    credit = await creditBankInTx(tx, ownerCharacterId, cash, `${CLOSE_PAYOUT_TEXT} (${name})`);
    // Inhaber gelöscht: Geld nicht verlieren – Abbruch der ganzen Schließung
    if (!credit) throw new Error(`Inhaber #${ownerCharacterId} nicht gefunden – Firma ${businessId} nicht geschlossen`);
  }

  // Mitarbeiter lösen (NULL statt 0: Fremdschlüssel characters.businessID → business.id)
  await tx.execute('UPDATE `characters` SET `inBusiness` = 0, `businessID` = NULL WHERE `businessID` = ?', [businessId]);
  // Firmensitz wieder verkäuflich (nur ohne privaten Besitzer), dann alle Objekte freigeben
  await tx.execute('UPDATE `house` SET `sold` = 0 WHERE `ownerBusinessID` = ? AND (`ownerCharacterID` IS NULL OR `ownerCharacterID` = 0)', [businessId]);
  for (const t of BUSINESS_RELEASE_TABLES) await tx.execute(`UPDATE \`${t.table}\` SET \`${t.column}\` = NULL WHERE \`${t.column}\` = ?`, [businessId]);
  for (const t of BUSINESS_DELETE_TABLES) await tx.execute(`DELETE FROM \`${t.table}\` WHERE \`${t.column}\` = ?`, [businessId]);
  // ISLAACC 14.12.2026: IslaPic-Konto des Unternehmens auflösen (Betreiberwunsch „die profile löschen sich, wenn … das
  // business nicht mehr existiert“) – in derselben Transaktion; Beiträge/Kommentare weich gelöscht (laptop/social-org.ts)
  await deleteOrgProfileRecords(tx, 'business', businessId);
  const del = await tx.execute('DELETE FROM `business` WHERE `id` = ?', [businessId]);
  if (del.affectedRows !== 1) throw new Error(`Firma ${businessId} konnte nicht gelöscht werden`);
  return { name, cash, vehicleIds, credit };
}
