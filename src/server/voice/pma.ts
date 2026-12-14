import { randomInt } from 'node:crypto';
import { createLogger } from '../core/logger';
import { players, type IvPlayer } from '../core/player';

/**
 * VOICE 14.12.2026 – Brücke zu pma-voice (resources/[islandv]/pma-voice, unverändert, siehe HERKUNFT.txt; ADR-005).
 *
 * pma-voice selbst wird nicht verändert. Alles läuft über seine Server-Exporte:
 * - setPlayerRadio(src, kanal) / addChannelCheck(kanal, cb) – Funkkanäle,
 * - setPlayerCall(src, kanal) – Telefon (1:1 und Gruppe teilen sich je Gespräch einen Call-Channel).
 *
 * Sicherheit (pma nimmt die Net-Events pma-voice:setPlayerRadio/setPlayerCall von JEDEM Client an):
 * - Funk: Jeder Kanal, den der Server vergibt, bekommt eine Prüfung (addChannelCheck): beitreten darf nur, wem der
 *   Server genau diesen Kanal zugewiesen hat (funkKanal). Kanäle ohne Prüfung sind nie vergeben – dort ist niemand.
 * - Telefon: pma prüft Call-Channels gar nicht. Deshalb sind die Kanalnummern zufällig (1 … 2³¹−1, nicht erratbar),
 *   und der Server gleicht laufend ab: Weicht der von pma gesetzte State-Bag `callChannel`/`radioChannel` vom
 *   Serverzustand ab, wird er sofort (Net-Event) bzw. spätestens im Sekundentakt (syncVoice) zurückgesetzt.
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

/** pma-voice-Exporte oder null, wenn die Ressource nicht läuft */
export function pmaApi(): PmaVoiceApi | null {
  if (override !== undefined) return override;
  if (typeof GetResourceState !== 'function' || GetResourceState(PMA_RESOURCE) !== 'started') return null;
  const ex = (globalThis as unknown as { exports?: Record<string, Record<string, (...a: unknown[]) => unknown> | undefined> }).exports?.[PMA_RESOURCE];
  if (!ex) return null;
  return {
    setPlayerRadio: (src, ch) => void ex.setPlayerRadio!(src, ch),
    setPlayerCall: (src, ch) => void ex.setPlayerCall!(src, ch),
    addChannelCheck: (ch, cb) => void ex.addChannelCheck!(ch, cb),
  };
}

function safe(what: string, fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch (e) {
    log.error(`pma-voice: ${what} fehlgeschlagen`, e);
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
