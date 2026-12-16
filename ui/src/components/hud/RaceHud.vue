<template>
    <div class="container" v-if="visible">
        <div class="rh_box" :class="{ rh_done: state === 'done', rh_fail: state === 'stop' }">
            <div class="rh_title">{{ name }}</div>
            <div v-if="state === 'countdown'" class="rh_count">{{ countdown > 0 ? countdown : 'LOS!' }}</div>
            <template v-else>
                <div class="rh_time">{{ timeText }}</div>
                <div class="rh_line">
                    <span>Checkpoint <b>{{ cp }}/{{ total }}</b></span>
                    <span v-if="laps > 1"> · Runde <b>{{ lap }}/{{ laps }}</b></span>
                </div>
                <div v-if="note" class="rh_note">{{ note }}</div>
            </template>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/**
 * 13.12.2026 RACE: kleines Renn-HUD (Zeit, Checkpoint x/y, Runde). Die Zeit misst der Server; die Anzeige läuft hier
 * lokal weiter und wird bei jedem Checkpoint auf die Serverzeit gesetzt. Zähler nur solange sichtbar (100 ms).
 */
const fmt = (ms) => {
    const v = Math.max(0, Math.round(Number(ms) || 0))
    const m = Math.floor(v / 60000)
    const s = Math.floor((v % 60000) / 1000)
    const r = v % 1000
    return m + ':' + String(s).padStart(2, '0') + '.' + String(r).padStart(3, '0')
}

export default Components.register({
    name: "RaceHud",
    data() {
        return {
            visible: false,
            state: 'countdown',
            name: '',
            countdown: 0,
            countdownEnd: 0,
            cp: 0,
            total: 0,
            lap: 1,
            laps: 1,
            /* Date.now() beim Startsignal (lokal, nur Anzeige) */
            startedAt: 0,
            finalMs: null,
            now: 0,
            note: '',
            timer: null,
            hideTimer: null,
        }
    },
    computed: {
        timeText() {
            if (this.finalMs !== null) return fmt(this.finalMs)
            return fmt(this.startedAt ? this.now - this.startedAt : 0)
        },
    },
    methods: {
        clearTimers() {
            if (this.timer) clearInterval(this.timer)
            if (this.hideTimer) clearTimeout(this.hideTimer)
            this.timer = null
            this.hideTimer = null
        },
        run() {
            if (this.timer) clearInterval(this.timer)
            this.timer = setInterval(() => {
                this.now = Date.now()
                if (this.state === 'countdown' && this.countdownEnd) this.countdown = Math.max(0, Math.ceil((this.countdownEnd - this.now) / 1000))
            }, 100)
        },
        /** payload: { state: 'countdown'|'running'|'done'|'stop', name, seconds, cp, total, lap, laps, elapsed, ms, note } */
        setData(payload) {
            let d
            try {
                d = typeof payload === 'string' ? JSON.parse(payload) : (payload || {})
            } catch (e) {
                return
            }
            const state = String(d.state || '')
            if (d.name != null) this.name = String(d.name).slice(0, 48)
            if (d.total != null) this.total = Number(d.total) || 0
            if (d.laps != null) this.laps = Number(d.laps) || 1
            if (d.cp != null) this.cp = Number(d.cp) || 0
            if (d.lap != null) this.lap = Number(d.lap) || 1
            this.note = d.note ? String(d.note).slice(0, 120) : ''
            if (this.hideTimer) clearTimeout(this.hideTimer)
            this.hideTimer = null
            if (state === 'countdown') {
                this.state = 'countdown'
                this.finalMs = null
                this.startedAt = 0
                this.cp = 0
                this.lap = 1
                this.countdownEnd = Date.now() + (Number(d.seconds) || 0) * 1000
                this.countdown = Number(d.seconds) || 0
                this.visible = true
                this.run()
            } else if (state === 'running') {
                this.state = 'running'
                this.finalMs = null
                // Serverzeit seit dem Startsignal übernehmen (Abgleich bei jedem Checkpoint)
                this.startedAt = Date.now() - (Number(d.elapsed) || 0)
                this.visible = true
                this.run()
            } else if (state === 'done' || state === 'stop') {
                this.state = state
                if (state === 'done') this.finalMs = Number(d.ms) || 0
                else this.finalMs = this.startedAt ? Date.now() - this.startedAt : 0
                if (state === 'done') this.cp = this.total
                if (this.timer) clearInterval(this.timer)
                this.timer = null
                this.visible = true
                this.hideTimer = setTimeout(() => this.setInvisible(), 8000)
            }
        },
        setInvisible() {
            this.clearTimers()
            this.visible = false
            this.startedAt = 0
            this.finalMs = null
            this.note = ''
        },
    },
    beforeDestroy() {
        this.clearTimers()
    },
});
</script>

<style scoped>
.rh_box {
    position: fixed;
    right: 2vh;
    top: 30vh;
    z-index: 90;
    min-width: 17vh;
    padding: 1vh 1.5vh;
    background: rgba(0, 0, 0, 0.8);
    border: 2px solid rgba(79, 108, 130, 0.6);
    border-radius: 8px;
    text-align: center;
    color: #fff;
}
.rh_done {
    border-color: rgba(113, 189, 122, 0.8);
}
.rh_fail {
    border-color: rgba(189, 113, 113, 0.8);
}
.rh_title {
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.85);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    max-width: 22vh;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.rh_count {
    font-size: 4vh;
    font-weight: bold;
    color: #fec627;
}
.rh_time {
    font-size: 2.4vh;
    font-weight: bold;
    font-variant-numeric: tabular-nums;
}
.rh_line {
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.75);
}
.rh_note {
    font-size: 1vh;
    margin-top: 0.3vh;
    color: rgba(255, 255, 255, 0.85);
}
/* Design „Neu“: Glasfläche und Farben aus den Theme-Tokens */
body.theme-new .rh_box {
    background: rgba(var(--iv-surface-rgb), 0.86);
    border: 1px solid var(--iv-border-strong);
    border-radius: var(--iv-radius);
    box-shadow: var(--iv-shadow);
    backdrop-filter: var(--iv-blur);
    font-family: var(--iv-font);
}
body.theme-new .rh_done {
    border-color: var(--iv-success);
}
body.theme-new .rh_fail {
    border-color: var(--iv-danger);
}
body.theme-new .rh_count {
    color: var(--iv-accent-light);
}
body.theme-new .rh_title,
body.theme-new .rh_line {
    color: var(--iv-muted);
}
</style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)) -->
<style scoped src="../../style/theme/alt/racehud.css"></style>
