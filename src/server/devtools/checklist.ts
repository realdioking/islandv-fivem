import { characterOf } from '../character/character';
import { handleChat } from '../chat/chat';
import { canUse, command, commandHandler } from '../chat/registry';
import { setActivityObserver, type ActivityKind } from '../core/activity';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { RateLimiter } from '../../shared/ratelimit';
import { arg } from '../../shared/validation';
import { CHECKLIST_DATA } from './checklist-data';
import {
  CHECKLIST_ID_MAX,
  CHECKLIST_NOTE_MAX,
  CHECKLIST_PIN_MAX,
  CHECKLIST_RUN_MAX,
  CHECKLIST_VALUE_MAX,
  autoTriggerIndex,
  checklistIds,
  cleanNote,
  fillRunTemplate,
  parseRunTemplate,
  parseStatus,
  plainItemText,
  type ChecklistAuto,
  type ChecklistData,
  type ChecklistItem,
  type ChecklistStatus,
  type ChecklistEntry,
  type RunToken,
} from './checklist-model';

/**
 * 13.12.2026 – Ingame-Testcheckliste (Betreiberwunsch „solange man auf dem Testserver ist mit /checkliste öffnen und
 * die Checkliste ingame abarbeiten“).
 *
 * - Nur mit `islandv_testserver true`; sonst „Nur auf dem Testserver verfügbar.“ – jede Aktion prüft das erneut.
 * - Inhalt: docs/TESTCHECKLISTE.md, als Modul checklist-data.ts erzeugt (scripts/gen-testcheckliste.mjs).
 * - Stand teamweit in `test_checklist` (Migration V063): je Punkt Status offen/ok/fehler, Notiz (≤ 255 Zeichen),
 *   wer zuletzt geändert hat und wann. Der Server prüft Kennung (nur bekannte Punkte), Status, Notizlänge, entfernt
 *   Steuerzeichen und begrenzt die Änderungsrate je Spieler.
 * - Live: Wer das Fenster offen hat, bekommt jede Änderung sofort (checklist_update). Das Fenster meldet das Schließen
 *   (checklist_close); beim Verlassen des Servers wird der Spieler ebenfalls ausgetragen. Kein Timer.
 * - Der Stand liegt nach dem ersten Öffnen im Speicher (nur dieser Server schreibt die Tabelle); „Neu laden“ liest die
 *   Tabelle erneut.
 *
 * CHECKAUTO (14.12.2026, Betreiberwunsch; Spec docs/specs/CHECKAUTO-checkliste-automatik.md):
 * - Ausführen: Befehle eines Punkts (Whitelist aus checklist-data: `Backticks` und <!-- run: … -->) per Knopf. Der
 *   Client schickt nur Kennung, Befehlsnummer und Werte für Platzhalter; der Server setzt die Vorlage zusammen, prüft
 *   jeden Wert streng (parseRunTemplate/fillRunTemplate) und führt die Zeile über die normale Chat-Befehlsverarbeitung
 *   (handleChat: canUse + Handler) im Namen des Spielers aus – keine Umgehung von Rechten, kein freier Text.
 * - Automatisch erkannt: Punkte mit <!-- auto: cmd=… event=… hook=… --> werden markiert, sobald ein Spieler den Befehl,
 *   das Client-Event oder den Hook auslöst (zentral über core/activity, nur auf dem Testserver). Gespeichert wird die
 *   erste Erkennung in `test_checklist_auto` (V097), getrennt vom manuellen Status. CHECKLIST2 (16.12.2026, Betreiber):
 *   erkannte Punkte gelten als erledigt und verschwinden aus der Ansicht „Zu testen“ (shared/checklist-view.js); unter
 *   „Erledigt“ lassen sie sich weiter auf Fehler setzen (manueller Status hat Vorrang).
 * - Pins: bis zu CHECKLIST_PIN_MAX Punkte je Account (`test_checklist_pin`, V097) erscheinen im HUD (ChecklistPins),
 *   bis sie abgehakt sind (manuell „ok“ oder automatisch erkannt) – dann löst der Server den Pin selbst.
 */
const log = createLogger('checklist');

export const CHECKLIST_WINDOW = 'TestChecklist';
const TITLE = 'Testcheckliste';
export const TESTSERVER_ONLY = 'Nur auf dem Testserver verfügbar.';

const isTestServer = (): boolean => GetConvar('islandv_testserver', 'false') === 'true';

let data: ChecklistData = CHECKLIST_DATA;
let known = checklistIds(data);
const entries = new Map<string, ChecklistEntry>();
/** CHECKAUTO: Punkt je Kennung (Befehle, Pins, HUD-Text) */
let itemsById = indexItems(data);
/** CHECKAUTO: „cmd:/x“ / „event:x“ / „hook:x“ → Kennungen (Set-Lookup im Beobachter) */
let autoIndex = autoTriggerIndex(data);
/** CHECKAUTO: erste automatische Erkennung je Punkt (Tabelle test_checklist_auto) */
const autos = new Map<string, ChecklistAuto>();
/** CHECKAUTO: Erkennung wird gerade gespeichert (kein zweites INSERT für denselben Punkt) */
const autoPending = new Set<string>();
/** CHECKAUTO: Tabellen aus V097 vorhanden? (false → Erkennung und Pins aus, Checkliste läuft weiter) */
let autoAvailable = true;
/** CHECKAUTO: angepinnte Punkte je Account (nur geladen für Accounts, die online sind bzw. waren) */
const pins = new Map<number, string[]>();
/** CHECKAUTO: Ausführen – 5 am Stück, danach einer je Sekunde */
const runLimit = new RateLimiter(5, 1);

function indexItems(list: ChecklistData): Map<string, ChecklistItem> {
  const map = new Map<string, ChecklistItem>();
  for (const s of list.sections) for (const g of s.groups) for (const i of g.items) map.set(i.id, i);
  return map;
}
let loading: Promise<void> | null = null;
/** Spieler (Server-ID) mit offenem Fenster */
const viewers = new Set<number>();
/**
 * Gesamtprüfung 13.12.2026: Fenster angefordert, aber noch nicht bestätigt. Eingetragen wird erst, wenn das Fenster
 * wirklich offen ist (checklist_opened aus mounted) – der Client verwirft window_show, solange ein anderes Fenster offen
 * ist; vorher bekam so ein Spieler ohne Fenster alle Live-Änderungen.
 */
const pendingOpen = new Set<number>();
/**
 * Gesamtprüfung 13.12.2026: Neu laden (SELECT → Speicher ersetzen) und Speichern (INSERT → Speicher setzen) laufen
 * nacheinander. Vorher leerte ein Neu laden, dessen SELECT vor einem parallelen Speichern lief, danach den Speicher und
 * die gerade gespeicherte Änderung fehlte bis zum nächsten Neu laden.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}
/** Änderungen: 10 am Stück, danach 2 je Sekunde */
const setLimit = new RateLimiter(10, 2);
/** „Neu laden“ (liest die Tabelle): 3 am Stück, danach eins je 5 Sekunden */
const reloadLimit = new RateLimiter(3, 0.2);

interface Row {
  item_id: unknown;
  status: unknown;
  note: unknown;
  character_name: unknown;
  ts: unknown;
}

async function readTable(): Promise<void> {
  const rows = await db().query<Row & Record<string, unknown>>(
    'SELECT `item_id`, `status`, `note`, `character_name`, UNIX_TIMESTAMP(`updated_at`) AS `ts` FROM `test_checklist`',
  );
  entries.clear();
  for (const r of rows) {
    const id = String(r.item_id);
    const status = parseStatus(r.status);
    // Punkte, die es in der Markdown-Datei nicht mehr gibt, bleiben in der Tabelle, werden aber nicht angezeigt
    if (!known.has(id) || !status) continue;
    entries.set(id, { id, status, note: String(r.note ?? ''), by: String(r.character_name ?? ''), at: Math.round(Number(r.ts) * 1000) || 0 });
  }
  await readAutos();
}

/**
 * CHECKAUTO: automatische Erkennungen lesen. Fehlt die Tabelle (V097 noch nicht eingetragen), läuft die Checkliste ohne
 * Erkennung und Pins weiter (einmalige Warnung je Ladevorgang).
 */
async function readAutos(): Promise<void> {
  let rows: (Record<string, unknown> & { item_id: unknown; trigger_key: unknown; character_name: unknown; ts: unknown })[];
  try {
    rows = await db().query(
      'SELECT `item_id`, `trigger_key`, `character_name`, UNIX_TIMESTAMP(`detected_at`) AS `ts` FROM `test_checklist_auto`',
    );
  } catch (e) {
    autoAvailable = false;
    log.warn('Testcheckliste: automatische Erkennung/Pins aus – Tabelle test_checklist_auto fehlt (Migration V097?)', { error: String(e) });
    return;
  }
  autoAvailable = true;
  autos.clear();
  for (const r of rows) {
    const id = String(r.item_id);
    if (!known.has(id)) continue;
    autos.set(id, { id, trigger: String(r.trigger_key ?? ''), by: String(r.character_name ?? ''), at: Math.round(Number(r.ts) * 1000) || 0 });
  }
}

/** Tabelle einmalig laden (bei Fehler beim nächsten Aufruf erneut versuchen) */
function ensureLoaded(): Promise<void> {
  loading ??= serial(readTable).catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

const statesJson = (): string => JSON.stringify({ states: [...entries.values()], autos: [...autos.values()] });

/** CHECKAUTO: ausführbarer Befehl eines Punkts für die Oberfläche (i = Nummer in item.run) */
interface RunView {
  i: number;
  cmd: string;
  tokens: RunToken[];
}

/**
 * CHECKAUTO: ausführbare Befehle je Punkt – nur Vorlagen, die sich zerlegen lassen, deren Befehl registriert ist und
 * die der Spieler laut Register benutzen darf (dieselbe Prüfung wie beim Tippen; ausgeführt wird trotzdem erneut geprüft).
 */
/**
 * Betreiberwunsch 14.12.2026: Befehle mit weitreichender, dauerhafter oder serverweiter Wirkung (Strafen, Charakter
 * löschen/wiederherstellen, Geld/Items erzeugen, Rechte/Einstellungen, Durchsagen, Wartung/Neustart) bekommen in der
 * Checkliste KEINEN „Ausführen“-Knopf – ein Fehlklick wäre nicht rückgängig zu machen. Im Chat bleiben sie normal
 * nutzbar (mit ihren Rechten). Gilt für Anzeige UND Ausführung (serverseitig).
 */
export const CHECKLIST_RUN_BLOCKED: ReadonlySet<string> = new Set([
  '/ban', '/tban', '/unban', '/kick', '/warn', '/unwarn', '/unsuspend',
  '/recreatechar', '/restorechar', '/reviveall', '/refreshvehicles',
  '/givepayday', '/giveitem', '/givemoney', '/announce',
  '/settings', '/rechte', '/acset', '/acrelease', '/acpardon',
  '/wartung', '/restart', '/bildloeschen',
]);

function runViews(p: IvPlayer | undefined): Record<string, RunView[]> {
  const c = p ? characterOf(p) : undefined;
  const out: Record<string, RunView[]> = {};
  for (const item of itemsById.values()) {
    if (!item.run) continue;
    const list: RunView[] = [];
    item.run.forEach((cmd, i) => {
      if (i >= CHECKLIST_RUN_MAX) return;
      const tokens = parseRunTemplate(cmd);
      const name = tokens?.[0]?.kind === 'text' ? tokens[0].text.toLowerCase() : '';
      if (!tokens || !commandHandler(name) || CHECKLIST_RUN_BLOCKED.has(name)) return;
      if (p && (!c || !canUse(p, c, name))) return;
      list.push({ i, cmd, tokens });
    });
    if (list.length) out[item.id] = list;
  }
  return out;
}

/** Fensterdaten: Struktur + aktueller Stand (CHECKAUTO: + Befehle, Erkennungen, eigene Pins, eigene Server-ID) */
export function windowData(p?: IvPlayer): string {
  return JSON.stringify({
    title: data.title,
    noteMax: CHECKLIST_NOTE_MAX,
    sections: data.sections,
    states: [...entries.values()],
    autos: [...autos.values()],
    autoAvailable,
    runs: runViews(p),
    valueMax: CHECKLIST_VALUE_MAX,
    selfId: p ? p.id : 0,
    pins: p && p.accountId !== null ? (pins.get(p.accountId) ?? []) : [],
    pinMax: CHECKLIST_PIN_MAX,
  });
}

function viewersOnline(): IvPlayer[] {
  return players.all().filter((p) => viewers.has(p.id));
}

/** Öffnet die Checkliste. Liefert Fehlertext oder null. */
export async function openChecklist(p: IvPlayer): Promise<string | null> {
  if (!isTestServer()) return TESTSERVER_ONLY;
  try {
    await ensureLoaded();
  } catch (e) {
    log.error('Testcheckliste konnte nicht geladen werden', e);
    return 'Die Checkliste konnte nicht geladen werden.';
  }
  await loadPins(p); // CHECKAUTO: eigene Pins im Fenster anzeigen (Fehler → ohne Pins)
  pendingOpen.add(p.id); // Gesamtprüfung 13.12.2026: Viewer erst nach Bestätigung durch das Fenster (confirmOpened)
  p.triggerEvent('window_show', CHECKLIST_WINDOW, windowData(p));
  return null;
}

/**
 * Gesamtprüfung 13.12.2026: Das Fenster meldet sich nach dem Öffnen (checklist_opened). Nur nach einem /checkliste dieses
 * Spielers. Den Stand noch einmal schicken – Änderungen zwischen window_show und Bestätigung kamen nicht an.
 */
export function confirmOpened(p: IvPlayer): void {
  if (!isTestServer() || !pendingOpen.delete(p.id)) return;
  viewers.add(p.id);
  p.triggerEvent('checklist_setData', statesJson());
}

/** Status/Notiz eines Punkts setzen. Liefert Fehlertext oder null. */
export async function setChecklistItem(p: IvPlayer, id: string, statusRaw: string, noteRaw: string): Promise<string | null> {
  if (!isTestServer()) return TESTSERVER_ONLY;
  const c = characterOf(p);
  if (!c || p.accountId === null) return 'Du bist nicht eingeloggt.';
  if (!setLimit.take(`${p.id}:`)) return 'Zu viele Änderungen auf einmal – bitte kurz warten.';
  if (!known.has(id)) return 'Unbekannter Punkt – bitte die Checkliste neu öffnen.';
  const status = parseStatus(statusRaw);
  if (!status) return 'Ungültiger Status.';
  const note = cleanNote(noteRaw);
  if (note === null) return `Die Notiz ist zu lang (höchstens ${CHECKLIST_NOTE_MAX} Zeichen).`;
  try {
    await ensureLoaded();
    return await serial(() => saveItem(p, id, status, note, c.fullName.slice(0, 64), p.accountId!));
  } catch (e) {
    log.error(`Testcheckliste: Speichern von ${id} fehlgeschlagen`, e);
    return 'Speichern fehlgeschlagen – bitte erneut versuchen.';
  }
}

/** Gesamtprüfung 13.12.2026: Speichern eines Punkts – läuft über serial() (nie parallel zu Neu laden) */
async function saveItem(p: IvPlayer, id: string, status: ChecklistStatus, note: string, by: string, accountId: number): Promise<null> {
  const before = entries.get(id);
  if (before && before.status === status && before.note === note) {
    // nichts zu speichern – nur dem Absender den Stand bestätigen (Entwurf im Fenster wird verworfen)
    p.triggerEvent('checklist_update', JSON.stringify(before));
    return null;
  }
  await db().execute(
    'INSERT INTO `test_checklist` (`item_id`, `status`, `note`, `account_id`, `character_name`) VALUES (?, ?, ?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE `status` = VALUES(`status`), `note` = VALUES(`note`), `account_id` = VALUES(`account_id`), ' +
      '`character_name` = VALUES(`character_name`), `updated_at` = CURRENT_TIMESTAMP',
    [id, status, note, accountId, by],
  );
  const entry: ChecklistEntry = { id, status, note, by, at: Date.now() };
  entries.set(id, entry);
  // Gesamtprüfung 13.12.2026: Absender nicht mehr als Viewer eintragen (nach dem await konnte sein Fenster schon zu
  // sein); er bekommt die Bestätigung trotzdem – der Client reicht sie nur an ein offenes Fenster weiter
  const json = JSON.stringify(entry);
  for (const v of viewersOnline()) v.triggerEvent('checklist_update', json);
  if (!viewers.has(p.id)) p.triggerEvent('checklist_update', json);
  if (status === 'ok') await completePins(id); // CHECKAUTO: abgehakt → aus allen HUDs lösen
  return null;
}

/* ---------- CHECKAUTO 14.12.2026: Befehle ausführen ---------- */

/** Trennzeichen der Werte im Client-Event checklist_run (Werte selbst dürfen keine Leer-/Steuerzeichen enthalten) */
export const RUN_VALUE_SEPARATOR = '\n';

/**
 * Befehl `index` des Punkts `id` mit den Werten für die Platzhalter ausführen. Nur Testserver, nur Befehle aus der
 * Checkliste, Werte streng geprüft; ausgeführt über handleChat (Zugangsprüfung des Registers + Handler) wie getippt.
 * Liefert Fehlertext oder null.
 */
export async function runChecklistCommand(p: IvPlayer, id: string, index: number, valuesRaw: string): Promise<string | null> {
  if (!isTestServer()) return TESTSERVER_ONLY;
  const c = characterOf(p);
  if (!c || p.accountId === null) return 'Du bist nicht eingeloggt.';
  if (!runLimit.take(`${p.id}:`)) return 'Zu viele Befehle auf einmal – bitte kurz warten.';
  const item = known.has(id) ? itemsById.get(id) : undefined;
  if (!item) return 'Unbekannter Punkt – bitte die Checkliste neu öffnen.';
  const template = Number.isInteger(index) && index >= 0 && index < CHECKLIST_RUN_MAX ? item.run?.[index] : undefined;
  const tokens = template ? parseRunTemplate(template) : null;
  const name = tokens?.[0]?.kind === 'text' ? tokens[0].text.toLowerCase() : '';
  if (!tokens || !commandHandler(name)) return 'Dieser Befehl ist hier nicht ausführbar.';
  if (CHECKLIST_RUN_BLOCKED.has(name)) return 'Dieser Befehl ist aus der Checkliste gesperrt – bitte im Chat eingeben.';
  const values = valuesRaw === '' ? [] : valuesRaw.split(RUN_VALUE_SEPARATOR);
  const filled = fillRunTemplate(tokens, values);
  if ('error' in filled) return filled.error;
  if (!canUse(p, c, name)) return 'Diesen Befehl darfst du nicht benutzen.';
  log.info(`Testcheckliste: ${c.fullName} (${p.accountId}) führt aus Punkt ${id} aus: ${filled.message}`);
  await handleChat({ p, c, message: filled.message });
  notify(p, 'blue', TITLE, `Befehl gesendet: ${filled.message}`, 6);
  return null;
}

/* ---------- CHECKAUTO 14.12.2026: automatische Erkennung ---------- */

/**
 * Beobachter für core/activity (nur auf dem Testserver registriert). Läuft bei jedem Befehl/Event/Hook: zuerst ein
 * Map-Lookup – ohne Marker für diesen Auslöser passiert nichts weiter.
 */
export function observeActivity(kind: ActivityKind, name: string, p: IvPlayer): void {
  const key = `${kind}:${name}`;
  const ids = autoIndex.get(key);
  if (!ids || !autoAvailable || !isTestServer()) return;
  for (const id of ids) {
    if (autos.has(id) || autoPending.has(id)) continue;
    const c = characterOf(p);
    if (!c || p.accountId === null) return;
    autoPending.add(id);
    void recordAuto(id, key, p.accountId, c.fullName.slice(0, 64)).finally(() => autoPending.delete(id));
  }
}

async function recordAuto(id: string, trigger: string, accountId: number, by: string): Promise<void> {
  try {
    await ensureLoaded();
    if (!autoAvailable || autos.has(id)) return;
    await serial(async () => {
      if (autos.has(id)) return;
      await db().execute(
        'INSERT IGNORE INTO `test_checklist_auto` (`item_id`, `trigger_key`, `account_id`, `character_name`) VALUES (?, ?, ?, ?)',
        [id, trigger.slice(0, 80), accountId, by],
      );
      const entry: ChecklistAuto = { id, trigger, by, at: Date.now() };
      autos.set(id, entry);
      const json = JSON.stringify(entry);
      for (const v of viewersOnline()) v.triggerEvent('checklist_auto', json);
      log.info(`Testcheckliste: Punkt ${id} automatisch erkannt (${trigger}, ${by})`);
    });
    await completePins(id);
  } catch (e) {
    log.error(`Testcheckliste: automatische Erkennung von ${id} nicht gespeichert`, e);
  }
}

/* ---------- CHECKAUTO 14.12.2026: Pins (HUD) ---------- */

/** Punkt gilt als abgehakt: manuell „ok“, automatisch erkannt oder in der Doku mit [x] */
function isCompleted(id: string): boolean {
  return entries.get(id)?.status === 'ok' || autos.has(id) || itemsById.get(id)?.done === true;
}

/** Pins des Accounts laden (einmal je Sitzung). Unbekannte/abgehakte Punkte werden nicht übernommen. */
async function loadPins(p: IvPlayer): Promise<string[]> {
  const acc = p.accountId;
  if (acc === null || !autoAvailable) return [];
  const cached = pins.get(acc);
  if (cached) return cached;
  try {
    const rows = await db().query<{ item_id: unknown } & Record<string, unknown>>(
      'SELECT `item_id` FROM `test_checklist_pin` WHERE `account_id` = ? ORDER BY `pinned_at`, `item_id`',
      [acc],
    );
    const list = rows.map((r) => String(r.item_id)).filter((id) => known.has(id) && !isCompleted(id)).slice(0, CHECKLIST_PIN_MAX);
    pins.set(acc, list);
    return list;
  } catch (e) {
    log.error('Testcheckliste: Pins konnten nicht geladen werden', e);
    return [];
  }
}

/** HUD- und Fensterdaten der Pins: [{ id, text, section }] */
function pinsJson(acc: number): string {
  const list = (pins.get(acc) ?? []).filter((id) => !isCompleted(id));
  return JSON.stringify(
    list.map((id) => {
      let section = '';
      for (const s of data.sections) if (s.groups.some((g) => g.items.some((i) => i.id === id))) section = s.title;
      return { id, text: plainItemText(itemsById.get(id)?.text ?? ''), section: plainItemText(section, 40) };
    }),
  );
}

function sendPins(p: IvPlayer): void {
  if (p.accountId !== null) p.triggerEvent('checklist_pins', pinsJson(p.accountId));
}

/** Punkt anpinnen (pin = true) oder lösen. Höchstens CHECKLIST_PIN_MAX je Account. Liefert Fehlertext oder null. */
export async function setChecklistPin(p: IvPlayer, id: string, pin: boolean): Promise<string | null> {
  if (!isTestServer()) return TESTSERVER_ONLY;
  const c = characterOf(p);
  if (!c || p.accountId === null) return 'Du bist nicht eingeloggt.';
  const acc = p.accountId;
  if (!setLimit.take(`${p.id}:`)) return 'Zu viele Änderungen auf einmal – bitte kurz warten.';
  if (!known.has(id)) return 'Unbekannter Punkt – bitte die Checkliste neu öffnen.';
  try {
    await ensureLoaded();
    if (!autoAvailable) return 'Anpinnen ist noch nicht verfügbar (Datenbank-Migration V097 fehlt).';
    await loadPins(p);
    const error = await serial(async (): Promise<string | null> => {
      const list = pins.get(acc) ?? [];
      if (pin) {
        if (list.includes(id)) return null;
        if (isCompleted(id)) return 'Dieser Punkt ist bereits abgehakt.';
        if (list.length >= CHECKLIST_PIN_MAX) return `Du kannst höchstens ${CHECKLIST_PIN_MAX} Punkte anpinnen – löse zuerst einen anderen.`;
        await db().execute('INSERT IGNORE INTO `test_checklist_pin` (`account_id`, `item_id`) VALUES (?, ?)', [acc, id]);
        pins.set(acc, [...list, id]);
      } else {
        if (!list.includes(id)) return null;
        await db().execute('DELETE FROM `test_checklist_pin` WHERE `account_id` = ? AND `item_id` = ?', [acc, id]);
        pins.set(acc, list.filter((x) => x !== id));
      }
      return null;
    });
    sendPins(p);
    return error;
  } catch (e) {
    log.error(`Testcheckliste: Pin ${id} nicht gespeichert`, e);
    return 'Speichern fehlgeschlagen – bitte erneut versuchen.';
  }
}

/** Abgehakter Punkt: Pin bei allen Accounts lösen (eine Abfrage), betroffene Spieler bekommen ihr HUD neu */
async function completePins(id: string): Promise<void> {
  const affected: number[] = [];
  for (const [acc, list] of pins) if (list.includes(id)) affected.push(acc);
  if (!autoAvailable) return;
  try {
    await db().execute('DELETE FROM `test_checklist_pin` WHERE `item_id` = ?', [id]);
  } catch (e) {
    log.error(`Testcheckliste: Pins von ${id} nicht gelöst`, e);
    return;
  }
  for (const acc of affected) pins.set(acc, (pins.get(acc) ?? []).filter((x) => x !== id));
  if (!affected.length) return;
  for (const o of players.all()) {
    if (o.accountId === null || !affected.includes(o.accountId)) continue;
    sendPins(o);
    notify(o, 'green', TITLE, 'Angepinnter Punkt ist abgehakt und wurde aus dem HUD entfernt.', 6);
  }
}

/** Stand neu aus der Tabelle lesen und an diesen Spieler schicken. Liefert Fehlertext oder null. */
export async function reloadChecklist(p: IvPlayer): Promise<string | null> {
  if (!isTestServer()) return TESTSERVER_ONLY;
  if (!reloadLimit.take(`${p.id}:`)) return 'Bitte kurz warten, bevor du erneut lädst.';
  try {
    loading = serial(readTable); // Gesamtprüfung 13.12.2026: nicht parallel zu einem Speichern
    await loading;
  } catch (e) {
    loading = null;
    log.error('Testcheckliste konnte nicht neu geladen werden', e);
    return 'Die Checkliste konnte nicht geladen werden.';
  }
  // Gesamtprüfung 13.12.2026: kein viewers.add mehr nach dem await (Fenster evtl. schon zu); der Client zeigt den Stand
  // nur in einem offenen Fenster an
  p.triggerEvent('checklist_setData', statesJson());
  return null;
}

export function registerChecklist(): void {
  command('/checkliste', async ({ p }) => {
    const error = await openChecklist(p);
    if (error) notify(p, 'red', TITLE, error);
  });
  onClient('checklist_set', [arg.str(CHECKLIST_ID_MAX, 1), arg.str(8, 1), arg.str(CHECKLIST_NOTE_MAX * 4)] as const, async (p, id, status, note) => {
    const error = await setChecklistItem(p, id, status, note);
    if (error) notify(p, 'red', TITLE, error);
  });
  onClient('checklist_refresh', [] as const, async (p) => {
    const error = await reloadChecklist(p);
    if (error) notify(p, 'red', TITLE, error);
  });
  onClient('checklist_opened', [] as const, (p) => confirmOpened(p)); // Gesamtprüfung 13.12.2026
  onClient('checklist_close', [] as const, (p) => {
    viewers.delete(p.id);
    pendingOpen.delete(p.id);
  });
  // CHECKAUTO 14.12.2026: Ausführen, Anpinnen, automatische Erkennung, HUD-Pins nach dem Spawn
  onClient(
    'checklist_run',
    [arg.str(CHECKLIST_ID_MAX, 1), arg.int(0, CHECKLIST_RUN_MAX - 1), arg.str((CHECKLIST_VALUE_MAX + 1) * 8)] as const,
    async (p, id, index, values) => {
      const error = await runChecklistCommand(p, id, index, values);
      if (error) notify(p, 'red', TITLE, error);
    },
  );
  onClient('checklist_pin', [arg.str(CHECKLIST_ID_MAX, 1), arg.bool()] as const, async (p, id, pin) => {
    const error = await setChecklistPin(p, id, pin);
    if (error) notify(p, 'red', TITLE, error);
  });
  // Nur auf dem Testserver beobachten – im Normalbetrieb gibt es keinen Beobachter (core/activity: ein Null-Vergleich).
  // Wird der Testserver-Schalter erst im Betrieb gesetzt, beginnt die Erkennung nach dem nächsten Neustart.
  if (isTestServer()) setActivityObserver(observeActivity);
  hooks.characterSpawned.add('checklist-pins', async (p) => {
    if (!isTestServer() || p.accountId === null) return;
    try {
      await ensureLoaded();
    } catch {
      return; // Fehler wurde beim Laden protokolliert; ohne Stand keine Pins
    }
    if ((await loadPins(p)).length) sendPins(p);
  });
  hooks.playerLeaving.add('checklist', (p) => {
    viewers.delete(p.id);
    pendingOpen.delete(p.id);
    setLimit.clear(`${p.id}:`);
    reloadLimit.clear(`${p.id}:`);
    runLimit.clear(`${p.id}:`); // CHECKAUTO
    if (p.accountId !== null) pins.delete(p.accountId); // CHECKAUTO: Cache freigeben, Pins bleiben in der Tabelle
  });
}

/** Nur für Tests: Zustand zurücksetzen, optional mit eigener Liste */
export function resetChecklistForTests(list: ChecklistData = CHECKLIST_DATA): void {
  data = list;
  known = checklistIds(list);
  itemsById = indexItems(list);
  autoIndex = autoTriggerIndex(list);
  autos.clear();
  autoPending.clear();
  autoAvailable = true;
  pins.clear();
  runLimit.clear('');
  entries.clear();
  viewers.clear();
  pendingOpen.clear();
  queue = Promise.resolve();
  loading = null;
  setLimit.clear('');
  reloadLimit.clear('');
}

/** Nur für Tests */
export function checklistViewers(): number[] {
  return [...viewers];
}
