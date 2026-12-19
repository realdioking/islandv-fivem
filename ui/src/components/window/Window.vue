<template>
    <transition :css="false" @leave="leave">
        <component :is="window" :data="data" ref="current"></component>
    </transition>
</template>

<script>
    import Components from "../components"
    import Animation from "./Animation"
    import Atm from "./Atm"
    import Barber from "./Barber"
    import Boombox from "./Boombox"
    import Broker from "./Broker"
    import Carpainting from "./Carpainting"
    import Carplates from "./Carplates"
    import CharacterClothMenu from "./CharacterClothMenu"
    import ClothChange from "./ClothChange"
    import ClothShop from "./ClothShop"
    import CreateChar from "./CreateChar"
    import CreateCompany from "./CreateCompany"
    import Deathscreen from "./Deathscreen"
    import Eject from "./Eject"
    import Fractionbank from "./Fractionbank"
    import Fuelstation from "./Fuelstation"
    import Funk from "./Funk"
    import Garage from "./Garage"
    import House from "./House"
    import Inventory from "./Inventory"
    import Laptop from "./Laptop"
    import Lifeinvader from "./Lifeinvader"
    import KeySystem from "./KeySystem"
    import Login from "./Login"
    import NativeUI from "./NativeUI"
    import Roulette from "./Roulette"
    import Shop from "./Shop"
    import Shoprob from "./Shoprob"
    import Smartphone from "./Smartphone"
    import Storage from "./Storage"
    import Tattoostudio from "./Tattoostudio"
    import Taxi from "./Taxi"
    import Tuning from "./Tuning"
    import XMenu from "./XMenu"
    import Vehicleshop from "./Vehicleshop"
    import Wedding from "./Wedding"
    import Payment from "./Payment"
    import PaymentSelection from "./PaymentSelection"
    import BusinessControl from "./BusinessControl"
    import Oilpump from "./Oilpump"
    import InformationText from "./InformationText"
    import CharSelect from "./CharSelect"
    import Slots from "./Slots"
    import Amount from "./Amount"
    import OverviewGoods from "./OverviewGoods"
    import NeonWindow from "./NeonWindow"
    import ColoredHeadlights from "./ColoredHeadlights"
    import PaintballLobbyMenu from "./PaintballLobbyMenu"
    import AmmoMinigame from "./AmmoMinigame"
    import RightsPanel from "./RightsPanel"
    import BalancePanel from "./BalancePanel"
    import SettingsPanel from "./SettingsPanel"
    import FractionVehicles from "./FractionVehicles"
    import TestChecklist from "./TestChecklist"
    import CommandHelp from "./CommandHelp"
    import Trade from "./Trade"
    import { WALK_WINDOW_NAMES } from "../../../../src/shared/walk-windows.js"
    import { CAM_DRAG_WINDOW_NAMES } from "../../../../src/shared/cam-drag-windows.js"

    /*
     * Schließen per Tastatur (Port-Ergänzung): ESC, Backspace (nicht beim Tippen) und die Taste, mit der das Fenster
     * geöffnet wurde. Solange ein Fenster mit Mauszeiger offen ist, liegt die Tastatur bei der Oberfläche – die
     * Spieltasten (I, F2 …) erreichen das Spiel dann nicht, deshalb wird hier abgefangen.
     */
    // Öffnungstasten (Standardbelegung)
    const TOGGLE_KEYS = { Inventory: "i", Smartphone: "F2", Laptop: "F3", Funk: "F4", Animation: "F5" }
    // Diese Fenster schließt der Client (Server bekommt dabei sein Stop-Signal, z. B. press_f2_stop)
    const CLIENT_CLOSE = ["Inventory", "Smartphone", "Laptop", "Funk", "Animation"]
    // Fenster, mit denen man weiterlaufen kann – gemeinsame Liste mit Client core/nui.ts (13.12.2026: vorher ohne CharacterClothMenu)
    const WALK_WINDOWS = WALK_WINDOW_NAMES
    // Nicht per Taste schließbar (Pflichtfenster oder eigene Tastenlogik)
    const NO_KEY_CLOSE = ["Login", "CharSelect", "CreateChar", "Deathscreen", "AmmoMinigame", "XMenu"]
    // Tasten, die das Fenster schon selbst behandelt (sonst doppelt)
    const OWN_KEYS = {
        NativeUI: ["Escape", "Backspace"],
        Boombox: ["Escape"],
        CharacterClothMenu: ["Escape"],
        ClothChange: ["Escape"],
        ClothShop: ["Escape"],
        House: ["Escape"],
        Chat: ["Escape"]
    }
    // Abbrechen statt nur ausblenden, wo der Server auf eine Antwort wartet
    const CLOSE_METHOD = { Amount: "exit", PaymentSelection: "cancel" }
    const DEFAULT_METHODS = ["close", "exit", "ExitGarage", "ExitHouseMenu"]

    // Phase 4 (Design „Neu“): Handy und Tablet gleiten beim Wegstecken hinaus; alle anderen Fenster schließen sofort
    const LEAVE_MS = 260

    function phoneIslandPeek() {
        const pi = window.components && window.components.PhoneIsland
        return !!(pi && pi.peek)
    }

    /*
     * CAMDRAG 19.12.2026: Rechte Maustaste auf freier Fläche (nicht auf dem Fenster) gedrückt halten dreht die Kamera
     * (Client core/nui.ts setCamDrag). „Fenster“ = ein Element mit sichtbarem Hintergrund, Rahmen, Bild, Bedienelement
     * oder eigenem Text auf dem Weg vom Klickziel bis zum Fenster-Wurzelelement – die Wurzel und ihre Hülle (Bootstrap-
     * Zeilen/-Spalten, Positionierungs-Container) sind durchsichtig und zählen als freie Fläche.
     */
    const UI_TAGS = ["button", "input", "select", "textarea", "a", "img", "svg", "label", "video", "canvas", "i"]
    function isVisibleBox(el) {
        const st = window.getComputedStyle(el)
        if (st.backgroundImage && st.backgroundImage !== "none") return true
        const m = /rgba?\(([^)]+)\)/.exec(st.backgroundColor || "")
        if (m) {
            const parts = m[1].split(",")
            if (parts.length < 4 || parseFloat(parts[3]) > 0) return true
        }
        return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(st["border" + side + "Width"]) > 0 && st["border" + side + "Style"] !== "none")
    }
    function hasOwnText(el) {
        for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim() !== "") return true
        return false
    }
    function hitsWindow(target) {
        for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
            if (el.id === "app") return false
            if (UI_TAGS.includes((el.tagName || "").toLowerCase()) || hasOwnText(el) || isVisibleBox(el)) return true
        }
        return false
    }

    function isTyping(target) {
        if (!target) return false
        const tag = (target.tagName || "").toLowerCase()
        return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable === true
    }

    export default Components.register({
        name: "Windows",
        data: function () {
            return {
                window: "",
                data: {},
                camDrag: false
            }
        },
        methods: {
            leave: function (el, done) {
                // ISLAND2 15.12.2026: Design „Alt“ nur das Handy und nur, wenn die Island danach übernimmt
                // UIAREA 16.12.2026: Design je Bereich – data-slide (phone/tablet) = Bereich, Klasse theme-new-<bereich>
                const slide = el.querySelector && el.querySelector("[data-slide]")
                if (!slide) return done()
                const isNew = document.body.classList.contains("theme-new-" + slide.dataset.slide)
                if (!isNew && !(slide.dataset.slide === "phone" && phoneIslandPeek())) return done()
                // Handy: nur bis zur Island zurück, wenn sie gleich übernimmt (Anruf/Nachricht), sonst ganz hinaus
                if (slide.dataset.slide === "phone") slide.classList.toggle("spn_full", !phoneIslandPeek())
                slide.classList.add("iv-out")
                setTimeout(done, LEAVE_MS)
            },
            show: function (window, data = null) {
                this.stopCamDrag()
                this.data = data
                this.window = window
                // Handy, Tablet, Funk, Animationen, Kleidung: Spieler darf damit laufen (Client modules/controls.ts) – nicht festsetzen
                if (!WALK_WINDOWS.includes(window)) mp.trigger("player_freeze", true)
            },
            /** Fenster schließen wie über seinen Schließen-Knopf; true, wenn etwas geschlossen wurde */
            keyClose: function () {
                const name = this.window
                if (!name || NO_KEY_CLOSE.includes(name)) return false
                if (CLIENT_CLOSE.includes(name)) {
                    mp.trigger("window_keyClose", name)
                    return true
                }
                const inst = this.$refs.current
                if (!inst) return false
                const methods = CLOSE_METHOD[name] ? [CLOSE_METHOD[name]] : DEFAULT_METHODS
                for (const m of methods) {
                    if (typeof inst[m] === "function") {
                        inst[m]()
                        return true
                    }
                }
                return false
            },
            stopCamDrag: function () {
                if (!this.camDrag) return
                this.camDrag = false
                mp.trigger("ui_camDrag", false)
            },
            onMouseDown: function (event) {
                if (event.button !== 2 || !CAM_DRAG_WINDOW_NAMES.includes(this.window) || hitsWindow(event.target)) return
                event.preventDefault()
                this.camDrag = true
                mp.trigger("ui_camDrag", true)
            },
            onMouseUp: function (event) {
                if (event.button === 2) this.stopCamDrag()
            },
            onContextMenu: function (event) {
                if (CAM_DRAG_WINDOW_NAMES.includes(this.window)) event.preventDefault()
            },
            onKeyDown: function (event) {
                if (!this.window || event.repeat) return
                const key = event.key
                const own = OWN_KEYS[this.window] || []
                if (own.includes(key)) return
                const toggle = TOGGLE_KEYS[this.window]
                let match = key === "Escape"
                if (key === "Backspace" && !isTyping(event.target)) match = true
                if (toggle && !isTyping(event.target) && (key === toggle || key.toLowerCase() === toggle.toLowerCase())) match = true
                if (match && this.keyClose()) event.preventDefault()
            }
        },
        mounted: function () {
            window.addEventListener("keydown", this.onKeyDown)
            window.addEventListener("mousedown", this.onMouseDown)
            window.addEventListener("mouseup", this.onMouseUp)
            window.addEventListener("contextmenu", this.onContextMenu)
            window.addEventListener("blur", this.stopCamDrag)
        },
        destroyed: function () {
            window.removeEventListener("keydown", this.onKeyDown)
            window.removeEventListener("mousedown", this.onMouseDown)
            window.removeEventListener("mouseup", this.onMouseUp)
            window.removeEventListener("contextmenu", this.onContextMenu)
            window.removeEventListener("blur", this.stopCamDrag)
        },
        components: {
            Animation,
            Atm,
            Amount,
            Barber,
            Boombox,
            Broker,
            BusinessControl,
            Carpainting,
            Carplates,
            CharacterClothMenu,
            CharSelect,
            ClothChange,
            ClothShop,
            CreateChar,
            CreateCompany,
            Deathscreen,
            Eject,
            Fractionbank,
            Fuelstation,
            Funk,
            Garage,
            House,
            Inventory,
            KeySystem,
            Laptop,
            Lifeinvader,
            Login,
            NativeUI,
            Roulette,
            Shop,
            Shoprob,
            Smartphone,
            Storage,
            Tattoostudio,
            Taxi,
            Tuning,
            XMenu,
            Vehicleshop,
            Wedding,
            Payment,
            PaymentSelection,
            InformationText,
            Oilpump,
            Slots,
            OverviewGoods,
            NeonWindow,
            ColoredHeadlights,
            PaintballLobbyMenu,
            AmmoMinigame,
            RightsPanel,
            BalancePanel,
            SettingsPanel,
            FractionVehicles,
            TestChecklist,
            CommandHelp,
            Trade
        }
    })
</script>

<style>
    /* Vue-3-Migration Schritt 1 (14.12.2026): ohne `scoped` – vue-loader 15 hat @import-Dateien nie mit dem Scope versehen
       (global, z. B. bootstrap/Font Awesome für alle Fenster); Vite würde sie im scoped-Block mit-scopen. Der Block enthält
       nur @import, die Komponente hatte also nie eigene scoped-Regeln. */
    @import "../../style/bootstrap.css";
    @import "../../style/bootstrap-grid.css";
    @import "../../style/font.css";
    @import "../../style/fontawesome.css";
    @import "../../style/core.css";
    @import "../../style/theme/gen/core.css";
    @import "../../style/theme/windows/core.css";
</style>