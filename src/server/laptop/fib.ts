import { stateCrossView } from './state-cross';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { endCivilduty, endDutyStatus } from '../fraction/core';
import { medicCalls } from '../death/medic-calls';
import { onServiceCallsChanged, serviceCalls, serviceCallsChanged } from '../phone/service';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import * as akte from './akte';
import { findParagraph } from './akte';
import { registerLaptopInvites } from './invites';
import { searchVehicle } from './kennzeichen';
import * as rund from './rundmeldung';
import { Fraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import {
  FIB,
  LEAD_RANK,
  LSPD,
  acceptLspdCall,
  addMember,
  bool,
  callEntry,
  closeLspdCall,
  downrank,
  fmtSuspend,
  fullName,
  kick,
  leitstelleName,
  lspdCallList,
  manageData,
  num,
  officerEntry,
  prisonList,
  toggleFmedic,
  toggleGtf,
  uprank,
  type MemberData,
  type OverviewData,
  type ServiceCallData,
  type StateFractionConfig,
} from './lspd';

/**
 * PLY-11 Laptop – FIB (RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs). `laptop_getUserFractionID` liegt in core.ts.
 * Die Suspendierung (laptop_fib_getSuspend/setSuspend) wird von allen Staatsfraktions-Apps benutzt (LSPD, LSMC, DMV,
 * DOJ, Army senden refreshFractionId 2/1/4/6/7); berechtigt ist nur die FIB-Leitung (Rang 10+).
 *
 * Nicht hier registriert (Client biegt um): laptop_fib_streifenActive / laptop_fib_streifen_* (→ laptop_streifen_*),
 * laptop_fib_einsatzActive (→ laptop_einsatz_loadFor).
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT gtf/fmedic: Keine Fraktionsprüfung – jeder Spieler ab Rang 11 irgendeiner Fraktion (gtf zusätzlich jeder
 *   HRT-Chief) konnte jedem Spieler (online/offline, per Account-ID) HRT bzw. Feldmedic geben/nehmen. Jetzt nur FIB,
 *   Ziel im FIB.
 * - SICHERHEIT kick/uprank/downrank: Ziel ohne Fraktionsprüfung (siehe lspd.ts); Kick jetzt nur niedrigere Ränge.
 * - SICHERHEIT setSuspend: Jede Charakter-ID (auch Gangs/Zivilisten, auch nicht existierende) konnte suspendiert
 *   werden. Jetzt nur existierende Mitglieder staatlicher Fraktionen (1, 2, 3, 4, 6, 7) – die Apps, die es anbieten.
 * - BUG removeCrime: FIB.vue sendet (characterId, paragraph_id, reason_id), der Bestand reichte das unverändert als
 *   (reason_id, paragraph_id) weiter – gelöscht wurde nie die gewählte Akte. Jetzt getauscht wie im LSPD-Laptop.
 * - BUG fibmanageActive: `rankname` war für alle Mitglieder der Rang des Betrachters. Jetzt der Rang des Mitglieds.
 * - BUG prisonActive: FIB.vue/fib.js fordern die Häftlingsliste an, der Bestand hatte keinen Handler (Tab leer).
 *   Jetzt wie im LSPD-Laptop, Antwort laptop_fib_setPrisonActive.
 * - BUG downrank (offline): Rang 1 konnte auf 0 gesetzt werden – jetzt wie online „bereits im niedrigsten Rang“.
 * - fmedic: Cap-Prüfung nach der Fraktion des Ziels (= FIB nach der Fraktionsprüfung).
 * - Ortungs-Cooldown (CharacterHandler.locateTime, 60 Sekunden) liegt hier als Ablaufzeit je Charakter.
 * - Alle Queries parametrisiert.
 */
const ID = arg.int(0, 2_147_483_647);
const DENIED = 'Du bist dazu nicht berechtigt!';
/** Staatsfraktionen mit Suspendierungs-Funktion in der App */
const SUSPENDABLE = new Set(PUBLIC_SERVICE_FRACTIONS);
/** 13.12.2026: Sperre je georteter Person als Einstellung (Standard 60 s) */
const locateCooldownMs = scaledSetting('fib.locateCooldownSeconds', 'FIB-Laptop: Orten derselben Person erst wieder nach', 'Laptop', SECONDS_MS, 60_000, { min: 0, max: 3600 }, '0 = ohne Sperre');
const PHONE_ITEM = 4;

export const FIB_CONFIG: StateFractionConfig = {
  fractionId: FIB,
  manageEvent: 'laptop_fib_setManageActive',
  unit: 'HRT',
  chief: (c) => c.hrtchief,
  civilduty: true,
  floorMessage: true,
  fmedicCapText: 'Das FMEDIC-Cap ist bereits erreicht!',
};

const onlineByCharacterId = (id: number) => [...characters.values()].find((c) => c.characterId === id);

/* ------------------------------------------------------------------ */
/*  Übersicht                                                           */
/* ------------------------------------------------------------------ */

/** laptop_fib_fibhomeActive: FIB oder Leitung (10+) von LSPD/DOJ/Army; die Beamtenliste nur für das FIB. null = kein Zugriff */
export function fibOverview(c: Character): OverviewData | null {
  const own = c.fractionId === FIB;
  const cross = (c.fractionId === LSPD || c.fractionId === Fraction.DOJ || c.fractionId === Fraction.ARMY) && c.fracRank >= LEAD_RANK;
  // Staatsleitung ab Rang 10 im Dienst sieht auch, wer da ist (Betreiberwunsch 12.12.2026; Spezialdienst bleibt verborgen)
  const crossView = stateCrossView(c, FIB);
  if (!own && !cross && !crossView) return null;
  const officers: MemberData[] = [];
  let duty = 0;
  let specialduty = 0;
  let offduty = 0;
  for (const t of characters.values()) {
    if (!t.aduty && !t.specialduty && t.fractionId === FIB) {
      if (own || crossView) officers.push(officerEntry(t));
      if (t.duty) duty++;
      else offduty++;
    }
    if (t.fractionId === FIB && t.specialduty) specialduty++;
  }
  return { duty, specialduty, offduty, officers, leitstelle: leitstelleName(FIB), defconLevel: world.defconLevel };
}

/* ------------------------------------------------------------------ */
/*  Notrufe                                                             */
/* ------------------------------------------------------------------ */

/** Dispatch-Liste: LSPD-Notrufe; ab Rang 9 zusätzlich LSMC, GOV, ARMY, DRIVING */
export function fibCallList(c: Character): ServiceCallData[] {
  if (c.fractionId !== FIB) return [];
  const list = lspdCallList();
  if (c.fracRank >= 9) {
    for (const m of medicCalls()) list.push(callEntry(m, m.reason, '(LSMC)'));
    for (const g of serviceCalls('gov').values()) list.push(callEntry(g, g.text, '(GOV)'));
    for (const a of serviceCalls('army').values()) list.push(callEntry(a, a.text, '(ARMY)'));
    for (const d of serviceCalls('driving').values()) list.push(callEntry(d, d.text, '(DRIVING)'));
  }
  return list;
}

export function sendFibServices(p: IvPlayer, c: Character): void {
  p.triggerEvent('laptop_fib_setServiceActive', JSON.stringify(fibCallList(c)));
}

/** LaptopFIBEvent.UpdateAllFIBMembers: Liste an alle FIB-Mitglieder im Dienst */
export function updateAllFibMembers(): void {
  for (const o of characters.values()) {
    if (o.fractionId === FIB && o.duty) sendFibServices(o.player, o);
  }
}

/* ------------------------------------------------------------------ */
/*  Most Wanted / Ortung                                                */
/* ------------------------------------------------------------------ */

export interface WantedData {
  id: number;
  name: string;
  time: number;
  money: number;
}

/** laptop_fib_fibMostWanted: Online-Spieler mit > 10 HE oder ≥ $50.000 offener Akten (Akten aus character_crime) */
export async function mostWanted(c: Character): Promise<WantedData[]> {
  const wanteds: WantedData[] = [];
  if (c.fractionId !== FIB) return wanteds;
  const online = [...characters.values()];
  if (online.length === 0) return wanteds;
  const ids = online.map((o) => o.characterId);
  const rows = await db().query(`SELECT \`character_id\`, \`category\`, \`paragraph\` FROM \`character_crime\` WHERE \`character_id\` IN (${ids.map(() => '?').join(', ')})`, ids);
  for (const o of online) {
    let he = 0;
    let pay = 0;
    for (const r of rows) {
      if (num(r.character_id) !== o.characterId) continue;
      const para = findParagraph(num(r.category), num(r.paragraph));
      if (!para || !akte.crimeCategories().some((k) => k.category === para.category)) continue;
      pay += para.price;
      he += para.time;
    }
    if (he > 10 || pay >= 50000) wanteds.push({ id: o.characterId, name: fullName(o), time: he, money: pay });
  }
  return wanteds;
}

const locateCooldown = new Map<number, number>();
/** Nur für Tests */
export function resetFibState(): void {
  locateCooldown.clear();
}

/** laptop_fib_locatePlayer: FIB oder LSPD ab Rang 12. Gründe: 1 ok, 2 keine Verbindung, 4 Cooldown, 5 Funkloch */
export function locatePlayer(p: IvPlayer, c: Character, playerName: string): void {
  if (!(c.fractionId === FIB || (c.fractionId === LSPD && c.fracRank >= 12))) return;
  if (!c.duty) return; // Audit 12.12.2026: Orten nur im Dienst
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t || t.aduty || !t.inv.hasItem(PHONE_ITEM) || t.flightMode) return p.triggerEvent('laptop_fib_setLocateReason', 2);
  const until = locateCooldown.get(t.characterId) ?? 0;
  if (until > Date.now()) return p.triggerEvent('laptop_fib_setLocateReason', 4);
  if (t.player.dimension !== 0) return p.triggerEvent('laptop_fib_setLocateReason', 5);
  // Audit 12.12.2026: abgelaufene Sperren entfernen (Map wuchs mit jedem georteten Charakter)
  const now = Date.now();
  for (const [id, u] of locateCooldown) if (u <= now) locateCooldown.delete(id);
  locateCooldown.set(t.characterId, Date.now() + locateCooldownMs());
  const pos = t.player.position;
  p.triggerEvent('laptop_fib_setLocateReason', 1);
  p.triggerEvent('laptop_fib_navigate', pos.x, pos.y);
}

/* ------------------------------------------------------------------ */
/*  Verwaltung                                                          */
/* ------------------------------------------------------------------ */

export async function sendFibManage(p: IvPlayer, c: Character): Promise<void> {
  if (c.fractionId !== FIB) return;
  p.triggerEvent('laptop_fib_setManageActive', JSON.stringify(await manageData(c, FIB, true)));
}

/** laptop_fib_civilduty: Zivildienst umschalten (FIB-Leitung, Ziel im FIB) */
export async function toggleCivilduty(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== FIB || c.fracRank < LEAD_RANK) return;
  const t = characters.get(accountId);
  if (t && t.fractionId === FIB) {
    t.civilduty = !t.civilduty;
    if (!t.civilduty) endCivilduty(t);
    notify(p, 'green', 'Zivildienst', `Du hast ${fullName(t)}${t.civilduty ? ' zum Zivildienst hinzugefügt!' : ' aus dem Zivildienst entfernt!'}`);
    notify(t.player, t.civilduty ? 'green' : 'red', 'Zivildienst', t.civilduty ? 'Du kannst nun am Zivildienst-Punkt in den Undercover-Einsatz gehen.' : 'Du wurdest aus dem Zivildienst entfernt.');
    await db().execute('UPDATE `characters` SET `civilduty` = ?, `civilduty_active` = 0, `civilduty_firstname` = NULL, `civilduty_lastname` = NULL WHERE `id` = ?', [
      t.civilduty ? 1 : 0,
      t.characterId,
    ]);
  } else {
    const [r] = await db().query('SELECT `id`, `firstname`, `lastname`, `civilduty` FROM `characters` WHERE `account_id` = ? AND `fractionID` = ? LIMIT 1', [accountId, FIB]);
    if (!r) {
      if (t) return notify(p, 'red', 'Fehler', 'Nur FIB-Mitglieder können zum Zivildienst hinzugefügt werden!');
      return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    }
    const next = !bool(r.civilduty);
    await db().execute(
      'UPDATE `characters` SET `civilduty` = ?, `civilduty_active` = 0, `civilduty_firstname` = NULL, `civilduty_lastname` = NULL WHERE `id` = ? AND `fractionID` = ?',
      [next ? 1 : 0, num(r.id), FIB],
    );
    notify(p, 'green', 'Zivildienst', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')}${next ? ' zum Zivildienst hinzugefügt!' : ' aus dem Zivildienst entfernt!'}`);
  }
  await sendFibManage(p, c);
}

/* ------------------------------------------------------------------ */
/*  Suspendierung                                                       */
/* ------------------------------------------------------------------ */

const isFibLead = (c: Character) => c.fractionId === FIB && c.fracRank >= LEAD_RANK;

export async function getSuspend(p: IvPlayer, c: Character, characterId: number): Promise<void> {
  if (!isFibLead(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  let suspend: Date | null;
  const t = onlineByCharacterId(characterId);
  if (t) suspend = t.suspend;
  else {
    const [r] = await db().query('SELECT `suspend` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
    suspend = r ? parseDbDate(r.suspend) : null;
  }
  p.triggerEvent('laptop_fib_setSuspendData', characterId, suspend && suspend.getTime() > Date.now() ? fmtSuspend(suspend) : '');
}

/**
 * DateTime.TryParse (de-DE) für die Formate der Apps: "yyyy-MM-dd HH:mm[:ss]" (ISO, auch mit T) und
 * "dd.MM.yyyy HH:mm[:ss]"; ohne Uhrzeit = Mitternacht. Ungültige Kalenderdaten → null.
 */
export function parseSuspendDate(s: string): Date | null {
  const t = s.trim();
  let y: number, mo: number, d: number, h = 0, mi = 0, se = 0;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] !== undefined) [h, mi, se] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  } else {
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] !== undefined) [h, mi, se] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  }
  if (h > 23 || mi > 59 || se > 59) return null;
  const date = new Date(y, mo - 1, d, h, mi, se);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}
const two = (n: number) => String(n).padStart(2, '0');
/** DateTime.ToString("dd.MM.yyyy HH:mm") */
const fmtGermanShort = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

export async function setSuspend(p: IvPlayer, c: Character, characterId: number, value: string, refreshFractionId: number): Promise<void> {
  if (!isFibLead(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  if (characterId === c.characterId) return notify(p, 'red', 'Suspendierung', 'Du kannst dich nicht selbst suspendieren!');

  const t = onlineByCharacterId(characterId);
  let targetFraction: number;
  let targetRank: number;
  if (t) {
    targetFraction = t.fractionId;
    targetRank = t.fracRank;
  } else {
    const [r] = await db().query('SELECT `fractionID`, `fracRank` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
    if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    targetFraction = num(r.fractionID);
    targetRank = num(r.fracRank);
  }
  if (!SUSPENDABLE.has(targetFraction)) return notify(p, 'red', 'Berechtigung', DENIED);
  if (targetFraction === FIB && targetRank >= c.fracRank) return notify(p, 'red', 'Suspendierung', 'Du kannst keine Person mit gleichem oder höherem Rang suspendieren!');

  if (value.trim() === '') {
    if (t) t.suspend = null;
    await db().execute('UPDATE `characters` SET `suspend` = NULL WHERE `id` = ?', [characterId]);
    notify(p, 'green', 'Suspendierung', 'Suspendierung wurde aufgehoben.');
    if (refreshFractionId === FIB) await sendFibManage(p, c);
    return;
  }

  const until = parseSuspendDate(value);
  if (!until) return notify(p, 'red', 'Fehler', 'Ungültiges Datum/Zeit-Format!');
  if (until.getTime() <= Date.now()) return notify(p, 'red', 'Fehler', 'Das Datum muss in der Zukunft liegen!');

  if (t) {
    t.suspend = until;
    // 12.12.2026: Dienst wie beim Abmelden beenden (Waffensatz-Wechsel, Leitstelle/Megafon) – vorher Dienstwaffen-Dupe
    await endDutyStatus(t, { duty: true, specialduty: true });
    if (t.player.exists) notify(t.player, 'red', 'Suspendierung', `Du bist bis ${fmtGermanShort(until)} Uhr suspendiert und darfst keinen Dienst/Spezialdienst gehen.`);
  }
  await db().execute('UPDATE `characters` SET `suspend` = ? WHERE `id` = ?', [toDbDateTime(until), characterId]);
  notify(p, 'green', 'Suspendierung', `Suspendierung wurde bis ${fmtGermanShort(until)} gesetzt.`);
  if (refreshFractionId === FIB) await sendFibManage(p, c);
}

/* ------------------------------------------------------------------ */
/*  Registrierung                                                       */
/* ------------------------------------------------------------------ */

export function registerLaptopFib(): void {
  registerLaptopInvites();
  // Audit 12.12.2026: Orten-Sperre beim Verlassen des Servers verwerfen
  hooks.playerLeaving.add('laptop-fib-locate', (p) => {
    const c = characterOf(p);
    if (c) locateCooldown.delete(c.characterId);
  });
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const name = arg.optional(arg.str(128), '');
  const tag = arg.optional(arg.str(32), '');
  const isLspdTag = (t: string) => t === '(SAPD)' || t === '';

  // Bestand: UpdateAllFIBMembers nach neuem/angenommenem/abgeschlossenem Notruf (Telefon, LSPD-, Special-Laptop)
  onServiceCallsChanged(() => updateAllFibMembers());

  onClient(
    'laptop_fib_fibhomeActive',
    [],
    withChar((p, c) => {
      const data = fibOverview(c);
      if (data) p.triggerEvent('laptop_fib_setHomeActiveData', JSON.stringify(data));
    }),
  );
  onClient('laptop_fib_fibMostWanted', [], withChar(async (p, c) => p.triggerEvent('laptop_fib_setfibMostWanted', JSON.stringify(await mostWanted(c)))));
  onClient('laptop_fib_locatePlayer', [name] as const, withChar(locatePlayer));

  // Verwaltung
  const refresh = (p: IvPlayer, c: Character) => () => sendFibManage(p, c);
  // fib.js reicht ein (ungenutztes) Argument mit
  onClient('laptop_fib_fibmanageActive', [], withChar(sendFibManage));
  onClient('laptop_fib_addMember', [name] as const, withChar((p, c, n) => addMember(p, c, n, FIB)));
  onClient('laptop_fib_kick', [ID] as const, withChar((p, c, a) => kick(p, c, a, FIB_CONFIG, refresh(p, c))));
  onClient('laptop_fib_downrank', [ID] as const, withChar((p, c, a) => downrank(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_uprank', [ID] as const, withChar((p, c, a) => uprank(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_gtf', [ID] as const, withChar((p, c, a) => toggleGtf(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_fmedic', [ID] as const, withChar((p, c, a) => toggleFmedic(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_civilduty', [ID] as const, withChar(toggleCivilduty));
  onClient('laptop_fib_getSuspend', [ID] as const, withChar(getSuspend));
  onClient('laptop_fib_setSuspend', [ID, arg.optional(arg.str(64), ''), arg.optional(arg.int(), FIB)] as const, withChar(setSuspend));

  // Häftlinge (Bestand: kein Handler)
  onClient(
    'laptop_fib_prisonActive',
    [],
    withChar((p, c) => {
      if (c.fractionId !== FIB) return;
      p.triggerEvent('laptop_fib_setPrisonActive', JSON.stringify(prisonList()));
    }),
  );

  // Akte / Kennzeichen (zentral)
  onClient('laptop_fib_searchPlayer', [arg.optional(arg.str(128), '')] as const, (p, s) => akte.searchPlayer(p, s, 'fib'));
  onClient('laptop_fib_extra_detailActive', [ID] as const, (p, id) => akte.detailActive(p, id, 'fib'));
  onClient('laptop_fib_extra_createcaseActive', [ID] as const, (p, id) => akte.createCaseActive(p, id, 'fib'));
  onClient('laptop_fib_requestParagraph', [arg.int()] as const, (p, cat) => akte.requestParagraph(p, cat, 'fib'));
  onClient('laptop_fib_giveCrime', [ID, arg.optional(arg.str(65_536), '[]')] as const, (p, id, data) => akte.giveCrime(p, id, data, 'fib'));
  onClient('laptop_fib_saveDetails', [ID, arg.optional(arg.str(1000), ''), arg.optional(arg.str(1000), ''), arg.optional(arg.str(20_000), '')] as const, (p, id, h, b, n) =>
    akte.saveDetails(p, id, h, b, n, 'fib'),
  );
  // FIB.vue sendet (characterId, paragraph_id, reason_id) – getauscht an die Akte (reason_id = Kategorie)
  onClient('laptop_fib_removeCrime', [ID, arg.int(), arg.int()] as const, (p, id, paragraphId, reasonId) => akte.removeCrime(p, id, reasonId, paragraphId, 'fib'));
  onClient('laptop_fib_removeLicense', [ID, arg.int()] as const, (p, id, l) => akte.removeLicense(p, id, l, 'fib'));
  onClient('laptop_fib_issueLicense', [ID, arg.int()] as const, (p, id, l) => akte.issueLicenseAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_extendLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.extendLicenseBan(p, id, l, 'fib'));
  onClient('laptop_fib_banLicense', [ID, arg.int()] as const, (p, id, l) => akte.banLicenseAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_liftLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.liftLicenseBanAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_requestVehicleData', [arg.optional(arg.str(64), '')] as const, (p, v) => searchVehicle(p, v, 'fib'));

  // Rundmeldungen (zentral)
  onClient('laptop_fib_sendMessage', [arg.optional(arg.str(64), '')] as const, (p, t) => rund.sendMessage(p, t, 'fib'));
  onClient('laptop_fib_sendNotification', [arg.optional(arg.str(1000), '')] as const, (p, t) => rund.sendNotification(p, t, 'fib'));
  onClient('laptop_fib_announceZone', rund.ZONE_ANNOUNCE_ARGS, (p, z, r, mx, my) => rund.announceZone(p, z, r, 'fib', mx, my));
  onClient('laptop_fib_cancelZone', [arg.optional(arg.int(), 0)] as const, (p, z) => rund.cancelZone(p, z, 'fib'));
  onClient('laptop_fib_getZones', [], (p) => rund.getZones(p, 'fib'));

  // Notrufe
  onClient('laptop_fib_servicesActive', [], withChar(sendFibServices));
  onClient(
    'laptop_fib_acceptRequest',
    [ID, tag] as const,
    withChar((p, c, id, t) => {
      if (c.fractionId !== FIB || !isLspdTag(t)) return; // weitere Fraktionen: im Bestand nicht umgesetzt
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!acceptLspdCall(p, c, id)) return;
      sendFibServices(p, c);
      serviceCallsChanged('lspd'); // → updateAllFibMembers
    }),
  );
  onClient(
    'laptop_fib_removeRequest',
    [ID, name, tag] as const,
    withChar((p, c, id, _n, t) => {
      if (c.fractionId !== FIB || !isLspdTag(t)) return;
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!closeLspdCall(p, c, id, true)) return;
      sendFibServices(p, c);
      serviceCallsChanged('lspd'); // → updateAllFibMembers + Special
    }),
  );
}
