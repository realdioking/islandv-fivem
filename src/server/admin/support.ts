/**
 * Var.supportCalls / Var.lastSupportCall und Handler/Laptop/Service/SupportCallHandler.cs.
 * Gefüllt von /support; gelesen/bearbeitet vom Admin-Laptop (ADM-01, folgt).
 *
 * 12.12.2026 (Ticketsystem): Jede Anfrage ist zusätzlich ein dauerhaftes Ticket in `support_tickets`
 * (laptop/tickets.ts). `ticketId` verknüpft den Live-Eintrag mit diesem Ticket; wird das Ticket erledigt, fällt der
 * Live-Eintrag weg (removeSupportCallsOfTicket), damit die Liste im Speicher nicht unbegrenzt wächst.
 */
export interface SupportCall {
  id: number;
  accname: string;
  name: string;
  text: string;
  worker: string;
  /** Account des Bearbeiters (12.12.2026: Prüfung eigenes/freies/fremdes Ticket nicht nur über den Namen) */
  workerAccountId?: number;
  time: Date;
  x: number;
  y: number;
  z: number;
  /** ID in `support_tickets` (fehlt, wenn das Ticket nicht gespeichert werden konnte) */
  ticketId?: number;
}

export const supportCalls = new Map<number, SupportCall>();
let lastSupportCall = 0;

export function addSupportCall(accname: string, name: string, text: string, x: number, y: number, z: number, ticketId?: number): SupportCall {
  const call: SupportCall = { id: lastSupportCall, accname, name, text, worker: '', time: new Date(), x, y, z };
  if (ticketId !== undefined) call.ticketId = ticketId;
  supportCalls.set(call.id, call);
  lastSupportCall++;
  return call;
}

/** Live-Einträge eines gespeicherten Tickets entfernen (Ticket erledigt) */
export function removeSupportCallsOfTicket(ticketId: number): void {
  for (const [id, call] of supportCalls) if (call.ticketId === ticketId) supportCalls.delete(id);
}

/**
 * 12.12.2026: Live-Einträge ohne gespeichertes Ticket (Datenbank war bei /support nicht erreichbar) eines Accounts
 * entfernen – beim Verlassen des Spielers (laptop/support.ts, Hook playerLeaving). Ohne das blieben sie für immer im
 * Speicher, weil kein Ticketstatus sie aufräumt.
 */
export function removeLiveSupportCallsOf(accname: string): void {
  if (!accname) return;
  for (const [id, call] of supportCalls) if (call.ticketId === undefined && call.accname === accname) supportCalls.delete(id);
}
