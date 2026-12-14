import { onEvent } from '../core/events';

/**
 * HOME2 (14.12.2026) Hausbesichtigung – Gegenstück zu server/housing/house-viewing.ts. Der Client zeigt nur den
 * Countdown als Hilfetext (oben links) mit dem Hinweis auf E (Hausfenster: Kaufen/Finanzieren/Verlassen). Ende,
 * Rückweg und alle Prüfungen macht ausschließlich der Server (`house_viewing_end`). Der Zeichen-Tick läuft nur während
 * einer Besichtigung.
 */
let houseId = 0;
let endsAt = 0;
let tick = 0;

/** Restzeit als m:ss */
export function formatViewingLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function viewingHelpText(id: number, leftMs: number): string {
  return `Besichtigung Haus #${id} – noch ${formatViewingLeft(leftMs)}~n~~INPUT_CONTEXT~ Kaufen oder Verlassen`;
}

function frame(): void {
  BeginTextCommandDisplayHelp('STRING');
  AddTextComponentSubstringPlayerName(viewingHelpText(houseId, endsAt - GetGameTimer()));
  EndTextCommandDisplayHelp(0, false, false, -1);
}

function stop(): void {
  if (tick) clearTick(tick);
  tick = 0;
  houseId = 0;
}

export function initHouseViewing(): void {
  onEvent('house_viewing_start', (id: unknown, seconds: unknown) => {
    const sec = Number(seconds);
    if (!Number.isFinite(sec) || sec <= 0) return;
    houseId = Number(id) || 0;
    endsAt = GetGameTimer() + sec * 1000;
    if (!tick) tick = setTick(frame);
  });
  onEvent('house_viewing_end', stop);
}

/** Für Tests */
export const viewingActive = (): boolean => tick !== 0;
