<template>
    <div class="sp_phone_content_snake"> 
        <div class="sp_phone_content_snake_mainscreen" v-if="windowName == 'mainscreen'">
            <div class="sp_phone_content_snake_mainscreen_title">Ringle</div>
            <div class="sp_phone_content_snake_mainscreen_subtitle">Leerzeichen zum starten</div>
        </div>
        <div class="sp_phone_content_snake_mainscreen_game" v-if="windowName == 'game'">
            <canvas id="gc" class="sp_phone_content_snake_mainscreen_game_window"></canvas>
            <div v-if="gameOver" class="sp_phone_content_snake_mainscreen_game_window_gameOver">
                <div class="sp_phone_content_snake_mainscreen_game_window_gameOver_title">Game Over</div>
                <div class="sp_phone_content_snake_mainscreen_game_window_gameOver_subtitle">Leerzeichen zum starten</div>
            </div>
            <div v-if="showText" class="sp_phone_content_snake_mainscreen_game_stats">
                <div class="sp_phone_content_snake_mainscreen_game_text">Maximale Länge: <span class="sp_phone_content_snake_mainscreen_game_value">{{ maxTail }}</span></div>
                <div class="sp_phone_content_snake_mainscreen_game_text">Aktuelle Länge: <span class="sp_phone_content_snake_mainscreen_game_value">{{ tail }}</span></div>
                <div class="sp_phone_content_snake_mainscreen_game_text">Geschwindigkeit: <span class="sp_phone_content_snake_mainscreen_game_value">{{ speed }}</span></div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    /*
     * SNAKE 15.12.2026 (Betreiber: „Ringle könnte ein Update verkraften und flüssiger laufen“):
     * - Schleife über requestAnimationFrame mit festem Schritttakt statt setTimeout-Kette – gleichmäßige Bewegung,
     *   kein Zeitdrift; pausiert automatisch, solange das Handy nicht gezeichnet wird.
     * - Canvas in echter Pixelgröße (devicePixelRatio) statt gestrecktem 300×150-Standard; quadratische Felder, das Raster
     *   passt sich der Fläche an (vorher Felder als flache Balken, gs/3).
     * - Eingabe-Puffer (max. 2 Richtungen je Schritt): schnelle Doppeldrücke werden nacheinander ausgeführt, eine direkte
     *   Umkehr ist nicht mehr möglich (vorher führten zwei schnelle Tasten in den eigenen Körper).
     * - Futter erscheint nie auf der Schlange. Biss in den eigenen Körper → „Game Over“ (die Anzeige gab es schon, sie
     *   wurde aber nie ausgelöst – vorher setzte sich die Länge still auf 5 zurück), Leertaste startet neu.
     * - Geschwindigkeit wie bisher: Schritte je Sekunde = 9 + (Länge − 5) / 3.
     */
    const START_TAIL = 5
    const COLS = 19
    const OPPOSITE = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft", ArrowUp: "ArrowDown", ArrowDown: "ArrowUp" }
    const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const KEYS = { 37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown" }

    export default Windows.register({
        name: 'snake',
        props: {
            data: String
        },
        data() {
            return {
                windowName: 'mainscreen',
                tail: START_TAIL,
                maxTail: START_TAIL,
                showText: false,
                gameOver: false,
                gameTimer: null, // Startverzögerung
            }
        },
        computed: {
            speed: function () {
                return parseInt(1000 - (1000 / (9 + ((this.tail - START_TAIL) / 3))))
            }
        },
        created: function () {
            // nicht reaktiv (Spielzustand je Bild)
            this.g = null
            this.raf = 0
            window.addEventListener("keydown", this.onKeyPress)
        },
        methods: {
            startGame: function () {
                this.windowName = "game"
                this.stopLoop()
                clearTimeout(this.gameTimer)
                this.gameOver = false
                this.tail = START_TAIL
                this.gameTimer = setTimeout(() => {
                    this.showText = true
                    this.setup()
                    this.raf = requestAnimationFrame(this.frame)
                }, 300)
            },
            setup: function () {
                const canv = document.getElementById("gc")
                if (!canv) return
                const dpr = window.devicePixelRatio || 1
                const w = Math.max(1, Math.round(canv.clientWidth * dpr))
                const h = Math.max(1, Math.round(canv.clientHeight * dpr))
                canv.width = w
                canv.height = h
                const cell = Math.floor(w / COLS)
                const rows = Math.max(5, Math.floor(h / cell))
                const start = { x: Math.floor(COLS / 2), y: Math.floor(rows / 2) }
                this.g = {
                    ctx: canv.getContext("2d"), cell, cols: COLS, rows,
                    offX: Math.floor((w - cell * COLS) / 2), offY: Math.floor((h - cell * rows) / 2),
                    head: start, dir: null, queue: [], trail: [start], apple: null, last: 0, acc: 0,
                }
                this.placeApple()
                this.draw()
            },
            placeApple: function () {
                const g = this.g
                const free = []
                for (let x = 0; x < g.cols; x++) {
                    for (let y = 0; y < g.rows; y++) {
                        if (!g.trail.some(t => t.x === x && t.y === y)) free.push({ x, y })
                    }
                }
                g.apple = free.length ? free[Math.floor(Math.random() * free.length)] : null
            },
            stepMs: function () {
                return 1000 / (9 + ((this.tail - START_TAIL) / 3))
            },
            frame: function (ts) {
                const g = this.g
                if (!g || this.gameOver || !document.getElementById("gc")) return
                if (!g.last) g.last = ts
                g.acc += Math.min(250, ts - g.last) // nach Pause (Handy zu) nicht nachholen
                g.last = ts
                let moved = false
                while (g.acc >= this.stepMs()) {
                    g.acc -= this.stepMs()
                    this.step()
                    moved = true
                    if (this.gameOver) break
                }
                if (moved) this.draw()
                if (!this.gameOver) this.raf = requestAnimationFrame(this.frame)
            },
            step: function () {
                const g = this.g
                if (g.queue.length) g.dir = g.queue.shift()
                if (!g.dir) return
                const [dx, dy] = DIRS[g.dir]
                const head = { x: (g.head.x + dx + g.cols) % g.cols, y: (g.head.y + dy + g.rows) % g.rows }
                // Biss in den eigenen Körper (das letzte Glied rückt in diesem Schritt weiter, außer die Schlange wächst)
                const grows = g.apple && head.x === g.apple.x && head.y === g.apple.y
                const body = grows ? g.trail : g.trail.slice(g.trail.length >= this.tail ? 1 : 0)
                if (body.some(t => t.x === head.x && t.y === head.y)) {
                    this.gameOver = true
                    return
                }
                g.head = head
                g.trail.push(head)
                if (grows) {
                    this.tail++
                    if (this.maxTail < this.tail) this.maxTail = this.tail
                    this.placeApple()
                }
                while (g.trail.length > this.tail) g.trail.shift()
            },
            draw: function () {
                const g = this.g
                const ctx = g.ctx
                const c = g.cell
                const pad = Math.max(1, Math.floor(c * 0.08))
                ctx.fillStyle = "black"
                ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
                if (g.apple) {
                    ctx.fillStyle = "red"
                    ctx.fillRect(g.offX + g.apple.x * c + pad, g.offY + g.apple.y * c + pad, c - 2 * pad, c - 2 * pad)
                }
                ctx.fillStyle = "lime"
                for (const t of g.trail) ctx.fillRect(g.offX + t.x * c + pad, g.offY + t.y * c + pad, c - 2 * pad, c - 2 * pad)
            },
            stopLoop: function () {
                if (this.raf) cancelAnimationFrame(this.raf)
                this.raf = 0
            },
            onKeyPress: function (event) {
                if (event.keyCode === 32) {
                    if (this.windowName === "mainscreen" || this.gameOver) this.startGame()
                    return
                }
                const key = KEYS[event.keyCode]
                if (!key || !this.g || this.gameOver) return
                if (event.preventDefault) event.preventDefault()
                const g = this.g
                const last = g.queue.length ? g.queue[g.queue.length - 1] : g.dir
                if (key === last || (last && OPPOSITE[key] === last) || g.queue.length >= 2) return
                g.queue.push(key)
            },
        },
        beforeDestroy: function () {
            clearTimeout(this.gameTimer) // Audit 12.12.2026
            this.gameTimer = null
            this.stopLoop()
            this.g = null
        },
        destroyed: function () {
            window.removeEventListener("keydown", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>