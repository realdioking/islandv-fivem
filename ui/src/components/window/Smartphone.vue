<template>
    <div class="container">

        <div class="sp_pos sp_phone_grab" data-slide="phone">
            <div @click="mainPage()" class="sp_home_button">
                <img class="sp_home_i" :src="path('home_button.png')">
            </div>

            <div class="sp_phone"><div class="spn_island" v-if="$theme.areas.phone === 'new' && !live"></div></div>

            <!-- ISLAND2 15.12.2026: Dynamic Island im geöffneten Handy (beide Designs) – bei Anruf/Klingeln/Nachricht bleibt sie
                 an der Stelle, an der sie im eingesteckten Handy saß (hud/PhoneIsland.vue), und öffnet per Klick das Anruffenster -->
            <transition name="spn_live">
            <div v-if="live" class="spn_live" :class="{ spn_live_click: live.clickable }" :title="live.clickable ? 'Anruf öffnen' : ''" @click="openLive()">
                <IslandContent :mode="live.mode" :shown="live.shown" :msg-key="live.msgKey" />
            </div>
            </transition>

            <!-- Status Bar -->
            <div class="sp_phone_bar glass d-flex">
                <div class="sp_phone_time d-flex"><span class="spn_brand">IV&nbsp;</span>{{ time }}</div>

                <div class="sp_phone_status d-flex ml-auto">
                    <!-- Flugmodus -->
                    <template v-if="flightMode">
                        <i class="fas fa-plane sp_phone_status_i2"></i>
                    </template>

                    <!-- Normal -->
                    <template v-else>
                        <i class="fas fa-wifi sp_phone_status_i1"></i>
                        <i class="fas fa-signal sp_phone_status_i2"></i>
                    </template>

                    <i class="fas fa-battery-full sp_phone_status_i3"></i>
                </div>
            </div>

            <div class="sp_phone_bg" v-if="window == 'homescreen'" :style="wallpaper">
                <div class="sp_phone_content sp_home_scroll">
                    <div class="spn_widget" v-if="$theme.areas.phone === 'new'">
                        <div class="spn_clock">{{ time }}</div>
                        <div class="spn_date">{{ date }}</div>
                    </div>
                    <div class="d-flex flex-row flex-wrap">
                        <div class="d-flex flex-column" v-for="app in mobileApp" :key="app.id">
                            <button class="sp_phone_btn_null_apps" @click="show(app.window)">
                                <!-- ICONS-v2 15.12.2026 (Betreiberfreigabe): App-Bilder in beiden Designs aus icons/v2/smartphone (SVG mit eigener
                                     Kachel/Rundung). Fehlt ein Bild: Design „Neu“ die bisherige Symbol-Kachel (APP_ICONS), sonst leere Kachel. -->
                                <img v-if="!missingIcons[app.image]" class="sp_phone_icon sp_app_svg" :src="appImage(app.image)" alt="" @error="iconMissing(app.image)">
                                <div v-else-if="$theme.areas.phone === 'new' && appIcon(app.window)" class="sp_phone_icon spn_icon" :style="appIcon(app.window).style">
                                    <i :class="appIcon(app.window).icon"></i>
                                </div>
                                <div v-else class="sp_phone_icon sp_icon_empty"></div>
                            </button>
                            <div class="sp_phone_icon_text">{{ app.name }}</div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="sp_phone_bg spn_app" v-if="window != 'homescreen'" :style="wallpaper">
                <component :is="window"></component>
            </div>
        </div>
    </div>
</template>

<script>
import Windows from "../windows.js"
import { wallpaperStyle } from "./smartphoneApps/wallpapers"
import IslandContent from "../hud/IslandContent.vue"

// Design „Neu“: Symbol und Verlauf je App (Fenstername aus phone/apps.ts appList)
const APP_ICONS = {
    contact: ['fas fa-address-book', '#8e9aaf', '#5b6478'],
    phoneCall: ['fas fa-phone', '#4cd964', '#1e9e3e'],
    messages: ['fas fa-comment', '#5ee27a', '#22a84a'],
    groups: ['fas fa-users', '#4fd1c5', '#1c8c86'],
    history: ['fas fa-history', '#ffb340', '#e57a00'],
    service: ['fas fa-life-ring', '#ff6b6b', '#c92a2a'],
    banking: ['fas fa-university', '#38c172', '#11733d'],
    lifeinvader: ['fas fa-bullhorn', '#ef4444', '#991b1b'],
    navigation: ['fas fa-location-arrow', '#5ab0ff', '#1d5fd6'],
    vehNavigation: ['fas fa-car', '#818cf8', '#4338ca'],
    snake: ['fas fa-gamepad', '#c084fc', '#7e22ce'],
    taxi: ['fas fa-taxi', '#fcd34d', '#d69e00'],
    settings: ['fas fa-cog', '#9ca3af', '#4b5563'],
    profil: ['fas fa-id-card', '#60a5fa', '#2563eb'],
    lottery: ['fas fa-ticket-alt', '#f5c542', '#b8860b'],
    weazelNews: ['fas fa-newspaper', '#e5323b', '#8f141b'],
    calendar: ['fas fa-calendar-alt', '#5aa2f0', '#1f5fa8'],
    competitions: ['fas fa-trophy', '#ffb340', '#c2410c'],
    races: ['fas fa-flag-checkered', '#ff5a5f', '#9b1c31'],
    whereis: ['fas fa-map-marker-alt', '#34d399', '#047857'], // PHONE2 16.12.2026
}

// Apps
import phoneCall from "./smartphoneApps/phoneCall"
import messages from "./smartphoneApps/messages"
import contact from "./smartphoneApps/contact"
import settings from "./smartphoneApps/settings"
import navigation from "./smartphoneApps/navigation"
import service from "./smartphoneApps/service"
import vehNavigation from "./smartphoneApps/vehNavigation"
import lifeinvader from "./smartphoneApps/lifeinvader"
import taxi from "./smartphoneApps/taxi"
import history from "./smartphoneApps/history"
import banking from "./smartphoneApps/banking"
import quiz from "./smartphoneApps/quizDuell"
import snake from "./smartphoneApps/snake"
import profil from "./smartphoneApps/profil"
import groups from "./smartphoneApps/groups"
import lottery from "./smartphoneApps/lottery"
import weazelNews from "./smartphoneApps/weazelNews"
import calendar from "./smartphoneApps/calendar"
import competitions from "./smartphoneApps/competitions"
import races from "./smartphoneApps/races"
import whereis from "./smartphoneApps/whereis"

export default Windows.register({
    name: "Smartphone",
    props: { data: String },
    data() {
        return {
            window: "homescreen",
            flightMode: false, // ← Flugmodus State
            mobileApp: [
                /*{ window: "phoneCall", iconClass: "fas fa-phone", id: 0, name: "Phone", bgColor: "#1abc9c" },
                { window: "messages", iconClass: "fas fa-comment", id: 1, name: "Message", bgColor: "#3498db" },
                { window: "contact", iconClass: "fas fa-address-book", id: 2, name: "Contact", bgColor: "#9b59b6" },
                { window: "history", iconClass: "fas fa-list", id: 9, name: "History", bgColor: "#9b59b6" },
                { window: "banking", iconClass: "fas fa-money-bill", id: 10, name: "Banking", bgColor: "#3498db" },
                { window: "service", iconClass: "fas fa-hospital", id: 5, name: "Service", bgColor: "#f1c40f" },
                { window: "navigation", iconClass: "fas fa-location-arrow", id: 4, name: "Navigation", bgColor: "#e74c3c" },
                { window: "vehNavigation", iconClass: "fas fa-location-arrow", id: 6, name: "Veh-Navi", bgColor: "#2ecc71" },
                { window: "taxi", iconClass: "fas fa-taxi", id: 8, name: "Taxi", bgColor: "#1abc9c" },
                { window: "lifeinvader", iconClass: "fas fa-newspaper", id: 7, name: "Lifeinvader", bgColor: "#34495e" },
                { window: "snake", iconClass: "fas fa-gamepad", id: 12, name: "Snake", bgColor: "#e74c3c" },
                { window: "profil", iconClass: "fas fa-gamepad", id: 13, name: "Profil", bgColor: "#e74c3c" },
                { window: "settings", iconClass: "fas fa-wrench", id: 3, name: "Settings", bgColor: "#e67e22" },*/
            ],
            time: "",
            date: "",
            wallpaperId: 0,
            /** ISLAND2 15.12.2026: Dynamic Island des HUD (hud/PhoneIsland.vue, immer eingehängt) – Quelle für Anruf/Nachricht */
            island: null,
            /** ICONS-v2 15.12.2026: App-Bilder, die nicht geladen werden konnten (Bildname → true) */
            missingIcons: {},
        }
    },
    computed: {
        wallpaper() { return wallpaperStyle(this.wallpaperId) },
        /** ISLAND2: Inhalt der Island im geöffneten Handy (null = nichts los → normale Kamera-Island bzw. Statuszeile) */
        live() {
            const pi = this.island
            if (!pi || pi.mode === "idle") return null
            // ISLAND3 15.12.2026: Nachrichten sind anklickbar, sobald ihre Art bekannt ist (SMS / Gruppe)
            const msg = pi.mode === "message" ? pi.current : null
            return { mode: pi.mode, shown: pi.shown, msgKey: pi.msgKey, clickable: pi.mode !== "message" || !!(msg && msg.kind) }
        },
    },
    methods: {
        show(window, data = null) { this.window = window; this.data = data },
        mainPage() { this.window = "homescreen"; this.getTime() },
        /**
         * ISLAND2 15.12.2026: Klick auf die Island bei Anruf/Klingeln → laufendes Anruffenster (1:1: Telefon-App, die ohne
         * Umweg die Anrufansicht zeigt; Gruppenanruf: Gruppen-App mit Anrufleiste).
         * ISLAND3 15.12.2026: Nachricht → SMS: Nachrichten-App mit dem Chat des Absenders (smartphone_getChat wie „Nachricht“
         * in den Kontakten; ohne Nummer, z. B. Bank/Lotto: Chatliste). Gruppe: Gruppen-App mit dieser Gruppe (groups_open).
         */
        openLive() {
            const pi = this.island
            if (!pi || !this.live || !this.live.clickable) return
            const msg = this.live.mode === "message" ? pi.current : null
            // GRPWIN 15.12.2026: Anruf und Gruppenanruf öffnen beide das Anruffenster (phoneCall.vue)
            if (!msg) return this.show("phoneCall")
            if (msg.kind === "group") {
                this.openGroup(msg.target)
            } else {
                this.show("messages")
                if (msg.target > 0) mp.trigger("smartphone_getChat", msg.target)
            }
        },
        /** APPMERGE 15.12.2026: Nachrichten-App mit dem Reiter „Gruppen“ (und der Gruppe, falls bekannt) */
        openGroup(id) {
            this.show("messages")
            this.$nextTick(() => {
                const m = window.components && window.components.messages
                if (m && m.openGroup) m.openGroup(id)
            })
        },
        setApps(apps) { this.mobileApp = JSON.parse(JSON.stringify(apps)) },
        path(img) { return 'icons/smartphone/' + img },
        /** ICONS-v2 15.12.2026: App-Bild aus appList (z. B. call.png / groups.svg) → icons/v2/smartphone/<basisname>.svg; home_button.png bleibt über path() */
        appImage(img) { return 'icons/v2/smartphone/' + String(img || '').replace(/\.(png|svg)$/, '') + '.svg' },
        iconMissing(img) { this.missingIcons = Object.assign({}, this.missingIcons, { [img]: true }) }, // ohne $set (Vue 3)
        getTime() {
            const now = new Date()
            this.time = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
            this.date = now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })
        },

        // ← Wird vom Client Event aufgerufen, um Flugmodus zu syncen
        appIcon(window) {
            const d = APP_ICONS[window]
            return d ? { icon: d[0], style: { background: 'linear-gradient(160deg, ' + d[1] + ', ' + d[2] + ')' } } : null
        },
        setWallpaper(id) {
            this.wallpaperId = Number(id) || 0
        },
        setFlightMode(state) {
            this.flightMode = state
        }
    },
    components: {
        phoneCall, messages, contact, settings, navigation, service,
        vehNavigation, lifeinvader, taxi, history, banking, quiz, snake, profil, groups, lottery, weazelNews, calendar, competitions, races, whereis,
        IslandContent
    },
    mounted() {
        // Design Neu: ohne sichtbare Island (nichts los) fährt das Handy ganz von unten herein
        const pi = window.components && window.components.PhoneIsland
        const slide = this.$el && this.$el.querySelector && this.$el.querySelector("[data-slide=phone]")
        if (slide) slide.classList.toggle("spn_full", !(pi && pi.peek))
        // ISLAND2 15.12.2026: sofort melden, dass das Handy offen ist (der Client prüft nur alle 300 ms) – sonst lag die
        // aufgepoppte Island kurz über dem herausfahrenden Handy
        this.island = (window.components && window.components.PhoneIsland) || null
        if (this.island) this.island.setOpen(true)
        mp.trigger('smartphone_requestApps')
        mp.trigger('smartphone_requestSettings')
        this.getTime()
        this.clockTimer = setInterval(this.getTime, 1000)
    },
    beforeDestroy() {
        clearInterval(this.clockTimer)
        // ISLAND2: Wegstecken – die Island übernimmt, sobald das Handy in ihrer Lage angekommen ist (PhoneIsland handover)
        if (this.island) this.island.setOpen(false)
    }
})
</script>

<style scoped src="../../style/smartphone.css"></style>
<style scoped src="../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../style/theme/windows/smartphone.css"></style>

<style scoped>
/* Design „Neu“: Smartphone ohne Bildrahmen – CSS-Gehäuse, Dynamic Island, Slide beim Herausholen.
   Bildschirmmaße (24,5 × 51 vh) bleiben, damit alle Apps unverändert passen. Alt bleibt unverändert. */
/*
 * Öffnen/Wegstecken durch die Dynamic Island: Im eingesteckten Zustand ragt unten rechts nur die Oberkante
 * des Handys mit der Island heraus (hud/PhoneIsland, gleiche Spalte right 5vh, 4,2vh hoch). Das Handy startet
 * genau in dieser Lage und fährt daraus hoch; beim Wegstecken fährt es bis dorthin zurück, dann übernimmt
 * wieder die Island. Kein Sprung, weil Start-/Endlage und Island deckungsgleich sind.
 */
body.theme-new-phone [data-slide="phone"] {
    animation: spn_in 0.45s cubic-bezier(0.2, 0.9, 0.25, 1.04);
}
body.theme-new-phone [data-slide="phone"].iv-out {
    animation: spn_out 0.26s cubic-bezier(0.55, 0, 0.8, 0.4) forwards;
    pointer-events: none;
}
@keyframes spn_in {
    from { transform: translateY(calc(100% - 3.2vh)); }
    to { transform: translateY(0); }
}
@keyframes spn_out {
    from { transform: translateY(0); }
    to { transform: translateY(calc(100% - 3.2vh)); }
}
/* Island nicht sichtbar (kein Anruf, keine Nachricht): ganz aus dem Bild bzw. ganz von unten */
body.theme-new-phone [data-slide="phone"].spn_full { animation-name: spn_in_full; }
body.theme-new-phone [data-slide="phone"].spn_full.iv-out { animation-name: spn_out_full; }
@keyframes spn_in_full {
    from { transform: translateY(calc(100% + 4vh)); }
    to { transform: translateY(0); }
}
@keyframes spn_out_full {
    from { transform: translateY(0); }
    to { transform: translateY(calc(100% + 4vh)); }
}
body.theme-new-phone .sp_phone {
    width: 25vh;
    background: none;
    border: 0.65vh solid #121318;
    border-radius: 3.6vh;
    box-shadow: 0 0 0 0.22vh #3c3f48, 0 0 0 0.3vh #1b1c21, 0 2.4vh 5vh rgba(0, 0, 0, 0.55);
    pointer-events: none;
}
/* Seitentasten */
body.theme-new-phone .sp_phone::before,
body.theme-new-phone .sp_phone::after {
    content: "";
    position: absolute;
    width: 0.35vh;
    border-radius: 0.2vh;
    background: #2c2e35;
}
body.theme-new-phone .sp_phone::before { left: -1.25vh; top: 9vh; height: 4.5vh; box-shadow: 0 6vh 0 #2c2e35; }
body.theme-new-phone .sp_phone::after { right: -1.25vh; top: 12vh; height: 7vh; }
body.theme-new-phone .spn_island {
    position: absolute;
    top: 0.55vh;
    left: 50%;
    width: 7.6vh;
    height: 1.7vh;
    margin-left: -3.8vh;
    border-radius: 1vh;
    background: #000;
}
body.theme-new-phone .spn_island::after { /* Kamera */
    content: "";
    position: absolute;
    right: 0.6vh;
    top: 0.45vh;
    width: 0.8vh;
    height: 0.8vh;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #2b3a5c, #05070c 70%);
}
body.theme-new-phone .sp_phone_bg {
    border-radius: 3.6vh;
    overflow: hidden;
    position: relative; /* Bezugsrahmen für App-Inhalte, damit nichts aus dem Bildschirm ragt */
    background: radial-gradient(ellipse at 15% 0%, rgba(79, 108, 130, 0.55), transparent 55%),
        radial-gradient(ellipse at 100% 100%, rgba(150, 95, 210, 0.45), transparent 55%),
        linear-gradient(170deg, #121a33 0%, #0a0e1a 100%);
}
body.theme-new-phone .spn_app { animation: spn_app 0.22s ease-out; }
@keyframes spn_app {
    from { transform: scale(0.94); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
}
/* Statusleiste: Uhrzeit links, Symbole rechts, die Insel dazwischen */
body.theme-new-phone .sp_phone_bar {
    background: transparent;
    margin-top: 0.75vh;
    margin-left: 0.65vh;
    width: 23.7vh;
    height: 1.7vh;
    align-items: center;
}
body.theme-new-phone .spn_brand { display: none; }
body.theme-new-phone .sp_phone_time { padding: 0 0 0 1.9vh; font-size: 1.1vh; color: #fff; letter-spacing: 0.02vh; }
body.theme-new-phone .sp_phone_status { padding: 0 1.6vh 0 0; align-items: center; }
body.theme-new-phone .sp_phone_status i { color: #fff; }
/* Startbildschirm */
body.theme-new-phone .spn_widget { text-align: center; color: #fff; margin: 1.6vh 0 2.2vh; }
body.theme-new-phone .spn_clock { font-size: 5.6vh; font-weight: 200; line-height: 1; letter-spacing: 0.1vh; }
body.theme-new-phone .spn_date { margin-top: 0.6vh; font-size: 1.15vh; opacity: 0.75; }
body.theme-new-phone .sp_phone_content > .d-flex.flex-row { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)); row-gap: 1.3vh; }
body.theme-new-phone .sp_phone_content .d-flex.flex-column { align-items: center; min-width: 0; }
body.theme-new-phone .sp_phone_icon {
    width: 4.4vh;
    height: 4.4vh;
    border-radius: 1.1vh;
    box-shadow: 0 0.4vh 1vh rgba(0, 0, 0, 0.35);
    transition: transform 0.12s ease;
}
/* ICONS-v2 15.12.2026: Die SVG bringt Kachel, Rundung (rx 54/242) und Innenkante mit – keine zweite Rundung, kein
   Kasten-Schatten; im Design „Neu“ nur ein Schatten entlang der Kachelform (drop-shadow). Beide Designs. */
.sp_phone_icon.sp_app_svg { border-radius: 0; object-fit: contain; display: block; }
body.theme-new-phone .sp_phone_icon.sp_app_svg { border-radius: 0; box-shadow: none; filter: drop-shadow(0 0.35vh 0.6vh rgba(0, 0, 0, 0.35)); }
/* Bild fehlt: leere, dezente Kachel statt kaputtem Bild */
.sp_phone_icon.sp_icon_empty { background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 22%; box-sizing: border-box; }
body.theme-new-phone .sp_phone_icon.sp_icon_empty { border-radius: 22%; box-shadow: none; }
body.theme-new-phone .spn_icon {
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 2vh;
    border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: 0 0.4vh 1vh rgba(0, 0, 0, 0.35), inset 0 0.25vh 0.4vh rgba(255, 255, 255, 0.25);
    text-shadow: 0 0.15vh 0.3vh rgba(0, 0, 0, 0.25);
}
body.theme-new-phone .sp_phone_btn_null_apps:hover .sp_phone_icon { transform: scale(1.07); }
body.theme-new-phone .sp_phone_btn_null_apps:active .sp_phone_icon { transform: scale(0.94); }
body.theme-new-phone .sp_phone_icon_text {
    margin: 0.45vh 0 0;
    max-width: 5.4vh;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.95vh;
    color: rgba(255, 255, 255, 0.92);
    text-shadow: 0 0.1vh 0.3vh rgba(0, 0, 0, 0.6);
}
/* Home-Leiste statt Bild-Taste */
/* Startbildschirm scrollbar, wenn die Apps nicht mehr passen (Betreiberwunsch 12.12.2026): endet über dem
   Home-Balken, nichts ragt mehr über den Rand; Scrollleiste unsichtbar, unten weich ausgeblendet */
/* ISLAND2 15.12.2026 (Betreiber: „überschneiden sich die apps bisschen mit dem home button“): Bereich endet 1,2vh über
   dem Home-Balken (Handy-Oberkante + 3vh bis + 46vh; Balken ab 47,2vh im Design Alt, 48,3vh im Design Neu) */
.sp_home_scroll {
    height: 43vh;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: 1vh;
}
.sp_home_scroll::-webkit-scrollbar { display: none; }
body.theme-new-phone .sp_home_scroll {
    -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 2vh), transparent 100%);
    mask-image: linear-gradient(to bottom, #000 calc(100% - 2vh), transparent 100%);
}
body.theme-new-phone .sp_home_button {
    left: 50%;
    bottom: 1.25vh;
    width: 9vh;
    height: 1.4vh;
    margin-left: -4.5vh;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
body.theme-new-phone .sp_home_button::after {
    content: "";
    width: 8vh;
    height: 0.45vh;
    border-radius: 0.3vh;
    background: rgba(255, 255, 255, 0.85);
    box-shadow: 0 0 0.4vh rgba(0, 0, 0, 0.4);
    transition: width 0.15s ease;
}
body.theme-new-phone .sp_home_button:hover::after { width: 8.8vh; }
body.theme-new-phone .sp_home_i { display: none; }

/* ISLAND2 15.12.2026: Das aufgepoppte Oberteil (hud/PhoneIsland.vue) ist das Handy – auch im Design „Alt“ fährt das Handy
   aus dieser Lage hoch (und beim Wegstecken dorthin zurück, wenn die Island danach übernimmt). Ohne sichtbare Island
   (spn_full) bleibt das Design „Alt“ wie im Bestand (sofort da). Das Herausfahren beim Wegstecken braucht im Design
   „Alt“ die Freigabe in Window.vue (leave) – siehe docs/specs/ISLAND2-dynamic-island.md. */
body:not(.theme-new-phone) [data-slide="phone"]:not(.spn_full) {
    animation: spn_in 0.45s cubic-bezier(0.2, 0.9, 0.25, 1.04);
}
body:not(.theme-new-phone) [data-slide="phone"]:not(.spn_full).iv-out {
    animation: spn_out 0.26s cubic-bezier(0.55, 0, 0.8, 0.4) forwards;
    pointer-events: none;
}
/* Island im geöffneten Handy: gleiche Lage, Größe und Farbe wie im eingesteckten Handy (hud/PhoneIsland.vue: Mitte des
   25vh-Gehäuses, Alt 1,9vh / Neu 1,2vh unter der Oberkante, 14vh breit, immer schwarz) */
.spn_live {
    position: absolute;
    top: 1.9vh;
    left: 12.5vh;
    width: 14vh;
    margin-left: -7vh;
    height: 2.1vh;
    padding: 0 1vh;
    display: flex;
    align-items: center;
    overflow: hidden;
    border-radius: 1.05vh;
    background: #000;
    color: #f1f3f4;
    font-size: 1.15vh;
    font-weight: 600;
    z-index: 1000;
    pointer-events: auto;
}
/* erscheint/verschwindet bei offenem Handy (Anruf beginnt/endet) – beim Öffnen mit aktiver Island ohne Animation (nahtlos) */
.spn_live-enter-active, .spn_live-leave-active { transition: width 0.35s ease, margin-left 0.35s ease, opacity 0.35s ease; }
.spn_live-enter, .spn_live-enter-from, .spn_live-leave-to { /* -enter (Vue 2) und -enter-from (Vue 3) */ width: 7.6vh; margin-left: -3.8vh; opacity: 0; }
.spn_live_click { cursor: pointer; }
.spn_live_click:hover { box-shadow: 0 0 0 0.15vh rgba(61, 220, 132, 0.6); }
body.theme-new-phone .spn_live {
    top: 1.2vh;
    height: 2.5vh;
    border-radius: 1.25vh;
    padding: 0 1.1vh;
    font-weight: normal;
}
</style>
