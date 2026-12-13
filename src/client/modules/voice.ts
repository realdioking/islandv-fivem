import { callLocal, callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { nativeMenuOpen } from './nativeui';

/**
 * PLY-09 Client: Sprachchat über FiveM-Mumble (Ersatz für module/teamspeak/index.js und YaCA).
 * - Nähe: Reichweite nach eigenem voiceRange (Flüstern 3, Normal 9, Schreien 27, Megafon 63 m; Bestand syncVoice: 2/8/22/40).
 *   Gesendet wird per Sprachziel an alle Spieler innerhalb der eigenen Reichweite (Mumble positioniert den Ton 3D).
 * - Funk: Während man sendet (Dauerbetrieb oder Push-to-Talk gedrückt), gehen die Kanalmitglieder mit ins Ziel;
 *   Sendende im eigenen Kanal werden unabhängig von der Entfernung in voller Lautstärke gehört (voice_radio vom Server).
 * - Telefon: Gesprächspartner immer im Ziel, volle Lautstärke (voice_call); Gruppenanruf: alle Teilnehmer (voice_group).
 * - /spy: unsichtbare Admins senden nicht (Bestand: Clients hörten sie nicht).
 * Nicht übernommen: TeamSpeak-Radiosender (radio_setRadioName/Musikbots) und der feste Raum „IV111L111S111“
 * (laut Bestand „NUR BIS 2021“) – beides hing am TeamSpeak-Server.
 */
// Betreiberwunsch 12.12.2026 (Bestand: 2 / 8 / 22 / 40 m); Megafon 63 m seit Betreiberwunsch 13.12.2026 (vorher 54 m)
export const RANGE: Record<string, number> = { Flüstern: 3, Normal: 9, Schreien: 27, Megafon: 63 };
/**
 * Hördistanz beim Zuhörer (MumbleSetAudioOutputDistance) = größte Sprechreichweite (13.12.2026). Vorher fest 40 m:
 * Mumble spielt Stimmen jenseits dieser Distanz nicht mehr ab – das Megafon (damals 54 m) war deshalb nur bis 40 m
 * hörbar. Wie weit jemand gehört wird, bestimmt weiterhin der Sprecher: Sprachziel = nur Spieler innerhalb seiner
 * Reichweite (tick) und server.cfg „voice_useSendingRangeOnly true“ (nur innerhalb der Sendereichweite hörbar).
 * Flüstern/Normal/Schreien reichen dadurch nicht weiter als bisher.
 */
export const OUTPUT_DISTANCE = Math.max(...Object.values(RANGE));
const TARGET = 1;

let radio: { members: number[]; talking: number[] } = { members: [], talking: [] };
let callPartner = -1;
/** Phase 3 Gruppenanruf: übrige Teilnehmer (voice_group) */
let groupPartners: number[] = [];
/** Phase 3 Lautsprecher: Umstehende des Lautsprechers beim Gesprächspartner (voice_speakerListeners) */
let speakerListeners: number[] = [];
const SPEAKER_RANGE = 4;
const SPEAKER_VOLUME = 0.7;
const overridden = new Set<number>();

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
 * Sende ich gerade im Funk? (13.12.2026) Vorher wartete der Client auf die Sprecherliste des Servers (voice_radio, Takt
 * RADIO_SYNC_MS = 1 s) – PTT kam dadurch bis zu ~1,3 s verspätet an. Jetzt zählt der eigene Zustand direkt (gleiche Regel
 * wie talking() in server/voice/index.ts: Kanal, nicht tot, Dauerbetrieb oder PTT gedrückt). Die Zustände setzt weiterhin
 * nur der Server (funk_activateFunk prüft Funkgerät und Kanal); wer mithört (radio.members), bestimmt allein der Server.
 */
export function sendingOnRadio(state: Readonly<Record<string, unknown>>): boolean {
  if (state.dead) return false;
  const channel = state.funkKanal === undefined ? -1 : Number(state.funkKanal);
  // bewusst ohne Rückfall auf radio.talking: die Serverliste hinkt bis 1 s nach und hielte das Senden nach dem Loslassen offen
  return channel !== -1 && (state.funkStayOnline === true || state.funkPressPushToTalk === true);
}

function tick(): void {
  const me = PlayerId();
  const myId = GetPlayerServerId(me);
  const ped = PlayerPedId();
  const pos = GetEntityCoords(ped, false) as number[];
  const state = LocalPlayer.state;
  const range = rangeOf(state.voiceRange as string | undefined);
  onRangeChanged(range, GetGameTimer());
  MumbleSetAudioInputDistance(range);
  MumbleSetAudioOutputDistance(OUTPUT_DISTANCE);

  MumbleClearVoiceTargetPlayers(TARGET);
  const targets = new Set<number>();
  if (!state.spy && !state.dead) {
    for (const pl of GetActivePlayers() as number[]) {
      if (pl === me) continue;
      const pp = GetEntityCoords(GetPlayerPed(pl), false) as number[];
      const d = Math.hypot(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
      if (d < range) targets.add(GetPlayerServerId(pl));
    }
    if (sendingOnRadio(state)) for (const id of radio.members) if (id !== myId) targets.add(id);
    if (callPartner >= 0) targets.add(callPartner);
    for (const id of speakerListeners) targets.add(id);
    for (const id of groupPartners) targets.add(id);
  }
  // Lautsprecher in der Nähe: dessen Gesprächspartner hören (leiser) und zu ihm sprechen
  const speakerVoices = new Set<number>();
  for (const pl of GetActivePlayers() as number[]) {
    if (pl === me) continue;
    const bag = Player(GetPlayerServerId(pl)).state;
    // 1:1 (speakerPartner) oder Gruppenanruf (speakerGroup: übrige Teilnehmer)
    const single = Number(bag.speakerPartner ?? -1);
    const group = Array.isArray(bag.speakerGroup) ? (bag.speakerGroup as unknown[]).map(Number) : [];
    const partners = (single >= 0 ? [single, ...group] : group).filter((id) => Number.isInteger(id) && id >= 0 && id !== myId && id !== callPartner && !groupPartners.includes(id));
    if (partners.length === 0) continue;
    const pp = GetEntityCoords(GetPlayerPed(pl), false) as number[];
    if (Math.hypot(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]) > SPEAKER_RANGE) continue;
    for (const partner of partners) {
      speakerVoices.add(partner);
      if (!state.spy && !state.dead) targets.add(partner);
    }
  }
  for (const id of targets) MumbleAddVoiceTargetPlayerByServerId(TARGET, id);
  MumbleSetVoiceTarget(TARGET);

  // Ferne Funk-/Telefonpartner in voller Lautstärke
  const loud = new Set<number>(radio.talking.filter((id) => id !== myId));
  if (callPartner >= 0) loud.add(callPartner);
  for (const id of speakerListeners) loud.add(id);
  for (const id of groupPartners) loud.add(id);
  for (const id of loud) {
    MumbleSetVolumeOverrideByServerId(id, 1.0);
    overridden.add(id);
  }
  for (const id of speakerVoices) {
    if (loud.has(id)) continue;
    MumbleSetVolumeOverrideByServerId(id, SPEAKER_VOLUME);
    overridden.add(id);
    loud.add(id);
  }
  for (const id of [...overridden]) {
    if (loud.has(id)) continue;
    MumbleSetVolumeOverrideByServerId(id, -1.0);
    overridden.delete(id);
  }
}

/** module/window/funk/index.js: Fenster → Server, Pfeil links/rechts */
function initFunkWindow(): void {
  const kanal = () => (LocalPlayer.state.funkKanal as number | undefined) ?? -1;
  onEvent('funk_setFunkOffline', () => {
    if (kanal() !== -1) callRemote('funk_setFunkOffline');
  });
  onEvent('funk_requestData', () => callRemote('funk_requestData'));
  onEvent('funk_setFunkKanal', (canal: unknown, ptt: unknown) => {
    if (kanal() !== -1) return;
    callRemote('funk_setFunkKanal', Math.trunc(Number(canal)), Boolean(ptt));
    player.hasPushToTalk = Boolean(ptt);
  });
  onEvent('funk_changePushToTalk', () => {
    callRemote('funk_changePushToTalk');
    player.hasPushToTalk = !player.hasPushToTalk;
  });
  onEvent('funk_setdata', (data: unknown) => callComponent('Funk', 'setData', [Number(data), player.hasPushToTalk]));
  let lastFunkChannel = 0;
  bindKey('funk_left', 'Funk: Dauer → PTT → aus', 'LEFT', () => {
    // 13.12.2026: Pfeiltasten gehören dem offenen NativeUI-Menü (modules/nativeui.ts) – Funk nicht nebenbei umschalten
    if (nativeMenuOpen()) return;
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
    if (nativeMenuOpen()) return;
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
 * voice_radio des Servers lesen: Mitglieder/Sendende für das Sprachziel, Funk-HUD-Teil (Sprecher + Halte-/Ausblendzeit
 * aus funk.hudReleaseHoldMs/-FadeMs, 13.12.2026) als JSON an die UI – geprüft wird dort (hud/funk-hud-logic.js).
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

export function initVoice(): void {
  initFunkWindow();
  onEvent('voice_radio', (json: string) => {
    const r = parseRadio(json);
    radio = r.radio;
    // Phase 3 Funk-HUD (hud/FunkHud.vue): Auswahl, Reihenfolge, Farben, Codenamen vom Server; Grau/Ausblenden macht die UI
    callComponent('FunkHud', 'setSpeakers', [r.hud], true);
  });
  onEvent('voice_call', (id: number) => {
    callPartner = Number(id);
    if (callPartner < 0) speakerListeners = [];
  });
  onEvent('voice_group', (json: string) => {
    try {
      const ids = JSON.parse(String(json)) as unknown;
      groupPartners = Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
    } catch {
      groupPartners = [];
    }
    if (groupPartners.length === 0 && callPartner < 0) speakerListeners = [];
  });
  onEvent('voice_speakerListeners', (json: string) => {
    try {
      const ids = JSON.parse(String(json)) as unknown;
      speakerListeners = Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
    } catch {
      speakerListeners = [];
    }
  });
  setInterval(tick, 300);
  // 13.12.2026: PTT-Wechsel sofort ins Sprachziel übernehmen, nicht erst im nächsten 300-ms-Takt
  const ownBag = `player:${GetPlayerServerId(PlayerId())}`;
  for (const key of ['funkPressPushToTalk', 'funkStayOnline']) AddStateBagChangeHandler(key, ownBag, () => setTimeout(tick, 0));
}
