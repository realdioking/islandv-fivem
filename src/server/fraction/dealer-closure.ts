import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { HOURS_MS, scaledSetting } from '../core/tuning';

/**
 * Phase 3 – Schließzeit der Händler nach einer erfolgreichen Razzia des Staats (fraction/gangwar.ts, ADR-026).
 * Gespeichert in `dealer_raid` (V022), damit ein Neustart die Schließung nicht aufhebt.
 */
const log = createLogger('dealer-closure');
/** 15.12.2026: Schließzeit in /settings → Dealer (Standard wie bisher 3 h) */
export const closedMs = scaledSetting('drugDealer.raidClosedHours', 'Dealer nach erfolgreicher Razzia geschlossen für', 'Dealer', HOURS_MS, 3 * 3_600_000, { min: 0, max: 168 });
const closed = new Map<number, number>();

export const closedUntil = (dealerId: number): number => closed.get(dealerId) ?? 0;
export const isClosed = (dealerId: number, now = Date.now()): boolean => closedUntil(dealerId) > now;

export function closeDealer(dealerId: number, now = Date.now(), q: Queryable | null = null): void {
  const until = now + closedMs();
  closed.set(dealerId, until);
  void (q ?? db())
    .execute('INSERT INTO `dealer_raid` (`dealer_id`, `closed_until`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `closed_until` = VALUES(`closed_until`)', [dealerId, toDbDateTime(new Date(until))])
    .catch((e) => log.error(`Schließung Händler ${dealerId} speichern`, e));
}

export async function loadDealerClosures(q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ dealer_id: number; closed_until: unknown }>('SELECT `dealer_id`, `closed_until` FROM `dealer_raid`');
  closed.clear();
  for (const r of rows) {
    const d = parseDbDate(r.closed_until);
    if (d) closed.set(Number(r.dealer_id), d.getTime());
  }
  return closed.size;
}

/** Für Tests */
export function resetDealerClosures(): void {
  closed.clear();
}
