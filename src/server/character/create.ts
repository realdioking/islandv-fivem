import type { Queryable } from '../core/db';
import { ITEM_PHONE } from '../inventory/item-effects';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { itemDef } from '../inventory/catalog';
import { STANDARD_MAX_INVENTORY_WEIGHT } from '../inventory/character-inventory';
import type { Transactional } from '../auth/registration';

/**
 * Charakteranlage im Spiel (Betreiberauftrag 13.12.2026, Folge von ADR-036 „First-Connect + Discord“).
 *
 * Im RageMP-Bestand legte der Gameserver keine Charaktere an (Website/UCP; im Backend kein INSERT INTO characters).
 * Seit Accounts beim ersten Verbinden entstehen, sah ein neuer Account eine leere Charakterauswahl. Hier entsteht die
 * Zeile in `characters` mit `created = 0` – danach läuft der bestehende Ablauf für Charaktere ohne Aussehen
 * (lifecycle.selectCharacter → Creator, createChar_complete → Bank-ID/Telefonnummer, Spawn, Intro, Tutorial).
 *
 * Startwerte (Belege im Bericht/CHANGELOG):
 * - Bargeld/Bank, Level, Lizenzen, Hunger/Durst, Payday usw.: Spaltenstandard der Tabelle (`moneyHand` 2500,
 *   `moneyBank` 6500 …) – werden bewusst NICHT im INSERT gesetzt, damit die Datenbank-Vorgabe gilt.
 * - Bank-ID, Telefonnummer, Spawnpunkt, Tutorial: vergibt der Creator-Abschluss (creator.ts finishCreation,
 *   NEW_PLAYER_SPAWN aus NewPlayer.cs, beginTutorialForNewCharacter).
 * - `dienstnummer`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`: NOT NULL ohne Standard (STRICT_TRANS_TABLES) → '' wie
 *   im Bestand für Charaktere ohne Dienstnummer/Callname.
 * - `amount`: Platznummer je Account (UNIQUE `account_id`,`amount`), Bestand 0 → nächste freie Nummer.
 * - Startitems: im Bestand nicht belegt → Einstellungen, Standard keine.
 */
const log = createLogger('character:create');

/* ---------- Einstellungen (/settings, Kategorie „Charakter“) ---------- */

/**
 * Mindestalter: im Bestand nicht belegt. 18 Jahre, weil der Server Waffenschein, Führerscheine, Casino und
 * Fraktionsdienst ohne Altersprüfung anbietet – ein minderjähriger Charakter widerspräche diesen Abläufen.
 */
export const CHAR_MIN_AGE = defineSetting({
  key: 'charCreate.minAge',
  label: 'Charakteranlage: Mindestalter (Jahre)',
  category: 'Charakter',
  type: 'int',
  default: 18,
  min: 0,
  max: 120,
  hint: 'Im RageMP-Bestand nicht festgelegt (Anlage lief über die Website).',
});
/** Höchstalter: im Bestand nicht belegt; 100 Jahre als Plausibilitätsgrenze gegen Tippfehler (z. B. Jahr 1026) */
export const CHAR_MAX_AGE = defineSetting({
  key: 'charCreate.maxAge',
  label: 'Charakteranlage: Höchstalter (Jahre)',
  category: 'Charakter',
  type: 'int',
  default: 100,
  min: 1,
  max: 150,
});

/** Startitems: im Bestand nicht belegt → drei Plätze, Standard 0 = kein Item. 13.12.2026 (Betreiber): Platz 1 = Smartphone (ITEM_PHONE) */
export const START_ITEM_SLOTS = 3;
export const START_ITEMS = Array.from({ length: START_ITEM_SLOTS }, (_, i) => ({
  id: defineSetting({
    key: `charCreate.startItem${i + 1}`,
    label: `Charakteranlage: Startitem ${i + 1} (Item-ID, 0 = keins)`,
    category: 'Charakter',
    type: 'int',
    default: i === 0 ? ITEM_PHONE : 0,
    min: 0,
    max: 100_000,
    hint: 'Nur für im Spiel angelegte Charaktere. Unbekannte IDs werden übersprungen (Log).',
  }),
  amount: defineSetting({
    key: `charCreate.startItem${i + 1}Amount`,
    label: `Charakteranlage: Startitem ${i + 1} – Anzahl`,
    category: 'Charakter',
    type: 'int',
    default: 1,
    min: 1,
    max: 1000,
  }),
}));

/* ---------- Validierung ---------- */

/** Länge je Namensteil (Zeichen). `firstname`/`lastname` sind VARCHAR(64); Zivildienst-Decknamen max. 32. */
export const NAME_MIN = 2;
export const NAME_MAX = 24;

/**
 * Namensregeln (im Bestand keine – die Website legte an; festgelegt 13.12.2026):
 * - nur lateinische Buchstaben inkl. Umlaute/Akzente, innen einzelne `-` oder `'` (Hans-Peter, O'Neill)
 * - kein Leerzeichen: Befehle wie /frakSperre, /suspend trennen Vor- und Nachname am Leerzeichen
 * - 2–24 Zeichen je Teil
 * - Großschreibung: erster Buchstabe (und der nach `-`/`'`) wird großgeschrieben; Namen nur aus Großbuchstaben
 *   (z. B. „MAX“) werden abgelehnt, gemischte Schreibweise (McDonald) bleibt erlaubt
 */
const NAME_RE = /^\p{Script=Latin}+(?:[-']\p{Script=Latin}+)*$/u;

export type NameCheck = { ok: true; value: string } | { ok: false; error: string };

export function normalizeNamePart(raw: string, label: 'Vorname' | 'Nachname'): NameCheck {
  const s = String(raw ?? '')
    .normalize('NFC')
    .trim()
    .replace(/[’`´]/g, "'");
  const len = Array.from(s).length;
  if (len < NAME_MIN || len > NAME_MAX) return { ok: false, error: `${label}: ${NAME_MIN}–${NAME_MAX} Zeichen.` };
  if (!NAME_RE.test(s)) return { ok: false, error: `${label}: nur Buchstaben, ohne Leerzeichen (Bindestrich/Apostroph nur zwischen Buchstaben).` };
  const parts = s.split(/([-'])/);
  for (const part of parts) {
    if (part === '-' || part === "'") continue;
    if (Array.from(part).length > 1 && part === part.toUpperCase()) return { ok: false, error: `${label}: bitte nicht nur Großbuchstaben.` };
  }
  const value = parts.map((part) => (part === '-' || part === "'" ? part : part.charAt(0).toUpperCase() + part.slice(1))).join('');
  return { ok: true, value };
}

export type BirthCheck = { ok: true; value: string; age: number } | { ok: false; error: string };

/**
 * Geburtsdatum aus dem Formular (`YYYY-MM-DD` vom Datumsfeld oder `TT.MM.JJJJ`) → Speicherformat `TT.MM.JJJJ` wie
 * Spaltenstandard ('12.12.2000') und Personalausweis (PersonalID.cs). Echtes Kalenderdatum, Alter in den Grenzen.
 */
export function parseBirthDate(raw: string, now: Date, minAge: number, maxAge: number): BirthCheck {
  const s = String(raw ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
    if (!m) return { ok: false, error: 'Geburtsdatum ungültig.' };
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return { ok: false, error: 'Geburtsdatum ungültig.' };
  let age = now.getFullYear() - y;
  if (now.getMonth() < mo - 1 || (now.getMonth() === mo - 1 && now.getDate() < d)) age--;
  if (date.getTime() > now.getTime() || age < minAge) return { ok: false, error: `Dein Charakter muss mindestens ${minAge} Jahre alt sein.` };
  if (age > maxAge) return { ok: false, error: `Dein Charakter darf höchstens ${maxAge} Jahre alt sein.` };
  const pad = (n: number) => String(n).padStart(2, '0');
  return { ok: true, value: `${pad(d)}.${pad(mo)}.${y}`, age };
}

export interface NewCharacterInput {
  firstname: string;
  lastname: string;
  birthDate: string;
  /** 0 = weiblich, 1 = männlich (Spaltenkommentar `gender`) */
  gender: 0 | 1;
}

export type InputCheck = { ok: true; data: NewCharacterInput } | { ok: false; error: string };

export function validateNewCharacter(raw: { firstname: string; lastname: string; birthDate: string; gender: number }, now = new Date(), minAge = CHAR_MIN_AGE.get(), maxAge = CHAR_MAX_AGE.get()): InputCheck {
  const first = normalizeNamePart(raw.firstname, 'Vorname');
  if (!first.ok) return first;
  const last = normalizeNamePart(raw.lastname, 'Nachname');
  if (!last.ok) return last;
  if (raw.gender !== 0 && raw.gender !== 1) return { ok: false, error: 'Bitte ein Geschlecht wählen.' };
  const birth = parseBirthDate(raw.birthDate, now, minAge, Math.max(minAge, maxAge));
  if (!birth.ok) return birth;
  return { ok: true, data: { firstname: first.value, lastname: last.value, birthDate: birth.value, gender: raw.gender } };
}

/** Eingestellte Startitems (gültige IDs, Gewicht höchstens das Standard-Inventar) */
export function configuredStartItems(): { itemId: number; amount: number }[] {
  const out: { itemId: number; amount: number }[] = [];
  let weight = 0;
  for (const s of START_ITEMS) {
    const itemId = s.id.get();
    if (itemId <= 0) continue;
    const amount = Math.max(1, Math.trunc(s.amount.get()));
    const def = itemDef(itemId);
    if (!def) {
      log.warn(`Startitem ${itemId} unbekannt – übersprungen (Einstellung charCreate.startItem*)`);
      continue;
    }
    if (weight + def.weight * amount > STANDARD_MAX_INVENTORY_WEIGHT) {
      log.warn(`Startitem ${itemId} × ${amount} überschreitet das Inventargewicht – übersprungen`);
      continue;
    }
    weight += def.weight * amount;
    const same = out.find((e) => e.itemId === itemId);
    if (same) same.amount += amount;
    else out.push({ itemId, amount });
  }
  return out;
}

/* ---------- Slots und Anlage ---------- */

export interface CharacterSlots {
  maxCharacters: number;
  characterCount: number;
}

export const canCreate = (s: CharacterSlots): boolean => s.characterCount < s.maxCharacters;

/** Erlaubte (account.maxCharacters, V029, Standard 1) und vorhandene Charaktere */
export async function loadCharacterSlots(q: Queryable, accountId: number, forUpdate = false): Promise<CharacterSlots | null> {
  const [a] = await q.query<{ maxCharacters: number }>(`SELECT \`maxCharacters\` FROM \`account\` WHERE \`id\` = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`, [accountId]);
  if (!a) return null;
  const [c] = await q.query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `characters` WHERE `account_id` = ?', [accountId]);
  return { maxCharacters: Number(a.maxCharacters ?? 1), characterCount: Number(c?.n ?? 0) };
}

export type CreateCharacterResult = { ok: true; characterId: number } | { ok: false; reason: 'account' | 'limit' | 'name' | 'busy' };

const isDuplicate = (e: unknown): boolean => {
  const err = e as { code?: unknown; errno?: unknown } | null;
  return err?.code === 'ER_DUP_ENTRY' || Number(err?.errno) === 1062;
};

class Abort extends Error {
  constructor(readonly reason: 'account' | 'limit' | 'name') {
    super(reason);
  }
}

/**
 * Anlagen laufen prozessweit nacheinander: Die Namensprüfung (Vor- + Nachname) hat keinen eindeutigen Index – zwei
 * gleichzeitige Anlagen desselben Namens von verschiedenen Accounts würden sonst beide durchkommen.
 */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Eine Transaktion: Account-Zeile sperren (FOR UPDATE – Website/zweiter Klick warten), Obergrenze prüfen, Name frei,
 * Charakter einfügen (created = 0), Startitems, Log (log_admin, Typ „Charakteranlage“). Scheitert ein Schritt, wird
 * nichts geschrieben.
 */
export function createCharacter(database: Transactional, accountId: number, accountName: string, input: NewCharacterInput, startItems = configuredStartItems()): Promise<CreateCharacterResult> {
  return serialize(async () => {
    try {
      const characterId = await database.transaction(async (tx) => {
        const slots = await loadCharacterSlots(tx, accountId, true);
        if (!slots) throw new Abort('account');
        if (!canCreate(slots)) throw new Abort('limit');
        const taken = await tx.query('SELECT `id` FROM `characters` WHERE `firstname` = ? AND `lastname` = ? LIMIT 1', [input.firstname, input.lastname]);
        if (taken.length) throw new Abort('name');
        const [slot] = await tx.query<{ next: number }>('SELECT COALESCE(MAX(`amount`) + 1, 0) AS `next` FROM `characters` WHERE `account_id` = ?', [accountId]);
        const r = await tx.execute(
          "INSERT INTO `characters` (`account_id`, `amount`, `birthDate`, `firstname`, `lastname`, `gender`, `created`, `dienstnummer`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`) VALUES (?, ?, ?, ?, ?, ?, 0, '', '', '', '', '')",
          [accountId, Number(slot?.next ?? 0), input.birthDate, input.firstname, input.lastname, input.gender],
        );
        const id = Number(r.insertId);
        if (!id) throw new Error('Kein insertId für neuen Charakter');
        for (const it of startItems) {
          await tx.execute('INSERT INTO `character_inventory` (`character_id`, `item_ID`, `amount`) VALUES (?, ?, ?)', [id, it.itemId, it.amount]);
        }
        const items = startItems.length ? `, Startitems ${startItems.map((i) => `${i.itemId}×${i.amount}`).join(', ')}` : '';
        await tx.execute('INSERT INTO `log_admin` (`accID`, `type`, `text`, `target_account`) VALUES (?, ?, ?, ?)', [
          accountId,
          'Charakteranlage',
          `${accountName} (Acc ${accountId}) hat den Charakter ${input.firstname} ${input.lastname} (ID ${id}, geb. ${input.birthDate}, ${input.gender ? 'männlich' : 'weiblich'}) angelegt (${slots.characterCount + 1}/${slots.maxCharacters})${items}.`.slice(0, 1000),
          accountId,
        ]);
        return id;
      });
      log.info(`Charakter ${characterId} (${input.firstname} ${input.lastname}) für Account ${accountId} angelegt`);
      return { ok: true, characterId };
    } catch (e) {
      if (e instanceof Abort) return { ok: false, reason: e.reason };
      if (isDuplicate(e)) return { ok: false, reason: 'busy' }; // Platznummer parallel vergeben (Website) → erneut versuchen
      throw e;
    }
  });
}

export const CREATE_ERROR_TEXT: Record<Exclude<CreateCharacterResult, { ok: true }>['reason'], string> = {
  account: 'Dein Account wurde nicht gefunden. Bitte verbinde dich neu.',
  limit: 'Du hast bereits die maximale Anzahl an Charakteren.',
  name: 'Dieser Name ist bereits vergeben.',
  busy: 'Gerade nicht möglich, bitte versuche es erneut.',
};
