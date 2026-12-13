/**
 * Funk-HUD-Logik (13.12.2026), getrennt von FunkHud.vue, damit sie ohne Vue testbar ist (tests/client/funk-hud.test.ts).
 *
 * Der Server (src/server/voice/index.ts) liefert die fertige Auswahl: höchstens funk.hudMaxNames Sprecher, Sendende vor
 * Ausblendenden, sonst nach Sprechzeit sortiert, Special-Duty bereits mit Codename. Die UI ergänzt nur die Zeitpunkte:
 * Wer aufgehört hat (talking: false), steht HOLD ms grau und blendet dann in FADE ms aus.
 */
export const DEFAULT_TIMING = { hold: 1500, fade: 600 }
/** Obergrenze der Einstellung funk.hudMaxNames – Schutz gegen übergroße Listen */
export const HARD_MAX = 10

const COLOR_RE = /^#[0-9a-fA-F]{6}$/

export function safeColor(c) {
    return typeof c === "string" && COLOR_RE.test(c) ? c : "#ffffff"
}

const ms = (v, fb, max) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : fb
}

/** voice_radio-Nutzlast (Objekt { speakers, hud } oder – Altform – nur die Sprecherliste) lesen */
export function parsePayload(json) {
    let d
    try {
        d = typeof json === "string" ? JSON.parse(json) : json
    } catch (e) {
        d = null
    }
    const list = Array.isArray(d) ? d : d && Array.isArray(d.speakers) ? d.speakers : []
    const hud = d && !Array.isArray(d) && d.hud ? d.hud : {}
    return {
        speakers: list.slice(0, HARD_MAX).filter((s) => s && Number.isInteger(Number(s.id))).map((s) => ({
            id: Number(s.id),
            name: String(s.name || ""),
            leader: !!s.leader,
            stay: !!s.stay,
            // Altform ohne Feld „talking“: alle Gelisteten senden
            talking: s.talking === undefined ? true : !!s.talking,
            color: safeColor(s.color),
            special: !!s.special,
        })),
        timing: { hold: ms(hud.hold, DEFAULT_TIMING.hold, 10000), fade: ms(hud.fade, DEFAULT_TIMING.fade, 5000) },
    }
}

/**
 * Neue Serverliste mit dem bisherigen Stand zusammenführen: Reihenfolge und Auswahl vom Server; releasedAt bleibt vom
 * ersten Moment des Aufhörens erhalten (spätere Pakete verlängern das Ausblenden nicht). Abgelaufene fallen heraus.
 */
export function mergeSpeakers(prev, list, now, timing) {
    const old = new Map(prev.map((s) => [s.id, s]))
    const out = []
    for (const s of list) {
        if (s.talking) {
            out.push(Object.assign({}, s, { releasedAt: 0 }))
            continue
        }
        const before = old.get(s.id)
        const releasedAt = before && !before.talking && before.releasedAt > 0 ? before.releasedAt : now
        if (now - releasedAt >= timing.hold + timing.fade) continue
        out.push(Object.assign({}, s, { releasedAt: releasedAt }))
    }
    return out
}

/** Anzeigephase: talking | released (grau) | fading (blendet aus) | gone */
export function phaseOf(s, now, timing) {
    if (s.talking) return "talking"
    const age = now - s.releasedAt
    if (age < timing.hold) return "released"
    if (age < timing.hold + timing.fade) return "fading"
    return "gone"
}

/** Millisekunden bis zum nächsten Phasenwechsel (null = keiner ansteht) */
export function nextChange(list, now, timing) {
    let next = null
    for (const s of list) {
        if (s.talking) continue
        const age = now - s.releasedAt
        const due = age < timing.hold ? timing.hold - age : timing.hold + timing.fade - age
        if (due > 0 && (next === null || due < next)) next = due
    }
    return next
}
