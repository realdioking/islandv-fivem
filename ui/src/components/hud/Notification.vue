<template>
    <div class="container">
        <div class="notification_pos">
            <div class="notification_card" :class="'nt_' + tone(note.color)" v-for="note in notes" :key="note.id" ref="cardRef">
                <div class="notification_inner">
                    <!-- Design Neu: Symbol je Grundton (gut/schlecht/neutral) -->
                    <span v-if="$theme.areas.notify === 'new'" class="nt_icon"><i :class="toneIcon(note.color)"></i></span>
                    <div class="notification_header" :style="{ color: note.color }">
                        <span class="notification_header_text">{{ note.header }}</span>
                    </div>
                    <div class="notification_body">
                        <div class="notification_content">{{ note.text }}</div>
                    </div>
                </div>
                <!-- Fortschrittsbalken: untere Kante, von rechts nach links -->
                <div class="notification_progress_track">
                    <div
                        class="notification_progress_fill"
                        :style="{
                            width: timePercent(note) + '%',
                            background: progressBarColor(note)
                        }"
                    ></div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "Notification",
        props: {
            preview: { type: Boolean, default: false }
        },
        data() {
            return {
                notes: [{
                    id: 0,
                    color: "#28a745",
                    header: "OOC",
                    text: "Beispiel-Benachrichtigung zum Design testen",
                    time: 10000,
                    initialTime: 10000
                }],
                timer: null,
                nextId: 1,
                cardSizes: {}
            }
        },
        methods: {
            updateCardSizes() {
                const refs = this.$refs.cardRef
                if (!refs || !this.notes.length) return
                const els = Array.isArray(refs) ? refs : [refs]
                els.forEach((el, i) => {
                    if (el && this.notes[i]) {
                        const rect = el.getBoundingClientRect()
                        const style = window.getComputedStyle(el)
                        const r = parseFloat(style.borderRadius) || 4
                        const next = { w: rect.width, h: rect.height, r }
                        const prev = this.cardSizes[this.notes[i].id]
                        if (!prev || prev.w !== next.w || prev.h !== next.h || prev.r !== next.r) {
                            this.$set(this.cardSizes, this.notes[i].id, next)
                        }
                    }
                })
            },
            /** Grundton für das neue Design: gut = grün, schlecht = rot, sonst neutral (Alt nutzt weiter note.color) */
            // Neutral = gelb (Betreiberwunsch 12.12.2026)
            tone(color) {
                const c = String(color || "").trim().toLowerCase()
                if (c === "green" || c === "#28a745") return "good"
                if (c === "red") return "bad"
                return "info"
            },
            toneIcon(color) {
                const t = this.tone(color)
                return t === "good" ? "fas fa-check" : t === "bad" ? "fas fa-times" : "fas fa-info"
            },
            progressBarColor(note) {
                const hex = note.color || '#28a745'
                return this.hexToRgbaVivid(hex)
            },
            hexToRgbaVivid(hex) {
                if (!hex) return 'rgba(80, 200, 120, 0.95)'
                const str = String(hex).trim()
                if (/^#[0-9A-Fa-f]{6}$/.test(str)) {
                    const h = str.slice(1)
                    const r = Math.min(255, parseInt(h.substring(0, 2), 16) + 50)
                    const g = Math.min(255, parseInt(h.substring(2, 4), 16) + 50)
                    const b = Math.min(255, parseInt(h.substring(4, 6), 16) + 50)
                    return `rgba(${r}, ${g}, ${b}, 0.95)`
                }
                const named = { green: 'rgba(80, 220, 120, 0.95)', red: 'rgba(255, 100, 100, 0.95)', yellow: 'rgba(255, 220, 100, 0.95)', blue: 'rgba(100, 180, 255, 0.95)', orange: 'rgba(255, 160, 80, 0.95)', purple: 'rgba(200, 120, 255, 0.95)', brown: 'rgba(200, 140, 100, 0.95)' }
                return named[str.toLowerCase()] || 'rgba(80, 200, 120, 0.95)'
            },
            timePercent(note) {
                const t = Number(note.time) || 0
                const max = Number(note.initialTime) || 10000
                if (max <= 0) return 100
                return Math.min(100, Math.max(0, (t / max) * 100))
            },
            time: function () {
                const interval = 100  // Backend: time in Sekunden → *1000 = ms; Abzug alle 100ms
                if (this.timer != null) {
                    for (var i = this.notes.length - 1; i >= 0; i--) {
                        this.notes[i].time -= interval
                        if (this.notes[i].time <= 0) {
                            this.notes.splice(i, 1)
                        }
                    }
                }
            },
            addNotification: function (data) {
                // Audit 12.12.2026: ungültiges JSON nicht werfen lassen – reinen Text als Inhalt übernehmen
                let note = data
                if (typeof data === 'string') {
                    try { note = JSON.parse(data) } catch (e) { note = null }
                    if (!note || typeof note !== 'object') note = { color: 'white', header: '', text: data, time: 5000 }
                }
                if (!note || typeof note !== 'object') return
                note.id = this.nextId++
                const timeMs = typeof note.time === 'number' ? note.time : (parseInt(note.time, 10) || 10) * 1000
                note.time = timeMs
                note.initialTime = timeMs
                this.notes.push(note)
            }
        },
        mounted: function () {
            if (!this.preview) this.notes = []
            this.timer = setInterval(this.time, 100)  // 100 ms = Abzug pro Tick, damit time in ms = echte Dauer
            this.$nextTick(() => this.updateCardSizes())
            if (typeof window !== "undefined") window.addEventListener("resize", this.updateCardSizes)
        },
        beforeDestroy() {
            clearInterval(this.timer) // Audit 12.12.2026
            this.timer = null
            if (typeof window !== "undefined") window.removeEventListener("resize", this.updateCardSizes)
        }
    })
</script>

<style scoped src="../../style/notification.css"></style>
<style scoped src="../../style/theme/gen/notification.css"></style>
<style scoped src="../../style/theme/windows/notification.css"></style>