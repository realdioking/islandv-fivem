/**
 * DEFCON per Laptop (Betreiberwunsch 14.12.2026) – Helfer der DEFCON-Auswahl. Seit STREIFENDEFCON 16.12.2026 nur noch im
 * Reiter „Übersicht“ der Streifen-App (STREIFENAPP.vue); die Kacheln der Fraktions-Apps sind entfallen (mit ihnen
 * defconCurrent/withDefconLevel/defconLevelOf und laptop_defcon_update).
 *
 * Wer berechtigt ist (Server: fraction/defcon.ts canSetDefcon – SAPD, FIB, Regierung, Army ab defcon.laptopMinRank,
 * nicht suspendiert), sieht die Knöpfe 1–5. Ein Klick öffnet den Bestätigungsdialog; erst „Ausrufen“ sendet
 * laptop_defcon_set(level, "STREIFENAPP"). Der Server prüft alles erneut und schickt die Übersicht neu.
 */

/** Auswählbare Stufen */
export const DEFCON_LEVELS = [1, 2, 3, 4, 5]

/** Text des Bestätigungsdialogs */
export function defconConfirmText(level) {
    return "DEFCON " + level + " wirklich ausrufen? Alle Spieler erhalten eine Durchsage."
}
