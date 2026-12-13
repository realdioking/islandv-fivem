import { characterOf } from '../character/character';
import { command } from '../chat/registry';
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
  checklistIds,
  cleanNote,
  parseStatus,
  type ChecklistData,
  type ChecklistStatus,
  type ChecklistEntry,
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
 */
const log = createLogger('checklist');

export const CHECKLIST_WINDOW = 'TestChecklist';
const TITLE = 'Testcheckliste';
export const TESTSERVER_ONLY = 'Nur auf dem Testserver verfügbar.';

const isTestServer = (): boolean => GetConvar('islandv_testserver', 'false') === 'true';

let data: ChecklistData = CHECKLIST_DATA;
let known = checklistIds(data);
const entries = new Map<string, ChecklistEntry>();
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
}

/** Tabelle einmalig laden (bei Fehler beim nächsten Aufruf erneut versuchen) */
function ensureLoaded(): Promise<void> {
  loading ??= serial(readTable).catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

const statesJson = (): string => JSON.stringify({ states: [...entries.values()] });

/** Fensterdaten: Struktur + aktueller Stand */
export function windowData(): string {
  return JSON.stringify({ title: data.title, noteMax: CHECKLIST_NOTE_MAX, sections: data.sections, states: [...entries.values()] });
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
  pendingOpen.add(p.id); // Gesamtprüfung 13.12.2026: Viewer erst nach Bestätigung durch das Fenster (confirmOpened)
  p.triggerEvent('window_show', CHECKLIST_WINDOW, windowData());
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
  return null;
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
  hooks.playerLeaving.add('checklist', (p) => {
    viewers.delete(p.id);
    pendingOpen.delete(p.id);
    setLimit.clear(`${p.id}:`);
    reloadLimit.clear(`${p.id}:`);
  });
}

/** Nur für Tests: Zustand zurücksetzen, optional mit eigener Liste */
export function resetChecklistForTests(list: ChecklistData = CHECKLIST_DATA): void {
  data = list;
  known = checklistIds(list);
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
