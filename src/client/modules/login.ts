import { md5 } from '../../shared/md5';
import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** Port von IslandV-Client/module/window/login/index.js. */
const REMOVED_IPLS = [
  'hei_bh1_22',
  'hei_bh1_lod',
  'hei_cs1_05',
  'hei_cs1_lod2',
  'rc12b_destroyed', // altes Pillbox-Krankenhaus
  'rc12b_default',
  'rc12b_hospitalinterior_lod',
  'rc12b_hospitalinterior',
  // LSC-Werkstätten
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
    for (const ipl of REMOVED_IPLS) RemoveIpl(ipl);
  });
}
