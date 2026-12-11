<template>
    <div class="container-fluid">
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
                                {{ price.toFixed(2) }}</div>
                        </div>
                        <div class="d-flex"><button type="button" class="barber_btn"
                                @click="change()">Bestätigen</button></div>
                    </div>
                </div>
            </div>
        </div>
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
            }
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
            showHairColor: function (primaryColor, secondColor) {
                mp.trigger("barber_showHairColor", primaryColor, secondColor)
            },
            showHeadOverlay: function (overLayID, index, opacity, firstColor, secondColor) {
                mp.trigger("barber_showHeadOverlay", overLayID, index, opacity, firstColor, secondColor)
            },
        },
    })
</script>

<style scoped src="../../style/barber.css"></style>