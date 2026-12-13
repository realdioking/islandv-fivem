<template>
    <div class="fh_box" v-if="speakers.length">
        <div v-for="s in speakers" :key="s.id" class="fh_row" :class="rowClass(s)" :style="rowStyle(s)">
            <span v-if="s.leader" class="fh_leader" title="Leitung (Rang 10+)">★</span>
            <span class="fh_name" :style="nameStyle(s)">{{ s.name }}</span>
            <span v-if="s.stay && s.talking" class="fh_stay">Dauerfunk</span>
        </div>
    </div>
</template>

<script>
import Components from "../components"
import { DEFAULT_TIMING, mergeSpeakers, nextChange, parsePayload, phaseOf } from "./funk-hud-logic"

/**
 * Phase 3 – Funk-HUD: wer im eigenen Kanal gerade funkt (Auswahl und Reihenfolge vom Server, voice/index.ts).
 * Betreiberwunsch 13.12.2026: Name in Fraktionsfarbe, Special-Duty mit Codename in Schwarz (heller Hintergrund);
 * nach PTT-Loslassen bzw. Ende des Dauerfunks grau, nach funk.hudReleaseHoldMs Ausblenden über funk.hudReleaseFadeMs.
 * Rand: Grün = sendet, Blau = Dauerfunk, Grau = hat aufgehört. Daten über voice_radio (nur bei Änderung).
 */
export default Components.register({
    name: "FunkHud",
    data() {
        return { speakers: [], timing: Object.assign({}, DEFAULT_TIMING), now: Date.now() }
    },
    methods: {
        phase: function (s) {
            return phaseOf(s, this.now, this.timing)
        },
        rowClass: function (s) {
            const p = this.phase(s)
            const cls = [s.special ? "fh_special" : ""]
            if (p === "talking") cls.push(s.stay ? "fh_permanent" : "fh_talking")
            else cls.push(p === "fading" ? "fh_released fh_fading" : "fh_released")
            return cls
        },
        rowStyle: function (s) {
            return this.phase(s) === "fading" ? { transitionDuration: this.timing.fade + "ms" } : {}
        },
        nameStyle: function (s) {
            if (!s.talking) return {}
            return { color: s.special ? "#000000" : s.color }
        },
        setSpeakers: function (json) {
            const d = parsePayload(json)
            this.timing = d.timing
            this.now = Date.now()
            this.speakers = mergeSpeakers(this.speakers, d.speakers, this.now, this.timing)
            this.schedule()
        },
        /** Nur ein Timer bis zum nächsten Phasenwechsel (grau → ausblenden → weg), kein Dauertakt */
        schedule: function () {
            clearTimeout(this.timer)
            const due = nextChange(this.speakers, this.now, this.timing)
            if (due === null) return
            this.timer = setTimeout(() => {
                this.now = Date.now()
                this.speakers = this.speakers.filter((s) => this.phase(s) !== "gone")
                this.schedule()
            }, due + 10)
        }
    },
    beforeDestroy: function () {
        clearTimeout(this.timer)
    }
});
</script>

<style scoped>
.fh_box { position: fixed; right: 1.5vh; top: 30vh; display: flex; flex-direction: column; gap: 0.4vh; pointer-events: none; }
.fh_row { display: flex; align-items: center; gap: 0.6vh; padding: 0.4vh 1vh; border-radius: 0.6vh; font-size: 1.4vh; color: #fff; background: rgba(0, 0, 0, 0.55); border-left: 0.4vh solid transparent; opacity: 1; transition: border-color 0.2s, color 0.2s, opacity 0.2s; }
.fh_name { font-weight: 600; text-shadow: 0 0 0.3vh rgba(0, 0, 0, 0.9); transition: color 0.2s; }
.fh_talking { border-left-color: #3ecf6e; }
.fh_permanent { border-left-color: #3e8bcf; }
.fh_released { border-left-color: #8a8a8a; }
.fh_released .fh_name { color: #8a8a8a; }
.fh_fading { opacity: 0; transition-property: opacity; transition-timing-function: ease-out; }
/* Special-Duty: Codename schwarz auf hellem Grund, damit er auf dem dunklen HUD lesbar bleibt */
.fh_special { background: rgba(235, 235, 235, 0.92); color: #000; }
.fh_special .fh_name { color: #000; text-shadow: 0 0 0.25vh rgba(255, 255, 255, 0.9); }
.fh_special.fh_released .fh_name { color: #6b6b6b; }
.fh_leader { color: #f2c94c; }
.fh_special .fh_leader { color: #a07800; }
.fh_stay { font-size: 1.1vh; opacity: 0.7; }
</style>
