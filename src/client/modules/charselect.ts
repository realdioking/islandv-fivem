import { callRemote, onEvent } from '../core/events';

/** Port von IslandV-Client/module/window/charselect/index.js. */
export function initCharSelect(): void {
  // Vorschau mit vollem Aussehen (Server lädt es, Anwenden über iv:skin:apply)
  onEvent('charselect_preview', (id: number) => callRemote('charselect_preview', Number(id)));
  // Eigener Ped im Login unsichtbar (der State "invisible" wirkt nur für andere), ab der Auswahl wieder sichtbar
  onEvent('iv:login:pedVisible', (visible: boolean) => SetEntityVisible(PlayerPedId(), Boolean(visible), false));

  onEvent('charselect_setcloth', (component: number, drawable: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), Number(component), Number(drawable), Number(texture), 2);
  });

  onEvent('charselect_gender', (gender: boolean) => {
    callRemote('charselect_gender', gender);
  });

  onEvent('charselect_skin', (primary: number, secondary: number, shape: number, skin: number, mother: number, father: number, eyecolor: number) => {
    const ped = PlayerPedId();
    SetPedHairColor(ped, Number(primary), Number(secondary));
    SetPedHeadBlendData(ped, Number(mother), Number(father), 0, Number(mother), Number(father), 0, Number(shape), Number(skin), 0, false);
    SetPedEyeColor(ped, Number(eyecolor));
  });
}
