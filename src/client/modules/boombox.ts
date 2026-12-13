import { BOOMBOX_VOLUME_INTERVAL_MS, boomboxVolumeAt, type BoomboxStream } from '../../shared/boombox';
import { distance3 } from '../../shared/math';
import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * Boombox-Ton (OPEN-W4, 13.12.2026): Der Server schickt den Zustand laufender Boomboxen in Reichweite
 * (boombox_audio) bzw. den Stopp (boombox_audioStop). Abgespielt wird im NUI (hud/BoomboxAudio.vue, HTML5-Audio).
 * Die Lautstärke nach Entfernung wird hier alle 300 ms berechnet – nur solange mindestens eine Boombox gemeldet ist,
 * und an das NUI nur bei spürbarer Änderung geschickt.
 */
const streams = new Map<number, BoomboxStream>();
const lastSent = new Map<number, number>();
let timer: ReturnType<typeof setInterval> | null = null;

function isStream(v: unknown): v is BoomboxStream {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'number' && typeof s.url === 'string' && s.url.startsWith('https://') && typeof s.name === 'string' &&
    ['volume', 'startedAt', 'x', 'y', 'z', 'range'].every((k) => typeof s[k] === 'number' && Number.isFinite(s[k]))
  );
}

function updateVolumes(force = false): void {
  const [x = 0, y = 0, z = 0] = GetEntityCoords(PlayerPedId(), false);
  const changes: { id: number; volume: number }[] = [];
  for (const s of streams.values()) {
    const v = boomboxVolumeAt(s.volume, distance3({ x, y, z }, s), s.range);
    const prev = lastSent.get(s.id);
    if (!force && prev !== undefined && Math.abs(prev - v) < 0.01) continue;
    lastSent.set(s.id, v);
    changes.push({ id: s.id, volume: v });
  }
  if (changes.length > 0) callComponent('BoomboxAudio', 'setVolumes', [changes], true);
}

function ensureTimer(): void {
  if (streams.size > 0 && timer === null) timer = setInterval(() => updateVolumes(), BOOMBOX_VOLUME_INTERVAL_MS);
  if (streams.size === 0 && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

export function initBoombox(): void {
  onEvent('boombox_audio', (raw: unknown) => {
    if (!isStream(raw)) return;
    const prev = streams.get(raw.id);
    streams.set(raw.id, raw);
    // Neuer Sender oder neu in Reichweite: Quelle (neu) setzen; sonst nur Lautstärke/Reichweite übernehmen
    if (!prev || prev.url !== raw.url || prev.startedAt !== raw.startedAt) {
      callComponent('BoomboxAudio', 'play', [{ id: raw.id, url: raw.url, volume: 0 }], true);
      lastSent.delete(raw.id);
    }
    updateVolumes(true);
    ensureTimer();
  });
  onEvent('boombox_audioStop', (id: unknown) => {
    const n = Number(id);
    if (!streams.delete(n)) return;
    lastSent.delete(n);
    callComponent('BoomboxAudio', 'stop', [n], true);
    ensureTimer();
  });
  // Fenster → Server: Lautstärke 0–100 (Server prüft erneut)
  onEvent('boombox_setVolume', (volume: unknown) => callRemote('boombox_setVolume', Math.round(Number(volume))));
}
