import { arg } from '../../shared/validation';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, players, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { db } from '../core/db';
import { onCallVoice } from '../phone/calls';
import { can, defineRights } from '../core/rights';
import { Fraction, STATE_AND_MEDIC_FRACTIONS, STATE_FRACTIONS } from '../../shared/fractions';
import { hooks } from '../core/hooks';
import { defineSetting } from '../core/server-settings';
import { specialDutyName } from '../death/medic-calls';
import { applyRadio, forgetPlayer, pairKey, pmaApi, reconcilePlayer, registerPmaGuards, resetPmaState, setCallGroup } from './pma';
import { applyMute, desiredMute, registerVoiceMute, resetVoiceMute } from './mute';
import { registerVoiceFx, resetVoiceFx } from './fx';

const R = defineRights('Funk', {
  adminChannel: { label: 'Admin-Funkkanal betreten', minRank: 3 },
});

/**
 * PLY-09 Sprachchat & Funk mit dem in FiveM eingebauten Sprachchat (Mumble) statt YaCA/TeamSpeak
 * (Betreiberentscheidung). Quellen: RemoteEvent/Funk/FunkEvent.cs, Keypress/PressF4Event.cs, Bridge/YacaVoiceServer.cs,
 * module/teamspeak/index.js, module/window/funk/index.js.
 *
 * - Reichweite (Taste Y, SharedData voiceRange): Flüstern 3 m, Normal 9 m, Schreien 27 m, Megafon 63 m (Client; 12.12.2026, Megafon 13.12.2026; Bestand 2/8/22/40).
 * - Tote und /spy-Admins sind stumm (Bestand: Client hörte sie nicht; jetzt serverseitig MumbleSetPlayerMuted bzw.
 *   Client-Lautstärke 0).
 * - Funk (Item 22, F4): Kanal betreten (Push-to-Talk oder Dauerbetrieb), Pfeil runter spricht, Piepton an den Kanal.
 *   Wer im selben Kanal sendet, ist für die anderen hörbar – der Server meldet jedem Kanalmitglied die Mitglieder
 *   und die gerade Sendenden (voice_radio), weil weit entfernte Spieler auf dem Client nicht bekannt sind.
 * - Telefon: angenommener Anruf verbindet beide (voice_call), Auflegen trennt.
 *
 * VOICE 14.12.2026 (ADR-005 umgesetzt): Unterbau ist jetzt pma-voice statt eigener Sprachziel-Steuerung im Client.
 * Kanalrechte, Funk-HUD, PTT/Dauerfunk-Zustand und Töne bleiben hier; die Zuordnung an pma (setPlayerRadio,
 * setPlayerCall, Kanalprüfung, Abgleich) macht ./pma.ts, Stummschalten ./mute.ts, Effekte/Lautstärke ./fx.ts.
 *
 * Abweichungen:
 * - SEC-79: checkFractionCanal endete mit „return true“ – jeder Spieler mit Funkgerät konnte jeden Fraktions-,
 *   Staats- (100–110, 911) und Sondereinheitskanal (990–999) abhören. Port: diese Bereiche nur mit den im Bestand
 *   genannten Rechten; alle übrigen Kanäle bleiben frei.
 * - SEC-80: funk_activateFunk/changePushToTalk prüften den Kanal nicht – „funkPressPushToTalk“ ließ sich auch ohne
 *   Kanal setzen. Port: nur mit Kanal.
 */
const log = createLogger('voice');

export const ITEM_RADIO = 22;
export const ADMIN_CHANNEL = 1337;
const RADIO_SYNC_MS = 1000;
/** Phase 3 Funk-HUD: Standard für funk.hudMaxNames (Betreiberwunsch 13.12.2026: „nur 5 Namen gleichzeitig“) */
export const HUD_MAX_SPEAKERS = 5;
/** Ab diesem Fraktionsrang erscheint das Leitungssymbol (wie fraction/member-rights LEADER_RANK) */
const HUD_LEADER_RANK = 10;

/** Fraktionsinterner Kanal: Fraktion × 1000 bis + 10 (Staats-, Sondereinheits- und freie Kanäle nicht) */
export const isFractionChannel = (ch: number): boolean => ch >= 1000 && ch % 1000 <= 10;
/**
 * Geschlossene Kanäle (nur mit Berechtigung betretbar): Fraktionskanäle, Staatskanäle 100–110 und 911, Spezialkanäle
 * 990–999, Admin-Kanal. Dort zeigt das Funk-HUD immer Namen (12.12.2026: vorher nur Fraktionskanäle – im gemeinsamen
 * Staatsfunk blieb das HUD leer). Öffentliche Kanäle: siehe S_HUD_NAMES_OPEN.
 */
export const isClosedChannel = (ch: number): boolean =>
  isFractionChannel(ch) || (ch >= 100 && ch <= 110) || ch === 911 || (ch >= 990 && ch <= 999) || ch === ADMIN_CHANNEL;

/**
 * Betreiberwunsch 13.12.2026 „Beim Funken wird der Name nicht im HUD angezeigt“: getestet wurde in Kanal 200 (log_funk),
 * einem öffentlichen Kanal – dort lieferte der Server bewusst keine Namen (Festlegung 12.12.2026 „öffentliche Kanäle
 * anonym“). Der Bestand hatte kein eigenes Funk-HUD (YaCA/TeamSpeak, kein Sprechername in IslandV-Client/-Frontend);
 * angezeigt wird wie im Port-HUD „Vorname Nachname“. Standard jetzt: Namen in allen Kanälen, im Panel abschaltbar.
 */
const S_HUD_NAMES_OPEN = defineSetting({
  key: 'funk.hudNamesOpenChannels',
  label: 'Funk-HUD: Sprechernamen auch in öffentlichen Kanälen',
  category: 'Funk',
  hint: 'An: jeder Kanal zeigt „Vorname Nachname“ der Sprechenden. Aus: nur geschlossene Kanäle (Fraktion, Staat 100–110/911, 990–999, Admin)',
  type: 'bool',
  default: true,
});
export const hudShowsNames = (ch: number): boolean => ch !== -1 && (isClosedChannel(ch) || S_HUD_NAMES_OPEN.get());

/*
 * Betreiberwunsch 13.12.2026 „Namen in Fraktionsfarbe, Special-Duty mit Codename in Schwarz, nach dem Funken grau und
 * zügig ausblenden, höchstens 5 Namen, wer am meisten redet zuerst“.
 *
 * Priorität serverseitig (Begründung): Nur der Server kennt alle Sende-Wechsel aller Kanalmitglieder (activate/deactivate/
 * Dauerfunk, auch weit entfernte Spieler) zuverlässig; ein Client sähe nur, was ihm gemeldet wird. Außerdem verlassen so
 * nur die höchstens funk.hudMaxNames angezeigten Namen den Server – Namen weiterer Sprecher gehen nicht an Clients.
 * Netzlast: Die Sprechzeiten selbst werden nicht übertragen, nur die daraus folgende Reihenfolge; gesendet wird wie
 * bisher nur bei Änderung (Start/Stopp/Wechsel, Ablauf des Ausblendens, Reihenfolgewechsel – höchstens im Sekundentakt).
 */
const S_HUD_MAX = defineSetting({
  key: 'funk.hudMaxNames',
  label: 'Funk-HUD: höchstens angezeigte Namen',
  category: 'Funk',
  hint: 'So viele Sprecher zeigt das Funk-HUD gleichzeitig; Sendende vor Ausblendenden, sonst wer zuletzt am meisten gesprochen hat',
  type: 'int',
  default: HUD_MAX_SPEAKERS,
  min: 1,
  max: 10,
});
const S_HUD_HOLD = defineSetting({
  key: 'funk.hudReleaseHoldMs',
  label: 'Funk-HUD: Name nach dem Funken grau stehen lassen (ms)',
  category: 'Funk',
  hint: 'Nach PTT-Loslassen bzw. Ende des Dauerfunks bleibt der Name so lange grau stehen, danach blendet er aus',
  type: 'int',
  default: 1500,
  min: 0,
  max: 10_000,
});
const S_HUD_FADE = defineSetting({
  key: 'funk.hudReleaseFadeMs',
  label: 'Funk-HUD: Dauer des Ausblendens (ms)',
  category: 'Funk',
  hint: 'So lange dauert das Ausblenden eines grauen Namens',
  type: 'int',
  default: 600,
  min: 100,
  max: 5000,
});
const S_HUD_WINDOW = defineSetting({
  key: 'funk.hudTalkWindowSec',
  label: 'Funk-HUD: Zeitraum für „redet am meisten“ (s)',
  category: 'Funk',
  hint: 'Reihenfolge bei mehr Sprechern als Plätzen: Summe der Sendezeit je Spieler im Kanal innerhalb dieses Zeitraums',
  type: 'int',
  default: 60,
  min: 10,
  max: 600,
});

/**
 * Namensfarben im Funk-HUD (13.12.2026). Die Datenbank hat keine nutzbare Fraktionsfarbe (`fraction.blipColor` ist für
 * fast alle Fraktionen 0, vehColor ist ein GTA-Lackindex). Festlegung angelehnt an den Bestand (Akte-Benachrichtigung:
 * SAPD hellblau, DOJ dunkelrot, Army grün; Blipfarben: Vagos gold, Gentlemans rot, LCN grau) und gängige Fraktionsfarben;
 * auf dem dunklen HUD lesbar gewählt (FIB statt Schwarz stahlblau – Schwarz kennzeichnet Special-Duty).
 */
export const FRACTION_HUD_COLORS: Readonly<Record<number, string>> = {
  1: '#ff5c5c', // SAMD
  2: '#5aa9ff', // SAPD
  3: '#5b7398', // FIB (Betreiber 13.12.: etwas dunkler)
  4: '#f2a03d', // DMV
  5: '#e0c050', // Weazel News
  6: '#d4d4d4', // DOJ / GOV (Betreiber 13.12.: hellgrau)
  7: '#d2b48c', // Army (Betreiber 13.12.: Sandfarbe)
  11: '#e2574c', // The Gentlemans (Blip 59)
  12: '#b0b0b0', // La Cosa Nostra (Blip 40)
  13: '#f2c94c', // Los Santos Vagos (Blip 46)
  14: '#b36bd6', // Ballas
  31: '#3fc1c9', // High Rollin Hustlers
  32: '#4cbf7a', // IRA
};
const NEUTRAL_HUD_COLOR = '#ffffff';

/** Fraktionsfarbe für das Funk-HUD; ohne Fraktion weiß, unbekannte Fraktion: feste, aus der ID abgeleitete helle Farbe */
export function fractionHudColor(fractionId: number): string {
  if (!(fractionId > 0)) return NEUTRAL_HUD_COLOR;
  const known = FRACTION_HUD_COLORS[fractionId];
  if (known) return known;
  // goldener Winkel → gut unterscheidbare Farbtöne, hohe Helligkeit für den dunklen HUD-Hintergrund
  const hue = (fractionId * 137.508) % 360;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = 0.68 - 0.32 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export interface HudSpeaker {
  id: number;
  /** Vorname Nachname bzw. im Special-Duty der Codename (Klarname geht dann nie an Clients) */
  name: string;
  leader: boolean;
  /** Dauerfunk (bleibt dauerhaft im HUD) */
  stay: boolean;
  /** sendet gerade; false = hat aufgehört (grau, blendet nach funk.hudReleaseHoldMs aus) */
  talking: boolean;
  /** Namensfarbe (#rrggbb, Fraktionsfarbe) */
  color: string;
  /** Special-Duty: Codename, schwarze Schrift */
  special: boolean;
}

/** FunkEvent.checkFractionCanal mit geschlossenem Ende (SEC-79) */
export function channelAllowed(c: Pick<Character, 'duty' | 'fractionId' | 'fracRank' | 'specialduty'>, ch: number): boolean {
  const { duty, fractionId, fracRank, specialduty } = c;
  if (fractionId > 0 && ch >= fractionId * 1000 && ch <= fractionId * 1000 + 10) return true;
  if ((ch >= 100 && ch <= 110) || ch === 911) return STATE_AND_MEDIC_FRACTIONS.includes(fractionId) && duty;
  if (ch >= 990 && ch <= 999) return specialduty;
  const stateNets = [1000, 2000, 6000, 7000].some((b) => ch >= b && ch <= b + 10);
  if (stateNets && fractionId === Fraction.FIB && duty) return true;
  if (stateNets && (((STATE_FRACTIONS.includes(fractionId) && fracRank >= 10) || specialduty))) return true;
  // Kanal im Bereich einer (anderen) Fraktion: gesperrt; sonst frei
  const f = Math.floor(ch / 1000);
  if (f >= 1 && ch % 1000 <= 10) return false;
  return true;
}

function setMode(p: IvPlayer, ptt: boolean): void {
  p.setShared('funkPushToTalk', ptt);
  p.setShared('funkStayOnline', !ptt);
  p.triggerEvent('stats_setFunk', ptt ? 3 : 1);
}

/**
 * Funk-Fensterdaten an den Client: Kanal und – im Kanal – der Modus laut Server (true = P2T). FUNKWECHSEL 15.12.2026:
 * vorher nur der Kanal; der Client nahm den Modus aus seinem eigenen Merker, der nach abgelehntem Betreten oder
 * Kanalwechsel vom Server abweichen konnte.
 */
function sendFunkData(p: IvPlayer): void {
  const ch = channelOf(p);
  if (ch === -1) p.triggerEvent('funk_setdata', -1);
  else p.triggerEvent('funk_setdata', ch, (p.serverShared('funkPushToTalk') as boolean | undefined) === true);
}

/** Darf der Spieler diesen Kanal betreten? Funkgerät + Admin-Recht (1337) bzw. Kanalrechte (SEC-79) – wie bisher */
function mayEnter(p: IvPlayer, c: Character, ch: number): boolean {
  if (!c.inv.hasItem(ITEM_RADIO)) return false;
  return ch === ADMIN_CHANNEL ? can(p, R.adminChannel) : channelAllowed(c, ch);
}

/**
 * Funk betreten bzw. Kanal wechseln (FunkEvent.cs setFunkKanal).
 *
 * FUNKWECHSEL 15.12.2026 (Betreiberwunsch „wenn ich beispielsweise 100 bin und dann 101 eintrage und direkt On drücke
 * auch schon gewechselt wird“): Bestand (`if funkKanal == -1`) und Port bis 6afc6b2 ignorierten „On“, solange man in
 * einem Kanal war – man musste erst „Off“ drücken. Jetzt:
 * - gleicher Kanal: nichts ändern (kein Log, kein Piepton, Modus bleibt), nur die Fensterdaten neu senden;
 * - anderer Kanal: Rechte für den NEUEN Kanal unverändert prüfen (Funkgerät, Admin-Recht, SEC-79). Abgelehnt → im
 *   alten Kanal bleiben (rote Meldung wie beim Betreten, Fenster zeigt wieder den alten Kanal). Erlaubt → direkt
 *   umschalten: gedrücktes PTT zurücksetzen (pma sendete sonst im neuen Kanal weiter), Sprechzeit neu (gilt je Kanal,
 *   wie bei leaveChannel), pma bekommt den neuen Kanal (setPlayerRadio nimmt ihn dort aus dem alten), alter und neuer
 *   Kanal erhalten sofort ihre Mitgliederliste. Modus laut Fenster (P2T/D). Log in log_funk wie beim Betreten.
 */
export function joinChannel(p: IvPlayer, c: Character, ch: number, ptt: boolean): void {
  const before = channelOf(p);
  if (before === ch) {
    sendFunkData(p);
    return;
  }
  if (!mayEnter(p, c, ch)) {
    // ohne Funkgerät wie bisher still; sonst Meldung wie beim Betreten
    if (c.inv.hasItem(ITEM_RADIO)) notify(p, 'red', 'Funk', 'Du konntest den Funk nicht betreten!');
    if (before !== -1) sendFunkData(p);
    return;
  }
  if (before !== -1) {
    p.setShared('funkPressPushToTalk', false);
    talkLog.delete(p.id);
  }
  p.setShared('funkKanal', ch);
  applyRadio(p);
  setMode(p, ptt);
  sendFunkData(p);
  if (before !== -1) pushChannel(before);
  pushChannel(ch);
  // Admin-Kanal: wie bisher ohne Meldung und ohne log_funk
  if (ch === ADMIN_CHANNEL) return;
  notify(p, 'green', 'Funk', before === -1 ? 'Du hast den Funk betreten!' : `Du hast in Funkkanal ${ch} gewechselt!`);
  void db()
    .execute('INSERT INTO `log_funk` (`characterID`, `funk`, `dateTime`) VALUES (?, ?, NOW())', [c.characterId, ch])
    .catch((e) => log.error('Funk-Log', e));
}

export function leaveChannel(p: IvPlayer): void {
  const before = channelOf(p);
  p.setShared('funkKanal', -1);
  applyRadio(p);
  p.setShared('funkStayOnline', false);
  p.setShared('funkPushToTalk', false);
  p.setShared('funkPressPushToTalk', false);
  p.triggerEvent('funk_setdata', -1);
  notify(p, 'green', 'Funk', 'Du hast das Funkgerät ausgeschaltet!');
  p.triggerEvent('stats_setFunk', 0);
  // Sprechzeit gilt je Kanal: wer den Funk verlässt (auch zum Kanalwechsel), beginnt wieder bei 0
  talkLog.delete(p.id);
  sendRadio(p, -1, [], []);
  pushChannel(before);
}

const channelOf = (p: IvPlayer) => (p.serverShared('funkKanal') as number | undefined) ?? -1;
// VOICE 14.12.2026: wer stumm ist (tot, /spy, /mute), sendet nicht – auch nicht im Funk-HUD
const talking = (p: IvPlayer) => channelOf(p) !== -1 && !desiredMute(p) && ((p.serverShared('funkStayOnline') as boolean | undefined) === true || (p.serverShared('funkPressPushToTalk') as boolean | undefined) === true);

function radioAnim(p: IvPlayer, c: Character): void {
  if (GetVehiclePedIsIn(p.ped, false) === 0) playAnimation(c, 'random@arrests', 'generic_radio_chatter', { flag: 49, duration: -1 });
}

export function activate(p: IvPlayer, c: Character): void {
  if (!c.inv.hasItem(ITEM_RADIO) || channelOf(p) === -1) return;
  p.setShared('funkPressPushToTalk', true);
  pushChannel(channelOf(p));
  if ((p.serverShared('funkPushToTalk') as boolean | undefined) !== true) return;
  radioAnim(p, c);
  sendFunkData(p);
  p.triggerEvent('stats_setFunk', 2);
  const ch = channelOf(p);
  if (ch !== 0) for (const o of players.all()) if (channelOf(o) === ch) o.triggerEvent('sound_play', 'police-beep', 5, false);
}

export function deactivate(p: IvPlayer, c: Character): void {
  if (!c.inv.hasItem(ITEM_RADIO)) return;
  p.setShared('funkPressPushToTalk', false);
  pushChannel(channelOf(p));
  if ((p.serverShared('funkPushToTalk') as boolean | undefined) !== true) return;
  p.triggerEvent('stats_setFunk', 3);
  if (GetVehiclePedIsIn(p.ped, false) === 0) stopAnimation(c);
}

export function togglePushToTalk(p: IvPlayer, c: Character): void {
  if (!c.inv.hasItem(ITEM_RADIO) || channelOf(p) === -1) return;
  const ptt = (p.serverShared('funkPushToTalk') as boolean | undefined) === true;
  // VOICE 14.12.2026: ein im Dauerfunk gedrücktes (nie losgelassenes) PTT darf nach dem Wechsel nicht weiter senden –
  // pma würde sonst dauerhaft funken (Mikrofon offen)
  p.setShared('funkPressPushToTalk', false);
  p.setShared('funkPushToTalk', !ptt);
  p.setShared('funkStayOnline', ptt);
  pushChannel(channelOf(p));
  p.triggerEvent('sound_play', 'police-beep', 5, false);
  p.triggerEvent('stats_setFunk', ptt ? 1 : 3);
}

/* ---------- Abgleich Funk und Tote ---------- */

const lastRadio = new Map<number, string>();

/* ---------- Funk-HUD: Sprechzeit und Auswahl (13.12.2026) ---------- */

interface TalkLog {
  /** Beginn des laufenden Sendens (null = sendet nicht) */
  since: number | null;
  /** abgeschlossene Sendephasen [Beginn, Ende] innerhalb des Zeitfensters */
  segments: [number, number][];
  /** Ende des letzten Sendens (0 = noch nie) */
  releasedAt: number;
}
const talkLog = new Map<number, TalkLog>();
let clock = (): number => Date.now();

/** Sendezustand eines Mitglieds fortschreiben (idempotent; bei jedem Push und im Sekundentakt) */
function trackTalk(p: IvPlayer, now: number): void {
  const isTalking = talking(p);
  let t = talkLog.get(p.id);
  if (!t) {
    if (!isTalking) return;
    t = { since: null, segments: [], releasedAt: 0 };
    talkLog.set(p.id, t);
  }
  if (isTalking && t.since === null) t.since = now;
  else if (!isTalking && t.since !== null) {
    t.segments.push([t.since, now]);
    t.since = null;
    t.releasedAt = now;
  }
  const from = now - S_HUD_WINDOW.get() * 1000;
  while (t.segments.length && t.segments[0]![1] <= from) t.segments.shift();
}

/** Gleitende Sendezeit (ms) innerhalb von funk.hudTalkWindowSec */
export function talkTimeMs(id: number, now = clock()): number {
  const t = talkLog.get(id);
  if (!t) return 0;
  const from = now - S_HUD_WINDOW.get() * 1000;
  let sum = 0;
  for (const [s, e] of t.segments) if (e > from) sum += e - Math.max(s, from);
  if (t.since !== null) sum += now - Math.max(t.since, from);
  return sum;
}

function hudSpeaker(p: IvPlayer, isTalking: boolean): HudSpeaker | null {
  const c = characterOf(p);
  if (!c) return null;
  const base = { id: p.id, leader: c.fracRank >= HUD_LEADER_RANK, stay: (p.serverShared('funkStayOnline') as boolean | undefined) === true, talking: isTalking };
  // Special-Duty: Codename statt Klarname – der echte Name verlässt den Server in dem Fall nicht
  if (c.specialduty) return { ...base, name: specialDutyName(c) ?? 'Sondereinheit', color: '#000000', special: true };
  return { ...base, name: `${c.firstname} ${c.lastname}`, color: fractionHudColor(c.fractionId), special: false };
}

/**
 * Anzuzeigende Sprecher eines Kanals: Sendende vor Ausblendenden (aufgehört innerhalb von Halte- + Ausblendzeit),
 * jeweils absteigend nach gleitender Sendezeit; bei Gleichstand wer früher begonnen hat, dann Server-ID. Höchstens
 * funk.hudMaxNames.
 */
export function hudSpeakers(members: readonly IvPlayer[], now = clock()): HudSpeaker[] {
  const visibleMs = S_HUD_HOLD.get() + S_HUD_FADE.get();
  const rows: { p: IvPlayer; talking: boolean; score: number; since: number }[] = [];
  for (const m of members) {
    const t = talkLog.get(m.id);
    const isTalking = talking(m);
    if (!isTalking && !(t && t.releasedAt > 0 && now - t.releasedAt < visibleMs)) continue;
    rows.push({ p: m, talking: isTalking, score: talkTimeMs(m.id, now), since: t?.since ?? t?.releasedAt ?? now });
  }
  rows.sort((x, y) => Number(y.talking) - Number(x.talking) || y.score - x.score || x.since - y.since || x.p.id - y.p.id);
  const out: HudSpeaker[] = [];
  for (const r of rows) {
    if (out.length >= S_HUD_MAX.get()) break;
    const s = hudSpeaker(r.p, r.talking);
    if (s) out.push(s);
  }
  return out;
}

/**
 * Jede Sekunde: Mitglieder/Sendende je Kanal an die Mitglieder; Mumble-Mute (tot, /spy, /mute – ./mute.ts) und
 * Abgleich mit pma-voice (Funk-/Call-Channel laut Server, ./pma.ts).
 */
export function syncVoice(): void {
  const byChannel = new Map<number, IvPlayer[]>();
  // Gesamtprüfung 13.12.2026 (Perf.): pma-API einmal je Takt statt je Spieler holen
  const api = pmaApi();
  for (const p of players.all()) {
    applyMute(p);
    reconcilePlayer(p, api);
    let ch = channelOf(p);
    if (ch === -1) continue;
    // Audit 12.12.2026: Berechtigung laufend prüfen – wer aus dem Dienst/der Fraktion geht oder das Funkgerät
    // abgibt, hörte bisher im Staats-/Fraktionskanal weiter mit
    const c = characterOf(p);
    const allowed = c && c.inv.hasItem(ITEM_RADIO) && (ch === ADMIN_CHANNEL ? can(p, R.adminChannel) : channelAllowed(c, ch));
    if (c && !allowed) {
      leaveChannel(p);
      notify(p, 'red', 'Funk', 'Du hast keinen Zugang mehr zu diesem Funkkanal.');
      ch = -1;
      continue;
    }
    // Gesamtprüfung 13.12.2026 (Perf.): anhängen statt die Liste je Mitglied neu zu kopieren (O(n²) bei großen Kanälen)
    const list = byChannel.get(ch);
    if (list) list.push(p);
    else byChannel.set(ch, [p]);
  }
  const now = clock();
  for (const members of byChannel.values()) for (const m of members) trackTalk(m, now);
  const hud = new Map<number, HudSpeaker[]>();
  for (const p of players.all()) {
    const ch = channelOf(p);
    const members = ch === -1 ? [] : byChannel.get(ch) ?? [];
    if (ch !== -1 && !hud.has(ch)) hud.set(ch, hudShowsNames(ch) ? hudSpeakers(members, now) : []);
    sendRadio(p, ch, members, hud.get(ch) ?? []);
  }
}

/** Zustand eines Kanals für ein Mitglied; nur bei Änderung senden (Netzlast: nur Start/Stopp/Wechsel) */
function sendRadio(p: IvPlayer, ch: number, members: IvPlayer[], speakers: HudSpeaker[]): void {
  const sending = members.filter(talking);
  // Phase 3 Funk-HUD: Namen in geschlossenen Kanälen immer, in öffentlichen laut Einstellung (13.12.2026);
  // Halte-/Ausblendzeit mitgeben, damit Änderungen im Panel sofort im HUD wirken
  const data = JSON.stringify({
    members: members.map((m) => m.id),
    talking: sending.map((m) => m.id),
    channel: ch,
    speakers,
    hud: { hold: S_HUD_HOLD.get(), fade: S_HUD_FADE.get() },
  });
  if (lastRadio.get(p.id) === data) return;
  lastRadio.set(p.id, data);
  p.triggerEvent('voice_radio', data);
}

/**
 * Sofortmeldung an einen Kanal (13.12.2026): Senden beginnt/endet, jemand betritt/verlässt den Kanal. Vorher kam das
 * erst mit dem Sekundentakt (syncVoice) – kurze Funksprüche unter 1 s erschienen nie im HUD, längere bis zu 1 s zu spät.
 * Gesendet wird je Mitglied nur, wenn sich sein Stand geändert hat; Rechteprüfung/Stummschalten bleibt im Takt.
 */
export function pushChannel(ch: number): void {
  if (ch === -1) return;
  const members = players.all().filter((m) => channelOf(m) === ch);
  const now = clock();
  for (const m of members) trackTalk(m, now);
  const speakers = hudShowsNames(ch) ? hudSpeakers(members, now) : [];
  for (const m of members) sendRadio(m, ch, members, speakers);
}

export function registerVoice(): void {
  // Audit 12.12.2026: Caches je Server-ID beim Verlassen leeren (IDs steigen fortlaufend → wuchs bis zum Neustart)
  hooks.playerLeaving.add('voice-caches', (p) => {
    lastRadio.delete(p.id);
    talkLog.delete(p.id);
    forgetPlayer(p.id);
  });
  registerVoiceMute();
  registerVoiceFx();
  // VOICESEC 14.12.2026: pma-voice:setPlayerRadio/setPlayerCall lehnt der gepatchte pma-Server ab; IslandV meldet
  // Abweichungen dem Anti-Cheat und stößt den Abgleich an – eigenes onNet ohne Ratenlimit (vorher onClient: nach dem
  // Ratenlimit fiel der sofortige Abgleich aus). Dazu Wiederherstellung nach einem Neustart von pma-voice (./pma.ts).
  registerPmaGuards();
  // serial: false – reine Plausibilitätsmeldung, darf nicht hinter langsamen Handlern warten
  const pmaOpts = { requireLogin: false, serial: false } as const;
  // Dauerfunk meldet der eigene Client so an pma (client/modules/voice.ts); hier nur Plausibilität fürs Log
  onClient(
    'pma-voice:setTalkingOnRadio',
    [arg.any()] as const,
    (p, on) => {
      if (on === true && channelOf(p) === -1) log.debug(`Spieler ${p.id} meldet Funk-Senden ohne Funkkanal`);
    },
    pmaOpts,
  );
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) => (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) fn(p, c, ...a);
  };
  onClient('funk_setFunkKanal', [arg.int(0, 999_999), arg.bool()] as const, withChar(joinChannel));
  onClient('funk_setFunkOffline', [], (p) => leaveChannel(p));
  onClient('funk_requestData', [], (p) => sendFunkData(p));
  onClient('funk_playAnim', [], withChar((p, c) => {
    if (!c.inv.hasItem(ITEM_RADIO) || GetVehiclePedIsIn(p.ped, false) !== 0) return;
    playAnimation(c, 'random@arrests', 'generic_radio_chatter', { flag: 49, duration: -1 });
    setTimeout(() => {
      if (isConnected(p)) stopAnimation(c);
    }, 200);
  }));
  onClient('funk_activateFunk', [], withChar(activate));
  onClient('funk_deactivateFunk', [], withChar(deactivate));
  onClient('funk_changePushToTalk', [], withChar(togglePushToTalk));
  // YaCA-Meldung des Clients (Pfeil runter): Senden läuft über funkPressPushToTalk – hier nichts weiter zu tun
  onClient('server:yaca:radioTalking', [arg.bool()] as const, () => undefined);

  onClient('press_f4', [], withChar((p, c) => {
    logKeypress(c.characterId, 'F4');
    if (c.isFishing || !c.inv.hasItem(ITEM_RADIO)) return;
    radioAnim(p, c);
    p.triggerEvent('window_show', 'Funk');
    p.triggerEvent('mouse_set', true);
  }));
  onClient('press_f4_stop', [], withChar((p, c) => {
    logKeypress(c.characterId, 'F4');
    // Audit 12.12.2026: der Client meldet das Schließen jetzt auch, wenn der Server das Fenster schließt – Fessel-/Todesanimation nicht abbrechen
    if (c.inv.hasItem(ITEM_RADIO) && GetVehiclePedIsIn(p.ped, false) === 0 && !c.dead && !c.cuffed && !c.policeCuffed) stopAnimation(c);
  }));

  onCallVoice((a, b, connected) => {
    // VOICE 14.12.2026: gemeinsamer pma-Call-Channel; voice_call bleibt für den Lautsprecher (Client)
    setCallGroup(pairKey(a.id, b.id), connected ? [a.id, b.id] : []);
    a.triggerEvent('voice_call', connected ? b.id : -1);
    b.triggerEvent('voice_call', connected ? a.id : -1);
  });

  every('voiceSync', RADIO_SYNC_MS, syncVoice);
}

/** Für Tests */
export function resetVoiceSync(): void {
  lastRadio.clear();
  talkLog.clear();
  resetVoiceMute();
  resetVoiceFx();
  resetPmaState();
}

/** Für Tests: Uhr für Sprechzeit und Ausblenden ersetzen (ohne Argument: Date.now) */
export function setVoiceClock(fn?: () => number): void {
  clock = fn ?? (() => Date.now());
}
