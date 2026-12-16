<template>
    <div class="container">
        <div class="lap_pos" data-slide="tablet" :class="{ lap_faded: faded }" @mouseenter="faded = false" @mouseleave="faded = true">
            <div class="lap_laptop"><div class="tab_cam" v-if="$theme.areas.tablet === 'new'"></div><div class="lap_hit" v-else></div></div>
			<div id="laptop">
                <!--------------------------------------- Homescreen Anfang --------------------------------------->
                <div class="lap_laptop_bg" v-if="window == ''">
                    <div class="lap_laptop_content_home">
                        <div class="tab_widget" v-if="$theme.areas.tablet === 'new'">
                            <div class="tab_clock">{{ clock }}</div>
                            <div class="tab_date">{{ date }}</div>
                        </div>
                        <div class="d-flex flex-row flex-wrap tab_grid">
                            <!-- Apps getting loaded -->
                            <div class="lap_laptop_app_spacer d-flex flex-column" v-for="app in apps" v-bind:key="app.id" @click="showApp(app.page)">
                                <button class="lap_laptop_btn_null">
                                    <img class="lap_laptop_icon" :src="path(app.icon)" @error="iconFallback">
                                </button>
                                <div class="lap_laptop_icon_text">{{ app.appName }}</div>
                            </div>
                            <!-- Apps end -->
                        </div>
                    </div>
                </div>
                <div class="lap_laptop_bg tab_app" v-if="page">
                    <component :is="window" :data="data" :gifts-data="window === 'GIFTS' ? giftsData : null"></component>
                    <!-- 
                        <component :is="window" :data="data"></component>
                        <iframe class="lap_frame_lspd" v-bind:src="'app/' + page + '/index.html'"></iframe> -->
                </div>
                <!--------------------------------------- Homescreen Ende --------------------------------------->
                <!------------------------------------ FOOTER Bar Anfang ------------------------------------>
                <div class="lap_laptop_bottom_bar">
                    <div class="lap_laptop_bottom_content d-flex">
                        <div class="lap_laptop_bottom_left"><button class="lap_laptop_btn_null" @click="mainPage()"><i
                                    class="fas fa-bars lap_laptop_bottom_icon"></i></button>
                        </div>
                        <div class="lap_laptop_bottom_right d-flex flex-fill">
                            <div class="tab_status" v-if="$theme.areas.tablet === 'new'"><i class="fas fa-wifi"></i><i class="fas fa-battery-three-quarters"></i></div>
                            <div class="lap_laptop_bottom_time">{{ time.replace(",","") }}</div>
                        </div>
                    </div>
                </div>
                <!------------------------------------ FOOTER Bar Ende ------------------------------------>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"
    import { laptopIcon, LAPTOP_ICON_FALLBACK } from "./laptopApps/laptop-icon.js"

    //Fenster
    import LSPD from "./laptopApps/LSPD"
    import FIB from "./laptopApps/FIB"
    import LSMC from "./laptopApps/LSMC"
    import DARKNET from "./laptopApps/DARKNET"
    import DRIVING from "./laptopApps/DRIVING"
    import SUPPORT from "./laptopApps/SUPPORT"
    import COMPANY from "./laptopApps/COMPANY"
    import VEHICLES from "./laptopApps/VEHICLES"
    import GOVERMENT from "./laptopApps/GOVERMENT"
    import ARMY from "./laptopApps/ARMY"
    import SPECIAL from "./laptopApps/SPECIAL"
    import EMAIL from "./laptopApps/EMAIL"
    import GIFTS from "./laptopApps/GIFTS"
    import STREIFEN from "./laptopApps/STREIFEN.vue"
    import MARKET from "./laptopApps/MARKET.vue"
    import JUSTICE from "./laptopApps/JUSTICE.vue"
    import CONTRACTS from "./laptopApps/CONTRACTS.vue"
    import SOCIAL from "./laptopApps/SOCIAL.vue"
    // TABLETAPPS 15.12.2026: Streifen, Einsatz und Akten als eigene Apps (vorher Reiter der Fraktions-Apps)
    import STREIFENAPP from "./laptopApps/STREIFENAPP.vue"
    import EINSATZAPP from "./laptopApps/EINSATZAPP.vue"
    import AKTEAPP from "./laptopApps/AKTEAPP.vue"

    export default Windows.register({
        name: "Laptop",
        props: {
            data: String
        },
        // TABLETAPPS 15.12.2026: Apps können eine andere App mit Startwerten öffnen (FIB › Gesucht → Akten mit der Person)
        provide() {
            return {
                laptopNav: {
                    open: (page, args) => this.openApp(page, args),
                    take: (page) => this.takeAppArgs(page),
                },
            }
        },
        data() {
            return {
                window: "",
                /** Startwerte für die nächste geöffnete App (Seite → Werte), einmalig abgeholt */
                appArgs: {},
                page: false,
                // Maus außerhalb des Tablets/Laptops → leicht durchsichtig, damit man die Umgebung sieht (14.12.2026)
                faded: false,
                apps: JSON.parse(this.data),
                giftsData: null,
                /*[
                { id: 1, appName: "LSMC", icon: "lspd.png", page: "LSMC" },
                { id: 2, appName: "LSPD", icon: "lspd.png", page: "LSPD" },
                { id: 3, appName: "FIB", icon: "lspd.png", page: "FIB" },
                { id: 4, appName: "DRIVING", icon: "lspd.png", page: "DRIVING" },
                { id: 5, appName: "GOVERMENT", icon: "lspd.png", page: "GOVERMENT" },
                { id: 6, appName: "ARMY", icon: "lspd.png", page: "ARMY" },
                { id: 7, appName: "SPECIAL", icon: "lspd.png", page: "SPECIAL" },
                { id: 99, appName: "SUPPORT", icon: "lspd.png", page: "SUPPORT" },
                ],*/
                time: "",
                clock: "",
                date: "",
            }
        },
        methods: {
            show: function (window, data = null) {
                this.window = window
                this.data = data
            },
            // ICONS-v2 15.12.2026: neue, eigene Tablet-Symbole (icons/v2/laptop/<Basisname>.svg, laptopApps/laptop-icon.js)
            path: function (img) {
                return laptopIcon(img)
            },
            // Fehlende Bilder: neutrales Symbol (ICONS-v2: Darknet-Symbol aus v2)
            iconFallback: function (e) {
                if (!e.target.src.endsWith(LAPTOP_ICON_FALLBACK)) e.target.src = LAPTOP_ICON_FALLBACK
            },
            mainPage: function () {
                this.window = ""
                this.page = false
                this.getTime()
            },
            showApp: function (page) {
				this.page = true
				this.window = page
            },
            // TABLETAPPS 15.12.2026: andere App öffnen – nur Apps, die der Server für diesen Spieler in die Liste gesetzt hat
            openApp: function (page, args = null) {
                if (!Array.isArray(this.apps) || !this.apps.some((a) => a.page === page)) return false
                this.appArgs = Object.assign({}, this.appArgs, { [page]: args })
                this.page = true
                this.window = page
                return true
            },
            takeAppArgs: function (page) {
                const args = this.appArgs[page] || null
                if (args) {
                    const rest = Object.assign({}, this.appArgs)
                    delete rest[page]
                    this.appArgs = rest
                }
                return args
            },
            getTime: function () {
                const now = new Date()
                this.time = now.toLocaleString("de-DE")
                this.clock = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
                this.date = now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })
            },
            setGiftsData: function (json) {
                try {
                    this.giftsData = json ? JSON.parse(json) : null
                } catch (e) {
                    this.giftsData = null
                }
            }
        },
        components: {
            LSPD,
            FIB,
            LSMC,
            DARKNET,
            DRIVING,
            SUPPORT,
            COMPANY,
            VEHICLES,
            GOVERMENT,
            ARMY,
            SPECIAL,
            EMAIL,
            GIFTS,
            STREIFEN,
            MARKET,
            JUSTICE,
            CONTRACTS,
            SOCIAL,
            STREIFENAPP,
            EINSATZAPP,
            AKTEAPP,
        },
        mounted: function () {
            this.getTime()
            this._onGiftsData = (e) => {
                if (e && e.detail) {
                    this.giftsData = e.detail
                }
            }
            window.addEventListener('laptop_gifts_setData', this._onGiftsData)
        },
        beforeDestroy: function () {
            clearInterval(this.clockTimer)
            if (this._onGiftsData) {
                window.removeEventListener('laptop_gifts_setData', this._onGiftsData)
            }
        },
        created: function () {
            this.clockTimer = setInterval(this.getTime, 1000);
        },
    })
</script>

<style scoped src="../../style/laptop.css"></style>
<style scoped src="../../style/scrollbar_laptop.css"></style>
<style scoped>
/* Maus verlässt das Gerät → durchsichtig; beim Zurückfahren sofort wieder deckend. Beide Designs. */
.lap_pos { transition: opacity 0.2s ease; }
.lap_pos.lap_faded { opacity: 0.35; }
/* TABFADE 15.12.2026 (Betreiber: „Das tablet soll ab dem richtigen bereich transparent werden beim alten ui tablet“):
   Das Bild des alten Tablets (laptop.png, 2071 × 1348) füllt den 140 × 86 vh großen Rahmen per „cover“, das Gerät selbst
   liegt aber nur in x 227–1849 / y 0–1081 px – links und rechts je ~15 vh, unten ~13 vh sind durchsichtig. Bisher zählte
   der ganze Rahmen als „Maus auf dem Tablet“. Jetzt reagiert nur das sichtbare Gerät (.lap_hit, Maße aus dem Bild:
   140 vh / 2071 px → links 15,35 vh, Breite 109,7 vh, Höhe 73,1 vh) plus alles, was darauf liegt (#laptop usw.). */
body:not(.theme-new-tablet) .lap_pos,
body:not(.theme-new-tablet) .lap_laptop { pointer-events: none; }
body:not(.theme-new-tablet) .lap_pos > *:not(.lap_laptop),
body:not(.theme-new-tablet) .lap_hit { pointer-events: auto; }
.lap_hit { position: absolute; left: 15.35vh; top: 0; width: 109.7vh; height: 73.1vh; }
/* Design „Neu“: Tablet statt Laptop – CSS-Gehäuse um denselben Bildschirm (102 × 66 vh, Apps bleiben unverändert),
   Startbildschirm mit Uhr, Dock unten, Ein-/Ausblenden. Alt bleibt unverändert. */
body.theme-new-tablet [data-slide="tablet"] { animation: tab_in 0.38s cubic-bezier(0.2, 0.9, 0.25, 1.04); }
body.theme-new-tablet [data-slide="tablet"].iv-out { animation: tab_out 0.24s ease-in forwards; pointer-events: none; }
@keyframes tab_in {
    from { transform: translate(-50%, -42%) scale(0.96); opacity: 0; }
    to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}
@keyframes tab_out {
    from { transform: translate(-50%, -50%) scale(1); opacity: 1; }
    to { transform: translate(-50%, -42%) scale(0.96); opacity: 0; }
}
body.theme-new-tablet .lap_laptop {
    width: 130vh;
    height: 72vh;
    background: #0f1015;
    border-radius: 3.6vh;
    box-shadow: 0 0 0 0.25vh #3c3f48, 0 0 0 0.35vh #17181d, 0 3vh 7vh rgba(0, 0, 0, 0.6);
    position: relative;
}
body.theme-new-tablet .tab_cam {
    position: absolute;
    top: 1.05vh;
    left: 50%;
    width: 0.9vh;
    height: 0.9vh;
    margin-left: -0.45vh;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #2b3a5c, #05070c 70%);
}
/* Breiter als der alte Laptop (124 statt 102 vh) – mehr Platz für Support-/Adminpanel und Fraktions-Apps */
body.theme-new-tablet #laptop,
body.theme-new-tablet .lap_laptop_bg,
body.theme-new-tablet .lap_laptop_bottom_bar,
body.theme-new-tablet .lap_laptop_bottom_content { width: 124vh; }
body.theme-new-tablet #laptop {
    left: 3vh;
    top: 3vh;
    margin: 0;
    border-radius: 1.6vh;
    background: radial-gradient(ellipse at 10% 0%, rgba(79, 108, 130, 0.45), transparent 55%),
        radial-gradient(ellipse at 100% 100%, rgba(150, 95, 210, 0.35), transparent 55%),
        linear-gradient(160deg, #121a33 0%, #0a0e1a 100%);
}
body.theme-new-tablet .lap_laptop_bg:not(.tab_app) { background: transparent; }
body.theme-new-tablet .tab_app { animation: tab_app 0.2s ease-out; }
@keyframes tab_app {
    from { transform: scale(0.97); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
}
body.theme-new-tablet .lap_laptop_content_home { padding: 5vh 6vh 0; }
body.theme-new-tablet .tab_widget { color: #fff; margin-bottom: 3.5vh; }
body.theme-new-tablet .tab_clock { font-size: 7vh; font-weight: 200; line-height: 1; }
body.theme-new-tablet .tab_date { margin-top: 0.8vh; font-size: 1.7vh; opacity: 0.75; }
/* ICONS-v2 15.12.2026 (Betreiber: Tablet-Symbole „viel zu groß“): Symbol ≈ 60 % (7.6vh → 4.6vh), Spalte 9vh → 8vh.
   Bei 16:9 ist das Raster hier 112vh breit → 11 statt bisher 9 Spalten (Vorschau 1920×1080 gemessen) */
body.theme-new-tablet .tab_grid { gap: 2.2vh 2.4vh; }
body.theme-new-tablet .lap_laptop_app_spacer {
    margin: 0;
    width: 8vh;
    align-items: center;
    cursor: pointer;
}
body.theme-new-tablet .lap_laptop_icon {
    width: 4.6vh;
    height: 4.6vh;
    border-radius: 1.15vh;
    object-fit: cover;
    box-shadow: 0 0.4vh 1vh rgba(0, 0, 0, 0.4);
    transition: transform 0.12s ease;
}
body.theme-new-tablet .lap_laptop_app_spacer:hover .lap_laptop_icon { transform: scale(1.06); }
body.theme-new-tablet .lap_laptop_app_spacer:active .lap_laptop_icon { transform: scale(0.95); }
body.theme-new-tablet .lap_laptop_icon_text {
    background: none;
    margin-top: 0.55vh;
    font-size: 1.05vh;
    color: rgba(255, 255, 255, 0.92);
    text-shadow: 0 0.1vh 0.4vh rgba(0, 0, 0, 0.6);
    white-space: nowrap;
    /* ICONS-v2: lange Namen (z. B. Gruppierungen) nicht in die Nachbarspalte laufen lassen */
    display: block;
    max-width: 8vh;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: center;
}
/* Dock */
body.theme-new-tablet .lap_laptop_bottom_content {
    background: rgba(8, 10, 16, 0.55);
    backdrop-filter: blur(1.2vh);
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    align-items: center;
}
body.theme-new-tablet .lap_laptop_bottom_icon {
    background: rgba(255, 255, 255, 0.1);
    color: #fff;
    border-radius: 0.9vh;
    width: 3vh;
    height: 3vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    transition: background 0.12s ease;
}
body.theme-new-tablet .lap_laptop_bottom_icon:hover { background: rgba(255, 255, 255, 0.2); }
body.theme-new-tablet .lap_laptop_bottom_right { align-items: center; gap: 1.4vh; }
body.theme-new-tablet .tab_status { display: flex; gap: 0.9vh; color: rgba(255, 255, 255, 0.8); font-size: 1.3vh; }
body.theme-new-tablet .lap_laptop_bottom_time { color: rgba(255, 255, 255, 0.85); }
</style>
