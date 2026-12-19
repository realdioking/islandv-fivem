import { defineFractionRight } from './member-rights';
import { Fraction, isGang, isWeaponGang, STATE_AND_MEDIC_FRACTIONS, STATE_FRACTIONS } from '../../shared/fractions';

/**
 * FRAKRECHTE 16.12.2026 – Fraktionsrechte der Spielsysteme (Gangwar, Razzia, Labor, Waffenherstellung, Weed, Camper,
 * Einsatz-Items, Absperrungen, Tattooentfernung, Ladenraub-Szenario, Waffen beschlagnahmen, Army-Ausbildung).
 * Die Vorgaben entsprechen exakt den bisherigen festen Rangschwellen; die Leitung kann sie im Reiter „Rangrechte“
 * je Fraktion ändern oder einzelnen Mitgliedern vergeben. Alle übrigen Bedingungen (Dienst, Ort, Items, Cooldowns,
 * Fraktionsart) prüfen die Systeme unverändert selbst.
 * Eigene Datei (statt in den Modulen), damit die Rechte ohne Import-Zyklus von mehreren Systemen genutzt werden können
 * (Razzia: gangwar.ts und crime/fence-heat.ts).
 */
const POLICE = [Fraction.SAPD, Fraction.FIB];

/* ---------- Kriminalität ---------- */

/** gangwar.ts pressF10Dealer – Gangs (11–50) ab Rang 10 */
export const R_GANG_DEALER = defineFractionRight({
  key: 'gangDealerExtort',
  label: 'Dealer erpressen/angreifen (F10)',
  group: 'Kriminalität',
  fractions: isGang,
  minRank: 10,
});
/** gangwar.ts pressF10Shop – Gangs (11–50) ab Rang 10 */
export const R_GANG_SHOP = defineFractionRight({
  key: 'gangShopProtection',
  label: 'Schutzgeld von Läden fordern (F10)',
  group: 'Kriminalität',
  fractions: isGang,
  minRank: 10,
});
/** laboratory.ts torchAtLab – Bad-Fraktionen (ab 11) ab Rang 7 */
export const R_LAB_ATTACK = defineFractionRight({
  key: 'labAttack',
  label: 'Fremdes Labor aufbrechen (Schweißbrenner)',
  group: 'Kriminalität',
  fractions: (fid: number) => fid >= 11,
  minRank: 7,
});
/** weapon-crafting.ts – Waffenfraktionen (31–50, bis 19.12.2026 31–40) ab Rang 2 an der Werkbank; Rezept-Ränge gelten zusätzlich */
export const R_WEAPON_CRAFT = defineFractionRight({
  key: 'weaponCraft',
  label: 'Werkbank: Waffen und Munition herstellen',
  group: 'Kriminalität',
  fractions: isWeaponGang,
  minRank: 2,
});

/* ---------- Einsatz ---------- */

/** gangwar.ts pressF10Raid + crime/fence-heat.ts fenceBustBlocked – SAPD/FIB ab Rang 5 (bisher RAID_MIN_RANK) */
export const R_RAID = defineFractionRight({
  key: 'raidOrder',
  label: 'Razzia beim Dealer / Zugriff beim Hehler anordnen',
  group: 'Einsatz',
  fractions: POLICE,
  minRank: 5,
});
/** laboratory.ts torchAtLab – SAPD/FIB ab Rang 7 */
export const R_LAB_RAID = defineFractionRight({
  key: 'labRaid',
  label: 'Drogenlabor aufbrechen (Schweißbrenner)',
  group: 'Einsatz',
  fractions: POLICE,
  minRank: 7,
});
/** weed.ts useShears – SAPD ab Rang 5, FIB jeder Rang */
export const R_WEED_SHEARS = defineFractionRight({
  key: 'weedShears',
  label: 'Hanfpflanzen entfernen (Heckenschere)',
  group: 'Einsatz',
  fractions: POLICE,
  minRankFor: (fid: number) => (fid === Fraction.FIB ? 0 : 5),
});
/** death/field-items.ts useDefibrillator – SAMD ab Rang 11 (Dienst weiterhin Pflicht) */
export const R_DEFIBRILLATOR = defineFractionRight({
  key: 'defibrillator',
  label: 'Defibrillator benutzen (Wiederbelebung)',
  group: 'Einsatz',
  fractions: [Fraction.SAMD],
  minRank: 11,
});
/** death/field-items.ts useAlcoholTest – Staat + SAMD ab Rang 2 */
export const R_ALCOHOL_TEST = defineFractionRight({
  key: 'alcoholTest',
  label: 'Alkoholtest durchführen',
  group: 'Einsatz',
  fractions: STATE_AND_MEDIC_FRACTIONS,
  minRank: 2,
});
/** world/placed-objects.ts usePlaceable – Staat + SAMD ab Rang 2 (Absperrung, Pylon, Licht; Nagelband frei) */
export const R_PLACE_OBJECTS = defineFractionRight({
  key: 'placeObjects',
  label: 'Absperrungen, Pylonen und Lichter aufstellen',
  group: 'Einsatz',
  fractions: STATE_AND_MEDIC_FRACTIONS,
  minRank: 2,
});
/** fraction/camper.ts Camper-Lager – SAPD erst ab Rang 3 (andere Fraktionen ohne Rangschwelle) */
export const R_CAMPER_TAKE = defineFractionRight({
  key: 'camperTake',
  label: 'Aus dem Camper-Lager (Kokainküche) entnehmen',
  group: 'Einsatz',
  fractions: [Fraction.SAPD],
  minRank: 3,
});
/** economy/shoprob.ts rob – FIB ab Rang 10 startet ein Laden-Szenario */
export const R_SHOP_SCENARIO = defineFractionRight({
  key: 'shopScenario',
  label: 'Laden-Szenario starten (Ladenraub)',
  group: 'Einsatz',
  fractions: [Fraction.FIB],
  minRank: 10,
});
/** weapons/index.ts removeGuns – Staatsfraktionen ab Rang 3 */
export const R_SEIZE_WEAPONS = defineFractionRight({
  key: 'seizeWeapons',
  label: 'Waffen beschlagnahmen',
  group: 'Einsatz',
  fractions: STATE_FRACTIONS,
  minRank: 3,
});

/* ---------- Allgemein ---------- */

/** fraction/weed.ts plantLimit – SAMD ab Rang 4 im Anbaufeld bei Grapeseed */
export const R_WEED_FIELD = defineFractionRight({
  key: 'weedFieldPlant',
  label: 'Hanf im Anbaufeld (Grapeseed) pflanzen',
  group: 'Allgemein',
  fractions: [Fraction.SAMD],
  minRank: 4,
});
/** interaction/index.ts offerTattooRemoval – SAMD ab Rang 3 an der Klinik */
export const R_TATTOO_REMOVAL = defineFractionRight({
  key: 'tattooRemoval',
  label: 'Tattooentfernung anbieten (Klinik)',
  group: 'Allgemein',
  fractions: [Fraction.SAMD],
  minRank: 3,
});
/** chat/commands-player.ts /gwd – Army ab Rang 10 */
export const R_ARMY_TRAINING = defineFractionRight({
  key: 'armyTraining',
  label: 'Army-Ausbildung starten/beenden (/gwd)',
  group: 'Allgemein',
  fractions: [Fraction.ARMY],
  minRank: 10,
});
