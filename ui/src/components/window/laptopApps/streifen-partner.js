/**
 * ARMYPAT-Ergänzung 15.12.2026 – gemeinsame Streifenansicht SAPD ↔ Army bei Army-Streifendienst-Freigabe.
 *
 * Der Server (src/server/laptop/streifen.ts) hängt bei aktiver Freigabe an die App-Liste der SAPD die Army-Streifen
 * und an die der Army die SAPD-Streifen an, jeweils mit `partner: true`. Die Apps übernehmen fremde Streifen nur mit
 * dieser Markierung – eine Liste einer anderen Fraktion (Einsicht der Leitung) bleibt wie bisher außen vor.
 * Partnerstreifen sind reine Ansicht (STREIFEN.vue blendet Bearbeiten, Status, Mitglieder, Orten/Anfordern aus;
 * der Server lehnt Änderungen an fremden Streifen ohnehin ab).
 */
export const PATROL_PARTNER = Object.freeze({ 2: 7, 7: 2 });

/** Kurzname für Badge und Legende */
export const PATROL_FRACTION_TAG = Object.freeze({ 2: "SAPD", 7: "Army" });

export function patrolFractionTag(fractionId) {
    return PATROL_FRACTION_TAG[fractionId] || ("Fraktion " + fractionId);
}

/**
 * Streifenliste einer Fraktions-App aus `laptop_streifen_setData('streifen', …)`: eigene Streifen (ohne Special-Tab)
 * und vom Server markierte Partnerstreifen. `partner` wird relativ zur App gesetzt; fehlender Status → "available".
 */
export function appStreifen(parsed, appFractionId) {
    const partner = PATROL_PARTNER[appFractionId];
    const out = [];
    for (const s of Array.isArray(parsed) ? parsed : []) {
        if (!s || s.createdInSpecial) continue;
        const own = s.fractionID === appFractionId;
        if (!own && !(partner !== undefined && s.fractionID === partner && s.partner === true)) continue;
        out.push(Object.assign({}, s, { status: s.status || "available", partner: !own }));
    }
    return out;
}

/** Anzahl eigener Streifen (Schließen des Erstellen-Dialogs nur bei neuer eigener Streife) */
export function ownStreifenCount(list) {
    return (Array.isArray(list) ? list : []).filter((s) => s && !s.partner).length;
}
