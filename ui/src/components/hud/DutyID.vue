<template>
        <div class="container">
            <div class="ausweis_pos">
                <div class="ausweis_bg">
                    <div class="col-md-12 d-flex flex-column">


                        <div class="row text-center">
                            <div class="ausweis_top">
                                <div class="ausweis_close"><a @click="close()"><i class="fas fa-times ausweis_icon_close"></i></a></div>
                            </div>
                        </div>
                    </div>

                    <div class="ausweis_content ausweis_level_silber">
                        <div class="ausweis_title_sub text-left">{{ label("title", "Dienstausweis") }}</div>

                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_left">
                                        {{ dutyData.name }}
                                    </div>
                                    <div class="col-md-4 ausweis_line_right">
                                        {{ dutyData.id }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_sub_left">
                                        {{ label("name", "Behörde") }}
                                    </div>
                                    <div class="col-md-4 ausweis_line_sub_right">
                                        {{ label("id", "Dienstnummer") }}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-4 ausweis_line_left2">
                                        {{ dutyData.rank }}
                                    </div>
                                    <div class="col-md-3 ausweis_line_center2">
                                    </div>
                                    
                                    <div class="col-md-4 ausweis_line_right2" v-if="dutyData.clearance && dutyData.clearance.length > 0">
                                        {{ dutyData.clearance }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-4 ausweis_line_sub_left2">
                                        {{ label("rank", "Dienstgrad") }}
                                    </div>
                                    <div class="col-md-3 ausweis_line_sub_center2">
                                        
                                    </div>
                                    
                                    <div class="col-md-4 ausweis_line_sub_right2" v-if="dutyData.clearance && dutyData.clearance.length > 0">
                                        {{ label("clearance", "Freigabe") }}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Ende -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-6 p-0">
                                        <div class="ausweis_unterschrift text-center">{{ label("signature", "President") }}</div>
                                    </div>
                                    <div class="col-md-6 p-0 text-right">
                                        <img class="ausweis_stempel" :src="require('@/assets/window/PersonalID/stamp.webp')">
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-6 p-0">
                                        <div class="ausweis_footer text-left"><span
                                                class="barcode">WELOVEISLANDV</span><span
                                                class="ausweis_stufe"></span></div>
                                    </div>
                                    <div class="col-md-6">
                                        <div class="ausweis_footer_info text-right">United States of San Andreas</div>
                                    </div>
                                </div>
                            </div>
                        </div>

                    </div>

                </div>
            </div>
        </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "DutyID",
        props: {
            data: String
        },
        data() {
            return {
                dutyData: JSON.parse(this.data)  
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", true)
                mp.trigger('hud_close', "DutyID")
            },
            // 13.12.2026: optionale Beschriftungen (z. B. Anwaltsausweis, server/justice/lawyers.ts) – ohne `labels` wie bisher
            label: function (key, fallback) {
                const l = this.dutyData && this.dutyData.labels
                return l && typeof l[key] === 'string' && l[key] ? l[key] : fallback
            }
        },
    });
</script>

<style scoped src="../../style/personalID.css"></style>