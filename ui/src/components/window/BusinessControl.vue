<template>
    <div class="container">
        <div class="businesscp_bg">
            <div class="d-flex core_btn_close_bg" @click="close()">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex businesscp_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-12 d-flex businesscp_title">
                        <span class="businesscp_title_line">Unternehmen - Immobilien</span></div>

                </div>
            </div>

            <div class="d-flex col-md-12 businesscp_content">
                <div class="d-flex col-md-3 businesscp_overlay">
                    <div class="d-flex flex-column businesscp_nav">

                        <div class="d-flex businesscp_info_c_t">Übersicht</div>
                        <button @click="show('overviewIMMO')"
                            class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column businesscp_nav_i_center">
                                    <div class="d-flex"><i class="fas fa-industry businesscp_nav_item_i"></i></div>
                                    <div class="d-flex">Meine Immobilien</div>
                                </div>
                            </div>
                        </button>

                        <div class="d-flex businesscp_info_c_t">Kaufen</div>

                        <button @click="show('buyFUEL')" class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buyFUEL')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buyFUEL')" class="d-flex"><i @click="show('buyFUEL')"
                                        class="fas fa-gas-pump businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Tankstellen</div>
                            </div>
                        </button>
                        <button @click="show('buyOILPUMP')"
                            class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buyOILPUMP')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buyOILPUMP')" class="d-flex"><i @click="show('buyOILPUMP')"
                                        class="fas fa-tint businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Ölpumpen</div>
                            </div>
                        </button>
                        <button @click="show('buySTORE')" class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buySTORE')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buySTORE')" class="d-flex"><i @click="show('buySTORE')"
                                        class="fas fa-store-alt businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Läden</div>
                            </div>
                        </button>
                        <button @click="show('buyIMMO')" class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buyIMMO')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buyIMMO')" class="d-flex"><i @click="show('buyIMMO')"
                                        class="fas fa-tools businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Werkstätte</div>
                            </div>
                        </button>
                        <button @click="show('buyTATTOO')"
                            class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buyTATTOO')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buyTATTOO')" class="d-flex"><i @click="show('buyTATTOO')"
                                        class="fas fa-eye-dropper businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Tattoostudios</div>
                            </div>
                        </button>
                        <button @click="show('buyBARBER')"
                            class="businesscp_nav_btn_null businesscp_nav_item flex-fill">
                            <div @click="show('buyBARBER')" class="d-flex flex-column businesscp_nav_i_center">
                                <div @click="show('buyBARBER')" class="d-flex"><i @click="show('buyBARBER')"
                                        class="fas fa-eye-dropper businesscp_nav_item_i"></i></div>
                                <div class="d-flex">Friseur</div>
                            </div>
                        </button>
                    </div>
                </div>

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'overviewIMMO'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="col-md-12 d-flex">
                            <div class="d-flex businesscp_info_c_t">Tankstellen</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtFuelstation.length > 0">

                            <div class="businesscp_content_sub businesscp_border_fuelstation businesscp_cat_fuelstation d-flex"
                                v-for="fuelstation in bcData.boughtFuelstation" :key="fuelstation.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ fuelstation.name }}</div>
                                                <button @click="cfgIMMO(fuelstation)" class="businesscp_btn_manage"><i
                                                        class="fas fa-cog"></i>
                                                    Verwalten</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="d-flex col-md-12">
                            <div class="col-md-12 d-flex businesscp_info_c_t">Ölpumpen</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtOilstation.length > 0">

                            <div class="businesscp_content_sub businesscp_border_oilpump businesscp_cat_oilpump d-flex"
                                v-for="oilstation in bcData.boughtOilstation" :key="oilstation.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Ölpumpe #{{ oilstation.id }}
                                                </div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="d-flex col-md-12">
                            <div class="col-md-12 d-flex businesscp_info_c_t">Läden</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtShops.length > 0">

                            <div class="businesscp_content_sub businesscp_border_247 businesscp_cat_247 d-flex"
                                v-for="store in bcData.boughtShops" :key="store.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Laden #{{ store.id }} |
                                                    {{ store.name }}</div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="d-flex col-md-12">
                            <div class="col-md-12 d-flex businesscp_info_c_t">Tattoo</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtTattoo.length > 0">

                            <div class="businesscp_content_sub businesscp_border_tattoo businesscp_cat_tattoo d-flex"
                                v-for="tattoo in bcData.boughtTattoo" :key="tattoo.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Tattoostudio #{{ tattoo.id }} |
                                                    {{ tattoo.name }}</div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="d-flex col-md-12">
                            <div class="col-md-12 d-flex businesscp_info_c_t">Werkstatt</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtTuning.length > 0">

                            <div class="businesscp_content_sub businesscp_border_tuning businesscp_cat_tuning d-flex"
                                v-for="Tuning in bcData.boughtTuning" :key="Tuning.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Tuning Werkstatt
                                                    #{{ Tuning.id }} |
                                                    {{ Tuning.name }}</div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="d-flex col-md-12">
                            <div class="col-md-12 d-flex businesscp_info_c_t">Friseur</div>
                        </div>

                        <div class="businesscp_content_slider" v-if="bcData.boughtBarber.length > 0">

                            <div class="businesscp_content_sub businesscp_border_tuning businesscp_cat_tuning d-flex"
                                v-for="barber in bcData.boughtBarber" :key="barber.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Friseur
                                                    #{{ barber.id }} |
                                                    {{ barber.name }}</div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Ende - Meine Immobilien Business CP -->


                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buySTORE'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeShops.length > 0">
                            <div class="businesscp_content_sub businesscp_border_247 businesscp_cat_247 d-flex"
                                v-for="store in bcData.freeShops" :key="store.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ store.name }}</div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis</div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ store.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyStore(store.id)" class="businesscp_btn_finish"><i
                                                        class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->


                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buyTATTOO'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeTattoo.length > 0">
                            <div class="businesscp_content_sub businesscp_border_tattoo businesscp_cat_tattoo d-flex"
                                v-for="tattoo in bcData.freeTattoo" :key="tattoo.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ tattoo.name }}</div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis</div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ tattoo.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyTattoo(tattoo.id)"
                                                    class="businesscp_btn_finish"><i class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->


                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buyFUEL'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeFuelstation.length > 0">
                            <div class="businesscp_content_sub businesscp_border_fuelstation businesscp_cat_fuelstation d-flex"
                                v-for="fuelstation in bcData.freeFuelstation" :key="fuelstation.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ fuelstation.name }}</div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis
                                                    </div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ fuelstation.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyFuelstation(fuelstation.id)"
                                                    class="businesscp_btn_finish"><i class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->

                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buyIMMO'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeTuning.length > 0">

                            <div class="businesscp_content_sub businesscp_border_tuning businesscp_cat_tuning d-flex"
                                v-for="tuning in bcData.freeTuning" :key="tuning.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ tuning.name }}</div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis
                                                    </div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ tuning.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyTuning(tuning.id)"
                                                    class="businesscp_btn_finish"><i class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->

                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buyOILPUMP'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeOilstation.length > 0">

                            <div class="businesscp_content_sub businesscp_border_oilpump businesscp_cat_oilpump d-flex"
                                v-for="oilstation in bcData.freeOilstation" :key="oilstation.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">Ölpumpe #{{ oilstation.id }}
                                                </div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis
                                                    </div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ oilstation.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyOil(oilstation.id)"
                                                    class="businesscp_btn_finish"><i class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->

                <!-- Anfang - Immobilien Kaufen Business CP -->

                <div class="d-flex col-md-9 flex-row businesscp_content_break" v-if="window == 'buyBARBER'">
                    <div class="d-flex col-md-12 flex-row businesscp_content_inner">
                        <div class="businesscp_content_slider" v-if="bcData.freeBarber.length > 0">

                            <div class="businesscp_content_sub businesscp_border_barber businesscp_cat_barber d-flex"
                                v-for="barber in bcData.freeBarber" :key="barber.id">
                                <div class="col-md-12 d-flex businesscp_sub_item">
                                    <div class="businesscp_info_bottom">
                                        <button class="businesscp_btn_info">
                                            <div class="businesscp_info_bottom_sub">
                                                <div class="business_cp_fuel_title">{{ barber.name }} #{{ barber.id }}
                                                </div>
                                                <div class="d-flex businesscp_info_prices">
                                                    <div class="d-flex col-6 business_cp_info_center">Preis
                                                    </div>
                                                    <div class="d-flex col-6 business_cp_info_center"><i
                                                            class="businesscp_icon_dollar fas fa-dollar-sign"></i>{{ barber.price.toLocaleString('de-DE') }}
                                                    </div>
                                                </div>
                                                <button v-on:click="buyBarber(barber.id)"
                                                    class="businesscp_btn_finish"><i class="fas fa-shopping-cart"></i>
                                                    Kaufen</button>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Ende - Immobilien Kaufen Business CP -->

                <!-- Anfang - Immobilien Verwaltung Business CP -->
                <div class="d-flex col-md-9 businesscp_content_break" v-if="window == 'cfgIMMO'">
                    <div class="d-flex col-md-12 flex-column businesscp_content_inner">

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex businesscp_item">

                                <div class="col-md-1 d-flex businesscp_img text-right">
                                    <i class="businesscp_icon_gas fas fa-gas-pump"></i>
                                </div>

                                <div class="col-md-9 d-flex businesscp_item_single flex-column">

                                    <div class="d-flex businesscp_item_name">Benzin</div>
                                    <div class="d-flex businesscp_item_info">
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="businesscp_btn_businesscp_plus businesscp_crates"><i
                                            class="fas fa-dollar-sign businesscp_icon_spacer"></i></button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="businesscp_businesscp_input" id="normal" type="text"
                                        v-model="fuelstationInformation.fuelPrice.benzin">
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->


                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex businesscp_item">

                                <div class="col-md-1 d-flex businesscp_img text-right">
                                    <i class="businesscp_icon_gas fas fa-gas-pump"></i>
                                </div>

                                <div class="col-md-9 d-flex businesscp_item_single flex-column">

                                    <div class="d-flex businesscp_item_name">Diesel</div>
                                    <div class="d-flex businesscp_item_info">
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="businesscp_btn_businesscp_plus businesscp_crates"><i
                                            class="fas fa-dollar-sign businesscp_icon_spacer"></i></button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="businesscp_businesscp_input" id="normal" type="text"
                                        v-model="fuelstationInformation.fuelPrice.diesel">
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->


                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex businesscp_item">

                                <div class="col-md-1 d-flex businesscp_img text-right">
                                    <i class="businesscp_icon_gas fas fa-plug"></i>
                                </div>

                                <div class="col-md-9 d-flex businesscp_item_single flex-column">

                                    <div class="d-flex businesscp_item_name">Elektro</div>
                                    <div class="d-flex businesscp_item_info">
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="businesscp_btn_businesscp_plus businesscp_crates"><i
                                            class="fas fa-dollar-sign businesscp_icon_spacer"></i></button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="businesscp_businesscp_input" id="normal" type="text"
                                        v-model="fuelstationInformation.fuelPrice.electro">
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->


                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex businesscp_item">

                                <div class="col-md-1 d-flex businesscp_img text-right">
                                    <i class="businesscp_icon_gas fas fa-burn"></i>
                                </div>

                                <div class="col-md-9 d-flex businesscp_item_single flex-column">

                                    <div class="d-flex businesscp_item_name">Kerosin</div>
                                    <div class="d-flex businesscp_item_info">
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="businesscp_btn_businesscp_plus businesscp_crates"><i
                                            class="fas fa-dollar-sign businesscp_icon_spacer"></i></button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="businesscp_businesscp_input" id="normal" type="text"
                                        v-model="fuelstationInformation.fuelPrice.kerosin">
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Ende - Immobilien Verwaltung Business CP -->

                    </div>
                    <button class="businesscp_footerbar businesscp_btn_overviewgoods_plus text-center" v-on:click="sendRequest()">
                        <div class="d-flex" v-on:click="sendRequest()">Preise festlegen</div>
                    </button>
                </div>
            </div>
            <div class="businesscp_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "BusinessControl",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                window: "overviewIMMO",
                bcData: JSON.parse(this.data),
                fuelstationInformation: [],
            }
        },
        methods: {
            show: function (windowName) {
                this.window = windowName
            },
            cfgIMMO: function (information) {
                if (this.window == 'cfgIMMO') {
                    this.window = 'cfgIMMO'
                } else {
                    this.window = 'cfgIMMO'
                }
                this.fuelstationInformation = information
            },
            buyFuelstation: function (id) {
                mp.trigger("businessControl_buyFuelstation", id)
                this.close()
            },
            buyBarber: function (id) {
                mp.trigger("businessControl_buyBarber", id)
                this.close()
            },
            buyOil: function (id) {
                mp.trigger("businessControl_buyOil", id)
                this.close()
            },
            buyStore: function (id) {
                mp.trigger("businessControl_buyStore", id)
                this.close()
            },
            buyTattoo: function (id) {
                mp.trigger("businessControl_buyTattoo", id)
                this.close()
            },
            buyTuning: function (id) {
                mp.trigger("businessControl_buyTuning", id)
                this.close()
            },
            sendRequest: function () {
                mp.trigger("businessControl_update", this.fuelstationInformation.id, this
                    .fuelstationInformation.fuelPrice.benzin, this.fuelstationInformation.fuelPrice
                    .diesel, this.fuelstationInformation.fuelPrice.electro, this.fuelstationInformation
                    .fuelPrice.kerosin)
                this.close()
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        }
    })
</script>

<style scoped src="../../style/businesscp.css"></style>
<style scoped src="../../style/businesscp-scrollbar.css"></style>