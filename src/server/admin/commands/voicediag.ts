import { command } from '../../chat/registry';
import { emitTo, expectCallback, onClient } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { players, type IvPlayer } from '../../core/player';
import { can, defineRights } from '../../core/rights';
import { arg } from '../../../shared/validation';
import { expectedCallOf, expectedRadio, pmaApi, pmaBridgeStats } from '../../voice/pma';
import { logAdmin } from '../log';

/**
 * /voicediag (VOICEDIAG 15.12.2026, Betreibermeldung „telefonieren funktioniert immernoch nicht und funk auch nicht“,
 * auch nach VOICEFIX). Die Ursache ist ohne Messung im Spiel nicht belegbar. Der Befehl stellt den Serverzustand
 * (IslandV-Soll, pma-State-Bags) neben den Zustand des pma-Clients (Gesprächs-/Funkteilnehmer, tatsächlich gesetzte
 * Sprachziele, Convars, Mumble-Verbindung; pma-Export islandvDiag, IslandV-Patch 10).
 *   /voicediag        – eigener Zustand
 *   /voicediag [ID]   – Zustand eines anderen Spielers (Messung läuft auf dessen Client, Ergebnis an den Admin)
 * Ergebnis: Benachrichtigung, Serverlog und Admin-Log; der Client schreibt den Bericht zusätzlich in seine F8-Konsole.
 */
const log = createLogger('voicediag');

const R = defineRights('Welt', {
  voicediag: { label: '/voicediag – Sprachchat-Diagnose (Telefon, Funk, Sprachziele)', minRank: 4 },
});

export const VOICEDIAG_EVENT = 'voicediag_result';
const RESULT_TTL_MS = 30_000;
const MAX_JSON = 4000;
const COLOR = 'orange';
/** gemessener Spieler → anfragender Admin */
const requester = new Map<number, number>();

const ids = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n >= 0).slice(0, 64) : []);
const str = (v: unknown, max = 40): string => String(v ?? '').slice(0, max);

export interface VoiceDiagClient {
  pma: boolean;
  call: number[];
  radio: number[];
  targets: number[];
  nearby: number[];
  extra: number[];
  radioPressed: boolean;
  mumble: boolean;
  nativeAudio: string;
  sendingRangeOnly: string;
  voiceEnabled: number;
  micEnabled: number;
  proximity: number;
}

/** Client-Bericht auf bekannte Felder und Grenzen bringen (nichts Ungeprüftes ins Log) */
export function sanitizeVoiceDiag(raw: unknown): VoiceDiagClient | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : -1);
  return {
    pma: r.pma === true,
    call: ids(r.call),
    radio: ids(r.radio),
    targets: ids(r.targets),
    nearby: ids(r.nearby),
    extra: ids(r.extra),
    radioPressed: r.radioPressed === true,
    // VOICEBRIDGE: MumbleIsConnected liefert im JS-Client je nach Laufzeit 1/0 statt true/false – vorher „getrennt“ trotz Verbindung
    mumble: r.mumble === true || r.mumble === 1,
    nativeAudio: str(r.nativeAudio),
    sendingRangeOnly: str(r.sendingRangeOnly),
    voiceEnabled: n(r.voiceEnabled),
    micEnabled: n(r.micEnabled),
    proximity: n(r.proximity),
  };
}

/** Serverseitiger Zustand des Spielers */
export function serverVoiceState(p: IvPlayer): { pma: boolean; callSoll: number; callPma: number; radioSoll: number; radioPma: number; bridge: string } {
  const num = (v: unknown) => (Number.isFinite(Number(v ?? 0)) ? Number(v ?? 0) : 0);
  return {
    pma: pmaApi() !== null,
    callSoll: expectedCallOf(p.id),
    callPma: num(p.getShared('callChannel')),
    radioSoll: expectedRadio(p),
    radioPma: num(p.getShared('radioChannel')),
    bridge: pmaBridgeStats(),
  };
}

/** Auffälligkeiten in Klartext */
export function assessVoiceDiag(s: ReturnType<typeof serverVoiceState>, c: VoiceDiagClient, selfId = -1): string[] {
  const out: string[] = [];
  if (!s.pma) out.push('pma-voice läuft auf dem Server nicht.');
  if (s.pma && !s.bridge) out.push('Brücke: pma-voice hat noch keinen Kanal von IslandV empfangen (weder Event noch GlobalState) – pma-voice-Stand prüfen (Patch 11).');
  if (!c.pma) out.push('pma-voice läuft beim Client nicht (oder Export islandvDiag fehlt – alte pma-Version?).');
  if (!c.mumble) out.push('Client ist nicht mit dem Sprachserver (Mumble) verbunden.');
  if (c.voiceEnabled === 0 || c.micEnabled === 0) out.push('Voice-Chat oder Mikrofon in den FiveM-Einstellungen aus.');
  if (s.callSoll !== s.callPma) out.push(`Call-Channel: IslandV ${s.callSoll ? 'erwartet ein Gespräch' : 'erwartet keins'}, pma-State ${s.callPma ? 'hat eins' : 'hat keins'}.`);
  if (s.callSoll !== 0 && c.call.length < 2) out.push('Im Gespräch, aber der pma-Client kennt keinen Gesprächspartner (syncCallData kam nicht an).');
  const partners = c.call.filter((id) => id !== selfId);
  if (partners.some((id) => !c.targets.includes(id))) out.push('Gesprächspartner stehen nicht im Sprachziel.');
  if (s.radioSoll !== s.radioPma) out.push(`Funk: IslandV-Kanal ${s.radioSoll}, pma-State ${s.radioPma}.`);
  // 15.12.2026 (VPS: Funk funktionierte, pma-Client zeigte trotzdem keine Mitglieder): leere Liste heißt nur „allein im
  // Kanal“ – Hinweis, kein Fehler. Der Verdacht gegen voice_useSendingRangeOnly ist widerlegt (Telefon und Funk gehen
  // mit true, Ursache war die Brücke) und wird nicht mehr gemeldet.
  if (s.radioSoll !== 0 && c.radio.length === 0) out.push('Hinweis: Im Funk ist laut pma-Client gerade niemand sonst im Kanal.');
  return out;
}

export function registerVoiceDiagCommands(): void {
  command('/voicediag', ({ p, words }) => {
    if (!can(p, R.voicediag)) return;
    const target = words[1] !== undefined ? players.find(Number(words[1])) : p;
    if (!target) {
      notify(p, COLOR, 'Voicediag', 'Spieler nicht gefunden. Benutzung: /voicediag [ID]', 10);
      return;
    }
    requester.set(target.id, p.id);
    expectCallback(target, VOICEDIAG_EVENT, RESULT_TTL_MS);
    emitTo([target], 'iv:voicediag');
    notify(p, COLOR, 'Voicediag', `Messung bei Spieler ${target.id} läuft …`, 5);
  });

  onClient(
    VOICEDIAG_EVENT,
    [arg.str(MAX_JSON, 2)] as const,
    (p, json) => {
      const adminId = requester.get(p.id);
      requester.delete(p.id);
      const admin = adminId !== undefined ? players.find(adminId) : undefined;
      if (!admin || !can(admin, R.voicediag)) return;
      let raw: unknown;
      try {
        raw = JSON.parse(json);
      } catch {
        log.warn(`Ungültiger Voicediag-Bericht von Spieler ${p.id}`);
        return;
      }
      const c = sanitizeVoiceDiag(raw);
      if (!c) return;
      const s = serverVoiceState(p);
      const summary =
        `Spieler ${p.id}: Telefon Soll ${s.callSoll ? 'ja' : 'nein'}/pma ${s.callPma ? 'ja' : 'nein'}, Partner [${c.call.join(',')}]; ` +
        `Funk Soll ${s.radioSoll}/pma ${s.radioPma}, Mitglieder [${c.radio.join(',')}]; Ziele [${c.targets.join(',')}]; ` +
        `Mumble ${c.mumble ? 'verbunden' : 'getrennt'}; nativeAudio ${c.nativeAudio}, sendingRangeOnly ${c.sendingRangeOnly}; Brücke [${s.bridge || 'nichts empfangen'}]`;
      const hints = assessVoiceDiag(s, c, p.id);
      notify(admin, COLOR, 'Voicediag', summary, 60);
      for (const h of hints) notify(admin, COLOR, 'Voicediag', h, 60);
      if (hints.length === 0) notify(admin, COLOR, 'Voicediag', 'Keine Auffälligkeit im Zustand gefunden.', 30);
      log.info(`${summary} | ${hints.join(' | ')} | ${JSON.stringify({ server: s, client: c })}`);
      logAdmin(admin, 'Voicediag', `${summary} | ${hints.join(' | ')}`, false, { after: { server: s, client: c } });
    },
    { requireExpectation: true },
  );
}
