<template>
    <transition :name="open ? 'pi_t' : 'pi_s'">
    <div class="pi_wrap" :class="{ pi_handover: handover }" v-if="visible">
        <div class="pi_phone">
            <!-- Design Neu: Statusleiste wie im geöffneten Handy (Uhrzeit links, Netz/Akku rechts), Island leer –
                 Oberteil und Handy sind so ein Objekt, beim Herausholen springt nichts (Betreiberwunsch 12.12.2026) -->
            <div v-if="slim" class="pi_bar">
                <span class="pi_bar_time">{{ clock }}</span>
                <span class="pi_bar_status">
                    <i v-if="flight" class="fas fa-plane pi_i2"></i>
                    <template v-else><i class="fas fa-wifi pi_i1"></i><i class="fas fa-signal pi_i2"></i></template>
                    <i class="fas fa-battery-full pi_i3"></i>
                </span>
            </div>
            <div class="pi_island" :class="['pi_' + mode, { pi_wide: mode != 'idle', pi_slim: slim }]">
                <template v-if="mode == 'idle' && !slim">
                    <span class="pi_time">{{ clock }}</span>
                    <i class="fas pi_status" :class="flight ? 'fa-plane' : 'fa-signal'"></i>
                </template>

                <template v-else-if="mode == 'ringing'">
                    <i class="fas fa-phone-alt pi_icon pi_shake"></i>
                    <div class="pi_marquee"><span :class="{ pi_run: shown.title.length > 18 }">{{ shown.title }}</span></div>
                    <span class="pi_hint">J / N</span>
                </template>

                <template v-else-if="mode == 'call'">
                    <i class="fas fa-phone-alt pi_icon"></i>
                    <div class="pi_marquee"><span :class="{ pi_run: shown.title.length > 18 }">{{ shown.title }}</span></div>
                    <span class="pi_timer">{{ shown.timer }}</span>
                </template>

                <template v-else-if="mode == 'message'">
                    <i class="fas fa-comment pi_icon"></i>
                    <div class="pi_marquee">
                        <span :class="{ pi_run: (shown.title + shown.text).length > 22 }" :key="msgKey"><b>{{ shown.title }}:</b> {{ shown.text }}</span>
                    </div>
                </template>
            </div>
        </div>
    </div>
    </transition>
</template>

<script>
import Components from "../components"

/**
 * Phase 3 – Dynamic Island: Handy eingesteckt → das Oberteil fährt unten rechts nur bei Nachricht, Anruf oder Klingeln
 * hoch (seit 12.12.2026; vorher dauerhaft mit Uhrzeit, Netz/Flugmodus). Klingeln: J annimmt, N lehnt ab.
 * Eingehende und laufende Anrufe (1:1, Gruppe) und neue Nachrichten (SMS, Gruppen) erscheinen dort mit Lauftext.
 * Reihenfolge: Klingeln > laufender Anruf > ausgehender Anruf > Nachricht (je MESSAGE_MS, höchstens MAX_QUEUE) > Uhr.
 * Daten: Client modules/phone-island.ts. Ohne Handy oder bei geöffnetem Handy unsichtbar.
 */
const MESSAGE_MS = 6000
const MAX_QUEUE = 5

const pad = (n) => String(n).padStart(2, "0")
const duration = (sec) => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`

export default Components.register({
    name: "PhoneIsland",
    data() {
        return {
            hasPhone: false,
            open: false,
            /** gerade vom geöffneten Handy übernommen (nicht hochgleiten, sondern einblenden) */
            handover: false,
            flight: false,
            clock: "",
            call: { state: "", number: "", name: "", since: 0 },
            group: { state: "", name: "", since: 0 },
            queue: [],
            current: null,
            msgKey: 0,
            now: Date.now(),
        }
    },
    computed: {
        /**
         * Nur bei Bedarf (Betreiberwunsch 12.12.2026): Nachricht (MESSAGE_MS), Klingeln, ausgehender oder laufender
         * Anruf. Sonst ist das Handy ganz weggesteckt. peek: das Handy fährt beim Öffnen/Wegstecken aus/bis zur Island.
         */
        peek() {
            return this.hasPhone && this.mode != "idle"
        },
        visible() {
            return this.peek && !this.open
        },
        /** Design Neu und nichts los: leere Island wie im Handy, Uhr/Netz daneben in der Statusleiste */
        slim() {
            return this.mode == "idle" && this.$theme && this.$theme.current === "new"
        },
        mode() {
            if (this.call.state == "ringing" || this.group.state == "ringing") return "ringing"
            if (this.call.state == "active" || this.call.state == "outgoing" || this.group.state == "active") return "call"
            if (this.current) return "message"
            return "idle"
        },
        shown() {
            const callName = this.call.name || this.call.number
            if (this.mode == "ringing") {
                return { title: this.call.state == "ringing" ? `Anruf: ${callName}` : `Gruppenanruf: ${this.group.name}` }
            }
            if (this.mode == "call") {
                if (this.call.state == "outgoing") return { title: `Rufe ${callName} an …`, timer: "" }
                const c = this.call.state == "active" ? this.call : this.group
                const title = this.call.state == "active" ? callName : `Gruppe ${this.group.name}`
                return { title, timer: duration(Math.max(0, Math.floor((this.now - c.since) / 1000))) }
            }
            if (this.mode == "message") return this.current
            return {}
        },
    },
    methods: {
        setPhone(has) { this.hasPhone = !!has },
        setOpen(open) {
            if (this.open && !open) {
                this.handover = true
                clearTimeout(this.handoverTimer)
                this.handoverTimer = setTimeout(() => { this.handover = false }, 600)
            }
            this.open = !!open
        },
        setFlight(flight) { this.flight = !!flight },
        setCall(state, number) {
            if (!state) {
                this.call = { state: "", number: "", name: "", since: 0 }
                return
            }
            const keep = state == "active" ? { number: this.call.number, name: this.call.name } : { number: number || "", name: "" }
            this.call = { state, ...keep, since: Date.now() }
        },
        setCallName(name) { this.call.name = name || "" },
        setGroupCall(state, name) {
            if (state == this.group.state && name == this.group.name) return
            this.group = { state: state || "", name: name || "", since: Date.now() }
        },
        message(title, text) {
            this.queue.push({ title: String(title), text: String(text) })
            if (this.queue.length > MAX_QUEUE) this.queue.shift()
            if (!this.current) this.next()
        },
        next() {
            this.current = this.queue.shift() || null
            this.msgKey++
            if (this.current) this.msgTimer = setTimeout(this.next, MESSAGE_MS)
        },
        tick() {
            this.now = Date.now()
            this.clock = new Date(this.now).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
        },
    },
    mounted() {
        this.tick()
        this.ticker = setInterval(this.tick, 1000)
    },
    beforeDestroy() {
        clearInterval(this.ticker)
        clearTimeout(this.msgTimer)
    },
})
</script>

<style scoped>
.pi_wrap {
    position: fixed;
    right: 5vh;
    bottom: 0;
    width: 25vh;
    pointer-events: none;
    z-index: 5;
}
/* Oberteil des eingesteckten Handys */
.pi_phone {
    height: 4.2vh;
    margin: 0;
    background: linear-gradient(#26272b, #111214);
    border: 0.35vh solid #3a3b40;
    border-bottom: none;
    border-radius: 3.2vh 3.2vh 0 0;
    display: flex;
    justify-content: center;
    padding-top: 0.7vh;
    animation: pi_in 0.3s ease-out;
}
.pi_island {
    display: flex;
    align-items: center;
    gap: 0.6vh;
    height: 2.6vh;
    width: 10.5vh;
    padding: 0 1.1vh;
    background: #000;
    border-radius: 1.3vh;
    color: #f1f3f4;
    font-size: 1.15vh;
    overflow: hidden;
    transition: width 0.35s ease, background 0.35s ease;
    box-shadow: 0 0 0.6vh rgba(0, 0, 0, 0.6);
}
.pi_wide { width: 22.5vh; }
.pi_ringing { background: #0b3d1f; }
.pi_time { flex: 1; font-weight: 600; }
.pi_status { font-size: 1vh; opacity: 0.8; }
.pi_icon { font-size: 1.1vh; }
.pi_ringing .pi_icon, .pi_call .pi_icon { color: #3ddc84; }
.pi_message .pi_icon { color: #8ab4f8; }
.pi_hint { font-size: 0.95vh; padding: 0.1vh 0.5vh; border-radius: 0.6vh; background: #188038; }
.pi_timer { font-variant-numeric: tabular-nums; color: #3ddc84; }
.pi_marquee { flex: 1; overflow: hidden; white-space: nowrap; }
.pi_marquee span { display: inline-block; }
.pi_run { padding-left: 100%; animation: pi_scroll 9s linear infinite; }
.pi_shake { animation: pi_ring 0.8s ease-in-out infinite; }

@keyframes pi_scroll {
    from { transform: translateX(0); }
    to { transform: translateX(-100%); }
}
@keyframes pi_ring {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(-15deg); }
    75% { transform: rotate(15deg); }
}
/* Nichts mehr los (Nachricht vorbei, Anruf beendet): Oberteil gleitet nach unten weg */
.pi_s-leave-active { transition: transform 0.3s ease-in; }
.pi_s-leave-to { transform: translateY(4.6vh); }
/* Handy wird herausgeholt: Oberteil gleitet nach unten weg, das Handy gleitet hoch */
.pi_t-leave-active { transition: transform 0.18s ease-in; }
.pi_t-leave-to { transform: translateY(4.6vh); }
@keyframes pi_in {
    from { transform: translateY(4.2vh); }
    to { transform: translateY(0); }
}
</style>

<style scoped>
/* Design „Neu“: Oberteil sieht aus wie das neue Smartphone (Gehäuse, Rahmen, Hintergrund) */
body.theme-new .pi_phone {
    background: radial-gradient(ellipse at 15% 0%, rgba(79, 140, 255, 0.55), transparent 70%), linear-gradient(170deg, #121a33, #0d1325);
    border: 0.65vh solid #121318;
    border-bottom: none;
    border-radius: 3.6vh 3.6vh 0 0;
    box-shadow: 0 0 0 0.22vh #3c3f48, 0 0 0 0.3vh #1b1c21;
    padding-top: 0.55vh;
}
/* Handy übernimmt beim Herausholen nahtlos (Smartphone.vue spn_in) – Island verschwindet ohne Wegrutschen,
   beim Wegstecken erscheint sie, wenn das Handy in ihrer Lage angekommen ist */
/* deckungsgleich mit dem Gehäuse des neuen Handys (Smartphone.vue .sp_phone, 25 vh breit) */
body.theme-new .pi_wrap { right: 4.54vh; }
body.theme-new .pi_t-leave-active { transition: opacity 0.08s linear; }
body.theme-new .pi_t-leave-to { transform: none; opacity: 0; }
/* erscheint (Nachricht/Anruf): von unten hochgleiten; nach dem Wegstecken des Handys nahtlos übernehmen */
body.theme-new .pi_phone { animation: pi_in 0.3s ease-out; }
body.theme-new .pi_wrap.pi_handover .pi_phone { animation: pi_back 0.3s linear; }
@keyframes pi_back {
    0%, 80% { opacity: 0; }
    100% { opacity: 1; }
}
body.theme-new .pi_island {
    height: 2.5vh;
    border-radius: 1.25vh;
    transition: width 0.4s cubic-bezier(0.3, 1.4, 0.5, 1), height 0.4s ease, background 0.35s ease;
}
/* leere Island – Maße wie Smartphone.vue .spn_island (7,6 × 1,7 vh, Kamera rechts) */
body.theme-new .pi_island.pi_slim {
    position: relative;
    width: 7.6vh;
    height: 1.7vh;
    padding: 0;
    border-radius: 1vh;
    box-shadow: none;
}
body.theme-new .pi_island.pi_slim::after {
    content: "";
    position: absolute;
    right: 0.6vh;
    top: 0.45vh;
    width: 0.8vh;
    height: 0.8vh;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #2b3a5c, #05070c 70%);
}
/* Statusleiste – Lage wie Smartphone.vue .sp_phone_bar / .sp_phone_time / .sp_phone_status */
body.theme-new .pi_phone { position: relative; }
body.theme-new .pi_bar {
    position: absolute;
    left: 0;
    right: 0;
    top: var(--pi-bar-top, 0.1vh);
    height: 1.7vh;
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: #fff;
    font-size: 1.1vh;
}
body.theme-new .pi_bar_time { padding-left: 1.9vh; letter-spacing: 0.02vh; }
body.theme-new .pi_bar_status { padding-right: 1.6vh; display: flex; align-items: center; }
body.theme-new .pi_i1 { font-size: 0.9vh; padding-right: 0.3vh; }
body.theme-new .pi_i2 { font-size: 1vh; padding-right: 0.3vh; }
body.theme-new .pi_i3 { font-size: 1vh; }
</style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)) – Oberkante des alten Handyrahmens -->
<style scoped src="../../style/theme/alt/phone-island.css"></style>
