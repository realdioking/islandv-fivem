<template>
    <div v-if="notice" class="un_box" :class="'un_' + notice.kind">
        <i class="un_icon fas" :class="icon"></i>
        <div class="un_text">
            <div class="un_title">{{ notice.title }}<span v-if="clock" class="un_time"> {{ clock }}</span></div>
            <div v-if="notice.detail" class="un_detail">{{ notice.detail }}</div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/**
 * UPDATEHUD 16.12.2026 – Update-Hinweis des Testservers oben in der Mitte (Server devtools/update-notice.ts liest den
 * Zustand des VPS-Updaters, Client modules/update-notice.ts reicht ihn weiter). Auf dem Live-Server kommt nie etwas an.
 * Zustände: available (blau), building (gelb, mit Laufzeit), ready (grün – „bitte neustarten“), failed (rot).
 * UPDATERESTART 16.12.2026: bei geplantem automatischem Neustart (restartAt) zählt „Neustart in m:ss“ herunter.
 * Ein Sekundentakt läuft nur, solange eine Zeit angezeigt wird (Laufzeit beim Installieren oder Countdown).
 */
const ICONS = { available: "fa-cloud-download-alt", building: "fa-cog fa-spin", ready: "fa-redo-alt", failed: "fa-exclamation-triangle" }

export default Components.register({
    name: "UpdateNotice",
    props: {
        /** nur Design-Vorschau (DesignPreview.vue): Beispiel „wird installiert“ */
        preview: { type: Boolean, default: false }
    },
    data() {
        return {
            notice: null,
            now: Math.floor(Date.now() / 1000),
            timer: null
        }
    },
    computed: {
        icon() {
            return this.notice ? ICONS[this.notice.kind] || "fa-info-circle" : ""
        },
        /** building: verstrichene Zeit; ready mit restartAt: Restzeit bis zum Neustart */
        clock() {
            const n = this.notice
            if (!n) return ""
            let s = -1
            if (n.kind === "building" && n.since) s = this.now - n.since
            else if (n.kind === "ready" && n.restartAt) s = n.restartAt - this.now
            if (s < 0) return n.kind === "ready" && n.restartAt ? "0:00" : ""
            return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
        }
    },
    methods: {
        /** payload: JSON { kind, title, detail, since } oder null */
        setData(payload) {
            let n
            try {
                n = typeof payload === "string" ? JSON.parse(payload) : payload
            } catch (e) {
                n = null
            }
            this.notice = n && typeof n.title === "string" && ICONS[n.kind] ? { kind: n.kind, title: n.title, detail: String(n.detail || ""), since: Number(n.since) || 0, restartAt: Number(n.restartAt) || 0 } : null
            this.syncTimer()
        },
        syncTimer() {
            const want = !!this.notice && (this.notice.kind === "building" || (this.notice.kind === "ready" && this.notice.restartAt > 0))
            if (want && !this.timer) {
                this.now = Math.floor(Date.now() / 1000)
                this.timer = setInterval(() => { this.now = Math.floor(Date.now() / 1000) }, 1000)
            } else if (!want && this.timer) {
                clearInterval(this.timer)
                this.timer = null
            }
        }
    },
    mounted() {
        if (this.preview) this.setData({ kind: "building", title: "Update wird installiert", detail: "Typprüfung und Tests · 1bcf624 – Beispiel-Commit zum Design testen", since: Math.floor(Date.now() / 1000) - 83 })
    },
    beforeDestroy() {
        if (this.timer) clearInterval(this.timer)
    }
})
</script>

<style scoped>
.un_box {
    position: fixed;
    top: 1.2vh;
    left: 50%;
    transform: translateX(-50%);
    z-index: 85;
    display: flex;
    align-items: center;
    gap: 1vh;
    max-width: 52vh;
    padding: 0.8vh 1.4vh;
    border-radius: 6px;
    border-left: 0.4vh solid #4a90d9;
    background: rgba(0, 0, 0, 0.7);
    color: rgba(255, 255, 255, 0.92);
    pointer-events: none;
}
.un_icon {
    font-size: 1.8vh;
    color: #4a90d9;
}
.un_text {
    min-width: 0;
}
.un_title {
    font-size: 1.35vh;
    font-weight: bold;
    white-space: nowrap;
}
.un_time {
    font-weight: normal;
    color: rgba(255, 255, 255, 0.7);
}
.un_detail {
    font-size: 1.05vh;
    color: rgba(255, 255, 255, 0.6);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.un_building {
    border-left-color: #e0a030;
}
.un_building .un_icon {
    color: #e0a030;
}
.un_ready {
    border-left-color: #3cb371;
    animation: un_pulse 2s ease-in-out infinite;
}
.un_ready .un_icon {
    color: #3cb371;
}
.un_failed {
    border-left-color: #d9534f;
}
.un_failed .un_icon {
    color: #d9534f;
}
/* Design „Neu“ (Theme-Tokens) */
body.theme-new .un_box {
    background: var(--iv-surface);
    border: 1px solid var(--iv-border);
    border-left: 0.4vh solid var(--iv-accent);
    border-radius: var(--iv-radius-s);
    box-shadow: var(--iv-shadow);
    color: var(--iv-text);
    font-family: var(--iv-font);
}
body.theme-new .un_icon { color: var(--iv-accent); }
body.theme-new .un_detail, body.theme-new .un_time { color: var(--iv-muted); }
body.theme-new .un_building { border-left-color: var(--iv-warn); }
body.theme-new .un_building .un_icon { color: var(--iv-warn); }
body.theme-new .un_ready { border-left-color: var(--iv-success); }
body.theme-new .un_ready .un_icon { color: var(--iv-success); }
body.theme-new .un_failed { border-left-color: var(--iv-danger); }
body.theme-new .un_failed .un_icon { color: var(--iv-danger); }
@keyframes un_pulse {
    0%, 100% { box-shadow: 0 0 0 rgba(60, 179, 113, 0); }
    50% { box-shadow: 0 0 1.2vh rgba(60, 179, 113, 0.6); }
}
</style>
