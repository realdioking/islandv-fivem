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
import { logService, logSpecialAction, type ServiceAction } from '../fraction/service-log';
import { specialAccess } from './special';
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
 *
 * SPECIAL-Verwaltung/Einsatz 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md, Betreiberwunsch „Einsatz app soll
 * behörden übergreifend sein …“):
 * - Jeder Einsatz hat eine Zugriffsliste (Einsatz.access, fraction/streifen.ts). Sehen, Eintragen, Austragen der eigenen
 *   Streife und Marker: Fraktionen der Liste (wie bisher „nicht intern“), Bearbeiten/Löschen weiter nur die anlegende Fraktion.
 * - Glocke (1199): Zugriff und Alarmierung für alle Exekutivbehörden SAPD, FIB, GOV, Army (bisher nur die eigene Fraktion).
 * - Plus: die UI sendet die gewählten Staatsfraktionen (5. Argument „2,3,7“); die eigene ist immer dabei, nur 2/3/6/7 zählen.
 *   Ohne 5. Argument wie bisher (intern → nur eigene, sonst alle).
 * - Live-Aktualisierung an alle Fraktionen mit Zugriff; Special-Ansicht (gtf mit Zugriff auf die Special-App) erhält die
 *   gemeinsame Liste mit 3. Argument 'special'.
 * - Aktionen im Special Duty zusätzlich im Special-Duty-Protokoll (logSpecialAction).
 */
const log = createLogger('laptop:einsatz');

/** GetFactionIdForPrefix (Einsatz) */
const PREFIX_FACTION: Record<string, number> = { lspd: 2, fib: 3, GOVERMENT: 6, army: 7 };
export const EINSATZ_FRACTIONS: number[] = [...SH.EINSATZ_ACCESS_FRACTIONS];
export const inEinsatzService = (c: Character) => c.duty && EINSATZ_FRACTIONS.includes(c.fractionId);
/**
 * Sichtbar: Fraktion in der Zugriffsliste (SPECIAL-Verwaltung/Einsatz 15.12.2026; bisher „nicht intern oder eigene“),
 * oder (Special/gtf, unverändert) Einsatz von LSPD/FIB/GOV/ARMY
 */
export const canSeeEinsatz = (c: Character, e: Einsatz) =>
  e.access.includes(c.fractionId) || e.fractionID === c.fractionId || (specialAccess(c) && EINSATZ_FRACTIONS.includes(e.fractionID));
/**
 * Ansicht „Special Units“ der Einsatz-App. SUZUGRIFF 15.12.2026: Special-Zugriff (Special Duty, R10+ von PD/FIB/GOV/Army,
 * Chiefs, Commander) statt Unit-Mitgliedschaft (gtf) – Mitglieder sehen sie erst im Special Duty.
 */
export const specialEinsatzView = (c: Character | undefined): boolean => !!c && inEinsatzService(c) && specialAccess(c);
/** Kennung der Special-Liste (3. Argument von laptop_einsatz_setData) */
export const SPECIAL_EINSATZ_VIEW = 'special';

/** SPECIAL-Verwaltung 15.12.2026: Glocke alarmiert in diesen Fraktionen nur Mitglieder im Special Duty (GOV) */
export const BELL_SPECIAL_DUTY_ONLY: readonly number[] = [6];

/** SPECIAL-Verwaltung 15.12.2026: Einsatz-Aktion im Special Duty zusätzlich im Special-Duty-Protokoll */
function logEinsatz(c: Character, action: ServiceAction, detail: string, target: string): void {
  logService(c, action, detail, target); // LAPSTAFF 14.12.2026: Dienstprotokoll (unverändert)
  if (c.specialduty) logSpecialAction(c, action, detail, target);
}

/** Zugriffsliste aus der UI („2,3,7“) – nur Exekutivbehörden; '' = keine Angabe (Bestand) */
export function parseAccessList(raw: string): number[] | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const ids = text
    .split(',')
    .map((t) => Number(t.trim()))
    .filter((n) => Number.isInteger(n) && EINSATZ_FRACTIONS.includes(n));
  return [...new Set(ids)];
}
/** Kurzbezeichnung der Fraktionen (Protokoll, Meldungen) */
const ACCESS_LABEL: Readonly<Record<number, string>> = { 2: 'SAPD', 3: 'FIB', 6: 'GOV', 7: 'U.S. Army' };
export const accessText = (access: readonly number[]): string => access.map((f) => ACCESS_LABEL[f] ?? String(f)).join(', ');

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
      // SPECIAL-Verwaltung/Einsatz 15.12.2026: Fraktionen mit Zugriff (Anzeige in der Einsatz-App)
      access: [...e.access],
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

/** Gemeinsame Einsätze von LSPD, FIB, GOV, ARMY (ohne Duplikate) */
function specialEinsaetze(): Einsatz[] {
  const list: Einsatz[] = [];
  const ids = new Set<number>();
  for (const f of EINSATZ_FRACTIONS) {
    for (const e of SH.einsaetzeForFaction(f)) {
      if (ids.has(e.id)) continue;
      ids.add(e.id);
      list.push(e);
    }
  }
  return list;
}

/**
 * SendEinsätzeSpecial: gemeinsame Einsätze von LSPD, FIB, GOV, ARMY. SPECIAL-Verwaltung/Einsatz 15.12.2026: 3. Argument
 * 'special', damit die Einsatz-App die Liste nur in der Ansicht „Special Units“ übernimmt.
 */
export async function sendEinsaetzeSpecial(p: IvPlayer, cache: CodenameCache = new Map()): Promise<void> {
  if (!characterOf(p)) return;
  p.triggerEvent('laptop_einsatz_setData', 'einsätze', await einsatzJson(specialEinsaetze(), cache), SPECIAL_EINSATZ_VIEW);
}

/**
 * BroadcastEinsätze: an alle Online-Mitglieder der Fraktionen mit Zugriff. SPECIAL-Verwaltung/Einsatz 15.12.2026: statt
 * nur der anlegenden Fraktion alle Fraktionen der Zugriffsliste (Zahl = nur diese Fraktion wie bisher); Listen je
 * Fraktion einmal gebaut. Mitglieder mit Special-Ansicht erhalten zusätzlich die gemeinsame Liste.
 */
export async function broadcastEinsaetze(targets: number | readonly number[]): Promise<void> {
  const fractions = typeof targets === 'number' ? [targets] : targets;
  const cache: CodenameCache = new Map();
  const lists = new Map<number, Promise<string>>();
  let special: Promise<string> | undefined;
  for (const ch of [...characters.values()]) {
    try {
      if (!ch?.player || !ch.player.exists) continue;
      if (fractions.includes(ch.fractionId)) {
        let json = lists.get(ch.fractionId);
        if (!json) {
          json = einsatzJson(SH.einsaetzeForFaction(ch.fractionId), cache);
          lists.set(ch.fractionId, json);
        }
        const text = await json;
        if (ch.player.exists) ch.player.triggerEvent('laptop_einsatz_setData', 'einsätze', text);
      }
      if (specialEinsatzView(ch)) {
        special ??= einsatzJson(specialEinsaetze(), cache);
        const text = await special;
        if (ch.player.exists) ch.player.triggerEvent('laptop_einsatz_setData', 'einsätze', text, SPECIAL_EINSATZ_VIEW);
      }
    } catch (e) {
      log.error('BroadcastEinsätze fehlgeschlagen', e);
    }
  }
}

/** Aktive Streife des Spielers (Mitglied, eigene Fraktion) */
const activeStreifeOf = (fractionId: number, name: string) => SH.streifenByFaction(fractionId).find((s) => s.members && s.members.includes(name));

/**
 * NotifyEinsatzkräfte: Mitglieder in Streifen mit Status grün/gelb, J zum Eintragen (3 s). SPECIAL-Verwaltung/Einsatz
 * 15.12.2026: alle Fraktionen der Zugriffsliste (bisher nur die anlegende Fraktion) – Regel je Fraktion unverändert.
 */
function notifyEinsatzkraefte(fractions: readonly number[], e: Einsatz, specialDutyOnly: readonly number[] = []): void {
  for (const ch of characters.values()) {
    if (!ch?.player || !ch.player.exists || !fractions.includes(ch.fractionId)) continue;
    const s = activeStreifeOf(ch.fractionId, fullName(ch));
    const ready = !!s && (s.status === 'available' || s.status === 'busy');
    if (specialDutyOnly.includes(ch.fractionId)) {
      // SPECIAL-Verwaltung 15.12.2026 (Glocke, GOV): nur im Special Duty (duty + specialduty, fraction/core.ts
      // changeSpecialDuty) – unabhängig vom Streifenstatus; J nur mit grüner/gelber Streife (sonst nichts einzutragen)
      if (!ch.duty || !ch.specialduty) continue;
      if (!ready) {
        notify(ch.player, 'blue', 'Einsatz', `Neuer Einsatz: ${e.name} (alle Exekutivbehörden)`);
        continue;
      }
    } else if (!ready) continue;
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
    if (!specialAccess(c)) return p.triggerEvent('laptop_einsatz_setData', 'einsätze', '[]'); // SUZUGRIFF (vorher gtf)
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

/**
 * laptop_einsatz_create. SPECIAL-Verwaltung/Einsatz 15.12.2026: `accessRaw` = gewählte Staatsfraktionen („2,3,7“) aus
 * dem Plus-Fenster; serverseitig auf 2/3/6/7 begrenzt, eigene Fraktion immer dabei. Leer = Bestand (Kästchen „intern“).
 */
export async function createEinsatz(p: IvPlayer, name: string, cap: number, isFactionInternal: boolean, notifyForces: boolean, accessRaw = ''): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  if (!name || !name.trim()) return notify(p, 'red', 'Einsatz', 'Name ungültig!');
  if (cap <= 0) return notify(p, 'red', 'Einsatz', 'Cap muss größer als 0 sein!');
  if (notifyForces && !takeNotifySlot(p, c.characterId)) return;
  const e = SH.createEinsatz(name.trim(), cap, c.fractionId, isFactionInternal, creatorDisplayName(c), parseAccessList(accessRaw));
  // LAPSTAFF 14.12.2026 (Text wie bisher); seit 15.12.2026 mit den Fraktionen bei geteiltem Zugriff
  logEinsatz(c, 'mission_create', `Cap ${cap}${e.isFactionInternal ? ', intern' : e.access.length < EINSATZ_FRACTIONS.length ? `, Zugriff ${accessText(e.access)}` : ''}`, e.name);
  notify(p, 'green', 'Einsatz', 'Einsatz erstellt!');
  if (notifyForces) notifyEinsatzkraefte(e.access, e);
  await broadcastEinsaetze(e.access);
}

/**
 * laptop_einsatz_bell: Einsatz 1199 (Cap 33), immer mit Benachrichtigung. SPECIAL-Verwaltung/Einsatz 15.12.2026
 * (Betreiberwunsch „wenn man auf die glocke klickt sollen alle exekutivbehörden sprich PD, FIB, GOV und Army den einsatz
 * bekommen“): Zugriff, Alarmierung und Live-Liste für SAPD, FIB, GOV und Army.
 */
export async function bellEinsatz(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  if (!takeNotifySlot(p, c.characterId)) return;
  const e = SH.createEinsatz('1199', 33, c.fractionId, false, creatorDisplayName(c), EINSATZ_FRACTIONS);
  logEinsatz(c, 'mission_create', 'Glocke (1199)', e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', 'Einsatz 1199 erstellt!');
  // Betreiberwunsch 15.12.2026 „Soll nur GOV mitglieder die im specialduty sind alamieren“: SAPD/FIB/Army wie bisher
  // (Streife grün/gelb), GOV nur Mitglieder im Special Duty. Sehen (Liste) bleibt für alle vier Behörden.
  notifyEinsatzkraefte(e.access, e, BELL_SPECIAL_DUTY_ONLY);
  await broadcastEinsaetze(e.access);
}

/** laptop_einsatz_update */
/**
 * laptop_einsatz_update. SPECIAL-Verwaltung/Einsatz 15.12.2026 (Betreiberwunsch „Einsatz-Zugriff … Doch änderbar
 * machen“): optional 4. Argument = neue Zugriffsliste („2,7“, '' = unverändert). Ändern darf wie bisher nur die anlegende
 * Fraktion; die eigene bleibt immer drin. Fraktionen ohne Zugriff verlieren den Einsatz live, ihre Anmeldungen werden
 * entfernt (fraction/streifen.ts setEinsatzAccess). Live-Liste an alte und neue Zugriffsfraktionen.
 */
export async function updateEinsatz(p: IvPlayer, einsatzId: number, name: string, cap: number, accessRaw = ''): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || e.fractionID !== c.fractionId) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  if (!name || !name.trim()) return notify(p, 'red', 'Einsatz', 'Name ungültig!');
  if (cap <= 0) return notify(p, 'red', 'Einsatz', 'Cap muss größer als 0 sein!');
  const current = SH.registeredCount(einsatzId);
  if (cap < current) return notify(p, 'red', 'Einsatz', `Cap kann nicht kleiner als aktuelle Registrierungen (${current}) sein!`);
  SH.updateEinsatz(einsatzId, name.trim(), cap);
  const requested = parseAccessList(accessRaw);
  const change = requested ? SH.setEinsatzAccess(einsatzId, requested) : undefined;
  const changed = !!change && (change.old.length !== e.access.length || change.old.some((f, i) => f !== e.access[i]));
  let detail = `Cap ${cap}`;
  if (changed) detail += `, Zugriff ${accessText(change!.old)} → ${accessText(e.access)}`;
  if (change && change.removed.length) detail += `, ausgetragen: ${change.removed.map((r) => r.streifenName).join(', ')}`;
  logEinsatz(c, 'mission_edit', detail, name.trim()); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', 'Einsatz aktualisiert!');
  // SPECIAL-Verwaltung/Einsatz 15.12.2026: alle Fraktionen mit (bisherigem oder neuem) Zugriff
  await broadcastEinsaetze(changed ? [...new Set([...change!.old, ...e.access])] : e.access);
}

/** laptop_einsatz_delete */
export async function deleteEinsatz(p: IvPlayer, einsatzId: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !inEinsatzService(c)) return;
  const e = SH.einsatzById(einsatzId);
  if (!e || e.fractionID !== c.fractionId) return notify(p, 'red', 'Einsatz', 'Einsatz nicht gefunden!');
  const einsatzName = e.name;
  SH.deleteEinsatz(einsatzId);
  logEinsatz(c, 'mission_delete', '', einsatzName); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einsatz', `Einsatz '${einsatzName}' gelöscht!`);
  await broadcastEinsaetze(e.access); // SPECIAL-Verwaltung/Einsatz 15.12.2026: alle Fraktionen mit Zugriff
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
    logEinsatz(c, 'mission_join', `Streife ${s.name}`, e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Einsatz', 'Streife erfolgreich registriert!');
    await broadcastEinsaetze(e.access); // SPECIAL-Verwaltung/Einsatz 15.12.2026: alle Fraktionen mit Zugriff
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
    logEinsatz(c, 'mission_leave', `Streife #${streifenId}`, e.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Einsatz', 'Streife erfolgreich ausgetragen!');
    await broadcastEinsaetze(e.access); // SPECIAL-Verwaltung/Einsatz 15.12.2026: alle Fraktionen mit Zugriff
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
  // SPECIAL-Verwaltung/Einsatz 15.12.2026: 5. Argument (optional) = Fraktionen mit Zugriff („2,3,7“)
  onClient('laptop_einsatz_create', [arg.str(100), cap, arg.optional(arg.bool(), false), arg.optional(arg.bool(), false), arg.optional(arg.str(32), '')] as const, (p, n, c, internal, nf, access) =>
    createEinsatz(p, n, c, internal, nf, access),
  );
  onClient('laptop_einsatz_bell', [] as const, (p) => bellEinsatz(p));
  // SPECIAL-Verwaltung/Einsatz 15.12.2026: 4. Argument (optional) = neue Zugriffsliste
  onClient('laptop_einsatz_update', [id, arg.str(100), cap, arg.optional(arg.str(32), '')] as const, (p, e, n, c, access) => updateEinsatz(p, e, n, c, access));
  onClient('laptop_einsatz_delete', [id] as const, (p, e) => deleteEinsatz(p, e));
  onClient('laptop_einsatz_register', [id] as const, (p, e) => registerStreifen(p, e));
  onClient('laptop_einsatz_unregister', [id, id] as const, (p, e, s) => unregisterStreifen(p, e, s));
  onClient('laptop_einsatz_requestMarker', [id] as const, (p, e) => requestMarker(p, e));
  onClient('laptop_einsatz_quickRegister', [] as const, (p) => quickRegister(p));
}
