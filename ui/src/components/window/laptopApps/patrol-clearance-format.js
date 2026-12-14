/**
 * LAPSTAFF 14.12.2026 (Betreiberwunsch „fix mal army streifendienst fenster“) – Texte der Kachel „Army-Streifendienst“
 * in der Übersicht von LSPD.vue, FIB.vue und ARMY.vue. Die Kachel hat dieselbe Höhe wie LEITSTELLE/DEFCON: Titel, Status
 * und eine kurze Zusatzzeile passen hinein, der volle Text steht im Tooltip (title).
 * Eingabe: PatrolClearanceView des Servers (server/fraction/army-patrol.ts clearanceView):
 * { active, by: "DEFCON 3" | "Max Muster (SAPD, Rang 9 Captain)", since: "14.12.2026 18:12", source, canManage, locked }.
 */

/** „Freigegeben“ / „Nicht freigegeben“ */
export function patrolStatus(pc) {
    return pc && pc.active ? "Freigegeben" : "Nicht freigegeben"
}

/** Kurzform der Quelle: „DEFCON 3“ bzw. nur der Name ohne Fraktion/Rang */
export function patrolSource(pc) {
    const by = String((pc && pc.by) || "")
    if (!pc || pc.source === "defcon") return by
    const cut = by.indexOf(" (")
    return cut > 0 ? by.slice(0, cut) : by
}

/** „14.12.2026 18:12“ → „14.12. 18:12“ (Jahr nur im Tooltip) */
export function patrolSinceShort(pc) {
    const since = String((pc && pc.since) || "")
    const m = /^(\d{2}\.\d{2}\.)\d{4} (\d{2}:\d{2})/.exec(since)
    return m ? m[1] + " " + m[2] : since
}

/** Zusatzzeile in der Kachel: „DEFCON 3 · 14.12. 18:12“ */
export function patrolShort(pc) {
    const parts = [patrolSource(pc), patrolSinceShort(pc)].filter((x) => x)
    return parts.join(" · ")
}

/** Vollständiger Text für den Tooltip */
export function patrolTitle(pc) {
    if (!pc) return ""
    let text = (pc.active ? "Freigegeben durch " : "Entzogen durch ") + (pc.by || "–") + (pc.since ? " seit " + pc.since : "")
    if (pc.active && pc.locked) text += " – Entzug erst ab DEFCON 4"
    return text
}
