<template>
    <!-- ISLAND2 15.12.2026: Inhalt der Dynamic Island – gemeinsam für das eingesteckte Handy (hud/PhoneIsland.vue) und die
         Island im geöffneten Handy (window/Smartphone.vue), damit beide gleich aussehen und nichts doppelt gepflegt wird -->
    <div class="pic_row">
        <template v-if="mode == 'ringing'">
            <i class="fas fa-phone-alt pic_icon pic_green pic_shake"></i>
            <div ref="box" class="pic_marquee"><span ref="txt" :class="{ pic_run: run }" :style="runStyle">{{ shown.title }}</span></div>
            <span class="pic_hint">J / N</span>
        </template>
        <template v-else-if="mode == 'call'">
            <i class="fas fa-phone-alt pic_icon pic_green"></i>
            <div ref="box" class="pic_marquee"><span ref="txt" :class="{ pic_run: run }" :style="runStyle">{{ shown.title }}</span></div>
            <span class="pic_timer">{{ shown.timer }}</span>
        </template>
        <template v-else-if="mode == 'message'">
            <i class="fas fa-comment pic_icon pic_blue"></i>
            <div ref="box" class="pic_marquee">
                <span ref="txt" :key="msgKey" :class="{ pic_run: run }" :style="runStyle"><b>{{ shown.title }}:</b> {{ shown.text }}</span>
            </div>
        </template>
    </div>
</template>

<script>
/**
 * ISLAND2 15.12.2026 (Betreiberwunsch „wenn ein text nicht rein passt soll sie durch den island durch sliden von rechts
 * nach links“): Lauftext nur, wenn der Text tatsächlich breiter ist als die Island. Gemessen wird nur, wenn sich der Text
 * ändert oder die Island ihre Breite ändert (ResizeObserver; jeweils 0,45 s danach, wenn das Aufklappen fertig ist) – kein Tick, die Bewegung ist eine reine CSS-Animation.
 * Dauer abhängig von der Textlänge (gleichmäßige Geschwindigkeit).
 */
const SETTLE_MS = 450
const PX_PER_SECOND_FACTOR = 3.2 // Dauer = (Text + Island) / Island × Faktor Sekunden

export default {
    name: "IslandContent",
    props: {
        mode: { type: String, default: "idle" },
        shown: { type: Object, default: () => ({}) },
        msgKey: { type: Number, default: 0 },
    },
    data() {
        return { run: false, duration: 8 }
    },
    computed: {
        /** nur der Text in der Island (die Uhr des Anrufs läuft daneben und löst keine Messung aus) */
        text() {
            return this.mode + "|" + (this.shown.title || "") + "|" + (this.shown.text || "") + "|" + this.msgKey
        },
        runStyle() {
            return this.run ? { animationDuration: this.duration + "s" } : null
        },
    },
    watch: {
        text: { handler: "remeasure", immediate: true },
    },
    methods: {
        remeasure() {
            this.run = false
            clearTimeout(this.settleTimer)
            // erst messen, wenn die Island ihre Breite erreicht hat (Breitenübergang 0,35–0,4 s) – sonst falsche Dauer
            this.settleTimer = setTimeout(this.measure, SETTLE_MS)
        },
        cleanup() {
            clearTimeout(this.settleTimer)
            if (this.resizeObserver) this.resizeObserver.disconnect()
            this.resizeObserver = null
        },
        measure() {
            const box = this.$refs.box
            const txt = this.$refs.txt
            if (!box || !txt || this.run || box.clientWidth < 10) return
            const overflow = txt.scrollWidth > box.clientWidth + 1
            if (overflow) this.duration = Math.max(5, Math.round(((txt.scrollWidth + box.clientWidth) / Math.max(1, box.clientWidth)) * PX_PER_SECOND_FACTOR))
            this.run = overflow
        },
    },
    mounted() {
        // Breite der Island ändert sich (Aufklappen, Design-Wechsel, Auflösung) → neu messen; keine Abfrage im Takt
        if (typeof ResizeObserver === "function") {
            this.resizeObserver = new ResizeObserver(() => this.remeasure())
            this.resizeObserver.observe(this.$el)
        }
    },
    // Vue 2 ruft beforeDestroy, Vue 3 beforeUnmount (ADR-039) – Aufräumen ist wiederholbar
    beforeDestroy() {
        this.cleanup()
    },
    beforeUnmount() {
        this.cleanup()
    },
}
</script>

<style scoped>
.pic_row { display: flex; align-items: center; gap: 0.6vh; width: 100%; min-width: 0; height: 100%; }
.pic_icon { font-size: 1.1vh; flex-shrink: 0; }
.pic_green { color: #3ddc84; }
.pic_blue { color: #8ab4f8; }
.pic_hint { flex-shrink: 0; font-size: 0.95vh; padding: 0.1vh 0.5vh; border-radius: 0.6vh; background: #188038; color: #fff; }
.pic_timer { flex-shrink: 0; font-variant-numeric: tabular-nums; color: #3ddc84; }
.pic_marquee { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; }
.pic_marquee span { display: inline-block; }
/* von rechts nach links durch die Island, danach von vorn */
.pic_run { padding-left: 100%; animation: pic_scroll 8s linear infinite; }
.pic_shake { animation: pic_ring 0.8s ease-in-out infinite; }
@keyframes pic_scroll {
    from { transform: translateX(0); }
    to { transform: translateX(-100%); }
}
@keyframes pic_ring {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(-15deg); }
    75% { transform: rotate(15deg); }
}
</style>
