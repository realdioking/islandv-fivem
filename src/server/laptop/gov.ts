import { createStateApp } from './state-app';

/**
 * PLY-11 Laptop – GOV/DOJ (RemoteEvent/Laptop/Apps/LaptopDojEvent.cs), Präfix "GOVERMENT", Fraktion 6.
 * Logik und Abweichungen: state-app.ts. Streifen/Einsätze leitet der Client auf die zentralen Events um
 * (laptop/streifen.ts, laptop/einsatz.ts) – dafür hier keine Handler.
 *
 * Wer die Seite GOVERMENT öffnet (Laptop.getData, laptop/core.ts): App "GOV" für Fraktion 2/7 ab Rang 12 und FIB,
 * App "U.S.ARMY" (Seite ebenfalls GOVERMENT) für Fraktion 2/6 ab Rang 12 und FIB – jeweils nur im Dienst.
 * Alle Events dieser Seite prüfen serverseitig Fraktion 6 (Übersicht: auch 2/3/7 ab Rang 10; Verwaltung: auch FIB ab 10).
 */
export const govApp = createStateApp({
  prefix: 'GOVERMENT',
  fractionId: 6,
  crossFractions: [2, 3, 7],
  hideSpecialduty: false,
  chief: 'secrservchief',
  callKind: 'gov',
  gtfText: {
    added: ' zum Secret Service hinzugefügt!',
    removed: ' aus Secret Service entfernt!',
    targetOn: 'Du bist nun beim Secret Service!',
    targetOff: 'Du bist nicht mehr im Secret Service!',
  },
});

export function registerLaptopGov(): void {
  govApp.register();
}
