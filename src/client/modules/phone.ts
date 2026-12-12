import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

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
  if (phone.callTimer !== null) clearInterval(phone.callTimer);
  phone.callTimer = null;
  callComponent('phoneCall', 'showNumberField', [], true);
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
  toComponent('smartphone_setContacts', 'contact', 'setContactData', true);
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

  // Phase 3 Gruppenchats (smartphoneApps/groups.vue ↔ phone/groups.ts)
  forward('groups_call', 'groups_callAccept', 'groups_callDecline', 'groups_callHangup', 'groups_callSpeaker');
  onEvent('groups_speaker', (on: boolean) => callComponent('groups', 'setSpeaker', [Boolean(on)], true));
  forward('groups_request', 'groups_open', 'groups_create', 'groups_send', 'groups_add', 'groups_remove', 'groups_setAdmin', 'groups_transfer', 'groups_leave', 'groups_rename');
  toComponent('groups_setList', 'groups', 'setList', true);
  toComponent('groups_setChat', 'groups', 'setChat', true);
  onEvent('groups_error', (text: string) => callComponent('groups', 'setError', [String(text)], true));
  onEvent('groups_changed', (id: number) => callComponent('groups', 'changed', [Number(id)], true));
  onEvent('groups_newMessage', (id: number, name: string, text: string, time: string, system: boolean) =>
    callComponent('groups', 'newMessage', [Number(id), String(name), String(text), String(time), Boolean(system)], true),
  );

  // Anrufe (call.js)
  onEvent('smartphone_call', (number: number) => {
    if (phone.callRequest) return;
    callRemote('smartphone_call', Number(number));
    phone.callRequest = true;
    phone.calledNumber = number;
  });
  onEvent('smartphone_hangup', () => {
    callRemote('smartphone_hangup', phone.calledNumber);
    phone.callRequest = false;
    phone.calledNumber = '';
    phone.calledPerson = '';
    phone.calledPhonePerson = '';
    phone.inCall = false;
  });
  onEvent('smartphone_startCallMenu', () => startCallTime());
  onEvent('smartphone_noCall', () => {
    phone.callRequest = false;
    phone.calledNumber = '';
    phone.calledPhonePerson = '';
  });
  onEvent('smartphone_destroycall', () => {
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
    requestCall();
  });
  onEvent('smartphone_requestCalls', () => {
    if (phone.startedCall || phone.inCall) startCallTime();
    else if (phone.callRequest) requestCall();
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
  onEvent('smartphone_setProfil', (...args: unknown[]) => callComponent('profil', 'setProfil', args, true));

  // Navigation
  forward('smartphone_requestNavigation', 'smartphone_requestVehicleNavigation');
  toComponent('smartphone_sendNavigation', 'navigation', 'setNavigationData', true);
  toComponent('smartphone_sendVehicleNavigation', 'vehNavigation', 'setNavigationData', true);
  onEvent('smartphone_locate', (x: number, y: number) => SetNewWaypoint(Number(x), Number(y)));

  // Service, Taxi
  forward('smartphone_sendHelpRequest', 'smartphone_sendServiceRequest', 'smartphone_requestTaxiDrivers', 'smartphone_requestTaxi');
  toComponent('smartphone_setTaxiDriverData', 'service', 'setTaxiDrivers', false);
  toComponent('smartphone_setTaxiData', 'taxi', 'setData', false);
  onEvent('taxi_acceptRequest', (callId: number, x: number, y: number) => {
    callRemote('taxi_acceptRequest', callId);
    SetNewWaypoint(Number(x), Number(y));
  });
}
