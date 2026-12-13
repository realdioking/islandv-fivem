/* eslint-disable */
/**
 * 13.12.2026 – gemeinsame Anzeige der Suspendierung in den Staats-Laptops (LSPD, LSMC, DRIVING, GOVERMENT, ARMY, FIB).
 * Der Server liefert `suspend` als "yyyy-MM-dd HH:mm"; unbefristet steht als 9999-12-31 (src/shared/suspension.ts).
 * `suspendBy`/`suspendReason` kommen nur an Berechtigte (Leitung der Fraktion ab Rang 10, FIB ab fib.suspendMinRank).
 */
export function formatSuspendDate(s) {
    if (!s) return "";
    if (String(s).indexOf("9999-") === 0) return "unbefristet";
    var d = String(s).replace(" ", "T");
    if (d.length >= 16) return d.slice(8, 10) + "." + d.slice(5, 7) + "." + d.slice(0, 4) + " " + d.slice(11, 16);
    return String(s);
}

/** „unbefristet“ bzw. „bis dd.MM.yyyy HH:mm“ */
export function suspendLabel(s) {
    var f = formatSuspendDate(s);
    return f === "unbefristet" ? f : "bis " + f;
}

/** Text für das Abzeichen in der Mitgliederliste: „Suspendiert bis … · von X“ */
export function suspendBadge(member) {
    if (!member || !member.suspend) return "";
    return "Suspendiert " + suspendLabel(member.suspend) + (member.suspendBy ? " · von " + member.suspendBy : "");
}

/** Tooltip mit allen Angaben (Aussteller, Ende, Grund) */
export function suspendTitle(member) {
    if (!member || !member.suspend) return "";
    var t = "Suspendiert " + suspendLabel(member.suspend);
    if (member.suspendBy) t += "\nvon: " + member.suspendBy;
    if (member.suspendReason) t += "\nGrund: " + member.suspendReason;
    return t;
}
