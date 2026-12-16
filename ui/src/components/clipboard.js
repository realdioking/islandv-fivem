/**
 * Zwischenablage für NUI-Fenster (16.12.2026, aus TestChecklist.vue herausgelöst, auch für PersonalID.vue).
 * Reihenfolge: navigator.clipboard (im NUI oft ohne Fokus abgelehnt), sonst execCommand('copy') über ein
 * unsichtbares Textfeld. Liefert ein Promise mit true (kopiert) oder false (nicht möglich).
 */
function legacyCopy(text) {
    let ok = false
    const ta = document.createElement("textarea")
    ta.value = text
    ta.setAttribute("readonly", "")
    ta.style.position = "fixed"
    ta.style.left = "-9999px"
    document.body.appendChild(ta)
    ta.select()
    try {
        ok = document.execCommand("copy")
    } catch (e) {
        ok = false
    }
    document.body.removeChild(ta)
    return ok
}

export function copyText(text) {
    if (!text) return Promise.resolve(false)
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text))
    }
    return Promise.resolve(legacyCopy(text))
}
