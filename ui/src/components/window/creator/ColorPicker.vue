<template>
    <!--
        CREATORFARBE 16.12.2026 (Betreiber: „Farbauswahl im Character Creator besser“): gemeinsame Farbauswahl für
        Charakter-Editor (beide Designs). Statt zweier 64er-Raster bzw. Schieberegler 0–63: Umschalter Grund-/Zweitfarbe,
        große Vorschau mit Nummer und Schritt-Pfeilen, „wie Grundfarbe“, Raster mit 8 großen Feldern je Zeile.
        Farben kommen aus dem Spiel (GetPedHairRgbColor/GetPedMakeupRgbColor); bis dahin Graustufen.
    -->
    <div class="ivcp" :class="variant == 'old' ? 'ivcp-old' : 'ivcp-new'">
        <div v-if="labels.length > 1" class="ivcp-tabs">
            <button v-for="(t, k) in labels" :key="t" type="button" :class="{ on: active == k }" @click="active = k">
                <span class="ivcp-dot" :style="{ background: colors[values[k]] }"></span>{{ t }}
            </button>
        </div>
        <div class="ivcp-current">
            <button type="button" class="ivcp-step" title="Vorherige Farbe" @click="step(-1)"><i class="fas fa-chevron-left"></i></button>
            <span class="ivcp-big" :style="{ background: colors[current] }"></span>
            <span class="ivcp-name">{{ variant == 'old' ? 'Nr.' : labels[active] }} <b>{{ current + 1 }}</b><small> / {{ count }}</small></span>
            <button type="button" class="ivcp-step" title="Nächste Farbe" @click="step(1)"><i class="fas fa-chevron-right"></i></button>
            <button v-if="active > 0" type="button" class="ivcp-same" :disabled="values[active] == values[0]" @click="pick(values[0])">Wie {{ labels[0] }}</button>
        </div>
        <div class="ivcp-grid">
            <button v-for="i in count" :key="i" type="button" :class="{ on: current == i - 1, other: labels.length > 1 && values[active ? 0 : 1] == i - 1 }"
                :style="{ background: colors[i - 1] }" :title="labels[active] + ' ' + i" @click="pick(i - 1)"></button>
        </div>
    </div>
</template>

<script>
export default {
    name: "CreatorColorPicker",
    props: {
        /** CSS-Farben der Palette (Index = Spielfarbe) */
        colors: { type: Array, required: true },
        /** gewählte Indizes, [Grundfarbe] oder [Grundfarbe, Zweitfarbe] */
        values: { type: Array, required: true },
        labels: { type: Array, default: () => ["Farbe"] },
        variant: { type: String, default: "new" },
    },
    data() {
        return { active: 0 }
    },
    computed: {
        count: function () {
            return this.colors.length || 64
        },
        current: function () {
            return Number(this.values[this.active]) || 0
        },
    },
    methods: {
        pick: function (i) {
            this.$emit("pick", this.active, i)
        },
        step: function (d) {
            this.pick((this.current + d + this.count) % this.count)
        },
    },
}
</script>

<style scoped>
.ivcp { margin: 4px 0 10px; }
.ivcp-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.ivcp-tabs button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 6px 8px; font-size: 12px; cursor: pointer; border-radius: 6px; }
.ivcp-dot { width: 12px; height: 12px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.5); flex: none; }
.ivcp-current { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.ivcp-big { width: 34px; height: 34px; border-radius: 8px; border: 2px solid rgba(255, 255, 255, 0.85); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45); flex: none; }
.ivcp-name { flex: 1; font-size: 13px; }
.ivcp-name small { opacity: 0.6; }
.ivcp-step { width: 28px; height: 28px; border-radius: 6px; cursor: pointer; flex: none; }
.ivcp-same { font-size: 11px; padding: 5px 8px; border-radius: 6px; cursor: pointer; }
.ivcp-same:disabled { opacity: 0.4; cursor: default; }
.ivcp-grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px; }
.ivcp-grid button { aspect-ratio: 1; padding: 0; border: 1px solid rgba(0, 0, 0, 0.4); border-radius: 6px; cursor: pointer; transition: transform 0.08s; position: relative; }
.ivcp-grid button:hover { transform: scale(1.12); z-index: 1; }
.ivcp-grid button.on { outline: 3px solid #fff; outline-offset: 1px; transform: scale(1.12); z-index: 2; }
.ivcp-grid button.other::after { content: ""; position: absolute; right: 3px; bottom: 3px; width: 6px; height: 6px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6); }

/* Neues Design: Theme-Variablen */
.ivcp-new .ivcp-tabs button, .ivcp-new .ivcp-step, .ivcp-new .ivcp-same { background: var(--iv-surface-2); border: 1px solid var(--iv-border); color: var(--iv-text); }
.ivcp-new .ivcp-tabs button.on { background: var(--iv-accent); border-color: var(--iv-accent); color: #fff; }
.ivcp-new .ivcp-step:hover, .ivcp-new .ivcp-same:hover:not(:disabled) { border-color: var(--iv-accent); }
.ivcp-new .ivcp-name b { color: var(--iv-accent); }

/* Altes Design: Farben der Bestandsoberfläche (character.css) */
.ivcp-old { padding: 0 15px; color: #e8eaed; }
.ivcp-old .ivcp-tabs button, .ivcp-old .ivcp-step, .ivcp-old .ivcp-same { background: rgba(0, 0, 0, 0.25); border: 1px solid rgba(255, 255, 255, 0.12); color: #e8eaed; }
.ivcp-old .ivcp-tabs button.on { background: rgba(79, 108, 130, 0.9); border-color: rgba(162, 193, 216, 0.8); }
.ivcp-old .ivcp-step:hover, .ivcp-old .ivcp-same:hover:not(:disabled) { border-color: rgba(162, 193, 216, 0.8); }
.ivcp-old .ivcp-name b { color: #a2c1d8; }
.ivcp-old .ivcp-grid { grid-template-columns: repeat(8, 1fr); gap: 4px; }
.ivcp-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ivcp-old .ivcp-name { font-size: 1.15vh; }
.ivcp-old .ivcp-tabs button { font-size: 1.1vh; padding: 0.5vh; }
.ivcp-old .ivcp-big { width: 3vh; height: 3vh; }
.ivcp-old .ivcp-step { width: 2.6vh; height: 2.6vh; font-size: 1vh; }
.ivcp-old .ivcp-same { font-size: 1vh; padding: 0.4vh 0.6vh; }
</style>
<style scoped src="../../../style/theme/gen/components/window/creator/ColorPicker.css"></style>
