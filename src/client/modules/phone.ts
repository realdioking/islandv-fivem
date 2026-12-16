import { callLocal, callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * PLY-10 Smartphone clientseitig (module/window/smartphone/*.js, module/player/phone.js): Weiterleitungen an den
 * Server, Antworten an die App-Komponenten, Anrufanzeige (call.js: Zeitzähler, alle 125 ms an phoneCall).
 * Verbesserung: Daten gehen als Argument statt per String-Verkettung in browser.execute (ein Hochkomma in einer
 * SMS oder einem Kontaktnamen brach dort das Skript).
 */
const phone = {
  inCall: false,
  callRequest: false,
  callTime: 0,
  callTimer: null as ReturnType<typeof setInterval> | null,
  calledNumber: '' as string | number,
  calledPerson: '' as unknown,
  calledPhonePerson: '',
  startedCall: false,
  /** 13.12.2026: eigener (ausgehender) Anruf – die Anrufansicht zeigt dann „Anrufen“ statt „Annehmen“ */
  outgoing: false,
};
export const phoneState = phone;

function startCallTime(): void {
  if (phone.callTimer !== null) return;
  phone.callTimer = setInterval(() => {
    if (phone.startedCall) phone.callTime++;
    callComponent('phoneCall', 'setCallData', [phone.calledNumber, phone.callTime, phone.calledPhonePerson], true);
  }, 125);
}
function requestCall(): void {
  if (phone.callTimer !== null) return;
  phone.callTimer = setInterval(() => {
    if (!phone.callRequest) return;
    if (phone.calledPhonePerson === '') phone.calledPhonePerson = String(phone.calledNumber);
    callComponent('phoneCall', 'setCallRequestData', [phone.calledNumber, phone.calledPhonePerson], true);
  }, 125);
}
function stopCall(): void {
  phone.calledPerson = '';
  phone.calledPhonePerson = '';
  phone.inCall = false;
  phone.startedCall = false;
  phone.calledNumber = 0;
  phone.callTime = 0;
  phone.callRequest = false;
  phone.outgoing = false;
  if (phone.callTimer !== null) clearInterval(phone.callTimer);
  phone.callTimer = null;
  callComponent('phoneCall', 'showNumberField', [], true);
}

/**
 * 13.12.2026 (Betreiberwunsch): Anruf per Klick auf eine Telefonnummer in einer Übersicht (Marktplatz, Mitglieder-
 * übersichten der Fraktions-/Firmen-Laptops, Leitstelle, Taxi) – zentrale Stelle für alle Oberflächen
 * (ui main.js $callPhone / PhoneLink.vue → phone_dial). Gewählt wird über dieselbe Kette wie in der Telefon-App
 * (smartphone_call: Zustand, Dynamic Island, Server startCall). Handy, Flugmodus, besetzt, tot usw. prüft der Server
 * dort wie bei jedem Anruf. Danach die Anrufansicht: bei offenem Handy direkt; ist das Tablet (oder ein anderes
 * Tasten-Fenster) offen, wird es geschlossen und das Handy über den normalen Weg geöffnet (press_f2, Server prüft das
 * Handy und spielt die Animation) – Smartphone.vue meldet sich beim Einhängen mit smartphone_requestApps, dann wird auf
 * die Anrufansicht gewechselt. Andere Fenster (z. B. Shops) bleiben offen; der Anruf erscheint dann in der Island.
 * Meldet der Server „kein Handy dabei“ (smartphone_island), bleibt das Tablet offen (der Server lehnt ohnehin ab).
 */
export const MAX_PHONE_NUMBER = 2_147_483_647;
/** Zeitfenster, in dem das gerade angeforderte Handy auf die Anrufansicht springt (verfällt, falls der Server ablehnt) */
const CALL_VIEW_WINDOW_MS = 3000;
/** wie beim Zahlungsfenster (core/nui.ts): kurz warten, bis das geschlossene Fenster ausgeblendet ist */
const REOPEN_DELAY_MS = 100;
let callViewUntil = 0;
/** letzter Stand von smartphone_island (null = noch unbekannt → wie „Handy dabei“ behandeln) */
let phoneCarried: boolean | null = null;

/** Telefonnummer aus der Oberfläche (Zahl oder Ziffernfolge) → ganze Zahl 1 … 2147483647, sonst null */
export function parseDialNumber(raw: unknown): number | null {
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{1,10}$/.test(text)) return null;
  const n = Number(text);
  return n > 0 && n <= MAX_PHONE_NUMBER ? n : null;
}

function showCallView(): void {
  if (windows.window === 'Smartphone') {
    callComponent('Smartphone', 'show', ['phoneCall'], true);
    return;
  }
  if (phoneCarried === false) return;
  if (windows.window !== '' && !windows.closeToggle?.(windows.window)) return;
  callViewUntil = GetGameTimer() + CALL_VIEW_WINDOW_MS;
  setTimeout(() => {
    if (windows.window === '') callRemote('press_f2');
  }, REOPEN_DELAY_MS);
}

export function dialNumber(raw: unknown): void {
  const number = parseDialNumber(raw);
  if (number === null) return;
  // läuft schon ein Anruf: nicht neu wählen, nur die Anrufansicht zeigen
  if (!phone.callRequest && !phone.inCall) callLocal('smartphone_call', number);
  showCallView();
}

/** GRPWIN2 15.12.2026: zuletzt gemeldete Teilnehmer (Konferenz bzw. Gruppenanruf) */
type CallMember = { name: string; state: string };
const members: { call: CallMember[]; group: CallMember[] } = { call: [], group: [] };
export function parseMembers(json: unknown): CallMember[] {
  try {
    const v = JSON.parse(String(json));
    return Array.isArray(v) ? v.filter((m) => m && typeof m.name === 'string').map((m) => ({ name: String(m.name).slice(0, 40), state: m.state === 'ringing' ? 'ringing' : 'active' })).slice(0, 20) : [];
  } catch {
    return [];
  }
}
const forward = (...names: string[]) => {
  for (const name of names) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
};
/** Server-Antwort → Komponente.Methode(data); JSON-Texte als Objekt, wo der Bestand sie ohne Anführungszeichen einsetzte */
const toComponent = (event: string, target: string, method: string, parse: boolean) =>
  onEvent(event, (data: string) => {
    let v: unknown = data;
    if (parse) {
      try {
        v = JSON.parse(String(data));
      } catch {
        return;
      }
    }
    callComponent(target, method, [v], true);
  });

export function initPhone(): void {
  // Apps, Einstellungen
  forward('smartphone_requestApps', 'smartphone_requestSettings', 'smartphone_changeFlightMode', 'smartphone_changeWallpaper');
  toComponent('smartphone_setApps', 'Smartphone', 'setApps', true);
  // Bestand: components.home gab es nicht (Zuweisung lief ins Leere) – entfällt
  let flight = false;
  onEvent('smartphone_setSettings', (flightMode: boolean, wallpaperId: number) => {
    flight = Boolean(flightMode);
    callComponent('settings', 'setSettings', [flight, wallpaperId], true);
    callComponent('Smartphone', 'setFlightMode', [flight], true);
    callComponent('Smartphone', 'setWallpaper', [Number(wallpaperId) || 0], true);
  });
  onEvent('smartphone_setWallpaper', (id: number) => {
    callComponent('settings', 'setSettings', [flight, id], true);
    callComponent('Smartphone', 'setWallpaper', [Number(id) || 0], true);
  });

  // Kontakte
  forward('smartphone_requestContacts', 'smartphone_sendLocationChat', 'smartphone_deleteContact', 'smartphone_editContact', 'smartphone_addNewContact', 'smartphone_toggleFavorite');
  onEvent('smartphone_callContact', (number: number) => {
    callComponent('Smartphone', 'show', ['phoneCall'], true);
    callComponent('phoneCall', 'callNumber', [number], true);
  });
  onEvent('smartphone_getChat', (number: number) => {
    callRemote('smartphone_getChat', number);
    callComponent('Smartphone', 'show', ['messages'], true);
  });
  onEvent('smartphone_setChat', (chatId: number, number: number) => callComponent('messages', 'showSMS', [chatId, number], true));
  onEvent('Smartphone_sendInformationData', (chatId: number) => callComponent('messages', 'sendChatInformationData', [chatId], true));
  onEvent('smartphone_createChat', (number: number) => callComponent('messages', 'setChat', [number], true));

  // SMS
  forward('smartphone_requestChat', 'smartphone_requestChats', 'smartphone_sendSMS', 'smartphone_sendSMSNavigation', 'smartphone_sendNewSMS', 'smartphone_deleteChat');
  toComponent('smartphone_setSMSData', 'messages', 'setSmsData', true);
  toComponent('smartphone_setSMSMenuData', 'messages', 'setSmsMenuData', true);
  onEvent('smartphone_requestNavigationSMS', () => {
    const [x, y] = GetEntityCoords(PlayerPedId(), false);
    callComponent('messages', 'setNavigationText', [Math.trunc(x!), Math.trunc(y!)], true);
  });
  onEvent('smartphone_insertNewText', (name: string, text: string, chatId?: number) => callComponent('messages', 'insertNewText', [name, text, chatId], true));

  forward('ui_setThemePreference');

  // PHONE2 16.12.2026: Klingel-/SMS-Ton (phone/tones.ts), Nummern blockieren (phone/blocks.ts), „Wo ist?“ (phone/whereis.ts)
  forward('smartphone_requestTones', 'smartphone_setTone', 'smartphone_requestBlocked', 'smartphone_blockNumber', 'smartphone_unblockNumber');
  forward('whereis_request', 'whereis_share', 'whereis_accept', 'whereis_decline', 'whereis_revoke');
  toComponent('smartphone_setTones', 'settings', 'setTones', true);
  const toBoth = (event: string, method: string, targets: string[]) =>
    onEvent(event, (json: string) => {
      let v: unknown;
      try {
        v = JSON.parse(String(json));
      } catch {
        return;
      }
      for (const t of targets) callComponent(t, method, [v], true);
    });
  toBoth('smartphone_setBlocked', 'setBlocked', ['settings', 'contact']);
  // Kontaktliste auch für „Wo ist?“ → Teilen (Auswahl aus den Kontakten)
  toBoth('smartphone_setContacts', 'setContactData', ['contact', 'whereis']);
  toBoth('whereis_setData', 'setWhereis', ['whereis', 'contact']);

  // Phase 3 Gruppenchats (smartphoneApps/groups.vue ↔ phone/groups.ts)
  forward('groups_call', 'groups_callAccept', 'groups_callDecline', 'groups_callHangup', 'groups_callSpeaker');
  onEvent('groups_speaker', (on: boolean) => {
    callComponent('groups', 'setSpeaker', [Boolean(on)], true);
    callComponent('phoneCall', 'setSpeaker', [Boolean(on)], true); // GRPWIN 15.12.2026: Anruffenster
  });
  // GRPWIN 15.12.2026: Teilnehmer des Gruppenanrufs fürs Anruffenster. GRPWIN2: gemerkt – das Anruffenster wird beim
  // Schließen des Handys/Home abgebaut und kam ohne Liste zurück (Betreibermeldung „verschwindet der Name …“)
  onEvent('groups_callMembers', (json: string) => {
    members.group = parseMembers(json);
    callComponent('phoneCall', 'setMembers', [members.group], true);
  });
  onEvent('smartphone_islandCall', (state: string) => {
    if (!state) members.group = [];
  });
  forward('groups_request', 'groups_open', 'groups_create', 'groups_send', 'groups_add', 'groups_remove', 'groups_setAdmin', 'groups_transfer', 'groups_leave', 'groups_rename');
  toComponent('groups_setList', 'groups', 'setList', true);
  toComponent('groups_setChat', 'groups', 'setChat', true);
  onEvent('groups_error', (text: string) => {
    callComponent('groups', 'setError', [String(text)], true);
    callComponent('phoneCall', 'setAddResult', [String(text)], true); // GRPWIN: Fehler auch im Anruffenster
  });
  onEvent('groups_changed', (id: number) => callComponent('groups', 'changed', [Number(id)], true));
  onEvent('groups_newMessage', (id: number, name: string, text: string, time: string, system: boolean) =>
    callComponent('groups', 'newMessage', [Number(id), String(name), String(text), String(time), Boolean(system)], true),
  );

  // Anrufe (call.js)
  onEvent('smartphone_call', (number: number) => {
    if (phone.callRequest) return;
    callRemote('smartphone_call', Number(number));
    phone.callRequest = true;
    phone.outgoing = true;
    phone.calledNumber = number;
  });
  // 13.12.2026: Anruf aus einer Übersicht (siehe dialNumber)
  onEvent('phone_dial', (number: unknown) => dialNumber(number));
  onEvent('smartphone_island', (has: boolean) => {
    phoneCarried = Boolean(has);
  });
  onEvent('smartphone_requestApps', () => {
    if (callViewUntil === 0) return;
    const pending = GetGameTimer() <= callViewUntil;
    callViewUntil = 0;
    if (pending) callComponent('Smartphone', 'show', ['phoneCall'], true);
  });
  onEvent('smartphone_hangup', () => {
    callRemote('smartphone_hangup', phone.calledNumber);
    phone.callRequest = false;
    phone.outgoing = false;
    phone.calledNumber = '';
    phone.calledPerson = '';
    phone.calledPhonePerson = '';
    phone.inCall = false;
  });
  onEvent('smartphone_startCallMenu', () => startCallTime());
  onEvent('smartphone_noCall', () => {
    phone.callRequest = false;
    phone.outgoing = false;
    phone.calledNumber = '';
    phone.calledPhonePerson = '';
    callViewUntil = 0;
    // 13.12.2026: lief die Anzeige schon (Anrufansicht vor der Server-Antwort geöffnet) → zurück zur Wähltastatur
    if (phone.callTimer !== null) stopCall();
  });
  onEvent('smartphone_destroycall', () => {
    members.call = [];
    phone.inCall = false;
    phone.calledNumber = '';
    phone.calledPerson = '';
    phone.calledPhonePerson = '';
    stopCall();
  });
  onEvent('smartphone_callAccept', () => {
    callRemote('smartphone_callAccept', phone.calledNumber);
    phone.inCall = true;
    phone.startedCall = true;
  });
  // Phase 3 Lautsprecher
  onEvent('smartphone_toggleSpeaker', () => callRemote('smartphone_toggleSpeaker'));
  onEvent('smartphone_speaker', (on: boolean) => callComponent('phoneCall', 'setSpeaker', [Boolean(on)], true));
  // CONF 15.12.2026: Teilnehmer hinzufügen (Kontaktliste oder Nummer), Teilnehmerliste der Konferenz
  onEvent('smartphone_callAdd', (number: unknown) => {
    const n = Math.trunc(Number(number));
    if (Number.isSafeInteger(n) && n > 0) callRemote('smartphone_callAdd', n);
  });
  forward('smartphone_callAddList');
  toComponent('smartphone_callAddContacts', 'phoneCall', 'setAddContacts', true);
  onEvent('smartphone_callAddResult', (text: string) => callComponent('phoneCall', 'setAddResult', [String(text ?? '')], true));
  onEvent('smartphone_callMembers', (json: string) => {
    members.call = parseMembers(json);
    callComponent('phoneCall', 'setMembers', [members.call], true);
  });
  onEvent('smartphone_callAccepted', (id: unknown) => {
    if (phone.callTimer !== null) clearInterval(phone.callTimer);
    phone.callTimer = null;
    phone.inCall = true;
    phone.startedCall = true;
    phone.calledPerson = id;
    startCallTime();
  });
  onEvent('smartphone_callData', (number: number) => {
    phone.calledNumber = number;
    phone.callRequest = true;
    phone.outgoing = false;
    requestCall();
  });
  onEvent('smartphone_requestCalls', () => {
    // GRPWIN2: Anruffenster neu geöffnet → gemerkte Teilnehmer (1:1/Konferenz vor Gruppenanruf)
    const list = phone.inCall || phone.callRequest ? members.call : members.group;
    if (list.length) callComponent('phoneCall', 'setMembers', [list], true);
    if (phone.startedCall || phone.inCall) startCallTime();
    // 13.12.2026: eigener Anruf vor der Server-Antwort → Anrufansicht, nicht die Annehmen-Ansicht eines eingehenden
    else if (phone.callRequest) {
      if (phone.outgoing) startCallTime();
      else requestCall();
    }
  });
  onEvent('smartphone_setCalledPhonePerson', (name: string) => {
    phone.calledPhonePerson = String(name ?? '');
  });

  // Verlauf, Banking, Profil, Lifeinvader
  forward('smartphone_requestHistory', 'smartphone_requestBanking', 'smartphone_requestProfil', 'smartphone_requestNews');
  toComponent('smartphone_sendCallHistoryData', 'history', 'setData', false);
  toComponent('smartphone_responseBankData', 'banking', 'setData', false);
  forward('smartphone_bankTransfer');
  onEvent('smartphone_bankTransferResult', (ok: boolean) => callComponent('banking', 'transferDone', [Boolean(ok)], true));
  toComponent('smartphone_setNewsData', 'lifeinvader', 'setNewsData', false);
  // Lifeinvader-Kategorien und Meldungen (13.12.2026, server/world/lifeinvader.ts)
  forward('lifeinvader_requestNews', 'lifeinvader_report');
  onEvent('smartphone_setProfil', (...args: unknown[]) => callComponent('profil', 'setProfil', args, true));
  // Erfolge im Profil (13.12.2026, server character/achievements.ts)
  forward('achievements_request');
  toComponent('smartphone_setAchievements', 'profil', 'setAchievements', true);
  // GOALS 14.12.2026: Tages-/Wochenziele und Gemeinschaftsziel im Profil (server character/goals.ts, events/community-goal.ts)
  forward('goals_request', 'goals_reroll');
  toComponent('smartphone_setGoals', 'profil', 'setGoals', true);

  // Navigation
  forward('smartphone_requestNavigation', 'smartphone_requestVehicleNavigation');
  toComponent('smartphone_sendNavigation', 'navigation', 'setNavigationData', true);
  toComponent('smartphone_sendVehicleNavigation', 'vehNavigation', 'setNavigationData', true);
  onEvent('smartphone_locate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));

  // Service, Taxi
  forward('smartphone_sendHelpRequest', 'smartphone_sendServiceRequest', 'smartphone_requestTaxiDrivers', 'smartphone_requestTaxi');
  toComponent('smartphone_setTaxiDriverData', 'service', 'setTaxiDrivers', false);
  toComponent('smartphone_setTaxiData', 'taxi', 'setData', false);

  // Staatslotterie (13.12.2026, server economy/lottery.ts) – nur Anzeige; Lose gibt es nur am Lotto-Stand am Würfelpark
  forward('lottery_requestData');
  toComponent('smartphone_setLotteryData', 'lottery', 'setData', true);

  // Weazel News (13.12.2026, server business/weazel-news.ts): Artikel lesen, Redaktion, Werbeplätze
  forward('weazel_requestList', 'weazel_requestArticle', 'weazel_requestEditor', 'weazel_saveArticle', 'weazel_articleAction', 'weazel_bookAd');
  toComponent('smartphone_setWeazelData', 'weazelNews', 'setData', true);
  toComponent('smartphone_setWeazelArticle', 'weazelNews', 'setArticle', true);
  toComponent('smartphone_setWeazelEditor', 'weazelNews', 'setEditor', true);
  onEvent('smartphone_weazelDone', (what: string, ok: boolean) => callComponent('weazelNews', 'done', [String(what), Boolean(ok)], true));
  // Saison- und Event-Kalender (13.12.2026, server events/calendar.ts): Wochenvorschau, Erinnerung, Team-Verwaltung
  forward('calendar_request', 'calendar_requestManage', 'calendar_setReminder', 'calendar_locate', 'calendar_saveEntry', 'calendar_deleteEntry', 'calendar_saveSeason', 'calendar_deleteSeason');
  toComponent('smartphone_setCalendarData', 'calendar', 'setData', true);
  toComponent('smartphone_setCalendarManage', 'calendar', 'setManage', true);
  onEvent('smartphone_calendarDone', (what: string, ok: boolean) => callComponent('calendar', 'done', [String(what), Boolean(ok)], true));
  // Wettbewerbe Angeln/Jagd (13.12.2026, server economy/competitions.ts): Ranglisten Woche/Saison/aller Zeiten, Turnier
  forward('competition_request');
  toComponent('smartphone_setCompetitionData', 'competitions', 'setData', true);
  onEvent('taxi_acceptRequest', (callId: number, x: number, y: number) => {
    callRemote('taxi_acceptRequest', callId);
    SetNewWaypoint(Number(x), Number(y));
  });
}
