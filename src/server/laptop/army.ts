import { createStateApp } from './state-app';

/**
 * PLY-11 Laptop – U.S. Army (RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs), Präfix "army", Fraktion 7.
 * Logik und Abweichungen: state-app.ts.
 *
 * ACHTUNG Bestand: Die Seite ARMY (ARMY.vue) ist in Laptop.vue nicht registriert, army.js wurde im Client nie
 * importiert, und die App "U.S.ARMY" öffnet die Seite GOVERMENT. Die Handler hier sind daher vom Client aus nur
 * teilweise erreichbar (Weiterleitungen nur für Akte/Kennzeichen/Rundmeldungen/Sperrzonen/Szenarien/Streifen/Einsätze,
 * aber ohne UI, die sie auslöst). Sie sind portiert, damit die Funktion nicht verloren geht.
 */
export const armyApp = createStateApp({
  prefix: 'army',
  fractionId: 7,
  crossFractions: [2, 3, 6],
  hideSpecialduty: true,
  chief: 'sfchief',
  callKind: 'army',
  /** ARMYPAT 14.12.2026: Streifendienst-Freigabe (Anzeige, PD-Notrufe bei Freigabe) – fraction/army-patrol.ts */
  patrol: true,
  gtfText: {
    added: ' zu den Special Forces hinzugefügt!',
    removed: ' aus den Special Forces entfernt!',
    targetOn: 'Du bist nun bei den Special Forces!',
    targetOff: 'Du bist nicht mehr bei den Special Forces!',
  },
});

export function registerLaptopArmy(): void {
  armyApp.register();
}
