import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

/**
 * Registriert alle Server-Systeme ohne Datenbank (registerSystems aus main.ts) mit gestubbten Natives:
 * - keine Doppelregistrierung von Events/Befehlen/Hooks (würde beim Serverstart werfen),
 * - Laufzeit-Abdeckung der Server-Events aus docs/phase1/EVENT_MAPPING.md (inkl. dynamisch erzeugter Handler).
 */
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetCurrentResourceName: () => 'islandv',
  RegisterCommand: () => undefined,
  exports: deep(),
  source: 0,
});
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

/**
 * Server-Events des Bestands, die im Port absichtlich KEINEN Server-Handler haben – jeweils mit Grund
 * (Dokumentation: KNOWN_ISSUES SEC-39, BUG-38, BUG-137, OPEN-W4, OPEN-E7, ADR Voice PLY-09).
 */
const STREIFEN_APPS = ['lspd', 'fib', 'GOVERMENT', 'army', 'driving', 'lsmc'];
const STREIFEN_ACTIONS = ['streifenActive', 'streifen_create', 'streifen_update', 'streifen_delete', 'streifen_addMember', 'streifen_removeMember', 'streifen_setStatus', 'streifen_orten', 'streifen_anforderung'];
export const REPLACED_EVENTS: Record<string, string> = {
  // SEC-39: Fortsetzung nach der Zahlungsauswahl ist eine Server-Funktion (requestPayment), kein Client-Event
  ...Object.fromEntries(
    ['barber_complete_paid', 'carplate_accept_paid', 'carshop_buycar_complete', 'clothShop_buy_complete', 'shop_buy_complete', 'tuning_accept_paid', 'tuning_light_accept_paid', 'tuning_neon_accept_paid', 'vehUnplate_accept_paid', 'yesNo_payPolieTicket_paid'].map((e) => [e, 'SEC-39 Zahlungsfortsetzung serverseitig']),
  ),
  // Laptop-Streifen: der Client leitet die App-Präfixe auf laptop_streifen_* um (client/modules/laptop.ts)
  ...Object.fromEntries(STREIFEN_APPS.flatMap((a) => STREIFEN_ACTIONS.map((x) => [`laptop_${a}_${x}`, 'Client leitet auf laptop_streifen_* um']))),
  // Betreiberentscheidung 12.12.2026: Special Units ohne Notrufe (Notrufe bearbeiten SAPD/FIB in ihren Apps)
  ...Object.fromEntries(['laptop_special_servicesActive', 'laptop_special_acceptRequest', 'laptop_special_removeRequest'].map((e) => [e, 'Special Units ohne Notrufe (12.12.2026)'])),
  // PLY-09: YaCA/TeamSpeak durch FiveM-Mumble ersetzt
  ...Object.fromEntries(
    ['addPlayer', 'changeActiveRadioChannel', 'changeRadioFrequency', 'changeVoiceRange', 'enableRadio', 'lipsync', 'muteRadioChannel', 'mutetToggle', 'newradiovolume', 'noVoicePlugin', 'phoneSpeakerEmit', 'useMegaphone', 'wsReady'].map((e) => [`server:yaca:${e}`, 'YaCA durch Mumble ersetzt (PLY-09)']),
  ),
  'yaca:synclips:server': 'YaCA durch Mumble ersetzt (PLY-09)',
  toggleMute: 'YaCA-Bridge (YacaVoiceServer.cs) – Mumble (PLY-09)',
  toggleSpeaker: 'YaCA-Bridge (YacaVoiceServer.cs) – Mumble (PLY-09)',
  radio_requestSender: 'TeamSpeak-Radiosender der Boombox – mit Mumble nicht möglich (OPEN-W4)',
  // Ersetzt durch andere Mechanik
  dmg_outgoingDamage: 'BUG-38: im Bestand ohne Aufrufer; Schaden über weaponDamageEvent (weapons/damage.ts)',
  melee_hit: 'BUG-38: im Bestand ohne Aufrufer; Schaden über weaponDamageEvent (weapons/damage.ts)',
  shootBullets: 'Munitionsstand über iv:weapon:ammo mit Abgleich (weapons/index.ts)',
  barber_showHairColor: 'Haarfarben-Vorschau rein clientseitig (client/modules/appearance.ts), Speichern über barber_setHairColor',
  // Im Bestand ohne Aufrufer oder ohne Wirkung (BUG-137)
  menu_requestMenu_veh: 'BUG-137: kein Aufrufer, X-Menüs baut der Client',
  menu_requestMenu_in_veh: 'BUG-137: kein Aufrufer, X-Menüs baut der Client',
  menu_requestMenu_ped: 'BUG-137: kein Aufrufer, X-Menüs baut der Client',
  vehicle_setDefekt: 'BUG-137: kein Aufrufer (und ungeschützt: hätte jedes Fahrzeug, in dem man sitzt, defekt gesetzt)',
  speedcamera_accept: 'BUG-137: mobiler Blitzer (Item 230) im Bestand ohne Wirkung – Bestätigen leer, kein Blitzer erzeugt',
  speedcamera_deny: 'BUG-137: mobiler Blitzer (Item 230) im Bestand ohne Wirkung',
  // Tote Events entfernt 12.12.2026 (Betreiberfreigabe): kein Client/UI sendete sie, Antworten liefen ins Leere
  atm_requestData: 'entfernt 12.12.2026 (tot) – ATM-Daten kommen per window_show',
  clothShop_requestData: 'entfernt 12.12.2026 (tot) – Kleidungsladen lädt per clothShop_requestClothItem',
  fuelstation_request: 'entfernt 12.12.2026 (tot) – Tankstellen-Daten kommen per window_show',
  login_getUsername: 'entfernt 12.12.2026 (tot) – Vorbelegung kommt mit dem Login-Fenster (loginPrefill)',
  yesNo_enterPaintball: 'OPEN-E7: altes Paintball-System im Bestand nicht erreichbar, ersetzt durch Lobby-System',
};

describe('Server-Registrierung', () => {
  it('alle Systeme registrieren sich ohne Konflikte; Event-Abdeckung zur Laufzeit', async () => {
    vi.useFakeTimers();
    const main = await import('../src/server/main');
    expect(() => main.registerSystems()).not.toThrow();
    const { registeredEventNames } = await import('../src/server/core/events');
    const { registeredCommands } = await import('../src/server/chat/registry');
    const doc = readFileSync('docs/phase1/EVENT_MAPPING.md', 'utf8');
    const section = doc.split('## 4. Server-Events')[1]!.split('## 5.')[0]!;
    const expected = new Set([...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!));
    const found = new Set(registeredEventNames());
    const missing = [...expected].filter((e) => !found.has(e)).sort();
    console.log(`Server-Events zur Laufzeit: ${expected.size - missing.length}/${expected.size}, registriert gesamt ${found.size}, Befehle ${registeredCommands().length}`);
    if (missing.length) console.log(missing.map((m) => `fehlt: ${m}`).join('\n'));
    expect(found.size).toBeGreaterThan(300);
    // jedes Bestands-Event hat einen Handler oder einen dokumentierten Ersatz; keine veralteten Einträge
    expect(missing.filter((e) => !(e in REPLACED_EVENTS))).toEqual([]);
    expect(Object.keys(REPLACED_EVENTS).filter((e) => found.has(e) || !expected.has(e))).toEqual([]);
    vi.useRealTimers();
  });
});
