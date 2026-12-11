<template>
        <div class="container">
            <div class="ausweis_pos">
                <div class="ausweis_bg">
                    <div class="col-md-12 d-flex flex-column">


                        <div class="row text-center">
                            <div class="ausweis_top">
                                <div class="ausweis_close"><a @click="close()"><i @click="close()" class="fas fa-times ausweis_icon_close"></i></a></div>
                            </div>
                        </div>
                    </div>

                    <div class="ausweis_content" v-bind:class="{ 'ausweis_level_neuling': personalID.level <= 4, 'ausweis_level_bronze': (personalID.level > 4 && personalID.level <= 14), 'ausweis_level_silber': (personalID.level > 14 && personalID.level <= 29), 'ausweis_level_gold': (personalID.level > 29 && personalID.level <= 49), 'ausweis_level_platin': (personalID.level > 49 && personalID.level <= 59), 'ausweis_level_diamant': (personalID.level > 59), 'ausweis_level_silber': (personalID.level == null) }">
                        <div class="ausweis_title_sub text-left">Personalausweis</div>

                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_left">
                                        {{ personalID.name }}
                                    </div>
                                    <div class="col-md-4 ausweis_line_right">
                                        {{ personalID.id }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_sub_left">
                                        Vor- und Nachname
                                    </div>
                                    <div class="col-md-4 ausweis_line_sub_right">
                                        Steuernummer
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
                                        {{ birthDatePart }}
                                    </div>
                                    <div class="col-md-3 ausweis_line_center2">
                                        {{ enterDatePart }}
                                    </div>
                                    <div class="col-md-4 ausweis_line_right2">
                                        <span v-if="personalID.house > 0">Haus {{ personalID.house }}</span>
                                        <span v-if="personalID.house == 0">Kein Wohnsitz</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-4 ausweis_line_sub_left2">
                                        Geburtsdatum
                                    </div>
                                    <div class="col-md-3 ausweis_line_sub_center2">
                                        Einreisedatum
                                    </div>
                                    <div class="col-md-4 ausweis_line_sub_right2">
                                        Wohnsitz
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Ende -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-6 p-0">
                                        <div class="ausweis_unterschrift text-center">{{ lastName }}</div>
                                    </div>
                                    <div class="col-md-6 p-0 text-right">
                                        <img class="ausweis_stempel" :src="require('@/assets/window/PersonalID/stamp.png')">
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
                                                class="ausweis_stufe">{{ personalID.level }}</span></div>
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
        name: "PersonalID",
        props: {
            data: String
        },
        data() {
            let parsed = { name: "", id: null, level: 0, house: 0, enterDate: "", birthDate: "" };
            try {
                if (this.data != null && this.data !== "") {
                    parsed = JSON.parse(this.data);
                    if (!parsed || typeof parsed !== "object") parsed = { name: "", id: null, level: 0, house: 0, enterDate: "", birthDate: "" };
                }
            } catch (e) {}
            return { personalID: parsed };
        },
        computed: {
            birthDatePart() {
                if (!this.personalID.birthDate) return "";
                const p = String(this.personalID.birthDate).split(" ")[0];
                return p != null ? p : "";
            },
            enterDatePart() {
                if (!this.personalID.enterDate) return "";
                const p = String(this.personalID.enterDate).split(" ")[0];
                return p != null ? p : "";
            },
            lastName() {
                if (!this.personalID.name) return "";
                const parts = String(this.personalID.name).trim().split(/\s+/);
                return parts.length > 1 ? parts.slice(1).join(" ") : (parts[0] || "");
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", true)
                mp.trigger('hud_close', "PersonalID")
            }
        },
    });
</script>

<style scoped src="../../style/personalID.css"></style>