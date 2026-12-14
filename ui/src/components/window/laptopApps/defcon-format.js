/**
 * DEFCON per Laptop (Betreiberwunsch 14.12.2026) – gemeinsame Helfer der DEFCON-Kachel in der Übersicht von LSPD.vue,
 * FIB.vue, GOVERMENT.vue und ARMY.vue.
 *
 * Wer berechtigt ist (Server: fraction/defcon.ts canSetDefcon – SAPD, FIB, Regierung, Army ab defcon.laptopMinRank,
 * nicht suspendiert), sieht in der Kachel statt der Zahl die Knöpfe 1–5 (aktuelle Stufe hervorgehoben). Ein Klick
 * öffnet den Bestätigungsdialog; erst „Ausrufen“ sendet laptop_defcon_set(level). Der Server prüft alles erneut.
 * Nach jeder Änderung (auch /defcon und Uhrzeit-Automatik) setzt laptop_defcon_update die Zahl in der offenen App.
 */

/** Auswählbare Stufen */
export const DEFCON_LEVELS = [1, 2, 3, 4, 5]

/** Aktuelle Stufe aus den Übersichtsdaten (Bestand: ohne Wert wurde 3 angezeigt) */
export function defconCurrent(overview) {
    return overview && overview.defconLevel != null ? Number(overview.defconLevel) : 3
}

/** Text des Bestätigungsdialogs */
export function defconConfirmText(level) {
    return "DEFCON " + level + " wirklich ausrufen? Alle Spieler erhalten eine Durchsage."
}

/** Gültige Stufe 1–5 (ganzzahlig) oder 0 */
export function defconLevelOf(value) {
    const n = Number(value)
    return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0
}

/**
 * Übersichtsdaten mit neuer Stufe (laptop_defcon_update) – als neues Objekt, damit Vue 2 und Vue 3 es ohne $set
 * bemerken. Noch nicht geladene Übersicht ([] oder {}) bleibt unverändert: sie kommt beim Öffnen ohnehin vom Server.
 */
export function withDefconLevel(overview, level) {
    const n = defconLevelOf(level)
    if (!n || !overview || Array.isArray(overview) || typeof overview !== "object" || !("defconLevel" in overview)) return overview
    return Object.assign({}, overview, { defconLevel: n })
}
