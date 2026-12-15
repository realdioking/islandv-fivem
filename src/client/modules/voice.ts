import { callLocal, callRemote, onEvent, reportClientError } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent, windows } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { nativeMenuOpen } from './nativeui';
import { configureVoiceFx, initVoiceFx } from './voice-fx';

/**
 * PLY-09 Client: Sprachchat über FiveM-Mumble (Ersatz für module/teamspeak/index.js und YaCA).
 *
 * VOICE 14.12.2026 (ADR-005 umgesetzt): Der Unterbau ist pma-voice (resources/[islandv]/pma-voice; seit VOICESEC
 * 14.12.2026 mit IslandV-Patches, siehe ISLANDV-PATCHES.md: Stimme nur an Spieler-Ziele, nicht mehr in Mumble-Kanäle –
 * kein Mithören per MumbleAddVoiceChannelListen).
 * pma steuert Mumble (Sprachziele, Nähe, Funk-/Telefon-Lautstärke, Submix); dieser Client sagt pma nur noch, was gilt:
 * - Nähe: Reichweite nach eigenem voiceRange (Flüstern 3, Normal 9, Schreien 27, Megafon 63 m; Bestand 2/8/22/40) über
 *   den pma-Export overrideProximityRange (pma-eigene Stufen/F11 aus). Der Server bestimmt voiceRange (Megafon-Recht).
 * - Funk: Kanal setzt der Server (setPlayerRadio). Push-to-Talk: Bestätigt der Server das Drücken (funkPressPushToTalk),
 *   löst dieser Client pma-Funk aus (+radiotalk / -radiotalk; pma-eigene Funktaste per Convar ohne Standardtaste).
 *   Dauerfunk (gibt es in pma nicht): Der Client meldet pma „sendet im Funk“ (pma-voice:setTalkingOnRadio), damit die
 *   Kanalmitglieder ihn in Funk-Lautstärke mit Funk-Effekt hören, und nimmt die Mitglieder als Sprachziel dazu – wie im
 *   Bestand (syncFunk) geht dann alles Gesprochene in den Funk, ohne das Mikrofon dauerhaft zu öffnen.
 * - Telefon/Gruppenanruf: gemeinsamer pma-Call-Channel (setPlayerCall, Server). voice_call/voice_group bleiben für den
 *   Lautsprecher.
 * - Lautsprecher (gibt es in pma nicht, eigene Logik wie bisher): Umstehende hören den Gesprächspartner (leiser) und
 *   sprechen zu ihm; der Gesprächspartner hört die Umstehenden (voice_speakerListeners).
 * - Stumm (tot, /spy, /mute): erzwingt der Server per Mumble-Mute; hier nur, damit kein Funk ausgelöst wird.
 * Nicht übernommen: TeamSpeak-Radiosender (radio_setRadioName/Musikbots) und der feste Raum „IV111L111S111“
 * (laut Bestand „NUR BIS 2021“) – beides hing am TeamSpeak-Server.
 */
// Betreiberwunsch 12.12.2026 (Bestand: 2 / 8 / 22 / 40 m); Megafon 63 m seit Betreiberwunsch 13.12.2026 (vorher 54 m)
export const RANGE: Record<string, number> = { Flüstern: 3, Normal: 9, Schreien: 27, Megafon: 63 };
/** HUD-Stufe (Stats.setVoice) je Reichweite – wie stats_voiceRange des Servers */
export const RANGE_LEVEL: Record<string, number> = { Flüstern: 1, Normal: 2, Schreien: 3, Megafon: 4 };
/*
 * VOICEFIX 15.12.2026 (Betreibermeldung: nur Nähe funktioniert, Handy und Funk nicht): Die Hördistanz
 * (MumbleSetAudioOutputDistance, bisher 63 m) wird nicht mehr gesetzt. Mumble spielt Stimmen jenseits dieser Distanz
 * nicht ab – das trifft auch Funk- und Telefonpartner, die weiter weg sind. pma-voice nennt genau diesen Native in der
 * README als einen, den andere Skripte nicht überschreiben dürfen („breaks pma-voice“). Wie weit jemand in der Nähe
 * gehört wird, bestimmt der Sprecher (pma-Proximity, server.cfg „voice_useSendingRangeOnly true“).
 */
/*
 * VOICESEC 14.12.2026: Sprachziele setzt nur noch pma (gepatcht, Spieler-Ziele statt Kanalziele); Dauerfunk-/
 * Lautsprecher-Ziele gehen über den Export setExtraVoiceTargets – vorher hier direkt auf Sprachziel 1.
 */
const PMA = 'pma-voice';
/** Takt für Abgleich (Reichweite, Lautsprecher-Umkreis, Dauerfunk) – keine Frame-Ticks */
export const VOICE_SYNC_MS = 1000;
/**
 * Dauerfunk-Meldung an pma: Gesamtprüfung 13.12.2026 (Perf., Fund 4) – vorher alle 5 s erneuert; pma verteilt jede
 * Meldung an ALLE Kanalmitglieder (15 Dauerfunker × 40 Mitglieder = 120 Net-Events/s). Jetzt nur bei Zustandswechsel
 * und wenn pma den Zustand verloren haben kann (eigener Kanalbeitritt: pma-voice:syncRadioData, mumbleConnected,
 * pma-Neustart); dazu ein Sicherheitsnetz alle STAY_REFRESH_MS.
 */
export const STAY_REFRESH_MS = 60_000;

let radio: { members: number[]; talking: number[] } = { members: [], talking: [] };
let callPartner = -1;
/** Phase 3 Gruppenanruf: übrige Teilnehmer (voice_group) */
let groupPartners: number[] = [];
/** Phase 3 Lautsprecher: Umstehende des Lautsprechers beim Gesprächspartner (voice_speakerListeners) */
let speakerListeners: number[] = [];
const SPEAKER_RANGE = 4;
const SPEAKER_VOLUME = 0.7;

export function rangeOf(state: string | undefined): number {
  return RANGE[state ?? 'Normal'] ?? 8;
}

/**
 * Sprachreichweite sichtbar machen (Betreiberwunsch 12.12.2026): Nach jedem Wechsel zeigt ein Kreis am Boden um den
 * eigenen Charakter, wie weit man gehört wird (Radius = Reichweite). Er folgt dem Charakter und blendet nach
 * RANGE_RING_MS aus. Der Zeichen-Tick läuft nur, solange der Kreis sichtbar ist.
 */
export const RANGE_RING_MS = 3000;
const RANGE_RING_FADE_MS = 800;
const RANGE_RING_COLOR = { r: 79, g: 140, b: 255 };
let ringRange = 0;
let ringUntil = 0;
let ringTick = 0;
let lastRange: number | null = null;

/** Deckkraft des Kreises zum Zeitpunkt now (0 = vorbei); am Ende weich ausblenden */
export function ringAlpha(now: number, until: number, max = 110): number {
  const left = until - now;
  if (left <= 0) return 0;
  return Math.round(max * Math.min(1, left / RANGE_RING_FADE_MS));
}

function drawRing(): void {
  const alpha = ringAlpha(GetGameTimer(), ringUntil);
  if (alpha <= 0) {
    clearTick(ringTick);
    ringTick = 0;
    return;
  }
  const [x, y, z] = GetEntityCoords(PlayerPedId(), false) as number[];
  const d = ringRange * 2;
  const { r, g, b } = RANGE_RING_COLOR;
  // flacher Zylinder am Boden (Durchmesser = 2 × Reichweite) und eine kräftigere Randlinie
  DrawMarker(1, x!, y!, z! - 0.98, 0, 0, 0, 0, 0, 0, d, d, 0.5, r, g, b, Math.round(alpha * 0.35), false, false, 2, false, null as unknown as string, null as unknown as string, false);
  DrawMarker(25, x!, y!, z! - 0.95, 0, 0, 0, 0, 0, 0, d, d, 1, r, g, b, alpha, false, false, 2, false, null as unknown as string, null as unknown as string, false);
}

/** Kreis für die neue Reichweite zeigen (bei jedem Wechsel, nicht beim ersten Setzen nach dem Einloggen) */
export function onRangeChanged(range: number, now: number): boolean {
  const changed = lastRange !== null && lastRange !== range;
  lastRange = range;
  if (!changed) return false;
  ringRange = range;
  ringUntil = now + RANGE_RING_MS;
  if (!ringTick) ringTick = setTick(drawRing);
  return true;
}

/**
 * Sende ich gerade im Funk? (13.12.2026) Eigener, vom Server gesetzter Zustand (gleiche Regel wie talking() in
 * server/voice/index.ts: Kanal, nicht tot, Dauerbetrieb oder PTT gedrückt).
 */
export function sendingOnRadio(state: Readonly<Record<string, unknown>>): boolean {
  if (state.dead) return false;
  const channel = state.funkKanal === undefined ? -1 : Number(state.funkKanal);
  // bewusst ohne Rückfall auf radio.talking: die Serverliste hinkt bis 1 s nach und hielte das Senden nach dem Loslassen offen
  return channel !== -1 && (state.funkStayOnline === true || state.funkPressPushToTalk === true);
}

/**
 * VOICE 14.12.2026: Was pma im Funk tun soll. ptt = pma-Funk auslösen (+radiotalk, öffnet das Mikrofon wie die
 * pma-Funktaste); stay = Dauerfunk (alles Gesprochene geht in den Funk). Stumm/tot: weder noch.
 */
export function radioIntent(state: Readonly<Record<string, unknown>>): { ptt: boolean; stay: boolean } {
  const channel = state.funkKanal === undefined ? -1 : Number(state.funkKanal);
  const ok = channel !== -1 && !state.dead && state.voiceMuted !== true && state.spy !== true;
  return {
    ptt: ok && state.funkPushToTalk === true && state.funkPressPushToTalk === true,
    stay: ok && state.funkStayOnline === true,
  };
}

/* ---------- pma-voice ---------- */

type PmaExports = Record<string, (...a: unknown[]) => unknown>;
const pmaReady = (): boolean => GetResourceState(PMA) === 'started';
function pma(): PmaExports | null {
  if (!pmaReady()) return null;
  // über globalThis: ein nacktes `exports` könnte der Bundler als CommonJS-Objekt deuten
  return (globalThis as unknown as { exports?: Record<string, PmaExports | undefined> }).exports?.[PMA] ?? null;
}
function pmaCall(name: string, ...args: unknown[]): boolean {
  const api = pma();
  if (!api) return false;
  try {
    api[name]!(...args);
    return true;
  } catch (e) {
    reportClientError(`pma-voice ${name}`, e);
    return false;
  }
}

let appliedRange = -1;
/** Reichweite an pma (overrideProximityRange sperrt zugleich pma-eigenes Durchschalten) */
function applyRange(force = false): void {
  const range = rangeOf(LocalPlayer.state.voiceRange as string | undefined);
  onRangeChanged(range, GetGameTimer());
  // pma setzt beim (Wieder-)Verbinden seine eigene Stufe – dann erneut überschreiben
  const drifted = Math.abs(MumbleGetTalkerProximity() - range) > 0.01;
  if (!force && !drifted && range === appliedRange) return;
  if (pmaCall('overrideProximityRange', range, true)) appliedRange = range;
}

let pttOn = false;
let stayOn = false;
let staySentAt = 0;
/** Gesamtprüfung 13.12.2026: pma kann den Dauerfunk-Zustand verloren haben → beim nächsten Abgleich erneut melden */
let stayResend = false;

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 4): Muss pma-voice:setTalkingOnRadio gesendet werden? Bei Wechsel immer;
 * im Dauerfunk nur nach einem Ereignis, das pmas Zustand zurücksetzt (resend), oder als Sicherheitsnetz.
 */
export function shouldSendStay(want: boolean, on: boolean, sentAt: number, now: number, resend: boolean): boolean {
  if (want !== on) return true;
  return on && (resend || now - sentAt >= STAY_REFRESH_MS);
}
/** Funkzustand an pma geben (nach jeder Änderung der eigenen Funk-State-Bags und im Takt) */
function updateRadio(): void {
  if (!pmaReady()) {
    pttOn = stayOn = false;
    return;
  }
  const want = radioIntent(LocalPlayer.state as unknown as Record<string, unknown>);
  if (want.ptt !== pttOn) {
    pttOn = want.ptt;
    // VOICESEC 14.12.2026: -radiotalk leert im gepatchten pma nicht mehr alle Spieler-Ziele (Neuaufbau inkl. der
    // IslandV-Zusätze) – das frühere Nachtragen von Dauerfunk/Lautsprecher 50 ms danach entfällt
    ExecuteCommand(pttOn ? '+radiotalk' : '-radiotalk');
  }
  const now = GetGameTimer();
  const resend = stayResend;
  stayResend = false;
  if (shouldSendStay(want.stay, stayOn, staySentAt, now, resend)) {
    const changed = want.stay !== stayOn;
    stayOn = want.stay;
    staySentAt = now;
    TriggerServerEvent('pma-voice:setTalkingOnRadio', stayOn);
    if (changed) applyExtras(true);
  }
}

/* ---------- Dauerfunk- und Lautsprecher-Sprachziele (zusätzlich zu pma) ---------- */

let extraTargets = new Set<number>();
/** VOICESEC 14.12.2026: false = letzte Übergabe an pma fehlgeschlagen (pma nicht bereit) → beim nächsten Takt erneut */
let extrasSent = false;
const overridden = new Map<number, number>();

/** Partner von Lautsprechern in meiner Nähe (1:1 speakerPartner, Gruppe speakerGroup) */
function nearbySpeakerVoices(myId: number): Set<number> {
  const out = new Set<number>();
  const me = PlayerId();
  const pos = GetEntityCoords(PlayerPedId(), false) as number[];
  for (const pl of GetActivePlayers() as number[]) {
    if (pl === me) continue;
    const bag = Player(GetPlayerServerId(pl)).state;
    const single = Number(bag.speakerPartner ?? -1);
    const group = Array.isArray(bag.speakerGroup) ? (bag.speakerGroup as unknown[]).map(Number) : [];
    const partners = (single >= 0 ? [single, ...group] : group).filter((id) => Number.isInteger(id) && id >= 0 && id !== myId && id !== callPartner && !groupPartners.includes(id));
    if (partners.length === 0) continue;
    const pp = GetEntityCoords(GetPlayerPed(pl), false) as number[];
    if (Math.hypot(pos[0]! - pp[0]!, pos[1]! - pp[1]!, pos[2]! - pp[2]!) > SPEAKER_RANGE) continue;
    for (const partner of partners) out.add(partner);
  }
  return out;
}

/**
 * VOICESEC 14.12.2026: zusätzliche Spieler-Ziele, die pma nicht kennt – Dauerfunk: alle vom Server gemeldeten
 * Kanalmitglieder (pma nimmt sie nur während +radiotalk dazu); Lautsprecher: Umstehende beim Partner
 * (voice_speakerListeners) und Partner eines nahen Lautsprechers. Nie man selbst.
 */
export function extraVoiceTargets(myId: number, stay: boolean, members: readonly number[], listeners: readonly number[], voices: Iterable<number>): Set<number> {
  const targets = new Set<number>();
  if (stay) for (const id of members) targets.add(id);
  for (const id of listeners) targets.add(id);
  for (const id of voices) targets.add(id);
  targets.delete(myId);
  return targets;
}

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/**
 * Zusätzliche Sprachziele und Lautstärken, die pma nicht kennt (Dauerfunk, Lautsprecher).
 * VOICESEC 14.12.2026: Die Ziele gehen über den pma-Export setExtraVoiceTargets (IslandV-Patch, nur bei Änderung).
 * pma bildet daraus zusammen mit Nähe, Telefon und Funk-PTT das vollständige Spieler-Ziel – ohne Mumble-Kanalziele,
 * damit nichts per MumbleAddVoiceChannelListen mithörbar ist. Vorher setzte dieser Client die Spieler-Ziele selbst und
 * musste sie nach jedem Leeren durch pma (-radiotalk, Gesprächsende) neu eintragen.
 */
function applyExtras(force = false): void {
  const myId = GetPlayerServerId(PlayerId());
  const voices = nearbySpeakerVoices(myId);
  const targets = extraVoiceTargets(myId, stayOn, radio.members, speakerListeners, voices);
  if (force || !extrasSent || !sameSet(targets, extraTargets)) {
    extrasSent = pmaCall('setExtraVoiceTargets', [...targets]);
    extraTargets = targets;
  }

  // Lautstärken nur für Stimmen, die pma nicht selbst führt (Funk-Sendende, Telefon-/Gruppenpartner)
  const pmaManaged = new Set<number>([...radio.talking, ...groupPartners]);
  if (callPartner >= 0) pmaManaged.add(callPartner);
  const loud = new Map<number, number>();
  for (const id of speakerListeners) if (!pmaManaged.has(id)) loud.set(id, 1.0);
  for (const id of voices) if (!pmaManaged.has(id) && !loud.has(id)) loud.set(id, SPEAKER_VOLUME);
  for (const [id, vol] of loud) {
    if (overridden.get(id) === vol) continue;
    MumbleSetVolumeOverrideByServerId(id, vol);
    overridden.set(id, vol);
  }
  for (const id of [...overridden.keys()]) {
    if (loud.has(id)) continue;
    overridden.delete(id);
    if (!pmaManaged.has(id)) MumbleSetVolumeOverrideByServerId(id, -1.0);
  }
}

/** pma-voice (neu) gestartet: Einstellungen übernehmen */
function configurePma(): void {
  if (!pmaReady()) return;
  // eigener Funk-Piepton (Server sound_play police-beep) statt pma-Klicks – sonst doppelt
  pmaCall('setVoiceProperty', 'micClicks', false);
  appliedRange = -1;
  pttOn = false;
  stayOn = false;
  applyRange(true);
  updateRadio();
  applyExtras(true);
  configureVoiceFx();
}

function syncTick(): void {
  try {
    applyRange();
    updateRadio();
    applyExtras();
  } catch (e) {
    reportClientError('voice sync', e);
  }
}

/**
 * FUNKWECHSEL 15.12.2026: Modus fürs Funk-Fenster (true = P2T). Im Kanal gilt der vom Server mit funk_setdata gemeldete
 * Modus (der eigene Merker konnte nach abgelehntem Betreten/Wechsel abweichen), ohne Kanal der eigene Merker
 * (Standard P2T, core/player-state.ts; letzte Wahl gilt bis Sitzungsende wie im Bestand).
 */
export function funkWindowPtt(channel: number, serverPtt: unknown, current: boolean): boolean {
  return channel !== -1 && typeof serverPtt === 'boolean' ? serverPtt : current;
}

/** module/window/funk/index.js: Fenster → Server, Pfeil links/rechts */
function initFunkWindow(): void {
  const kanal = () => (LocalPlayer.state.funkKanal as number | undefined) ?? -1;
  onEvent('funk_setFunkOffline', () => {
    if (kanal() !== -1) callRemote('funk_setFunkOffline');
  });
  onEvent('funk_requestData', () => callRemote('funk_requestData'));
  // FUNKWECHSEL 15.12.2026: „On“ auch im Kanal weiterreichen – der Server wechselt direkt (Rechte für den neuen Kanal
  // prüft er wie beim Betreten; gleicher Kanal ändert nichts). Bestand/Port bis 6afc6b2: im Kanal ignoriert.
  onEvent('funk_setFunkKanal', (canal: unknown, ptt: unknown) => {
    callRemote('funk_setFunkKanal', Math.trunc(Number(canal)), Boolean(ptt));
    player.hasPushToTalk = Boolean(ptt);
  });
  onEvent('funk_changePushToTalk', () => {
    callRemote('funk_changePushToTalk');
    player.hasPushToTalk = !player.hasPushToTalk;
  });
  onEvent('funk_setdata', (data: unknown, ptt: unknown) => {
    const ch = Number(data);
    player.hasPushToTalk = funkWindowPtt(ch, ptt, player.hasPushToTalk);
    callComponent('Funk', 'setData', [ch, player.hasPushToTalk]);
  });
  let lastFunkChannel = 0;
  bindKey('funk_left', 'Funk: Dauer → PTT → aus', 'LEFT', () => {
    // 13.12.2026: Pfeiltasten gehören dem offenen NativeUI-Menü (modules/nativeui.ts) – Funk nicht nebenbei umschalten
    if (funkArrowsBlocked(windows.window, nativeMenuOpen())) return;
    const k = kanal();
    if (k === -1) return;
    if (LocalPlayer.state.funkStayOnline) {
      callLocal('funk_changePushToTalk');
      callRemote('funk_playAnim');
    } else if (LocalPlayer.state.funkPushToTalk) {
      lastFunkChannel = k;
      callLocal('funk_setFunkOffline');
      callRemote('funk_playAnim');
    }
  });
  bindKey('funk_right', 'Funk: aus → PTT → Dauer', 'RIGHT', () => {
    if (funkArrowsBlocked(windows.window, nativeMenuOpen())) return;
    if (kanal() === -1) {
      if (lastFunkChannel > 0) {
        callLocal('funk_setFunkKanal', lastFunkChannel, true);
        callRemote('funk_playAnim');
      }
      return;
    }
    if (LocalPlayer.state.funkPushToTalk && !LocalPlayer.state.funkStayOnline) {
      callLocal('funk_changePushToTalk');
      callRemote('funk_playAnim');
    }
  });
}

/**
 * voice_radio des Servers lesen: Mitglieder/Sendende (Dauerfunk-Sprachziel, Lautstärke-Abgrenzung), Funk-HUD-Teil
 * (Sprecher + Halte-/Ausblendzeit aus funk.hudReleaseHoldMs/-FadeMs, 13.12.2026) als JSON an die UI – geprüft wird dort
 * (hud/funk-hud-logic.js).
 */
export function parseRadio(json: unknown): { radio: { members: number[]; talking: number[] }; hud: string } {
  try {
    const d = JSON.parse(String(json)) as { members?: unknown; talking?: unknown; speakers?: unknown; hud?: unknown };
    return {
      radio: {
        members: Array.isArray(d.members) ? d.members.map(Number) : [],
        talking: Array.isArray(d.talking) ? d.talking.map(Number) : [],
      },
      hud: JSON.stringify({ speakers: Array.isArray(d.speakers) ? d.speakers : [], hud: d.hud && typeof d.hud === 'object' ? d.hud : {} }),
    };
  } catch {
    return { radio: { members: [], talking: [] }, hud: JSON.stringify({ speakers: [], hud: {} }) };
  }
}

const idList = (json: unknown): number[] => {
  try {
    const ids = JSON.parse(String(json)) as unknown;
    return Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
  } catch {
    return [];
  }
};

/**
 * SNAKE 15.12.2026 (Betreiber: „wenn man mit Pfeiltaste links oder rechts will, wechselt er Funk Dauerfunk, P2T, off“):
 * Bei offenem Handy gehören die Pfeiltasten dem Handy (Ringle/Snake und andere Apps) – wie beim NativeUI-Menü.
 */
export function funkArrowsBlocked(openWindow: string, nativeMenu: boolean): boolean {
  return nativeMenu || openWindow === 'Smartphone';
}

export function initVoice(): void {
  initFunkWindow();
  initVoiceFx();
  onEvent('voice_radio', (json: string) => {
    const r = parseRadio(json);
    radio = r.radio;
    // Phase 3 Funk-HUD (hud/FunkHud.vue): Auswahl, Reihenfolge, Farben, Codenamen vom Server; Grau/Ausblenden macht die UI
    callComponent('FunkHud', 'setSpeakers', [r.hud], true);
    applyExtras();
  });
  onEvent('voice_call', (id: number) => {
    callPartner = Number(id);
    if (callPartner < 0) speakerListeners = [];
    applyExtras();
  });
  onEvent('voice_group', (json: string) => {
    groupPartners = idList(json);
    if (groupPartners.length === 0 && callPartner < 0) speakerListeners = [];
    applyExtras();
  });
  onEvent('voice_speakerListeners', (json: string) => {
    speakerListeners = idList(json);
    applyExtras();
  });
  // Gesamtprüfung 13.12.2026 (Perf., Fund 4): eigener (Neu-)Beitritt in einen pma-Funkkanal setzt dort „sendet“ auf
  // false (server/module/radio.lua addPlayerToRadio) → Dauerfunk danach einmal erneut melden statt alle 5 s
  onEvent('pma-voice:syncRadioData', () => {
    stayResend = true;
    setTimeout(updateRadio, 0);
  });
  // VOICESEC 14.12.2026: Das Nachtragen nach pma-voice:removePlayerFromCall entfällt – der gepatchte pma baut das
  // Spieler-Ziel inkl. setExtraVoiceTargets selbst neu auf. Nach einem pma-Neustart übergibt configurePma erneut.
  on('onClientResourceStart', (res: string) => {
    if (res === PMA) setTimeout(configurePma, 2000);
  });
  on('mumbleConnected', () => {
    stayResend = true; // Gesamtprüfung 13.12.2026: nach Mumble-Neuverbindung Dauerfunk erneut melden
    setTimeout(() => {
      applyRange(true);
      updateRadio();
    }, 1500);
  });

  // Eigene State-Bags (setzt nur der Server): sofort an pma weitergeben, nicht erst im Takt
  const ownBag = `player:${GetPlayerServerId(PlayerId())}`;
  for (const key of ['funkPressPushToTalk', 'funkPushToTalk', 'funkStayOnline', 'funkKanal', 'dead', 'voiceMuted', 'spy']) {
    AddStateBagChangeHandler(key, ownBag, () => setTimeout(updateRadio, 0));
  }
  AddStateBagChangeHandler('voiceRange', ownBag, (_bag: string, _key: string, value: unknown) => {
    // HUD auch bei serverseitigem Zurücksetzen (z. B. Megafon nach Dienstende, fraction/core.ts)
    const level = RANGE_LEVEL[String(value)];
    if (level) callComponent('Stats', 'setVoice', [level]);
    setTimeout(() => applyRange(), 0);
  });
  setInterval(syncTick, VOICE_SYNC_MS);
  // pma-voice läuft schon (ensure vor islandv): nach dessen Initialisierung übernehmen
  setTimeout(configurePma, 3000);
}
