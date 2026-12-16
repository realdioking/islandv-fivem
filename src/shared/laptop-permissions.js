/* eslint-disable */
// Zentrale Berechtigungsprüfung für Laptop-Tabs
// Diese Datei definiert, welche Tabs ein Spieler basierend auf seiner Fraction sehen kann

/**
 * Fraction IDs:
 * 1 = LSMC
 * 2 = LSPD
 * 3 = FIB
 * 4 = DRIVING
 * 6 = GOVERMENT (DOJ)
 * 7 = ARMY
 * SPECIAL = keine fractionID
 */

/**
 * Laptop-Typen
 */
export const LAPTOP_TYPES = {
    LSMC: 'lsmc',
    LSPD: 'lspd',
    FIB: 'fib',
    DRIVING: 'driving',
    GOVERMENT: 'goverment',
    ARMY: 'army',
    SPECIAL: 'special'
};

/**
 * Tab-Namen (können je nach Laptop unterschiedlich sein)
 */
export const TABS = {
    OVERVIEW: 'homeActive', // Übersicht (kann auch 'fibhomeActive' etc. sein)
    EMERGENCY: 'servicesActive', // Notrufe / Anfragen
    SEARCH: 'searchActive', // Person suchen
    VEHICLE: 'vehicleActive', // Kennzeichen suchen
    NOTIFICATION: 'notification', // Rundmeldungen
    PRISON: 'prisonActive', // Häftlinge
    STREIFEN: 'streifenActive', // Streifen
    WANTED: 'fibMostWanted', // Gesucht (nur FIB; enthält seit 13.12.2026 auch die Ortung – Reiter „Ortung“ entfallen)
    MANAGE: 'manageActive', // Verwaltung (kann auch 'fibmanageActive' etc. sein)
    DETAIL: 'detailActive', // Person Detail (AKTE)
    CREATE_CASE: 'createcaseActive', // Akte anlegen
    EHK: 'ehkActive', // Erste Hilfe Kurs (nur LSMC)
    GIVE_LICENSE: 'givelicActive' // Lizenzvergabe (nur DRIVING)
};

/**
 * Prüft, ob ein Tab für einen Spieler sichtbar sein soll
 * @param {string} laptopType - Der Typ des Laptops (z.B. 'lspd', 'fib')
 * @param {number|null} userFractionID - Die Fraction-ID des Spielers (null für SPECIAL)
 * @param {string} tabName - Der Name des Tabs
 * @param {number} userFracRank - Der Fraction-Rank des Spielers (Standard: 0)
 * @param {boolean} userFmedic - Der fmedic Status des Spielers (Standard: false)
 * @param {number} suspendMinRank - FIB-Mindestrang zum Suspendieren (Server-Einstellung fib.suspendMinRank, Standard 10)
 * @param {number} fibOverviewMinRank - FIB-Mindestrang für die Übersicht aller Staatsfraktions-Apps (Server-Einstellung
 *   fib.stateOverviewMinRank, Standard 1 – STAATSUEBERSICHT 15.12.2026; ohne Wert 10 wie bisher)
 * @returns {boolean} - true wenn der Tab sichtbar sein soll
 */
export function hasTabPermission(laptopType, userFractionID, tabName, userFracRank = 0, userFmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) {
    // Mappings: Fraction-ID zu Laptop-Typ
    const fractionToLaptop = {
        1: LAPTOP_TYPES.LSMC,
        2: LAPTOP_TYPES.LSPD,
        3: LAPTOP_TYPES.FIB,
        4: LAPTOP_TYPES.DRIVING,
        6: LAPTOP_TYPES.GOVERMENT,
        7: LAPTOP_TYPES.ARMY
    };

    // Wenn der Spieler keine Fraction hat (SPECIAL), nur Übersicht
    if (userFractionID === null || userFractionID === undefined) {
        return tabName === TABS.OVERVIEW || tabName.endsWith('homeActive') || tabName === 'homeActive' || tabName === 'fibhomeActive';
    }

    const userLaptopType = fractionToLaptop[userFractionID];

    // Wenn es die EIGENE Fraction ist, KEINE Berechtigungsprüfung - alle Tabs sind erlaubt
    if (userLaptopType === laptopType) {
        return true;
    }

    // Betreiberwunsch 12.12.2026: Leitung ab Rang 10 der Staatsfraktionen (1, 2, 3, 4, 6, 7) sieht in den Apps der
    // anderen Staatsfraktionen Übersicht und Streifen (Server: src/server/laptop/state-cross.ts)
    const STATE_FRACTIONS = [1, 2, 3, 4, 6, 7];
    const isOverviewTab = tabName === TABS.OVERVIEW || tabName === 'homeActive' || tabName === 'fibhomeActive';
    // FRAKRECHTE 16.12.2026: Schwelle vom Server (5. Wert, Recht „stateOverview“ je Spieler; ohne Wert 10 wie bisher)
    if ((isOverviewTab || tabName === TABS.STREIFEN) && userFracRank >= fibOverviewMinRank && STATE_FRACTIONS.includes(userFractionID) && laptopType !== LAPTOP_TYPES.SPECIAL) {
        return true;
    }

    // Sonderfall: Cross-Faction Zugriff auf LSMC Notrufe (servicesActive) für fmedic (nur 2,3,6,7)
    if (laptopType === LAPTOP_TYPES.LSMC && tabName === 'servicesActive') {
        return !!userFmedic && (userFractionID === 2 || userFractionID === 3 || userFractionID === 6 || userFractionID === 7);
    }

    // Sonderfall: FIB (Fraction 3) ab Rank 8 darf Streifen (streifenActive) in bestimmten Fremd-Laptops sehen
    // Ziel: FIB sieht im eigenen Laptop nur eigene Streifen, kann aber bei erteilter Berechtigung in anderen Laptops deren Streifen anschauen.
    if (tabName === TABS.STREIFEN || tabName === 'streifenActive') {
        if (userFractionID === 3 && userFracRank >= 8) {
            // LSMC, LSPD, DRIVING, GOV, ARMY
            if (
                laptopType === LAPTOP_TYPES.LSMC ||
                laptopType === LAPTOP_TYPES.LSPD ||
                laptopType === LAPTOP_TYPES.DRIVING ||
                laptopType === LAPTOP_TYPES.GOVERMENT ||
                laptopType === LAPTOP_TYPES.ARMY
            ) {
                return true;
            }
        }
    }

    // Wenn es eine FREMDE Fraction ist, nur erlaubte Tabs (mit Cross-Faction Regeln)
    // FIB (3) Leitung (Rang 10+): Cross-Zugriff auf LSMC, LSPD, DRIVING, GOV, ARMY inkl. homeActive (Übersicht)
    const fibCrossLaptops = [LAPTOP_TYPES.LSMC, LAPTOP_TYPES.LSPD, LAPTOP_TYPES.DRIVING, LAPTOP_TYPES.GOVERMENT, LAPTOP_TYPES.ARMY];
    const isFIBCross = userFractionID === 3 && fibCrossLaptops.includes(laptopType);

    // Übersicht (homeActive): FIB-Leitung darf LSMC, LSPD, DRIVING, GOV, ARMY sehen.
    // Gesamtprüfung 13.12.2026: ab Rang 10 statt 9 – der Server liefert die Daten erst ab Rang 10 (lsmc.ts, driving.ts, lspd.ts,
    // state-app.ts; Bestand-Backend ebenso), Rang 9 sah nur eine leere Übersicht (Betreiberwunsch 12.12.: Leitung ab Rang 10)
    if (tabName === TABS.OVERVIEW || tabName.endsWith('homeActive') || tabName === 'homeActive' || tabName === 'fibhomeActive') {
        // STAATSUEBERSICHT 15.12.2026 (Betreiber): FIB ab fib.stateOverviewMinRank (Standard Rang 1), alle anderen nur als Leitung ab Rang 10
        if (isFIBCross && userFracRank >= fibOverviewMinRank) return true;
        // LSPD, GOV, ARMY r10+ können gegenseitig auf homeActive zugreifen
        if (userFracRank >= fibOverviewMinRank && (userFractionID === 2 || userFractionID === 6 || userFractionID === 7)) { // FRAKRECHTE
            if (laptopType === LAPTOP_TYPES.LSPD || laptopType === LAPTOP_TYPES.GOVERMENT || laptopType === LAPTOP_TYPES.ARMY ||
                laptopType === LAPTOP_TYPES.SPECIAL) return true;
        }
        if (userFracRank >= fibOverviewMinRank && userFractionID === 6 && (laptopType === LAPTOP_TYPES.LSMC || laptopType === LAPTOP_TYPES.DRIVING)) return true; // FRAKRECHTE
        if (laptopType === LAPTOP_TYPES.SPECIAL && userFracRank >= 10 && (userFractionID === 2 || userFractionID === 3 || userFractionID === 6 || userFractionID === 7)) return true;
        return false;
    }

    // Manage (manageActive): FIB ab fib.suspendMinRank (Standard 10, vom Server mitgeliefert) darf in LSMC, LSPD, DRIVING,
    // GOV, ARMY den Manage-Tab sehen (nur Suspendieren-Button); der Server prüft denselben Wert (fraction/suspension.ts)
    if (tabName === TABS.MANAGE || tabName === 'manageActive') {
        if (isFIBCross && userFracRank >= suspendMinRank) return true;
        return false;
    }

    // Für fremde Laptops sind keine anderen Tabs erlaubt (außer oben)
    return false;
}

/**
 * LSMC Tab-Berechtigungen
 * LSMC hat KEINE AKTE und KENNZEICHEN
 */
function hasLSMCTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'homeActive',
        TABS.EMERGENCY,
        'servicesActive',
        TABS.EHK,
        'ehkActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.STREIFEN,
        'streifenActive',
        TABS.MANAGE,
        'manageActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * LSPD Tab-Berechtigungen
 */
function hasLSPDTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'homeActive',
        TABS.EMERGENCY,
        'servicesActive',
        TABS.SEARCH,
        'searchActive',
        TABS.VEHICLE,
        'vehicleActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.PRISON,
        'prisonActive',
        TABS.STREIFEN,
        'streifenActive',
        TABS.MANAGE,
        'manageActive',
        TABS.DETAIL,
        'detailActive',
        TABS.CREATE_CASE,
        'createcaseActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * FIB Tab-Berechtigungen
 */
function hasFIBTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'fibhomeActive',
        TABS.SEARCH,
        'searchActive',
        TABS.VEHICLE,
        'vehicleActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.PRISON,
        'prisonActive',
        TABS.STREIFEN,
        'streifenActive',
        TABS.WANTED,
        'fibMostWanted',
        TABS.MANAGE,
        'fibmanageActive',
        TABS.DETAIL,
        'detailActive',
        TABS.CREATE_CASE,
        'createcaseActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * DRIVING Tab-Berechtigungen
 * DRIVING hat KEINE AKTE und KENNZEICHEN
 */
function hasDRIVINGTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'homeActive',
        TABS.EMERGENCY,
        'serviceActive',
        TABS.GIVE_LICENSE,
        'givelicActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.STREIFEN,
        'streifenActive',
        TABS.MANAGE,
        'manageActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * GOVERMENT Tab-Berechtigungen
 */
function hasGOVERMENTTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'homeActive',
        TABS.SEARCH,
        'searchActive',
        TABS.VEHICLE,
        'vehicleActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.STREIFEN,
        'streifenActive',
        TABS.MANAGE,
        'manageActive',
        TABS.DETAIL,
        'detailActive',
        TABS.CREATE_CASE,
        'createcaseActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * ARMY Tab-Berechtigungen
 */
function hasARMYTabPermission(tabName) {
    const allowedTabs = [
        TABS.OVERVIEW,
        'homeActive',
        TABS.SEARCH,
        'searchActive',
        TABS.VEHICLE,
        'vehicleActive',
        TABS.NOTIFICATION,
        'notification',
        TABS.STREIFEN,
        'streifenActive',
        TABS.MANAGE,
        'manageActive',
        TABS.DETAIL,
        'detailActive',
        TABS.CREATE_CASE,
        'createcaseActive'
    ];
    return allowedTabs.includes(tabName);
}

/**
 * SPECIAL Tab-Berechtigungen
 * SPECIAL hat keine fractionID, prüft aber auf spezielle Bedingungen
 */
function hasSPECIALTabPermission(userFractionID, tabName) {
    // SPECIAL kann alle Tabs sehen (abhängig von Zugriff)
    return true;
}

/**
 * Hilfsfunktion zum Abrufen der Fraction-ID aus dem Spielerobjekt
 * Diese Funktion muss im Frontend implementiert werden, um die Fraction-ID zu erhalten
 */
export function getUserFractionID() {
    // TODO: Diese Funktion muss implementiert werden, um die Fraction-ID des Spielers zu erhalten
    // Möglicherweise über mp.trigger('getFractionID') oder ähnliches
    return null; // Placeholder
}
