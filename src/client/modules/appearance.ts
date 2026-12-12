import { overlayColorType } from '../../shared/appearance';
import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';
import { flushCreatorOutbox } from './creator';
import { refreshOwnHair } from './skin';

/**
 * WRL-05 clientseitig (module/window/clothShop, clothChange, characterClothMenu, barber, tattoo): Fenster-Aktionen an
 * den Server, Antworten an die Oberfläche, Friseur-Vorschau lokal am eigenen Ped.
 */
const forward = (...names: string[]) => {
  for (const name of names) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
};

export function initAppearance(): void {
  // Kleidungsladen: Laden-ID kommt aus window_showExtra
  onEvent('clothShop_requestClothItem', (component: number, accessoire: boolean) => callRemote('clothShop_requestClothItem', Number(windows.extra), component, accessoire));
  onEvent('clothShop_setClothItem', (data: string) => windows.window === 'ClothShop' && callComponent('ClothShop', 'setClothItems', [String(data)]));
  forward('clothShop_showCloth', 'clothShop_showAccessoire', 'clothShop_buy', 'clothShop_requestOutfits');

  // Umkleide
  onEvent('clothChange_responseData', (data: string) => callComponent('ClothChange', 'setClothData', [String(data)]));
  onEvent('clothChange_setOutfits', (data: string) => callComponent('ClothChange', 'setOutfits', [String(data)]));
  forward(
    'clothChange_requestData', 'clothChange_showCloth', 'clothChange_wearCloth', 'clothChange_showClothAccessiore',
    'clothChange_wearClothAccessiore', 'clothChange_saveOutfit', 'clothChange_setOutfit',
  );

  // Kleidungsmenü (Bestand: 250 ms Sperre gegen Doppelklick)
  onEvent('CharacterClothMenuEvent_set', (part: number, state: boolean) => callComponent('CharacterClothMenu', 'setChange', [Number(part), Boolean(state)]));
  let cooldown = false;
  onEvent('CharacterClothMenuEvent_Change', (part: number) => {
    if (cooldown) return;
    cooldown = true;
    callRemote('CharacterClothMenuEvent_Change', Number(part));
    setTimeout(() => (cooldown = false), 250);
  });

  // Friseur: Vorschau nur am eigenen Ped, Auswahl geht über createChar_* an den Server
  onEvent('barber_showHairColor', (primary: number, secondary: number) => SetPedHairColor(PlayerPedId(), Number(primary) | 0, Number(secondary) | 0));
  onEvent('barber_showHeadOverlay', (id: number, index: number, opacity: number, first: number, second: number) => {
    const ped = PlayerPedId();
    SetPedHeadOverlay(ped, Number(id) | 0, Number(index) | 0, Number(opacity) || 0);
    const type = overlayColorType(Number(id) | 0);
    if (type !== 0) SetPedHeadOverlayColor(ped, Number(id) | 0, type, Number(first) | 0, Number(second) | 0);
  });
  onEvent('barber_showHair', (component: number, drawable: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), Number(component) | 0, Number(drawable) | 0, Number(texture) | 0, 0);
    if ((Number(component) | 0) === 2) refreshOwnHair(Number(drawable) | 0);
  });
  // Friseur nutzt die Creator-Events (gebündelt) – vor Farbe/Bezahlen alles Offene senden
  onEvent('barber_setHairColor', (...a: unknown[]) => {
    flushCreatorOutbox();
    callRemote('barber_setHairColor', ...a);
  });
  onEvent('barber_complete', (...a: unknown[]) => {
    flushCreatorOutbox();
    callRemote('barber_complete', ...a);
  });

  // Tattoostudio
  forward('tattoo_show', 'tattoo_buy', 'tattoo_show_other');
}
