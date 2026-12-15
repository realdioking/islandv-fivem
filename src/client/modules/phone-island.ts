import { onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * Phase 3 – Dynamic Island (hud/PhoneIsland.vue): Ist das Handy eingesteckt, sieht man unten rechts nur dessen
 * Oberteil. Eingehende/laufende Anrufe (1:1 und Gruppe) und neue Nachrichten (SMS, Gruppen) erscheinen dort mit
 * Lauftext. Die Daten stammen aus den bestehenden Handy-Events; neu ist nur smartphone_island (Handy dabei, Server
 * phone/island.ts) und smartphone_islandCall (Gruppenanruf, phone/group-calls.ts).
 * Ob das Handy-Fenster offen ist, wird alle OPEN_CHECK_MS verglichen und nur bei Änderung gemeldet (keine Natives).
 */
const OPEN_CHECK_MS = 300;
const COVERING_WINDOWS = ['Smartphone', 'Funk'];
const island = (method: string, args: unknown[]) => callComponent('PhoneIsland', method, args, true);

/** Klingelt gerade ein Anruf (1:1 oder Gruppe)? Dann nehmen J/N ihn an bzw. lehnen ihn ab (keybinds, interaction). */
let ringing = false;
let groupRinging = false;
export function phoneRinging(): boolean {
  return ringing || groupRinging;
}

/** ISLAND3 15.12.2026: Ziel einer Island-Nachricht (Absendernummer / Gruppen-ID); alles andere → 0 (nur App-Liste öffnen) */
export function messageTarget(value: unknown): number {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function initPhoneIsland(): void {
  onEvent('smartphone_island', (has: boolean) => island('setPhone', [Boolean(has)]));
  onEvent('smartphone_setSettings', (flightMode: boolean) => island('setFlight', [Boolean(flightMode)]));

  // 1:1-Anruf (Ablauf wie phone.ts: callData = eingehend, call = ausgehend, callAccepted = verbunden)
  onEvent('smartphone_callData', (number: number) => {
    ringing = true;
    island('setCall', ['ringing', String(number)]);
  });
  onEvent('smartphone_call', (number: number) => island('setCall', ['outgoing', String(number)]));
  onEvent('smartphone_setCalledPhonePerson', (name: string) => island('setCallName', [String(name ?? '')]));
  onEvent('smartphone_callAccepted', () => {
    ringing = false;
    island('setCall', ['active', '']);
  });
  for (const end of ['smartphone_destroycall', 'smartphone_hangup', 'smartphone_noCall']) {
    onEvent(end, () => {
      ringing = false;
      island('setCall', ['', '']);
    });
  }

  // Gruppenanruf
  onEvent('smartphone_islandCall', (state: string, name: string, groupId?: number) => {
    groupRinging = state === 'ringing';
    island('setGroupCall', [String(state ?? ''), String(name ?? ''), messageTarget(groupId)]);
  });

  // Nachrichten
  // ISLAND3 15.12.2026: Art + Ziel mitgeben – Klick auf die Island im offenen Handy öffnet den SMS-Chat des Absenders
  // (Nummer, 0 = Systemnachricht → Chatliste) bzw. die Gruppe (ID). Siehe messageTarget.
  onEvent('smartphone_insertNewText', (name: string, text: string, _chatId?: number | null, number?: number) =>
    island('message', [String(name), String(text), 'sms', messageTarget(number)]),
  );
  onEvent('groups_newMessage', (id: number, name: string, text: string, _time: string, system: boolean, group?: string) => {
    if (!system) island('message', [`${String(group ?? 'Gruppe')} · ${String(name)}`, String(text), 'group', messageTarget(id)]);
  });

  let open = false;
  setInterval(() => {
    // Handy offen oder Funkgerät davor (liegt an derselben Stelle unten rechts): Island gleitet weg
    const now = COVERING_WINDOWS.includes(windows.window);
    if (now === open) return;
    open = now;
    island('setOpen', [open]);
  }, OPEN_CHECK_MS);
}
