import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { rpLabel } from '../character/lookup';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { isConnected } from '../core/player';
import { every } from '../core/timers';
import { fractionById, fractionTransaction } from '../fraction/core';
import { RECRUIT_PAY_FACTOR, RECRUIT_RANK } from '../fraction/recruit';
import { addRentIncome, houseById, rentedHouses } from '../housing/houses';
import { can, defineRights } from '../core/rights';
import { roundMoney as r2 } from '../../shared/math';
import { PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { MINUTES_S, quickTest, tunedSetting } from '../core/tuning';
import { chargeLoanInstallments } from './loans';
import { trackPayday } from '../character/achievements';

const R = defineRights('Wirtschaft', {
  givepayday: { label: '/givepayday – sich sofort einen Payday auszahlen', minRank: 6 },
});

/**
 * Payday (CharacterHandler.checkTime, Payday-Teil; SaveThreads.refreshPlayers ruft checkTime sekündlich).
 * Lebende, geladene Charaktere zählen `paydayTime` (Sekunden, gespeichert in characters.paydayTime) herunter; bei 0
 * wird abgerechnet und der Zähler auf 3600 gesetzt. /givepayday (Admin ≥ 6) setzt alle Zähler auf 1.
 *
 * Reihenfolge und Beträge wie im Bestand:
 *  + Sozialer Zuschuss (nur mit Haus): (Level × 40 bzw. 60 verheiratet) + 250
 *  + Zuschuss vom Staat (Admin ≥ 1, nach Rang), Twitch Partner, Lohnauszahlung Nebenjob (workedMoney), Zusatzzahlung
 *  − Krankenversicherung 250, Steuern fürs Haus (Eigentümer, verheiratet 75 %), Miete für die Lagerhalle
 *    (175 bzw. 150 je Halle), KFZ Steuer (ausgeparkt voll, in der Garage halb, verheiratet 80 %; 15/15/25 % an die
 *    Fraktionen 2/3/4), Miete (verheiratet 80 %; das Haus erhält denselben Betrag – OPEN-W2 korrigiert)
 *  + im Dienst: Lohnauszahlung Job (fraction_payday nach Rang), Nachtzuschlag 10 % (23–16 Uhr, Fraktionen 1/2/3/4/6/7)
 *  + außer Dienst in Fraktion > 10: Gehalt (fraction_payday)
 *  Doppel-Payday verdoppelt die Einnahmen; Erfahrung +1 (Doppel-XP +2, an Feiertagen zweimal), Level-Aufstieg bei 3 × Level.
 *
 * Abweichung (BUG-131): Das Gehalt für Fraktionen > 10 fragte im Bestand die Funktion für Fraktionen 1–9 ab und war
 * immer 0; hier wird fraction_payday für die eigene Fraktion gelesen (derzeit keine Zeilen für > 10 → weiterhin 0).
 * OPEN-E9 (Betreiber 12.12.2026, korrigiert): Partnerbetrag nur einmal („Twitch Partner“, die doppelte „Zusatzzahlung“
 * entfällt), Rang-2-Zuschuss 2100 statt 21000 (Tippfehler im Bestand).
 */
const log = createLogger('payday');
export const PAYDAY_SECONDS = tunedSetting('payday.interval', 'Payday: Intervall (s)', 'Wirtschaft', MINUTES_S, 3600, 120, { min: 10, max: 240 });
const ADMIN_SUBSIDY: Record<number, number> = { 1: 1900, 2: 2100, 3: 1500, 4: 1900, 5: 2100, 6: 2300, 7: 2500, 8: 0 };
const HOLIDAYS = new Set(['12-24', '12-25', '12-26', '12-31', '1-1']);

let now: () => Date = () => new Date();

async function vehicleTax(characterId: number): Promise<number> {
  const rows = await db().query(
    'SELECT `character_vehicles`.`inGarage` AS g, SUM(`vehicles`.`vehiclePayment`) AS s FROM `vehicles` INNER JOIN `character_vehicles` ON `vehicles`.`id` = `character_vehicles`.`vehicleID` WHERE `character_vehicles`.`ownerCharacterID` = ? GROUP BY `character_vehicles`.`inGarage`',
    [characterId],
  );
  let pay = 0;
  for (const r of rows) {
    const sum = Number(r.s ?? 0);
    if (Number(r.g) === 0) pay += sum;
    else if (Number(r.g) === 1) pay += sum / 2;
  }
  return pay;
}

async function fractionPay(c: Character): Promise<number> {
  if (c.fractionId < 1) return 0;
  // fraction_payday kennt nur Ränge 1–12. Rekruten (Rang 0) erhalten „minimal weniger als Rang 1“: Lohn von Rang 1 ×
  // Einstellung fraction.recruitPayFactor (Standard 0,9), kaufmännisch gerundet (Betreiber bestätigt 13.12.2026)
  const recruit = c.fracRank <= RECRUIT_RANK;
  const rank = recruit ? 1 : c.fracRank;
  const rows = await db().query('SELECT `amount` FROM `fraction_payday` WHERE `fractionID` = ? AND `fractionRank` = ?', [c.fractionId, rank]);
  const amount = Number(rows.at(-1)?.amount ?? 0);
  return recruit ? r2(amount * RECRUIT_PAY_FACTOR.get()) : amount;
}

function gainExp(c: Character, amount: number): void {
  c.exp += amount;
  if (3 * c.level <= c.exp) {
    c.exp = 0;
    c.level += 1;
    notify(c.player, 'green', 'Payday', 'Du hast eine Erhöhung der Sozialstufe bekommen!');
  }
}

/** Abrechnung eines Charakters */
export async function payday(c: Character): Promise<void> {
  const t = now();
  const married = c.marriedCharacterId !== 0;
  const mult = c.doublePaydayUntil && c.doublePaydayUntil > t ? 2 : 1;
  const expGain = c.doubleXpUntil && c.doubleXpUntil > t ? 2 : 1;
  const bank = (title: string, amount: number, history = true) => c.bankTransaction(title, r2(amount), history);

  // Zähler sofort zurücksetzen – die DB-Abfragen unten dürfen keinen zweiten Payday auslösen
  c.paydayTime = PAYDAY_SECONDS();
  const worked = c.workedMoney;
  c.workedMoney = 0;

  if (c.ownHouse > 0) bank('Sozialer Zuschuss', (c.level * (married ? 60 : 40) + 250) * mult);
  const lvl = adminLevel(c.player);
  if (lvl >= 1) bank('Zuschuss vom Staat', (ADMIN_SUBSIDY[lvl] ?? 0) * mult, false);
  if (c.partnerPayday > 0) bank('Twitch Partner', c.partnerPayday * mult, false);
  bank('Lohnauszahlung Nebenjob', worked * mult);
  if (c.healthInsurance) bank('Krankenversicherung', -250);

  if (c.ownHouse > 0) {
    const h = houseById(c.ownHouse);
    if (h && h.ownerCharacterId === c.characterId) bank('Steuern fürs Haus', -(married ? h.housePay * 0.75 : h.housePay));
  }
  if (c.storageAmount > 0) bank('Miete für die Lagerhalle', c.storageAmount * (married ? -150 : -175));

  let kfz = await vehicleTax(c.characterId);
  if (married) kfz = r2(kfz * 0.8);
  if (kfz !== 0) {
    bank('KFZ Steuer', -kfz);
    for (const [id, share] of [[2, 0.15], [3, 0.15], [4, 0.25]] as const) {
      const f = fractionById(id);
      if (f) await fractionTransaction(f, 'KFZ Steuern', r2(kfz * share), c.characterId);
    }
  }

  const rented = rentedHouses(c.characterId);
  let rent = rented.reduce((s, x) => s + x.rent, 0);
  if (married) rent = r2(rent * 0.8);
  // OPEN-W2 (Betreiber 12.12.2026): das Haus erhält genau, was der Mieter zahlt (verheiratet 80 %)
  for (const x of rented) await addRentIncome(x.house, married ? r2(x.rent * 0.8) : x.rent);
  if (rent !== 0) bank('Miete', -rent);

  if (c.duty) {
    const pay = await fractionPay(c);
    if (pay !== 0) bank('Lohnauszahlung Job', pay * mult);
    const hour = t.getHours();
    if ((hour >= 23 || hour <= 16) && PUBLIC_SERVICE_FRACTIONS.includes(c.fractionId) && pay * 0.1 > 0) bank('Nachtzuschlag', pay * 0.1 * mult);
  } else if (c.fractionId > 10) {
    const pay = await fractionPay(c);
    if (pay > 0) bank('Gehalt', pay * mult);
  }
  // 13.12.2026 Kredite: Raten nach allen Einnahmen vom Bankkonto (Abrechnungszeile „Kreditrate …“, sonst Mahnung)
  await chargeLoanInstallments(c);

  if (HOLIDAYS.has(`${t.getMonth() + 1}-${t.getDate()}`)) gainExp(c, expGain);
  c.exp += expGain;
  notify(c.player, 'yellow', 'Payday', 'Du hast eine Abrechnung bekommen!');
  trackPayday(c); // Erfolge: Payday zählen (13.12.2026)
  if (3 * c.level <= c.exp) {
    c.exp = 0;
    c.level += 1;
    notify(c.player, 'green', 'Payday', 'Du hast eine Erhöhung der Sozialstufe bekommen!');
  }
}

/** laufende Abrechnungen je Charakter (12.12.2026: das Verlassen wartet darauf, siehe registerPayday) */
const running = new Map<number, Promise<void>>();
/** checkTime(1), Payday-Teil */
export async function paydayTick(c: Character, seconds = 1): Promise<void> {
  if (!c.loaded || !c.online || c.dead || !isConnected(c.player)) return;
  // Schnellmodus: gespeicherte Restzeit (bis 3600 s) auf das kurze Intervall kürzen
  if (quickTest() && c.paydayTime > PAYDAY_SECONDS()) c.paydayTime = PAYDAY_SECONDS();
  if (c.paydayTime - seconds > 0) {
    c.paydayTime -= seconds;
    return;
  }
  if (running.has(c.characterId)) return;
  const job = payday(c);
  running.set(c.characterId, job.catch(() => undefined));
  try {
    await job;
  } finally {
    running.delete(c.characterId);
  }
}

export function registerPayday(): void {
  // 12.12.2026 (Audit): Trennte die Verbindung während einer Abrechnung (DB-Abfragen), wurde der Charakter vorher
  // gespeichert – spätere Buchungen (KFZ-Steuer, Miete, Lohn) gingen verloren, Fraktions-/Mieteinnahmen waren gebucht.
  // Die Verlassen-Abwicklung speichert erst nach diesem Hook.
  hooks.playerLeaving.add('payday-settle', async (p) => {
    const c = characterOf(p);
    if (c) await running.get(c.characterId);
  });
  every('payday', 1000, async () => {
    for (const c of [...characters.values()]) await paydayTick(c).catch((e) => log.error(`Payday für ${c.characterId} fehlgeschlagen`, e));
  });
  command('/givepayday', ({ p, c }) => {
    if (!can(p, R.givepayday)) return;
    for (const x of characters.values()) x.paydayTime = 1;
    logAdmin(p, 'PayDay', `${rpLabel(c)} hat jedem einen Payday gegeben!`, true);
  });
}

/** Für Tests */
export function setPaydayClock(fn: () => Date): void {
  now = fn;
}
