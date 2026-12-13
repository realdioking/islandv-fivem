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
/** Phase 3 Funk-HUD: höchstens so viele Sprecher werden angezeigt */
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

export interface HudSpeaker {
  id: number;
  name: string;
  leader: boolean;
  /** Dauerfunk (bleibt dauerhaft im HUD) */
  stay: boolean;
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

export function joinChannel(p: IvPlayer, c: Character, ch: number, ptt: boolean): void {
  if ((p.serverShared('funkKanal') as number | undefined) !== -1 && (p.serverShared('funkKanal') as number | undefined) !== undefined) return;
  if (!c.inv.hasItem(ITEM_RADIO)) return;
  if (ch === ADMIN_CHANNEL) {
    if (!can(p, R.adminChannel)) {
      notify(p, 'red', 'Funk', 'Du konntest den Funk nicht betreten!');
      return;
    }
    p.setShared('funkKanal', ch);
    setMode(p, ptt);
    p.triggerEvent('funk_setdata', ch);
    pushChannel(ch);
    return;
  }
  if (!channelAllowed(c, ch)) {
    notify(p, 'red', 'Funk', 'Du konntest den Funk nicht betreten!');
    return;
  }
  p.setShared('funkKanal', ch);
  setMode(p, ptt);
  p.triggerEvent('funk_setdata', ch);
  pushChannel(ch);
  notify(p, 'green', 'Funk', 'Du hast den Funk betreten!');
  void db()
    .execute('INSERT INTO `log_funk` (`characterID`, `funk`, `dateTime`) VALUES (?, ?, NOW())', [c.characterId, ch])
    .catch((e) => log.error('Funk-Log', e));
}

export function leaveChannel(p: IvPlayer): void {
  const before = channelOf(p);
  p.setShared('funkKanal', -1);
  p.setShared('funkStayOnline', false);
  p.setShared('funkPushToTalk', false);
  p.setShared('funkPressPushToTalk', false);
  p.triggerEvent('funk_setdata', -1);
  notify(p, 'green', 'Funk', 'Du hast das Funkgerät ausgeschaltet!');
  p.triggerEvent('stats_setFunk', 0);
  sendRadio(p, -1, []);
  pushChannel(before);
}

const channelOf = (p: IvPlayer) => (p.serverShared('funkKanal') as number | undefined) ?? -1;
const talking = (p: IvPlayer) => channelOf(p) !== -1 && !(p.serverShared('dead') as boolean | undefined) && ((p.serverShared('funkStayOnline') as boolean | undefined) === true || (p.serverShared('funkPressPushToTalk') as boolean | undefined) === true);

function radioAnim(p: IvPlayer, c: Character): void {
  if (GetVehiclePedIsIn(p.ped, false) === 0) playAnimation(c, 'random@arrests', 'generic_radio_chatter', { flag: 49, duration: -1 });
}

export function activate(p: IvPlayer, c: Character): void {
  if (!c.inv.hasItem(ITEM_RADIO) || channelOf(p) === -1) return;
  p.setShared('funkPressPushToTalk', true);
  pushChannel(channelOf(p));
  if ((p.serverShared('funkPushToTalk') as boolean | undefined) !== true) return;
  radioAnim(p, c);
  p.triggerEvent('funk_setdata', channelOf(p));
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
  p.setShared('funkPushToTalk', !ptt);
  p.setShared('funkStayOnline', ptt);
  pushChannel(channelOf(p));
  p.triggerEvent('sound_play', 'police-beep', 5, false);
  p.triggerEvent('stats_setFunk', ptt ? 1 : 3);
}

/* ---------- Abgleich Funk und Tote ---------- */

const lastRadio = new Map<number, string>();
const lastMuted = new Map<number, boolean>();

function hudSpeaker(p: IvPlayer): HudSpeaker | null {
  const c = characterOf(p);
  if (!c) return null;
  return { id: p.id, name: `${c.firstname} ${c.lastname}`, leader: c.fracRank >= HUD_LEADER_RANK, stay: (p.serverShared('funkStayOnline') as boolean | undefined) === true };
}

/** Jede Sekunde: Mitglieder/Sendende je Kanal an die Mitglieder; Tote stumm */
export function syncVoice(): void {
  const byChannel = new Map<number, IvPlayer[]>();
  for (const p of players.all()) {
    const muted = (p.serverShared('dead') as boolean | undefined) === true;
    if (lastMuted.get(p.id) !== muted) {
      lastMuted.set(p.id, muted);
      if (typeof MumbleSetPlayerMuted === 'function') MumbleSetPlayerMuted(p.id, muted);
    }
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
    byChannel.set(ch, [...(byChannel.get(ch) ?? []), p]);
  }
  for (const p of players.all()) {
    const ch = channelOf(p);
    sendRadio(p, ch, ch === -1 ? [] : byChannel.get(ch) ?? []);
  }
}

/** Zustand eines Kanals für ein Mitglied; nur bei Änderung senden (Netzlast: nur Start/Stopp/Wechsel) */
function sendRadio(p: IvPlayer, ch: number, members: IvPlayer[]): void {
  const sending = members.filter(talking);
  // Phase 3 Funk-HUD: Namen in geschlossenen Kanälen immer, in öffentlichen laut Einstellung (13.12.2026)
  const speakers = hudShowsNames(ch) ? sending.slice(0, HUD_MAX_SPEAKERS).map(hudSpeaker).filter((s): s is HudSpeaker => s !== null) : [];
  const data = JSON.stringify({ members: members.map((m) => m.id), talking: sending.map((m) => m.id), channel: ch, speakers });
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
  for (const m of members) sendRadio(m, ch, members);
}

export function registerVoice(): void {
  // Audit 12.12.2026: Caches je Server-ID beim Verlassen leeren (IDs steigen fortlaufend → wuchs bis zum Neustart)
  hooks.playerLeaving.add('voice-caches', (p) => {
    lastRadio.delete(p.id);
    lastMuted.delete(p.id);
  });
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) => (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) fn(p, c, ...a);
  };
  onClient('funk_setFunkKanal', [arg.int(0, 999_999), arg.bool()] as const, withChar(joinChannel));
  onClient('funk_setFunkOffline', [], (p) => leaveChannel(p));
  onClient('funk_requestData', [], (p) => p.triggerEvent('funk_setdata', channelOf(p)));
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
    a.triggerEvent('voice_call', connected ? b.id : -1);
    b.triggerEvent('voice_call', connected ? a.id : -1);
  });

  every('voiceSync', RADIO_SYNC_MS, syncVoice);
}

/** Für Tests */
export function resetVoiceSync(): void {
  lastRadio.clear();
  lastMuted.clear();
}
