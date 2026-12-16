import { callLocal, callRemote, onEvent } from '../core/events';
import { callComponent, callSubComponent } from '../core/nui';
import { LAPTOP_FORWARDS, LAPTOP_RESPONSES } from './laptop-table';
import { readWaypoint } from './zones';
import { locationNames } from './ops';
import { initUpload } from './upload';

/**
 * PLY-11 Laptop clientseitig (module/window/laptop/**): Weiterleitungen an den Server, Antworten an die
 * Laptop-Komponenten. Statt browser.execute mit String-Verkettung gehen die Daten als Argument (ein Hochkomma in
 * Namen/Texten brach im Bestand das Skript). Doppelt registrierte Weiterleitungen (z.B. laptop_GOVERMENT_gtf)
 * senden nur noch einmal. army.js war im Bestand nirgends eingebunden und bleibt außen vor.
 */
// TABLETAPPS 15.12.2026: Streifen, Einsatz und Akten sind eigene Tablet-Apps (STREIFENAPP, EINSATZAPP, AKTEAPP) statt Reiter
// der Fraktions-Apps. SPECIAL-Verwaltung 15.12.2026: auch SPECIAL hat keine Streifen-/Einsatz-Reiter mehr – die Special-
// Streifen/-Einsätze zeigen die Apps „Streifen“/„Einsatz“ in der Ansicht „Special Units“ (docs/specs/SPECIAL-verwaltung-einsatz.md)
const STREIFEN_APPS: string[] = [];
const EINSATZ_APPS: string[] = [];
const FRACTION_APPS = ['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY', 'SPECIAL', 'DARKNET'];
/** App „Justiz“ (13.12.2026): Weiterleitungen laptop_justice_<Aktion> an den Server */
export const JUSTICE_ACTIONS = [
  'open',
  'bails',
  'prisoners',
  'setBail',
  'cancelBail',
  'payBail',
  'searchPerson',
  'searchOnline',
  'licenses',
  'grantLicense',
  'revokeLicense',
  // 'showLicense' (Anwaltsausweis) entfernt 15.12.2026 – Zulassung steht unter „Lizenzen“ (X-Menü)
  'requestMandate',
  'endMandate',
  'clientFile',
  'warrants',
  'requestWarrant',
  'decideWarrant',
  'warrantLog',
] as const;

/** App „IslaPic“ (13.12.2026): Weiterleitungen laptop_social_<Aktion> an den Server (post separat mit Ort-Tag) */
export const SOCIAL_ACTIONS = [
  'open',
  'feed',
  'profile',
  'saveProfile',
  'deletePost',
  'like',
  'comments',
  'comment',
  'deleteComment',
  'follow',
  'activity',
  'report',
  'modReports',
  'modDelete',
  'modBan',
  'modDismiss',
  // ISLAACC 14.12.2026: Profilsuche und Kontowechsel (Organisationskonten)
  'search',
  'switchAccount',
] as const;

/** App „Auftragsbrett“ (13.12.2026 CRIME1): Weiterleitungen laptop_contracts_<Aktion> an den Server */
export const CONTRACT_ACTIONS = ['open', 'detail', 'create', 'accept', 'withdraw', 'cancel', 'confirm', 'dispute', 'message', 'report'] as const;

/** Rohe JSON-Einsetzung des Bestands: Objekt, wenn parsebar, sonst der Text */
const parsed = (data: unknown): unknown => {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
};
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const forwarded = new Set<string>();
/** Jede Weiterleitung nur einmal registrieren (der Bestand registrierte manche in mehreren Dateien) */
const forward = (event: string, remote = event, map: (...a: unknown[]) => unknown[] = (...a) => a) => {
  if (forwarded.has(event)) return;
  forwarded.add(event);
  onEvent(event, (...args: unknown[]) => callRemote(remote, ...map(...args)));
};

export function initLaptop(): void {
  const byEvent = new Map<string, [string, string][]>();
  // Sperrzonen (rundmeldung.js): RUNDMELDUNG.setZones erwartet JSON-Text – nicht als Objekt einsetzen
  const ZONE_PREFIXES: [string, string][] = [['lspd', 'LSPD'], ['fib', 'FIB'], ['GOVERMENT', 'GOVERMENT'], ['army', 'ARMY']];
  const manual = new Set(ZONE_PREFIXES.map(([pr]) => `laptop_${pr}_setZones`));
  for (const pr of ['lsmc', 'lspd', 'fib', 'driving', 'GOVERMENT', 'army']) forward(`laptop_${pr}_sendNotification`);
  for (const [pr, comp] of ZONE_PREFIXES) {
    // Sperrzone am Kartenmarker, falls gesetzt (13.12.2026) – sonst ohne Marker: Server nimmt die Spielerposition
    forward(`laptop_${pr}_announceZone`, `laptop_${pr}_announceZone`, (name, radius) => {
      const wp = readWaypoint();
      return wp ? [name, radius, wp[0], wp[1]] : [name, radius];
    });
    onEvent(`laptop_${pr}_cancelZone`, (zoneId: unknown) => {
      const id = zoneId ? Number(zoneId) : 0;
      if (!Number.isNaN(id)) callRemote(`laptop_${pr}_cancelZone`, id);
    });
    forwarded.add(`laptop_${pr}_cancelZone`);
    forward(`laptop_${pr}_getZones`);
    onEvent(`laptop_${pr}_setZones`, (d: unknown) => callComponent(comp, 'setZones', [str(d)], true));
  }
  forward('laptop_army_sendMessage');
  // STREIFENDEFCON 16.12.2026: DEFCON ausrufen und Army-Streifendienst erteilen/entziehen nur noch in der Streifen-App
  // (Übersicht; server/fraction/defcon.ts, server/laptop/streifen-overview.ts). laptop_lspd_/laptop_fib_patrolClearance und
  // laptop_defcon_update entfallen – die Übersicht kommt nach jeder Änderung neu (laptop_streifenapp_setOverview).
  forward('laptop_defcon_set');
  forward('laptop_streifenapp_clearance');
  // U.S. Army (army.js – im Original nie importiert, ARMY.vue nie eingebunden; jetzt erreichbar, siehe BUG-79)
  for (const a of ['homeActive', 'manageActive', 'gtf', 'fmedic', 'downrank', 'uprank', 'kick', 'addMember', 'prisonActive', 'servicesActive', 'acceptRequest', 'removeRequest']) forward(`laptop_army_${a}`);
  for (const [ev, method] of [['setHomeActiveData', 'setHomeActiveData'], ['setManageActive', 'setMemberManageAction'], ['setPrisonActive', 'setPrisonActive'], ['setServiceActive', 'setServiceActive']] as const) {
    manual.add(`laptop_army_${ev}`);
    onEvent(`laptop_army_${ev}`, (d: unknown) => callComponent('ARMY', method, [parsed(d)], true));
  }
  // LSPD-Häftlingsliste: Bestand antwortete fälschlich mit laptop_lspd_prisonActive (Weiterleitung), Port mit setPrisonActive
  manual.add('laptop_lspd_setPrisonActive');
  onEvent('laptop_lspd_setPrisonActive', (d: unknown) => callComponent('LSPD', 'setPrisonActive', [parsed(d)], true));
  // Support-Computer (smartphone/support.js) – kick/ban/revive/teleport_player_to_me/toggle_chat waren im Original nie verdrahtet
  for (const a of ['supporthomeActive', 'supportplayerlistActive', 'supportteamActive', 'acceptTicket', 'chat', 'teleport', 'removeTicket', 'teleport_player', 'teleport_player_to_me', 'toggle_chat', 'kick', 'ban', 'revive', 'player_open', 'player_action', 'supportacActive', 'ac_set']) forward(`laptop_support_${a}`);
  manual.add('laptop_support_setData');
  // Support-Ticketsystem (12.12.2026, server/laptop/tickets.ts) – Antworten kommen über laptop_support_setData
  for (const a of ['supportticketsActive', 'ticket_open', 'ticket_action']) forward(`laptop_support_${a}`);
  // Support-Chat in der App (13.12.2026, server/laptop/support-chat.ts): Zeile senden (Chat ohne Ticket), Chat beenden
  for (const a of ['chat_send', 'chat_end']) forward(`laptop_support_${a}`);
  // Geldfluss-Auswertung und Lifeinvader-Moderation (13.12.2026, server/laptop/support-moneyflow.ts, support-lifeinvader.ts)
  for (const a of ['moneyflow_search', 'moneyflow_load', 'moneyflow_top', 'li_list', 'li_action']) forward(`laptop_support_${a}`);
  // OPS2 14.12.2026: Item-Fluss-Auswertung (server/laptop/support-itemflow.ts) – Antworten über laptop_support_setData
  for (const a of ['itemflow_search', 'itemflow_load', 'itemflow_top']) forward(`laptop_support_${a}`);
  // Marktplatz/Kleinanzeigen (12.12.2026, server/laptop/market.ts)
  for (const a of ['list', 'create', 'delete', 'moderate']) forward(`laptop_market_${a}`);
  onEvent('laptop_market_setData', (w: unknown, d: unknown) => callComponent('MARKET', 'setData', [str(w), str(d)], true));
  // Justiz (13.12.2026, server/justice/app.ts): Anwälte, Kautionen, Durchsuchungsbeschlüsse – JUSTICE.vue
  for (const a of JUSTICE_ACTIONS) forward(`laptop_justice_${a}`);
  manual.add('laptop_justice_setData');
  onEvent('laptop_justice_setData', (w: unknown, d: unknown) => callComponent('JUSTICE', 'setData', [str(w), str(d)], true));
  // Auftragsbrett (13.12.2026 CRIME1, server/crime/contracts.ts) – CONTRACTS.vue
  for (const a of CONTRACT_ACTIONS) forward(`laptop_contracts_${a}`);
  manual.add('laptop_contracts_setData');
  onEvent('laptop_contracts_setData', (w: unknown, d: unknown) => callComponent('CONTRACTS', 'setData', [str(w), str(d)], true));
  // IslaPic (13.12.2026, server/laptop/social.ts) – SOCIAL.vue; beim Beitrag mit Ort-Tag hängt der Client Gebiet/Straße an
  for (const a of SOCIAL_ACTIONS) forward(`laptop_social_${a}`);
  // UPLOAD 14.12.2026: 4. Argument der UI = Token des eigenen Fotos; der Server erwartet es hinter Gebiet/Straße
  forward('laptop_social_post', 'laptop_social_post', (text, image, withLocation, photo) => {
    const token = typeof photo === 'string' ? photo : '';
    return withLocation === true ? [text, image, true, ...locationNames(), token] : [text, image, false, '', '', token];
  });
  // UPLOAD 14.12.2026: Bild-Upload vom PC (modules/upload.ts) – bisher nutzt ihn nur IslaPic
  initUpload();
  manual.add('laptop_social_setData');
  onEvent('laptop_social_setData', (w: unknown, d: unknown) => callComponent('SOCIAL', 'setData', [str(w), str(d)], true));
  // Phase 3: Einzelrechte im Verwalten-Fenster (MemberRights.vue in den Fraktions-Apps)
  for (const ev of ['laptop_members_open', 'laptop_members_setRight']) forward(ev);
  manual.add('laptop_members_setData');
  onEvent('laptop_members_setData', (d: unknown) => {
    for (const app of ['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY', 'DARKNET']) callSubComponent(app, ['memberRights'], 'setData', 'setMemberRightsData', [str(d)]);
  });
  // FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (RankRights.vue, ref rankRights) in den Fraktions-Apps
  for (const ev of ['laptop_rankRights_open', 'laptop_rankRights_set']) forward(ev);
  manual.add('laptop_rankRights_setData');
  onEvent('laptop_rankRights_setData', (d: unknown) => {
    for (const app of ['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY', 'DARKNET']) callSubComponent(app, ['rankRights'], 'setData', 'setRankRightsData', [str(d)]);
  });
  // ISLAACC 14.12.2026: IslaPic-Zugriff im Verwalten-Fenster (IslapicAccessButton.vue, ref islapicAccess) der Fraktions-Apps
  // und der Unternehmens-App (server/laptop/social-accounts.ts)
  for (const ev of ['laptop_islapicAccess_open', 'laptop_islapicAccess_set']) forward(ev);
  manual.add('laptop_islapicAccess_setData');
  onEvent('laptop_islapicAccess_setData', (d: unknown) => {
    for (const app of ['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY', 'DARKNET', 'COMPANY']) callSubComponent(app, ['islapicAccess'], 'setData', 'setIslapicAccessData', [str(d)]);
  });
  // Dienstnummer im Verwalten-Fenster (13.12.2026, MemberServiceNumber.vue, server/laptop/service-number.ts)
  for (const ev of ['laptop_serviceNumber_open', 'laptop_serviceNumber_set']) forward(ev);
  manual.add('laptop_serviceNumber_setData');
  onEvent('laptop_serviceNumber_setData', (d: unknown) => {
    for (const app of ['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY']) callSubComponent(app, ['serviceNumber'], 'setData', 'setServiceNumberData', [str(d)]);
  });
  // FIB-Verwaltung › Suspendierungen (13.12.2026, server/laptop/fib-suspension.ts)
  // Wünsche Runde 7: Namenssuche (search) entfernt; set/lift kommen aus dem Verwalten-Dialog aller Staats-Apps (SuspendDialog.vue)
  for (const a of ['open', 'set', 'lift']) forward(`laptop_fib_suspension_${a}`);
  manual.add('laptop_fib_suspension_setData');
  onEvent('laptop_fib_suspension_setData', (w: unknown, d: unknown) => callComponent('FIB', 'setSuspensionData', [str(w), str(d)], true));
  // DUTY Dienstzeiten (13.12.2026, server/laptop/duty-time.ts): Reiter „Dienstzeiten“ (DUTYTIME.vue) in allen Staats-Apps
  for (const pr of ['lsmc', 'lspd', 'fib', 'driving', 'GOVERMENT', 'army']) forward(`laptop_${pr}_dutyTimeActive`, 'laptop_dutytime_open', () => []);
  for (const ev of ['laptop_dutytime_open', 'laptop_dutytime_detail']) forward(ev);
  manual.add('laptop_dutytime_setData');
  // LAPSTAFF 14.12.2026: DUTYTIME.vue sitzt jetzt im Fenster „Dienstzeiten/Protokoll“ des Verwaltungs-Tabs
  // (StaffRecords.vue, ref staffRecords) statt in einem eigenen Reiter – Pfad angepasst, Events unverändert
  onEvent('laptop_dutytime_setData', (w: unknown, d: unknown) => {
    for (const app of ['LSMC', 'LSPD', 'FIB', 'DRIVING', 'GOVERMENT', 'ARMY']) callSubComponent(app, ['staffRecords', 'dutyTimeComponent'], 'setData', 'setDutyTimeData', [str(w), str(d)]);
  });
  // LAPSTAFF 14.12.2026: Dienstprotokoll je Mitglied (SERVICELOG.vue in StaffRecords.vue, server/laptop/service-log.ts)
  forward('laptop_servicelog_open');
  manual.add('laptop_servicelog_setData');
  onEvent('laptop_servicelog_setData', (w: unknown, d: unknown) => {
    // ORGACT 14.12.2026: auch Darknet- und Unternehmens-App (Protokoll der Gang-/Unternehmensleitung)
    // SPECIAL-Verwaltung 15.12.2026: auch Special Units › Verwaltung (Special-Duty-Protokoll)
    for (const app of ['LSMC', 'LSPD', 'FIB', 'DRIVING', 'GOVERMENT', 'ARMY', 'DARKNET', 'COMPANY', 'SPECIAL']) callSubComponent(app, ['staffRecords', 'serviceLogComponent'], 'setData', 'setServiceLogData', [str(w), str(d)]);
  });
  // SPECIAL-Verwaltung 15.12.2026: Special-Duty-Zeiten (DUTYTIME.vue mode="special" in StaffRecords.vue der App SPECIAL,
  // server/laptop/duty-time.ts laptop_specialtime_*)
  for (const ev of ['laptop_specialtime_open', 'laptop_specialtime_detail']) forward(ev);
  manual.add('laptop_specialtime_setData');
  onEvent('laptop_specialtime_setData', (w: unknown, d: unknown) => callSubComponent('SPECIAL', ['staffRecords', 'dutyTimeComponent'], 'setData', 'setSpecialTimeData', [str(w), str(d)]));
  // ORGACT 14.12.2026: „Aktivität“ (Online-Zeit als Mitglied) in Darknet- und Unternehmens-App – DUTYTIME.vue im Modus
  // activity in StaffRecords.vue (server/laptop/org-activity.ts)
  for (const ev of ['laptop_activity_open', 'laptop_activity_detail']) forward(ev);
  manual.add('laptop_activity_setData');
  onEvent('laptop_activity_setData', (w: unknown, d: unknown) => {
    for (const app of ['DARKNET', 'COMPANY']) callSubComponent(app, ['staffRecords', 'dutyTimeComponent'], 'setData', 'setActivityData', [str(w), str(d)]);
  });
  onEvent('laptop_support_setData', (w: unknown, d: unknown) => callComponent('SUPPORT', 'setData', [w, str(d)], true));
  // Haftbefehle (13.12.2026, server/laptop/warrants.ts): Reiter in LSPD/FIB/GOVERMENT (WARRANTS.vue), Hinweis in AKTE.vue
  for (const pr of ['lspd', 'fib', 'GOVERMENT']) forward(`laptop_${pr}_warrantsActive`, 'laptop_warrants_open', () => []);
  for (const ev of ['laptop_warrants_open', 'laptop_warrants_catalog', 'laptop_warrants_search', 'laptop_warrants_issue', 'laptop_warrants_revoke', 'laptop_warrants_status']) forward(ev);
  manual.add('laptop_warrants_setData');
  onEvent('laptop_warrants_setData', (w: unknown, d: unknown) => {
    const win = str(w);
    if (win === 'status') {
      // TABLETAPPS 15.12.2026: Haftbefehl-Hinweis in der Akte der App „Akten“
      callSubComponent('AKTEAPP', ['akteComponent'], 'setWarrantStatus', 'setWarrantStatus', [str(d)]);
      return;
    }
    for (const app of ['LSPD', 'FIB', 'GOVERMENT']) callSubComponent(app, ['warrantsComponent'], 'setData', 'setWarrantsData', [win, str(d)]);
  });
  // Akte und Kennzeichen (akte.js, kennzeichen.js): an $refs.akteComponent, sonst an die App selbst
  const AKTE_ANSWERS: [string, string][] = [
    ['setSearchActive', 'setSearchActive'],
    ['setdetailActive', 'setDetailActive'],
    ['setcreatecaseActive', 'setCategory'],
    ['setParagraph', 'setSubMenu'],
  ];
  for (const [pr, comp] of ZONE_PREFIXES) {
    for (const a of ['searchPlayer', 'extra_detailActive', 'saveDetails', 'removeCrime', 'removeLicense', 'issueLicense', 'extendLicenseBan', 'banLicense', 'liftLicenseBan', 'extra_createcaseActive', 'requestParagraph', 'requestVehicleData']) {
      forward(`laptop_${pr}_${a}`);
    }
    // AKTEKLAERUNG 15.12.2026: giveCrime (Einträge ohne Fall/Begründung) wird nicht mehr weitergeleitet – der Server lehnt es ab
    // AKTEFALL 15.12.2026: Fälle der Akte (AKTE.vue → server/laptop/akte.ts registerLaptopAkte)
    for (const a of ['akteCaseCreate', 'akteCaseAdd', 'akteCaseRename', 'akteCaseReview', 'akteCaseDelete', 'akteRemoveEntry']) forward(`laptop_${pr}_${a}`);
    for (const [ev, method] of AKTE_ANSWERS) {
      manual.add(`laptop_${pr}_${ev}`);
      // TABLETAPPS 15.12.2026: Akte sitzt in der eigenen App „Akten“ (AKTEAPP.vue, ref akteComponent) statt in LSPD/FIB/GOVERMENT/ARMY
      onEvent(`laptop_${pr}_${ev}`, (d: unknown) => callSubComponent('AKTEAPP', ['akteComponent'], method, method, [parsed(d)]));
    }
    manual.add(`laptop_${pr}_setVehicleData`);
    onEvent(`laptop_${pr}_setVehicleData`, (d: unknown) => callComponent(comp, 'setVehicleData', [parsed(d)], true));
  }
  for (const [event, target, method] of LAPTOP_RESPONSES) if (!manual.has(event)) byEvent.set(event, [...(byEvent.get(event) ?? []), [target, method]]);
  for (const [event, targets] of byEvent) {
    onEvent(event, (data: unknown) => {
      for (const [target, method] of targets) callComponent(target, method, [parsed(data)], true);
    });
  }

  // laptop.js
  // events/playerSetWaypointEvent.js – Orten/Anforderung/Marker von Streifen und Einsätzen
  onEvent('player_setwaypoint', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));
  onEvent('laptop_navigate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));
  onEvent('laptop_lspd_navigate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));
  onEvent('laptop_fib_navigate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));
  // SPECIAL.vue Notruf-Tab – im Bestand ohne Client-Empfänger
  onEvent('laptop_special_navigate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));
  forward('laptop_getUserFractionID');
  onEvent('laptop_setUserFractionID', (fractionID: unknown, fracRank: unknown = 0, fmedic: unknown = false, suspendMinRank: unknown = 10, fibOverviewMinRank: unknown = 10) => {
    const fid = typeof fractionID === 'number' && fractionID !== -1 ? fractionID : null;
    const rank = typeof fracRank === 'number' ? fracRank : 0;
    // 4. Wert (13.12.2026): FIB-Mindestrang zum Suspendieren (fib.suspendMinRank) für die Anzeige in den Apps
    const minRank = typeof suspendMinRank === 'number' && suspendMinRank > 0 ? suspendMinRank : 10;
    // 5. Wert (STAATSUEBERSICHT 15.12.2026): FIB-Mindestrang für die Übersicht der Staatsfraktions-Apps (fib.stateOverviewMinRank)
    const overviewRank = typeof fibOverviewMinRank === 'number' && fibOverviewMinRank > 0 ? fibOverviewMinRank : 10;
    for (const app of FRACTION_APPS) callComponent(app, 'setUserFractionID', [fid, rank, Boolean(fmedic), minRank, overviewRank], true);
  });

  // Weiterleitungen mit anderem Servernamen
  forward('laptop_driving_serviceActive', 'laptop_driving_servicesActive');
  forward('laptop_lsc_serviceActive', 'laptop_lsc_servicesActive');
  forward('laptop_gifts_createActive', 'laptop_gifts_load');
  forward('laptop_gifts_codeCreated', 'laptop_gifts_load');
  forward('laptop_special_einsatzActive', 'laptop_einsatz_loadFor', () => ['special']);
  // Special Units › Verwaltung: Codename, Chief, Commander eines Unit-Mitglieds (13.12.2026, server/laptop/special.ts); Antwort über setManageActive
  for (const ev of ['laptop_special_setCodename', 'laptop_special_setChief', 'laptop_special_setCommander']) forward(ev);

  // Texte in Hochkommas (components.X.m('…'))
  onEvent('laptop_company_setOverview', (d: unknown) => callComponent('COMPANY', 'setHomeActiveData', [str(d)], true));
  onEvent('laptop_company_setManageActive', (d: unknown) => callComponent('COMPANY', 'setMemberManageAction', [str(d)], true));
  onEvent('laptop_vehicles_setlist', (d: unknown) => callComponent('VEHICLES', 'setlist', [str(d)], true));
  onEvent('laptop_email_setData', (w: unknown, d: unknown) => callComponent('EMAIL', 'setData', [str(w), str(d)], true));
  onEvent('laptop_email_newEmail', () => undefined);
  // TABLETAPPS 15.12.2026: laptop_driving/fib/lsmc_setStreifen entfernt – der Server sendet sie nicht (nur laptop_special_setStreifen),
  // und die Streifen-Reiter dieser Apps sind in die App „Streifen“ gewandert
  // SPECIAL-Verwaltung 15.12.2026: Special-Streifen an die Ansicht „Special Units“ der App „Streifen“ (vorher SPECIAL-Reiter)
  onEvent('laptop_special_setStreifen', (w: unknown, d: unknown) => callComponent('STREIFENAPP', 'setSpecialStreifen', [str(w), str(d)], true));
  onEvent('laptop_special_setEinsätze', (w: unknown, d: unknown) => callComponent('EINSATZAPP', 'setEinsätze', [str(w), str(d), 'special'], true));

  // Gifts: Laptop.setGiftsData(JSON-Text) und CustomEvent im Fenster (über die Komponente)
  onEvent('laptop_gifts_setData', (d: unknown) => callComponent('Laptop', 'setGiftsData', [typeof d === 'string' ? d || '{}' : JSON.stringify(d ?? {})], true));

  // Streifen (streifen.js): App-Präfix → zentrale Server-Events
  const streifenPrefixes = ['lspd', 'fib', 'GOVERMENT', 'army', 'driving', 'lsmc'];
  const streifenActions = ['update', 'delete', 'addMember', 'removeMember', 'setStatus', 'orten', 'anforderung'];
  for (const prefix of streifenPrefixes) {
    forward(`laptop_${prefix}_streifenActive`, 'laptop_streifen_loadFor', () => [prefix]);
    forward(`laptop_${prefix}_streifen_create`, 'laptop_streifen_create', (name, vehicleId) => [name, vehicleId, prefix]);
    for (const a of streifenActions) forward(`laptop_${prefix}_streifen_${a}`, `laptop_streifen_${a}`);
  }
  forward('laptop_streifen_homeActive', 'laptop_streifen_loadFor', () => [null]);
  forward('laptop_streifen_create', 'laptop_streifen_create', (name, vehicleId) => [name, vehicleId, '']);
  for (const a of streifenActions) forward(`laptop_streifen_${a}`);
  onEvent('laptop_streifen_setData', (w: unknown, d: unknown, f: unknown) => {
    const win = str(w);
    const data = str(d);
    if (win === 'streifen') {
      for (const app of STREIFEN_APPS) callComponent(app, 'setStreifen', [win, data], true);
      callComponent('STREIFEN', 'setData', [win, data], true);
      // TABLETAPPS 15.12.2026: App „Streifen“ – 3. Argument = Fraktion der Liste (fehlt bei leeren Listen außer Dienst)
      callComponent('STREIFENAPP', 'setStreifen', [win, data, typeof f === 'number' ? f : null], true);
    } else if (win === 'vehicles') {
      for (const app of STREIFEN_APPS) callComponent(app, 'setStreifenVehicles', [data], true);
      callComponent('STREIFEN', 'setVehicles', [data], true); // Auswahlliste „Neue Streife“ (12.12.2026)
    }
  });
  onEvent('laptop_streifen_closeCreateModal', () => {
    for (const app of [...STREIFEN_APPS, 'STREIFEN']) callComponent(app, 'closeCreateModal', [], true);
  });
  // TABLETAPPS 15.12.2026: App „Streifen“ öffnen/Ansicht wählen (server/laptop/service-apps.ts prüft jede Ansicht)
  forward('laptop_streifenapp_open');
  forward('laptop_streifenapp_select');
  onEvent('laptop_streifenapp_setContexts', (d: unknown) => callComponent('STREIFENAPP', 'setContexts', [str(d)], true));
  // STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ (Freigabe, DEFCON, Leitstellen, Mitglieder online)
  forward('laptop_streifenapp_overview');
  onEvent('laptop_streifenapp_setOverview', (d: unknown) => callComponent('STREIFENAPP', 'setOverview', [str(d)], true));
  // App „Einsatz“: Fraktion kommt vom Server; Aktionen ohne App-Präfix direkt an laptop_einsatz_* (EINSATZ.vue ohne eventPrefix)
  forward('laptop_einsatzapp_open');
  forward('laptop_einsatzapp_select'); // SPECIAL-Verwaltung 15.12.2026: Ansicht „Special Units“
  onEvent('laptop_einsatzapp_setContext', (d: unknown) => callComponent('EINSATZAPP', 'setContext', [str(d)], true));
  for (const a of ['create', 'bell', 'update', 'delete', 'register', 'unregister', 'requestMarker']) forward(`laptop_einsatz_${a}`);
  // App „Akten“: Präfix (lspd/fib/GOVERMENT/army) kommt vom Server; Aktionen über die bestehenden laptop_<präfix>_*-Weiterleitungen
  forward('laptop_akteapp_open');
  // TABLETAPPS 15.12.2026: Den Präfix der Akte bestimmt allein der Server (setContext). Die App sendet nur
  // laptop_akteapp_action(aktion, …); hier wird daraus laptop_<präfix>_<aktion> und wie ein direkter Oberflächen-Auslöser
  // lokal ausgelöst – damit gelten exakt die bisherigen Weiterleitungen (Aktionen ohne Empfänger bleiben wirkungslos wie
  // bisher). Nur Bezeichner-Zeichen in der Aktion, nur die vier Akten-Präfixe.
  const AKTE_APP_PREFIXES = new Set(['lspd', 'fib', 'GOVERMENT', 'army']);
  let akteAppPrefix = '';
  onEvent('laptop_akteapp_setContext', (d: unknown) => {
    try {
      const ctx = (typeof d === 'string' ? JSON.parse(d) : d) as { prefix?: unknown } | null;
      akteAppPrefix = ctx && AKTE_APP_PREFIXES.has(String(ctx.prefix)) ? String(ctx.prefix) : '';
    } catch {
      akteAppPrefix = '';
    }
    callComponent('AKTEAPP', 'setContext', [str(d)], true);
  });
  onEvent('laptop_akteapp_action', (action: unknown, ...args: unknown[]) => {
    const a = String(action ?? '');
    if (!akteAppPrefix || !/^\w{1,40}$/.test(a)) return;
    callLocal(`laptop_${akteAppPrefix}_${a}`, ...args);
  });

  // Einsätze (einsatz.js)
  for (const prefix of ['lspd', 'fib', 'GOVERMENT', 'army', 'special']) {
    forward(`laptop_${prefix}_einsatzActive`, 'laptop_einsatz_loadFor', () => [prefix]);
    for (const a of ['create', 'bell', 'update', 'delete', 'register', 'unregister', 'requestMarker']) forward(`laptop_${prefix}_einsatz_${a}`, `laptop_einsatz_${a}`);
  }
  forward('laptop_einsatz_quickRegister');
  for (const name of LAPTOP_FORWARDS) forward(name);

  onEvent('laptop_einsatz_setData', (w: unknown, d: unknown, v: unknown) => {
    const win = str(w);
    const data = str(d);
    if (win !== 'einsätze') return;
    // SPECIAL-Verwaltung 15.12.2026: 3. Argument 'special' = gemeinsame Liste der Ansicht „Special Units“
    const special = v === 'special';
    for (const app of EINSATZ_APPS) callComponent(app, 'setEinsätze', [win, data], true);
    if (!special) callComponent('EINSATZ', 'setData', [win, data], true);
    callComponent('EINSATZAPP', 'setEinsätze', special ? [win, data, 'special'] : [win, data], true); // TABLETAPPS 15.12.2026: App „Einsatz“
  });
}
