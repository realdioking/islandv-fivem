<template>
    <div class="boombox_audio" style="display: none"></div>
</template>

<script>
    import Components from "../components"

    /**
     * Boombox-Ton (OPEN-W4, 13.12.2026): spielt die Streams laufender Boomboxen in der Nähe mit HTML5-Audio ab.
     * Quelle und Lautstärke kommen ausschließlich vom Client-Modul (modules/boombox.ts), das sie vom Server erhält –
     * URLs stammen nur aus der vom Admin gepflegten Senderliste (https). Keine sichtbare Oberfläche.
     */
    const MAX_RETRIES = 3
    const RETRY_MS = 5000

    export default Components.register({
        name: "BoomboxAudio",
        data() {
            return {}
        },
        created: function () {
            // Bewusst nicht reaktiv: Audio-Elemente und Timer gehören nicht in den Vue-Zustand
            this.players = {}
        },
        methods: {
            clampVolume: function (v) {
                const n = Number(v)
                return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
            },
            play: function (stream) {
                if (!stream || typeof stream.url !== "string" || stream.url.indexOf("https://") !== 0) return
                const id = Number(stream.id)
                this.stop(id)
                const audio = new Audio()
                audio.preload = "none"
                audio.volume = this.clampVolume(stream.volume)
                const entry = { audio: audio, url: stream.url, retries: 0, retryTimer: null }
                const retry = () => {
                    if (this.players[id] !== entry || entry.retries >= MAX_RETRIES || entry.retryTimer) return
                    entry.retries++
                    entry.retryTimer = setTimeout(() => {
                        entry.retryTimer = null
                        if (this.players[id] !== entry) return
                        audio.src = entry.url
                        audio.play().catch(() => retry())
                    }, RETRY_MS)
                }
                // Live-Streams brechen gelegentlich ab: wenige Neuversuche, dann still
                audio.addEventListener("error", retry)
                audio.addEventListener("ended", retry)
                audio.addEventListener("playing", () => { entry.retries = 0 })
                this.players[id] = entry
                audio.src = stream.url
                audio.play().catch(() => retry())
            },
            stop: function (id) {
                const entry = this.players[Number(id)]
                if (!entry) return
                delete this.players[Number(id)]
                if (entry.retryTimer) clearTimeout(entry.retryTimer)
                entry.audio.pause()
                // Verbindung zum Stream wirklich schließen
                entry.audio.removeAttribute("src")
                entry.audio.load()
            },
            setVolumes: function (list) {
                if (!Array.isArray(list)) return
                for (const item of list) {
                    const entry = item && this.players[Number(item.id)]
                    if (entry) entry.audio.volume = this.clampVolume(item.volume)
                }
            },
            stopAll: function () {
                for (const id of Object.keys(this.players)) this.stop(id)
            },
        },
        beforeDestroy: function () {
            this.stopAll()
        }
    });
</script>
