import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import * as SH from '../fraction/streifen';
import type { Einsatz } from '../fraction/streifen';
import { fractionCodename, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';
import { logService } from '../fraction/service-log';
import { codenameFromDb, fullName, netDate, onlineByName, type CodenameCache } from './streifen';

/**
 * PLY-11 Laptop – Einsatz-App (RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs). Datenhaltung: fraction/streifen.ts
 * (EinsatzHandler). Die Einsatz-Tabs gibt es in den Apps LSPD, FIB, GOVERMENT, ARMY und SPECIAL (Fraktionen 2/3/6/7).
 *
 * Abweichungen mit Grund (Sicherheit):
 * - Alle Aktionen nur im Dienst der Fraktionen 2/3/6/7 (Bestand: jeder Charakter, auch Zivilisten/Gangs, konnte
 *   fraktionsübergreifend sichtbare Einsätze anlegen und alle nicht-internen Einsätze lesen).
 * - Eintragen/Marker nur für Einsätze, die der Spieler sehen darf (Bestand: auch interne Einsätze anderer Fraktionen
 *   per ID).
 * Bug-Fix: Der 3-Sekunden-Timer der J-Taste löschte auch eine neuere ausstehende Eintragung (zweiter Einsatz
 * innerhalb von 3 s); jetzt nur die eigene.
 */
const log = createLogger('laptop:einsatz');

/** GetFactionIdForPrefix (Einsatz) */
const PREFIX_FACTION: Record<string, number> = { lspd: 2, fib: 3, GOVERMENT: 6, army: 7 };
export const EINSATZ_FRACTIONS = [2, 3, 6, 7];
export const inEinsatzService = (c: Character) => c.duty && EINSATZ_FRACTIONS.includes(c.fractionId);
/** Sichtbar: nicht intern, eigene Fraktion, oder (Special/gtf) Einsatz von LSPD/FIB/GOV/ARMY */
export const canSeeEinsatz = (c: Character, e: Einsatz) =>
  !e.isFactionInternal || e.fractionID === c.fractionId || (c.gtf && EINSATZ_FRACTIONS.includes(e.fractionID));

/** GetCreatorDisplayName: Codename (bzw. Standardname) im Spezialdienst, sonst Vor- und Nachname */
export function creatorDisplayName(c: Character | undefined): string {
  if (!c) return '';
  if (!c.specialduty) return fullName(c);
  const codename = fractionCodename(c); // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
  if (codename) return codename;
  return SPECIAL_UNIT_TITLE[c.fractionId] ?? 'Special Unit';
}

/* ---------- J-Taste (pendingQuickRegister) ---------- */
const pendingQuickRegister = new Map<number, number>();
export const QUICK_REGISTER_MS = 3000;
/** Für Tests */
export function resetEinsatzState(): void {
  pendingQuickRegister.clear();
  lastEinsatzNotify.clear();
}
export const pendingQuickRegisterFor = (accountId: number) => pendingQuickRegister.get(accountId);

async function einsatzJson(list: Einsatz[], cache: CodenameCache): Promise<string> {
  const out: Record<string, unknown>[] = [];
  for (const e of list) {
    const registeredStreifen: Record<string, unknown>[] = [];
    for (const s of e.registeredStreifen) {
      const members = [...(s.members ?? [])];
      for (let i = 0; i < members.length; i++) {
        const m = members[i]!;
        // Offline und echter Name: Codename aus der DB (falls beim Eintragen noch nicht umgewandelt)
        if (!onlineByName(m) && m.includes(' ')) {
          const cn = await codenameFromDb(m, cache);
          if (cn) members[i] = cn;
        }
      }
      registeredStreifen.push({ streifenId: s.streifenId, streifenName: s.streifenName, members });
    }
    out.push({
      id: e.id,
      name: e.name,
      cap: e.cap,
      fractionID: e.fractionID,
      isFactionInternal: e.isFactionInternal,
      createdBy: e.createdBy ?? '',
      createdAt: netDate(e.createdAt),
      registeredCount: SH.registeredCount(e.id),
      registeredStreifen,
    });
  }
  return JSON.stringify(out);
}

/** SendEinsätze: sichtbare Einsätze der eigenen Fraktion */
export async function sendEinsaetze(p: IvPlayer, cache: CodenameCache = new Map()): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  p.triggerEvent('laptop_einsatz_setData', 'einsätze', await einsatzJson(SH.einsaetzeForFaction(c.fractionId), cache));
}

/** SendEinsätzeSpecial: gemeinsame Einsätze von LSPD, FIB, GOV, ARMY (ohne Duplikate) */
export async function sendEinsaetzeSpecial(p: IvPlayer, cache: CodenameCache = new Map()): Promise<void> {
  if (!characterOf(p)) return;
  const list: Einsatz[] = [];
  const ids = new Set<number>();
  for (const f of EINSATZ_FRACTIONS) {
    for (const e of SH.einsaetzeForFaction(f)) {
      if (ids.has(e.id)) continue;
      ids.add(e.id);
      list.push(e);
    }
  }
  p.triggerEvent('laptop_einsatz_setData', 'einsätze', await einsatzJson(list, cache));
}

/** BroadcastEinsätze: an alle Online-Mitglieder der Fraktion */
export async function broadcastEinsaetze(targetFactionId: number): Promise<void> {
  const cache: CodenameCache = new Map();
  for (const ch of [...characters.values()]) {
    try {
      if (!ch?.player || !ch.player.exists) continue;
      if (ch.fractionId === targetFactionId) await sendEinsaetze(ch.player, cache);
    } catch (e) {
      log.error('BroadcastEinsätze fehlgeschlagen', e);
    }
  }
}

/** Aktive Streife des Spielers (Mitglied, eigene Fraktion) */
const activeStreifeOf = (fractionId: number, name: string) => SH.streifenByFaction(fractionId).find((s) => s.members && s.members.includes(name));

/** NotifyEinsatzkräfte: Mitglieder in Streifen mit Status grün/gelb, J zum Eintragen (3 s) */
function notifyEinsatzkraefte(fractionId: number, e: Einsatz): void {
  for (const ch of characters.values()) {
    if (!ch?.player || !ch.player.exists || ch.fractionId !== fractionId) continue;
    const s = activeStreifeOf(fractionId, fullName(ch));
    if (!s) continue;
    if (s.status !== 'available' && s.status !== 'busy') continue;
    notify(ch.player, 'blue', 'Einsatz', `Neuer Einsatz: ${e.name} - Drücke J zum Eintragen!`);
    const accountId = ch.accountId;
    const einsatzId = e.id;
    pendingQuickRegister.set(accountId, einsatzId);
    setTimeout(() => {
      if (pendingQuickRegister.get(accountId) === einsatzId) pendingQuickRegister.delete(accountId);
    }, QUICK_REGISTER_MS);
  }
}

/* ---------- Aktionen ---------- */

/** laptop_einsatz_load */
export async function loadEinsaetze(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  if (!inEinsatzService(c)) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
  await sendEinsaetze(p);
}

/** laptop_einsatz_loadFor */
export async function loadEinsaetzeFor(p: IvPlayer, prefix: string): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  if (!inEinsatzService(c)) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
  if (prefix === 'special') {
    if (!c.gtf) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
    return sendEinsaetzeSpecial(p);
  }
  const target = prefix && Object.prototype.hasOwnProperty.call(PREFIX_FACTION, prefix) ? PREFIX_FACTION[prefix]! : null;
  if (target === null || target <= 0) return sendEinsaetze(p);
  if (c.fractionId !== target) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]');
  await sendEinsaetze(p);
}

/** Audit 12.12.2026: Abstand zwischen zwei Einsätzen mit Benachrichtigung aller Einsatzkräfte (gegen Spam) */
export const EINSATZ_NOTIFY_COOLDOWN_MS = 30_000;
/** 13.12.2026: als Einstellung, Standard wie oben */
const einsatzNotifyCooldownMs = scaledSetting('einsatz.notifyCooldownSeconds', 'Einsatz-App: Abstand zwischen zwei Alarmierungen aller Einsatzkräfte je Person', 'Laptop', SECONDS_MS, EINSATZ_NOTIFY_COOLDOWN_MS, { min: 0, max: 3600 }, '0 = ohne Abstand');
const lastEinsatzNotify = new Map<number, number>();
/** true = Benachrichtigung erlaubt (und vorgemerkt); sonst Meldung an den Spieler */
function takeNotifySlot(p: IvPlayer, characterId: number): boolean {
  const now = Date.now();
  for (const [id, t] of lastEinsatzNotify) if (now - t >= einsatzNotifyCooldownMs()) lastEinsatzNotify.delete(id);
  if (lastEinsatzNotify.has(characterId)) {
    notify(p, 'red', 'Einsatz', 'Bitte warte kurz, bevor du erneut alle Einsatzkräfte alarmierst.');
    return false;
  }
  lastEinsatzNotify.set(characterId, now);
  return true;
}

/** laptop_einsatz_create */
export async function createEinsatz(p: IvPlayer, name: string, cap: number, isFactionInternal: boolean, notifyForces: boolean): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  if (!name || !name.trim()) return notify(p, 'red', 'Einsatz', 'Name ungültig!');
  if (cap <= 0) return notify(p, 'red', 'Einsatz', 'Cap muss größer als 0 sein!');
  if (notifyForces && !takeNotifySlot(p, c.characterId)) return;
  const e = SH.createEinsatz(name.trim(), cap, c.fractionId, isFactionInternal, creatorDisplayName(c));
  logService(c, 'mission_create', `Cap ${cap}${isFactionInternal ? ', intern' : ''}`, e.name); // LAPSTAFF 14.12.2026
  notify(p, 'green', 'Einsatz', 'Einsatz erstellt!');
  if (notifyForces) notifyEinsatzkraefte(c.fractionId, e);
  await broadcastEinsaetze(c.fractionId);
}

/** laptop_einsatz_bell: Einsatz 1199 (Cap 33), immer mit Benachrichtigung */
export async function bellEinsatz(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  if (!takeNotifySlot(p, c.characterId)) return;
  const e = SH.createEinsatz('1199', 33, c.fractionId, false, creatorDisplayName(c));
  logService(c, 'mission_create', 'Glocke (1199)', e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', 'Einsatz 1199 erstellt!');
  notifyEinsatzkraefte(c.fractionId, e);
  await broadcastEinsaetze(c.fractionId);
}

/** laptop_einsatz_update */
export async function updateEinsatz(p: IvPlayer, einsatzId: number, name: string, cap: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || e.fractionID !== c.fractionId) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  if (!name || !name.trim()) return notify(p, 'red', 'Einsatz', 'Name ungültig!');
  if (cap <= 0) return notify(p, 'red', 'Einsatz', 'Cap muss größer als 0 sein!');
  const current = SH.registeredCount(einsatzId);
  if (cap < current) return notify(p, 'red', 'Einsatz', `Cap kann nicht kleiner als aktuelle Registrierungen (${current}) sein!`);
  SH.updateEinsatz(einsatzId, name.trim(), cap);
  logService(c, 'mission_edit', `Cap ${cap}`, name.trim()); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', 'Einsatz aktualisiert!');
  await broadcastEinsaetze(c.fractionId);
}

/** laptop_einsatz_delete */
export async function deleteEinsatz(p: IvPlayer, einsatzId: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || e.fractionID !== c.fractionId) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  const einsatzName = e.name;
  SH.deleteEinsatz(einsatzId);
  logService(c, 'mission_delete', '', einsatzName); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', `Einsatz '${einsatzName}' gelöscht!`);
  await broadcastEinsaetze(c.fractionId);
}

/** laptop_einsatz_register: aktive Streife des Spielers eintragen */
export async function registerStreifen(p: IvPlayer, einsatzId: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || !canSeeEinsatz(c, e)) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  const current = SH.registeredCount(einsatzId);
  if (current >= e.cap) return notify(p, 'red', 'Einsatz', 'Einsatz ist bereits voll!');
  const s = activeStreifeOf(c.fractionId, fullName(c));
  if (!s) return notify(p, 'red', 'Einsatz', 'Du bist in keiner aktiven Streife!');
  if (SH.isStreifeRegistered(einsatzId, s.id)) return notify(p, 'red', 'Einsatz', 'Deine Streife ist bereits registriert!');
  if (current + (s.members?.length ?? 0) > e.cap) return notify(p, 'red', 'Einsatz', 'Nicht genug Platz für deine Streife!');
  // Anzeigenamen (Codename im Spezialdienst) bleiben fix, auch wenn der Spieler den Spezialdienst später verlässt
  const display = (s.members ?? []).map((m) => {
    const online = onlineByName(m);
    return online ? creatorDisplayName(online) : m;
  });
  if (SH.registerStreife(einsatzId, s.id, s.name, display)) {
    logService(c, 'mission_join', `Streife ${s.name}`, e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Einsatz', 'Streife erfolgreich registriert!');
    await broadcastEinsaetze(e.fractionID);
  } else {
    notify(p, 'red', 'Einsatz', 'Registrierung fehlgeschlagen!');
  }
}

/** laptop_einsatz_unregister */
export async function unregisterStreifen(p: IvPlayer, einsatzId: number, streifenId: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  // Audit 12.12.2026: die eigene Streife darf man auch aus dem Einsatz einer anderen Fraktion austragen
  const ownStreife = activeStreifeOf(c.fractionId, fullName(c));
  const allowed = e && (e.fractionID === c.fractionId || (canSeeEinsatz(c, e) && ownStreife?.id === streifenId));
  if (!e || !allowed) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  if (SH.unregisterStreife(einsatzId, streifenId)) {
    logService(c, 'mission_leave', `Streife #${streifenId}`, e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Einsatz', 'Streife erfolgreich ausgetragen!');
    await broadcastEinsaetze(e.fractionID);
  } else {
    notify(p, 'red', 'Einsatz', 'Austragung fehlgeschlagen!');
  }
}

/** laptop_einsatz_requestMarker: Standort an alle eingetragenen Einheiten */
export function requestMarker(p: IvPlayer, einsatzId: number): void {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || !canSeeEinsatz(c, e)) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  const pos = p.position;
  const requesterName = fullName(c);
  for (const rs of e.registeredStreifen) {
    // Gesamtprüfung 13.12.2026: Empfänger aus der Streife selbst (echte Namen) – rs.members enthält die Anzeigenamen
    // der Eintragung (Codename im Spezialdienst), die onlineByName nicht findet: Spezialkräfte bekamen keinen Marker
    const streife = SH.streifenById(rs.streifenId);
    if (!streife) continue;
    for (const m of streife.members) {
      const target = onlineByName(m);
      if (!target?.player || !target.player.exists) continue;
      notify(target.player, 'green', 'Einsatz', `${requesterName} hat euch angefordert!`);
      target.player.triggerEvent('player_setwaypoint', pos.x, pos.y);
    }
  }
  notify(p, 'green', 'Einsatz', 'Standort an alle registrierten Einheiten gesendet!');
}

/** laptop_einsatz_quickRegister (J-Taste; der Client sendet es bei jedem J – ohne ausstehende Eintragung still) */
export async function quickRegister(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  const einsatzId = pendingQuickRegister.get(c.accountId);
  if (einsatzId === undefined) return;
  pendingQuickRegister.delete(c.accountId);
  await registerStreifen(p, einsatzId);
}

export function registerLaptopEinsatz(): void {
  const id = arg.int(0, 2_147_483_647);
  const cap = arg.int(-2_147_483_648, 2_147_483_647);
  onClient('laptop_einsatz_load', [] as const, (p) => loadEinsaetze(p));
  onClient('laptop_einsatz_loadFor', [arg.optional(arg.str(32), '')] as const, (p, prefix) => loadEinsaetzeFor(p, prefix));
  onClient('laptop_einsatz_create', [arg.str(100), cap, arg.optional(arg.bool(), false), arg.optional(arg.bool(), false)] as const, (p, n, c, internal, nf) =>
    createEinsatz(p, n, c, internal, nf),
  );
  onClient('laptop_einsatz_bell', [] as const, (p) => bellEinsatz(p));
  onClient('laptop_einsatz_update', [id, arg.str(100), cap] as const, (p, e, n, c) => updateEinsatz(p, e, n, c));
  onClient('laptop_einsatz_delete', [id] as const, (p, e) => deleteEinsatz(p, e));
  onClient('laptop_einsatz_register', [id] as const, (p, e) => registerStreifen(p, e));
  onClient('laptop_einsatz_unregister', [id, id] as const, (p, e, s) => unregisterStreifen(p, e, s));
  onClient('laptop_einsatz_requestMarker', [id] as const, (p, e) => requestMarker(p, e));
  onClient('laptop_einsatz_quickRegister', [] as const, (p) => quickRegister(p));
}
