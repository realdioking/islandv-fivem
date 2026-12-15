import { md5 } from '../../shared/md5';
import { callRemote, onEvent } from '../core/events';
import { removeIpl } from '../core/ipls';
import { callComponent, windows } from '../core/nui';

/** Port von IslandV-Client/module/window/login/index.js. */
/**
 * 12.12.2026 (Betreibermeldung „Berg beim Anwesen von Devin Weston unsichtbar, man fällt durch“): Der Bestand
 * entfernte zusätzlich hei_bh1_22, hei_bh1_lod, hei_cs1_05 und hei_cs1_lod2. Unter RageMP ersetzte eine eigene Map
 * diese Kartenabschnitte; unter FiveM gibt es sie nicht (kein stream-Ordner, keine Map-Ressource) – übrig blieb ein
 * Loch im Gelände (cs1_05 = Hügel am Weston-Anwesen). Die vier Einträge bleiben deshalb geladen.
 */
const REMOVED_IPLS: readonly string[] = [
  'rc12b_destroyed', // altes Pillbox-Krankenhaus
  'rc12b_default',
  'rc12b_hospitalinterior_lod',
  'rc12b_hospitalinterior',
  // LSC-Werkstätten (Bestand: Gruppe „Burton“, dort shr_int auskommentiert).
  // Befund 14.12.2026 (unverändert gelassen): shutter_open/shutter_closed sind laut bob74_ipl gtav/simeon.lua
  // Interior-Entity-Sets von Premium Deluxe Motorsport (Interior 7170); eine IPL dieses Namens ist nicht belegt →
  // RemoveIpl wirkt vermutlich ins Leere (harmlos).
  // Der Port aktiviert für PDM kein Rolltor-Set (shared/world-ipls.ts PDM_ENTITY_SETS).
  'shutter_open',
  'shutter_closed',
  'lsc_la_mesa',
  'lsc_strberry',
  'lsc_harmony',
  'lsc_sandy',
  'lsc_paleto',
];

export function initLogin(): void {
  onEvent('login_failed', () => {
    if (windows.window === 'Login') callComponent('Login', 'loginFail');
  });

  onEvent('login_select', (id: number) => {
    callRemote('login_select', id);
    SetEntityVisible(PlayerPedId(), true, false); // falls die Vorschau ausblieb: nie unsichtbar einreisen
    const ped = PlayerPedId();
    FreezeEntityPosition(ped, true);
    setTimeout(() => FreezeEntityPosition(PlayerPedId(), false), 5000);
  });

  // Aus Login.vue: Passwort (Klartext) + Benutzername (neu unter FiveM).
  onEvent('login_sendInformation', (pwd: unknown, username: unknown) => {
    callRemote('login_sendInformation', md5(String(pwd ?? '')), String(username ?? ''));
    removeLoginIpls();
  });

  // 13.12.2026 (First-Connect + Discord): neuen Account anlegen – der Server prüft alles (Lizenz, Discord, Mitgliedschaft)
  onEvent('login_createAccount', () => {
    callRemote('login_createAccount');
  });

  // Server meldet erfolgreiche Anmeldung (auch automatisch ohne Login-Fenster bzw. nach Neuanlage)
  onEvent('iv:auth:loggedIn', () => removeLoginIpls());
}

function removeLoginIpls(): void {
  for (const ipl of REMOVED_IPLS) removeIpl(ipl, 'login');
}
