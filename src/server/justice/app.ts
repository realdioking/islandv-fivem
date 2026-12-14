import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { cancelBail, canSetBail, listPrisoners, openBails, payBail, payOwnBail, recentClosedBails, REASON_MAX as BAIL_REASON_MAX, registerBailHooks, setBail } from './bail';
import { isDojOnDuty, isPoliceOnDuty, searchCharacters } from './common';
import {
  activeLawyers,
  activeLicenseOf,
  answerMandate,
  canLicense,
  clientFile,
  endMandate,
  grantLicense,
  licenseOverview,
  mandatesOfClient,
  mandatesOfLawyer,
  requestMandate,
  REVOKE_REASON_MAX,
  revokeLicense,
  searchOnline,
  showLawyerId,
} from './lawyers';
import {
  canApprove,
  canRequest,
  canViewWarrants,
  decideWarrant,
  listWarrants,
  NOTE_MAX,
  openVehicleWithWarrant,
  REASON_MAX as SEARCH_REASON_MAX,
  REASON_MIN as SEARCH_REASON_MIN,
  registerSearchWarrantHooks,
  requestWarrant,
  warrantLog,
} from './search-warrants';
import { S_BAIL_MAX, S_BAIL_MIN_REMAINING, S_LAWYER_MAX_DAYS, S_MANDATE_DAYS, searchWarrantValidMs } from './settings';

/**
 * DOJ-Paket – Laptop-App „Justiz“ (JUSTICE.vue) für alle Spieler mit Laptop, plus Befehle /kaution und /beschluss.
 * Reiter je nach Berechtigung: Anwälte (alle), Kautionen (alle; Festsetzen nur DOJ), Durchsuchungsbeschlüsse
 * (SAPD/FIB/DOJ im Dienst), Verwaltung Zulassungen (DOJ mit Recht). Jede Aktion prüft ihre Rechte selbst –
 * die Flags in „base“ steuern nur die Anzeige.
 */
const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_justice_setData', win, JSON.stringify(data));

/** Grunddaten beim Öffnen: Rechte (Anzeige), Anwaltsliste, eigene Zulassung/Mandate, Grenzen */
export async function openJustice(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  const license = await activeLicenseOf(c.characterId);
  send(p, 'base', {
    me: {
      characterId: c.characterId,
      name: c.fullName,
      isDoj: isDojOnDuty(c),
      isPolice: isPoliceOnDuty(c),
      inPrison: c.inPrison,
      canSetBail: await canSetBail(c),
      canLicense: await canLicense(c),
      canApprove: await canApprove(c),
      canRequest: canRequest(c),
      canViewWarrants: canViewWarrants(c),
    },
    license,
    lawyers: await activeLawyers(),
    myLawyers: await mandatesOfClient(c.characterId),
    clients: license ? await mandatesOfLawyer(c.characterId) : [],
    limits: {
      bailMax: S_BAIL_MAX.get(),
      bailMinRemaining: S_BAIL_MIN_REMAINING.get(),
      bailReasonMax: BAIL_REASON_MAX,
      lawyerMaxDays: S_LAWYER_MAX_DAYS.get(),
      mandateDays: S_MANDATE_DAYS.get(),
      searchMinutes: Math.round(searchWarrantValidMs() / 60_000),
      searchReasonMin: SEARCH_REASON_MIN,
      searchReasonMax: SEARCH_REASON_MAX,
      noteMax: NOTE_MAX,
      revokeReasonMax: REVOKE_REASON_MAX,
    },
  });
}

export async function sendBails(p: IvPlayer): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  const doj = await canSetBail(c);
  send(p, 'bails', { open: await openBails(), history: doj ? await recentClosedBails() : [] });
}
async function sendWarrants(p: IvPlayer): Promise<void> {
  if (!canViewWarrants(characterOf(p))) return;
  send(p, 'warrants', await listWarrants());
}
async function sendLicenses(p: IvPlayer): Promise<void> {
  if (!(await canLicense(characterOf(p)))) return;
  send(p, 'licenses', await licenseOverview());
}

const ID = arg.int(1, 2_147_483_647);

export function registerJustice(): void {
  registerSearchWarrantHooks();
  registerBailHooks(); // Gesamtprüfung 13.12.2026: offene Kaution verfällt bei Entlassung/neuer Einweisung
  onClient('laptop_justice_open', [], (p) => openJustice(p));
  onClient('laptop_justice_bails', [], (p) => sendBails(p));

  /* Kaution */
  onClient('laptop_justice_prisoners', [], async (p) => {
    if (await canSetBail(characterOf(p))) send(p, 'prisoners', await listPrisoners());
  });
  onClient(
    'laptop_justice_setBail',
    [ID, arg.money(0, 1_000_000_000), arg.str(BAIL_REASON_MAX * 2)] as const,
    async (p, prisonerId, amount, reason) => {
      if ((await setBail(p, prisonerId, amount, reason)) === null) await sendBails(p);
    },
    { cost: 3 },
  );
  onClient('laptop_justice_cancelBail', [ID] as const, async (p, id) => {
    if ((await cancelBail(p, id)) === null) await sendBails(p);
  });
  onClient(
    'laptop_justice_payBail',
    [ID] as const,
    async (p, id) => {
      const c = characterOf(p);
      if (c) await payBail(c, id);
    },
    { cost: 3 },
  );

  /* Anwälte */
  onClient('laptop_justice_searchPerson', [arg.str(64)] as const, async (p, text) => {
    if (await canLicense(characterOf(p))) send(p, 'searchPerson', await searchCharacters(text));
  });
  onClient('laptop_justice_searchOnline', [arg.str(64)] as const, async (p, text) => {
    const c = characterOf(p);
    if (c && (await activeLicenseOf(c.characterId))) send(p, 'searchOnline', searchOnline(text, c.characterId));
  });
  onClient('laptop_justice_licenses', [], (p) => sendLicenses(p));
  onClient(
    'laptop_justice_grantLicense',
    [ID, arg.int(0, 3650)] as const,
    async (p, targetId, days) => {
      if ((await grantLicense(p, targetId, days)) === null) await sendLicenses(p);
    },
    { cost: 3 },
  );
  onClient('laptop_justice_revokeLicense', [ID, arg.str(REVOKE_REASON_MAX * 2)] as const, async (p, id, reason) => {
    if ((await revokeLicense(p, id, reason)) === null) await sendLicenses(p);
  });
  onClient('laptop_justice_showLicense', [], async (p) => {
    await showLawyerId(p);
  }, { cost: 3 });
  onClient('laptop_justice_requestMandate', [ID] as const, async (p, clientId) => {
    await requestMandate(p, clientId);
  }, { cost: 5 });
  onClient('yesNo_lawyerMandate', [arg.int(), arg.int()] as const, async (p, lawyerId, state) => {
    await answerMandate(p, lawyerId, state);
  }, { requireExpectation: true });
  onClient('laptop_justice_endMandate', [ID] as const, async (p, id) => {
    if ((await endMandate(p, id)) === null) await openJustice(p);
  });
  onClient('laptop_justice_clientFile', [ID] as const, async (p, clientId) => {
    const file = await clientFile(p, clientId);
    if (file) send(p, 'clientFile', file);
  });

  /* Durchsuchungsbeschlüsse */
  onClient('laptop_justice_warrants', [], (p) => sendWarrants(p));
  onClient(
    'laptop_justice_requestWarrant',
    [arg.str(16), arg.str(32), arg.str(SEARCH_REASON_MAX * 2)] as const,
    async (p, kind, target, reason) => {
      if ((await requestWarrant(p, kind, target, reason)) === null) await sendWarrants(p);
    },
    { cost: 3 },
  );
  onClient('laptop_justice_decideWarrant', [ID, arg.bool(), arg.str(NOTE_MAX * 2)] as const, async (p, id, approve, note) => {
    if ((await decideWarrant(p, id, approve, note)) === null) await sendWarrants(p);
  });
  onClient('laptop_justice_warrantLog', [ID] as const, async (p, id) => {
    const data = await warrantLog(p, id);
    if (data) send(p, 'warrantLog', data);
  });

  /* Befehle */
  command('/kaution', async ({ c }) => {
    await payOwnBail(c);
  });
  command('/beschluss', ({ p }) => {
    openVehicleWithWarrant(p);
  });
}
