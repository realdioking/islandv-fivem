<template>
    <div class="fh_box" v-if="shown.length">
        <div v-for="s in shown" :key="s.id" class="fh_row" :class="rowClass(s)">
            <span v-if="s.leader" class="fh_leader" title="Leitung (Rang 10+)">★</span>
            <span class="fh_name">{{ s.name }}</span>
            <span v-if="s.stay && s.talking" class="fh_stay">Dauerfunk</span>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/**
 * Phase 3 – Funk-HUD: wer im eigenen Fraktionskanal gerade funkt (Server voice/index.ts, höchstens 5).
 * Grün = sendet, Blau = Dauerfunk (bleibt dauerhaft), Grau = hat losgelassen (verschwindet nach RELEASE_MS).
 * Daten kommen über voice_radio (nur bei Änderung, höchstens 1× pro Sekunde).
 */
const MAX = 5
const RELEASE_MS = 3000

export default Components.register({
    name: "FunkHud",
    data() {
        return { speakers: [] }
    },
    computed: {
        shown: function () {
            return this.speakers.slice(0, MAX)
        }
    },
    methods: {
        rowClass: function (s) {
            if (!s.talking) return "fh_released"
            return s.stay ? "fh_permanent" : "fh_talking"
        },
        setSpeakers: function (json) {
            let list = []
            try {
                const d = typeof json === "string" ? JSON.parse(json) : json
                if (Array.isArray(d)) list = d
            } catch (e) {
                list = []
            }
            const now = Date.now()
            const ids = new Set(list.map((s) => s.id))
            const next = []
            for (const s of list) next.push({ id: s.id, name: String(s.name || ""), leader: !!s.leader, stay: !!s.stay, talking: true, releasedAt: 0 })
            // Wer losgelassen hat, bleibt kurz grau stehen
            for (const old of this.speakers) {
                if (ids.has(old.id)) continue
                const releasedAt = old.talking ? now : old.releasedAt
                if (now - releasedAt < RELEASE_MS) next.push(Object.assign({}, old, { talking: false, releasedAt: releasedAt }))
            }
            this.speakers = next
            if (next.some((s) => !s.talking)) {
                clearTimeout(this.timer)
                this.timer = setTimeout(() => this.setSpeakers(JSON.stringify(this.speakers.filter((s) => s.talking))), RELEASE_MS + 50)
            }
        }
    },
    beforeDestroy: function () {
        clearTimeout(this.timer)
    }
});
</script>

<style scoped>
.fh_box { position: fixed; right: 1.5vh; top: 30vh; display: flex; flex-direction: column; gap: 0.4vh; pointer-events: none; }
.fh_row { display: flex; align-items: center; gap: 0.6vh; padding: 0.4vh 1vh; border-radius: 0.6vh; font-size: 1.4vh; color: #fff; background: rgba(0, 0, 0, 0.55); border-left: 0.4vh solid transparent; transition: border-color 0.2s, opacity 0.4s; }
.fh_talking { border-left-color: #3ecf6e; }
.fh_permanent { border-left-color: #3e8bcf; }
.fh_released { border-left-color: #8a8a8a; opacity: 0.6; }
.fh_leader { color: #f2c94c; }
.fh_stay { font-size: 1.1vh; opacity: 0.7; }
</style>
