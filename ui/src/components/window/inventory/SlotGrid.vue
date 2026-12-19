<template>
    <!-- SLOTINV Phase 3 (15.12.2026): Raster eines Behälters. Ziehen/Ablegen steuert Inventory.vue (über Panels hinweg). -->
    <div class="slot_grid" :class="{ slot_grid_readonly: readOnly }">
        <div class="slot_head">
            <span v-if="layout.list" class="slot_head_count">{{ layout.stacks.length }} Gegenstände</span>
            <span v-else class="slot_head_count" :class="{ slot_head_full: used >= layout.limit }">{{ used }} / {{ layout.limit }} Plätze</span>
            <span v-if="overflow > 0" class="slot_head_overflow">{{ overflow }} Überlauf</span>
        </div>
        <div class="slot_cells">
            <div v-for="cell in cells" :key="cell.slot" class="slot_cell"
                :class="{ slot_cell_quick: cell.quick, slot_cell_overflow: cell.overflow, slot_cell_filled: !!cell.stack, slot_cell_target: isTarget(cell.slot), slot_cell_source: isSource(cell.slot) }"
                :title="cell.title" :data-panel="panel" :data-slot="cell.slot"
                @mouseenter="$emit('cell-hover', panel, cell.slot)"
                @mouseleave="$emit('cell-leave', panel, cell.slot)"
                @mousedown.left="cell.stack && $emit('cell-down', cellPayload(cell), $event)"
                @dblclick="cell.stack && $emit('cell-use', cellPayload(cell))"
                @contextmenu.prevent="cell.stack && $emit('cell-menu', cellPayload(cell), $event)">
                <span v-if="cell.quick" class="slot_key">{{ cell.key }}</span>
                <img v-if="cell.item" class="slot_img" :src="iconPath(cell.item.image, cell.stack.itemId)" :data-fallback="svgPath(cell.item.image, cell.stack.itemId)" draggable="false" @error="iconError">
                <span v-else-if="cell.stack" class="slot_unknown">?</span>
                <!-- WAFFEN2 19.12.2026: Beamtensiegel auf Beamtenwaffen/-munition (unabhängig von der Icon-Quelle) -->
                <img v-if="cell.item && isOfficer(cell.item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                <span v-if="cell.stack && cell.stack.amount > 1" class="slot_amount">{{ cell.stack.amount }}</span>
            </div>
        </div>
    </div>
</template>

<script>
    import { isOfficerItem, itemIconPath, itemSvgPath } from './item-icon.js'
    /** Tastenbeschriftung der Schnelltasten-Slots (HOTROW 17.12.2026: Slot 5 = „.“, 6 = „,“, 7 = „-“ – Reihe 2) */
    export const QUICK_KEYS = ['.', ',', '-']

    /**
     * Zellen aus der Server-Anordnung: Slots 0 … limit−1 plus Überlauf-Slots dahinter. Itemdaten (Bild, Name, Gewicht)
     * aus der bisherigen Item-Liste des Behälters; Beweismittel 375 liegen je Stück in einem Slot – das k-te 375-Feld
     * bekommt den k-ten Beweistext der Liste (gleiche Reihenfolge wie view.ts).
     */
    export function buildCells(layout, items) {
        const byId = {}
        const evidence = []
        for (const it of items || []) {
            if (it.id === 375) evidence.push(it)
            if (!byId[it.id]) byId[it.id] = it
        }
        const stacks = {}
        let last = layout.limit - 1
        for (const [slot, itemId, amount] of layout.stacks) {
            stacks[slot] = { itemId, amount }
            if (slot > last) last = slot
        }
        const cells = []
        let ev = 0
        for (let slot = 0; slot <= last; slot++) {
            const stack = stacks[slot] || null
            let item = stack ? byId[stack.itemId] || null : null
            if (stack && stack.itemId === 375 && evidence.length) item = evidence[Math.min(ev++, evidence.length - 1)]
            // HOTROW 17.12.2026: Schnelltasten ab layout.quickFrom (Tasche: Slot 4 = Reihe 2); ältere Daten ohne quickFrom = 0
            const qFrom = layout.quickFrom || 0
            const quick = slot >= qFrom && slot < qFrom + (layout.quick || 0)
            let title = null
            if (stack && item) {
                title = item.name + ' – ' + stack.amount + 'x, ' + (item.weight * stack.amount).toFixed(2) + ' kg'
                if (stack.itemId === 375) title += '\n' + (item.ammoEvidence || 'Keine Beweisdaten.')
            }
            if (quick) title = (title ? title + '\n' : '') + 'Schnelltaste „' + QUICK_KEYS[slot - qFrom] + '“'
            if (slot >= layout.limit && !layout.list) title = (title ? title + '\n' : '') + 'Überlauf – kein Platz mehr'
            cells.push({ slot, stack, item, quick, key: quick ? QUICK_KEYS[slot - qFrom] : '', overflow: slot >= layout.limit && !layout.list, title })
        }
        return cells
    }

    export default {
        name: 'SlotGrid',
        props: {
            layout: { type: Object, required: true },
            items: { type: Array, default: () => [] },
            /** Panel-Nummer wie hoverInventory (0 Tasche, 1 Rucksack, 2 Kofferraum …) */
            panel: { type: Number, required: true },
            readOnly: { type: Boolean, default: false },
            /** laufendes Ziehen: { panel, slot } der Quelle bzw. des Ziels (Hervorhebung) */
            source: { type: Object, default: null },
            target: { type: Object, default: null },
        },
        computed: {
            cells: function () {
                return buildCells(this.layout, this.items)
            },
            used: function () {
                return this.layout.stacks.filter((s) => s[0] < this.layout.limit).length
            },
            overflow: function () {
                return this.layout.stacks.filter((s) => s[0] >= this.layout.limit).length
            },
        },
        methods: {
            iconPath: function (img, id) {
                return itemIconPath(img, id)
            },
            svgPath: function (img, id) {
                return itemSvgPath(img, id)
            },
            isOfficer: function (item) {
                return isOfficerItem(item)
            },
            /** Fehlt die SVG, das PNG-Original zeigen; fehlt auch das, ein leeres Feld statt eines kaputten Bildes */
            iconError: function (e) {
                var el = e.target
                // WAFFEN2: Spielbild (nui-img) nicht ladbar → eigenes SVG
                if (/^https:\/\/nui-img\//.test(el.src) && el.dataset.fallback) el.src = el.dataset.fallback
                else if (/\.svg$/i.test(el.src)) el.src = el.src.replace(/\.svg$/i, '.png')
                else if (!/blank\.(png|svg)$/i.test(el.src)) el.src = 'icons/items/blank.svg'
            },
            cellPayload: function (cell) {
                return { panel: this.panel, slot: cell.slot, itemId: cell.stack.itemId, amount: cell.stack.amount, item: cell.item }
            },
            isTarget: function (slot) {
                return !!this.target && this.target.panel === this.panel && this.target.slot === slot
            },
            isSource: function (slot) {
                return !!this.source && this.source.panel === this.panel && this.source.slot === slot
            },
        },
    }
</script>

<style scoped src="../../../style/inventory_slots.css"></style>
<style scoped src="../../../style/theme/gen/inventory_slots.css"></style>
<style scoped src="../../../style/theme/windows/inventory_slots.css"></style>
