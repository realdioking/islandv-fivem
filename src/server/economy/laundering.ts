import { trackAchievement, trackAchievementById } from '../character/achievements';
import { characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { BANK_POINTS } from '../business';
import { businessBankTransaction } from '../business/bank';
import { logBusinessAction } from '../fraction/service-log';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { MINUTES_MS, tunedSetting } from '../core/tuning';
import { addHeatFor, HEAT, heatPer } from '../fraction/heat';
import { itemDef } from '../inventory/catalog';
import { member } from '../laptop/company';
import { reloadPeds } from '../world/places';
import { roundMoney } from '../../shared/math';
import { alertState } from '../fraction/state-alerts'; // ARMYPAT 14.12.2026

/**
 * CRIME2 (13.12.2026, Betreiberwunsch) – Schwarzgeld und Geldwäsche. Spezifikation docs/specs/CRIME2-schmuggel-geldwaesche.md.
 *
 * Schwarzgeld ist das Item 710 (Bündel à 100 $). `giveDirtyMoney` ist die gemeinsame Ausgabe für alle Systeme (Schmuggel,
 * Auftragsbrett/Einbruch CRIME1, umgeschaltete Bestandsquellen). Waschen über eine Firma mit Kennzeichen „wäscht“ (Gutschrift
 * aufs Firmenkonto) oder bei einem NPC-Wäscher (Bar-Abholung) – mit Gebühr, Tageslimit, Dauer und kleinem FIB-Risiko.
 * Bestehende Auszahlungen bleiben Bargeld, außer die Quelle wird per Einstellung umgeschaltet (Standard aus).
 */
const log = createLogger('laundering');

export const DIRTY_MONEY_ITEM = 710;
/** Wert eines Schwarzgeld-Bündels in $ */
export const DIRTY_BUNDLE = 100;
/** Reichweite NPC-Wäscher / Businesskonto-Punkt */
export const POINT_RANGE = 3;
export const BANK_RANGE = 2.5;
const PED_MODEL = 'g_m_y_strpunk_02';
const PROCESS_MS = 30_000;

const CAT = 'Geldwäsche';
const pct = (key: string, label: string, def: number) => defineSetting({ key, label, category: CAT, type: 'int', default: def, min: 0, max: 90 });
const S = {
  feeBusiness: pct('laundering.feeBusinessPercent', 'Gebühr Waschen über eine Firma (%)', 25),
  feeNpc: pct('laundering.feeNpcPercent', 'Gebühr Waschen beim NPC-Wäscher (%)', 30),
  minAmount: defineSetting({ key: 'laundering.minAmount', label: 'Mindestbetrag je Wäsche ($)', category: CAT, type: 'int', default: 1000, min: DIRTY_BUNDLE, max: 1_000_000, hint: 'immer in 100-$-Bündeln' }),
  limitCharacter: defineSetting({ key: 'laundering.dailyLimitCharacter', label: 'Tageslimit je Charakter ($, Firma + NPC)', category: CAT, type: 'int', default: 50_000, min: 0, max: 100_000_000 }),
  limitBusiness: defineSetting({ key: 'laundering.dailyLimitBusiness', label: 'Tageslimit je Firma ($)', category: CAT, type: 'int', default: 150_000, min: 0, max: 100_000_000 }),
  reportBusiness: pct('laundering.reportChanceBusiness', 'Risiko Verdachtsmeldung ans FIB, Firma (%)', 5),
  reportNpc: pct('laundering.reportChanceNpc', 'Risiko Verdachtsmeldung ans FIB, NPC-Wäscher (%)', 10),
};
const durationBusiness = tunedSetting('laundering.durationBusiness', 'Geldwäsche: Dauer über eine Firma (ms)', CAT, MINUTES_MS, 30 * 60_000, 30_000, { min: 0, max: 1440 });
const durationNpc = tunedSetting('laundering.durationNpc', 'Geldwäsche: Dauer beim NPC-Wäscher (ms)', CAT, MINUTES_MS, 20 * 60_000, 30_000, { min: 0, max: 1440 });

/** Bestandsquellen, die per Einstellung Schwarzgeld statt Bargeld zahlen (Standard: Bargeld wie bisher) */
export type DirtySource = 'dealer' | 'shopRob' | 'protection';
const dirtySwitch = (key: string, label: string) => defineSetting({ key, label, category: CAT, type: 'bool', default: false, hint: 'aus = Bargeld wie bisher' });
const SOURCE: Record<DirtySource, { get(): boolean }> = {
  dealer: dirtySwitch('laundering.dirtyDealer', 'Dealer-Verkäufe zahlen Schwarzgeld'),
  shopRob: dirtySwitch('laundering.dirtyShopRob', 'Ladenraub zahlt Schwarzgeld'),
  protection: dirtySwitch('laundering.dirtyProtection', 'Schutzgeld zahlt Schwarzgeld'),
};

const R = defineRights('Geldwäsche', {
  manage: { key: 'laundering.manage', label: '/waschadmin – Wäscher-Punkte setzen, Firmen als „wäscht“ kennzeichnen', minRank: 6 },
});

/* ---------- Schwarzgeld ---------- */

/** Betrag → Bündel, kaufmännisch gerundet (149 $ → 1, 150 $ → 2) */
export const bundlesFor = (amount: number): number => (Number.isFinite(amount) && amount > 0 ? Math.round(roundMoney(amount) / DIRTY_BUNDLE) : 0);

/** Schwarzgeld in Tasche + Rucksack in $ */
export function dirtyMoneyOf(c: Character): number {
  return (c.inv.getItemAmount(DIRTY_MONEY_ITEM) + c.inv.getBackpackItemAmount(DIRTY_MONEY_ITEM)) * DIRTY_BUNDLE;
}

function logDirty(characterId: number, amount: number, source: string): void {
  db()
    .execute('INSERT INTO `log_dirty_money` (`character_id`, `amount`, `source`) VALUES (?, ?, ?)', [characterId, amount, source.slice(0, 64)])
    .catch((e: unknown) => log.error('log_dirty_money nicht geschrieben', e));
}

/**
 * Schwarzgeld ausgeben (gemeinsame Funktion aller Systeme). Betrag wird kaufmännisch auf volle 100 $ gerundet; Bündel kommen in
 * die Tasche, sonst in den Rucksack, passt beides nicht, trotzdem in die Tasche (eine Belohnung geht nie verloren).
 * Liefert den ausgegebenen Betrag in $ (0 = nichts ausgegeben: Betrag < 50 $, Charakter nicht geladen oder Item fehlt).
 */
export function giveDirtyMoney(c: Character, amount: number, source = 'Schwarzgeld'): number {
  const bundles = bundlesFor(amount);
  if (bundles <= 0 || !c.loaded) return 0;
  if (!itemDef(DIRTY_MONEY_ITEM)) {
    log.error(`Item ${DIRTY_MONEY_ITEM} (Schwarzgeld) fehlt im Katalog – Migration V071 angewendet?`);
    return 0;
  }
  if (!c.inv.addItemSelfSelect(DIRTY_MONEY_ITEM, bundles)) {
    c.inv.addItem(DIRTY_MONEY_ITEM, bundles);
    notify(c.player, 'yellow', 'Schwarzgeld', 'Dein Inventar ist überladen – das Schwarzgeld steckt trotzdem in deiner Tasche.', 10);
  }
  const given = bundles * DIRTY_BUNDLE;
  logDirty(c.characterId, given, source);
  return given;
}

/** Bündel aus Tasche, dann Rucksack nehmen – nur wenn genug da ist (synchron, vor jedem await des Aufrufers) */
export function takeDirtyMoney(c: Character, bundles: number): boolean {
  if (!(bundles > 0)) return false;
  const main = c.inv.getItemAmount(DIRTY_MONEY_ITEM);
  const back = c.inv.getBackpackItemAmount(DIRTY_MONEY_ITEM);
  if (main + back < bundles) return false;
  const fromMain = Math.min(main, bundles);
  if (fromMain > 0) c.inv.takeItem(DIRTY_MONEY_ITEM, fromMain);
  if (bundles - fromMain > 0) c.inv.takeBackpackItem(DIRTY_MONEY_ITEM, bundles - fromMain);
  return true;
}

/**
 * Auszahlung einer Bestandsquelle: Bargeld wie bisher, außer die Quelle ist auf Schwarzgeld umgeschaltet. Dann volle
 * 100-$-Bündel als Schwarzgeld, der Rest unter 100 $ bar (kein Rundungsverlust/-gewinn). Klappt die Schwarzgeld-Ausgabe
 * nicht, wird alles bar gezahlt. Liefert, wie gezahlt wurde.
 */
export function payCrimeMoney(c: Character, source: DirtySource, amount: number, title: string): 'dirty' | 'cash' {
  if (!SOURCE[source].get()) {
    c.handTransaction(title, roundMoney(amount));
    return 'cash';
  }
  return payDirtyExact(c, amount, title).dirty > 0 ? 'dirty' : 'cash';
}

/**
 * Gesamtprüfung 13.12.2026: betragsgenaue Schwarzgeld-Auszahlung für alle Systeme, die einen beliebigen Betrag als
 * Schwarzgeld zahlen (Schmuggel, Einbruchsbeute, umgeschaltete Bestandsquellen). `giveDirtyMoney` rundet kaufmännisch auf
 * volle Bündel (10.050 $ → 10.100 $ = Geldvermehrung, 10.049 $ → 10.000 $ = Verlust); hier gehen nur volle 100-$-Bündel
 * als Schwarzgeld raus, der Rest unter 100 $ bar. Klappt die Schwarzgeld-Ausgabe nicht (Item fehlt, nicht geladen),
 * wird alles bar gezahlt – eine Belohnung geht nie verloren. Liefert die Aufteilung in $.
 */
export function payDirtyExact(c: Character, amount: number, title: string): { dirty: number; cash: number } {
  amount = roundMoney(amount);
  if (!(amount > 0)) return { dirty: 0, cash: 0 };
  const dirtyPart = Math.floor(amount / DIRTY_BUNDLE) * DIRTY_BUNDLE;
  if (dirtyPart > 0 && giveDirtyMoney(c, dirtyPart, title) === dirtyPart) {
    const rest = roundMoney(amount - dirtyPart);
    if (rest > 0) c.handTransaction(title, rest);
    return { dirty: dirtyPart, cash: rest };
  }
  c.handTransaction(title, amount);
  return { dirty: 0, cash: amount };
}
export const isDirtySource = (source: DirtySource): boolean => SOURCE[source].get();

/* ---------- Wäscher-Punkte ---------- */

export interface LaunderPoint {
  id: number;
  name: string;
  pos: Vec3;
  pedId: number | null;
}
const points = new Map<number, LaunderPoint>();
export const launderPoints = (): LaunderPoint[] => [...points.values()];

export async function loadLaunderingPoints(q: Queryable = db()): Promise<number> {
  const rows = await q.query('SELECT `id`, `name`, `x`, `y`, `z`, `ped_id` FROM `laundering_point` WHERE `active` = 1');
  points.clear();
  for (const r of rows) {
    const id = Number(r.id);
    points.set(id, { id, name: String(r.name ?? ''), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) }, pedId: r.ped_id == null ? null : Number(r.ped_id) });
  }
  return points.size;
}

const nearPoint = (p: IvPlayer): LaunderPoint | undefined => (p.dimension === 0 ? launderPoints().find((x) => p.distanceTo(x.pos) <= POINT_RANGE) : undefined);
const nearBank = (p: IvPlayer): boolean => p.dimension === 0 && BANK_POINTS.some((b) => p.distanceTo(b) <= BANK_RANGE);

/* ---------- Waschen ---------- */

type Place = { kind: 'npc'; point: LaunderPoint } | { kind: 'business'; businessId: number; name: string };

/** Ort und Berechtigung prüfen; liefert den Wasch-Weg oder den Grund */
async function resolvePlace(c: Character, q: Queryable): Promise<Place | string> {
  const p = c.player;
  const point = nearPoint(p);
  if (point) return { kind: 'npc', point };
  if (!nearBank(p)) return 'Hier kannst du kein Geld waschen. Geh zu einem Wäscher oder zum Businesskonto deiner Firma.';
  if (c.businessId <= 0) return 'Du bist in keiner Firma.';
  const [b] = await q.query('SELECT `name`, `launders` FROM `business` WHERE `id` = ? LIMIT 1', [c.businessId]);
  if (!b) return 'Deine Firma existiert nicht mehr.';
  if (Number(b.launders) !== 1) return 'Deine Firma ist nicht für Geldwäsche eingerichtet.';
  const m = await member(c.businessId, c.characterId);
  if (!m || !(m.owner || m.coOwner || m.bankPermission)) return 'Du brauchst Zugriff auf das Firmenkonto.';
  return { kind: 'business', businessId: c.businessId, name: String(b.name ?? '') };
}

/** Beginn des Kalendertags (Serverzeit) */
export function dayStart(now: number): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Gebühr und Auszahlung (kaufmännisch gerundet) */
export function launderSplit(amount: number, feePercent: number): { fee: number; clean: number } {
  const clean = roundMoney((amount * (100 - feePercent)) / 100);
  return { fee: roundMoney(amount - clean), clean };
}

async function usedToday(q: Queryable, column: 'character_id' | 'business_id', id: number, now: number): Promise<number> {
  const [r] = await q.query(`SELECT COALESCE(SUM(\`dirty_amount\`), 0) AS s FROM \`laundering_order\` WHERE \`${column}\` = ? AND \`created_at\` >= ?`, [id, dayStart(now)]);
  return Number(r?.s ?? 0);
}

const busyChars = new Set<number>();
const busyBusinesses = new Set<number>();
const money = (n: number) => `${Math.round(n).toLocaleString('de-DE')} $`;

function reportToFib(c: Character, amount: number, where: string): void {
  alertState('fib', { header: 'Verdachtsmeldung', text: `Verdacht auf Geldwäsche: ${c.firstname} ${c.lastname} hat ${where} ${money(amount)} Bargeld unklarer Herkunft eingebracht.`, seconds: 20 }); // ARMYPAT: FIB-Aufgabe, bei zu wenig FIB auch SAPD/Army
}

export interface LaunderResult {
  ok: boolean;
  text: string;
}
const fail = (text: string): LaunderResult => ({ ok: false, text });

/** /waschen <Betrag>: Schwarzgeld abgeben, Auftrag anlegen */
export async function startLaundering(c: Character, amount: number, now = Date.now(), random: () => number = Math.random, q: Queryable = db()): Promise<LaunderResult> {
  if (!Number.isInteger(amount) || amount <= 0 || amount % DIRTY_BUNDLE !== 0) return fail(`Gib einen Betrag in 100-$-Schritten an (z. B. /waschen 5000).`);
  if (amount < S.minAmount.get()) return fail(`Mindestens ${money(S.minAmount.get())} je Wäsche.`);
  if (c.dead || c.cuffed || c.policeCuffed) return fail('Das geht gerade nicht.');
  const bundles = amount / DIRTY_BUNDLE;
  if (dirtyMoneyOf(c) < amount) return fail(`Du hast nur ${money(dirtyMoneyOf(c))} Schwarzgeld bei dir.`);
  if (busyChars.has(c.characterId)) return fail('Einen Moment, deine letzte Wäsche wird noch bearbeitet.');
  busyChars.add(c.characterId);
  let lockedBusiness = 0;
  try {
    const place = await resolvePlace(c, q);
    if (typeof place === 'string') return fail(place);
    if (place.kind === 'business') {
      if (busyBusinesses.has(place.businessId)) return fail('Über deine Firma läuft gerade schon eine Buchung. Versuch es gleich noch einmal.');
      busyBusinesses.add(place.businessId);
      lockedBusiness = place.businessId;
    }
    const leftChar = S.limitCharacter.get() - (await usedToday(q, 'character_id', c.characterId, now));
    if (amount > leftChar) return fail(`Tageslimit erreicht: Du kannst heute noch ${money(Math.max(0, leftChar))} waschen.`);
    if (place.kind === 'business') {
      const leftBiz = S.limitBusiness.get() - (await usedToday(q, 'business_id', place.businessId, now));
      if (amount > leftBiz) return fail(`Tageslimit der Firma erreicht: Heute noch ${money(Math.max(0, leftBiz))} möglich.`);
    }
    // nach den awaits erneut prüfen und sofort abziehen (kein Doppelverbrauch)
    if (!takeDirtyMoney(c, bundles)) return fail('Du hast nicht mehr genug Schwarzgeld bei dir.');
    const business = place.kind === 'business';
    const { fee, clean } = launderSplit(amount, business ? S.feeBusiness.get() : S.feeNpc.get());
    const readyAt = new Date(now + (business ? durationBusiness() : durationNpc()));
    const reported = random() * 100 < (business ? S.reportBusiness.get() : S.reportNpc.get());
    try {
      await q.execute(
        'INSERT INTO `laundering_order` (`character_id`, `business_id`, `point_id`, `dirty_amount`, `fee_amount`, `clean_amount`, `ready_at`, `status`, `reported`, `created_at`) VALUES (?, ?, ?, ?, ?, ?, ?, \'pending\', ?, ?)',
        [c.characterId, business ? place.businessId : null, business ? null : place.point.id, amount, fee, clean, readyAt, reported ? 1 : 0, new Date(now)],
      );
    } catch (e) {
      log.error('Geldwäsche-Auftrag nicht gespeichert – Schwarzgeld zurück', e);
      c.inv.addItem(DIRTY_MONEY_ITEM, bundles);
      return fail('Das hat nicht geklappt. Dein Schwarzgeld hast du zurück.');
    }
    logDirty(c.characterId, -amount, business ? `Geldwäsche Firma ${place.businessId}` : `Geldwäsche Wäscher ${place.point.id}`);
    // ORGACT 14.12.2026: Wäsche über die Firma ins Protokoll der Unternehmensleitung (Wäscher-NPC gehört zu keiner Organisation)
    if (place.kind === 'business') logBusinessAction({ characterId: c.characterId, businessId: place.businessId }, 'laundering', `${money(amount)} → ${money(clean)} (Gebühr ${money(fee)})`);
    // HEAT2 (14.12.2026): Spur je gewaschenem Betrag (anteilig je 10.000 $), Ort = Wäscher bzw. Businesskonto-Punkt;
    // zusätzlich zur zufälligen Verdachtsmeldung ans FIB (unverändert)
    addHeatFor(c, heatPer(amount, 10_000, HEAT.launderingPer10k), business ? c.player.position : place.point.pos, 'laundering');
    if (reported) reportToFib(c, amount, business ? `über die Firma „${place.name}“` : `beim Wäscher „${place.point.name}“`);
    log.info(`Geldwäsche: Charakter ${c.characterId} ${amount} $ → ${clean} $ (${business ? `Firma ${place.businessId}` : `Wäscher ${place.point.id}`}${reported ? ', FIB gemeldet' : ''})`);
    const minutes = Math.max(1, Math.ceil((readyAt.getTime() - now) / 60_000));
    return {
      ok: true,
      text: business
        ? `${money(amount)} werden über „${place.name}“ gewaschen (Gebühr ${money(fee)}). In etwa ${minutes} min stehen ${money(clean)} auf dem Firmenkonto.`
        : `Der Wäscher nimmt ${money(amount)} (Gebühr ${money(fee)}). Hol dir ${money(clean)} in etwa ${minutes} min mit /waschen abholen bei einem Wäscher ab.`,
    };
  } finally {
    busyChars.delete(c.characterId);
    if (lockedBusiness) busyBusinesses.delete(lockedBusiness);
  }
}

/** /waschen abholen: fertige Bar-Aufträge an einem Wäscher oder Businesskonto-Punkt auszahlen */
export async function collectLaundering(c: Character, now = Date.now(), q: Pick<ReturnType<typeof db>, 'transaction'> = db()): Promise<LaunderResult> {
  const p = c.player;
  if (!nearPoint(p) && !nearBank(p)) return fail('Abholen kannst du bei einem Wäscher (oder am Businesskonto, wenn deine Firma aufgelöst wurde).');
  if (busyChars.has(c.characterId)) return fail('Einen Moment …');
  busyChars.add(c.characterId);
  try {
    const at = new Date(now);
    const result = await q.transaction(async (tx): Promise<{ clean: number; dirty: number }> => {
      const rows = await tx.query(
        "SELECT `id`, `dirty_amount`, `clean_amount` FROM `laundering_order` WHERE `character_id` = ? AND (`status` = 'ready' OR (`status` = 'pending' AND `business_id` IS NULL AND `ready_at` <= ?)) FOR UPDATE",
        [c.characterId, at],
      );
      if (rows.length === 0) return { clean: 0, dirty: 0 };
      const ids = rows.map((r) => Number(r.id));
      await tx.execute(`UPDATE \`laundering_order\` SET \`status\` = 'collected', \`done_at\` = ? WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`, [at, ...ids]);
      return { clean: roundMoney(rows.reduce((s, r) => s + Number(r.clean_amount), 0)), dirty: rows.reduce((s, r) => s + (Math.trunc(Number(r.dirty_amount)) || 0), 0) };
    });
    const sum = result.clean;
    if (sum <= 0) return fail('Für dich liegt noch nichts zum Abholen bereit.');
    c.handTransaction('Geldwäsche abgeholt', sum);
    // CRIMEX 13.12.2026: Erfolg „Geldwäsche“ – gewaschener Schwarzgeld-Betrag erst nach der Auszahlung
    trackAchievement(c, 'launderedAmount', result.dirty);
    return { ok: true, text: `Du hast ${money(sum)} sauberes Geld abgeholt.` };
  } finally {
    busyChars.delete(c.characterId);
  }
}

const onlineCharacter = (characterId: number) => [...characters.values()].find((x) => x.characterId === characterId && x.loaded && isConnected(x.player));

/** Fällige Aufträge: Firma → Gutschrift aufs Firmenkonto, NPC → abholbereit. Alle 30 s. */
export async function processLaunderingOrders(now = Date.now(), q: Queryable = db()): Promise<number> {
  const at = new Date(now);
  const rows = await q.query("SELECT `id`, `character_id`, `business_id`, `dirty_amount`, `clean_amount` FROM `laundering_order` WHERE `status` = 'pending' AND `ready_at` <= ? ORDER BY `id` LIMIT 100", [at]);
  let done = 0;
  for (const r of rows) {
    const id = Number(r.id);
    const owner = onlineCharacter(Number(r.character_id));
    const clean = Number(r.clean_amount);
    if (r.business_id == null) {
      const res = await q.execute("UPDATE `laundering_order` SET `status` = 'ready' WHERE `id` = ? AND `status` = 'pending'", [id]);
      if (res.affectedRows === 0) continue;
      done++;
      if (owner) notify(owner.player, 'green', 'Geldwäsche', `Deine Wäsche ist fertig: ${money(clean)} liegen beim Wäscher bereit (/waschen abholen).`, 15);
      continue;
    }
    const businessId = Number(r.business_id);
    const res = await q.execute("UPDATE `laundering_order` SET `status` = 'credited', `done_at` = ? WHERE `id` = ? AND `status` = 'pending'", [at, id]);
    if (res.affectedRows === 0) continue;
    let booked: boolean;
    try {
      booked = await businessBankTransaction(businessId, 'Bareinnahmen', clean, Number(r.character_id));
    } catch (e) {
      log.error(`Geldwäsche-Auftrag ${id}: Gutschrift fehlgeschlagen – nächster Versuch`, e);
      await q.execute("UPDATE `laundering_order` SET `status` = 'pending', `done_at` = NULL WHERE `id` = ? AND `status` = 'credited'", [id]);
      continue;
    }
    done++;
    if (booked) {
      // CRIMEX 13.12.2026: Erfolg „Geldwäsche“ erst nach erfolgreicher Gutschrift (Empfänger ggf. offline)
      void trackAchievementById(Number(r.character_id), 'launderedAmount', Math.trunc(Number(r.dirty_amount)) || 0);
      if (owner) notify(owner.player, 'green', 'Geldwäsche', `Die Wäsche ist abgeschlossen: ${money(clean)} sind auf dem Firmenkonto.`, 15);
    } else {
      // Firma inzwischen aufgelöst → Bar-Abholung statt Verlust
      await q.execute("UPDATE `laundering_order` SET `status` = 'ready', `done_at` = NULL WHERE `id` = ?", [id]);
      if (owner) notify(owner.player, 'yellow', 'Geldwäsche', `Deine Firma gibt es nicht mehr – hol dir ${money(clean)} bei einem Wäscher ab (/waschen abholen).`, 15);
    }
  }
  return done;
}

/** /waschen ohne Betrag: Status */
export async function launderingStatus(c: Character, now = Date.now(), q: Queryable = db()): Promise<string[]> {
  const rows = await q.query("SELECT `id`, `business_id`, `clean_amount`, `ready_at`, `status` FROM `laundering_order` WHERE `character_id` = ? AND `status` IN ('pending', 'ready') ORDER BY `id`", [c.characterId]);
  const used = await usedToday(q, 'character_id', c.characterId, now);
  const lines = [
    `Schwarzgeld bei dir: ${money(dirtyMoneyOf(c))}. Heute noch waschbar: ${money(Math.max(0, S.limitCharacter.get() - used))}. Gebühr Firma ${S.feeBusiness.get()} %, Wäscher ${S.feeNpc.get()} %.`,
  ];
  for (const r of rows) {
    const ready = r.status === 'ready' || new Date(r.ready_at as string | Date).getTime() <= now;
    const where = r.business_id == null || r.status === 'ready' ? 'Abholung beim Wäscher' : 'Firmenkonto';
    const mins = Math.max(1, Math.ceil((new Date(r.ready_at as string | Date).getTime() - now) / 60_000));
    lines.push(`Auftrag ${String(r.id)}: ${money(Number(r.clean_amount))} – ${where}, ${ready ? 'fertig' : `noch ca. ${mins} min`}`);
  }
  return lines;
}

/* ---------- Admin ---------- */

async function addPoint(p: IvPlayer, name: string, characterId: number): Promise<LaunderPoint> {
  const pos = p.position;
  const pedRes = await db().execute('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`, `description`, `disabled`) VALUES (?, ?, ?, ?, ?, ?, 0)', [pos.x, pos.y, pos.z, p.heading, PED_MODEL, `Geldwäscher: ${name}`]);
  const pedId = Number(pedRes.insertId);
  const r = await db().execute('INSERT INTO `laundering_point` (`name`, `x`, `y`, `z`, `ped_id`, `active`, `created_by`) VALUES (?, ?, ?, ?, ?, 1, ?)', [name, pos.x, pos.y, pos.z, pedId, characterId]);
  const point = { id: Number(r.insertId), name, pos, pedId };
  points.set(point.id, point);
  await reloadPeds(db());
  return point;
}

async function removePoint(id: number): Promise<boolean> {
  const point = points.get(id);
  if (!point) return false;
  await db().execute('UPDATE `laundering_point` SET `active` = 0 WHERE `id` = ?', [id]);
  if (point.pedId) await db().execute('UPDATE `ped` SET `disabled` = 1 WHERE `id` = ?', [point.pedId]);
  points.delete(id);
  await reloadPeds(db());
  return true;
}

export function registerLaundering(): void {
  every('launderingOrders', PROCESS_MS, async () => {
    await processLaunderingOrders().catch((e: unknown) => log.error('Geldwäsche-Aufträge nicht verarbeitet', e));
  });

  // /waschen [Betrag | abholen]
  command('/waschen', async ({ p, c, check }) => {
    const say = (r: LaunderResult) => notify(p, r.ok ? 'green' : 'red', 'Geldwäsche', r.text, 15);
    try {
      const arg = check[1] ?? '';
      if (arg === '') {
        for (const line of await launderingStatus(c)) notify(p, 'white', 'Geldwäsche', line, 20);
        return;
      }
      if (arg === 'abholen') return say(await collectLaundering(c));
      const amount = tryInt(arg);
      if (amount === null) return say(fail('/waschen <Betrag> | /waschen abholen | /waschen'));
      say(await startLaundering(c, amount));
    } catch (e) {
      log.error('/waschen', e);
      say(fail('Das hat gerade nicht geklappt.'));
    }
  });

  // /waschadmin firma <ID> an|aus | firma list | punkt add <Name> | punkt remove <ID> | punkt list
  command('/waschadmin', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', 'Geldwäsche', t, 15);
    const [, area = '', action = ''] = check;
    try {
      if (area === 'firma' && action === 'list') {
        const rows = await db().query('SELECT `id`, `name` FROM `business` WHERE `launders` = 1 ORDER BY `id`');
        return say(true, rows.length ? rows.map((r) => `${String(r.id)}: ${String(r.name)}`).join(' · ') : 'Keine Firma wäscht.');
      }
      if (area === 'firma') {
        const id = tryInt(check[2]);
        const mode = check[3] ?? '';
        if (id === null || (mode !== 'an' && mode !== 'aus')) return say(false, '/waschadmin firma <Firmen-ID> an|aus | /waschadmin firma list');
        const res = await db().execute('UPDATE `business` SET `launders` = ? WHERE `id` = ?', [mode === 'an' ? 1 : 0, id]);
        if (res.affectedRows === 0) return say(false, `Es gibt keine Firma ${id}.`);
        logAdmin(p, 'Geldwäsche', `${rpLabel(c)} hat Firma ${id} als „wäscht“ ${mode === 'an' ? 'gekennzeichnet' : 'entfernt'}`);
        return say(true, `Firma ${id}: Geldwäsche ${mode}.`);
      }
      if (area === 'punkt' && action === 'add') {
        if (p.dimension !== 0) return say(false, 'Nur in der normalen Welt (Dimension 0).');
        const name = joinFrom(words, 3).replace(/[<>]/g, '').trim().slice(0, 40);
        if (!name) return say(false, '/waschadmin punkt add <Name>');
        const point = await addPoint(p, name, c.characterId);
        logAdmin(p, 'Geldwäsche', `${rpLabel(c)} hat Wäscher-Punkt ${point.id} „${name}“ gesetzt`);
        return say(true, `Wäscher ${point.id} „${name}“ an deinem Standort gesetzt.`);
      }
      if (area === 'punkt' && action === 'remove') {
        const id = tryInt(check[3]);
        if (id === null || !(await removePoint(id))) return say(false, '/waschadmin punkt remove <ID> (siehe list)');
        logAdmin(p, 'Geldwäsche', `${rpLabel(c)} hat Wäscher-Punkt ${id} entfernt`);
        return say(true, `Wäscher ${id} entfernt.`);
      }
      if (area === 'punkt' && action === 'list') {
        const list = launderPoints();
        return say(true, list.length ? list.map((x) => `${x.id}: ${x.name} (${Math.round(x.pos.x)}/${Math.round(x.pos.y)})`).join(' · ') : 'Noch kein Wäscher gesetzt.');
      }
      say(false, '/waschadmin firma <ID> an|aus | firma list | punkt add <Name> | punkt remove <ID> | punkt list');
    } catch (e) {
      log.error('/waschadmin', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function resetLaundering(): void {
  points.clear();
  busyChars.clear();
  busyBusinesses.clear();
}
/** Für Tests */
export function setLaunderPoints(list: LaunderPoint[]): void {
  points.clear();
  for (const x of list) points.set(x.id, x);
}
