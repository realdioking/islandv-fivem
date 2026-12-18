import type { Character } from '../character/character';
import { characterOf } from '../character/character';
import { NEW_PLAYER_SPAWN } from '../character/creator';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { itemDef } from '../inventory/catalog';
import { allGarages, type Garage } from '../vehicles/garage';

/**
 * STARTER (Betreiber 17.12.2026, „Startpaket + Login-Tage“; Closed Alpha mit Wipe + Alpha-Belohnung zum Release):
 *
 * - Startpaket: einmal je ACCOUNT (nicht je Charakter – sonst ließe es sich über neue Charaktere farmen) an den ersten
 *   fertig erstellten Charakter, der spawnt: Bankgeld, bis zu drei Items, ein Starterfahrzeug in der nächsten
 *   öffentlichen Garage am Einreise-Spawn. Bestehende Accounts bekommen es beim nächsten Spawn ebenfalls (einmal).
 *   Atomar: Erst der Eintrag in `account_starter` (INSERT IGNORE, Primärschlüssel Account), dann die Gutschrift.
 * - Login-Bonus: an den ersten N Tagen mit Login (Kalendertag Europe/Berlin, ADR-043) je einmal Bankgeld, nur
 *   Accounts mit Startpaket. Atomar über ein bedingtes UPDATE (nur ein Spawn je Tag zählt).
 * - Closed Alpha: solange `alpha.active` an ist, wird je Account vermerkt, dass und an wie vielen Tagen er in der Alpha
 *   gespielt hat (`account_alpha`).
 * - Alpha-Belohnung (ALPHAREWARD, Betreiber 18.12.2026 „Geld nach Spieltagen“): Ist die Alpha vorbei (`alpha.active`
 *   aus), bekommt jeder erfasste Account beim ersten Spawn einmal Grundbetrag + Betrag je Spieltag (höchstens N Tage)
 *   aufs Konto. Atomar über ein bedingtes UPDATE auf `reward_at IS NULL`; der Betrag wird dabei in SQL aus den
 *   gespeicherten Spieltagen berechnet und festgeschrieben. Der Wipe lässt `account_alpha` stehen. Standard 10.000 $ +
 *   1.000 $ je Tag, höchstens 14 Tage (= 24.000 $ ≈ Startpaket + Login-Bonus eines neuen Spielers, BALANCING.md).
 *   Die Discord-Rolle „Alpha-Tester“ vergibt der Rollen-Abgleich des Bots (discord-bot/role-sync.ts).
 *
 * Standardwerte nach docs/phase2/BALANCING.md (legal ≈ 3.000 $/h): Startpaket 10.000 $ ≈ 3 h Arbeit, günstigstes Auto
 * (Declasse Asea, 5.000 $), Login-Bonus 7 × 1.500 $. Zusammen mit dem Spaltenstandard der Tabelle (2.500 $ Bargeld,
 * 6.500 $ Bank) startet ein neuer Spieler mit rund 30.000 $ Gegenwert – genug für den Einstieg, ohne Autohaus-Median
 * (≈ 107.500 $) oder Häuser (ab 50.400 $) zu überspringen.
 */
const log = createLogger('starter');
const CATEGORY = 'Einsteiger';
/** Rückfall-Garage, falls keine öffentliche Auto-Garage geladen ist (wie Gift-Codes, economy/redeem.ts) */
const FALLBACK_GARAGE_ID = 6;

export const STARTER_VEHICLES = [
  ['', 'keins'],
  ['asea', 'Declasse Asea (5.000 $)'],
  ['faggio', 'Pegassi Faggio (Roller)'],
  ['panto', 'Benefactor Panto'],
  ['blista', 'Dinka Blista'],
  ['issi2', 'Weeny Issi'],
] as const;

export const starter = {
  enabled: defineSetting({ key: 'starter.enabled', label: 'Startpaket: aktiv (einmal je Account)', category: CATEGORY, type: 'bool', default: true }),
  bank: defineSetting({ key: 'starter.bank', label: 'Startpaket: Bankgeld ($)', category: CATEGORY, type: 'int', default: 10_000, min: 0, max: 1_000_000 }),
  hand: defineSetting({ key: 'starter.hand', label: 'Startpaket: Bargeld ($)', category: CATEGORY, type: 'int', default: 0, min: 0, max: 1_000_000 }),
  vehicle: defineSetting({ key: 'starter.vehicle', label: 'Startpaket: Fahrzeug', category: CATEGORY, type: 'choice', default: 'asea', choices: STARTER_VEHICLES }),
  items: [
    // 1 = Verbandskasten, 80 = Wasserflasche, 85 = Burger (Item-IDs der Datenbank)
    [1, 1],
    [80, 5],
    [85, 5],
  ].map(([id, amount], i) => ({
    id: defineSetting({ key: `starter.item${i + 1}`, label: `Startpaket: Item ${i + 1} (Item-ID, 0 = keins)`, category: CATEGORY, type: 'int', default: id!, min: 0, max: 100_000 }),
    amount: defineSetting({ key: `starter.item${i + 1}Amount`, label: `Startpaket: Item ${i + 1} – Anzahl`, category: CATEGORY, type: 'int', default: amount!, min: 1, max: 100 }),
  })),
  loginDays: defineSetting({ key: 'starter.loginDays', label: 'Login-Bonus: Anzahl Tage (0 = aus)', category: CATEGORY, type: 'int', default: 7, min: 0, max: 60 }),
  loginBank: defineSetting({ key: 'starter.loginBank', label: 'Login-Bonus: Bankgeld je Tag ($)', category: CATEGORY, type: 'int', default: 1_500, min: 0, max: 100_000 }),
  alphaActive: defineSetting({
    key: 'alpha.active',
    label: 'Closed Alpha: Teilnahme je Account vermerken',
    category: CATEGORY,
    type: 'bool',
    default: true,
    hint: 'Grundlage für die Alpha-Belohnung nach dem Release-Wipe. Zum Release ausschalten – erst dann wird die Belohnung ausgezahlt.',
  }),
  alphaReward: defineSetting({ key: 'alpha.reward', label: 'Alpha-Belohnung: auszahlen, sobald die Alpha aus ist', category: CATEGORY, type: 'bool', default: true }),
  alphaRewardBase: defineSetting({ key: 'alpha.rewardBase', label: 'Alpha-Belohnung: Grundbetrag ($)', category: CATEGORY, type: 'int', default: 10_000, min: 0, max: 1_000_000 }),
  alphaRewardPerDay: defineSetting({ key: 'alpha.rewardPerDay', label: 'Alpha-Belohnung: Betrag je Spieltag ($)', category: CATEGORY, type: 'int', default: 1_000, min: 0, max: 100_000 }),
  alphaRewardMaxDays: defineSetting({ key: 'alpha.rewardMaxDays', label: 'Alpha-Belohnung: höchstens gezählte Spieltage', category: CATEGORY, type: 'int', default: 14, min: 0, max: 365 }),
};

/** Alpha-Belohnung für so viele Spieltage (reine Rechnung, gleiche Formel wie im SQL von grantAlphaReward) */
export function alphaRewardAmount(days: number, base: number, perDay: number, maxDays: number): number {
  return base + Math.min(Math.max(0, Math.floor(days)), maxDays) * perDay;
}

/** Nächste öffentliche Auto-Garage zum Einreise-Spawn (sichtbar, keine Fraktionsgarage, Typ Auto oder alles) */
export function starterGarage(list: Iterable<Garage> = allGarages(), at: { x: number; y: number } = NEW_PLAYER_SPAWN): Garage | null {
  let best: Garage | null = null;
  let bestD = Infinity;
  for (const g of list) {
    if (g.fractionGarage || g.invisible || g.fractionId > 0 || (g.type !== 0 && g.type !== 5)) continue;
    const d = (g.x - at.x) ** 2 + (g.y - at.y) ** 2;
    if (d < bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

async function vehicleIdOf(q: Queryable, model: string): Promise<number | null> {
  if (!model) return null;
  const [row] = await q.query<{ id: number }>('SELECT `id` FROM `vehicles` WHERE LOWER(`vehicleName`) = ? AND `deactivated` = 0 ORDER BY `id` LIMIT 1', [model]);
  return row ? Number(row.id) : null;
}

/** Startpaket für diesen Account? Liefert die Gutschrift-Beschreibung oder null (schon erhalten/aus) */
export async function grantStarterPackage(c: Character, q: Queryable = db()): Promise<string[] | null> {
  if (!starter.enabled.get() || !c.created) return null;
  const claim = await q.execute('INSERT IGNORE INTO `account_starter` (`account_id`, `package_at`, `package_character_id`) VALUES (?, NOW(), ?)', [c.accountId, c.characterId]);
  if (claim.affectedRows !== 1) return null;
  const got: string[] = [];
  const bank = starter.bank.get();
  const hand = starter.hand.get();
  if (bank > 0) {
    c.bankTransaction('Startpaket', bank);
    got.push(`${bank.toLocaleString('de-DE')} $ aufs Konto`);
  }
  if (hand > 0) {
    c.handTransaction('Startpaket', hand);
    got.push(`${hand.toLocaleString('de-DE')} $ Bargeld`);
  }
  for (const s of starter.items) {
    const id = s.id.get();
    const amount = s.amount.get();
    const def = id > 0 ? itemDef(id) : undefined;
    if (id <= 0) continue;
    if (!def) {
      log.warn(`Startpaket: Item ${id} unbekannt – übersprungen`);
      continue;
    }
    if (!c.inv.canAddItem(id, amount)) {
      log.warn(`Startpaket: ${amount} × ${def.name} passen nicht ins Inventar von Charakter ${c.characterId} – übersprungen`);
      continue;
    }
    c.inv.addItem(id, amount);
    got.push(`${amount} × ${def.name}`);
  }
  const model = starter.vehicle.get();
  if (model) {
    const vehicleId = await vehicleIdOf(q, model);
    if (vehicleId === null) {
      log.warn(`Startpaket: Fahrzeug „${model}“ nicht im Katalog (vehicles) – übersprungen`);
    } else {
      const g = starterGarage();
      await q.execute(
        "INSERT INTO `character_vehicles` (`vehicleID`, `ownerCharacterID`, `numberPlate`, `x`, `y`, `z`, `r`, `inGarage`, `garageID`, `fuel`, `towed`, `alarm`, `gps`, `tuning`) VALUES (?, ?, '', 0, 0, 0, 0, 1, ?, 30.00, 0, 1, 1, 0)",
        [vehicleId, c.characterId, g?.id ?? FALLBACK_GARAGE_ID],
      );
      got.push(`Starterfahrzeug in der Garage ${g ? `„${g.name}“` : `Nr. ${FALLBACK_GARAGE_ID}`}`);
    }
  }
  log.info(`Startpaket an Account ${c.accountId} (Charakter ${c.characterId}): ${got.join(', ') || 'leer'}`);
  return got;
}

/** Login-Bonus des Tages; liefert den Tag (1 … N) oder null */
export async function grantLoginBonus(c: Character, q: Queryable = db()): Promise<{ day: number; of: number; amount: number } | null> {
  const days = starter.loginDays.get();
  const amount = starter.loginBank.get();
  if (days <= 0 || amount <= 0 || !c.created) return null;
  const upd = await q.execute(
    'UPDATE `account_starter` SET `login_days` = `login_days` + 1, `last_bonus_date` = CURDATE() WHERE `account_id` = ? AND `login_days` < ? AND (`last_bonus_date` IS NULL OR `last_bonus_date` < CURDATE())',
    [c.accountId, days],
  );
  if (upd.affectedRows !== 1) return null;
  const [row] = await q.query<{ login_days: number }>('SELECT `login_days` FROM `account_starter` WHERE `account_id` = ?', [c.accountId]);
  const day = Number(row?.login_days ?? 0);
  c.bankTransaction(`Login-Bonus Tag ${day}`, amount);
  return { day, of: days, amount };
}

/** Closed Alpha: Teilnahme und Spieltage je Account vermerken */
export async function recordAlpha(accountId: number, q: Queryable = db()): Promise<void> {
  if (!starter.alphaActive.get()) return;
  await q.execute(
    'INSERT INTO `account_alpha` (`account_id`, `first_at`, `last_at`, `days`, `last_day`) VALUES (?, NOW(), NOW(), 1, CURDATE()) ' +
      'ON DUPLICATE KEY UPDATE `days` = `days` + (`last_day` < CURDATE()), `last_day` = CURDATE(), `last_at` = NOW()',
    [accountId],
  );
}

/** Alpha-Belohnung einmal je Account, sobald die Alpha vorbei ist; liefert Betrag und Spieltage oder null */
export async function grantAlphaReward(c: Character, q: Queryable = db()): Promise<{ amount: number; days: number } | null> {
  if (starter.alphaActive.get() || !starter.alphaReward.get() || !c.created) return null;
  const base = starter.alphaRewardBase.get();
  const perDay = starter.alphaRewardPerDay.get();
  const maxDays = starter.alphaRewardMaxDays.get();
  const claim = await q.execute(
    'UPDATE `account_alpha` SET `reward_at` = NOW(), `reward_amount` = ? + LEAST(`days`, ?) * ? WHERE `account_id` = ? AND `reward_at` IS NULL',
    [base, maxDays, perDay, c.accountId],
  );
  if (claim.affectedRows !== 1) return null;
  const [row] = await q.query<{ reward_amount: number; days: number }>('SELECT `reward_amount`, `days` FROM `account_alpha` WHERE `account_id` = ?', [c.accountId]);
  const amount = Number(row?.reward_amount ?? 0);
  const days = Number(row?.days ?? 0);
  if (amount > 0) c.bankTransaction('Alpha-Belohnung', amount);
  log.info(`Alpha-Belohnung an Account ${c.accountId} (Charakter ${c.characterId}): ${amount} $ für ${days} Spieltag(e)`);
  return { amount, days };
}

/** Beim Spawn (bestehende Charaktere) und nach der Charaktererstellung */
export async function onStarterSpawn(c: Character): Promise<void> {
  const p = c.player;
  try {
    await recordAlpha(c.accountId);
    const pkg = await grantStarterPackage(c);
    if (pkg && pkg.length) notify(p, 'green', 'Willkommen auf IslandV', `Dein Startpaket: ${pkg.join(', ')}.`, 25);
    const bonus = await grantLoginBonus(c);
    if (bonus) notify(p, 'green', 'Login-Bonus', `Tag ${bonus.day} von ${bonus.of}: ${bonus.amount.toLocaleString('de-DE')} $ aufs Konto.`, 12);
    const alpha = await grantAlphaReward(c);
    if (alpha && alpha.amount > 0) {
      notify(p, 'green', 'Danke fürs Testen!', `Alpha-Belohnung für ${alpha.days} Spieltag${alpha.days === 1 ? '' : 'e'}: ${alpha.amount.toLocaleString('de-DE')} $ aufs Konto.`, 25);
    }
  } catch (e) {
    log.error(`Startpaket/Login-Bonus/Alpha-Belohnung für Account ${c.accountId} fehlgeschlagen`, e);
  }
}

export function registerStarter(): void {
  const run = (p: Parameters<typeof characterOf>[0]) => {
    const c = characterOf(p);
    if (c?.created) void onStarterSpawn(c);
  };
  hooks.characterSpawned.add('starter', run);
  hooks.characterCreated.add('starter', run);
}
