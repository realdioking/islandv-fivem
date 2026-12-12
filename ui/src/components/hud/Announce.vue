<template>
    <div class="container">

    <div class="announce_bg" v-if="notes.length >= 1">
      <transition-group name="announce-list" tag="div" class="announce_list">
        <div
          v-for="n in notes.slice(0, 3)"
          :key="n.id"
          ref="cardRef"
          class="announce_card announce-item"
          :style="{
            background: announceBackground(n),
            '--an': hexToRgba(n.color || '#773f3f', 1),
            '--an-soft': hexToRgba(n.color || '#773f3f', 0.35)
          }"
        >
          <div class="announce_inner">
            <div class="announce_header">
              <i class="fas fa-bell announce_icon"></i>
              <span class="announce_sender">{{ n.sender }}</span>
            </div>
            <div class="announce_content">{{ n.text }}</div>
          </div>
          <!-- Fortschrittsbalken: untere Kante, von rechts nach links -->
          <div class="announce_progress_track">
            <div
              class="announce_progress_fill"
              :style="{
                width: timePercent(n) + '%',
                background: progressBarColor(n)
              }"
            ></div>
          </div>
        </div>
      </transition-group>
    </div>

    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "Announce",
        props: {
            preview: { type: Boolean, default: false }
        },
        data() {
            return {
                notes: [{
                    id: 0,
                    sender: "OOC",
                    text: "Beispiel-Ankündigung zum Design testen",
                    time: 10000,
                    initialTime: 10000,
                    color: "#773f3f"
                }],
                timer: null,
                nextId: 1,
                cardSizes: {}
            }
        },
        methods: {
            updateCardSizes() {
                const refs = this.$refs.cardRef
                const list = this.notes.slice(0, 3)
                if (!refs || !list.length) return
                const els = Array.isArray(refs) ? refs : [refs]
                els.forEach((el, i) => {
                    if (el && list[i]) {
                        const rect = el.getBoundingClientRect()
                        const style = window.getComputedStyle(el)
                        const r = parseFloat(style.borderRadius) || 4
                        const next = { w: rect.width, h: rect.height, r }
                        const prev = this.cardSizes[list[i].id]
                        if (!prev || prev.w !== next.w || prev.h !== next.h || prev.r !== next.r) {
                            this.$set(this.cardSizes, list[i].id, next)
                        }
                    }
                })
            },
            announceBackground(n) {
                return this.hexToRgba(n.color || '#773f3f', 0.78)
            },
            progressBarColor(hexOrN) {
                const hex = typeof hexOrN === 'string' ? hexOrN : (hexOrN.color || '#773f3f')
                return this.hexToRgbaVivid(hex)
            },
            hexToRgbaVivid(hex) {
                if (!hex) return 'rgba(255, 120, 120, 0.95)'
                hex = hex.replace('#', '')
                const r = Math.min(255, parseInt(hex.substring(0, 2), 16) + 60)
                const g = Math.min(255, parseInt(hex.substring(2, 4), 16) + 60)
                const b = Math.min(255, parseInt(hex.substring(4, 6), 16) + 60)
                return `rgba(${r}, ${g}, ${b}, 0.95)`
            },
            timePercent(n) {
                const t = n.time || 0
                const max = n.initialTime || 10000
                return Math.min(100, Math.max(0, (t / max) * 100))
            },
            hexToRgba(hex, alpha = 1) {
        if (!hex) return "rgba(119,63,63," + alpha + ")";

        hex = hex.replace("#", "");

        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);

        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    },
            time: function () {
                const interval = 250  // Backend: time in Sekunden → *1000 = ms; Abzug alle 250ms
                if (this.timer != null && this.notes.length !== 0) {
                    for (var i = this.notes.length - 1; i >= 0; i--) {
                        this.notes[i].time -= interval
                        if (this.notes[i].time <= 0) {
                            this.notes.splice(i, 1)
                        }
                    }
                }
            },
            addNotification: function (data) {
            let msg = JSON.parse(data)

            if (!msg.color) {
                msg.color = "rgba(119, 63, 63, 0.8)"
            }

            // Assign unique ID for Vue transition-group
            msg.id = this.nextId++
            msg.initialTime = msg.time != null ? msg.time : 10000

            // Show newest announce immediately (otherwise it can be stuck behind an older 20s announce)
            this.notes.unshift(msg)
            }
        },
        mounted: function () {
            if (!this.preview) this.notes = []
            this.timer = setInterval(this.time, 250)
            this.$nextTick(() => this.updateCardSizes())
            if (typeof window !== "undefined") window.addEventListener("resize", this.updateCardSizes)
        },
        beforeDestroy() {
            clearInterval(this.timer)
            if (typeof window !== "undefined") window.removeEventListener("resize", this.updateCardSizes)
        },
    })
</script>

<style scoped src="../../style/announce.css"></style>
<style scoped src="../../style/theme/windows/announce.css"></style>