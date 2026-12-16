import { RateLimiter } from '../../shared/ratelimit';
import { parseArgs, ValidationError, type ArgSpec, type ParsedArgs } from '../../shared/validation';
import { failureMark, reportActivity } from './activity';
import { characterIdFor, createLogger, type LogFields } from './logger';
import { players, type IvPlayer } from './player';

/**
 * Netzwerk-Event-Schicht (Ersatz für [RemoteEvent("name")]).
 * Eventnamen bleiben unverändert (ADR-007). Jeder Handler bekommt den aufrufenden Spieler und
 * validierte Argumente; Fehler werden protokolliert und brechen den Server nie ab.
 */
const log = createLogger('events');
const limiter = new RateLimiter(40, 20);
/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 13): zusätzlicher Gesamt-Bucket je Spieler über ALLE Events. Das Limit oben
 * gilt je (Spieler, Event) – über viele verschiedene Eventnamen konnte ein Client je 40er-Burst und 20/s senden.
 * Großzügig bemessen, damit normales Spiel es nie erreicht: Die häufigsten regulären Meldungen sind Munitionsstand
 * (iv:weapon:ammo, Abfrage alle 500 ms, nur bei Änderung), Fahrzeugdaten/-kilometer (je 2,5 s), Funk-/Interaktions-
 * Aktionen auf Tastendruck – zusammen wenige Events/s; Fensteröffnungen erzeugen kurze Spitzen von etwa 5–15 Events.
 * Hier 60 Events/s dauerhaft und 120 als Spitze (2 s Vorrat). Überschreitung: Event verwerfen und gedrosselt loggen
 * (höchstens alle PLAYER_LIMIT_LOG_MS je Spieler, mit Anzahl verworfener Events) – kein Kick.
 */
export const PLAYER_EVENT_BURST = 120;
export const PLAYER_EVENT_RATE = 60;
export const PLAYER_LIMIT_LOG_MS = 10_000;
const playerLimiter = new RateLimiter(PLAYER_EVENT_BURST, PLAYER_EVENT_RATE);
const playerLimitLog = new Map<number, { at: number; dropped: number }>();
function playerLimitExceeded(name: string, player: IvPlayer): void {
  const now = Date.now();
  const s = playerLimitLog.get(player.id);
  if (s && now - s.at < PLAYER_LIMIT_LOG_MS) {
    s.dropped++;
    return;
  }
  const dropped = (s?.dropped ?? 0) + 1;
  playerLimitLog.set(player.id, { at: now, dropped: 0 });
  log.warn(`Gesamt-Ratenlimit: Spieler ${player.id} sendet zu viele Events (verworfen: ${dropped}, zuletzt ${name})`, { ...eventLogFields(name, player), dropped });
}
const registered = new Set<string>();

export interface ClientEventOptions {
  /** Nur nach erfolgreichem Login erlaubt (Standard: true). */
  requireLogin?: boolean;
  /** Nur aufrufbar, wenn der Server das Event zuvor mit expectCallback() freigegeben hat (dynamische Callbacks). */
  requireExpectation?: boolean;
  /** Eigenes Ratenlimit-Gewicht (Standard 1). */
  cost?: number;
  /**
   * Nacheinander mit den übrigen Events desselben Spielers ausführen (Standard: true, siehe „Serialisierung je Spieler“).
   * false nur mit Begründung am Aufruf: sehr häufige, rein synchrone Sync-/Positionsmeldungen oder Abbruch-Events,
   * die einen laufenden (wartenden) Handler desselben Spielers unterbrechen müssen.
   */
  serial?: boolean;
}

export function onClient<S extends readonly ArgSpec<unknown>[]>(
  name: string,
  specs: S,
  handler: (player: IvPlayer, ...args: ParsedArgs<S>) => void | Promise<void>,
  opts: ClientEventOptions = {},
): void {
  if (registered.has(name)) throw new Error(`Event "${name}" ist bereits registriert`);
  registered.add(name);
  const { requireLogin = true, requireExpectation = false, cost = 1, serial = true } = opts;
  onNet(name, (...raw: unknown[]): Promise<void> | undefined => {
    const src = source;
    // Kein Anlegen hier: Events nach playerDropped dürfen keinen neuen Registereintrag erzeugen.
    const player = players.find(src);
    if (!player) return;
    // Gesamtprüfung 13.12.2026: Ablehnungen/Fehler zusätzlich mit Feldern (event, player, accountId, characterId)
    // für strukturiertes Logging (islandv_log_format=json). Nur Kennungen – nie Argumente oder Rohdaten des Clients.
    if (!limiter.take(`${src}:${name}`, cost)) {
      log.warn(`Ratenlimit: ${name} von Spieler ${src}`, eventLogFields(name, player));
      return;
    }
    // Gesamtprüfung 13.12.2026 (Perf., Fund 13): Gesamt-Bucket je Spieler über alle Events
    if (!playerLimiter.take(`${src}:`, cost)) {
      playerLimitExceeded(name, player);
      return;
    }
    if (requireLogin && player.accountId === null) {
      log.debug(`${name} von nicht eingeloggtem Spieler ${src} verworfen`, eventLogFields(name, player));
      return;
    }
    if (requireExpectation && !consumeExpectation(player, name)) {
      log.warn(`Unerwarteter Callback ${name} von Spieler ${src} verworfen`, eventLogFields(name, player));
      return;
    }
    // Prüfungen (Ratenlimit, Login, Erwartung) beim Eingang wie bisher; nur die Ausführung wird eingereiht.
    const run = async (): Promise<void> => {
      // Gesamtprüfung 13.12.2026: Laufzeit messen (ohne Wartezeit in der Schlange), langsame Handler als Warnung.
      // Reine Messung – Ablauf, Rückgabe und Fehlerbehandlung bleiben unverändert.
      const started = Date.now();
      try {
        const args = parseArgs(specs, raw);
        const mark = failureMark(player);
        await handler(player, ...args);
        // CHECKAUTO 14.12.2026: Event lief ohne Ausnahme – nur für die Testcheckliste (ohne Beobachter: no-op)
        // CHECKLIST3 16.12.2026: und ohne Fehlermeldung an den Spieler
        reportActivity('event', name, player, mark);
      } catch (e) {
        if (e instanceof ValidationError) log.warn(`Ungültige Daten für ${name} von Spieler ${src}: ${e.message}`, eventLogFields(name, player));
        else log.error(`Fehler in ${name} (Spieler ${src})`, e, eventLogFields(name, player));
      } finally {
        const ms = Date.now() - started;
        const limit = slowHandlerMs();
        if (limit > 0 && ms > limit) log.warn(`Langsamer Handler: ${name} von Spieler ${src} brauchte ${ms} ms`, { ...eventLogFields(name, player), ms });
      }
    };
    return serial ? enqueueSerial(player.id, name, run) : run();
  });
}

/* ---------- Log-Felder und Laufzeitmessung (Gesamtprüfung 13.12.2026) ---------- */

/** Standardschwelle für „langsamer Handler“ (ms); per Convar `islandv_log_slow_ms` änderbar, 0 = aus. */
export const SLOW_HANDLER_MS = 200;
let slowLimit: number | null = null;

/** Schwelle (Convar beim ersten Gebrauch gelesen). */
export function slowHandlerMs(): number {
  if (slowLimit === null) {
    let v = SLOW_HANDLER_MS;
    try {
      const g = globalThis as { GetConvar?: (n: string, fb: string) => string };
      const raw = typeof g.GetConvar === 'function' ? g.GetConvar('islandv_log_slow_ms', String(SLOW_HANDLER_MS)) : '';
      const n = Number(raw);
      if (String(raw).trim() !== '' && Number.isFinite(n) && n >= 0) v = Math.floor(n);
    } catch {
      // Convar nicht lesbar: Standard behalten
    }
    slowLimit = v;
  }
  return slowLimit;
}
/** Für Tests/Diagnose: Schwelle setzen; `null` = erneut aus der Convar lesen. */
export function setSlowHandlerMs(ms: number | null): void {
  slowLimit = ms;
}

/** Kennungen eines Client-Events für strukturierte Logs (keine Eventargumente, keine Identifier/Tokens). */
function eventLogFields(name: string, player: IvPlayer): LogFields {
  return { event: name, player: player.id, accountId: player.accountId ?? undefined, characterId: characterIdFor(player.accountId) };
}

/* ---------- Serialisierung je Spieler (13.12.2026, Betreiberfreigabe) ----------
 * Asynchrone Handler eines Spielers liefen bisher parallel: Ein Doppelklick oder zwei Events kurz nacheinander
 * konnten sich über ein await hinweg überholen (doppelte Buchung, doppelte Entnahme). Jetzt läuft je Spieler immer nur
 * ein Handler; weitere Events warten in Eingangsreihenfolge. Chat-Befehle (chat_send) laufen über dieselbe Schlange.
 *
 * Kein Deadlock:
 * - Ein Handler kann kein weiteres Client-Event desselben Spielers direkt auslösen (lokale Server-Events tragen keine
 *   Spieler-Quelle und werden oben verworfen); Wiedereintritt in die eigene Schlange ist damit ausgeschlossen.
 * - Wartet ein Handler auf etwas, das erst ein späteres Event desselben Spielers liefert, oder hängt er (DB, Timer),
 *   gibt ein Zeitlimit die Schlange nach SERIAL_TIMEOUT_MS mit Log-Warnung frei; der Handler läuft weiter.
 *   Der Zeitgeber existiert nur, solange tatsächlich Events hinter einem laufenden Handler warten.
 * - Fehler im Handler werden in run() gefangen; die Schlange geht danach immer weiter.
 * Ein Spieler mit leerer Schlange hat keinen Eintrag (kein Speicherwachstum); beim Verlassen werden wartende Events
 * verworfen (clearPlayerEventState). Pro-System-Sperren (withVehicleLock, withChatLock …) bleiben zusätzlich bestehen –
 * sie schützen spielerübergreifend.
 */

/** Höchstdauer, die ein Handler die Schlange seines Spielers blockieren darf (ms). */
export const SERIAL_TIMEOUT_MS = 10_000;
/** Höchstzahl wartender Events je Spieler; darüber wird verworfen (Schutz bei hängendem Handler). */
export const MAX_PENDING_PER_PLAYER = 50;

interface SerialJob {
  name: string;
  run: () => Promise<void>;
  /** Löst das Promise des Aufrufers auf (nach dem Handler oder beim Verwerfen). */
  settle: () => void;
}
interface SerialLane {
  /** Kennung des laufenden Jobs; null = frei */
  current: symbol | null;
  currentName: string;
  since: number;
  waiting: SerialJob[];
  timer: ReturnType<typeof setTimeout> | null;
}
const lanes = new Map<number, SerialLane>();

function enqueueSerial(playerId: number, name: string, run: () => Promise<void>): Promise<void> {
  let lane = lanes.get(playerId);
  if (!lane) {
    lane = { current: null, currentName: '', since: 0, waiting: [], timer: null };
    lanes.set(playerId, lane);
  }
  const l = lane;
  return new Promise<void>((settle) => {
    const job: SerialJob = { name, run, settle };
    if (l.current === null) {
      startJob(playerId, l, job);
      return;
    }
    if (l.waiting.length >= MAX_PENDING_PER_PLAYER) {
      log.warn(`Warteschlange voll: ${name} von Spieler ${playerId} verworfen (${l.currentName} läuft noch)`);
      settle();
      return;
    }
    l.waiting.push(job);
    armTimeout(playerId, l);
  });
}

function startJob(playerId: number, lane: SerialLane, job: SerialJob): void {
  const token = Symbol(job.name);
  lane.current = token;
  lane.currentName = job.name;
  lane.since = Date.now();
  // Der Handler startet synchron (wie ohne Schlange); run() fängt alle Fehler selbst.
  const finish = (): void => {
    job.settle();
    if (lane.current === token) releaseLane(playerId, lane);
  };
  job.run().then(finish, finish);
}

function releaseLane(playerId: number, lane: SerialLane): void {
  if (lane.timer) clearTimeout(lane.timer);
  lane.timer = null;
  lane.current = null;
  if (lanes.get(playerId) !== lane) return; // Spieler hat den Server verlassen
  const next = lane.waiting.shift();
  if (!next) {
    lanes.delete(playerId);
    return;
  }
  startJob(playerId, lane, next);
  if (lane.waiting.length) armTimeout(playerId, lane);
}

function armTimeout(playerId: number, lane: SerialLane): void {
  if (lane.timer || lane.current === null) return;
  const token = lane.current;
  lane.timer = setTimeout(() => {
    lane.timer = null;
    if (lane.current !== token) return;
    log.warn(
      `${lane.currentName} von Spieler ${playerId} läuft seit über ${SERIAL_TIMEOUT_MS / 1000} s – ` +
        `Warteschlange freigegeben (${lane.waiting.length} wartend, der Handler läuft weiter)`,
    );
    releaseLane(playerId, lane);
  }, Math.max(0, lane.since + SERIAL_TIMEOUT_MS - Date.now()));
}

/** Für Tests/Diagnose: laufendes Event und Anzahl wartender Events eines Spielers */
export function serialQueueState(playerId: number): { running: string | null; waiting: number } {
  const lane = lanes.get(playerId);
  return { running: lane?.current ? lane.currentName : null, waiting: lane?.waiting.length ?? 0 };
}

function dropSerialLane(playerId: number): void {
  const lane = lanes.get(playerId);
  if (!lane) return;
  lanes.delete(playerId);
  if (lane.timer) clearTimeout(lane.timer);
  lane.timer = null;
  const dropped = lane.waiting.splice(0);
  for (const job of dropped) job.settle();
  if (dropped.length) log.debug(`${dropped.length} wartende Events von Spieler ${playerId} nach dem Verlassen verworfen`);
}

/* ---------- Dynamische Callbacks (NativeUI, YesNo, Amount, Payment, X-Menü) ---------- */

const expectations = new Map<string, number>();
const key = (p: IvPlayer, name: string) => `${p.id}|${name}`;

/** Erlaubt einem Spieler, das Event `name` innerhalb von ttlMs einmal aufzurufen. */
export function expectCallback(player: IvPlayer, name: string, ttlMs = 5 * 60_000): void {
  expectations.set(key(player, name), Date.now() + ttlMs);
}
function consumeExpectation(player: IvPlayer, name: string): boolean {
  const k = key(player, name);
  const until = expectations.get(k);
  expectations.delete(k);
  return until !== undefined && until >= Date.now();
}

/** Erwartung zurückziehen (z. B. Minigame abgebrochen) – ein später nachgeschobenes Ergebnis zählt dann nicht mehr. */
export function cancelCallback(player: IvPlayer, name: string): boolean {
  return expectations.delete(key(player, name));
}

export function clearPlayerEventState(player: IvPlayer): void {
  limiter.clear(`${player.id}:`);
  playerLimiter.clear(`${player.id}:`); // Gesamtprüfung 13.12.2026: Gesamt-Bucket (Schlüssel „ID:“)
  playerLimitLog.delete(player.id);
  dropSerialLane(player.id);
  for (const k of expectations.keys()) if (k.startsWith(`${player.id}|`)) expectations.delete(k);
}

/* ---------- Server → Client ---------- */

export function emitAll(name: string, ...args: unknown[]): void {
  emitNet(name, -1, ...args);
}
export function emitTo(targets: readonly IvPlayer[], name: string, ...args: unknown[]): void {
  for (const p of targets) p.triggerEvent(name, ...args);
}

export function registeredEventNames(): string[] {
  return [...registered];
}
