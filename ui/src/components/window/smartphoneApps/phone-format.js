/**
 * PHONE3 18.12.2026: gemeinsame Anzeige-Helfer für Telefon, Kontakte und Nachrichten (Aufbau wie iOS).
 */

const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"]
const pad = (n) => String(n).padStart(2, "0")

/** Server-Zeit (lokal, „YYYY-MM-DDTHH:MM:SS[.mmm]“) → Date; null bei unbekanntem Format */
export function parseLocal(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(text || ""))
    if (!m) return null
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))
}

/** Listenzeit wie iOS: heute „14:05“, gestern „Gestern“, diese Woche Wochentag, sonst „12.12.26“ */
export function listTime(text, now = new Date()) {
    const d = parseLocal(text)
    if (!d) return String(text || "")
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
    const diff = Math.round((day(now) - day(d)) / 86400000)
    if (diff <= 0) return pad(d.getHours()) + ":" + pad(d.getMinutes())
    if (diff === 1) return "Gestern"
    if (diff < 7) return WEEKDAYS[d.getDay()]
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + String(d.getFullYear()).slice(2)
}

/** Anfangsbuchstabe für den runden Avatar („#“ bei Nummern/leer) */
export function initial(name) {
    const t = String(name == null ? "" : name).trim()
    const c = t.charAt(0).toUpperCase()
    return c && /\p{L}/u.test(c) ? c : "#"
}

/** Buchstabe der Kontaktliste (Umlaute unter dem Grundbuchstaben, Rest „#“) */
export function letterOf(name) {
    const c = initial(name)
    if (c === "#") return "#"
    const base = c.normalize("NFD").charAt(0)
    return /[A-Z]/.test(base) ? base : "#"
}

/** Farbe des Avatars aus dem Namen (gleicher Name → gleiche Farbe) */
const AVATAR_COLORS = ["#4f99c3", "#5a8f6e", "#b0784d", "#8a6db5", "#b5566c", "#4f7c82", "#a08a3c", "#5e6fb5"]
export function avatarColor(name) {
    let h = 0
    for (const ch of String(name || "")) h = (h * 31 + ch.codePointAt(0)) >>> 0
    return AVATAR_COLORS[h % AVATAR_COLORS.length]
}
