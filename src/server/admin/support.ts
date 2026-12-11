/**
 * Var.supportCalls / Var.lastSupportCall und Handler/Laptop/Service/SupportCallHandler.cs.
 * Gefüllt von /support; gelesen/bearbeitet vom Admin-Laptop (ADM-01, folgt).
 */
export interface SupportCall {
  id: number;
  accname: string;
  name: string;
  text: string;
  worker: string;
  time: Date;
  x: number;
  y: number;
  z: number;
}

export const supportCalls = new Map<number, SupportCall>();
let lastSupportCall = 0;

export function addSupportCall(accname: string, name: string, text: string, x: number, y: number, z: number): SupportCall {
  const call: SupportCall = { id: lastSupportCall, accname, name, text, worker: '', time: new Date(), x, y, z };
  supportCalls.set(call.id, call);
  lastSupportCall++;
  return call;
}
