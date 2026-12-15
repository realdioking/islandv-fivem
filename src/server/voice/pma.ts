import { randomInt } from 'node:crypto';
import { admitClientReport, detect } from '../anticheat/strikes';
import { characterOf } from '../character/character';
import { createLogger } from '../core/logger';
import { players, type IvPlayer } from '../core/player';

/**
 * VOICE 14.12.2026 – Brücke zu pma-voice (resources/[islandv]/pma-voice, siehe HERKUNFT.txt und ISLANDV-PATCHES.md;
 * ADR-005).
 *
 * Alles läuft über pma-voice (seit 15.12.2026 per lokaler Server-Events statt Exporte, siehe pmaApi):
 * - setPlayerRadio(src, kanal) / addChannelCheck(kanal, cb) – Funkkanäle,
 * - setPlayerCall(src, kanal) – Telefon (1:1 und Gruppe teilen sich je Gespräch einen Call-Channel).
 *
 * Sicherheit:
 * - VOICESEC 14.12.2026: pma-voice ist gepatcht (IslandV-Patch) – der pma-Server lehnt die Net-Events
 *   pma-voice:setPlayerRadio/setPlayerCall von Clients ab; Kanäle setzt allein dieser Server. Jedes solche Event, das
 *   vom Serverzustand abweicht, wird dem Anti-Cheat gemeldet (registerPmaGuards, Stufenmodell, kein Auto-Bann). Der
 *   Abgleich-Anstoß läuft ohne Ratenlimit (eigenes onNet statt onClient): vorher konnte ein Client das Event spammen,
 *   bis das Ratenlimit griff – dann fiel der sofortige Abgleich aus und pma führte ihn bis zum nächsten Takt im Kanal.
 * - Funk: Jeder Kanal, den der Server vergibt, bekommt zusätzlich eine Prüfung (addChannelCheck): beitreten darf nur,
 *   wem der Server genau diesen Kanal zugewiesen hat (funkKanal) – greift auch bei ungepatchtem pma.
 * - Telefon: Kanalnummern zufällig (1 … 2³¹−1, nicht erratbar), und der Server gleicht laufend ab: Weicht der von pma
 *   gesetzte State-Bag `callChannel`/`radioChannel` vom Serverzustand ab, wird er sofort (Net-Event) bzw. spätestens
 *   im Sekundentakt (syncVoice) zurückgesetzt.
 * - Mithören über Mumble-Kanäle (MumbleAddVoiceChannelListen) verhindert der Client-Patch in pma-voice: Stimme geht
 *   nur noch an Spieler-Ziele (siehe docs/specs/VOICE-pma.md, Abschnitt Sicherheit).
 * Ist pma-voice nicht gestartet (Tests, Fehlstart), tut die Brücke nichts.
 */
const log = createLogger('voice');

export const PMA_RESOURCE = 'pma-voice';

export interface PmaVoiceApi {
  setPlayerRadio(src: number, channel: number): void;
  setPlayerCall(src: number, channel: number): void;
  addChannelCheck(channel: number, check: (src: number) => boolean): void;
}

let override: PmaVoiceApi | null | undefined;

/** Für Tests: Export-Mock setzen (null = pma-voice fehlt, undefined = echte Exporte) */
export function setPmaApi(api: PmaVoiceApi | null | undefined): void {
  override = api;
  registeredChecks.clear();
}

/**
 * pma-voice-Anbindung oder null, wenn die Ressource nicht läuft.
 *
 * 15.12.2026 (VPS: „No such export setPlayerRadio in resource pma-voice“, obwohl radio.lua/phone.lua laut Startlog
 * vollständig geladen und die Exporte registriert waren): IslandV läuft mit node_version '22' (c-scripting-node). Ein
 * Exportzugriff braucht einen Rückruf über die Laufzeitgrenze Node → Lua, der dort nicht ankommt. Deshalb laufen die
 * Aufrufe jetzt über lokale Server-Events mit reinen Zahlen (pma-voice IslandV-Patch 8, AddEventHandler – für Clients
 * nicht erreichbar). Die Kanalprüfung führt pma selbst: beitreten darf nur, wem IslandV genau diesen Kanal gesetzt hat –
 * gleichbedeutend mit dem bisherigen Rückruf (expectedRadio), weil IslandV Kanäle nur aus funkKanal setzt. Der
 * `check`-Parameter bleibt für Tests/Mocks und wird über die Brücke nicht übertragen.
 */
export function pmaApi(): PmaVoiceApi | null {
  if (override !== undefined) return override;
  if (typeof GetResourceState !== 'function' || GetResourceState(PMA_RESOURCE) !== 'started') return null;
  return BRIDGE;
}

const fire = (name: string, ...args: number[]): void => {
  const g = globalThis as unknown as { emit?: (n: string, ...a: unknown[]) => void; TriggerEvent?: (n: string, ...a: unknown[]) => void };
  const send = g.emit ?? g.TriggerEvent;
  if (!send) throw new Error('Weder emit noch TriggerEvent verfügbar');
  send(name, ...args);
};

/**
 * VOICEBRIDGE 15.12.2026 (pma-voice Patch 11): /voicediag auf dem VPS – „Telefon Soll ja / pma nein“: IslandV setzte den
 * Call-Channel im Sekundentakt, pma übernahm ihn nie. Zusätzlich zum lokalen Event geht der Wert jetzt über den
 * serverseitigen GlobalState (islandv:call:<Spieler> bzw. islandv:radio:<Spieler>, nicht an Clients repliziert, von
 * Clients nicht schreibbar). pma wendet beide Wege über dieselbe Funktion an; Doppeltes ändert nichts. Der Zähler im
 * Wert sorgt dafür, dass ein erneutes Setzen desselben Kanals (Abgleich) auch als Änderung ankommt.
 */
let bagSeq = 0;
const globalBag = (key: string, ch: number): void => {
  const gs = (globalThis as unknown as { GlobalState?: { set?: (k: string, v: unknown, r: boolean) => void } }).GlobalState;
  if (typeof gs?.set !== 'function') return;
  bagSeq = (bagSeq + 1) % 1_000_000_000;
  gs.set(key, `${ch}:${bagSeq}`, false);
};

/** Zähler der pma-Seite (event, bag, rejected) für /voicediag; '' = pma hat noch nichts empfangen */
export function pmaBridgeStats(): string {
  const gs = (globalThis as unknown as { GlobalState?: Record<string, unknown> }).GlobalState;
  const v = gs?.['islandv:pmaBridge'];
  return typeof v === 'string' ? v : '';
}

const BRIDGE: PmaVoiceApi = {
  setPlayerRadio: (src, ch) => {
    globalBag(`islandv:radio:${src}`, ch);
    fire('islandv:pma:setPlayerRadio', src, ch);
  },
  setPlayerCall: (src, ch) => {
    globalBag(`islandv:call:${src}`, ch);
    fire('islandv:pma:setPlayerCall', src, ch);
  },
  addChannelCheck: (ch) => fire('islandv:pma:addChannelCheck', ch),
};

/** Gleiche Fehlermeldung (Aufrufart ohne Argumente) höchstens einmal je Minute – der Abgleich läuft je Sekunde und
 * würde das Log sonst fluten (VPS 14.12.2026: „No such export …“ im Sekundentakt). */
const lastSafeError = new Map<string, number>();
const SAFE_ERROR_INTERVAL_MS = 60_000;

function safe(what: string, fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch (e) {
    const key = what.replace(/\(.*$/, '') + '|' + String((e as Error)?.message ?? e);
    const now = Date.now();
    if (now - (lastSafeError.get(key) ?? 0) >= SAFE_ERROR_INTERVAL_MS) {
      lastSafeError.set(key, now);
      log.error(`pma-voice: ${what} fehlgeschlagen (gleiche Meldung höchstens 1×/min)`, e);
    }
    return false;
  }
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/* ---------- Funk ---------- */

/**
 * pma-Kanal zu unserem Funkkanal: pma kennt 0 als „kein Funk“, bei uns ist 0 ein gültiger Kanal (Bestand: 0 … 999 999).
 * Daher intern um 1 verschoben; nach außen (UI, Log, HUD) bleibt die Kanalnummer unverändert.
 */
export const pmaRadioChannel = (funkKanal: number): number => (funkKanal < 0 ? 0 : funkKanal + 1);

/** Funkkanal laut Server (funkKanal) als pma-Kanal; 0 = kein Funk */
export function expectedRadio(p: IvPlayer): number {
  const raw = p.serverShared('funkKanal');
  const ch = raw === undefined ? -1 : Number(raw);
  return Number.isInteger(ch) ? pmaRadioChannel(ch) : 0;
}

const registeredChecks = new Set<number>();
/** zuletzt an pma gemeldeter Funkkanal je Spieler (falls der State-Bag noch nicht da ist) */
const appliedRadio = new Map<number, number>();

function ensureChannelCheck(api: PmaVoiceApi, ch: number): void {
  if (ch <= 0 || registeredChecks.has(ch)) return;
  const ok = safe(`addChannelCheck(${ch})`, () =>
    api.addChannelCheck(ch, (src: number) => {
      const p = players.find(src);
      return !!p && expectedRadio(p) === ch;
    }),
  );
  if (ok) registeredChecks.add(ch);
}

/** Funkkanal des Spielers an pma übergeben (nach jeder Änderung von funkKanal) */
export function applyRadio(p: IvPlayer, api: PmaVoiceApi | null = pmaApi()): void {
  // Gesamtprüfung 13.12.2026 (Perf.): der Abgleich reicht die einmal je Takt geholte API durch
  if (!api) return;
  const ch = expectedRadio(p);
  ensureChannelCheck(api, ch);
  if (safe(`setPlayerRadio(${p.id}, ${ch})`, () => api.setPlayerRadio(p.id, ch))) appliedRadio.set(p.id, ch);
}

/* ---------- Telefon ---------- */

/** Gespräch (Schlüssel z. B. „c:1-2“ oder „g:17“) → Call-Channel */
const callChannels = new Map<string, number>();
/** Gespräch → Server-IDs der Teilnehmer */
const callMembers = new Map<string, Set<number>>();
/** Server-ID → Call-Channel laut Server */
const expectedCall = new Map<number, number>();
let random = (): number => randomInt(1, 2_147_483_647);

/** Für Tests: Zufallsquelle ersetzen */
export function setCallChannelRandom(fn?: () => number): void {
  random = fn ?? (() => randomInt(1, 2_147_483_647));
}

function allocateChannel(): number {
  const used = new Set(callChannels.values());
  for (let i = 0; i < 100; i++) {
    const ch = random();
    if (ch > 0 && !used.has(ch)) return ch;
  }
  throw new Error('Kein freier Call-Channel gefunden');
}

/** Call-Channel eines Spielers laut Server (0 = kein Gespräch) */
export const expectedCallOf = (id: number): number => expectedCall.get(id) ?? 0;
/** Für Tests */
export const callChannelOf = (key: string): number | undefined => callChannels.get(key);

/**
 * Teilnehmer eines Gesprächs setzen. Neue Teilnehmer kommen in den gemeinsamen Call-Channel, ausgeschiedene verlassen
 * ihn; eine leere Liste beendet das Gespräch und gibt den Kanal frei.
 */
export function setCallGroup(key: string, ids: readonly number[]): void {
  const next = new Set(ids);
  const prev = callMembers.get(key) ?? new Set<number>();
  let ch = callChannels.get(key);
  if (next.size > 0 && ch === undefined) {
    ch = allocateChannel();
    callChannels.set(key, ch);
  }
  const api = pmaApi();
  for (const id of prev) {
    if (next.has(id)) continue;
    if (expectedCall.get(id) === ch) {
      expectedCall.delete(id);
      if (api) safe(`setPlayerCall(${id}, 0)`, () => api.setPlayerCall(id, 0));
    }
  }
  if (next.size === 0 || ch === undefined) {
    callMembers.delete(key);
    callChannels.delete(key);
    return;
  }
  for (const id of next) {
    if (expectedCall.get(id) === ch && prev.has(id)) continue;
    expectedCall.set(id, ch);
    if (api) safe(`setPlayerCall(${id}, ${ch})`, () => api.setPlayerCall(id, ch!));
  }
  callMembers.set(key, next);
}

/** Schlüssel eines 1:1-Gesprächs (unabhängig von der Reihenfolge) */
export const pairKey = (a: number, b: number): string => `c:${Math.min(a, b)}-${Math.max(a, b)}`;

/* ---------- Abgleich ---------- */

/**
 * Abgleich eines Spielers mit pma (State-Bags `radioChannel`/`callChannel` setzt pma serverseitig). Abweichung =
 * Client hat selbst einen Kanal gewählt (pma-Net-Event) oder pma wurde neu gestartet → Serverzustand erneut setzen.
 */
export function reconcilePlayer(p: IvPlayer, api: PmaVoiceApi | null = pmaApi()): void {
  // Gesamtprüfung 13.12.2026 (Perf.): syncVoice holt die API einmal je Takt und reicht sie durch – vorher je Spieler
  // GetResourceState + Exportzugriff + neues Objekt mit Closures (200 Spieler → 200× pro Sekunde)
  if (!api) return;
  const radio = expectedRadio(p);
  const radioNow = num(p.getShared('radioChannel') ?? appliedRadio.get(p.id));
  if (radioNow !== radio || appliedRadio.get(p.id) !== radio) {
    if (radioNow !== radio && radioNow !== 0) log.warn(`Funkkanal von Spieler ${p.id} weicht ab (pma ${radioNow}, Server ${radio}) – zurückgesetzt`);
    applyRadio(p, api);
  }
  const call = expectedCallOf(p.id);
  const callNow = num(p.getShared('callChannel'));
  if (callNow !== call) {
    if (callNow !== 0) log.warn(`Call-Channel von Spieler ${p.id} weicht vom Server ab – zurückgesetzt`);
    safe(`setPlayerCall(${p.id}, ${call})`, () => api.setPlayerCall(p.id, call));
  }
}

const pending = new Set<number>();
/** Nach einem pma-Net-Event des Clients: Abgleich im nächsten Durchlauf (nach dem Handler von pma) */
export function scheduleReconcile(src: number): void {
  if (pending.has(src)) return;
  pending.add(src);
  setTimeout(() => {
    pending.delete(src);
    const p = players.find(src);
    if (p) reconcilePlayer(p);
  }, 0);
}

/* ---------- VOICESEC 14.12.2026: Client-Events von pma, Neustart von pma ---------- */

export type PmaChannelKind = 'radio' | 'call';
/** AC-Prüfung (anticheat/strikes.ts) für manipulierte pma-Kanal-Events */
export const AC_DETECTOR_VOICE = 'voice';

/** Kanal, den der Server für diesen Spieler vorsieht (pma-Zählung: 0 = kein Funk/Gespräch) */
export const expectedChannel = (kind: PmaChannelKind, p: IvPlayer): number => (kind === 'radio' ? expectedRadio(p) : expectedCallOf(p.id));

/**
 * Weicht ein vom Client gesendeter pma-Kanal vom Serverzustand ab? pma wandelt mit tonumber – Zahl oder Ziffernfolge
 * zählt als Kanal, alles andere (Objekt, Bool, leer) ist immer eine Abweichung.
 */
export function pmaEventDeviates(kind: PmaChannelKind, p: IvPlayer, raw: unknown): boolean {
  if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim() !== '')) return true;
  const n = Number(raw);
  return !Number.isFinite(n) || n !== expectedChannel(kind, p);
}

/** Kanalwert fürs Log ohne Rohdaten des Clients (nur Zahl oder Typ) */
const describeRaw = (raw: unknown): string => (typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : `<${typeof raw}>`);

/**
 * Ein Client hat pma-voice:setPlayerRadio/setPlayerCall gesendet. IslandV-Clients tun das nie (pma-Client gepatcht);
 * weicht der Wert vom Serverzustand ab, ist es eine Manipulation → Anti-Cheat (Stufe „leicht“, je Account und Art
 * höchstens alle 30 s – admitClientReport; danach gilt das Stufenmodell, kein Auto-Bann). Unabhängig davon wird der
 * Abgleich angestoßen (falls pma ungepatcht wäre und den Kanal übernommen hätte).
 */
export function handlePmaChannelEvent(kind: PmaChannelKind, src: number, raw: unknown, now = Date.now()): void {
  const p = players.find(src);
  if (!p) return;
  scheduleReconcile(p.id);
  if (!pmaEventDeviates(kind, p, raw)) return;
  const c = characterOf(p);
  const event = kind === 'radio' ? 'pma-voice:setPlayerRadio' : 'pma-voice:setPlayerCall';
  if (!c || !c.loaded) {
    log.debug(`${event} von Spieler ${src} ohne geladenen Charakter verworfen`);
    return;
  }
  const suppressed = admitClientReport(c.accountId, `voice_${kind}`, now);
  if (suppressed === null) return;
  const extra = suppressed > 0 ? ` (+${suppressed} weitere seit der letzten Meldung)` : '';
  void detect(c, AC_DETECTOR_VOICE, 'soft', `${event}(${describeRaw(raw)}) ohne Serverfreigabe, Server: ${expectedChannel(kind, p)}${extra}`, now).catch((e) =>
    log.error('Anti-Cheat-Meldung (Voice) fehlgeschlagen', e),
  );
}

/** Wartezeit nach dem Start von pma-voice: pma legt in seinem ersten Thread-Durchlauf voiceData aller Spieler neu an */
export const PMA_RESYNC_DELAY_MS = 1000;

/**
 * pma-voice wurde (neu) gestartet: pma hat Funk-/Call-Daten und Kanalprüfungen verloren, die State-Bags der Spieler
 * stehen aber noch auf den alten Kanälen (der Abgleich sähe beim Telefon keine Abweichung). Früher schickte der
 * pma-Client die Kanäle neu (Net-Event) – das ist mit dem Patch abgelehnt, daher stellt der Server alles selbst her.
 */
export function resyncAfterPmaStart(api: PmaVoiceApi | null = pmaApi()): void {
  registeredChecks.clear();
  appliedRadio.clear();
  if (!api) return;
  for (const p of players.all()) {
    applyRadio(p, api);
    const call = expectedCallOf(p.id);
    if (call !== 0) safe(`setPlayerCall(${p.id}, ${call})`, () => api.setPlayerCall(p.id, call));
  }
  log.info('pma-voice gestartet – Funk- und Call-Channels wiederhergestellt');
}

/**
 * Eigene onNet-Handler (bewusst ohne core/events-Ratenlimit): Sie stoßen nur den Abgleich an (je Spieler höchstens
 * einmal je Durchlauf) und melden dem Anti-Cheat gedrosselt – ein Spammer kann den Abgleich so nicht mehr aushebeln.
 */
export function registerPmaGuards(): void {
  onNet('pma-voice:setPlayerRadio', (raw: unknown) => handlePmaChannelEvent('radio', Number(source), raw));
  onNet('pma-voice:setPlayerCall', (raw: unknown) => handlePmaChannelEvent('call', Number(source), raw));
  on('onServerResourceStart', (res: string) => {
    if (res === PMA_RESOURCE) setTimeout(() => resyncAfterPmaStart(), PMA_RESYNC_DELAY_MS);
  });
}

/** Beim Verlassen: Merker leeren (pma räumt Funk/Telefon selbst bei playerDropped auf) */
export function forgetPlayer(id: number): void {
  appliedRadio.delete(id);
  expectedCall.delete(id);
  pending.delete(id);
  for (const [key, set] of callMembers) {
    if (!set.delete(id)) continue;
    if (set.size === 0) {
      callMembers.delete(key);
      callChannels.delete(key);
    }
  }
}

/** Für Tests */
export function resetPmaState(): void {
  appliedRadio.clear();
  callChannels.clear();
  callMembers.clear();
  expectedCall.clear();
  pending.clear();
  registeredChecks.clear();
}
