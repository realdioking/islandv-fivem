import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { rankName } from '../interaction/documents';
import { fractionCodename, fractionCodenameFromRow } from '../fraction/service-identity';
import {
  canManageCodenames,
  changeCodename,
  codenameMaxLength,
  codenameNamePart,
  codenameUnitOf,
  MSG_NOT_UNIT,
  parseCodename,
  type CodenameTarget,
} from '../fraction/codename';
import { notify } from '../core/notify';
import { allowSelfTarget } from '../core/self-target';
import {
  canAssignChief,
  canAssignCommander,
  canViewSpecialRecords,
  isUnitCommander,
  roleAssignMinRank,
  commanderAssignMinRank,
  maxChiefs,
  maxCommanders,
  maxUnitMembers,
  setUnitChief,
  setUnitCommander,
  unitCounts,
  unitLeadRank,
  unitOf,
} from '../fraction/special-unit';
import { SPECIAL_LOG_LABEL } from './service-log';
import * as ST from './streifen';
import {
  byRankThenName,
  fullName,
  funkText,
  memberData,
  memberListData,
  memberSettings,
  num,
  truthy,
  type MemberData,
  type MemberListData,
  type OverviewData,
} from './staff';

/**
 * PLY-11 Laptop – Special Units (RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs): Übersicht, Mitglieder (GTF),
 * Special-Streifen (laptop_special_streifen* – gehen unverändert zum Server, Logik in laptop/streifen.ts).
 * Notrufe und Rundmeldungen gibt es hier seit 12.12.2026 nicht mehr (Betreiberentscheidung). Einsätze (laptop_special_einsatzActive) biegt der Client auf laptop_einsatz_loadFor um.
 *
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT homeActive/manageActive: Keine Rechteprüfung – jeder Spieler bekam die Liste aller Spezialkräfte mit
 *   Klarnamen, Codenamen und Telefonnummern. Jetzt nur mit Zugriff auf die App (wie die App-Liste in laptop/core.ts:
 *   im Dienst und SAPD/FIB/DOJ/Army ab Rang 10, im Spezialdienst oder Unit-Chief).
 * - BUG manageActive: Offline-Mitglieder hatten keinen Rangnamen (rankname null), obwohl fractionID abgefragt wurde.
 *
 * Codenamen in der Verwaltung (Betreiberwunsch 13.12.2026): Fraktionsrang ≥ specialUnit.codenameMinRank (Standard 10)
 * oder der Chief der Unit (swatchief/hrtchief/secrservchief/sfchief) setzt, ändert oder entfernt den Codename der
 * Unit-Mitglieder (gtf) der EIGENEN Fraktion – online wie offline. Eingabe nur Namensteil, Präfix fest je Fraktion.
 * Prüfung/Speichern/Protokoll gemeinsam mit /codename (fraction/codename.ts). Die Liste zeigt weiterhin alle
 * Unit-Mitglieder aller Fraktionen; bearbeitbar sind nur die eigenen (codenameEditable, serverseitig erneut geprüft).
 * Seit dem Nachtrag 13.12.2026 dürfen auch Commander Codenamen ändern.
 *
 * Chief/Commander (Betreiberwunsch 13.12.2026, Logik fraction/special-unit.ts): In der Verwaltung kreuzt die Leitung
 * (Rang ≥ specialUnit.chiefAssignMinRank) Chiefs an (specialUnit.maxChiefs, Standard 1 = ersetzt den alten), Leitung
 * oder Chief kreuzen Commander an (specialUnit.maxCommanders, Standard 3). Nur Unit-Mitglieder der eigenen Fraktion
 * unterhalb des Leitungsrangs. Anzeige „Mitglieder x / Cap“, „Chiefs x / y“, „Commander x / y“ (unitRoles).
 * Commander haben wie Chiefs im Dienst Zugriff auf die App.
 *
 * SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Chief/Commander ernennen jetzt über den Knopf
 * „Verwalten“ je Mitglied – ab specialUnit.roleAssignMinRank (Standard 12, Betreiberwunsch „R12+“) Chief und Commander,
 * Chiefs nur Commander (fraction/special-unit.ts canAssignChief/canAssignCommander); Nachtrag 15.12.2026: Commander auch
 * ab specialUnit.commanderAssignMinRank (Standard 10, Betreiberwunsch „R10 und R11 können Commander wählen“). Knöpfe „Dienstzeiten“ und
 * „Protokoll“ (nur Special Duty) ab specialUnit.recordsMinRank, Chief und Commander (staffTools). Die Reiter Streifen und
 * Einsatz sind in die gemeinsamen Apps „Streifen“/„Einsatz“ gewandert (Ansicht „Special Units“, laptop/service-apps.ts);
 * die Server-Events laptop_special_streifen* bleiben als stabile Schnittstelle bestehen.
 */
const SPECIAL_FRACTIONS = [2, 3, 6, 7];
const isChief = (c: Character) => c.swatchief || c.hrtchief || c.sfchief || c.secrservchief;
/** Chief oder (13.12.2026) Commander der Unit der eigenen Fraktion */
const isUnitLeader = (c: Character) => isChief(c) || isUnitCommander(c);

/** Zugriff auf die App „Special Units“ (laptopApps) */
export const specialAccess = (c: Character) => c.duty && ((SPECIAL_FRACTIONS.includes(c.fractionId) && c.fracRank >= 10) || c.specialduty || isUnitLeader(c));

function dutyRank(f: { swatchief: boolean; hrtchief: boolean; secrservchief: boolean; sfchief: boolean; fracRank: number }): string {
  if (f.swatchief) return 'Chief of SWAT';
  if (f.hrtchief) return 'HRT Unit Chief';
  if (f.secrservchief) return 'Secret Service Director';
  if (f.sfchief) return 'Special Forces Commander';
  if (f.fracRank >= 10) return 'Directorate';
  return '';
}

/** laptop_special_homeActive */
export function specialOverview(): OverviewData {
  const officers: MemberData[] = [];
  let duty = 0;
  let specialduty = 0;
  let offduty = 0;
  for (const c of characters.values()) {
    if (c.aduty) continue;
    if (c.specialduty || (SPECIAL_FRACTIONS.includes(c.fractionId) && c.fracRank >= 11) || isChief(c)) {
      officers.push(
        memberData({
          id: c.dienstnummer,
          dutyrank: dutyRank(c),
          name: fullName(c),
          codename: fractionCodename(c),
          phone: c.phoneNumber,
          rank: c.fracRank,
          rankname: rankName(c.fractionId, c.fracRank),
          duty: c.specialduty,
          funkChannel: funkText(c),
        }),
      );
    }
    if (c.specialduty) {
      duty++;
      specialduty++;
    } else offduty++;
  }
  const ls = [...characters.values()].find((o) => o.duty && o.specialduty && o.isLeitstelle);
  return { duty, specialduty, offduty, officers, leitstelle: ls ? fullName(ls) : null, defconLevel: world.defconLevel };
}

/** Verwaltungsliste: Mitglied + Fraktion (für die Codename-Bearbeitung) */
type SpecialMember = MemberListData & { fractionId: number; chief: boolean; commander: boolean };

/** laptop_special_manageActive: GTF-Mitglieder online + offline; bearbeitbare Codenamen der eigenen Unit */
export async function specialMemberList(c: Character) {
  const members: SpecialMember[] = [];
  for (const o of characters.values()) {
    if (!o.gtf) continue;
    members.push({
      ...memberListData({
        id: o.characterId,
        name: fullName(o),
        codename: fractionCodename(o),
        number: o.phoneNumber,
        rank: o.fracRank,
        rankname: rankName(o.fractionId, o.fracRank),
        dutyrank: dutyRank(o),
        online: true,
        accountID: o.accountId,
      }),
      fractionId: o.fractionId,
      chief: !!unitOf(o.fractionId) && o[unitOf(o.fractionId)!.chief],
      commander: !!unitOf(o.fractionId) && o.unitCommander,
    });
  }
  const rows = await db().query(
    'SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `phoneNumber`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`, `fractionID`, `swatchief`, `hrtchief`, `secrservchief`, `sfchief`, `unit_commander` FROM `characters` WHERE `gtf` = 1',
  );
  for (const r of rows) {
    const id = num(r.id);
    if (members.some((m) => m.id === id)) continue;
    const fracRank = num(r.fracRank);
    members.push({
      ...memberListData({
        id,
        dutyrank: dutyRank({ swatchief: truthy(r.swatchief), hrtchief: truthy(r.hrtchief), secrservchief: truthy(r.secrservchief), sfchief: truthy(r.sfchief), fracRank }),
        name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`,
        codename: fractionCodenameFromRow(r),
        number: num(r.phoneNumber),
        rank: fracRank,
        rankname: rankName(num(r.fractionID), fracRank),
        online: false,
        accountID: num(r.account_id),
      }),
      fractionId: num(r.fractionID),
      chief: !!unitOf(num(r.fractionID)) && truthy(r[unitOf(num(r.fractionID))!.chief]),
      commander: !!unitOf(num(r.fractionID)) && truthy(r.unit_commander),
    });
  }
  members.sort(byRankThenName);
  const unit = canManageCodenames(c) ? codenameUnitOf(c.fractionId) : undefined;
  const own = unitOf(c.fractionId);
  const lead = unitLeadRank();
  const canChief = canAssignChief(c);
  const canCommander = canAssignCommander(c);
  const counts = own ? await unitCounts(c.fractionId) : null;
  // SPECIAL-Verwaltung 15.12.2026: Knöpfe „Dienstzeiten“/„Protokoll“ (nur Special Duty) – Anzeige, Server prüft jede Abfrage
  const records = canViewSpecialRecords(c);
  return {
    ...memberSettings(
      c.fracRank,
      // SPECIAL-Verwaltung 15.12.2026: eigene Charakter-ID (bisher 0) – MemberStaffButtons erkennt damit den eigenen Namen
      c.characterId,
      members.map(({ fractionId, ...m }) => ({
        ...m,
        codenameEditable: !!unit && fractionId === c.fractionId,
        codenamePart: unit && fractionId === c.fractionId && m.codename ? codenameNamePart(unit, m.codename) : '',
        /** Mitglied der Unit der eigenen Fraktion (Chief-/Commander-Spalten) */
        ownUnit: !!own && fractionId === c.fractionId,
        /** Leitungsrang: steht über Chief/Commander (Häkchen gesperrt) */
        lead: m.rank >= lead,
        chiefEditable: canChief && fractionId === c.fractionId,
        commanderEditable: canCommander && fractionId === c.fractionId,
      })),
    ),
    /** null = keine Codename-Verwaltung für diesen Spieler */
    codenameUnit: unit ? { prefix: unit.prefix, name: unit.name, maxLength: codenameMaxLength(unit) } : null,
    /** Kennzahlen und Rechte der eigenen Unit (null = keine Unit-Fraktion) */
    unitRoles:
      own && counts
        ? {
            unit: own.unit,
            leadRank: lead,
            canChief,
            canCommander,
            members: { count: counts.members, max: maxUnitMembers() },
            chiefs: { count: counts.chiefs, max: maxChiefs() },
            commanders: { count: counts.commanders, max: maxCommanders() },
            /** SPECIAL-Verwaltung 15.12.2026: Mindestrang „Verwalten“ (Anzeige im Fenster) */
            roleRank: roleAssignMinRank(),
            /** Nachtrag 15.12.2026: Mindestrang Commander ernennen */
            commanderRank: commanderAssignMinRank(),
          }
        : null,
    /** SPECIAL-Verwaltung 15.12.2026: nur Unit-Mitglieder der eigenen Fraktion (UI: ownUnit), Server prüft erneut */
    staffTools: { dutyTime: records, dutyTimeAll: records, serviceLog: records, dutyLabel: 'Dienstzeiten', logLabel: SPECIAL_LOG_LABEL },
  };
}

/** Unit-Mitglied der Fraktion zu einer Charakter-ID (online im Speicher, sonst DB) oder null */
async function unitMemberTarget(fractionId: number, characterId: number): Promise<CodenameTarget | null> {
  const unit = codenameUnitOf(fractionId);
  if (!unit) return null;
  const online = [...characters.values()].find((o) => o.characterId === characterId);
  if (online) {
    if (online.fractionId !== fractionId || !online.gtf) return null;
    return { characterId, accountId: online.accountId, fractionId, name: fullName(online), current: online[unit.field] };
  }
  const [r] = await db().query(`SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\`, \`fractionID\`, \`gtf\`, \`${unit.field}\` FROM \`characters\` WHERE \`id\` = ? LIMIT 1`, [characterId]);
  if (!r || num(r.fractionID) !== fractionId || !truthy(r.gtf)) return null;
  const current = r[unit.field];
  return {
    characterId,
    accountId: num(r.account_id),
    fractionId,
    name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(),
    current: current === null || current === undefined ? '' : String(current),
  };
}

/** laptop_special_setCodename: Codename eines Unit-Mitglieds der eigenen Fraktion setzen ('' = entfernen) */
export async function setSpecialCodename(p: IvPlayer, c: Character, characterId: number, raw: string): Promise<void> {
  const unit = codenameUnitOf(c.fractionId);
  if (!unit || !specialAccess(c) || !canManageCodenames(c)) {
    notify(p, 'red', 'Berechtigung', 'Du bist dazu nicht berechtigt!');
    return;
  }
  const parsed = parseCodename(unit, raw);
  if ('error' in parsed) {
    notify(p, 'red', 'Codename', parsed.error);
    return;
  }
  const t = await unitMemberTarget(c.fractionId, characterId);
  if (!t) {
    notify(p, 'red', 'Codename', MSG_NOT_UNIT);
    return;
  }
  const result = await changeCodename({ characterId: c.characterId, name: fullName(c) }, t, parsed.value, 'laptop');
  if (!result.ok) {
    notify(p, 'red', 'Codename', result.error);
    return;
  }
  if (!result.changed) {
    notify(p, 'yellow', 'Codename', `${t.name} hat bereits ${parsed.value ? `den Codename ${parsed.value}` : 'keinen Codename'}.`);
    return;
  }
  const live = characters.get(t.accountId);
  const target = live && live.characterId === t.characterId && live !== c ? live : undefined;
  if (parsed.value) {
    notify(p, 'green', unit.title, `${t.name} wurde der Codename ${parsed.value} zugewiesen.`);
    if (target) notify(target.player, 'green', unit.title, `Dir wurde von ${fullName(c)} der ${unit.name} ${parsed.value} zugewiesen.`);
  } else {
    notify(p, 'green', unit.title, `Der ${unit.name} von ${t.name} wurde entfernt.`);
    if (target) notify(target.player, 'red', unit.title, `Dein ${unit.name} wurde von ${fullName(c)} entfernt.`);
  }
}

/** laptop_special_setChief / laptop_special_setCommander: Chief bzw. Commander der eigenen Unit an-/abhaken */
export async function setSpecialRole(p: IvPlayer, c: Character, kind: 'chief' | 'commander', characterId: number, on: boolean): Promise<void> {
  const unit = unitOf(c.fractionId);
  const allowed = !!unit && specialAccess(c) && (kind === 'chief' ? canAssignChief(c) : canAssignCommander(c));
  if (!unit || !allowed) {
    notify(p, 'red', 'Berechtigung', 'Du bist dazu nicht berechtigt!');
    return;
  }
  // Selbst ernennen nur auf dem Testserver (core/self-target.ts); die Rangregeln lehnen es ohnehin fast immer ab
  if (on && characterId === c.characterId && !allowSelfTarget()) {
    notify(p, 'red', 'Special Units', 'Du kannst dich nicht selbst ernennen.');
    return;
  }
  const actor = { characterId: c.characterId, name: fullName(c) };
  const result =
    kind === 'chief'
      ? await setUnitChief(actor, c.fractionId, characterId, on, 'laptop', { requireUnit: true })
      : await setUnitCommander(actor, c.fractionId, characterId, on, 'laptop');
  if (!result.ok) {
    notify(p, 'red', 'Special Units', result.error);
    return;
  }
  const role = kind === 'chief' ? 'Chief' : 'Commander';
  if (!result.changed) {
    notify(p, 'yellow', 'Special Units', `${result.name} ist ${on ? 'bereits' : 'kein'} ${role}.`);
    return;
  }
  const tell = (accountId: number, id: number, color: 'green' | 'red', text: string) => {
    const o = characters.get(accountId);
    if (o && o.characterId === id && o !== c) notify(o.player, color, unit.title, text);
  };
  for (const old of result.replaced) {
    notify(p, 'yellow', 'Special Units', `${old.name} ist nicht mehr ${role} (ersetzt).`);
    tell(old.accountId, old.characterId, 'red', `Du bist nicht mehr ${role} der Einheit ${unit.unit}.`);
  }
  if (on) {
    notify(p, 'green', unit.title, `${result.name} ist jetzt ${role} der Einheit ${unit.unit}.`);
    tell(result.accountId, characterId, 'green', `Du bist jetzt ${role} der Einheit ${unit.unit} (von ${fullName(c)}).`);
  } else {
    notify(p, 'green', unit.title, `${result.name} ist nicht mehr ${role} der Einheit ${unit.unit}.`);
    tell(result.accountId, characterId, 'red', `Du bist nicht mehr ${role} der Einheit ${unit.unit} (von ${fullName(c)}).`);
  }
}

/*
 * 12.12.2026 (Betreiberentscheidung): Notrufe und Rundmeldungen gehören nicht zu den Special Units.
 * specialServices/acceptRequest/removeRequest (LSPD-Notrufe für GTF) und die Rundmeldungs-Ansicht sind entfernt;
 * Notrufe bearbeitet weiterhin SAPD/FIB in ihren eigenen Apps.
 */

export function registerLaptopSpecial(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = arg.int(0, 2_147_483_647);
  const name = arg.str(100);
  /** Fahrzeug-ID oder −Fraktion (Mitfahrt, laptop/streifen.ts) */
  const vehicle = arg.int(-10, 2_147_483_647);
  onClient('laptop_special_homeActive', [], withChar((p, c) => {
    if (specialAccess(c)) p.triggerEvent('laptop_special_setSPECIALOverview', JSON.stringify(specialOverview()));
  }));
  onClient('laptop_special_manageActive', [], withChar(async (p, c) => {
    if (specialAccess(c)) p.triggerEvent('laptop_special_setManageActive', JSON.stringify(await specialMemberList(c)));
  }));
  // 13.12.2026: Codename eines Unit-Mitglieds (Charakter-ID, Namensteil ohne Präfix; '' = entfernen), danach neue Liste
  // 13.12.2026: Chief/Commander an-/abhaken (Charakter-ID, an/aus), danach neue Liste
  const roleHandler = (kind: 'chief' | 'commander') =>
    withChar(async (p: IvPlayer, c: Character, target: number, on: boolean) => {
      await setSpecialRole(p, c, kind, target, on);
      if (specialAccess(c)) p.triggerEvent('laptop_special_setManageActive', JSON.stringify(await specialMemberList(c)));
    });
  onClient('laptop_special_setChief', [id, arg.bool()] as const, roleHandler('chief'));
  onClient('laptop_special_setCommander', [id, arg.bool()] as const, roleHandler('commander'));
  onClient('laptop_special_setCodename', [id, arg.optional(arg.str(64), '')] as const, withChar(async (p, c, target, value) => {
    await setSpecialCodename(p, c, target, value);
    if (specialAccess(c)) p.triggerEvent('laptop_special_setManageActive', JSON.stringify(await specialMemberList(c)));
  }));
  // Streifen: LoadStreifenSpecial/CreateStreifenSpecial, der Rest wie die zentrale Streifen-App
  onClient('laptop_special_streifenActive', [] as const, (p) => ST.loadStreifenSpecial(p));
  onClient('laptop_special_streifen_create', [name, vehicle] as const, (p, n, v) => ST.createStreifenSpecial(p, n, v));
  onClient('laptop_special_streifen_update', [id, name, vehicle] as const, (p, s, n, v) => ST.updateStreifen(p, s, n, v));
  onClient('laptop_special_streifen_delete', [id] as const, (p, s) => ST.deleteStreifen(p, s));
  onClient('laptop_special_streifen_addMember', [id, arg.str(100)] as const, (p, s, t) => ST.addMember(p, s, t));
  onClient('laptop_special_streifen_removeMember', [id, arg.str(100)] as const, (p, s, m) => ST.removeMember(p, s, m));
  onClient('laptop_special_streifen_orten', [id] as const, (p, s) => ST.ortenStreifen(p, s));
  onClient('laptop_special_streifen_anforderung', [id] as const, (p, s) => ST.anforderung(p, s));
  onClient('laptop_special_streifen_setStatus', [id, arg.str(32)] as const, (p, s, st) => ST.setStatus(p, s, st));
}
