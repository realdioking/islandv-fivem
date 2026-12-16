<template>
    <!-- PHONE2 16.12.2026 (Betreiberwunsch): Handy-App „Wo ist?“ – Standorte der Personen, die ihren Standort mit mir teilen
         (server phone/whereis.ts). Reiter Karte / Personen / Teilen; Positionen nur vom Server, Abfrage nur solange offen. -->
    <div class="sp_phone_bg_sub wi">
        <div class="d-flex flex-row sp_phone_content_head">
            <div class="sp_phone_sub_cat2 flex-fill">Wo ist?</div>
        </div>

        <!-- Karte -->
        <div v-show="tab === 'map'" class="wi_body">
            <div ref="map" class="wi_map" :class="'wi_map_' + style" @wheel.prevent="onWheel" @mousedown="startDrag">
                <div class="wi_layer" :style="layerStyle">
                    <img v-if="mapImage && !imageMissing[style]" class="wi_img" :src="mapImage" alt="" draggable="false" @error="markMissing(style)">
                    <div v-else class="wi_grid"></div>
                    <div v-if="self" class="wi_self" :style="pinStyle(self)" title="Du"></div>
                    <div v-for="p in visible" :key="p.id" class="wi_pin" :class="{ wi_pin_sel: p.id === selected }" :style="pinStyle(p)" :title="p.name" @click.stop="select(p)">
                        <span class="wi_pin_avatar" :style="{ background: colorOf(p.id) }">{{ initial(p.name) }}</span>
                    </div>
                </div>
                <div class="wi_styles" @mousedown.stop>
                    <button v-for="s in styles" :key="s[0]" class="wi_style" :class="{ wi_style_on: style === s[0] }" @click="style = s[0]">{{ s[1] }}</button>
                </div>
                <div class="wi_zoom" @mousedown.stop>
                    <button class="wi_zoom_btn" title="Vergrößern" @click="zoomBy(1.5)"><i class="fas fa-plus"></i></button>
                    <button class="wi_zoom_btn" title="Verkleinern" @click="zoomBy(1 / 1.5)"><i class="fas fa-minus"></i></button>
                    <button class="wi_zoom_btn" title="Ganze Karte" @click="fit()"><i class="fas fa-expand"></i></button>
                </div>
                <div v-if="!hasImage" class="wi_hint">Raster ohne Kartenbild</div>
            </div>
            <div class="wi_chips" v-dragscroll.x="true">
                <div v-if="!accepted.length" class="wi_chips_empty">Noch teilt niemand seinen Standort mit dir.</div>
                <button v-for="p in accepted" :key="p.id" class="wi_chip" :class="{ wi_chip_sel: p.id === selected }" @click="select(p)">
                    <span class="wi_chip_avatar" :style="{ background: colorOf(p.id) }">{{ initial(p.name) }}</span>
                    <span class="wi_chip_text">
                        <span class="wi_chip_name">{{ p.name }}</span>
                        <span class="wi_chip_state" :class="'wi_state_' + stateOf(p)">{{ stateText(p) }}</span>
                    </span>
                </button>
            </div>
        </div>

        <!-- Personen: wer seinen Standort mit mir teilt -->
        <div v-if="tab === 'people'" v-dragscroll="true" class="sp_phone_content_sub wi_list">
            <div v-if="pending.length" class="wi_section">Anfragen</div>
            <div v-for="p in pending" :key="'r' + p.id" class="wi_row">
                <span class="wi_chip_avatar" :style="{ background: colorOf(p.id) }">{{ initial(p.name) }}</span>
                <span class="wi_row_text"><span class="wi_chip_name">{{ p.name }}</span><span class="wi_row_sub">möchte teilen</span></span>
                <button class="wi_btn wi_btn_ok" @click="accept(p.id)">Annehmen</button>
                <button class="wi_btn wi_btn_no" @click="decline(p.id)">Ablehnen</button>
            </div>
            <div class="wi_section">Teilen mit dir</div>
            <div v-if="!accepted.length" class="wi_empty">Niemand. Freigaben kommen über „Standort teilen“ im Kontakt einer anderen Person.</div>
            <div v-for="p in accepted" :key="'a' + p.id" class="wi_row">
                <span class="wi_chip_avatar" :style="{ background: colorOf(p.id) }">{{ initial(p.name) }}</span>
                <span class="wi_row_text"><span class="wi_chip_name">{{ p.name }}</span><span class="wi_row_sub" :class="'wi_state_' + stateOf(p)">{{ stateText(p) }}</span></span>
                <button v-if="p.signal" class="wi_btn" title="Auf der Karte zeigen" @click="showOnMap(p)"><i class="fas fa-map-marker-alt"></i></button>
                <button class="wi_btn wi_btn_no" @click="confirmOr('hide' + p.id, () => decline(p.id))">{{ confirm === 'hide' + p.id ? 'Sicher?' : 'Entfernen' }}</button>
            </div>
        </div>

        <!-- Teilen: wem ich meinen Standort freigebe -->
        <div v-if="tab === 'share'" v-dragscroll="true" class="sp_phone_content_sub wi_list">
            <div class="wi_section">Mein Standort ist freigegeben für</div>
            <div v-if="!sharing.length" class="wi_empty">Niemanden.</div>
            <div v-for="s in sharing" :key="'s' + s.id" class="wi_row">
                <span class="wi_chip_avatar" :style="{ background: colorOf(s.id) }">{{ initial(s.name) }}</span>
                <span class="wi_row_text"><span class="wi_chip_name">{{ s.name }}</span><span class="wi_row_sub">{{ s.accepted ? 'Sieht deinen Standort' : 'Wartet auf Annahme' }}</span></span>
                <button class="wi_btn wi_btn_no" @click="confirmOr('revoke' + s.id, () => revoke(s.id))">{{ confirm === 'revoke' + s.id ? 'Sicher?' : 'Entziehen' }}</button>
            </div>
            <div class="wi_section">Freigeben ({{ sharing.length }}/{{ maxShares }})</div>
            <div class="d-flex flex-row wi_add">
                <input v-model="addNumber" class="wi_input" type="text" inputmode="numeric" maxlength="10" placeholder="Telefonnummer">
                <button class="wi_btn wi_btn_ok" :disabled="!validNumber(addNumber)" @click="share(addNumber)">Teilen</button>
            </div>
            <div v-for="c in shareCandidates" :key="'c' + c.id" class="wi_row wi_row_small">
                <span class="wi_chip_avatar" :style="{ background: colorOf(c.number) }">{{ initial(c.name) }}</span>
                <span class="wi_row_text"><span class="wi_chip_name">{{ c.name }}</span><span class="wi_row_sub">{{ c.number }}</span></span>
                <button class="wi_btn" @click="share(c.number)">Teilen</button>
            </div>
        </div>

        <!-- Reiter unten -->
        <div class="d-flex flex-row wi_tabs">
            <button v-for="t in tabs" :key="t.id" class="wi_tab" :class="{ wi_tab_on: tab === t.id }" @click="setTab(t.id)">
                <i :class="t.icon"></i>
                <span>{{ t.label }}<span v-if="t.id === 'people' && pending.length" class="wi_badge">{{ pending.length }}</span></span>
            </button>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import { dragscroll } from 'vue-dragscroll'

    /**
     * Kartenbereich in Weltkoordinaten (GTA-Meter), auf den die Kartenbilder abgebildet werden. Ohne Kartenbild zeigt die
     * App ein Raster (1 Kästchen = 1 km) in diesem Bereich. Eigene Kartenbilder: ui/public/map/whereis_<game|sat|print>.webp,
     * deren Ränder genau diesem Bereich entsprechen müssen (sonst MAP_BOUNDS anpassen).
     */
    const MAP_BOUNDS = { minX: -4500, maxX: 4700, minY: -4300, maxY: 8500 }
    const MIN_ZOOM = 1
    const MAX_ZOOM = 8
    const COLORS = ["#e8902a", "#2f8f52", "#2f6fb3", "#6b5bd6", "#c2410c", "#1c8c86", "#9b1c31", "#b8860b"]

    export default Windows.register({
        name: 'whereis',
        directives: { 'dragscroll': dragscroll },
        props: { data: String },
        data() {
            return {
                tab: "map",
                tabs: [
                    { id: "map", label: "Karte", icon: "fas fa-map-marker-alt" },
                    { id: "people", label: "Personen", icon: "fas fa-user-friends" },
                    { id: "share", label: "Teilen", icon: "fas fa-share-alt" },
                ],
                styles: [["game", "Spiel"], ["sat", "Sat"], ["print", "Print"]],
                style: "game",
                imageMissing: {},
                people: [],
                sharing: [],
                self: null,
                interval: 5,
                maxShares: 20,
                contacts: [],
                selected: 0,
                confirm: "",
                addNumber: "",
                zoom: 1,
                offsetX: 0,
                offsetY: 0,
                baseW: 0,
                baseH: 0,
                drag: null,
                timer: null,
            }
        },
        computed: {
            accepted() { return this.people.filter(p => p.accepted) },
            pending() { return this.people.filter(p => !p.accepted) },
            visible() { return this.accepted.filter(p => p.signal && p.x !== null && p.y !== null) },
            mapImage() { return "map/whereis_" + this.style + ".webp" },
            hasImage() { return !this.imageMissing[this.style] },
            layerStyle() {
                return {
                    width: this.baseW + "px",
                    height: this.baseH + "px",
                    transform: "translate(" + this.offsetX + "px, " + this.offsetY + "px) scale(" + this.zoom + ")",
                    "--wi-inv": 1 / this.zoom,
                }
            },
            shareCandidates() {
                const shared = new Set(this.sharing.map(s => Number(s.number)))
                return this.contacts.filter(c => Number(c.number) > 0 && !shared.has(Number(c.number)))
            },
        },
        methods: {
            accept(id) { mp.trigger("whereis_accept", id) },
            decline(id) { mp.trigger("whereis_decline", id) },
            revoke(id) { mp.trigger("whereis_revoke", id) },
            setTab(id) { this.tab = id; this.confirm = ""; if (id === "share") mp.trigger("smartphone_requestContacts"); if (id === "map") this.$nextTick(() => this.measure()) },
            initial(name) { const t = String(name == null ? "" : name).trim(); return t ? t.charAt(0).toUpperCase() : "#" },
            colorOf(id) { return COLORS[Math.abs(Number(id) || 0) % COLORS.length] },
            stateOf(p) { return !p.online ? "off" : p.signal ? "on" : "nosignal" },
            stateText(p) { return !p.online ? "Offline" : p.signal ? "Online" : "Kein Signal" },
            validNumber(v) { return /^\d{1,10}$/.test(String(v).trim()) && Number(v) > 0 && Number(v) <= 2147483647 },
            share(number) {
                if (!this.validNumber(number)) return
                mp.trigger("whereis_share", Number(String(number).trim()))
                this.addNumber = ""
            },
            confirmOr(key, fn) {
                if (this.confirm !== key) { this.confirm = key; return }
                this.confirm = ""
                fn()
            },
            markMissing(style) { this.imageMissing = Object.assign({}, this.imageMissing, { [style]: true }) },
            /* ---------- Daten ---------- */
            setWhereis(d) {
                if (!d || !Array.isArray(d.people) || !Array.isArray(d.sharing)) return
                this.people = d.people
                this.sharing = d.sharing
                this.self = d.self && typeof d.self.x === "number" ? d.self : null
                this.maxShares = Number(d.maxShares) || this.maxShares
                const iv = Math.max(2, Number(d.interval) || 5)
                if (iv !== this.interval || !this.timer) { this.interval = iv; this.startPolling() }
            },
            setContactData(list) {
                this.contacts = Array.isArray(list) ? list : []
            },
            startPolling() {
                if (this.timer) clearInterval(this.timer)
                this.timer = setInterval(() => mp.trigger("whereis_request"), this.interval * 1000)
            },
            cleanup() {
                if (this.timer) clearInterval(this.timer)
                this.timer = null
                this.endDrag()
                window.removeEventListener("resize", this.measure)
            },
            /* ---------- Karte ---------- */
            toPercent(x, y) {
                const b = MAP_BOUNDS
                return { left: ((x - b.minX) / (b.maxX - b.minX)) * 100, top: ((b.maxY - y) / (b.maxY - b.minY)) * 100 }
            },
            pinStyle(p) {
                const q = this.toPercent(p.x, p.y)
                return { left: q.left + "%", top: q.top + "%" }
            },
            measure() {
                const el = this.$refs.map
                if (!el || !el.clientHeight) return
                const b = MAP_BOUNDS
                const ratio = (b.maxX - b.minX) / (b.maxY - b.minY)
                this.baseH = el.clientHeight
                this.baseW = this.baseH * ratio
                if (this.zoom === 1) this.fit()
            },
            fit() {
                const el = this.$refs.map
                if (!el) return
                this.zoom = 1
                this.offsetX = (el.clientWidth - this.baseW) / 2
                this.offsetY = 0
            },
            clamp() {
                const el = this.$refs.map
                if (!el) return
                const w = this.baseW * this.zoom
                const h = this.baseH * this.zoom
                const cw = el.clientWidth
                const ch = el.clientHeight
                this.offsetX = w <= cw ? (cw - w) / 2 : Math.min(0, Math.max(cw - w, this.offsetX))
                this.offsetY = h <= ch ? (ch - h) / 2 : Math.min(0, Math.max(ch - h, this.offsetY))
            },
            zoomAt(factor, cx, cy) {
                const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor))
                const f = next / this.zoom
                this.offsetX = cx - (cx - this.offsetX) * f
                this.offsetY = cy - (cy - this.offsetY) * f
                this.zoom = next
                this.clamp()
            },
            zoomBy(factor) {
                const el = this.$refs.map
                if (el) this.zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2)
            },
            onWheel(e) {
                const r = this.$refs.map.getBoundingClientRect()
                this.zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top)
            },
            startDrag(e) {
                if (e.button !== 0) return
                this.drag = { x: e.clientX, y: e.clientY, ox: this.offsetX, oy: this.offsetY }
                window.addEventListener("mousemove", this.onDrag)
                window.addEventListener("mouseup", this.endDrag)
            },
            onDrag(e) {
                if (!this.drag) return
                this.offsetX = this.drag.ox + (e.clientX - this.drag.x)
                this.offsetY = this.drag.oy + (e.clientY - this.drag.y)
                this.clamp()
            },
            endDrag() {
                this.drag = null
                window.removeEventListener("mousemove", this.onDrag)
                window.removeEventListener("mouseup", this.endDrag)
            },
            /** Person auswählen und auf der Karte mittig zeigen (mit Zoom) */
            select(p) {
                this.selected = p.id
                if (!p.signal || p.x === null) return
                const el = this.$refs.map
                if (!el) return
                if (this.zoom < 3) this.zoom = 3
                const q = this.toPercent(p.x, p.y)
                this.offsetX = el.clientWidth / 2 - (q.left / 100) * this.baseW * this.zoom
                this.offsetY = el.clientHeight / 2 - (q.top / 100) * this.baseH * this.zoom
                this.clamp()
            },
            showOnMap(p) {
                this.setTab("map")
                this.$nextTick(() => this.select(p))
            },
        },
        mounted() {
            mp.trigger("whereis_request")
            this.startPolling()
            window.addEventListener("resize", this.measure)
            this.$nextTick(() => this.measure())
        },
        beforeDestroy() { this.cleanup() },
        beforeUnmount() { this.cleanup() },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<!-- Design „Alt“ (Bestandsfarben der Handy-Apps) -->
<style scoped>
/* Raster der Bestands-Apps: Kopfzeile absolut oben (2.3vh + 3vh), Reiter unten über der Rundung */
.wi { position: relative; }
.wi_body { z-index: 11; position: absolute; top: 5.4vh; left: 0.7vh; width: 23.1vh; bottom: 5.9vh; display: flex; flex-direction: column; overflow: hidden; border-radius: 0.6vh; }
.wi_map { position: relative; flex: 1; min-height: 0; overflow: hidden; cursor: grab; background: #26282f; user-select: none; }
.wi_map:active { cursor: grabbing; }
.wi_layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.wi_img { width: 100%; height: 100%; display: block; pointer-events: none; }
.wi_grid { width: 100%; height: 100%; background-color: #1a1b1f; background-image: linear-gradient(rgba(175, 194, 208, 0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(175, 194, 208, 0.12) 1px, transparent 1px); background-size: calc(100% / 9.2) calc(100% / 12.8); }
.wi_map_sat .wi_grid { background-color: #1f2a1e; background-image: radial-gradient(rgba(90, 119, 63, 0.35) 1px, transparent 1px), linear-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.08) 1px, transparent 1px); background-size: 6px 6px, calc(100% / 9.2) calc(100% / 12.8), calc(100% / 9.2) calc(100% / 12.8); }
.wi_map_print .wi_grid { background-color: #e9e4d8; background-image: linear-gradient(rgba(0, 0, 0, 0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(0, 0, 0, 0.15) 1px, transparent 1px); background-size: calc(100% / 9.2) calc(100% / 12.8); }
.wi_pin, .wi_self { position: absolute; transform: translate(-50%, -50%) scale(var(--wi-inv)); }
.wi_pin { z-index: 2; cursor: pointer; }
.wi_pin_avatar { width: 3.2vh; height: 3.2vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.3vh; font-weight: 700; color: #fff; border: 0.3vh solid #fff; box-shadow: 0 0.3vh 0.8vh rgba(0, 0, 0, 0.5); }
.wi_pin_sel { z-index: 3; }
.wi_pin_sel .wi_pin_avatar { border-color: #4f99c3; }
.wi_self { z-index: 1; width: 1.4vh; height: 1.4vh; border-radius: 50%; background: #4f99c3; border: 0.25vh solid #fff; box-shadow: 0 0 0 0.6vh rgba(79, 153, 195, 0.3); }
.wi_styles { position: absolute; left: 0.8vh; top: 0.8vh; display: flex; gap: 0.2vh; padding: 0.25vh; border-radius: 0.4vh; background: rgba(0, 0, 0, 0.55); }
.wi_style { border: 0; border-radius: 0.3vh; padding: 0.35vh 0.9vh; font-size: 0.95vh; font-weight: 600; color: #afc2d0; background: transparent; cursor: pointer; outline: none; }
.wi_style_on { background: #4f6c82; color: #fff; }
.wi_zoom { position: absolute; right: 0.8vh; top: 0.8vh; display: flex; flex-direction: column; gap: 0.3vh; }
.wi_zoom_btn { width: 2.6vh; height: 2.6vh; border: 0; border-radius: 0.4vh; font-size: 0.95vh; color: #fff; background: rgba(0, 0, 0, 0.55); cursor: pointer; outline: none; }
.wi_hint { position: absolute; left: 0.8vh; bottom: 0.6vh; font-size: 0.8vh; color: rgba(255, 255, 255, 0.55); pointer-events: none; }
.wi_map_print .wi_hint { color: rgba(0, 0, 0, 0.55); }
.wi_chips { display: flex; gap: 0.6vh; padding: 0.7vh 0.8vh; overflow-x: auto; overflow-y: hidden; flex: none; }
.wi_chips::-webkit-scrollbar { display: none; }
.wi_chips_empty { font-size: 1vh; color: #afc2d0; padding: 0.6vh 0; }
.wi_chip { flex: none; display: flex; align-items: center; gap: 0.6vh; max-width: 15vh; padding: 0.4vh 1vh 0.4vh 0.4vh; border-radius: 3vh; border: 0.1vh solid rgba(0, 0, 0, 0.2); background: rgba(0, 0, 0, 0.45); color: #fff; cursor: pointer; outline: none; text-align: left; }
.wi_chip_sel { border-color: #4f99c3; }
.wi_chip_avatar { flex: none; width: 2.8vh; height: 2.8vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.15vh; font-weight: 700; color: #fff; }
.wi_chip_text, .wi_row_text { display: flex; flex-direction: column; min-width: 0; }
.wi_chip_name { font-size: 1.1vh; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wi_chip_state, .wi_row_sub { font-size: 0.9vh; color: #afc2d0; }
.wi_state_on { color: #71bd7a; }
.wi_state_nosignal { color: #b99c2c; }
.sp_phone_content_sub.wi_list { height: auto; max-height: none; bottom: 5.9vh; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; }
.wi_list::-webkit-scrollbar { display: none; }
.wi_section { font-size: 0.95vh; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08vh; color: #afc2d0; margin: 1vh 0 0.5vh; }
.wi_empty { font-size: 1vh; color: #afc2d0; margin-bottom: 0.4vh; }
.wi_row { display: flex; align-items: center; gap: 0.6vh; padding: 0.6vh; margin-bottom: 0.5vh; border-radius: 0.5vh; background: rgba(0, 0, 0, 0.35); color: #fff; }
.wi_row .wi_row_text { flex: 1; }
.wi_row_small { padding: 0.4vh 0.6vh; }
.wi_btn { flex: none; border: 0; border-radius: 0.3vh; padding: 0.35vh 0.7vh; font-size: 0.95vh; color: #fff; background: rgba(79, 108, 130, 0.85); cursor: pointer; outline: none; }
.wi_btn:disabled { opacity: 0.45; cursor: default; }
.wi_btn_ok { background: rgba(79, 130, 111, 0.95); }
.wi_btn_no { background: rgba(130, 79, 79, 0.9); }
.wi_add { gap: 0.5vh; margin-bottom: 0.6vh; }
.wi_input { flex: 1; min-width: 0; border: 0.1vh solid rgba(0, 0, 0, 0.2); border-radius: 0.3vh; padding: 0.4vh 0.7vh; font-size: 1.05vh; color: #fff; background: rgba(0, 0, 0, 0.35); outline: none; }
.wi_tabs { z-index: 20; position: absolute; left: 0.7vh; width: 23.1vh; bottom: 1.3vh; height: 4.4vh; border-radius: 0 0 2.4vh 2.4vh; overflow: hidden; border-top: 0.1vh solid rgba(255, 255, 255, 0.08); background: rgba(0, 0, 0, 0.45); }
.wi_tab { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.3vh; padding: 0; border: 0; background: transparent; color: #afc2d0; font-size: 0.95vh; cursor: pointer; outline: none; }
.wi_tab i { font-size: 1.4vh; }
.wi_tab_on { color: #fff; }
.wi_tab_on i { color: #4f99c3; }
.wi_badge { display: inline-block; min-width: 1.4vh; margin-left: 0.3vh; padding: 0 0.3vh; border-radius: 0.7vh; font-size: 0.8vh; line-height: 1.4vh; text-align: center; color: #fff; background: #c73232; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/whereis.css"></style>
<!-- Design „Neu“ (eigener Block – der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
body.theme-new-phone .sp_phone_content_sub.wi_list { bottom: 5.9vh; -webkit-mask-image: none; }
body.theme-new-phone .wi_map { background: var(--iv-bg); }
body.theme-new-phone .wi_styles { border-radius: 1.4vh; background: rgba(var(--iv-surface-rgb), 0.85); }
body.theme-new-phone .wi_style { border-radius: 1.2vh; color: var(--iv-muted); }
body.theme-new-phone .wi_style_on { background: var(--iv-accent); color: #fff; }
body.theme-new-phone .wi_zoom_btn { border-radius: 0.9vh; background: rgba(var(--iv-surface-rgb), 0.85); }
body.theme-new-phone .wi_pin_sel .wi_pin_avatar, body.theme-new-phone .wi_chip_sel { border-color: var(--iv-accent); }
body.theme-new-phone .wi_self { background: var(--iv-accent); box-shadow: 0 0 0 0.6vh rgba(var(--iv-accent-rgb), 0.3); }
body.theme-new-phone .wi_chips { background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent); }
body.theme-new-phone .wi_chip { border: 0.1vh solid var(--iv-border); background: rgba(var(--iv-surface-rgb), 0.9); }
body.theme-new-phone .wi_chip_state, body.theme-new-phone .wi_row_sub, body.theme-new-phone .wi_chips_empty, body.theme-new-phone .wi_section, body.theme-new-phone .wi_empty { color: var(--iv-muted); }
body.theme-new-phone .wi_state_on { color: var(--iv-success-light); }
body.theme-new-phone .wi_state_nosignal { color: var(--iv-warn-light); }
body.theme-new-phone .wi_row { border-radius: 1.2vh; border: 0.1vh solid var(--iv-border); background: rgba(var(--iv-surface-rgb), 0.55); }
body.theme-new-phone .wi_btn { border-radius: 0.9vh; background: rgba(var(--iv-text-rgb), 0.12); }
body.theme-new-phone .wi_btn_ok { background: var(--iv-accent); }
body.theme-new-phone .wi_btn_no { background: rgba(var(--iv-danger-rgb), 0.85); }
body.theme-new-phone .wi_input { border-radius: 0.9vh; border-color: var(--iv-border); background: rgba(var(--iv-surface-rgb), 0.55); }
body.theme-new-phone .wi_tabs { border-top-color: var(--iv-border); background: rgba(var(--iv-surface-rgb), 0.92); }
body.theme-new-phone .wi_tab { color: var(--iv-muted); }
body.theme-new-phone .wi_tab_on, body.theme-new-phone .wi_tab_on i { color: var(--iv-accent); }
body.theme-new-phone .wi_badge { background: var(--iv-danger); }
</style>
