<template>
    <div v-if="$theme.current !== 'new'" class="container-fluid">
        <div class="row">
            <div class="col-lg-12 d-flex">
                <div class="col-lg-2 d-flex flex-column barber_pos" id="sidebarRight" role="navigation">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
                    <div class="barber_sidebar sidebar-nav">
                        <div class="barber_title"><span class="barber_title_line">Friseur-Salon</span></div>
                        <div class="barber_content">
                            <div class="barber_content_title">Haare</div>
                            <div class="row barber_selection">
                                <div class="col-lg-3 barber_center">
                                    <button @click="left('hair')" class="barber_btn_null barber_side_arrow_l"><</button>
                                </div>
                                <div class="col-lg-6 barber_center barber_side_selection"
                                    v-if="barberData.hairList != null">
                                    {{ barberData.hairList[selectedHair].name }}</div>
                                <div class="col-lg-3 barber_center">
                                    <button @click="right('hair')" class="barber_btn_null barber_side_arrow_r">></button>
                                </div>
                            </div>
                            <div class="barber_content_title">Haarfarbe</div>
                            <div class="row">
                                <div class="col-lg-3 barber_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.hairPrimary }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="showHairColor(barberData.hairPrimary,barberData.hairSecondary)"
                                        v-model="barberData.hairPrimary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>

                                <div class="col-lg-3 barber_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.hairSecondary }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="showHairColor(barberData.hairPrimary,barberData.hairSecondary)"
                                        v-model="barberData.hairSecondary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>
                            </div>
                            <div class="barber_content_title">Augenbrauen</div>
                            <div class="row barber_selection">
                                <div class="col-lg-3 barber_center">
                                    <button @click="left('eyebrows')" class="barber_btn_null barber_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 barber_center barber_side_selection"
                                    v-if="barberData.eyebrownsList.length > 0">
                                    {{ barberData.eyebrownsList[selectedEyebrown].name }}</div>
                                <div class="col-lg-3 barber_center">
                                    <button @click="right('eyebrows')"
                                        class="barber_btn_null barber_side_arrow_r">></button>
                                </div>
                            </div>
                            <div class="barber_content_title">Transparenz</div>
                            <div class="row">
                                <div class="col-lg-3 barber_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.eyebrownTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(2, barberData.eyebrownsList[selectedEyebrown].id, barberData.eyebrownTransparency, barberData.eyebrownPrimary, barberData.eyebrownSecondary)"
                                        v-model="barberData.eyebrownTransparency" type="range" class="morphologie"
                                        min="0" max="100">
                                </div>
                            </div>
                            <div class="barber_content_title">Augenbrauenfarbe</div>
                            <div class="row">
                                <div class="col-lg-3 barber_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.eyebrownPrimary }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(2, barberData.eyebrownsList[selectedEyebrown].id, barberData.eyebrownTransparency, barberData.eyebrownPrimary, barberData.eyebrownSecondary)"
                                        v-model="barberData.eyebrownPrimary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>

                                <div class="col-lg-3 barber_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.eyebrownSecondary }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(2, barberData.eyebrownsList[selectedEyebrown].id, barberData.eyebrownTransparency, barberData.eyebrownPrimary, barberData.eyebrownSecondary)"
                                        v-model="barberData.eyebrownSecondary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>
                            </div>
                            <div v-if="barberData.gender == 1" class="barber_content_title">Bart</div>
                            <div v-if="barberData.gender == 1" class="row barber_selection">
                                <div class="col-lg-3 barber_center">
                                    <button @click="left('beard')" class="barber_btn_null barber_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 barber_center barber_side_selection"
                                    v-if="barberData.beardList.length > 0">{{ barberData.beardList[selectedBeard].name }}
                                </div>
                                <div class="col-lg-3 barber_center">
                                    <button @click="right('beard')" class="barber_btn_null barber_side_arrow_r">></button>
                                </div>
                            </div>
                            <div v-if="barberData.gender == 1" class="barber_content_title">Transparenz</div>
                            <div v-if="barberData.gender == 1" class="row">
                                <div class="col-lg-3 barber_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.beardTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(1,barberData.beardList[selectedBeard].id,barberData.beardTransparency,barberData.beardPrimary,barberData.beardSecondary)"
                                        v-model="barberData.beardTransparency" type="range" class="morphologie" min="0"
                                        max="100">
                                </div>
                            </div>
                            <div v-if="barberData.gender == 1" class="barber_content_title">Bartfarbe</div>
                            <div v-if="barberData.gender == 1" class="row">
                                <div class="col-lg-3 barber_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.beardPrimary }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(1,barberData.beardList[selectedBeard].id,barberData.beardTransparency,barberData.beardPrimary,barberData.beardSecondary)"
                                        v-model="barberData.beardPrimary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>

                                <div class="col-lg-3 barber_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 barber_side_value">
                                    {{ barberData.beardSecondary }}
                                </div>
                                <div class="col-lg-7">
                                    <input
                                        @click="showHeadOverlay(1,barberData.beardList[selectedBeard].id,barberData.beardTransparency,barberData.beardPrimary,barberData.beardSecondary)"
                                        v-model="barberData.beardSecondary" type="range" class="morphologie" min="0"
                                        max="63">
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="d-flex flex-column">
                        <div class="d-flex barber_price">
                            <div class="d-flex flex-row barber_price_l flex-fill">Kosten</div>
                            <div class="d-flex barber_price_r"><i class="barber_price_icon fas fa-dollar-sign"></i>
                                {{ $money(price) }}</div>
                        </div>
                        <div class="d-flex"><button type="button" class="barber_btn"
                                @click="change()">Bestätigen</button></div>
                    </div>
                </div>
            </div>
        </div>
    </div>
    <!-- Phase 4 – neue Oberfläche (nur Design „Neu“), gleiche Daten, Events und Preise wie oben -->
    <div v-else class="bbn">
        <section class="bbn-panel">
            <div class="bbn-head">
                <div><i class="fas fa-cut"></i> Friseur-Salon</div>
                <button class="bbn-close" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <div class="bbn-body">
                <div class="bbn-label">Frisur <span>{{ barberData.hairList[selectedHair] && barberData.hairList[selectedHair].name }}</span></div>
                <input v-model="hairSearch" class="bbn-search" type="text" placeholder="Frisur suchen …">
                <div class="bbn-list">
                    <button v-for="h in hairOptions" :key="'h' + h.i" type="button" :class="{ on: selectedHair == h.i }" @click="pick('hair', h.i)">
                        {{ h.name }}<small v-if="h.price">{{ $money(h.price) }} $</small>
                    </button>
                </div>
                <div class="bbn-label">Haarfarbe</div>
                <div class="bbn-palette">
                    <button v-for="i in 64" :key="'hp' + i" type="button" :class="{ on: barberData.hairPrimary == i - 1 }" :style="{ background: swatch(i - 1) }" @click="setColor('hairPrimary', i - 1)"></button>
                </div>
                <div class="bbn-label">Strähnen</div>
                <div class="bbn-palette">
                    <button v-for="i in 64" :key="'hs' + i" type="button" :class="{ on: barberData.hairSecondary == i - 1 }" :style="{ background: swatch(i - 1) }" @click="setColor('hairSecondary', i - 1)"></button>
                </div>

                <div v-for="o in overlays" :key="o.key" class="bbn-group">
                    <div class="bbn-label">{{ o.label }} <span>{{ barberData[o.list][$data[o.sel]] && barberData[o.list][$data[o.sel]].name }}</span></div>
                    <div class="bbn-chips">
                        <button v-for="(e, i) in barberData[o.list]" :key="o.key + i" type="button" :class="{ on: $data[o.sel] == i }" @click="pick(o.key, i)">{{ e.name }}</button>
                    </div>
                    <div class="bbn-slider">
                        <div class="bbn-slider-head"><span>Deckkraft</span><b>{{ barberData[o.opacity] }} %</b></div>
                        <input type="range" min="0" max="100" :value="barberData[o.opacity]" @input="setValue(o, o.opacity, $event.target.value)">
                    </div>
                    <div class="bbn-sub">Farbe</div>
                    <div class="bbn-palette">
                        <button v-for="i in 64" :key="o.key + 'p' + i" type="button" :class="{ on: barberData[o.primary] == i - 1 }" :style="{ background: swatch(i - 1) }" @click="setValue(o, o.primary, i - 1)"></button>
                    </div>
                    <div class="bbn-sub">Zweitfarbe</div>
                    <div class="bbn-palette">
                        <button v-for="i in 64" :key="o.key + 's' + i" type="button" :class="{ on: barberData[o.secondary] == i - 1 }" :style="{ background: swatch(i - 1) }" @click="setValue(o, o.secondary, i - 1)"></button>
                    </div>
                </div>
            </div>
            <div class="bbn-foot">
                <div class="bbn-price"><span>Kosten</span><b>{{ $money(price) }} $</b></div>
                <div v-if="barberData.moneyHand < price" class="bbn-warn">Nicht genug Bargeld ({{ $money(barberData.moneyHand) }} $).</div>
                <button type="button" class="bbn-confirm" @click="change()">Bestätigen</button>
            </div>
        </section>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Barber",
        props: {
            data: String
        },
        data() {
            return {
                barberData: JSON.parse(this.data),
                /*barberData: {
                    hairList: {},
                    hairPrimary: 0,
                    hairSecondary: 0,
                    eyebrownsList: {},
                    eyebrownPrimary: 0,
                    eyebrownSecondary: 0,
                    eyebrownTransparency: 0,
                    beardList: {},
                    beardPrimary: 0,
                    beardSecondary: 0,
                    beardTransparency: 0,
                    gender: 0,
                    moneyHand: 0.00,
                },*/
                selectedHair: 0,
                selectedEyebrown: 0,
                selectedBeard: 0,
                price: 0.00,
                // Phase 4 – neue Oberfläche
                hairSearch: "",
                palette: [],
            }
        },
        computed: {
            hairOptions: function () {
                const q = this.hairSearch.trim().toLowerCase()
                return (this.barberData.hairList || []).map((h, i) => ({ i, name: h.name, price: h.price })).filter((h) => !q || String(h.name).toLowerCase().includes(q))
            },
            /** Augenbrauen immer, Bart wie oben nur bei gender 1 */
            overlays: function () {
                const list = [{ key: "eyebrows", label: "Augenbrauen", list: "eyebrownsList", sel: "selectedEyebrown", opacity: "eyebrownTransparency", primary: "eyebrownPrimary", secondary: "eyebrownSecondary" }]
                if (this.barberData.gender == 1) list.push({ key: "beard", label: "Bart", list: "beardList", sel: "selectedBeard", opacity: "beardTransparency", primary: "beardPrimary", secondary: "beardSecondary" })
                return list.filter((o) => (this.barberData[o.list] || []).length > 0)
            },
        },
        methods: {
            close: function () {
                mp.trigger('character_setskin')
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            right: function (side) {
                if (side == "hair") {
                    if (this.selectedHair == this.barberData.hairList.length - 1) {
                        this.selectedHair = 0
                    } else {
                        this.selectedHair++;
                    }
                    mp.trigger("barber_showHair", 2, this.barberData.hairList[this.selectedHair].id, 0)
                } else if (side == "eyebrows") {
                    if (this.selectedEyebrown == this.barberData.eyebrownsList.length - 1) {
                        this.selectedEyebrown = 0
                    } else {
                        this.selectedEyebrown++;
                    }
                    mp.trigger("createChar_setHeadOverlay", 2, this.barberData.eyebrownsList[this
                            .selectedEyebrown].id, (this.barberData.eyebrownTransparency * 0.01), this
                        .barberData.eyebrownPrimary, this.barberData.eyebrownSecondary)
                } else if (side == "beard") {
                    if (this.selectedBeard == this.barberData.beardList.length - 1) {
                        this.selectedBeard = 0
                    } else {
                        this.selectedBeard++;
                    }
                    mp.trigger("createChar_setHeadOverlay", 1, this.barberData.beardList[this.selectedBeard]
                        .id, (this.barberData.beardTransparency * 0.01), this.barberData.beardPrimary,
                        this.barberData.beardSecondary)
                }
                this.setPrice();
            },
            left: function (side) {
                if (side == "hair") {
                    if (this.selectedHair == 0) {
                        this.selectedHair = this.barberData.hairList.length - 1
                    } else {
                        this.selectedHair--;
                    }
                    mp.trigger("barber_showHair", 2, this.barberData.hairList[this.selectedHair].id, 0)
                } else if (side == "eyebrows") {
                    if (this.selectedEyebrown == 0) {
                        this.selectedEyebrown = this.barberData.eyebrownsList.length - 1
                    } else {
                        this.selectedEyebrown--;
                    }
                    mp.trigger("createChar_setHeadOverlay", 2, this.barberData.eyebrownsList[this
                            .selectedEyebrown].id, (this.barberData.eyebrownTransparency * 0.01), this
                        .barberData.eyebrownPrimary, this.barberData.eyebrownSecondary)
                } else if (side == "beard") {
                    if (this.selectedBeard == 0) {
                        this.selectedBeard = this.barberData.beardList.length - 1
                    } else {
                        this.selectedBeard--;
                    }
                    mp.trigger("createChar_setHeadOverlay", 1, this.barberData.beardList[this.selectedBeard]
                        .id, (this.barberData.beardTransparency * 0.01), this.barberData.beardPrimary,
                        this.barberData.beardSecondary)
                }
                this.setPrice();
            },
            setPrice: function () {
                this.price = 0
                this.price += this.barberData.hairList[this.selectedHair].price
                this.price += this.barberData.eyebrownsList[this.selectedEyebrown].price
                this.price += this.barberData.beardList[this.selectedBeard].price
            },
            change: function () {
                if ((this.barberData.moneyHand - this.price) >= 0.00) {
                    mp.trigger("createChar_setCloth", 2, this.barberData.hairList[this.selectedHair].id, 0)
                    mp.trigger("createChar_setHeadOverlay", 2, this.barberData.eyebrownsList[this
                            .selectedEyebrown].id, (this.barberData.eyebrownTransparency * 0.01), this
                        .barberData.eyebrownPrimary, this.barberData.eyebrownSecondary)
                    mp.trigger("createChar_setHeadOverlay", 1, this.barberData.beardList[this.selectedBeard]
                        .id, (this.barberData.beardTransparency * 0.01), this.barberData.beardPrimary,
                        this.barberData.beardSecondary)
                    mp.trigger("barber_setHairColor", this.barberData.hairPrimary, this.barberData
                        .hairSecondary)
                    mp.trigger('barber_complete', this.price)
                } else {
                    this.close()
                }
            },
            /* ---------- Phase 4: neue Oberfläche ---------- */
            /** Auswahl aus der Liste – gleiche Events und Preis wie die Pfeile (right/left) */
            pick: function (side, i) {
                if (side == "hair") {
                    this.selectedHair = i
                    mp.trigger("barber_showHair", 2, this.barberData.hairList[i].id, 0)
                } else if (side == "eyebrows") {
                    this.selectedEyebrown = i
                    this.showOverlay(this.overlays[0])
                } else if (side == "beard") {
                    this.selectedBeard = i
                    this.showOverlay(this.overlays.find((o) => o.key == "beard"))
                }
                this.setPrice()
            },
            showOverlay: function (o) {
                if (!o) return
                const id = o.key == "beard" ? 1 : 2
                this.showHeadOverlay(id, this.barberData[o.list][this[o.sel]].id, this.barberData[o.opacity], this.barberData[o.primary], this.barberData[o.secondary])
            },
            setValue: function (o, field, value) {
                this.barberData[field] = Number(value)
                this.showOverlay(o)
            },
            setColor: function (field, i) {
                this.barberData[field] = i
                this.showHairColor(this.barberData.hairPrimary, this.barberData.hairSecondary)
            },
            swatch: function (i) {
                const c = this.palette[i]
                return c ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "hsl(0,0%," + (20 + (i % 8) * 8) + "%)"
            },
            setPalettes: function (json) {
                try { this.palette = JSON.parse(json).hair || [] } catch (e) { /* Graustufe */ }
            },
            showHairColor: function (primaryColor, secondColor) {
                mp.trigger("barber_showHairColor", primaryColor, secondColor)
            },
            showHeadOverlay: function (overLayID, index, opacity, firstColor, secondColor) {
                mp.trigger("barber_showHeadOverlay", overLayID, index, opacity, firstColor, secondColor)
            },
        },
        mounted: function () {
            mp.trigger("createChar_requestPalettes")
        },
    })
</script>

<style scoped src="../../style/barber.css"></style>
<style scoped src="../../style/theme/gen/barber.css"></style>
<style scoped>
/* Phase 4 – neue Friseur-Oberfläche (nur im Design „Neu“ gerendert) */
.bbn { position: absolute; inset: 0; display: flex; justify-content: flex-end; font-family: var(--iv-font); color: var(--iv-text); pointer-events: none; }
.bbn-panel { pointer-events: auto; width: 400px; margin: 2.5vh; display: flex; flex-direction: column; background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-l); box-shadow: var(--iv-shadow); backdrop-filter: var(--iv-blur); overflow: hidden; }
.bbn-head { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; font-size: 17px; font-weight: 700; border-bottom: 1px solid var(--iv-border); }
.bbn-head i.fa-cut { color: var(--iv-accent); margin-right: 8px; }
.bbn-close { background: none; border: 0; color: var(--iv-muted); font-size: 18px; cursor: pointer; }
.bbn-body { flex: 1; overflow: auto; padding: 6px 20px 16px; }
.bbn-label { display: flex; justify-content: space-between; align-items: baseline; font-weight: 600; font-size: 13px; margin: 14px 0 8px; }
.bbn-label span { font-weight: 400; color: var(--iv-muted); font-size: 12px; }
.bbn-sub { font-size: 12px; color: var(--iv-muted); margin: 10px 0 6px; }
.bbn-group { border-top: 1px solid var(--iv-border); margin-top: 14px; }
.bbn-search { width: 100%; padding: 7px 10px; margin-bottom: 8px; }
.bbn-list { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; max-height: 220px; overflow: auto; }
.bbn-list button, .bbn-chips button { background: var(--iv-surface-2); border: 1px solid var(--iv-border); color: var(--iv-text); border-radius: var(--iv-radius-s); padding: 7px 10px; font-size: 12px; text-align: left; cursor: pointer; display: flex; justify-content: space-between; gap: 6px; }
.bbn-list button small { color: var(--iv-muted); }
.bbn-chips { display: flex; flex-wrap: wrap; gap: 5px; max-height: 150px; overflow: auto; }
.bbn-chips button { border-radius: 999px; padding: 4px 11px; }
.bbn-list button.on, .bbn-chips button.on { background: var(--iv-accent); border-color: var(--iv-accent); color: #fff; }
.bbn-list button.on small { color: #dbe7ff; }
.bbn-palette { display: grid; grid-template-columns: repeat(16, 1fr); gap: 3px; }
.bbn-palette button { aspect-ratio: 1; padding: 0; border: 1px solid rgba(0, 0, 0, 0.35); border-radius: 4px; cursor: pointer; }
.bbn-palette button.on { outline: 2px solid #fff; outline-offset: 1px; transform: scale(1.15); }
.bbn-slider-head { display: flex; justify-content: space-between; font-size: 13px; margin: 10px 0 4px; }
.bbn-slider-head b { color: var(--iv-accent); }
/* .bbn davor: schlägt die Reglerregeln aus barber.css */
.bbn .bbn-slider input[type='range'] { -webkit-appearance: none; width: 100%; height: 18px; margin: 0; padding: 0; border: 0; background: transparent; outline: none; }
.bbn .bbn-slider input[type='range']::-webkit-slider-runnable-track { height: 6px; border: 0; border-radius: 3px; background: var(--iv-surface-3); }
.bbn .bbn-slider input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: #fff; border: 3px solid var(--iv-accent); cursor: pointer; }
.bbn-foot { padding: 14px 20px; border-top: 1px solid var(--iv-border); display: flex; flex-direction: column; gap: 8px; }
.bbn-price { display: flex; justify-content: space-between; font-size: 15px; }
.bbn-price b { color: var(--iv-success); }
.bbn-warn { font-size: 12px; color: #fca5a5; }
.bbn-confirm { background: var(--iv-success); color: #04210f; border: 0; border-radius: var(--iv-radius); padding: 11px; font-weight: 700; cursor: pointer; }
</style>
