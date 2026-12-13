/**
 * Boombox-Ton (OPEN-W4, 13.12.2026) – gemeinsam für Server, Client und Tests.
 */

/** Zustand einer laufenden Boombox, wie der Server ihn an Spieler in Reichweite schickt */
export interface BoomboxStream {
  /** Charakter-ID des Besitzers (eine Boombox je Charakter) */
  id: number;
  url: string;
  /** Sendername (Anzeige) */
  name: string;
  /** Lautstärke an der Boombox 0–100 */
  volume: number;
  /** Startzeit (ms seit 1970, Serveruhr) */
  startedAt: number;
  x: number;
  y: number;
  z: number;
  /** Reichweite in m (Einstellung boombox.range) */
  range: number;
}

/** Abfrageintervall der Lautstärke im Client (nur solange eine Boombox in der Nähe ist) */
export const BOOMBOX_VOLUME_INTERVAL_MS = 300;

/**
 * Lautstärke 0..1 am Ohr des Spielers: Boombox-Lautstärke (0–100) × lineares Abklingen bis zur Reichweite.
 * Ungültige Werte ergeben 0 (stumm), nie mehr als 1.
 */
export function boomboxVolumeAt(volume: number, distance: number, range: number): number {
  if (!Number.isFinite(volume) || !Number.isFinite(distance) || !Number.isFinite(range) || range <= 0) return 0;
  if (distance >= range) return 0;
  const base = Math.min(100, Math.max(0, volume)) / 100;
  const falloff = 1 - Math.max(0, distance) / range;
  return Math.round(base * falloff * 1000) / 1000;
}
