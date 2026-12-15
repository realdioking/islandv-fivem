import { callRemote, onEvent } from '../core/events';

/**
 * VOICEDIAG 15.12.2026 – Client-Teil von /voicediag (server/admin/commands/voicediag.ts). Liest den Zustand des
 * pma-Clients (Export islandvDiag, IslandV-Patch 10), die Voice-Convars, die Mumble-Verbindung und die
 * FiveM-Profileinstellungen 720/723 und schickt sie an den Server. Ändert nichts.
 */
const PMA = 'pma-voice';

export function readPmaDiag(): Record<string, unknown> {
  if (GetResourceState(PMA) !== 'started') return { pma: false };
  try {
    const ex = (globalThis as unknown as { exports?: Record<string, { islandvDiag?: () => string } | undefined> }).exports?.[PMA];
    const text = ex?.islandvDiag?.();
    const parsed = typeof text === 'string' ? (JSON.parse(text) as Record<string, unknown>) : {};
    return { pma: typeof text === 'string', ...parsed };
  } catch {
    return { pma: false };
  }
}

export function initVoiceDiag(): void {
  onEvent('iv:voicediag', () => {
    const report = {
      ...readPmaDiag(),
      mumble: MumbleIsConnected(),
      nativeAudio: GetConvar('voice_useNativeAudio', 'nicht gesetzt'),
      sendingRangeOnly: GetConvar('voice_useSendingRangeOnly', 'nicht gesetzt'),
      voiceEnabled: GetProfileSetting(720),
      micEnabled: GetProfileSetting(723),
      proximity: Math.round(MumbleGetTalkerProximity() * 10) / 10,
    };
    const json = JSON.stringify(report);
    console.log(`[voicediag] ${json}`);
    callRemote('voicediag_result', json);
  });
}
