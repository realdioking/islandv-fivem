/**
 * ICONS-v2 (15.12.2026, Betreiberfreigabe): einziger Ort, der Tablet-App-Symbole auf Dateien abbildet.
 * Symbole liegen als eigene SVGs unter ui/public/icons/v2/laptop/<Basisname>.svg (docs/specs/ICONS-v2.md,
 * erzeugt mit scripts/gen-icons-v2.mjs). Maßgeblich ist der Basisname; eine Endung (.png/.svg …) aus Server-Daten
 * oder älteren Stellen wird ignoriert, damit alte Namen wie „akten.png“ weiter auf das neue SVG zeigen.
 * Nur Zeichen [A-Za-z0-9_-] im Basisnamen (Server-Daten landen in einem Pfad) – sonst Ersatzsymbol.
 */
export const LAPTOP_ICON_DIR = "icons/v2/laptop/"
export const LAPTOP_ICON_DEFAULT = "darknet"

export function laptopIcon(name) {
    const base = String(name ?? "").replace(/\.(png|svg|jpe?g|webp)$/i, "")
    return LAPTOP_ICON_DIR + (/^[A-Za-z0-9_-]+$/.test(base) ? base : LAPTOP_ICON_DEFAULT) + ".svg"
}

/** Ersatzsymbol, wenn ein Bild nicht geladen werden kann (Laptop.vue iconFallback) */
export const LAPTOP_ICON_FALLBACK = laptopIcon(LAPTOP_ICON_DEFAULT)
