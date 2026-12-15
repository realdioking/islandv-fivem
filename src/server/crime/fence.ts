import { logAdmin } from '../admin/log';
import { defineSettingTool } from '../admin/settings-tools';
import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { SECONDS_MS, tunedSetting } from '../core/tuning';
import { addBlip, removeWorldItem } from '../core/world-entities';
import { applyBankCredits, creditBankInTx, loadedCharacterById } from '../economy/bank-credit';
import { dayStart, DIRTY_BUNDLE, DIRTY_MONEY_ITEM, payDirtyMoney } from '../economy/laundering';
import { BAG_TABLES } from '../inventory/bag';
import { itemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { onPressE } from '../keypress/press-e';
import { reloadPeds } from '../world/places';
import { isBadFraction } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { ITEM_GOLD, ITEM_LUXURY_WATCH, ITEM_NECKLACE, ITEM_PAPERS, ITEM_RING, ITEM_WATCH } from './valuables';
import { fenceClosedText, fencePoliceHint, onFenceSale } from './fence-heat'; // HEAT2 (14.12.2026)

/**
 * CRIMEX (13.12.2026, Betreiberwunsch) – Hehler „für alle“. Spezifikation docs/specs/CRIMEX-wertsachen-hehler.md.
 *
 * Die vorhandenen Hehler (fraction/drug-dealer.ts, Dealer 7 Goldhandel / Dealer 8 Papierhandel) bedienen nur Gangs
 * (Fraktion 11–30). Dieser NPC-Hehler kauft auch von Zivilisten und allen Bad-Fraktionen: Schmuck und Uhren
 * (Items 720–723) sowie Goldbarren (71) und Wertpapiere (72) – zu festen, etwas schlechteren Preisen als die
 * Gang-Hehler (Einstellungen fence.price*). Staatsfraktionen (und übrige Fraktionen 1–10) nie im Dienst; außer Dienst
 * nur, wenn fence.allowServiceOffDuty an ist (Standard aus).
 *
 * Muster wie beim Gang-Hehler: E am NPC → NativeUI-Menü mit Serverpreisen → Auswahl (Event je Item, ohne Argumente)
 * → Verkauf mit Fortschrittsbalken (Dauer je Stück, E bricht ab) → Auszahlung. Auszahlung über payDirtyMoney
 * (economy/laundering.ts): volle 100-$-Bündel als Schwarzgeld, Rest bar.
 *
 * Standorte setzt das Team mit /hehleradmin (wie /waschadmin punkt add) – gespeichert in fence_point (V080) mit Ped
 * in `ped`. Kein Kartenblip (Geheimtipp), per Einstellung fence.showBlip zuschaltbar.
 *
 * Sicherheit: Der Client wählt nur das Item. Standort (Entfernung, Dimension), Zugang, Besitz, Preis und Tageslimit
 * prüft der Server beim Öffnen, beim Start und erneut beim Abschluss. Items werden nach dem letzten await synchron
 * entnommen, erst dann gebucht (fence_sale); scheitert die Buchung, bekommt der Spieler die Items zurück und kein
 * Geld. Doppelklick/Race: Sperre je Charakter (busy) und c.itemUse; Ratenlimit über onClient (cost).
 */
const log = createLogger('fence');
const HEADER = 'Hehler';
const CATEGORY = 'Hehler';
export const FENCE_RANGE = 2;
const PED_MODEL = 'g_m_m_armlieut_01'; // gleich FENCE_PED_MODEL (migrations/v102-crime-positions.ts)
const BLIP_SPRITE = 500;
const BLIP_COLOR = 5;

/* ---------- Einstellungen (/settings, Kategorie „Hehler“) ---------- */
const price = (key: string, label: string, def: number) =>
  defineSetting({ key, label, category: CATEGORY, type: 'int', default: def, min: 0, max: 1_000_000, hint: '$ je Stück; 0 = kauft er nicht' });
export const FS = {
  dailyLimit: defineSetting({ key: 'fence.dailyLimit', label: 'Tageslimit je Charakter ($ Auszahlung)', category: CATEGORY, type: 'int', default: 25_000, min: 0, max: 100_000_000, hint: '0 = kauft gar nichts an' }),
  allowServiceOffDuty: defineSetting({
    key: 'fence.allowServiceOffDuty',
    label: 'Mitglieder von Staats-/Dienstfraktionen außer Dienst dürfen verkaufen',
    category: CATEGORY,
    type: 'bool',
    default: false,
    hint: 'im Dienst nie',
  }),
  showBlip: defineSetting({ key: 'fence.showBlip', label: 'Hehler auf der Karte anzeigen', category: CATEGORY, type: 'bool', default: false, hint: 'aus = Geheimtipp' }),
};
const sellMsPerItem = tunedSetting('fence.sellTime', 'Hehler: Verkaufsdauer je Stück (ms)', CATEGORY, SECONDS_MS, 2_000, 500, { min: 0, max: 60 });

/** Ankaufliste: Item → Preis-Einstellung (Reihenfolge = Menü). Standardpreise ≈ 75 % des Gang-Hehler-Mittelwerts. */
export const FENCE_ITEMS: readonly { itemId: number; price: { get(): number } }[] = [
  { itemId: ITEM_NECKLACE, price: price('fence.priceNecklace', 'Ankauf Halskette ($)', 800) },
  { itemId: ITEM_RING, price: price('fence.priceRing', 'Ankauf Ring ($)', 550) },
  { itemId: ITEM_WATCH, price: price('fence.priceWatch', 'Ankauf Armbanduhr ($)', 650) },
  { itemId: ITEM_LUXURY_WATCH, price: price('fence.priceLuxuryWatch', 'Ankauf Luxusuhr ($)', 2_500) },
  { itemId: ITEM_GOLD, price: price('fence.priceGold', 'Ankauf Goldbarren ($)', 6_000) },
  { itemId: ITEM_PAPERS, price: price('fence.pricePapers', 'Ankauf Wertpapiere ($)', 6_800) },
];
export const fencePrice = (itemId: number): number => roundMoney(FENCE_ITEMS.find((x) => x.itemId === itemId)?.price.get() ?? 0);

const R = defineRights('Hehler', {
  manage: { key: 'fence.manage', label: '/hehleradmin – Standorte des Hehlers „für alle“ setzen/entfernen', minRank: 6 },
});

/* ---------- Standorte ---------- */
export interface FencePoint {
  id: number;
  name: string;
  pos: Vec3;
  heading: number;
  pedId: number | null;
}
const points = new Map<number, FencePoint>();
const blips = new Map<number, number>();
export const fencePoints = (): FencePoint[] => [...points.values()];

function syncBlips(): void {
  const show = FS.showBlip.get();
  for (const [id, blip] of blips) {
    if (show && points.has(id)) continue;
    removeWorldItem(blip);
    blips.delete(id);
  }
  if (!show) return;
  for (const pt of points.values()) if (!blips.has(pt.id)) blips.set(pt.id, addBlip(BLIP_SPRITE, pt.pos, 0.8, BLIP_COLOR, 'Hehler', 255, true));
}

/** Standorte laden (nach den Migrationen, main.ts neben loadLaunderingPoints) */
export async function loadFencePoints(q: Queryable = db()): Promise<number> {
  const rows = await q.query('SELECT `id`, `name`, `x`, `y`, `z`, `heading`, `ped_id` FROM `fence_point` WHERE `active` = 1');
  points.clear();
  for (const r of rows) {
    const id = Number(r.id);
    points.set(id, { id, name: String(r.name ?? ''), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) }, heading: Number(r.heading) || 0, pedId: r.ped_id == null ? null : Number(r.ped_id) });
  }
  syncBlips();
  return points.size;
}

/** Hehler in Reichweite (Dimension 0) */
export const fenceAt = (p: IvPlayer): FencePoint | undefined => (p.dimension === 0 ? fencePoints().find((x) => p.distanceTo(x.pos) <= FENCE_RANGE) : undefined);

/* ---------- Regeln ---------- */

/** Fehlertext oder null: Zivilisten und Bad-Fraktionen immer; übrige Fraktionen nie im Dienst, außer Dienst per Einstellung */
export function fenceAccessError(c: Character): string | null {
  if (c.dead || c.cuffed || c.policeCuffed) return 'Das geht gerade nicht.';
  if (c.fractionId === 0 || isBadFraction(c.fractionId)) return null;
  if (c.duty) return 'Ich kenne dich nicht. Verschwinde.';
  if (!FS.allowServiceOffDuty.get()) return 'Mit Leuten wie dir mache ich keine Geschäfte.';
  return null;
}

const owned = (c: Character, itemId: number) => c.inv.getItemAmount(itemId) + c.inv.getBackpackItemAmount(itemId);
const money = (n: number) => `${Math.round(n).toLocaleString('de-DE')} $`;
const itemName = (id: number) => itemDef(id)?.name ?? `Item ${id}`;

/** Heute bereits ausgezahlt (Kalendertag, Serverzeit) */
export async function fenceUsedToday(characterId: number, now = Date.now(), q: Queryable = db()): Promise<number> {
  const [r] = await q.query('SELECT COALESCE(SUM(`payout`), 0) AS s FROM `fence_sale` WHERE `character_id` = ? AND `created_at` >= ?', [characterId, dayStart(now)]);
  return Number(r?.s ?? 0);
}

/** Wie viele Stück passen noch ins Tageslimit */
export const piecesWithinLimit = (wanted: number, unitPrice: number, left: number): number => (unitPrice > 0 ? Math.max(0, Math.min(wanted, Math.floor(left / unitPrice))) : 0);

export interface FenceResult {
  ok: boolean;
  text: string;
}
const fail = (text: string): FenceResult => ({ ok: false, text });

/** laufende Verkäufe: Charakter-ID → Task (E bricht über press_eWeste ab) */
const busy = new Map<number, number>();
export const fenceBusy = (characterId: number): boolean => busy.has(characterId);

/** gemeinsame Prüfung (Start und Abschluss); liefert Stückzahl/Preis oder Grund */
async function checkSale(c: Character, itemId: number, now: number, q: Queryable): Promise<{ point: FencePoint; pieces: number; unit: number } | string> {
  const denied = fenceAccessError(c);
  if (denied) return denied;
  const point = fenceAt(c.player);
  if (!point) return 'Komm näher, ich schreie hier nicht rum.';
  const closed = fenceClosedText(point.id, now); // HEAT2: Standort hochgenommen bzw. Hehler umgezogen
  if (closed) return closed;
  const unit = fencePrice(itemId);
  if (unit <= 0 || !itemDef(itemId)) return 'Das kaufe ich nicht.';
  const have = owned(c, itemId);
  if (have <= 0) return 'Du hast nichts für mich.';
  const left = FS.dailyLimit.get() - (await fenceUsedToday(c.characterId, now, q));
  const pieces = piecesWithinLimit(have, unit, left);
  if (pieces <= 0) return `Für heute ist genug – ich nehme dir heute höchstens noch Ware für ${money(Math.max(0, left))} ab.`;
  return { point, pieces, unit };
}

/** Items aus Tasche, dann Rucksack nehmen; liefert die Aufteilung (für die Rückgabe bei Fehlern) */
function takeItems(c: Character, itemId: number, pieces: number): { main: number; back: number } | null {
  const main = c.inv.getItemAmount(itemId);
  const back = c.inv.getBackpackItemAmount(itemId);
  if (main + back < pieces) return null;
  const fromMain = Math.min(main, pieces);
  if (fromMain > 0) c.inv.takeItem(itemId, fromMain);
  if (pieces - fromMain > 0) c.inv.takeBackpackItem(itemId, pieces - fromMain);
  return { main: fromMain, back: pieces - fromMain };
}

/* Gesamtprüfung 13.12.2026: Abschlüsse über den Disconnect hinweg absichern.
 * Vorher: Items synchron entnommen, dann await INSERT, dann payDirtyMoney – der playerLeaving-Hook wartete nicht.
 * Trennte der Spieler während des INSERT, konnte der Charakter schon gespeichert/ausgetragen sein: Ware weg, Geld an
 * einen entladenen Charakter (verloren). Jetzt (Muster economy/payday.ts):
 * - laufende Abschlüsse je Charakter werden gemerkt; der playerLeaving-Hook wartet darauf (die Verlassen-Abwicklung
 *   speichert erst nach den Hooks, character/lifecycle.ts) – Ware weg und Geld da landen im selben Speicherstand.
 * - ab dem Hook (`leavingChars`) bzw. bei nicht mehr aktivem Charakter beginnt kein neuer Abschluss mehr (Prüfung
 *   synchron unmittelbar vor der Entnahme, also nach dem letzten await).
 * - Rückfallebene, falls der Charakter nach dem INSERT trotzdem nicht mehr der aktive ist (z. B. Speicherschleife beim
 *   Restart ohne Hook): Gutschrift per DB in einer Transaktion zusammen mit der Aufteilung in `fence_sale`
 *   (economy/bank-credit.ts, online wie offline korrekt). Ware „zurück“ ginge nicht sicher – für entladene Charaktere
 *   gibt es keine Item-Buchung in der DB, eine Rückgabe im Speicher wäre ebenso verloren. */
const settling = new Map<number, Set<Promise<FenceResult>>>();
const leavingChars = new WeakSet<Character>();
/** Charakter ist (noch) der geladene des Accounts und online */
const stillActive = (c: Character): boolean => c.online && characters.get(c.accountId) === c;

/** Laufende Abschlüsse eines Charakters abwarten (playerLeaving) */
export async function fenceSettled(characterId: number): Promise<void> {
  const jobs = settling.get(characterId);
  if (jobs) await Promise.allSettled([...jobs]);
}

/** playerLeaving (Gesamtprüfung 13.12.2026): keine neuen Abschlüsse, laufende abwarten, Sperre lösen */
export async function fenceLeaving(c: Character): Promise<void> {
  leavingChars.add(c);
  await fenceSettled(c.characterId);
  busy.delete(c.characterId);
}

/**
 * Abschluss eines Verkaufs (nach dem Fortschrittsbalken): erneut prüfen, Items entnehmen, Verkauf buchen, auszahlen.
 * Die Items werden nach dem letzten await synchron entnommen; scheitert die Buchung, kommen sie zurück (kein Geld).
 */
export function settleFenceSale(c: Character, itemId: number, maxPieces: number, now = Date.now(), q: Queryable = db()): Promise<FenceResult> {
  const id = c.characterId;
  const job = settleFenceSaleNow(c, itemId, maxPieces, now, q);
  let set = settling.get(id);
  if (!set) settling.set(id, (set = new Set()));
  set.add(job);
  const done = () => {
    const s = settling.get(id);
    if (!s) return;
    s.delete(job);
    if (s.size === 0) settling.delete(id);
  };
  job.then(done, done);
  return job;
}

async function settleFenceSaleNow(c: Character, itemId: number, maxPieces: number, now: number, q: Queryable): Promise<FenceResult> {
  const check = await checkSale(c, itemId, now, q);
  if (typeof check === 'string') return fail(check);
  // Gesamtprüfung 13.12.2026: kein Abschluss mehr, sobald der Spieler den Server verlässt (synchron vor der Entnahme)
  if (leavingChars.has(c) || !stillActive(c)) return fail('Das geht gerade nicht.');
  const pieces = Math.min(check.pieces, Math.max(0, Math.trunc(maxPieces)));
  if (pieces <= 0) return fail('Du hast nichts für mich.');
  const taken = takeItems(c, itemId, pieces);
  if (!taken) return fail('Du hast nichts für mich.');
  const payout = roundMoney(check.unit * pieces);
  let saleId = 0;
  try {
    const res = await q.execute('INSERT INTO `fence_sale` (`character_id`, `point_id`, `item_id`, `amount`, `payout`, `created_at`) VALUES (?, ?, ?, ?, ?, ?)', [
      c.characterId,
      check.point.id,
      itemId,
      pieces,
      payout,
      new Date(now),
    ]);
    saleId = Number(res.insertId);
  } catch (e) {
    log.error(`Hehler-Verkauf Charakter ${c.characterId} nicht gebucht – Ware zurück`, e);
    if (taken.main > 0) c.inv.addItem(itemId, taken.main);
    if (taken.back > 0) c.inv.addBackpackItem(itemId, taken.back);
    return fail('Das hat nicht geklappt. Deine Ware hast du zurück.');
  }
  onFenceSale(c, payout, check.point, now); // HEAT2: Heat für Verkäufer und Standort – nur gebuchte Verkäufe
  if (!stillActive(c)) return creditUnloaded(c, itemId, pieces, payout, saleId);
  const paid = payDirtyMoney(c, payout, `Hehler: ${pieces}x ${itemName(itemId)}`);
  if (saleId > 0) {
    q.execute('UPDATE `fence_sale` SET `dirty` = ?, `cash` = ? WHERE `id` = ?', [paid.dirty, paid.cash, saleId]).catch((e: unknown) => log.error(`Hehler-Verkauf ${saleId}: Aufteilung nicht gespeichert`, e));
  }
  log.info(`Hehler ${check.point.id}: Charakter ${c.characterId} verkauft ${pieces}x ${itemId} für ${payout} $ (${paid.dirty} $ Schwarzgeld, ${paid.cash} $ bar)`);
  const parts = [paid.dirty > 0 ? `${money(paid.dirty)} Schwarzgeld` : '', paid.cash > 0 ? `${money(paid.cash)} bar` : ''].filter((x) => x !== '');
  const rest = owned(c, itemId);
  return { ok: true, text: `${pieces}× ${itemName(itemId)} verkauft – du bekommst ${parts.join(' und ') || '0 $'}.${rest > 0 ? ` (${rest} Stück behältst du – Tageslimit)` : ''}` };
}

/**
 * Gesamtprüfung 13.12.2026: Rückfallebene – Charakter nach dem INSERT nicht mehr geladen.
 *
 * ECO2 14.12.2026: Auszahlung jetzt wie im Normalfall als Schwarzgeld (vorher komplett als sauberes Bankgeld – der Weg
 * über den Hehler wurde so zur Geldwäsche). Schwarzgeld ist das Item 710 (economy/laundering.ts) in der Tasche; die
 * Tabelle character_inventory hat einen eindeutigen Schlüssel (character_id, item_ID) – die volle 100-$-Bündel werden
 * per DB gutgeschrieben (INSERT … ON DUPLICATE KEY UPDATE amount = amount + n), der Rest unter 100 $ wie bisher aufs
 * Bankkonto (creditBankInTx). Alles in einer Transaktion mit der Aufteilung in fence_sale und log_dirty_money.
 * Vorher werden offene Inventar-Schreibvorgänge der alten Instanz abgewartet (sonst überschriebe ein später absoluter
 * Upsert die Gutschrift). Ist der Charakter inzwischen wieder geladen (neue Instanz), geht die Auszahlung normal an ihn.
 * Fehlt Item 710 im Katalog (V071 nicht angewendet), alles aufs Bankkonto wie bisher. Schlägt die Buchung fehl, steht
 * der Verkauf mit Betrag im Log (Erstattung durch das Team).
 */
async function creditUnloaded(c: Character, itemId: number, pieces: number, payout: number, saleId: number): Promise<FenceResult> {
  const text = `Hehler: ${pieces}x ${itemName(itemId)}`;
  const again = loadedCharacterById(c.characterId);
  if (again && again !== c && stillActive(again)) {
    const paid = payDirtyMoney(again, payout, text);
    if (saleId > 0) await db().execute('UPDATE `fence_sale` SET `dirty` = ?, `cash` = ? WHERE `id` = ?', [paid.dirty, paid.cash, saleId]).catch((e: unknown) => log.error(`Hehler-Verkauf ${saleId}: Aufteilung nicht gespeichert`, e));
    log.warn(`Hehler-Verkauf ${saleId}: Charakter ${c.characterId} neu geladen – Auszahlung an die neue Instanz`, { characterId: c.characterId });
    return { ok: true, text: `${pieces}× ${itemName(itemId)} verkauft.` };
  }
  await c.inv.flush().catch((e: unknown) => log.error(`Hehler-Verkauf ${saleId}: Inventar der alten Instanz nicht geschrieben`, e));
  const dirty = itemDef(DIRTY_MONEY_ITEM) ? Math.floor(payout / DIRTY_BUNDLE) * DIRTY_BUNDLE : 0;
  const rest = roundMoney(payout - dirty);
  const inv = BAG_TABLES.character;
  try {
    const credit = await db().transaction(async (tx) => {
      if (dirty > 0) {
        await tx.execute(
          `INSERT INTO \`${inv.table}\` (\`${inv.owner}\`, \`${inv.item}\`, \`amount\`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE \`amount\` = \`amount\` + VALUES(\`amount\`)`,
          [c.characterId, DIRTY_MONEY_ITEM, dirty / DIRTY_BUNDLE],
        );
        await tx.execute('INSERT INTO `log_dirty_money` (`character_id`, `amount`, `source`) VALUES (?, ?, ?)', [c.characterId, dirty, text.slice(0, 64)]);
      }
      const cr = rest > 0 ? await creditBankInTx(tx, c.characterId, rest, text) : null;
      if (rest > 0 && !cr) throw new Error('Charakter nicht gefunden');
      if (saleId > 0) await tx.execute('UPDATE `fence_sale` SET `dirty` = ?, `cash` = ? WHERE `id` = ?', [dirty, rest, saleId]);
      return cr;
    });
    applyBankCredits([credit]);
    if (loadedCharacterById(c.characterId)) log.warn(`Hehler-Verkauf ${saleId}: Charakter ${c.characterId} hat sich während der Gutschrift eingeloggt – Schwarzgeld ${dirty} $ in der DB gebucht, bitte Inventar prüfen`, { characterId: c.characterId });
    log.warn(`Hehler-Verkauf ${saleId}: Charakter ${c.characterId} während des Abschlusses entladen – ${dirty} $ Schwarzgeld ins Inventar, ${rest} $ aufs Bankkonto (per DB)`, { characterId: c.characterId });
  } catch (e) {
    log.error(`Hehler-Verkauf ${saleId}: Charakter ${c.characterId} entladen und Gutschrift ${payout} $ fehlgeschlagen – bitte erstatten`, e, { characterId: c.characterId });
  }
  const parts = [dirty > 0 ? `${money(dirty)} Schwarzgeld` : '', rest > 0 ? `${money(rest)} aufs Bankkonto` : ''].filter((x) => x !== '');
  return { ok: true, text: `${pieces}× ${itemName(itemId)} verkauft – ${parts.join(' und ')}.` };
}

function finish(c: Character): void {
  c.itemUse = false;
  stopAnimation(c);
  c.player.triggerEvent('progress_visible', false);
}

/** Auswahl im Menü: prüfen, Fortschrittsbalken starten, danach settleFenceSale */
export async function startFenceSale(c: Character, itemId: number, now = Date.now(), q: Queryable = db()): Promise<FenceResult | null> {
  if (busy.has(c.characterId)) return fail('Einen Moment, wir sind noch beim letzten Geschäft.');
  if (c.itemUse) return fail('Du bist noch beschäftigt.');
  busy.set(c.characterId, -1); // vor dem ersten await (Doppelklick)
  let started = false;
  try {
    const check = await checkSale(c, itemId, now, q);
    if (typeof check === 'string') return fail(check);
    if (!canStartUse(c)) return null;
    const pieces = check.pieces;
    startTimedUse(c, 0, {
      dict: 'mp_common',
      anim: 'givetake1_a',
      ms: Math.max(500, pieces * sellMsPerItem()),
      done: async () => {
        finish(c);
        try {
          const r = await settleFenceSale(c, itemId, pieces);
          notify(c.player, r.ok ? 'green' : 'red', HEADER, r.text, 12);
        } catch (e) {
          log.error('Hehler-Verkauf', e);
          notify(c.player, 'red', HEADER, 'Das hat gerade nicht geklappt.');
        } finally {
          busy.delete(c.characterId);
        }
      },
      onCancel: () => {
        busy.delete(c.characterId);
        finish(c);
        notify(c.player, 'yellow', HEADER, 'Verkauf abgebrochen.');
      },
    });
    busy.set(c.characterId, c.task);
    started = true;
    return { ok: true, text: `Ich sehe mir ${pieces}× ${itemName(itemId)} an … (${money(check.unit)} je Stück, E bricht ab)` };
  } finally {
    if (!started) busy.delete(c.characterId);
  }
}

/** Menüdaten (NativeUI wie beim Gang-Hehler) */
export function fenceMenu(c: Character, leftToday: number) {
  const options: { id: number; title: string; description: string; function: string }[] = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  let i = 1;
  for (const x of FENCE_ITEMS) {
    const unit = fencePrice(x.itemId);
    if (unit <= 0 || !itemDef(x.itemId)) continue;
    options.push({ id: i++, title: `${itemName(x.itemId)} verkaufen`, description: `${money(unit)} je Stück · du hast ${owned(c, x.itemId)}`, function: `fence_sell_${x.itemId}` });
  }
  options.push({ id: i, title: 'Tageslimit', description: `Heute nehme ich dir noch Ware für ${money(Math.max(0, leftToday))} ab.`, function: 'nativeUI_close' });
  return { windowTitle: 'Hehler', options };
}

/** E am Hehler: Menü öffnen (bzw. während eines Verkaufs nur den Abbruch zulassen) */
export async function pressEFence(p: IvPlayer, c: Character): Promise<boolean> {
  if (busy.has(c.characterId)) return !!fenceAt(p) || c.itemUse; // E bricht den laufenden Verkauf ab (press_eWeste), kein neues Menü
  const point = fenceAt(p);
  if (!point) return false;
  // HEAT2: geschlossener Standort; Hinweis „F10 hochnehmen“ für Beamte im Dienst bei aktivem Tipp
  const closed = fenceClosedText(point.id);
  if (closed) {
    notify(p, 'red', HEADER, closed);
    return true;
  }
  const hint = fencePoliceHint(c, point.id);
  if (hint) notify(p, 'yellow', 'Zugriff', hint);
  const denied = fenceAccessError(c);
  if (denied) {
    notify(p, 'red', HEADER, denied);
    return true;
  }
  const left = FS.dailyLimit.get() - (await fenceUsedToday(c.characterId));
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify(fenceMenu(c, left)));
  p.triggerEvent('chat_disable');
  return true;
}

/* ---------- Admin ---------- */

async function addPoint(p: IvPlayer, name: string, characterId: number): Promise<FencePoint> {
  const pos = p.position;
  const heading = p.heading;
  const pedRes = await db().execute('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`, `description`, `disabled`) VALUES (?, ?, ?, ?, ?, ?, 0)', [pos.x, pos.y, pos.z, heading, PED_MODEL, `Hehler: ${name}`]);
  const pedId = Number(pedRes.insertId);
  const r = await db().execute('INSERT INTO `fence_point` (`name`, `x`, `y`, `z`, `heading`, `ped_id`, `active`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', [name, pos.x, pos.y, pos.z, heading, pedId, characterId]);
  const point: FencePoint = { id: Number(r.insertId), name, pos, heading, pedId };
  points.set(point.id, point);
  syncBlips();
  await reloadPeds(db());
  return point;
}

async function removePoint(id: number): Promise<boolean> {
  const point = points.get(id);
  if (!point) return false;
  await db().execute('UPDATE `fence_point` SET `active` = 0 WHERE `id` = ?', [id]);
  if (point.pedId) await db().execute('UPDATE `ped` SET `disabled` = 1 WHERE `id` = ?', [point.pedId]);
  points.delete(id);
  syncBlips();
  await reloadPeds(db());
  return true;
}

const USAGE = '/hehleradmin punkt add <Name> | punkt remove <ID> | punkt list';

/* ---------- Registrierung (aus registerBurglary) ---------- */
export function registerFence(): void {
  onPressE('fence', pressEFence);
  onSettingChange('fence.showBlip', () => syncBlips());
  // Verkäufe nicht in die Spieler-Warteschlange (wie beim Gang-Hehler): der Abschluss wartet bewusst auf den
  // Fortschrittsbalken. Doppelte Verkäufe verhindern busy (vor dem ersten await) und c.itemUse; cost = Ratenlimit-Gewicht.
  for (const x of FENCE_ITEMS) {
    onClient(
      `fence_sell_${x.itemId}`,
      [],
      async (p) => {
        const c = characterOf(p);
        if (!c) return;
        const r = await startFenceSale(c, x.itemId);
        if (r) notify(p, r.ok ? 'yellow' : 'red', HEADER, r.text, 10);
      },
      { serial: false, cost: 3 },
    );
  }
  // Gesamtprüfung 13.12.2026: auf laufende Abschlüsse warten (Speichern erst nach den Hooks), danach keine neuen
  hooks.playerLeaving.add('fence', async (p) => {
    const c = characterOf(p);
    if (c) await fenceLeaving(c);
  });

  // SETTOOLS 15.12.2026: /hehleradmin in /settings → Hehler-Kategorie
  defineSettingTool({
    key: 'fence.points',
    category: CATEGORY,
    label: 'Hehler-Standorte',
    hint: 'Neuer Standort = deine Position (Dimension 0).',
    actions: () => [{ id: 'add', label: 'Hehler an meiner Position setzen', command: '/hehleradmin punkt add {name}', fields: [{ name: 'name', label: 'Name', type: 'text' }] }],
    rows: () =>
      fencePoints().map((x) => ({
        label: `${x.id}: ${x.name} (${Math.round(x.pos.x)} / ${Math.round(x.pos.y)})`,
        actions: [{ id: `remove:${x.id}`, label: 'Entfernen', command: `/hehleradmin punkt remove ${x.id}`, confirm: `Hehler „${x.name}“ entfernen?`, danger: true }],
      })),
  });

  command('/hehleradmin', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', HEADER, t, 15);
    const [, area = '', action = ''] = check;
    try {
      if (area === 'punkt' && action === 'add') {
        if (p.dimension !== 0) return say(false, 'Nur in der normalen Welt (Dimension 0).');
        const name = joinFrom(words, 3).replace(/[<>]/g, '').trim().slice(0, 40);
        if (!name) return say(false, '/hehleradmin punkt add <Name>');
        const point = await addPoint(p, name, c.characterId);
        logAdmin(p, 'Hehler', `${rpLabel(c)} hat Hehler-Standort ${point.id} „${name}“ gesetzt`);
        return say(true, `Hehler ${point.id} „${name}“ an deinem Standort gesetzt.`);
      }
      if (area === 'punkt' && action === 'remove') {
        const id = tryInt(check[3]);
        if (id === null || !(await removePoint(id))) return say(false, '/hehleradmin punkt remove <ID> (siehe list)');
        logAdmin(p, 'Hehler', `${rpLabel(c)} hat Hehler-Standort ${id} entfernt`);
        return say(true, `Hehler ${id} entfernt.`);
      }
      if (area === 'punkt' && action === 'list') {
        const list = fencePoints();
        return say(true, list.length ? list.map((x) => `${x.id}: ${x.name} (${Math.round(x.pos.x)}/${Math.round(x.pos.y)})`).join(' · ') : 'Noch kein Hehler gesetzt.');
      }
      say(false, USAGE);
    } catch (e) {
      log.error('/hehleradmin', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function resetFence(): void {
  points.clear();
  busy.clear();
  settling.clear();
  for (const b of blips.values()) removeWorldItem(b);
  blips.clear();
}
/** Für Tests */
export function setFencePoints(list: FencePoint[]): void {
  points.clear();
  for (const x of list) points.set(x.id, x);
  syncBlips();
}
