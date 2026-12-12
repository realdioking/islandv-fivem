import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { rankName } from '../interaction/documents';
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
 */
const SPECIAL_FRACTIONS = [2, 3, 6, 7];
const isChief = (c: Character) => c.swatchief || c.hrtchief || c.sfchief || c.secrservchief;

/** Zugriff auf die App „Special Units“ (laptopApps) */
export const specialAccess = (c: Character) => c.duty && ((SPECIAL_FRACTIONS.includes(c.fractionId) && c.fracRank >= 10) || c.specialduty || isChief(c));

function dutyRank(f: { swatchief: boolean; hrtchief: boolean; secrservchief: boolean; sfchief: boolean; fracRank: number }): string {
  if (f.swatchief) return 'Chief of SWAT';
  if (f.hrtchief) return 'HRT Unit Chief';
  if (f.secrservchief) return 'Secret Service Director';
  if (f.sfchief) return 'Special Forces Commander';
  if (f.fracRank >= 10) return 'Directorate';
  return '';
}
const firstCodename = (f: { swatcn?: unknown; hrtcn?: unknown; sfcn?: unknown; secrservcn?: unknown }) => {
  for (const v of [f.swatcn, f.hrtcn, f.sfcn, f.secrservcn]) if (v !== null && v !== undefined && String(v) !== '') return String(v);
  return '';
};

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
          codename: firstCodename(c),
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

/** laptop_special_manageActive: GTF-Mitglieder online + offline */
export async function specialMemberList(c: Character) {
  const members: MemberListData[] = [];
  for (const o of characters.values()) {
    if (!o.gtf) continue;
    members.push(
      memberListData({
        id: o.characterId,
        name: fullName(o),
        codename: firstCodename(o),
        number: o.phoneNumber,
        rank: o.fracRank,
        rankname: rankName(o.fractionId, o.fracRank),
        dutyrank: dutyRank(o),
        online: true,
        accountID: o.accountId,
      }),
    );
  }
  const rows = await db().query(
    'SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `phoneNumber`, `swatcn`, `hrtcn`, `sfcn`, `secrservcn`, `fractionID`, `swatchief`, `hrtchief`, `secrservchief`, `sfchief` FROM `characters` WHERE `gtf` = 1',
  );
  for (const r of rows) {
    const id = num(r.id);
    if (members.some((m) => m.id === id)) continue;
    const fracRank = num(r.fracRank);
    members.push(
      memberListData({
        id,
        dutyrank: dutyRank({ swatchief: truthy(r.swatchief), hrtchief: truthy(r.hrtchief), secrservchief: truthy(r.secrservchief), sfchief: truthy(r.sfchief), fracRank }),
        name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`,
        codename: firstCodename(r),
        number: num(r.phoneNumber),
        rank: fracRank,
        rankname: rankName(num(r.fractionID), fracRank),
        online: false,
        accountID: num(r.account_id),
      }),
    );
  }
  members.sort(byRankThenName);
  return memberSettings(c.fracRank, 0, members);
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
