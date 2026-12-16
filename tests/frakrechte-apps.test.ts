import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/**
 * FRAKRECHTE 16.12.2026 – delegierbare Rechte der Laptop-Apps, Akten, Leitstelle, Special Units und Justiz
 * (src/server/laptop/app-rights.ts und die Rechte in den Modulen mit eigenen Einstellungen). Geprüft wird:
 * Vorgaben = bisherige Rangschwellen, Einzelrecht und Fraktions-Schwelle („Rangrechte“) erlauben niedrigere Ränge.
 * Stichproben der Aufrufer: Dienstprotokoll, Akten (Lizenzsperre, Fälle), Rundmeldung, Special Units (Einstellung).
 */
Object.assign(globalThis as Record<string, unknown>, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  Entity: () => ({ state: { set: () => undefined } }),
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};

let MR: typeof import('../src/server/fraction/member-rights');
let AR: typeof import('../src/server/laptop/app-rights');
let SL: typeof import('../src/server/fraction/service-log');
let OA: typeof import('../src/server/fraction/org-activity');
let AK: typeof import('../src/server/laptop/akte');
let SU: typeof import('../src/server/fraction/special-unit');
let CN: typeof import('../src/server/fraction/codename');
let SUS: typeof import('../src/server/fraction/suspension');
let DC: typeof import('../src/server/fraction/defcon');
let AP: typeof import('../src/server/fraction/army-patrol');
let SC: typeof import('../src/server/laptop/state-cross');
let WD: typeof import('../src/server/world/wedding');
let settings: typeof import('../src/server/core/server-settings');

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  MR = await import('../src/server/fraction/member-rights');
  AR = await import('../src/server/laptop/app-rights');
  SL = await import('../src/server/fraction/service-log');
  OA = await import('../src/server/fraction/org-activity');
  AK = await import('../src/server/laptop/akte');
  SU = await import('../src/server/fraction/special-unit');
  CN = await import('../src/server/fraction/codename');
  SUS = await import('../src/server/fraction/suspension');
  DC = await import('../src/server/fraction/defcon');
  AP = await import('../src/server/fraction/army-patrol');
  SC = await import('../src/server/laptop/state-cross');
  WD = await import('../src/server/world/wedding');
  settings = await import('../src/server/core/server-settings');
});
beforeEach(async () => {
  await MR.loadMemberRights(fakeDb); // leerer Cache – Einzelrechte gelten dann auch synchron
});
afterEach(() => {
  MR.resetRankRights();
  MR.resetMemberRightsCache();
  settings.resetSettingValues();
});

const who = (fractionId: number, fracRank: number, characterId = 500) => ({ characterId, fractionId, fracRank });

describe('Vorgaben = bisherige Rangschwellen', () => {
  it('jedes Recht greift genau ab der alten Schwelle (darunter nicht)', () => {
    // [Schlüssel, Fraktion, bisherige Schwelle]
    const cases: [string, number, number][] = [
      ['akteDelete', 2, 1],
      ['licenseBan', 3, 3],
      ['licenseBanLift', 6, 10],
      ['akteCaseManage', 7, 7],
      ['broadcast', 1, 7],
      ['broadcastScenario', 2, 8],
      ['zones', 4, 8],
      ['stateAppsChief', 2, 12],
      ['fibAllCalls', 3, 9],
      ['locatePerson', 2, 12],
      ['civilDuty', 3, 10],
      ['vehicleBlips', 1, 9],
      ['overviewHiddenCounts', 4, 10],
      ['stateRadioNets', 6, 10],
      ['doorLog', 12, 10],
      ['serviceLog', 2, 10],
      ['serviceLog', 12, 10],
      ['dutyTimesAll', 1, 10],
      ['dutyTimesAll', 14, 10],
      ['stateOverview', 2, 10],
      ['stateOverview', 3, 1],
      ['suManageMembers', 2, 10],
      ['suAssignChief', 3, 12],
      ['suAssignCommander', 7, 10],
      ['suRecords', 2, 10],
      ['suCodename', 2, 10],
      ['suspendOfficers', 3, 10],
      ['defconSet', 7, 10],
      ['armyPatrolClear', 2, 8],
      ['divorce', 6, 6],
    ];
    for (const [key, fid, rank] of cases) {
      expect(MR.isMemberRightKey(key), key).toBe(true);
      expect(MR.memberRight(who(fid, rank), key), `${key} F${fid} R${rank}`).toBe(true);
      if (rank > 0) expect(MR.memberRight(who(fid, rank - 1), key), `${key} F${fid} R${rank - 1}`).toBe(false);
    }
    // FIB ortet in jedem Rang; Durchsuchungsantrag Vorgabe 0 (doj.searchRequestMinRank)
    expect(MR.memberRight(who(3, 0), 'locatePerson')).toBe(true);
    expect(MR.memberRight(who(2, 0), 'searchRequest')).toBe(true);
    // fremde Fraktionen haben das Recht nie (auch nicht mit Rang 12)
    expect(MR.memberRight(who(1, 12), 'licenseBan')).toBe(false);
    expect(MR.memberRight(who(2, 12), 'suspendOfficers')).toBe(false);
    expect(MR.memberRight(who(12, 12), 'broadcast')).toBe(false);
  });

  it('Gruppen und Beschriftungen sind gesetzt', () => {
    const groups = new Set(Object.values(AR.APP_RIGHTS).map((r) => r.group));
    expect([...groups].sort()).toEqual(['Einsatz & Leitstelle', 'Justiz', 'Laptop & Akten', 'Verwaltung']);
    expect(AR.APP_RIGHTS.broadcast.label).toBe('Rundmeldungen senden');
    expect(SU.SU_RIGHTS.records.group).toBe('Special Units');
  });
});

describe('Dienstprotokoll (fraction/service-log.ts)', () => {
  it('Vorgabe Rang 10, Gangs orgActivity.gangLeadMinRank, suspendiert nie', () => {
    expect(SL.canViewServiceLog({ ...who(2, 9), suspend: null })).toBe(false);
    expect(SL.canViewServiceLog({ ...who(2, 10), suspend: null })).toBe(true);
    expect(SL.canViewServiceLog({ ...who(2, 12), suspend: new Date(Date.now() + 3_600_000) })).toBe(false);
    expect(OA.gangStaffTools({ ...who(12, 10), suspend: null }).serviceLog).toBe(true);
    expect(OA.gangStaffTools({ ...who(12, 9), suspend: null }).serviceLog).toBe(false);
  });
  it('Einzelrecht erlaubt einen niedrigeren Rang', async () => {
    await MR.setMemberRight(2, 500, 'serviceLog', true, 1);
    expect(SL.canViewServiceLog({ ...who(2, 3), suspend: null })).toBe(true);
    expect(SL.staffTools({ ...who(2, 3), suspend: null }, 2).serviceLog).toBe(true);
    // anderer Charakter derselben Fraktion profitiert nicht
    expect(SL.canViewServiceLog({ ...who(2, 3, 501), suspend: null })).toBe(false);
    // Suspendierung schlägt das Einzelrecht weiterhin
    expect(SL.canViewServiceLog({ ...who(2, 3), suspend: new Date(Date.now() + 3_600_000) })).toBe(false);
  });
  it('Fraktions-Schwelle (Rangrechte) senkt die Grenze nur für diese Fraktion', async () => {
    await MR.setRankRight(2, 'serviceLog', 5, 0);
    expect(SL.canViewServiceLog({ ...who(2, 5), suspend: null })).toBe(true);
    expect(SL.serviceLogMinRankFor(2)).toBe(5);
    expect(SL.canViewServiceLog({ ...who(3, 5), suspend: null })).toBe(false);
    MR.resetRankRights();
    expect(SL.canViewServiceLog({ ...who(2, 5), suspend: null })).toBe(false);
  });
});

describe('Akten (laptop/akte.ts)', () => {
  it('Lizenz sperren: Vorgabe Rang 3, Einzelrecht und Fraktions-Schwelle', async () => {
    expect(MR.memberRight(who(2, 2), AR.APP_RIGHTS.licenseBan)).toBe(false);
    await MR.setMemberRight(2, 500, 'licenseBan', true, 1);
    expect(MR.memberRight(who(2, 2), AR.APP_RIGHTS.licenseBan)).toBe(true);
    await MR.setRankRight(7, 'licenseBan', 1, 0);
    expect(MR.memberRight(who(7, 1, 600), AR.APP_RIGHTS.licenseBan)).toBe(true);
    expect(MR.memberRight(who(7, 0, 600), AR.APP_RIGHTS.licenseBan)).toBe(false);
  });
  it('Fälle: Ersteller immer, fremde ab akte.caseManageMinRank, Löschen nie als Rekrut', async () => {
    expect(AK.canManageCase(who(2, 6), 1)).toBe(false);
    expect(AK.canManageCase(who(2, 7), 1)).toBe(true);
    expect(AK.canManageCase(who(2, 0), 500)).toBe(true);
    expect(AK.canDeleteCase(who(2, 0), 500)).toBe(false);
    expect(AK.canDeleteCase(who(2, 1), 500)).toBe(true);
    await settings.setSetting(fakeDb, 'akte.caseManageMinRank', 4, 1);
    expect(AK.canManageCase(who(2, 4), 1)).toBe(true);
    await MR.setRankRight(2, 'akteCaseManage', 2, 0);
    expect(AK.canManageCase(who(2, 2), 1)).toBe(true);
  });
});

describe('Rundmeldung und Sperrzonen (laptop/rundmeldung.ts)', () => {
  it('Vorgabe Rang 7 bzw. 8; Einzelrecht und Fraktions-Schwelle', async () => {
    expect(MR.memberRight(who(2, 6), AR.APP_RIGHTS.broadcast)).toBe(false);
    await MR.setMemberRight(2, 500, 'broadcast', true, 1);
    expect(MR.memberRight(who(2, 6), AR.APP_RIGHTS.broadcast)).toBe(true);
    expect(MR.memberRight(who(2, 6), AR.APP_RIGHTS.zones)).toBe(false); // nur das vergebene Recht
    await MR.setRankRight(1, 'zones', 4, 0);
    expect(MR.memberRight(who(1, 4, 700), AR.APP_RIGHTS.zones)).toBe(true);
    expect(MR.effectiveMinRank(1, AR.APP_RIGHTS.zones)).toBe(4);
  });
});

describe('Special Units (fraction/special-unit.ts, codename.ts)', () => {
  const unit = (fid: number, rank: number, characterId = 500) => ({ ...who(fid, rank, characterId), unitCommander: false, swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, suspend: null });
  it('Einstellung specialUnit.recordsMinRank bleibt die Vorgabe', async () => {
    expect(SU.canViewSpecialRecords(unit(2, 9))).toBe(false);
    expect(SU.canViewSpecialRecords(unit(2, 10))).toBe(true);
    await settings.setSetting(fakeDb, 'specialUnit.recordsMinRank', 8, 1);
    expect(SU.canViewSpecialRecords(unit(2, 8))).toBe(true);
    expect(SU.canViewSpecialRecords(unit(2, 7))).toBe(false);
  });
  it('Einzelrecht und Fraktions-Schwelle erlauben niedrigere Ränge; Chief bleibt unabhängig vom Rang', async () => {
    await MR.setMemberRight(2, 500, 'suAssignCommander', true, 1);
    expect(SU.canAssignCommander(unit(2, 3))).toBe(true);
    expect(SU.canAssignChief(unit(2, 3))).toBe(false);
    await MR.setRankRight(3, 'suRecords', 6, 0);
    expect(SU.canViewSpecialRecords(unit(3, 6, 800))).toBe(true);
    expect(SU.canAssignCommander({ ...unit(3, 1, 801), hrtchief: true })).toBe(true);
    await MR.setMemberRight(6, 900, 'suCodename', true, 1);
    expect(CN.canManageCodenames(unit(6, 1, 900))).toBe(true);
    // Betreiber 16.12.2026: Zugang zur App ohne Special Duty ist KEIN Einzelrecht – fest SAPD/FIB/GOV/Army ab Rang 10, nur im Dienst
    expect(MR.isMemberRightKey('suAccess')).toBe(false);
    expect(SU.specialUnitAccess({ ...unit(7, 9, 901), duty: true, specialduty: false })).toBe(false);
    expect(SU.specialUnitAccess({ ...unit(7, 10, 901), duty: true, specialduty: false })).toBe(true);
    expect(SU.specialUnitAccess({ ...unit(6, 10, 902), duty: true, specialduty: false })).toBe(true);
    expect(SU.specialUnitAccess({ ...unit(7, 10, 901), duty: false, specialduty: false })).toBe(false);
  });
});

describe('weitere Aufrufer', () => {
  it('Suspendieren, DEFCON, Army-Streife, Fremdeinsicht, Scheidung – Einzelrecht wirkt, Zusatzbedingungen bleiben', async () => {
    await MR.setMemberRight(3, 500, 'suspendOfficers', true, 1);
    expect(SUS.isSuspendRank(who(3, 2))).toBe(true);
    expect(SUS.suspendRightError({ ...who(3, 2), suspend: new Date(Date.now() + 3_600_000) })).toBe(SUS.MSG.selfSuspended);
    expect(DC.defconLaptopError({ ...who(2, 9, 501), suspend: null })).toMatch(/Rang 10/);
    await MR.setRankRight(2, 'defconSet', 9, 0);
    expect(DC.defconLaptopError({ ...who(2, 9, 501), suspend: null })).toBeNull();
    await MR.setMemberRight(2, 502, 'armyPatrolClear', true, 1);
    expect(AP.clearanceView(who(2, 1, 502)).canManage).toBe(true);
    expect(AP.manualClearanceError({ ...who(2, 1, 502), duty: false, suspend: null }, true)).toBe('Du musst im Dienst sein!');
    await MR.setMemberRight(1, 503, 'stateOverview', true, 1);
    expect(SC.stateCrossView({ ...who(1, 2, 503), duty: true } as never, 2)).toBe(true);
    expect(SC.stateCrossView({ ...who(1, 2, 503), duty: false } as never, 2)).toBe(false);
    expect(WD.canDivorce({ ...who(6, 5, 504), duty: true } as never)).toBe(false);
    await MR.setMemberRight(6, 504, 'divorce', true, 1);
    expect(WD.canDivorce({ ...who(6, 5, 504), duty: true } as never)).toBe(true);
  });
});
