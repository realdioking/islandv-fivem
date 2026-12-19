import { arg } from '../../shared/validation';
import { setVoiceRange, voiceRangeOf } from '../keypress/voice';
import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { logSupport } from '../admin/log';
import { db, type Queryable } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { addMarker, removeWorldItem } from '../core/world-entities';
import { interiorById } from '../housing/houses';
import { rpName } from '../character/lookup';
import { rankName, resetCivildutyFake } from '../interaction/documents';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { fractionStorage } from './storage';
import { lockerCheckBlocks, CATEGORY_LABELS, lockerCategory, refreshWeaponFractionMembers, type LockerCategoryId } from './locker-rules';
import { defineSetting } from '../core/server-settings';
import { removeMemberFromAll } from './streifen';
import { syncDutyTime } from './duty-time';
import { dbNum as n, dbBool as b } from '../core/db-values';
import { round2, roundMoney } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { isSuspended, suspendedDutyText } from '../../shared/suspension';
import { logService } from './service-log';
import { memberRight } from './member-rights';
import { RIGHT_BANK_WITHDRAW, RIGHT_STORAGE_UPGRADE } from './economy-rights';
import { bookFractionMoney, dailyWithdrawLimit, debitFractionMoneyIfCovered, setFractionMoneyMirror, WITHDRAW_LOG_SUFFIX, withdrawnToday, withdrawReportRank, withdrawReportThreshold } from './bank';

/**
 * FRA-01 Fraktionskern (Load/LoadFraction.cs, Handler/Fraction/FractionHandler.cs, FractionWeapons.cs,
 * FractionBaseEnterHandler.cs, FractionInteractionHandler.cs, FractionCapHandler.cs, Objects/Fraction.cs,
 * NativeUI.getData "T…", RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs ohne Händler/Schutzgeld,
 * RemoteEvent/Fractions/FractionBankEvent.cs, PressEEvent: Fraktionsbasis, Interaktion, Fraktionsbank).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-59: Dienst, Spezialdienst, Ausrüstung und Lagerausbau waren von überall aufrufbar (Dienstantritt ohne
 *   Spind, Ausrüstung aus der Ferne). Jetzt nur nach geöffnetem Fraktionsmenü und in der Nähe eines Fraktionspunkts.
 *   Fraktionsbank: negative Beträge (Abheben mit −x zahlte ein und umgekehrt – Geld aus dem Nichts) und Zugriff ohne
 *   Bankpunkt sind gesperrt; Preise der Ausrüstung kommen aus der Datenbank, nicht vom Client.
 * - BUG-74: „Ausrüstung nur im Dienst“ galt durch `fractionID >= 1 || fractionID <= 10` für alle – Gangs (ohne
 *   Dienst) konnten nie etwas nehmen. Jetzt nur für Staatsfraktionen 1–10.
 */
const log = createLogger('fraction');

export interface FractionWeapon {
  /** WAFFEN2 19.12.2026: Primärschlüssel (V131) – Menü und Editor arbeiten mit der ID */
  id: number;
  title: string;
  function: string;
  description: string;
  rank: number;
  isgtf: boolean;
  isfmedic: boolean;
  /** 0 Items, 1 Waffen, 2 Munition */
  type: number;
  itemID: number;
  price: number;
  /** WAFFEN2: Haken „gilt für die Waffenfraktions-Prüfung“ (locker-rules.ts) */
  wfCheck: boolean;
}
export interface Fraction {
  id: number;
  name: string;
  storage: Vec3;
  storageSize: number;
  money: number;
  blipColor: number;
  vehColor: number;
  garageId: number;
  inGangwar: boolean;
  gangwarAttackCooldown: boolean;
  gangwarDefendCooldown: boolean;
  weapons: FractionWeapon[];
  /** FRAKVERW 17.12.2026: archiviert (stillgelegt, Daten bleiben) – archivierte stehen nicht in fractionById */
  archived?: boolean;
}
interface BaseEntrance extends Vec3 {
  id: number;
  fractionID: number;
  interiorID: number;
  locked: boolean;
  breakable: boolean;
}
interface Point extends Vec3 {
  fractionID: number;
}

const fractions = new Map<number, Fraction>();
/** FRAKVERW 17.12.2026: archivierte Fraktionen – für alle Systeme „gibt es nicht“, nur für Verwaltung/Wiederherstellen */
const archivedFractions = new Map<number, Fraction>();
const bases = new Map<number, BaseEntrance>();
const interactions: Point[] = [];
const banks: Point[] = [];

export const fractionById = (id: number): Fraction | undefined => fractions.get(id);
export const allFractions = (): IterableIterator<Fraction> => fractions.values();
export const archivedFractionById = (id: number): Fraction | undefined => archivedFractions.get(id);
export const allArchivedFractions = (): IterableIterator<Fraction> => archivedFractions.values();

/** Fraktion aus einer `fraction`-Zeile (ohne Ausrüstung) */
export function fractionFromRow(r: Record<string, unknown>): Fraction {
  return {
    id: n(r.id),
    name: String(r.name ?? ''),
    storage: { x: n(r.storageX), y: n(r.storageY), z: n(r.storageZ) },
    storageSize: n(r.storageSize),
    money: n(r.money),
    blipColor: n(r.blipColor),
    vehColor: n(r.vehColor),
    garageId: r.fractionGarage == null ? 6 : n(r.fractionGarage, 6),
    inGangwar: false,
    gangwarAttackCooldown: false,
    gangwarDefendCooldown: false,
    weapons: [],
    archived: n(r.archived) === 1,
  };
}

/** FRAKVERW: neu angelegte Fraktion ohne Neuladen aller Fraktionen übernehmen */
export function addLoadedFraction(f: Fraction): void {
  archivedFractions.delete(f.id);
  fractions.set(f.id, { ...f, archived: false });
}
/** FRAKVERW: Fraktion ins Archiv verschieben (ab jetzt für alle Systeme nicht vorhanden) */
export function archiveLoadedFraction(id: number): Fraction | undefined {
  const f = fractions.get(id);
  if (!f) return undefined;
  fractions.delete(id);
  f.archived = true;
  archivedFractions.set(id, f);
  return f;
}
/** FRAKVERW: archivierte Fraktion wieder aktivieren */
export function restoreLoadedFraction(id: number): Fraction | undefined {
  const f = archivedFractions.get(id);
  if (!f) return undefined;
  archivedFractions.delete(id);
  f.archived = false;
  fractions.set(id, f);
  return f;
}
export const fractionBases = (): IterableIterator<BaseEntrance> => bases.values();
export const baseById = (id: number): BaseEntrance | undefined => bases.get(id);


/** Marker der Basiseingänge, Interaktionspunkte und Fraktionsbanken (13.12.2026: zum Neuaufbau ohne Neustart) */
const pointMarkers: number[] = [];

/**
 * Basiseingänge (fraction_enter), Interaktionspunkte (fraction_interaction) und Fraktionsbanken (fraction_bank) mit
 * Markern laden. 13.12.2026: auch nach /sfi, /sfm, /sfe, /buildmove, /buildremove – die Abfragen laufen vor dem
 * Austausch; der Schlosszustand geladener Eingänge (z. B. Bolzenschneider, „bis zum Neustart“) bleibt erhalten.
 */
export async function loadFractionPoints(q: Queryable): Promise<void> {
  const [enterRows, interactionRows, bankRows] = [await q.query('SELECT * FROM `fraction_enter`'), await q.query('SELECT * FROM `fraction_interaction`'), await q.query('SELECT * FROM `fraction_bank`')];
  // Laufzeit-Schlosszustand der Eingänge (z. B. Bolzenschneider) bleibt beim Neuaufbau erhalten
  const lockState = new Map([...bases.values()].map((e) => [e.id, e.locked]));
  for (const id of pointMarkers.splice(0)) removeWorldItem(id);
  bases.clear();
  interactions.length = 0;
  banks.length = 0;
  const marker = (p: Vec3) => pointMarkers.push(addMarker(1, { x: p.x, y: p.y, z: p.z - 1 }, 0.9, { r: 79, g: 108, b: 130, a: 255 }));
  for (const r of enterRows) {
    const e: BaseEntrance = { id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), fractionID: n(r.fractionID), interiorID: n(r.interiorID), locked: b(r.locked), breakable: b(r.breakable) };
    e.locked = lockState.get(e.id) ?? e.locked;
    bases.set(e.id, e);
    marker(e);
  }
  for (const r of interactionRows) {
    const p = { x: n(r.x), y: n(r.y), z: n(r.z), fractionID: n(r.fractionID) };
    interactions.push(p);
    marker(p);
  }
  for (const r of bankRows) {
    const p = { x: n(r.x), y: n(r.y), z: n(r.z), fractionID: n(r.fractionID) };
    banks.push(p);
    marker(p);
  }
}

/** 13.12.2026 (/sfs ohne Neustart): Lagerposition einer geladenen Fraktion übernehmen */
export function setFractionStoragePosition(fractionId: number, pos: Vec3): void {
  const f = fractions.get(fractionId);
  if (f) f.storage = { x: pos.x, y: pos.y, z: pos.z };
}

export async function loadFractions(q: Queryable): Promise<void> {
  fractions.clear();
  archivedFractions.clear();
  bases.clear();
  interactions.length = 0;
  banks.length = 0;
  for (const r of await q.query('SELECT * FROM `fraction`')) {
    const f = fractionFromRow(r);
    (f.archived ? archivedFractions : fractions).set(f.id, f);
  }
  for (const r of await q.query('SELECT * FROM `fraction_weapon`')) {
    fractions.get(n(r.fractionID))?.weapons.push({
      id: n(r.id),
      title: String(r.title ?? ''),
      function: String(r.function ?? ''),
      description: String(r.description ?? ''),
      rank: n(r.fractionRank),
      isgtf: b(r.isgtf),
      isfmedic: b(r.isfmedic),
      type: n(r.type),
      itemID: r.itemID == null ? -1 : n(r.itemID, -1),
      price: n(r.price),
      wfCheck: b(r.wf_check),
    });
  }
  await loadFractionPoints(q);
  // Fraktionslager vorladen: die Inventaranzeige greift synchron darauf zu (fraction/storage-slot.ts)
  for (const f of fractions.values()) void fractionStorage(f.id).catch((e) => log.error(`Fraktionslager ${f.id}`, e));
  log.info(`Fraktionen (${fractions.size}), Ausrüstung (${[...fractions.values()].reduce((s, f) => s + f.weapons.length, 0)}), Basen (${bases.size}), Interaktionen (${interactions.length}), Fraktionsbanken (${banks.length}) geladen`);
}

/* ---------- Geld ---------- */
/** FractionHandler.transaction(title, amount, player) / transaction(amount) (-99 = System) – mit log_fraction_money */
export async function fractionTransaction(f: Fraction, title: string, amount: number, characterId = -99): Promise<void> {
  // Phase 1c: über die eine Buchungsstelle (fraction/bank.ts); sie zieht f.money nach
  if (!(await bookFractionMoney(f.id, amount))) f.money = roundMoney(f.money + amount);
  // 12.12.2026: Die Buchung ist hier bereits erfolgt. Ein Fehler beim Log-Eintrag wird nur protokolliert und nicht
  // geworfen – sonst hielten Aufrufer das Geld für nicht gebucht (Doppelbuchung/falsche Meldungen). Wirft nur noch,
  // wenn die Buchung selbst scheitert.
  await db()
    .execute('INSERT INTO `log_fraction_money` (`characterID`, `total`, `amount`, `text`, `fractionID`) VALUES (?, ?, ?, ?, ?)', [characterId, f.money, amount, title, f.id])
    .catch((e) => log.error(`Fraktion ${f.id}: Log-Eintrag zu gebuchten ${amount}$ („${title}“) nicht geschrieben`, e));
}
/** Nachziehen des geladenen Fraktionsobjekts nach einer Buchung (angemeldet bei fraction/bank.ts) */
export function mirrorFractionMoney(fractionId: number, amount: number): void {
  const f = fractions.get(fractionId);
  if (f) f.money = roundMoney(f.money + roundMoney(amount));
}
setFractionMoneyMirror(mirrorFractionMoney);

/* ---------- Zählungen (Objects/Fraction.cs) ---------- */
/** getMemberAmount: online, nicht im Admindienst */
export const memberAmount = (fractionId: number) => [...characters.values()].filter((c) => c.fractionId === fractionId && !c.aduty).length;
/** getOnline: im Dienst, nicht verkleidet; GOV zählt nur GTF */
export const onlineOnDuty = (fractionId: number) =>
  [...characters.values()].filter((c) => c.fractionId === fractionId && c.duty && c.pedId === 0 && (fractionId !== Fraction.DOJ || c.gtf)).length;
/** getBadOnline */
export const onlineMembers = (fractionId: number) => [...characters.values()].filter((c) => c.fractionId === fractionId).length;
const VEH_COLORS: Record<number, number> = { 11: 1, 12: 43, 13: 147, 14: 89, 15: 1, 16: 145, 17: 107, 18: 82, 19: 53, 31: 115 };
/** getVehicleColor */
export const fractionVehicleColor = (fractionId: number) => VEH_COLORS[fractionId] ?? 1;
/** isInGangwar: unbekannte Fraktion gilt als „im Gangwar“ (Bestand) */
export const isInGangwar = (fractionId: number) => fractions.get(fractionId)?.inGangwar ?? true;

/* ---------- Caps (FractionCapHandler) ---------- */
async function cap(column: 'gtfCap' | 'fmedicCap', fractionId: number): Promise<number | null> {
  try {
    const [r] = await db().query(`SELECT \`${column}\` AS v FROM \`fraction_special_cap\` WHERE \`fractionID\` = ? LIMIT 1`, [fractionId]);
    return r && r.v !== null && r.v !== undefined ? Number(r.v) : null;
  } catch {
    // Bestand: Fehler (auch fehlende Spalten – im Dump hat die Tabelle nur `id`) = unbegrenzt
    return null;
  }
}
async function capReached(column: 'gtfCap' | 'fmedicCap', flag: 'gtf' | 'fmedic', fractionId: number, excludeAccountId?: number): Promise<boolean> {
  const bad = fractionId >= 11;
  const limit = await cap(column, bad ? -1 : fractionId);
  if (limit === null || limit < 0) return false;
  if (limit === 0) return true;
  const rows = await db().query(
    `SELECT COUNT(*) AS n FROM \`characters\` WHERE ${bad ? '`fractionID` >= 11' : '`fractionID` = ?'} AND \`${flag}\` = 1${excludeAccountId !== undefined ? ' AND `account_id` != ?' : ''}`,
    [...(bad ? [] : [fractionId]), ...(excludeAccountId !== undefined ? [excludeAccountId] : [])],
  );
  return Number(rows[0]?.n ?? 0) >= limit;
}
/** FractionCapHandler: „Caps gelten NICHT für fracRank 10+“ – bezogen auf den Ausführenden (Betreiberentscheidung OPEN-L1). */
export const capExemptRank = (c: { fracRank: number }): boolean => c.fracRank >= 10;
export const isGtfCapReached = (fractionId: number, excludeAccountId?: number) => capReached('gtfCap', 'gtf', fractionId, excludeAccountId);
export const isFmedicCapReached = (fractionId: number, excludeAccountId?: number) => capReached('fmedicCap', 'fmedic', fractionId, excludeAccountId);

/* ---------- Leitstelle (FRA-05 hängt sich ein) ---------- */
const LEITSTELLE_NUMBER: Record<number, string> = { 6: '910', 2: '911', 3: '912', 7: '913', 1: '914', 4: '915', 5: '916', 8: '917', 9: '918', 10: '919', 99: '999' };
export const leitstelleNumberText = (fractionId: number) => LEITSTELLE_NUMBER[fractionId] ?? '';
/**
 * Gesamtprüfung 13.12.2026: Nummer der tatsächlich gehaltenen Leitstelle – im Spezialdienst die Spezial-Leitstelle
 * (999, fraction/leitstelle.ts), sonst die der Fraktion. Freigabemeldungen nannten teils die falsche (99/999 vertauscht).
 */
export const heldLeitstelleNumber = (c: { specialduty: boolean; fractionId: number }) => leitstelleNumberText(c.specialduty ? 99 : c.fractionId);
type LeitstelleListener = (c: Character) => void;
const leitstelleListeners: LeitstelleListener[] = [];
/** Wird aufgerufen, wenn ein Charakter die Leitstelle abgibt (Blips der Leitstelle neu senden) */
export function onLeitstelleReleased(fn: LeitstelleListener): void {
  leitstelleListeners.push(fn);
}

/* ---------- Fraktionsmenü (NativeUI "T<id>") ---------- */
const RANGE_BASE = 1.5;
const RANGE_INTERACTION = 4;
const RANGE_BANK = 3;
/** Spielraum, solange das Menü offen ist */
const ACTION_RANGE = 8;
const TTL = 10 * 60_000;
const MENU_EVENTS = ['nativeUI_changeDuty', 'nativeUI_changespecialDuty', 'nativeUI_enterGangwar', 'nativeUI_equipment', 'nativeUI_weapons', 'nativeUI_ammo', 'nativeUI_attachments', 'nativeUI_upgradeStorage'] as const;

/** nativeUI_enterGangwar – das Gangwar-System (FRA-02d) meldet sich hier an */
type MenuAction = (p: IvPlayer, c: Character) => void | Promise<void>;
let enterGangwarAction: MenuAction | null = null;
export function setEnterGangwarAction(fn: MenuAction): void {
  enterGangwarAction = fn;
}
/** Erster fraction_interaction-Punkt der Fraktion (Respawn-/Rückkehrpunkt, wie death/index.ts) */
export function firstInteractionOf(fractionId: number): Vec3 | undefined {
  const i = interactions.find((x) => x.fractionID === fractionId);
  return i ? { x: i.x, y: i.y, z: i.z } : undefined;
}

const dist = (p: IvPlayer, v: Vec3) => p.distanceTo(v);
/** Zugriff: eigene Fraktion; LSPD (2) und FIB (3) gegenseitig */
const hasPointAccess = (c: Character, fractionId: number) =>
  c.fractionId === fractionId || ((c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB) && (fractionId === Fraction.SAPD || fractionId === Fraction.FIB));
function nearOwnInteraction(p: IvPlayer, c: Character, range = ACTION_RANGE): Point | undefined {
  return interactions.find((i) => dist(p, i) <= range && hasPointAccess(c, i.fractionID));
}

export function fractionMenu(c: Character, fractionId: number) {
  const f = fractions.get(fractionId);
  const options: { id: number; title: string; description: string; function: string }[] = [];
  if (c.fractionId < 1 || !hasPointAccess(c, fractionId) || !f) return { windowTitle: 'Menü', options };
  options.push({ id: 0, title: 'Abbrechen', description: 'Fenster schließen', function: 'nativeUI_close' });
  if (c.fractionId >= 1 && c.fractionId <= 10) {
    options.push({ id: 1, title: 'Dienst', description: 'Den Dienst betreten/beenden.', function: 'nativeUI_changeDuty' });
    if (c.gtf) options.push({ id: 2, title: 'Spezialdienst', description: 'Den Spezialdienst betreten/beenden.', function: 'nativeUI_changespecialDuty' });
  } else if (c.fractionId >= 11) {
    // Schutzgeld-Kampf: FRA-02 (nativeUI_enterGangwar)
    options.push({ id: 2, title: 'Schutzgeld', description: 'Den Schutzgeld Kampf betreten.', function: 'nativeUI_enterGangwar' });
  }
  options.push(
    { id: 3, title: 'Items', description: 'Rüste dich aus', function: 'nativeUI_equipment' },
    { id: 4, title: 'Waffen', description: 'Rüste Waffen aus', function: 'nativeUI_weapons' },
    { id: 5, title: 'Munition', description: 'Rüste Munition aus', function: 'nativeUI_ammo' },
  );
  // WAFFEN2 19.12.2026: eigene Kategorie für Aufsätze (ItemType 7), nur wenn der Schrank welche führt
  if (f.weapons.some((w) => lockerCategory(w.itemID) === 3)) options.push({ id: 7, title: 'Aufsätze', description: 'Rüste Waffenaufsätze aus', function: 'nativeUI_attachments' });
  // FRAKRECHTE 16.12.2026: bisher Rang 11+ → Recht storageUpgrade (Vorgabe 11, nur Gangs)
  if (c.fractionId >= 11 && memberRight(c, RIGHT_STORAGE_UPGRADE)) options.push({ id: 6, title: 'Lagerupgrade', description: 'Baue das Lager weiter aus.', function: 'nativeUI_upgradeStorage' });
  return { windowTitle: f.name, options };
}

/** 12.12.2026: Rang 0 (Rekrut) erhält die Ausrüstung von Rang 1 – die Einträge beginnen ab Rang 1, Rekruten bekamen nichts (Betreiber bestätigt 13.12.2026) */
export const equipmentRank = (fracRank: number) => Math.max(1, fracRank);
const allowed = (c: Character, w: FractionWeapon) => w.rank <= equipmentRank(c.fracRank) && ((!w.isgtf && !w.isfmedic) || (w.isgtf && c.gtf && c.specialduty) || (w.isfmedic && c.fmedic));

/**
 * WAFFEN2 19.12.2026: Eintrag für diesen Charakter sichtbar? Item vorhanden, Rang/Spezialisierung, Haken (Waffenfraktions-
 * Prüfung bei Bad-Fraktionen, nur Spezialdienst bei Staatsfraktionen – locker-rules.ts lockerCheckBlocks).
 * Alte Funktions-Einträge ohne Item (Bestand nativeUI_gun_* …) werden nicht mehr angezeigt (Editor: „alt, ohne Item“).
 */
const visible = (c: Character, w: FractionWeapon) => w.itemID >= 0 && !!itemDef(w.itemID) && allowed(c, w) && !lockerCheckBlocks(c, w.wfCheck);

/** nativeUI_equipment / _weapons / _ammo / _attachments – Kategorie aus dem ItemType (locker-rules.ts) */
export function equipmentMenu(p: IvPlayer, c: Character, type: LockerCategoryId) {
  const f = c.fractionId >= 1 ? fractions.get(c.fractionId) : undefined;
  if (!f) return null;
  let i = 0;
  const options = [{ id: i++, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  const list = f.weapons.filter((w) => lockerCategory(w.itemID) === type && visible(c, w));
  if (list.length > 0) expectCallback(p, 'fraction_buy_item', TTL);
  for (const w of list) {
    const name = itemDef(w.itemID)?.name ?? w.title;
    options.push({
      id: i++,
      title: `R${w.rank} ${name}` + (w.price > 0 ? ` (${euro(w.price)}${type === 2 ? ' je Stück' : ''})` : ''),
      description: w.description.trim() || (w.price > 0 ? `${name} – ${euro(w.price)}` : `${name} – kostenlos`),
      function: `fraction_buy_item|${w.id}`,
    });
  }
  if (list.length === 0) {
    options.push({ id: i++, title: `Keine ${CATEGORY_LABELS[type]} verfügbar`, description: 'Für deine Spezialisierung oder deinen Rang ist nichts verfügbar.', function: 'nativeUI_close' });
  }
  return { windowTitle: f.name, options };
}

/**
 * EQUIPNOTE 19.12.2026 (Betreiber): „wenn man etwas aus dem Ausrüstungslager holt soll man immer eine notify bekommen was
 * man rausgeholt hat und wenn es geld gekostet hat auch für wie viel, beim kaufen von munition soll man die menge
 * eintippen können“. Meldung nennt Menge, Itemname und ggf. Gesamtpreis; Munition (Typ 2) fragt die Menge im
 * Mengenfenster (Amount) ab – Preis aus der Datenbank je Stück, Menge 1 bis fraction.ammoMaxAmount.
 */
const AMMO_MAX = defineSetting({ key: 'fraction.ammoMaxAmount', label: 'Ausrüstungslager: höchste Munitionsmenge je Entnahme', category: 'Fraktionen', type: 'int', default: 250, min: 1, max: 10_000 });
const AMMO_TTL = 2 * 60_000;
/** offene Mengenabfrage je Charakter: gewählter Munitionseintrag */
const pendingAmmo = new Map<number, { entryId: number; until: number }>();
const euro = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} $`;

/** Eintrag des Ausrüstungslagers prüfen (Berechtigung, Dienst, Item) – Fehlertext oder Eintrag */
function equipmentEntry(c: Character, entryId: number): { w: FractionWeapon; name: string } | string {
  const f = c.fractionId >= 1 ? fractions.get(c.fractionId) : undefined;
  if (!f) return 'Item nicht gefunden oder nicht berechtigt!';
  const w = f.weapons.find((x) => x.id === entryId && visible(c, x));
  if (!w) return 'Item nicht gefunden oder nicht berechtigt!';
  if (c.fractionId >= 1 && c.fractionId <= 10 && !c.duty) return 'Du bist nicht im Dienst!';
  const item = itemDef(w.itemID);
  if (!item) return 'Item existiert nicht!';
  return { w, name: item.name };
}

/** Menge ausgeben, ggf. von der Bank bezahlen, immer mit Meldung (Menge, Name, Preis) */
export function giveEquipment(p: IvPlayer, c: Character, w: FractionWeapon, name: string, amount: number): boolean {
  if (!c.inv.canAddItem(w.itemID, amount)) {
    notify(p, 'red', 'Ausrüstung', 'Du hast zu viel bei dir!');
    return false;
  }
  const total = Math.round(w.price * amount * 100) / 100;
  if (total > 0) {
    if (c.moneyBank < total) {
      notify(p, 'red', 'Ausrüstung', `Du hast nicht genug Geld auf der Bank! (${euro(total)})`);
      return false;
    }
    c.bankTransaction(`Ausrüstung: ${amount}x ${name}`, -total);
  }
  c.inv.addItem(w.itemID, amount);
  notify(p, 'green', 'Ausrüstung', total > 0 ? `Du hast ${amount}x ${name} für ${euro(total)} gekauft.` : `Du hast ${amount}x ${name} aus dem Ausrüstungslager genommen.`);
  return true;
}

/** fraction_buy_item: Eintrags-ID (WAFFEN2 19.12.2026; vorher "itemID|price|title|description") – alles Weitere aus dem Schrank */
export function buyItem(p: IvPlayer, c: Character, data: string): void {
  const text = data.trim();
  const entryId = /^\d{1,9}$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(entryId)) return notify(p, 'red', 'Ausrüstung', 'Ungültige Daten.');
  const e = equipmentEntry(c, entryId);
  if (typeof e === 'string') return notify(p, 'red', 'Ausrüstung', e);
  if (lockerCategory(e.w.itemID) === 2) {
    // Munition: Menge abfragen (EQUIPNOTE)
    pendingAmmo.set(c.characterId, { entryId, until: Date.now() + AMMO_TTL });
    expectCallback(p, 'fraction_buy_ammo', AMMO_TTL);
    expectCallback(p, 'fraction_buy_ammo_cancel', AMMO_TTL);
    const each = e.w.price > 0 ? ` · je ${euro(e.w.price)}` : '';
    p.triggerEvent('window_show', 'Amount', JSON.stringify({ text: `${e.name} – Menge (max. ${AMMO_MAX.get()})${each}`, accept: 'fraction_buy_ammo', deny: 'fraction_buy_ammo_cancel', icon: 'fa-box' }));
    return;
  }
  giveEquipment(p, c, e.w, e.name, 1);
}

/** fraction_buy_ammo: Menge aus dem Mengenfenster (Text vom Client – nur ganze Zahl 1 … fraction.ammoMaxAmount) */
export function buyAmmo(p: IvPlayer, c: Character, raw: string): void {
  const pending = pendingAmmo.get(c.characterId);
  pendingAmmo.delete(c.characterId);
  if (!pending || pending.until < Date.now()) return notify(p, 'red', 'Ausrüstung', 'Die Auswahl ist abgelaufen – bitte erneut wählen.');
  const text = String(raw ?? '').trim();
  const amount = /^\d{1,6}$/.test(text) ? Number(text) : NaN;
  const max = AMMO_MAX.get();
  if (!Number.isInteger(amount) || amount < 1 || amount > max) return notify(p, 'red', 'Ausrüstung', `Bitte eine Menge von 1 bis ${max} eingeben.`);
  const e = equipmentEntry(c, pending.entryId);
  if (typeof e === 'string') return notify(p, 'red', 'Ausrüstung', e);
  giveEquipment(p, c, e.w, e.name, amount);
}

/* 13.12.2026: Lagerausbau live änderbar (/settings, Kategorie „Fraktionen“; Standard wie bisher). Die Steigerung je Stufe
   (×1,5, dann ×1,32 je weitere 100 kg) und die Stufengröße 100 kg bleiben fest (Bestandsformel). */
const UPGRADE = {
  maxSize: defineSetting({ key: 'fraction.storageMaxSize', label: 'Gang-Lagerausbau: Höchstgröße (kg)', category: 'Fraktionen', type: 'int', default: 1000, min: 100, max: 100_000 }),
  iron: defineSetting({ key: 'fraction.storageUpgradeIron', label: 'Gang-Lagerausbau: Eisen Grundbedarf', category: 'Fraktionen', type: 'int', default: 120, min: 0, max: 100_000 }),
  planks: defineSetting({ key: 'fraction.storageUpgradePlanks', label: 'Gang-Lagerausbau: Planken Grundbedarf', category: 'Fraktionen', type: 'int', default: 50, min: 0, max: 100_000 }),
  cement: defineSetting({ key: 'fraction.storageUpgradeCement', label: 'Gang-Lagerausbau: Zement Grundbedarf', category: 'Fraktionen', type: 'int', default: 30, min: 0, max: 100_000 }),
};
/**
 * Gesamtprüfung 13.12.2026: laufende Lagerausbauten je Fraktion. Die Prüfung (Größe, Ressourcen) lag vor dem await
 * auf fractionStorage – zwei schnelle Auslösungen (auch zwei Mitglieder) konnten doppelt ausbauen.
 */
const upgradingStorage = new Set<number>();
/** nativeUI_upgradeStorage */
export async function upgradeStorage(p: IvPlayer, c: Character): Promise<void> {
  p.triggerEvent('window_close', 'NativeUI');
  const f = c.fractionId >= 1 ? fractions.get(c.fractionId) : undefined;
  // FRAKRECHTE 16.12.2026: bisher Rang 11+ → Recht storageUpgrade (Vorgabe 11)
  if (!f || c.fractionId < 11 || !memberRight(c, RIGHT_STORAGE_UPGRADE)) return;
  if (upgradingStorage.has(f.id)) return notify(p, 'red', 'Lager', 'Der Lagerausbau wird bereits durchgeführt.');
  upgradingStorage.add(f.id);
  try {
    await doUpgradeStorage(p, c, f);
  } finally {
    upgradingStorage.delete(f.id);
  }
}
async function doUpgradeStorage(p: IvPlayer, c: Character, f: Fraction): Promise<void> {
  if (f.storageSize >= UPGRADE.maxSize.get()) return notify(p, 'red', 'Lager', 'Das Lager kann nicht weiter ausgebaut werden!');
  let iron = UPGRADE.iron.get();
  let planks = UPGRADE.planks.get();
  let cement = UPGRADE.cement.get();
  const steps = Math.trunc(f.storageSize / 100) - 5;
  if (steps > 0) {
    let factor = 1.5;
    for (let i = 0; i < steps; i++) factor *= 1.32;
    // Convert.ToInt32: Banker's Rounding
    const round = (x: number) => {
      const r = Math.round(x);
      return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
    };
    iron = round(iron * factor);
    planks = round(planks * factor);
    cement = round(cement * factor);
  }
  const bag = await fractionStorage(f.id);
  if (bag.amount(29) < iron || bag.amount(222) < planks || bag.amount(224) < cement) {
    return notify(p, 'red', 'Lager', `Du hast nicht genug Ressourcen! Benötigt: ${iron}x Eisen ${planks}x Planken ${cement}x Zement`);
  }
  bag.take(29, iron);
  bag.take(222, planks);
  bag.take(224, cement);
  f.storageSize += 100;
  await db().execute('UPDATE `fraction` SET `storageSize` = ? WHERE `id` = ?', [round2(f.storageSize), f.id]);
  notify(p, 'green', 'Lager', 'Das Lager wird ausgebaut!');
  logSupport(p, c.characterId, 'Lagerausbau', `Lager ausgebaut! Eisen: ${iron} Planken: ${planks} Zement: ${cement}`);
}

/* ---------- Dienst ---------- */
function releaseLeitstelle(c: Character, number: string): void {
  c.isLeitstelle = false;
  for (const fn of leitstelleListeners) fn(c);
  for (const o of characters.values()) {
    if (o.fractionId === c.fractionId) notify(o.player, 'red', 'Leitstellen-System', `Die Leitstelle (${number}) wurde freigegeben.`);
  }
}

/**
 * Vor dem Verlassen einer Fraktion (Kündigung, Rauswurf, /sf): Leitstelle freigeben und aus allen Streifen austragen.
 * 12.12.2026: Bisher blieb ein Gekündigter Leitstelle (blockierte sie für die Fraktion) und Streifenmitglied.
 * Muss aufgerufen werden, solange c.fractionId noch die alte Fraktion ist.
 */
export function releaseFractionRoles(c: Character): void {
  if (c.isLeitstelle) releaseLeitstelle(c, heldLeitstelleNumber(c)); // Gesamtprüfung 13.12.2026: gehaltene Leitstelle nennen
  removeMemberFromAll(`${c.firstname} ${c.lastname}`);
  // Audit 12.12.2026: laufender Fraktionskampf – releaseMembers erreicht Ehemalige nicht mehr (Kampfwaffen, Dimension)
  if (c.fracFight) {
    const p = c.player;
    c.fracFight = false;
    p.dimension = 0;
    RemoveAllPedWeapons(p.ped, true);
    c.weapons.giveAll();
    p.triggerEvent('gangwar_invisible');
    p.triggerEvent('gangwar_zoneRemove');
    p.triggerEvent('player_destroyblips');
  }
  dropMegaphone(c);
}
/** Megafon gibt es nur im Dienst (Audit 12.12.2026: blieb nach Dienstende/Rauswurf aktiv) */
export function dropMegaphone(c: Character): void {
  if (voiceRangeOf(c.player) === 'Megafon') setVoiceRange(c.player, 'Normal');
}

export async function changeDuty(p: IvPlayer, c: Character): Promise<void> {
  if (c.specialduty) return notify(p, 'red', 'Dienst', 'Beende zuerst den Spezialdienst!');
  if (c.civildutyActive) return notify(p, 'red', 'Dienst', 'Beende zuerst den Zivildienst!');
  if (c.fractionId === 0) return notify(p, 'red', 'Dienst', 'Du gehörst keiner Fraktion an!');
  // 13.12.2026: nur der Dienstantritt ist gesperrt (Bestand sperrte auch das Abmelden), Meldung mit Dauer
  if (!c.duty && isSuspended(c)) return notify(p, 'red', 'Dienst', suspendedDutyText(c.suspend!, 'Dienst'));
  const entering = !c.duty;
  c.weapons.commitActive();
  c.duty = entering;
  c.weapons.switchSet();
  c.weapons.markDirty();
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('window_close', 'NativeUI');
  notify(p, 'blue', 'Dienst', entering ? 'Du meldest dich zum Dienst!' : 'Du meldest dich ab vom Dienst!');
  await db().execute('UPDATE `characters` SET `duty` = ? WHERE `id` = ?', [c.duty ? 1 : 0, c.characterId]);
  const wasLeitstelle = !entering && c.isLeitstelle;
  const number = leitstelleNumberText(c.fractionId);
  if (wasLeitstelle) releaseLeitstelle(c, number);
  if (!entering) dropMegaphone(c);
  const text = `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname} meldet sich ${entering ? 'in den Dienst' : 'ab vom Dienst'}!`;
  for (const o of characters.values()) if (o.fractionId === c.fractionId) notify(o.player, 'blue', 'Dienst', text);
  p.triggerEvent('switch_weapon_duty', c.duty);
  void syncDutyTime(c); // DUTY: Dienstzeit erfassen (fraction/duty-time.ts)
  logService(c, entering ? 'duty_on' : 'duty_off'); // LAPSTAFF 14.12.2026: Dienstprotokoll
}

export async function changeSpecialDuty(p: IvPlayer, c: Character): Promise<void> {
  if (c.fractionId < 1 || !c.duty) return notify(p, 'red', 'Spezialdienst', 'Nicht berechtigt oder nicht im normalen Dienst!');
  if (!c.specialduty && isSuspended(c)) return notify(p, 'red', 'Spezialdienst', suspendedDutyText(c.suspend!, 'Spezialdienst'));
  if (!c.gtf) return;
  const entering = !c.specialduty;
  const wasLeitstelle = c.isLeitstelle;
  let number = '';
  if (wasLeitstelle) {
    // Gesamtprüfung 13.12.2026: vor dem Wechsel wird die bisherige Leitstelle gehalten (beim Eintritt die der Fraktion,
    // beim Austritt die Spezial-Leitstelle 999) – Nummer und Text waren vertauscht
    number = heldLeitstelleNumber(c);
    c.isLeitstelle = false;
    for (const fn of leitstelleListeners) fn(c);
    notify(p, 'orange', 'Leitstelle', `Du hast die ${entering ? 'Fraktions-Leitstelle' : 'Spezialdienst-Leitstelle'} automatisch abgelegt.`);
  }
  c.weapons.commitActive();
  c.specialduty = entering;
  c.weapons.switchSet();
  c.weapons.markDirty();
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('window_close', 'NativeUI');
  await db().execute('UPDATE `characters` SET `specialduty` = ? WHERE `id` = ?', [c.specialduty ? 1 : 0, c.characterId]);
  if (entering && removeMemberFromAll(`${c.firstname} ${c.lastname}`)) notify(p, 'blue', 'Spezialdienst', 'Du wurdest aus allen Streifen als Mitglied entfernt.');
  const text = `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname} meldet sich ${entering ? 'in den Spezialdienst' : 'ab vom Spezialdienst'}!`;
  for (const o of characters.values()) {
    if (o.fractionId !== c.fractionId) continue;
    if (o.gtf && o.duty) notify(o.player, 'blue', 'Spezialdienst', text);
    if (number) notify(o.player, 'red', 'Leitstellen-System', `Die Leitstelle (${number}) wurde freigegeben.`);
  }
  p.triggerEvent('switch_weapon_specialduty', c.specialduty);
  void syncDutyTime(c); // DUTY: Spezialdienst als eigener Abschnitt
  logService(c, entering ? 'special_on' : 'special_off'); // LAPSTAFF 14.12.2026: Dienstprotokoll
}

/**
 * Dienststatus von außen beenden (Suspendierung, GTF-Entzug) – 12.12.2026.
 * Bisher wurden nur die Flags zurückgesetzt: Der aktive Dienstwaffen-Satz wurde beim nächsten Speichern in den
 * Zivilsatz übernommen (Dupe von Dienstwaffen). Ablauf daher wie changeDuty/changeSpecialDuty:
 * aktiven Satz sichern → Flag → Satz wechseln → markDirty → DB → Leitstelle/Megafon freigeben → Client-Event.
 * `duty` beendet immer auch einen laufenden Spezialdienst (Spezialdienst setzt normalen Dienst voraus).
 */
export async function endDutyStatus(c: Character, which: { duty?: boolean; specialduty?: boolean }): Promise<void> {
  const p = c.player;
  const online = isConnected(p);
  // LAPSTAFF 14.12.2026: automatisches Dienstende (z. B. Suspendierung, Fraktionswechsel) ins Dienstprotokoll
  const endsSpecial = c.specialduty && (which.specialduty || which.duty);
  const endsDuty = !!which.duty && c.duty;
  if (endsSpecial) logService(c, 'special_off', 'automatisch');
  if (endsDuty) logService(c, 'duty_off', 'automatisch');
  if (c.specialduty && (which.specialduty || which.duty)) {
    const number = heldLeitstelleNumber(c); // Gesamtprüfung 13.12.2026: im Spezialdienst gehalten = 999
    c.weapons.commitActive();
    c.specialduty = false;
    c.weapons.switchSet();
    c.weapons.markDirty();
    await db().execute('UPDATE `characters` SET `specialduty` = 0 WHERE `id` = ?', [c.characterId]);
    if (c.isLeitstelle) releaseLeitstelle(c, number);
    if (online) p.triggerEvent('switch_weapon_specialduty', false);
  }
  if (which.duty && c.duty) {
    c.weapons.commitActive();
    c.duty = false;
    c.weapons.switchSet();
    c.weapons.markDirty();
    await db().execute('UPDATE `characters` SET `duty` = 0 WHERE `id` = ?', [c.characterId]);
    if (c.isLeitstelle) releaseLeitstelle(c, leitstelleNumberText(c.fractionId));
    if (online) {
      dropMegaphone(c);
      p.triggerEvent('switch_weapon_duty', false);
    }
  }
  void syncDutyTime(c); // DUTY: Dienstzeit-Abschnitt beenden
}

/**
 * Gesamtprüfung 13.12.2026: Dienststatus von außen setzen (/dienst, /specialdienst, /sf). Diese setzten bisher nur die
 * Flags – der aktive Waffensatz wurde beim nächsten Speichern in den falschen Satz übernommen (Waffensätze verdoppelt).
 * Ablauf wie changeDuty/endDutyStatus: aktiven Satz sichern → Flags → Satz wechseln → markDirty → (DB) → Leitstelle,
 * Streifen und Megafon wie beim Spielerwechsel → Client-Events. Spezialdienst setzt Dienst voraus.
 * `persist: false` (nur /sf, Bestand „nur im Speicher“): kein sofortiges DB-Update, das reguläre Speichern übernimmt.
 */
export async function applyDutyStatus(c: Character, next: { duty: boolean; specialduty: boolean }, opts: { persist?: boolean } = {}): Promise<void> {
  const duty = next.duty;
  const specialduty = duty && next.specialduty;
  const prevDuty = c.duty;
  const prevSpecial = c.specialduty;
  if (prevDuty === duty && prevSpecial === specialduty) return;
  // LAPSTAFF 14.12.2026: Dienststatus von außen (/dienst, /specialdienst, /sf) ins Dienstprotokoll
  if (prevDuty !== duty) logService(c, duty ? 'duty_on' : 'duty_off', 'per Befehl');
  if (prevSpecial !== specialduty) logService(c, specialduty ? 'special_on' : 'special_off', 'per Befehl');
  const p = c.player;
  const online = isConnected(p);
  const held = c.isLeitstelle ? heldLeitstelleNumber(c) : '';
  c.weapons.commitActive();
  c.duty = duty;
  c.specialduty = specialduty;
  c.weapons.switchSet();
  c.weapons.markDirty();
  if (opts.persist !== false) await db().execute('UPDATE `characters` SET `duty` = ?, `specialduty` = ? WHERE `id` = ?', [duty ? 1 : 0, specialduty ? 1 : 0, c.characterId]);
  // Leitstelle hängt an der Dienstart (Fraktion bzw. Spezial 999): bei Wechsel oder Dienstende abgeben
  if (held && (prevSpecial !== specialduty || !duty)) releaseLeitstelle(c, held);
  if (specialduty && !prevSpecial) removeMemberFromAll(`${c.firstname} ${c.lastname}`);
  if (online) {
    if (!duty) dropMegaphone(c);
    if (prevDuty !== duty) p.triggerEvent('switch_weapon_duty', duty);
    if (prevSpecial !== specialduty) p.triggerEvent('switch_weapon_specialduty', specialduty);
  }
  void syncDutyTime(c); // DUTY: Dienstzeit-Abschnitt beginnen/beenden/wechseln
}

/** Zivildienst beim Dienstende beenden (Bestand: im changeDuty-Zweig, durch die Vorprüfung unerreichbar) – FRA-05 */
export function endCivilduty(c: Character): void {
  c.civildutyActive = false;
  c.civildutyFirstName = null;
  c.civildutyLastName = null;
  resetCivildutyFake(c);
}

/* ---------- Fraktionsbank ---------- */
function nearOwnBank(p: IvPlayer, c: Character): boolean {
  return banks.some((b) => b.fractionID === c.fractionId && dist(p, b) <= ACTION_RANGE);
}
/** Audit 12.12.2026: laufende Abhebungen je Fraktion – schnelle Mehrfach-Events bestanden alle die Deckungsprüfung */
const pendingWithdraw = new Map<number, number>();
/** 12.12.2026: laufende Abhebungen je Charakter – zählen beim Tageslimit mit, bis der Log-Eintrag geschrieben ist */
const pendingDaily = new Map<number, number>();
/**
 * 12.12.2026: Abhebungen, deren Log-Eintrag nicht geschrieben werden konnte – zählen bis Tagesende zur Tagessumme
 * (withdrawnToday liest nur log_fraction_money). Schlüssel „Charakter:Fraktion“, Stand nur für den aktuellen Tag.
 */
export const unloggedDaily = (() => {
  let day = '';
  const sums = new Map<string, number>();
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };
  const roll = () => {
    const t = today();
    if (t !== day) {
      day = t;
      sums.clear();
    }
  };
  return {
    add(characterId: number, fractionId: number, amount: number): void {
      roll();
      const k = `${characterId}:${fractionId}`;
      sums.set(k, roundMoney((sums.get(k) ?? 0) + amount));
    },
    get(characterId: number, fractionId: number): number {
      roll();
      return sums.get(`${characterId}:${fractionId}`) ?? 0;
    },
    /** Für Tests */
    clear(): void {
      sums.clear();
    },
  };
})();
const fmtMoney = (v: number) => roundMoney(v).toLocaleString('de-DE');
function release(map: Map<number, number>, key: number, amount: number): void {
  const left = (map.get(key) ?? amount) - amount;
  if (left > 0) map.set(key, left);
  else map.delete(key);
}

export async function bankWithdraw(p: IvPlayer, c: Character, amount: number): Promise<void> {
  // FRAKRECHTE 16.12.2026: bisher Rang 10+ → Recht bankWithdraw (Vorgabe 10); unter Rang 10 gilt das Tageslimit von Rang 10 (bank.ts)
  if (c.fractionId < 1 || !memberRight(c, RIGHT_BANK_WITHDRAW) || !nearOwnBank(p, c)) return;
  const f = fractions.get(c.fractionId);
  if (!f) return;
  const reserved = pendingWithdraw.get(f.id) ?? 0;
  if (f.money - reserved - amount < 0) return notify(p, 'red', 'Fraktionsbank', 'So viel Geld ist nicht auf der Fraktionskasse vorhanden!');
  // Tageslimit je Mitglied und Rang (Einstellungen „Fraktionsbank“); 0 = ohne Limit
  const limit = dailyWithdrawLimit(c.fracRank);
  const ownPending = pendingDaily.get(c.characterId) ?? 0;
  pendingWithdraw.set(f.id, reserved + amount);
  pendingDaily.set(c.characterId, ownPending + amount);
  let remaining: number | null = null;
  try {
    if (limit > 0) {
      let today: number;
      try {
        today = await withdrawnToday(db(), f.id, c.characterId);
      } catch (e) {
        // Ohne Tagessumme kein Abheben (sonst ließe ein DB-Fehler das Limit aus)
        log.error('Tageslimit der Fraktionsbank nicht prüfbar', e);
        return notify(p, 'red', 'Fraktionsbank', 'Dein Tageslimit kann gerade nicht geprüft werden. Bitte versuche es später erneut.');
      }
      const left = roundMoney(limit - today - unloggedDaily.get(c.characterId, f.id) - ownPending);
      if (amount > left) {
        return notify(
          p,
          'red',
          'Fraktionsbank',
          left > 0
            ? `Tageslimit: Du kannst heute nur noch ${fmtMoney(left)}$ abheben (Limit für deinen Rang: ${fmtMoney(limit)}$).`
            : `Du hast dein Tageslimit von ${fmtMoney(limit)}$ für heute bereits ausgeschöpft.`,
        );
      }
      remaining = roundMoney(left - amount);
    }
    // Audit 12.12.2026: Deckung atomar in der DB prüfen (parallele Laptop-Käufe buchten sonst ins Minus)
    if (!(await debitFractionMoneyIfCovered(f.id, amount))) return notify(p, 'red', 'Fraktionsbank', 'So viel Geld ist nicht auf der Fraktionskasse vorhanden!');
    c.handTransaction(`Geld von der Fraktionskasse abgehoben! Fraktion: ${f.id}`, amount);
    await db()
      .execute('INSERT INTO `log_fraction_money` (`characterID`, `total`, `amount`, `text`, `fractionID`) VALUES (?, ?, ?, ?, ?)', [c.characterId, f.money, -amount, `${rpName(c)}${WITHDRAW_LOG_SUFFIX}`, f.id])
      .catch((e) => {
        // 12.12.2026: ohne Log-Eintrag fehlte die Abhebung in der Tagessumme (Limit umgehbar) → im Speicher vormerken
        unloggedDaily.add(c.characterId, f.id, amount);
        log.error('Fraktionsgeld-Log nicht geschrieben', e);
      });
  } finally {
    release(pendingWithdraw, f.id, amount);
    release(pendingDaily, c.characterId, amount);
  }
  logService(c, 'bank_withdraw', `${fmtMoney(amount)}$`); // ORGACT 14.12.2026: Protokoll der Leitung (Fraktionsbank)
  notify(p, 'green', 'Fraktionsbank', `Du hast Geld von der Fraktionsbank abgehoben!${remaining !== null ? ` Heute noch möglich: ${fmtMoney(remaining)}$.` : ''}`);
  reportWithdrawToLeadership(c, f, amount);
}

/** 12.12.2026: Abhebungen ab der Melde-Schwelle an die online Fraktionsleitung (ab Melde-Rang, ohne den Abhebenden) */
function reportWithdrawToLeadership(c: Character, f: Fraction, amount: number): void {
  const from = withdrawReportThreshold();
  if (from <= 0 || amount < from) return;
  const minRank = withdrawReportRank();
  const text = `${rpName(c)} (Rang ${c.fracRank}) hat ${fmtMoney(amount)}$ von der Fraktionskasse abgehoben. Kontostand: ${fmtMoney(f.money)}$.`;
  for (const o of characters.values()) {
    if (o === c || !o.loaded || o.fractionId !== f.id || o.fracRank < minRank || !isConnected(o.player)) continue;
    notify(o.player, 'orange', 'Fraktionsbank', text, 20);
  }
  log.info(`Fraktion ${f.id}: ${rpName(c)} hat ${amount}$ abgehoben (Meldeschwelle ${from}$)`);
}
export async function bankDeposit(p: IvPlayer, c: Character, amount: number): Promise<void> {
  // 12.12.2026: Einzahlen auch für Rekruten (Rang 0) – Rang ist für Einzahlungen unerheblich
  if (c.fractionId < 1 || !nearOwnBank(p, c)) return;
  const f = fractions.get(c.fractionId);
  if (!f) return;
  if (c.moneyHand - amount < 0) return notify(p, 'red', 'Fraktionsbank', 'So viel geld hast du nicht bei dir!');
  c.handTransaction(`Geld in die Fraktionskasse eingezahlt! Fraktion: ${f.id}`, -amount);
  await fractionTransaction(f, `${rpName(c)} hat Geld eingezahlt`, amount, c.characterId);
  logService(c, 'bank_deposit', `${fmtMoney(amount)}$`); // ORGACT 14.12.2026: Protokoll der Leitung (Fraktionsbank)
  notify(p, 'green', 'Fraktionsbank', 'Du hast Geld auf die Fraktionsbank eingezahlt!');
}

/* ---------- PressE ---------- */
export const FRACTION_BUCKET_BASE = 400_000;

function pressEBase(p: IvPlayer, c: Character): boolean {
  for (const e of bases.values()) {
    if (dist(p, e) > RANGE_BASE) continue;
    if (e.locked) {
      if (c.fractionId === e.fractionID) notify(p, 'red', 'Information', 'Die Tür ist abgeschlossen!');
      continue;
    }
    const interior = interiorById(e.interiorID);
    if (!interior) continue;
    c.inHouseId = -1;
    c.inFractionBase = e.fractionID;
    c.inFractionBaseId = e.id;
    c.inInterior = true;
    p.dimension = FRACTION_BUCKET_BASE + e.fractionID;
    p.triggerEvent('house_setIPL', interior.ipl);
    c.exitHouseAndJumppoint();
    c.shortFreeze();
    p.position = { x: interior.x, y: interior.y, z: interior.z };
    return true;
  }
  return false;
}

/** Verlassen: am Interior-Eingang der Basis */
function pressEBaseExit(p: IvPlayer, c: Character): boolean {
  if (!c.inInterior || c.inFractionBaseId <= -1) return false;
  const e = bases.get(c.inFractionBaseId);
  const interior = e && interiorById(e.interiorID);
  if (!e || !interior || dist(p, interior) > 1.5) return false;
  if (e.locked) {
    notify(p, 'red', 'Tür', 'Die Tür ist abgeschlossen!');
    return true;
  }
  c.inHouseId = -1;
  c.inFractionBase = -1;
  c.inFractionBaseId = -1;
  c.inStorageId = -1;
  c.inInterior = false;
  p.position = { x: e.x, y: e.y, z: e.z };
  c.exitHouseAndJumppoint();
  p.dimension = 0;
  return true;
}

function pressEInteraction(p: IvPlayer, c: Character): boolean {
  const i = nearOwnInteraction(p, c, RANGE_INTERACTION);
  if (!i) return false;
  p.triggerEvent('player_freeze', true);
  for (const e of MENU_EVENTS) expectCallback(p, e, TTL);
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify(fractionMenu(c, i.fractionID)));
  p.triggerEvent('chat_disable');
  return true;
}

function pressEBank(p: IvPlayer, c: Character): boolean {
  for (const bk of banks) {
    if (dist(p, bk) > RANGE_BANK) continue;
    if (c.fractionId < 1) {
      notify(p, 'red', 'Fraktionsbank', 'Du kannst nicht auf das Konto zugreifen!');
      return true;
    }
    if (bk.fractionID !== c.fractionId) continue;
    const f = fractions.get(c.fractionId);
    if (!f) continue;
    p.triggerEvent('window_show', 'Fractionbank', JSON.stringify({ name: f.name, money: f.money, business: false }));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

/* ---------- Registrierung ---------- */
export function registerFractionCore(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  /** Menüeintrag: nur nach geöffnetem Menü und in der Nähe eines eigenen Fraktionspunkts (SEC-59) */
  const atPoint =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    withChar(async (p: IvPlayer, c: Character, ...a: A) => {
      // Menü bleibt offen: Einträge wieder freigeben (auch wenn der Spieler gerade zu weit weg steht)
      for (const e of MENU_EVENTS) expectCallback(p, e, TTL);
      if (!nearOwnInteraction(p, c)) return;
      await fn(p, c, ...a);
    });
  const opts = { requireExpectation: true };
  onClient('nativeUI_changeDuty', [], atPoint(changeDuty), opts);
  onClient('nativeUI_changespecialDuty', [], atPoint(changeSpecialDuty), opts);
  const sendMenu = (type: LockerCategoryId) =>
    atPoint(async (p, c) => {
      await refreshWeaponFractionMembers(db()); // WAFFEN2: Waffenfraktions-Prüfung (höchstens alle 30 s gezählt)
      const m = equipmentMenu(p, c, type);
      if (m) p.triggerEvent('nativeUI_sendData', JSON.stringify(m));
    });
  onClient('nativeUI_equipment', [], sendMenu(0), opts);
  onClient('nativeUI_weapons', [], sendMenu(1), opts);
  onClient('nativeUI_ammo', [], sendMenu(2), opts);
  onClient('nativeUI_attachments', [], sendMenu(3), opts);
  onClient('nativeUI_upgradeStorage', [], atPoint(upgradeStorage), opts);
  onClient('nativeUI_enterGangwar', [], atPoint((p, c) => enterGangwarAction?.(p, c)), opts);
  onClient(
    'fraction_buy_item',
    [arg.str(512, 1)] as const,
    withChar((p, c, data: string) => {
      expectCallback(p, 'fraction_buy_item', TTL);
      if (nearOwnInteraction(p, c)) buyItem(p, c, data);
    }),
    opts,
  );
  // EQUIPNOTE 19.12.2026: Munitionsmenge aus dem Mengenfenster
  onClient(
    'fraction_buy_ammo',
    [arg.str(16, 0)] as const,
    withChar((p, c, amount: string) => {
      if (nearOwnInteraction(p, c)) buyAmmo(p, c, amount);
      else pendingAmmo.delete(c.characterId);
    }),
    opts,
  );
  onClient('fraction_buy_ammo_cancel', [arg.optional(arg.str(16, 0), '')] as const, withChar((_p, c) => void pendingAmmo.delete(c.characterId)), opts);
  const money = arg.money(0.01, 1_000_000_000);
  onClient('fractionbank_withdraw', [money] as const, withChar(bankWithdraw));
  onClient('fractionbank_deposit', [money] as const, withChar(bankDeposit));

  hooks.characterRespawned.add('fractionBase', (p) => {
    const c = characterOf(p);
    if (c && c.inFractionBaseId > -1) {
      c.inFractionBase = -1;
      c.inFractionBaseId = -1;
      c.inInterior = false;
    }
  });
  onPressE('fractionBaseExit', pressEBaseExit);
  onPressE('fractionBase', pressEBase);
  onPressE('fractionInteraction', pressEInteraction);
  onPressE('fractionBank', pressEBank);
}

/** Für Tests */
export function setFractions(list: Fraction[], pts: { interactions?: Point[]; banks?: Point[]; bases?: BaseEntrance[] } = {}): void {
  fractions.clear();
  for (const f of list) fractions.set(f.id, f);
  interactions.length = 0;
  interactions.push(...(pts.interactions ?? []));
  banks.length = 0;
  banks.push(...(pts.banks ?? []));
  bases.clear();
  for (const e of pts.bases ?? []) bases.set(e.id, e);
}
