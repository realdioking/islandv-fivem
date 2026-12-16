/**
 * KLEIDUNGVARIANTEN 16.12.2026 (Betreiber: Kleidungsladen/Umkleide zeigen ein Kleidungsstück – Drawable – nur einmal;
 * erst ein Klick auf das Teil bzw. „Vorschau“ öffnet seine Texturen, und erst dort wird gekauft bzw. angezogen).
 * Gemeinsam für ClothShop.vue und ClothChange.vue: Gruppierung je Slot + Drawable und Auswahlzustand (Mixin).
 * Daten unverändert vom Server (id, clothName, price, component, drawable, texture, accessoire).
 */

export function groupKey(c) {
    return (c.accessoire ? "p" : "c") + c.component + ":" + c.drawable
}

/** Eindeutig je Variante (Umkleide-Daten haben keine id) */
export function variantKey(c) {
    return groupKey(c) + ":" + c.texture
}

function words(s) {
    return String(s || "").trim().split(/\s+/).filter(Boolean)
}

/** Gemeinsamer Wortanfang aller Namen („Hoodie schwarz“, „Hoodie rot“ → „Hoodie“) */
export function commonName(names) {
    if (names.length == 0) return ""
    let prefix = words(names[0])
    for (const n of names.slice(1)) {
        const w = words(n)
        let i = 0
        while (i < prefix.length && i < w.length && prefix[i].toLowerCase() == w[i].toLowerCase()) i++
        prefix = prefix.slice(0, i)
    }
    return prefix.join(" ").replace(/[\s\-–,:/]+$/, "")
}

/** Kleidung nach Slot + Drawable gruppieren; Reihenfolge = erstes Auftreten, Varianten nach Textur */
export function groupCloths(list) {
    const map = new Map()
    for (const c of list || []) {
        const k = groupKey(c)
        if (!map.has(k)) map.set(k, [])
        map.get(k).push(c)
    }
    return Array.from(map, ([key, items]) => {
        items = items.slice().sort((a, b) => a.texture - b.texture)
        const names = items.map((c) => c.clothName)
        let name = items.length > 1 ? commonName(names) : names[0]
        if (!name) name = String(names[0] || "").replace(/\s*\d+$/, "") || names[0]
        const labels = items.map((c) => {
            const rest = String(c.clothName || "").slice(name.length).replace(/^[\s\-–,:/]+/, "").trim()
            return !rest || /^\d+$/.test(rest) ? "Farbe " + (c.texture + 1) : rest
        })
        const prices = items.map((c) => Number(c.price) || 0)
        return { key, name, items, labels, minPrice: Math.min(...prices), maxPrice: Math.max(...prices) }
    })
}

/** Suche: Gruppenname oder ein Variantenname enthält den Text */
export function filterGroups(groups, search) {
    const q = String(search || "").trim().toLowerCase()
    if (!q) return groups
    return groups.filter((g) => g.name.toLowerCase().includes(q) || g.items.some((c) => String(c.clothName).toLowerCase().includes(q)))
}

/** Mixin: Auswahlzustand. Die Komponente stellt `previewCloth(cloth)` bereit. */
export const clothVariantsMixin = {
    data() {
        return { openGroup: null, activeKey: null }
    },
    methods: {
        toggleGroup: function (g) {
            if (this.openGroup == g.key) {
                this.openGroup = null
                return
            }
            this.openGroup = g.key
            // gewählte Variante behalten, wenn sie zur Gruppe gehört; sonst die erste zeigen
            const keep = g.items.find((c) => variantKey(c) == this.activeKey)
            this.chooseVariant(keep || g.items[0])
        },
        chooseVariant: function (c) {
            this.activeKey = variantKey(c)
            this.previewCloth(c)
        },
        activeOf: function (g) {
            return g.items.find((c) => variantKey(c) == this.activeKey) || g.items[0]
        },
        resetVariants: function () {
            this.openGroup = null
            this.activeKey = null
        },
    },
}
